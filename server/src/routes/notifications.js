import { Router } from "express";
import { getSetting, setSetting } from "../db.js";
import { requireAuth, requireRole } from "../auth.js";
import { sendNotification } from "../services/notify.js";
const router = Router();
const defaults = { telegramBotToken: "", telegramChatId: "", webhookUrl: "", email: "" };
router.use(requireAuth);
router.get("/", (req, res) => res.json(getSetting("notifications", defaults)));
router.post("/", requireRole("manager"), (req, res) => {
const next = { ...defaults, ...getSetting("notifications", {}), ...(req.body || {}) };
setSetting("notifications", next);
return res.json(next);
});
router.post("/test", requireRole("manager"), async (req, res) => {
const result = await sendNotification("Angaza Lite test notification", { source: "settings-test" });
return res.json(result);
});
export default router;