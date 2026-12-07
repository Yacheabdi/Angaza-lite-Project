import { Router } from "express";
import multer from "multer";
import { db, parseJson } from "../db.js";
import { requireAuth } from "../auth.js";
import { detectFrame } from "../services/aiClient.js";
import { matchFace, inAnyZone } from "../services/matcher.js";
import { updateTracks } from "../services/tracker.js";
import { pushFrame } from "../services/videoBuffer.js";
import { evaluateActions } from "../services/actionDetector.js";
import { triggerAlert } from "../services/alertManager.js";

const router = Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 6 * 1024 * 1024 } });
const votes = new Map();
const cooldowns = new Map();

function loadPeople() {
  const rows = db.prepare("SELECT * FROM people").all();
  const vectors = db.prepare("SELECT person_id, vector FROM embeddings").all();
  return rows.map((person) => ({
    ...person,
    embeddings: vectors
      .filter((vector) => vector.person_id === person.id)
      .map((vector) => parseJson(vector.vector, [])),
  }));
}

function loadZones(cameraId) {
  return db
    .prepare("SELECT * FROM zones WHERE camera_id = ?")
    .all(cameraId)
    .map((zone) => ({
      ...zone,
      points: parseJson(zone.points, []),
      schedule: parseJson(zone.schedule, null),
    }));
}

router.post("/", requireAuth, upload.single("frame"), async (req, res, next) => {
  try {
    const cameraId = req.body.camera_id || req.query.camera_id;
    if (!cameraId) return res.status(400).json({ error: "camera_id is required" });
    const camera = db.prepare("SELECT * FROM cameras WHERE id = ?").get(cameraId);
    if (!camera) return res.status(404).json({ error: "Camera not found" });
    if (!req.file) return res.status(400).json({ error: "frame image is required" });

    const timestamp = Date.now();
    // Push every incoming frame to the camera's 10-sec rolling RAM circular buffer
    pushFrame(cameraId, req.file.buffer, timestamp);

    const ai = await detectFrame(req.file.buffer, cameraId);
    const people = loadPeople();
    const frameWidth = ai.width || 640;
    const frameHeight = ai.height || 480;

    const scaledZones = loadZones(cameraId).map((zone) => ({
      ...zone,
      points: (Array.isArray(zone.points) ? zone.points : []).map((point) => [
        point[0] * frameWidth,
        point[1] * frameHeight,
      ]),
    }));

    // General alert-filtering zones restrict face alerts; Door/Gate/Restricted zones are evaluated by action rules
    const generalZones = scaledZones.filter(
      (z) => !z.zone_type || z.zone_type === "general"
    );

    const detected = (ai.faces || []).map((face) => {
      const identity = matchFace(face.embedding || [], people);
      const watchlist =
        identity.watchlist ||
        Boolean(identity.personId && people.find((p) => p.id === identity.personId)?.watchlist);
      return {
        ...face,
        identity: { ...identity, watchlist },
        allowed: generalZones.length ? inAnyZone(face.box || [0, 0, 0, 0], generalZones) : true,
      };
    });

    const visible = detected.filter((face) => face.allowed);

    // Keep existing DeepSORT/tracker track_id logic untouched
    const tracks = updateTracks(
      cameraId,
      visible.map((face) => ({
        box: face.box,
        embedding: face.embedding,
        score: face.score,
        confidence: face.score || face.identity?.score || 0,
        identity: face.identity,
      })),
      timestamp
    );

    // Evaluate Task 2 action rules using existing track_ids + poses + fire + zones
    const { events: actionEvents, enrichedTracks } = evaluateActions({
      cameraId,
      tracks,
      poses: ai.poses || [],
      fire: ai.fire,
      zones: scaledZones,
      frameWidth,
      frameHeight,
      nowMs: timestamp,
    });

    const io = req.app.get("io");
    const payload = {
      camera_id: cameraId,
      tracks: enrichedTracks,
      poses: ai.poses || [],
      fire: ai.fire,
      zones: scaledZones,
      frame_width: frameWidth,
      frame_height: frameHeight,
      available: ai.available,
      pose_available: ai.pose_available,
      pose_backend: ai.pose_backend,
      fire_available: ai.fire_available,
      inference_ms: ai.inference_ms,
    };
    io.emit("detection", payload);

    // 1. Face alerts (Unknown / Watchlist) using existing track_id & 10s video clip
    for (let i = 0; i < visible.length; i += 1) {
      const face = visible[i];
      const track = tracks[i];
      const shouldAlert = face.identity.watchlist || face.identity.label === "UNKNOWN";
      if (!shouldAlert) continue;

      const key = `${cameraId}:${face.identity.label}:${face.identity.personId || "unknown"}`;
      const window = (votes.get(key) || []).filter((time) => timestamp - time < 3000);
      window.push(timestamp);
      votes.set(key, window);

      const cooled = timestamp - (cooldowns.get(key) || 0) < 30000;
      if (window.length < 2 || cooled) continue;
      cooldowns.set(key, timestamp);

      const alertType = face.identity.watchlist ? "WATCHLIST" : face.identity.label;
      triggerAlert({
        camera,
        alertType,
        identity: face.identity.name,
        personId: face.identity.personId,
        trackId: track?.id || null,
        confidence: face.identity.score,
        box: face.box,
        frameBuffer: req.file.buffer,
        details: { rule: "face_recognition", face_label: face.identity.label },
        io,
        alertTime: timestamp,
      });
    }

    // 2. Action alerts (Break-in, Fire, Fall, Fight, Restricted Zone) -> ALL trigger 10s video clip
    for (const action of actionEvents) {
      const key = `${cameraId}:ACTION:${action.alert_type}:${action.track_id || "scene"}`;
      const cooled = timestamp - (cooldowns.get(key) || 0) < 30000;
      if (cooled) continue;
      cooldowns.set(key, timestamp);

      triggerAlert({
        camera,
        alertType: action.alert_type,
        identity: action.identity,
        personId: action.person_id || null,
        trackId: action.track_id || null,
        confidence: action.confidence,
        box: action.box,
        frameBuffer: req.file.buffer,
        details: action.details,
        io,
        alertTime: timestamp,
      });
    }

    return res.json(payload);
  } catch (error) {
    next(error);
  }
});

export default router;
