import { Router } from "express";
import { getSetting, setSetting } from "../db.js";
import { requireAuth, requireRole } from "../auth.js";
import { sendNotification } from "../services/notify.js";

const router = Router();
const defaults = {
  publicBaseUrl: "http://localhost:3000",
  telegramBotToken: "",
  telegramChatId: "",
  webhookUrl: "",
  whatsappTo: "",
  whatsappWebhookUrl: "",
  smsTo: "",
  smsWebhookUrl: "",
  twilioAccountSid: "",
  twilioAuthToken: "",
  twilioWhatsappFrom: "",
  twilioSmsFrom: "",
  email: "",
};

router.use(requireAuth);
router.get("/", (req, res) => res.json({ ...defaults, ...getSetting("notifications", {}) }));

router.post("/", requireRole("manager"), (req, res) => {
  const next = { ...defaults, ...getSetting("notifications", {}), ...(req.body || {}) };
  setSetting("notifications", next);
  return res.json(next);
});

router.post("/test", requireRole("manager"), async (req, res) => {
  const result = await sendNotification("Angaza Lite test notification (video & action alerts enabled)", {
    source: "settings-test",
  });
  return res.json(result);
});

export default router;
