import { getSetting } from "../db.js";
function telegramMessage(settings, text) {
const token = settings.telegramBotToken;
const chat = settings.telegramChatId;
if (!token || !chat) return Promise.resolve(false);
return fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
method: "POST",
headers: { "Content-Type": "application/json" },
body: JSON.stringify({ chat_id: chat, text })
}).then((response) => response.ok).catch(() => false);
}
function webhookMessage(settings, payload) {
if (!settings.webhookUrl) return Promise.resolve(false);
return fetch(settings.webhookUrl, {
method: "POST",
headers: { "Content-Type": "application/json" },
body: JSON.stringify(payload)
}).then((response) => response.ok).catch(() => false);
}
export async function sendNotification(text, payload = {}) {
const settings = getSetting("notifications", {});
const results = await Promise.all([
telegramMessage(settings, text),
webhookMessage(settings, { text })
]);
return { telegram: results[0], webhook: results[1] };
}