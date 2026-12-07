from concurrent.futures import ThreadPoolExecutor
import os
import threading
import time
from typing import Any, Dict, List, Optional, Tuple

import cv2
import numpy as np
from fastapi import FastAPI, File, Form, UploadFile
from fastapi.middleware.cors import CORSMiddleware

from action_detector import ActionDetector

app = FastAPI(title="Angaza Lite AI")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

_face_app = None
_model_error = None
_model_error_at = 0.0
MODEL_RETRY_SECONDS = 10.0

# Non-blocking per-camera face cache keeps live webcam throughput > 15 FPS on CPU
FACE_CACHE_MS = float(os.getenv("FACE_CACHE_MS", "200"))
_face_cache: Dict[str, Dict[str, Any]] = {}
_face_inflight: set[str] = set()
_cache_lock = threading.Lock()
_executor = ThreadPoolExecutor(max_workers=4)

action_detector = ActionDetector()


def model_root():
    override = os.getenv("INSIGHTFACE_ROOT")
    if override:
        return override
    base = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "data"))
    nested = os.path.join(base, "angaza_data", "models")
    if os.path.isdir(os.path.join(nested, "models", "buffalo_l")):
        return nested
    return base


def face_app():
    global _face_app, _model_error, _model_error_at
    if _face_app is not None:
        return _face_app
    if _model_error is not None and time.monotonic() - _model_error_at < MODEL_RETRY_SECONDS:
        raise RuntimeError(_model_error)
    try:
        from insightface.app import FaceAnalysis

        root = model_root()
        det_size = int(os.getenv("FACE_DET_SIZE", "480"))
        analyzer = FaceAnalysis(name="buffalo_l", root=root, providers=["CPUExecutionProvider"])
        analyzer.prepare(ctx_id=0, det_size=(det_size, det_size))
        _face_app = analyzer
        _model_error = None
        return _face_app
    except Exception as exc:
        _model_error = str(exc)
        _model_error_at = time.monotonic()
        raise


def decode(data: bytes):
    array = np.frombuffer(data, np.uint8)
    image = cv2.imdecode(array, cv2.IMREAD_COLOR)
    if image is None:
        raise ValueError("Invalid image")
    return image


def normalize(vector):
    value = np.asarray(vector, dtype=np.float32)
    norm = np.linalg.norm(value)
    return (value / norm).tolist() if norm else value.tolist()


def _run_face_detection(image: np.ndarray) -> Tuple[List[Dict[str, Any]], bool, Optional[str]]:
    try:
        analyzer = face_app()
        faces = analyzer.get(image)
        result = []
        for face in faces:
            box = [float(value) for value in face.bbox[:4]]
            result.append({
                "box": box,
                "embedding": normalize(face.embedding),
                "score": float(face.det_score),
                "age": int(face.age) if getattr(face, "age", None) is not None else None,
            })
        return result, True, None
    except Exception as exc:
        return [], False, str(exc)


def _refresh_face_cache(camera_id: str, image: np.ndarray) -> None:
    try:
        faces, available, error = _run_face_detection(image)
        with _cache_lock:
            _face_cache[camera_id] = {
                "faces": faces,
                "available": available,
                "error": error,
                "updated_at": time.monotonic(),
            }
    finally:
        with _cache_lock:
            _face_inflight.discard(camera_id)


@app.get("/health")
def health():
    action_info = action_detector.status()
    try:
        face_app()
        return {"available": True, "model": "buffalo_l", **action_info}
    except Exception as exc:
        return {"available": False, "error": str(exc), **action_info}


@app.post("/embed")
async def embed(files: List[UploadFile] = File(...)):
    try:
        analyzer = face_app()
        embeddings = []
        for upload in files:
            image = decode(await upload.read())
            faces = analyzer.get(image)
            if not faces:
                continue
            best = max(
                faces,
                key=lambda face: float((face.bbox[2] - face.bbox[0]) * (face.bbox[3] - face.bbox[1])),
            )
            embeddings.append(normalize(best.embedding))
        return {"embeddings": embeddings, "count": len(embeddings), "available": True}
    except Exception as exc:
        return {"embeddings": [], "count": 0, "available": False, "error": str(exc)}


@app.post("/detect")
async def detect(
    frame: UploadFile = File(...),
    camera_id: Optional[str] = Form(default=None),
):
    started = time.monotonic()
    try:
        image = decode(await frame.read())
        height, width = image.shape[:2]

        # Run fast fire/smoke + pose estimation in parallel
        pose_future = _executor.submit(action_detector.detect_poses, image)
        fire_future = _executor.submit(action_detector.detect_fire_smoke, image, camera_id or "default")

        faces: List[Dict[str, Any]] = []
        face_available = False
        face_error: Optional[str] = None

        if not camera_id or FACE_CACHE_MS <= 0:
            faces, face_available, face_error = _run_face_detection(image)
        else:
            now_mono = time.monotonic()
            with _cache_lock:
                cached = _face_cache.get(camera_id)
                inflight = camera_id in _face_inflight
                fresh = cached is not None and ((now_mono - cached["updated_at"]) * 1000.0) < FACE_CACHE_MS

            if cached is None:
                # First frame for this camera: run synchronously so first response has faces
                faces, face_available, face_error = _run_face_detection(image)
                with _cache_lock:
                    _face_cache[camera_id] = {
                        "faces": faces,
                        "available": face_available,
                        "error": face_error,
                        "updated_at": time.monotonic(),
                    }
            else:
                faces = cached["faces"]
                face_available = cached["available"]
                face_error = cached["error"]
                if not fresh and not inflight:
                    with _cache_lock:
                        _face_inflight.add(camera_id)
                    _executor.submit(_refresh_face_cache, camera_id, image.copy())

        poses, pose_available, pose_backend = pose_future.result()
        fire = fire_future.result()

        elapsed_ms = round((time.monotonic() - started) * 1000.0, 2)
        payload: Dict[str, Any] = {
            "faces": faces,
            "poses": poses,
            "fire": fire,
            "width": width,
            "height": height,
            "available": face_available,
            "pose_available": pose_available,
            "pose_backend": pose_backend,
            "fire_available": True,
            "inference_ms": elapsed_ms,
        }
        if face_error:
            payload["error"] = face_error
        return payload
    except Exception as exc:
        return {
            "faces": [],
            "poses": [],
            "fire": {"detected": False, "type": None, "confidence": 0.0, "box": None, "flicker": 0.0},
            "width": 640,
            "height": 480,
            "available": False,
            "pose_available": False,
            "fire_available": False,
            "error": str(exc),
        }


if __name__ == "__main__":
    import uvicorn

    port = int(os.getenv("AI_PORT", "8001"))
    uvicorn.run("main:app", host="0.0.0.0", port=port, reload=False)
