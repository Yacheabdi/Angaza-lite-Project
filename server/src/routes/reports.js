import { Router } from "express";
import { db } from "../db.js";
import { requireAuth } from "../auth.js";

const router = Router();
router.use(requireAuth);

router.get("/daily", (req, res) => {
  const rows = db
    .prepare(`
      SELECT substr(created_at, 1, 10) AS day,
      COUNT(*) AS total,
      SUM(CASE WHEN alert_type = 'UNKNOWN' THEN 1 ELSE 0 END) AS unknown,
      SUM(CASE WHEN alert_type = 'WATCHLIST' THEN 1 ELSE 0 END) AS watchlist,
      SUM(CASE WHEN alert_type IN ('BREAK_IN', 'FIRE', 'FALL', 'FIGHT', 'RESTRICTED_ZONE') THEN 1 ELSE 0 END) AS actions
      FROM alerts GROUP BY day ORDER BY day DESC LIMIT 14
    `)
    .all();
  const summary = db
    .prepare(`
      SELECT COUNT(*) AS total,
      SUM(CASE WHEN acknowledged = 1 THEN 1 ELSE 0 END) AS acknowledged
      FROM alerts
    `)
    .get();
  return res.json({ daily: rows, summary });
});

router.get("/daily/csv", (req, res) => {
  const rows = db
    .prepare("SELECT created_at, camera_id, track_id, identity, alert_type, confidence, clip FROM alerts ORDER BY created_at DESC")
    .all();
  const lines = [
    "created_at,camera_id,track_id,identity,alert_type,confidence,clip",
    ...rows.map((row) =>
      [row.created_at, row.camera_id, row.track_id, row.identity, row.alert_type, row.confidence, row.clip]
        .map((value) => `"${String(value ?? "").replaceAll('"', '""')}"`)
        .join(",")
    ),
  ];
  res.setHeader("Content-Type", "text/csv");
  res.setHeader("Content-Disposition", "attachment; filename=angaza-daily.csv");
  return res.send(lines.join("\n"));
});

export default router;
