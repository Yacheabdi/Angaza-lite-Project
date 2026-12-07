import { Router } from "express";
import crypto from "node:crypto";
import { db, now } from "../db.js";
import { requireAuth } from "../auth.js";
const router = Router();
router.get("/", (req, res) => {
const { search = "", category = "" } = req.query;
const clauses = [];
const params = [];
if (search) {
clauses.push("(title LIKE ? OR description LIKE ?)");
params.push(`%${search}%`, `%${search}%`);
}
if (category && category !== "all") {
clauses.push("category = ?");
params.push(category);
}
const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
const listings = db.prepare(`SELECT * FROM listings ${where} ORDER BY created_at DESC`).all(...params);
const categories = db.prepare("SELECT DISTINCT category FROM listings ORDER BY category").all().map((row) => row.category);
return res.json({ listings, categories });
});
router.post("/", requireAuth, (req, res) => {
const { title, description, price, category, seller, contact, image } = req.body || {};
if (!title || !seller) return res.status(400).json({ error: "Title and seller are required" });
const id = crypto.randomUUID();
db.prepare(`
INSERT INTO listings (id, title, description, price, category, seller, contact, image, created_at)
VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
`).run(id, title, description || "", Number(price) || 0, category || "general", seller, contact || "",
image || "", now());
return res.status(201).json({ id, title });
});
router.delete("/:id", requireAuth, (req, res) => {
const result = db.prepare("DELETE FROM listings WHERE id = ?").run(req.params.id);
if (!result.changes) return res.status(404).json({ error: "Listing not found" });
return res.json({ message: "Listing deleted" });
});
export default router;