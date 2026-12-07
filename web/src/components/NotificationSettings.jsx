import { useEffect, useState } from "react";
import { api } from "../api.js";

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

export default function NotificationSettings() {
  const [settings, setSettings] = useState(defaults);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    api("/api/notifications")
      .then((data) => setSettings({ ...defaults, ...data }))
      .catch((error) => setError(error.message));
  }, []);

  const save = async (event) => {
    event.preventDefault();
    setError("");
    setMessage("");
    try {
      const result = await api("/api/notifications", {
        method: "POST",
        body: JSON.stringify(settings),
      });
      setSettings({ ...defaults, ...result });
      setMessage("Notification settings saved");
    } catch (err) {
      setError(err.message);
    }
  };

  const test = async () => {
    setError("");
    try {
      const result = await api("/api/notifications/test", { method: "POST" });
      setMessage(
        `Telegram: ${result.telegram ? "sent" : "not configured"} · WhatsApp: ${
          result.whatsapp ? "sent" : "not configured"
        } · SMS: ${result.sms ? "sent" : "not configured"} · Webhook: ${
          result.webhook ? "sent" : "not configured"
        }`
      );
    } catch (err) {
      setError(err.message);
    }
  };

  const field = (label, key, type = "text", placeholder = "") => (
    <div className="field">
      <label>{label}</label>
      <input
        type={type}
        placeholder={placeholder}
        value={settings[key] || ""}
        onChange={(event) => setSettings({ ...settings, [key]: event.target.value })}
      />
    </div>
  );

  return (
    <div>
      <div className="page-head">
        <div>
          <h1>Notifications</h1>
          <p>
            Every alert sends a 10-second MP4 clip (5s before + 5s after) and snapshot via Telegram, WhatsApp, SMS, Webhook, and Dashboard.
          </p>
        </div>
      </div>

      {error && <div className="error">{error}</div>}
      {message && <div className="notice">{message}</div>}

      <form className="card" onSubmit={save} style={{ maxWidth: 820 }}>
        {field("Public server URL (for playable video links)", "publicBaseUrl", "text", "http://localhost:3000")}

        <div className="form-row">
          {field("WhatsApp recipient number", "whatsappTo", "text", "+2547...")}
          {field("WhatsApp webhook / bridge URL", "whatsappWebhookUrl", "text", "http://localhost:4000/whatsapp")}
          {field("SMS recipient number", "smsTo", "text", "+2547...")}
          {field("SMS webhook / gateway URL", "smsWebhookUrl", "text", "http://localhost:4000/sms")}
        </div>

        <div className="form-row">
          {field("Twilio Account SID (optional)", "twilioAccountSid")}
          {field("Twilio Auth Token (optional)", "twilioAuthToken", "password")}
          {field("Twilio WhatsApp From", "twilioWhatsappFrom", "text", "whatsapp:+14155238886")}
          {field("Twilio SMS From", "twilioSmsFrom", "text", "+1...")}
        </div>

        <div className="form-row">
          {field("Telegram bot token", "telegramBotToken")}
          {field("Telegram chat id", "telegramChatId")}
          {field("Generic Webhook URL", "webhookUrl")}
          {field("Email for reports", "email")}
        </div>

        <div className="actions">
          <button className="btn" type="submit">
            Save settings
          </button>
          <button className="btn btn-secondary" type="button" onClick={test}>
            Send test
          </button>
        </div>
      </form>
    </div>
  );
}
