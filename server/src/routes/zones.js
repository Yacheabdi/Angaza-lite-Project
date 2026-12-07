import { Router } from "express";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { dataDir, db, now, parseJson } from "../db.js";
import { requireAuth, requireRole } from "../auth.js";

const router = Router();
const VALID_ZONE_TYPES = new Set(["general", "gate", "door", "restricted"]);

function inferZoneType(name, requestedType) {
  if (requestedType && VALID_ZONE_TYPES.has(String(requestedType).toLowerCase())) {
    return String(requestedType).toLowerCase();
  }
  const lower = String(name || "").toLowerCase();
  if (lower.includes("door")) return "door";
  if (lower.includes("gate")) return "gate";
  if (lower.includes("restricted")) return "restricted";
  return "general";
}

function syncZonesJson() {
  try {
    const rows = db.prepare("SELECT * FROM zones ORDER BY camera_id, created_at").all().map((z) => ({
      ...z,
      points: parseJson(z.points, []),
      schedule: parseJson(z.schedule, null),
    }));
    fs.writeFileSync(path.join(dataDir, "zones.json"), JSON.stringify(rows, null, 2));
  } catch (err) {
    console.error("Failed to sync zones.json:", err.message);
  }
}

router.use(requireAuth);

router.get("/cameras/:cameraId/zones", (req, res) => {
  const zones = db
    .prepare("SELECT * FROM zones WHERE camera_id = ? ORDER BY created_at")
    .all(req.params.cameraId)
    .map((zone) => ({
      ...zone,
      points: parseJson(zone.points, []),
      schedule: parseJson(zone.schedule, null),
    }));
  return res.json(zones);
});

router.post("/cameras/:cameraId/zones", requireRole("guard"), (req, res) => {
  const { name, points, zone_type, schedule } = req.body || {};
  if (!db.prepare("SELECT 1 FROM cameras WHERE id = ?").get(req.params.cameraId)) {
    return res.status(404).json({ error: "Camera not found" });
  }
  if (!Array.isArray(points) || points.length < 3) {
    return res.status(400).json({ error: "A zone needs at least three points" });
  }
  const id = crypto.randomUUID();
  const zoneName = name || `Zone ${Date.now()}`;
  const resolvedType = inferZoneType(zoneName, zone_type);
  const resolvedSchedule =
    schedule && schedule.start && schedule.end
      ? schedule
      : resolvedType === "restricted" && !schedule
        ? { start: "22:00", end: "06:00" }
        : null;

  db.prepare(
    "INSERT INTO zones (id, camera_id, name, points, zone_type, schedule, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)"
  ).run(
    id,
    req.params.cameraId,
    zoneName,
    JSON.stringify(points),
    resolvedType,
    resolvedSchedule ? JSON.stringify(resolvedSchedule) : null,
    now()
  );
  syncZonesJson();

  return res.status(201).json({
    id,
    camera_id: req.params.cameraId,
    name: zoneName,
    points,
    zone_type: resolvedType,
    schedule: resolvedSchedule,
  });
});

router.delete("/:id", requireRole("guard"), (req, res) => {
  const result = db.prepare("DELETE FROM zones WHERE id = ?").run(req.params.id);
  if (!result.changes) return res.status(404).json({ error: "Zone not found" });
  syncZonesJson();
  return res.json({ message: "Zone deleted" });
});

export default router;
