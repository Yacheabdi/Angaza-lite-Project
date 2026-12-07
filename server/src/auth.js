import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
const secret = process.env.JWT_SECRET || "angaza-lite-dev-secret-change-me";
const hierarchy = { viewer: 0, guard: 1, manager: 2, admin: 3 };
export const hashPassword = (password) => bcrypt.hashSync(password, 10);
export const comparePassword = (password, hash) => bcrypt.compareSync(password, hash);
export const signToken = (user) => jwt.sign(
{ id: user.id, username: user.username, role: user.role },
secret,
{ expiresIn: "12h" }
);
export const requireAuth = (req, res, next) => {
const header = req.headers.authorization || "";
const token = header.startsWith("Bearer ") ? header.slice(7) : null;
if (!token) return res.status(401).json({ error: "Login required" });
try {
req.user = jwt.verify(token, secret);
next();
} catch {
return res.status(401).json({ error: "Invalid or expired token" });
}
};
export const requireRole = (role) => (req, res, next) => {
if (!req.user) return requireAuth(req, res, () => requireRole(role)(req, res, next));
const level = hierarchy[req.user.role] ?? -1;
if (level < (hierarchy[role] ?? 99)) {
return res.status(403).json({ error: `${role} role required` });
}
next();
};