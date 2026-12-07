import { Router } from "express";
import crypto from "node:crypto";
import { db, now } from "../db.js";
import { requireAuth, requireRole } from "../auth.js";

const router = Router();
const fpsLimit = (value) => {
  const number = Number.parseInt(value, 10);
  return Number.isFinite(number) ? Math.min(Math.max(number, 1), 30) : 20;
};

router.use(requireAuth);

router.get("/", (req, res) => {
  const cameras = db
    .prepare(`
      SELECT c.*, (SELECT COUNT(*) FROM zones z WHERE z.camera_id = c.id) AS zone_count
      FROM cameras c ORDER BY c.created_at DESC
    `)
    .all();
  return res.json(cameras);
});

router.post("/", requireRole("manager"), (req, res) => {
  const { name, source, location, fps_limit } = req.body || {};
  if (!name || !source) return res.status(400).json({ error: "Name and source are required" });
  const id = crypto.randomUUID();
  const fps = fpsLimit(fps_limit);
  db.prepare(`
    INSERT INTO cameras (id, name, source, location, fps_limit, enabled, created_at)
    VALUES (?, ?, ?, ?, ?, 1, ?)
  `).run(id, name, source, location || "", fps, now());
  return res.status(201).json({ id, name, source, location, fps_limit: fps, enabled: 1 });
});

router.put("/:id", requireRole("manager"), (req, res) => {
  const camera = db.prepare("SELECT * FROM cameras WHERE id = ?").get(req.params.id);
  if (!camera) return res.status(404).json({ error: "Camera not found" });
  const next = {
    name: req.body.name ?? camera.name,
    source: req.body.source ?? camera.source,
    location: req.body.location ?? camera.location,
    fps_limit: fpsLimit(req.body.fps_limit ?? camera.fps_limit),
    enabled: req.body.enabled === undefined ? camera.enabled : Number(Boolean(req.body.enabled)),
  };
  db.prepare("UPDATE cameras SET name = ?, source = ?, location = ?, fps_limit = ?, enabled = ? WHERE id = ?").run(
    next.name,
    next.source,
    next.location,
    next.fps_limit,
    next.enabled,
    camera.id
  );
  return res.json(next);
});

router.delete("/:id", requireRole("manager"), (req, res) => {
  const result = db.prepare("DELETE FROM cameras WHERE id = ?").run(req.params.id);
  if (!result.changes) return res.status(404).json({ error: "Camera not found" });
  return res.json({ message: "Camera deleted" });
});

export default router;
