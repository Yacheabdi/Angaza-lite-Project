import { Router } from "express";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import multer from "multer";
import { db, now, cropDir, parseJson } from "../db.js";
import { requireAuth } from "../auth.js";
import { detectFrame } from "../services/aiClient.js";
import { matchFace, inAnyZone } from "../services/matcher.js";
import { updateTracks } from "../services/tracker.js";
import { sendNotification } from "../services/notify.js";
const router = Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 6 * 1024 * 1024 } });
const votes = new Map();
const cooldowns = new Map();
function loadPeople() {
const rows = db.prepare("SELECT * FROM people").all();
const vectors = db.prepare("SELECT person_id, vector FROM embeddings").all();
return rows.map((person) => ({
...person,
embeddings: vectors.filter((vector) => vector.person_id === person.id).map((vector) =>
parseJson(vector.vector, []))
}));
}
function loadZones(cameraId) {
return db.prepare("SELECT * FROM zones WHERE camera_id = ?").all(cameraId)
.map((zone) => ({ ...zone, points: parseJson(zone.points, []) }));
}
router.post("/", requireAuth, upload.single("frame"), async (req, res, next) => {
try {
const cameraId = req.body.camera_id || req.query.camera_id;
if (!cameraId) return res.status(400).json({ error: "camera_id is required" });
const camera = db.prepare("SELECT * FROM cameras WHERE id = ?").get(cameraId);
if (!camera) return res.status(404).json({ error: "Camera not found" });
if (!req.file) return res.status(400).json({ error: "frame image is required" });
const ai = await detectFrame(req.file.buffer);
const people = loadPeople();
const frameWidth = ai.width || 640;
const frameHeight = ai.height || 480;
const zones = loadZones(cameraId).map((zone) => ({
...zone,
points: (Array.isArray(zone.points) ? zone.points : []).map((point) =>
[point[0] * frameWidth, point[1] * frameHeight])
}));
const detected = (ai.faces || []).map((face) => {
const identity = matchFace(face.embedding || [], people);
return {
...face,
identity: { ...identity, watchlist: identity.watchlist || Boolean(identity.personId &&
people.find((p) => p.id === identity.personId)?.watchlist) },
allowed: inAnyZone(face.box || [0, 0, 0, 0], zones)
};
});
const visible = detected.filter((face) => face.allowed);
const tracks = updateTracks(cameraId, visible.map((face) => ({
box: face.box,
embedding: face.embedding,
score: face.score,
confidence: face.score || face.identity?.score || 0,
identity: face.identity
})));
const io = req.app.get("io");
const payload = {
camera_id: cameraId,
tracks,
frame_width: frameWidth,
frame_height: frameHeight,
available: ai.available
};
io.emit("detection", payload);
const timestamp = Date.now();
for (const face of visible) {
const shouldAlert = face.identity.watchlist || face.identity.label === "UNKNOWN";
if (!shouldAlert) continue;
const key = `${cameraId}:${face.identity.label}:${face.identity.personId || "unknown"}`;
const window = (votes.get(key) || []).filter((time) => timestamp - time < 3000);
window.push(timestamp);
votes.set(key, window);
const cooled = timestamp - (cooldowns.get(key) || 0) < 30000;
if (window.length < 2 || cooled) continue;
cooldowns.set(key, timestamp);
const id = crypto.randomUUID();
const crop = `${id}.jpg`;
fs.writeFileSync(path.join(cropDir, crop), req.file.buffer);
const alert = {
id,
camera_id: cameraId,
person_id: face.identity.personId,
identity: face.identity.name,
alert_type: face.identity.watchlist ? "WATCHLIST" : face.identity.label,
confidence: face.identity.score,
box: JSON.stringify(face.box),
crop,
acknowledged: 0,
created_at: now()
};
db.prepare(`
INSERT INTO alerts (id, camera_id, person_id, identity, alert_type, confidence, box, crop,
acknowledged, created_at)
VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?)
`).run(alert.id, alert.camera_id, alert.person_id, alert.identity, alert.alert_type,
alert.confidence, alert.box, alert.crop, alert.created_at);
if (alert.person_id) {
db.prepare("UPDATE people SET last_seen = ? WHERE id = ?").run(alert.created_at, alert.person_id);
}
io.emit("alert", { ...alert, box: face.box });
sendNotification(`Angaza alert: ${alert.alert_type} - ${alert.identity} on ${camera.name}`, alert)
.catch((error) => console.error("Notification failed:", error.message));
}
return res.json(payload);
} catch (error) {
next(error);
}
});
export default router;