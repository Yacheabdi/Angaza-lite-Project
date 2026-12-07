import { Router } from "express";
import { db, parseJson } from "../db.js";
import { requireAuth } from "../auth.js";

const router = Router();
const bounded = (value, fallback, min, max) => {
  const number = Number.parseInt(value, 10);
  return Number.isFinite(number) ? Math.min(Math.max(number, min), max) : fallback;
};

router.use(requireAuth);

router.get("/", (req, res) => {
  const { identity, type } = req.query;
  const limit = bounded(req.query.limit, 50, 1, 200);
  const offset = bounded(req.query.offset, 0, 0, 1000000);
  const clauses = [];
  const params = [];

  if (identity) {
    clauses.push("identity LIKE ?");
    params.push(`%${identity}%`);
  }
  if (type) {
    clauses.push("alert_type = ?");
    params.push(type);
  }

  const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
  params.push(limit, offset);

  const rows = db
    .prepare(`
      SELECT a.*, c.name AS camera_name
      FROM alerts a
      LEFT JOIN cameras c ON c.id = a.camera_id
      ${where.replaceAll("identity", "a.identity").replaceAll("alert_type", "a.alert_type")}
      ORDER BY a.created_at DESC LIMIT ? OFFSET ?
    `)
    .all(...params)
    .map((alert) => ({
      ...alert,
      box: parseJson(alert.box, []),
      details: parseJson(alert.details, null),
    }));

  const total = db
    .prepare(`SELECT COUNT(*) AS count FROM alerts ${where}`)
    .get(...params.slice(0, -2)).count;

  return res.json({ alerts: rows, total });
});

router.post("/:id/ack", (req, res) => {
  const result = db.prepare("UPDATE alerts SET acknowledged = 1 WHERE id = ?").run(req.params.id);
  if (!result.changes) return res.status(404).json({ error: "Alert not found" });
  return res.json({ message: "Alert acknowledged" });
});

export default router;
