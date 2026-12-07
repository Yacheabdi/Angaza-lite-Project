import { Router } from "express";
import crypto from "node:crypto";
import { db, now } from "../db.js";
import { hashPassword, requireAuth, requireRole } from "../auth.js";
const router = Router();
const roles = new Set(["viewer", "guard", "manager", "admin"]);
router.use(requireAuth);
router.get("/", requireRole("manager"), (req, res) => {
const users = db.prepare("SELECT id, username, role, telegram_chat_id, created_at FROM users ORDER BY created_at").all();
return res.json(users);
});
router.post("/", requireRole("admin"), (req, res) => {
const { username, password, role = "guard", telegram_chat_id } = req.body || {};
if (!username || !password) return res.status(400).json({ error: "Username and password arerequired" });
if (!roles.has(role)) return res.status(400).json({ error: "Invalid role" });
const id = crypto.randomUUID();
try {
db.prepare(`
INSERT INTO users (id, username, password, role, telegram_chat_id, created_at)
VALUES (?, ?, ?, ?, ?, ?)
`).run(id, username, hashPassword(password), role, telegram_chat_id || null, now());
} catch (error) {
if (error.code === "SQLITE_CONSTRAINT_UNIQUE") {
return res.status(400).json({ error: "Username already exists" });
}
throw error;
}
return res.status(201).json({ id, username, role, telegram_chat_id });
});
router.put("/:id", requireRole("admin"), (req, res) => {
const user = db.prepare("SELECT * FROM users WHERE id = ?").get(req.params.id);
if (!user) return res.status(404).json({ error: "User not found" });
const password = req.body.password ? hashPassword(req.body.password) : user.password;
const role = req.body.role || user.role;
if (!roles.has(role)) return res.status(400).json({ error: "Invalid role" });
db.prepare("UPDATE users SET password = ?, role = ?, telegram_chat_id = ? WHERE id = ?")
.run(password, role, req.body.telegram_chat_id ?? user.telegram_chat_id, user.id);
return res.json({ message: "User updated" });
});
router.delete("/:id", requireRole("admin"), (req, res) => {
if (req.params.id === req.user.id) return res.status(400).json({ error: "You cannot delete your ownaccount" });
const result = db.prepare("DELETE FROM users WHERE id = ?").run(req.params.id);
if (!result.changes) return res.status(404).json({ error: "User not found" });
return res.json({ message: "User deleted" });
});
export default router;
