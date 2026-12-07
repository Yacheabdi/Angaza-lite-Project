import { useEffect, useState } from "react";
import { api } from "../api.js";
const defaults = { telegramBotToken: "", telegramChatId: "", webhookUrl: "", email: "" };
export default function NotificationSettings() {
const [settings, setSettings] = useState(defaults);
const [message, setMessage] = useState("");
const [error, setError] = useState("");
useEffect(() => {
api("/api/notifications").then((data) => setSettings({ ...defaults, ...data })).catch((error) =>
setError(error.message));
}, []);
const save = async (event) => {
event.preventDefault();
setError("");
setMessage("");
try {
const result = await api("/api/notifications", { method: "POST", body: JSON.stringify(settings) });
setSettings(result);
setMessage("Notification settings saved");
} catch (err) {
setError(err.message);
}
};
const test = async () => {
setError("");
try {
const result = await api("/api/notifications/test", { method: "POST" });
setMessage(`Telegram: ${result.telegram ? "sent" : "not configured"} · Webhook: ${result.webhook ?
"sent" : "not configured"}`);
} catch (err) {
setError(err.message);
}
};
return (
<div>
<div className="page-head"><div><h1>Notifications</h1><p>Telegram and webhook alerts are sent by
the Node server when an alert is confirmed.</p></div></div>
{error && <div className="error">{error}</div>}
{message && <div className="notice">{message}</div>}
<form className="card" onSubmit={save} style={{ maxWidth: 720 }}>
<div className="field"><label>Telegram bot token</label><input value={settings.telegramBotToken}
onChange={(event) => setSettings({ ...settings, telegramBotToken: event.target.value })} /></div>
<div className="field"><label>Telegram chat id</label><input value={settings.telegramChatId}
onChange={(event) => setSettings({ ...settings, telegramChatId: event.target.value })} /></div>
<div className="field"><label>Webhook URL</label><input value={settings.webhookUrl}
onChange={(event) => setSettings({ ...settings, webhookUrl: event.target.value })} /></div>
<div className="field"><label>Email for reports</label><input value={settings.email}
onChange={(event) => setSettings({ ...settings, email: event.target.value })} /></div>
<div className="actions">
<button className="btn" type="submit">Save settings</button>
<button className="btn btn-secondary" type="button" onClick={test}>Send test</button>
</div>
</form>
</div>
);
}