import { Router } from "express";
import crypto from "node:crypto";
import { db, now, parseJson } from "../db.js";
import { requireAuth, requireRole } from "../auth.js";
const router = Router();
router.use(requireAuth);
router.get("/cameras/:cameraId/zones", (req, res) => {
const zones = db.prepare("SELECT * FROM zones WHERE camera_id = ? ORDER BY created_at")
.all(req.params.cameraId)
.map((zone) => ({ ...zone, points: parseJson(zone.points, []) }));
return res.json(zones);
});
router.post("/cameras/:cameraId/zones", requireRole("guard"), (req, res) => {
const { name, points } = req.body || {};
if (!db.prepare("SELECT 1 FROM cameras WHERE id = ?").get(req.params.cameraId)) {
return res.status(404).json({ error: "Camera not found" });
}
if (!Array.isArray(points) || points.length < 3) {
return res.status(400).json({ error: "A zone needs at least three points" });
}
const id = crypto.randomUUID();
db.prepare("INSERT INTO zones (id, camera_id, name, points, created_at) VALUES (?, ?, ?, ?, ?)")
.run(id, req.params.cameraId, name || `Zone ${Date.now()}`, JSON.stringify(points), now());
return res.status(201).json({ id, name: name || `Zone ${Date.now()}`, points });
});
router.delete("/:id", requireRole("guard"), (req, res) => {
const result = db.prepare("DELETE FROM zones WHERE id = ?").run(req.params.id);
if (!result.changes) return res.status(404).json({ error: "Zone not found" });
return res.json({ message: "Zone deleted" });
});
export default router;