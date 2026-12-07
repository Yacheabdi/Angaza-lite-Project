"""
Offline Action Detection helpers for Angaza Lite AI Service.

Provides:
1. Pose estimation via local YOLOv8-Pose (primary) or MediaPipe Pose (fallback),
   returning person bounding boxes, pose labels ("standing", "crouching", "lying"),
   and wrist coordinates for fast arm-movement detection.
2. Fire and smoke detection combining an optional local YOLO fire model with
   deterministic OpenCV color (HSV + YCrCb) and temporal flicker analysis so
   static orange/red objects do not trigger false alarms.
"""

import math
import os
import threading
import time
from typing import Any, Dict, List, Optional, Tuple

import cv2
import numpy as np

# COCO 17-keypoint indices used by YOLOv8-Pose
KP_NOSE = 0
KP_L_SHOULDER = 5
KP_R_SHOULDER = 6
KP_L_ELBOW = 7
KP_R_ELBOW = 8
KP_L_WRIST = 9
KP_R_WRIST = 10
KP_L_HIP = 11
KP_R_HIP = 12
KP_L_KNEE = 13
KP_R_KNEE = 14
KP_L_ANKLE = 15
KP_R_ANKLE = 16


def _resolve_local_model(env_var: str, candidates: List[str]) -> Optional[str]:
    """Locate an existing local model weight file for offline inference."""
    override = os.getenv(env_var)
    if override and os.path.isfile(override):
        return override

    base_ai = os.path.dirname(os.path.abspath(__file__))
    base_root = os.path.abspath(os.path.join(base_ai, ".."))
    search_dirs = [
        os.path.join(base_root, "data", "models"),
        os.path.join(base_root, "models"),
        os.path.join(base_ai, "models"),
        base_ai,
        base_root,
    ]
    for directory in search_dirs:
        for name in candidates:
            path = os.path.join(directory, name)
            if os.path.isfile(path):
                return path
    return None


def _angle_deg(a: Tuple[float, float], b: Tuple[float, float], c: Tuple[float, float]) -> float:
    """Compute interior angle ABC in degrees."""
    v1 = (a[0] - b[0], a[1] - b[1])
    v2 = (c[0] - b[0], c[1] - b[1])
    n1 = math.hypot(*v1)
    n2 = math.hypot(*v2)
    if n1 < 1e-5 or n2 < 1e-5:
        return 180.0
    cos_val = max(-1.0, min(1.0, (v1[0] * v2[0] + v1[1] * v2[1]) / (n1 * n2)))
    return math.degrees(math.acos(cos_val))


def classify_pose_from_coco(
    keypoints: np.ndarray,
    box: List[float],
    conf_thresh: float = 0.25,
) -> Dict[str, Any]:
    """
    Classify person posture as 'standing', 'crouching', or 'lying' from COCO 17 keypoints.

    Rules combine bounding-box aspect ratio, torso orientation, and hip-knee-ankle geometry
    so crouching (for break-in detection) and sudden horizontal collapse (for fall detection)
    are distinguished reliably.
    """
    x1, y1, x2, y2 = [float(v) for v in box[:4]]
    width = max(1.0, x2 - x1)
    height = max(1.0, y2 - y1)
    aspect = width / height

    def valid(idx: int) -> Optional[Tuple[float, float]]:
        if keypoints is None or idx >= len(keypoints):
            return None
        pt = keypoints[idx]
        if len(pt) >= 3 and float(pt[2]) < conf_thresh:
            return None
        if float(pt[0]) <= 0 and float(pt[1]) <= 0:
            return None
        return (float(pt[0]), float(pt[1]))

    def midpoint(i1: int, i2: int) -> Optional[Tuple[float, float]]:
        p1, p2 = valid(i1), valid(i2)
        if p1 and p2:
            return ((p1[0] + p2[0]) / 2.0, (p1[1] + p2[1]) / 2.0)
        return p1 or p2

    shoulder = midpoint(KP_L_SHOULDER, KP_R_SHOULDER)
    hip = midpoint(KP_L_HIP, KP_R_HIP)
    knee = midpoint(KP_L_KNEE, KP_R_KNEE)
    ankle = midpoint(KP_L_ANKLE, KP_R_ANKLE)

    torso_dx = abs(hip[0] - shoulder[0]) if (shoulder and hip) else 0.0
    torso_dy = abs(hip[1] - shoulder[1]) if (shoulder and hip) else height * 0.4

    # Knee bend angle across visible legs (smaller angle = deeper crouch)
    knee_angles: List[float] = []
    for h_i, k_i, a_i in ((KP_L_HIP, KP_L_KNEE, KP_L_ANKLE), (KP_R_HIP, KP_R_KNEE, KP_R_ANKLE)):
        h_pt, k_pt, a_pt = valid(h_i), valid(k_i), valid(a_i)
        if h_pt and k_pt and a_pt:
            knee_angles.append(_angle_deg(h_pt, k_pt, a_pt))
    min_knee_angle = min(knee_angles) if knee_angles else 170.0

    # 1. Lying posture: horizontal body box OR horizontal torso alignment
    is_horizontal_box = aspect > 1.25
    is_horizontal_torso = bool(shoulder and hip and torso_dx > max(12.0, torso_dy * 1.35))
    if is_horizontal_box or is_horizontal_torso:
        pose_label = "lying"
    else:
        # 2. Crouching posture: bent knees OR compressed lower-body height while torso stays upright
        leg_span = abs(ankle[1] - hip[1]) if (ankle and hip) else (abs(knee[1] - hip[1]) * 1.8 if (knee and hip) else None)
        compressed_legs = leg_span is not None and torso_dy > 8.0 and leg_span < torso_dy * 1.15
        bent_knees = min_knee_angle < 128.0
        squat_aspect = 0.72 <= aspect <= 1.25 and height < width * 1.45
        if bent_knees or compressed_legs or squat_aspect:
            pose_label = "crouching"
        else:
            pose_label = "standing"

    l_wrist = valid(KP_L_WRIST)
    r_wrist = valid(KP_R_WRIST)
    l_shoulder = valid(KP_L_SHOULDER)
    r_shoulder = valid(KP_R_SHOULDER)

    return {
        "pose": pose_label,
        "aspect": round(aspect, 3),
        "knee_angle": round(min_knee_angle, 1),
        "wrists": {
            "left": list(l_wrist) if l_wrist else None,
            "right": list(r_wrist) if r_wrist else None,
        },
        "shoulders": {
            "left": list(l_shoulder) if l_shoulder else None,
            "right": list(r_shoulder) if r_shoulder else None,
        },
    }


def _mediapipe_to_coco(landmarks, width: int, height: int) -> Tuple[np.ndarray, List[float]]:
    """Convert 33 MediaPipe Pose landmarks into COCO 17 keypoints + bounding box."""
    mapping = {
        KP_NOSE: 0,
        KP_L_SHOULDER: 11,
        KP_R_SHOULDER: 12,
        KP_L_ELBOW: 13,
        KP_R_ELBOW: 14,
        KP_L_WRIST: 15,
        KP_R_WRIST: 16,
        KP_L_HIP: 23,
        KP_R_HIP: 24,
        KP_L_KNEE: 25,
        KP_R_KNEE: 26,
        KP_L_ANKLE: 27,
        KP_R_ANKLE: 28,
    }
    coco = np.zeros((17, 3), dtype=np.float32)
    xs: List[float] = []
    ys: List[float] = []
    for coco_idx, mp_idx in mapping.items():
        lm = landmarks[mp_idx]
        vis = float(getattr(lm, "visibility", 1.0))
        x = float(lm.x) * width
        y = float(lm.y) * height
        coco[coco_idx] = [x, y, vis]
        if vis > 0.25 and 0.0 <= lm.x <= 1.0 and 0.0 <= lm.y <= 1.0:
            xs.append(x)
            ys.append(y)

    if not xs or not ys:
        return coco, [0.0, 0.0, float(width), float(height)]

    pad_x = max(12.0, (max(xs) - min(xs)) * 0.15)
    pad_y = max(12.0, (max(ys) - min(ys)) * 0.12)
    box = [
        max(0.0, min(xs) - pad_x),
        max(0.0, min(ys) - pad_y),
        min(float(width), max(xs) + pad_x),
        min(float(height), max(ys) + pad_y),
    ]
    return coco, box


class ActionDetector:
    """
    Runs offline pose estimation and fire/smoke detection on incoming frames.
    """

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._pose_model = None
        self._pose_backend = None
        self._pose_init_attempted = False
        self._mp_pose = None

        self._fire_model = None
        self._fire_init_attempted = False

        # Per-camera temporal state for fire/smoke flicker detection
        self._fire_history: Dict[str, Dict[str, Any]] = {}

    def _ensure_pose_model(self) -> Optional[str]:
        if self._pose_init_attempted:
            return self._pose_backend
        with self._lock:
            if self._pose_init_attempted:
                return self._pose_backend
            self._pose_init_attempted = True

            # 1. Try local YOLO-Pose model first (no network download in offline mode)
            pose_path = _resolve_local_model(
                "POSE_MODEL_PATH",
                ["yolov8n-pose.pt", "yolo11n-pose.pt", "yolov8s-pose.pt"],
            )
            if pose_path is None and os.getenv("ALLOW_MODEL_DOWNLOAD") == "1":
                pose_path = "yolov8n-pose.pt"

            if pose_path is not None:
                try:
                    from ultralytics import YOLO

                    self._pose_model = YOLO(pose_path)
                    self._pose_backend = "yolo-pose"
                    return self._pose_backend
                except Exception:
                    self._pose_model = None

            # 2. Fallback to MediaPipe Pose (bundled offline inside mediapipe package)
            try:
                import mediapipe as mp

                self._mp_pose = mp.solutions.pose.Pose(
                    static_image_mode=False,
                    model_complexity=0,
                    min_detection_confidence=0.45,
                    min_tracking_confidence=0.45,
                )
                self._pose_backend = "mediapipe"
                return self._pose_backend
            except Exception:
                self._mp_pose = None

            self._pose_backend = None
            return None

    def _ensure_fire_model(self):
        if self._fire_init_attempted:
            return self._fire_model
        with self._lock:
            if self._fire_init_attempted:
                return self._fire_model
            self._fire_init_attempted = True
            fire_path = _resolve_local_model(
                "FIRE_MODEL_PATH",
                ["fire.pt", "yolov8n-fire.pt", "fire_smoke.pt", "best_fire.pt"],
            )
            if fire_path is not None:
                try:
                    from ultralytics import YOLO

                    self._fire_model = YOLO(fire_path)
                except Exception:
                    self._fire_model = None
            return self._fire_model

    def detect_poses(self, image: np.ndarray) -> Tuple[List[Dict[str, Any]], bool, Optional[str]]:
        """Detect person bounding boxes and posture labels."""
        backend = self._ensure_pose_model()
        height, width = image.shape[:2]

        if backend == "yolo-pose" and self._pose_model is not None:
            results = self._pose_model.predict(image, imgsz=320, conf=0.35, verbose=False)
            poses: List[Dict[str, Any]] = []
            for res in results:
                if res.boxes is None or res.keypoints is None:
                    continue
                boxes = res.boxes.xyxy.cpu().numpy()
                confs = res.boxes.conf.cpu().numpy()
                kps = res.keypoints.data.cpu().numpy()
                for idx in range(len(boxes)):
                    box = [float(v) for v in boxes[idx][:4]]
                    info = classify_pose_from_coco(kps[idx], box)
                    poses.append(
                        {
                            "box": box,
                            "score": float(confs[idx]),
                            **info,
                        }
                    )
            return poses, True, backend

        if backend == "mediapipe" and self._mp_pose is not None:
            rgb = cv2.cvtColor(image, cv2.COLOR_BGR2RGB)
            result = self._mp_pose.process(rgb)
            poses = []
            if result.pose_landmarks:
                coco, box = _mediapipe_to_coco(result.pose_landmarks.landmark, width, height)
                info = classify_pose_from_coco(coco, box)
                poses.append({"box": box, "score": 0.8, **info})
            return poses, True, backend

        return [], False, None

    def detect_fire_smoke(self, image: np.ndarray, camera_id: str = "default") -> Dict[str, Any]:
        """
        Detect fire and smoke using:
        1) Optional local YOLO fire model (when fire weights are installed), AND
        2) Offline OpenCV HSV + YCrCb flame/smoke color segmentation + temporal flicker.
        """
        orig_h, orig_w = image.shape[:2]
        # Downscale to 320x240 for fast >15fps CPU execution
        proc_w, proc_h = 320, 240
        small = cv2.resize(image, (proc_w, proc_h), interpolation=cv2.INTER_AREA)
        hsv = cv2.cvtColor(small, cv2.COLOR_BGR2HSV)
        ycrcb = cv2.cvtColor(small, cv2.COLOR_BGR2YCrCb)
        gray = cv2.cvtColor(small, cv2.COLOR_BGR2GRAY)

        # Fire color mask: bright yellow-orange-red flame pixels (HSV + YCrCb + R>G>B)
        b, g, r = cv2.split(small)
        lower_fire1 = cv2.inRange(hsv, (0, 110, 180), (28, 255, 255))
        lower_fire2 = cv2.inRange(hsv, (168, 110, 180), (180, 255, 255))
        hsv_fire = cv2.bitwise_or(lower_fire1, lower_fire2)

        ycrcb_fire = ((ycrcb[:, :, 1] > 148) & (ycrcb[:, :, 2] < 125) & (ycrcb[:, :, 0] > 135)).astype(np.uint8) * 255
        rgb_fire = ((r > g) & (g >= b) & (r > 175)).astype(np.uint8) * 255
        fire_mask = cv2.bitwise_and(hsv_fire, cv2.bitwise_and(ycrcb_fire, rgb_fire))

        kernel = np.ones((3, 3), np.uint8)
        fire_mask = cv2.morphologyEx(fire_mask, cv2.MORPH_OPEN, kernel)
        fire_mask = cv2.morphologyEx(fire_mask, cv2.MORPH_DILATE, kernel)

        # Smoke color mask: low-saturation gray/white haze
        smoke_mask = (
            (hsv[:, :, 1] < 45)
            & (hsv[:, :, 2] >= 95)
            & (hsv[:, :, 2] <= 225)
            & (np.abs(r.astype(np.int16) - g.astype(np.int16)) < 25)
            & (np.abs(g.astype(np.int16) - b.astype(np.int16)) < 25)
        ).astype(np.uint8) * 255
        smoke_mask = cv2.morphologyEx(smoke_mask, cv2.MORPH_OPEN, kernel)

        # Temporal flicker analysis inside candidate regions
        prev = self._fire_history.get(camera_id)
        now = time.monotonic()
        flicker_score = 0.0
        if prev is not None and (now - prev["time"]) < 2.0:
            diff = cv2.absdiff(gray, prev["gray"])
            union_mask = cv2.bitwise_or(fire_mask, prev["fire_mask"])
            fire_pixels = int(np.count_nonzero(union_mask))
            if fire_pixels > 0:
                masked_diff = diff[union_mask > 0]
                mean_delta = float(np.mean(masked_diff))
                area_delta = abs(int(np.count_nonzero(fire_mask)) - prev["fire_area"]) / max(1, fire_pixels)
                # Normalize flicker into [0, 1]
                flicker_score = min(1.0, (mean_delta / 25.0) * 0.7 + min(1.0, area_delta * 2.0) * 0.3)
            else:
                smoke_pixels = int(np.count_nonzero(smoke_mask))
                if smoke_pixels > 0:
                    mean_smoke_delta = float(np.mean(diff[smoke_mask > 0]))
                    flicker_score = min(1.0, mean_smoke_delta / 22.0)

        fire_area = int(np.count_nonzero(fire_mask))
        smoke_area = int(np.count_nonzero(smoke_mask))
        self._fire_history[camera_id] = {
            "gray": gray,
            "fire_mask": fire_mask,
            "fire_area": fire_area,
            "time": now,
        }

        frame_area = float(proc_w * proc_h)
        fire_ratio = fire_area / frame_area
        smoke_ratio = smoke_area / frame_area

        # Find largest fire contour bounding box scaled to original image
        best_box = None
        best_area = 0.0
        active_mask = fire_mask if fire_ratio >= 0.004 else smoke_mask
        contours, _ = cv2.findContours(active_mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
        for contour in contours:
            area = cv2.contourArea(contour)
            if area > best_area and area >= 35:
                best_area = area
                x, y, w, h = cv2.boundingRect(contour)
                sx = orig_w / float(proc_w)
                sy = orig_h / float(proc_h)
                best_box = [
                    round(x * sx, 1),
                    round(y * sy, 1),
                    round((x + w) * sx, 1),
                    round((y + h) * sy, 1),
                ]

        # Optional YOLO fire model check
        yolo_conf = 0.0
        yolo_type = None
        yolo_box = None
        fire_model = self._ensure_fire_model()
        if fire_model is not None:
            try:
                results = fire_model.predict(image, imgsz=320, conf=0.35, verbose=False)
                for res in results:
                    if res.boxes is None:
                        continue
                    names = getattr(res, "names", {}) or {}
                    for box_obj in res.boxes:
                        conf = float(box_obj.conf[0])
                        cls_id = int(box_obj.cls[0])
                        label = str(names.get(cls_id, "fire")).lower()
                        if conf > yolo_conf and ("fire" in label or "smoke" in label or "flame" in label or len(names) <= 2):
                            yolo_conf = conf
                            yolo_type = "smoke" if "smoke" in label else "fire"
                            yolo_box = [float(v) for v in box_obj.xyxy[0].cpu().numpy()[:4]]
            except Exception:
                pass

        # Fuse YOLO fire model + color + temporal flicker
        color_fire = fire_ratio >= 0.004 and best_box is not None
        color_smoke = smoke_ratio >= 0.05 and best_box is not None and flicker_score >= 0.25
        has_flicker = flicker_score >= 0.16

        if yolo_conf >= 0.35:
            detected = True
            kind = yolo_type or "fire"
            confidence = min(0.99, yolo_conf * 0.7 + min(0.3, flicker_score * 0.3 + (0.15 if color_fire else 0.0)))
            box_out = yolo_box or best_box
        elif color_fire and has_flicker:
            detected = True
            kind = "fire"
            confidence = min(0.95, 0.45 + min(0.25, fire_ratio * 6.0) + flicker_score * 0.3)
            box_out = best_box
        elif color_smoke:
            detected = True
            kind = "smoke"
            confidence = min(0.85, 0.4 + flicker_score * 0.35)
            box_out = best_box
        else:
            detected = False
            kind = None
            confidence = 0.0
            box_out = None

        return {
            "detected": detected,
            "type": kind,
            "confidence": round(float(confidence), 3),
            "box": box_out,
            "flicker": round(float(flicker_score), 3),
            "fire_ratio": round(float(fire_ratio), 4),
            "yolo_used": fire_model is not None,
        }

    def status(self) -> Dict[str, Any]:
        pose_backend = self._ensure_pose_model()
        fire_model = self._ensure_fire_model()
        return {
            "pose_available": pose_backend is not None,
            "pose_backend": pose_backend,
            "fire_available": True,  # OpenCV color + flicker always available offline
            "fire_yolo_loaded": fire_model is not None,
        }
