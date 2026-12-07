import { Router } from "express";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import multer from "multer";
import { db, now, cropDir } from "../db.js";
import { requireAuth, requireRole } from "../auth.js";
import { embedImages } from "../services/aiClient.js";
const router = Router();
const upload = multer({
storage: multer.memoryStorage(),
limits: { fileSize: 8 * 1024 * 1024, files: 8 }
});
router.post("/", requireAuth, requireRole("manager"), upload.array("files", 8), async (req, res, next) => {
try {
const { name, is_watchlist } = req.body || {};
const files = req.files || [];
if (!name || !files.length) return res.status(400).json({ error: "Name and at least one image arerequired" });
const id = crypto.randomUUID();
const personDir = path.join(cropDir, "enroll", id);
fs.mkdirSync(personDir, { recursive: true });
files.forEach((file, index) => {
const extension = path.extname(file.originalname) || ".jpg";
fs.writeFileSync(path.join(personDir, `${index}${extension}`), file.buffer);
});
const ai = await embedImages(files.map((file) => file.buffer));
const embeddings = Array.isArray(ai.embeddings) ? ai.embeddings : [];
db.prepare(`
INSERT INTO people (id, name, watchlist, sample_count, created_at, last_seen)
VALUES (?, ?, ?, ?, ?, NULL)
`).run(id, name, is_watchlist === "true" || is_watchlist === true ? 1 : 0, files.length, now());
const insert = db.prepare("INSERT INTO embeddings (id, person_id, vector, source, created_at) VALUES(?, ?, ?, ?, ?)");
embeddings.forEach((vector, index) => {
insert.run(crypto.randomUUID(), id, JSON.stringify(vector), `sample-${index}`, now());
});
const warning = ai.available && embeddings.length
? null
: "AI service unavailable; samples saved but no embeddings were generated yet";
return res.status(201).json({ id, name, sample_count: files.length, warning });
} catch (error) {
next(error);
}
});
router.get("/", requireAuth, (req, res) => {
const people = db.prepare(`
SELECT p.id, p.name, p.watchlist, p.sample_count, p.created_at, p.last_seen,
COUNT(e.id) AS embedding_count
FROM people p LEFT JOIN embeddings e ON e.person_id = p.id
GROUP BY p.id ORDER BY p.created_at DESC
`).all().map((person) => ({ ...person, watchlist: Boolean(person.watchlist) }));
return res.json(people);
});
router.put("/:id/watchlist", requireAuth, requireRole("guard"), (req, res) => {
const watchlist = req.body.watchlist === undefined ? req.query.watchlist : req.body.watchlist;
const result = db.prepare("UPDATE people SET watchlist = ? WHERE id = ?")
.run(watchlist === true || watchlist === "true" ? 1 : 0, req.params.id);
if (!result.changes) return res.status(404).json({ error: "Person not found" });
return res.json({ message: "Watchlist updated" });
});
router.delete("/:id", requireAuth, requireRole("manager"), (req, res) => {
const result = db.prepare("DELETE FROM people WHERE id = ?").run(req.params.id);
if (!result.changes) return res.status(404).json({ error: "Person not found" });
return res.json({ message: "Person deleted" });
});
export default router;