import { Router } from "express";
import crypto from "node:crypto";
import { db, now } from "../db.js";
import { hashPassword, comparePassword, signToken, requireAuth } from "../auth.js";
const router = Router();
router.get("/setup", (req, res) => {
const count = db.prepare("SELECT COUNT(*) AS count FROM users").get().count;
return res.json({ setup: count > 0 });
});
router.post("/setup", (req, res) => {
const count = db.prepare("SELECT COUNT(*) AS count FROM users").get().count;
if (count > 0) return res.status(400).json({ error: "Setup already complete" });
const { username, password } = req.body || {};
if (!username || !password || String(password).length < 6) {
return res.status(400).json({ error: "Username and a 6+ character password are required" });
}
const id = crypto.randomUUID();
db.prepare(`
INSERT INTO users (id, username, password, role, telegram_chat_id, created_at)
VALUES (?, ?, ?, 'admin', NULL, ?)
`).run(id, username, hashPassword(password), now());
const user = { id, username, role: "admin" };
return res.status(201).json({ token: signToken(user), user });
});
router.post("/login", (req, res) => {
const { username, password } = req.body || {};
const user = db.prepare("SELECT * FROM users WHERE username = ?").get(username);
if (!user || !comparePassword(String(password || ""), user.password)) {
return res.status(401).json({ error: "Wrong username or password" });
}
const safe = { id: user.id, username: user.username, role: user.role };
return res.json({ token: signToken(safe), user: safe });
});
router.get("/me", requireAuth, (req, res) => {
const user = db.prepare("SELECT id, username, role, telegram_chat_id FROM users WHERE id= ?").get(req.user.id);
if (!user) return res.status(404).json({ error: "User not found" });
return res.json(user);
});
export default router;