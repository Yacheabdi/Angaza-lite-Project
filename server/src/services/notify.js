import fs from "node:fs";
import path from "node:path";
import { getSetting } from "../db.js";

const DEFAULT_BASE_URL = process.env.PUBLIC_BASE_URL || "http://localhost:3000";

function normalizeBaseUrl(settings) {
  const raw = String(settings.publicBaseUrl || DEFAULT_BASE_URL).trim();
  return raw.replace(/\/+$/, "");
}

export function buildNotificationDetails(alert, camera, settings = {}) {
  const baseUrl = normalizeBaseUrl(settings);
  const clipUrl = alert.clip ? `${baseUrl}/alerts/clips/${alert.clip}` : "";
  const snapshotUrl = alert.snapshot
    ? `${baseUrl}/alerts/clips/${alert.snapshot}`
    : alert.crop
      ? `${baseUrl}/static/${alert.crop}`
      : "";

  const timeText = alert.created_at ? new Date(alert.created_at).toLocaleString() : new Date().toLocaleString();
  const confidencePct = `${Math.round((Number(alert.confidence) || 0) * 100)}%`;
  const cameraLabel = camera?.name ? `${camera.name} (${alert.camera_id})` : alert.camera_id || "Unknown";
  const trackLabel = alert.track_id || "NONE";
  const identityLabel = alert.identity || "Unknown";

  const lines = [
    `[ANGAZA SECURITY ALERT]`,
    `Alert Type: ${alert.alert_type}`,
    `Camera: ${cameraLabel}`,
    `Time: ${timeText}`,
    `Track ID: ${trackLabel}`,
    `Identity: ${identityLabel}`,
    `Confidence: ${confidencePct}`,
  ];
  if (clipUrl) lines.push(`10s Video Clip: ${clipUrl}`);
  if (snapshotUrl) lines.push(`Snapshot: ${snapshotUrl}`);

  return {
    text: lines.join("\n"),
    clipUrl,
    snapshotUrl,
  };
}

async function telegramMessage(settings, text, clipPath = null) {
  const token = settings.telegramBotToken;
  const chat = settings.telegramChatId;
  if (!token || !chat) return false;

  // Attach MP4 video directly when available
  if (clipPath && fs.existsSync(clipPath)) {
    try {
      const form = new FormData();
      form.append("chat_id", chat);
      form.append("caption", text.slice(0, 1024));
      const bytes = fs.readFileSync(clipPath);
      form.append("video", new Blob([bytes], { type: "video/mp4" }), path.basename(clipPath));
      const resp = await fetch(`https://api.telegram.org/bot${token}/sendVideo`, {
        method: "POST",
        body: form,
      });
      if (resp.ok) return true;
    } catch {
      // Fallback to text message below
    }
  }

  return fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ chat_id: chat, text }),
  })
    .then((response) => response.ok)
    .catch(() => false);
}

function webhookMessage(settings, payload) {
  if (!settings.webhookUrl) return Promise.resolve(false);
  return fetch(settings.webhookUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  })
    .then((response) => response.ok)
    .catch(() => false);
}

async function twilioMessage({ sid, token, from, to, body, mediaUrl }) {
  if (!sid || !token || !from || !to) return false;
  const params = new URLSearchParams({ From: from, To: to, Body: body });
  if (mediaUrl && /^https?:\/\//i.test(mediaUrl) && !/localhost|127\.0\.0\.1/.test(mediaUrl)) {
    params.append("MediaUrl", mediaUrl);
  }
  const auth = Buffer.from(`${sid}:${token}`).toString("base64");
  return fetch(`https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(sid)}/Messages.json`, {
    method: "POST",
    headers: {
      Authorization: `Basic ${auth}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: params.toString(),
  })
    .then((response) => response.ok)
    .catch(() => false);
}

async function whatsappMessage(settings, text, meta) {
  const results = [];
  if (settings.whatsappWebhookUrl) {
    results.push(
      fetch(settings.whatsappWebhookUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          channel: "whatsapp",
          to: settings.whatsappTo || "",
          text,
          mediaUrl: meta.clipUrl,
          snapshotUrl: meta.snapshotUrl,
          clipPath: meta.clipPath,
          snapshotPath: meta.snapshotPath,
          alert: meta.alert,
        }),
      })
        .then((r) => r.ok)
        .catch(() => false)
    );
  }
  if (settings.twilioAccountSid && settings.twilioAuthToken && settings.twilioWhatsappFrom && settings.whatsappTo) {
    const from = settings.twilioWhatsappFrom.startsWith("whatsapp:")
      ? settings.twilioWhatsappFrom
      : `whatsapp:${settings.twilioWhatsappFrom}`;
    const to = settings.whatsappTo.startsWith("whatsapp:")
      ? settings.whatsappTo
      : `whatsapp:${settings.whatsappTo}`;
    results.push(
      twilioMessage({
        sid: settings.twilioAccountSid,
        token: settings.twilioAuthToken,
        from,
        to,
        body: text,
        mediaUrl: meta.clipUrl,
      })
    );
  }
  if (!results.length) return false;
  const outcomes = await Promise.all(results);
  return outcomes.some(Boolean);
}

async function smsMessage(settings, text, meta) {
  const results = [];
  if (settings.smsWebhookUrl) {
    results.push(
      fetch(settings.smsWebhookUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          channel: "sms",
          to: settings.smsTo || "",
          text,
          clipUrl: meta.clipUrl,
          alert: meta.alert,
        }),
      })
        .then((r) => r.ok)
        .catch(() => false)
    );
  }
  if (settings.twilioAccountSid && settings.twilioAuthToken && settings.twilioSmsFrom && settings.smsTo) {
    results.push(
      twilioMessage({
        sid: settings.twilioAccountSid,
        token: settings.twilioAuthToken,
        from: settings.twilioSmsFrom,
        to: settings.smsTo,
        body: text,
      })
    );
  }
  if (!results.length) return false;
  const outcomes = await Promise.all(results);
  return outcomes.some(Boolean);
}

export async function sendNotification(text, payload = {}) {
  const settings = getSetting("notifications", {});
  const results = await Promise.all([
    telegramMessage(settings, text, payload.clipPath || null),
    webhookMessage(settings, { text, ...payload }),
    whatsappMessage(settings, text, payload),
    smsMessage(settings, text, payload),
  ]);
  return {
    telegram: results[0],
    webhook: results[1],
    whatsapp: results[2],
    sms: results[3],
  };
}

export async function sendAlertVideoNotification({ alert, camera, clipPath, snapshotPath }) {
  const settings = getSetting("notifications", {});
  const { text, clipUrl, snapshotUrl } = buildNotificationDetails(alert, camera, settings);
  return sendNotification(text, {
    alert,
    camera: camera ? { id: camera.id, name: camera.name, location: camera.location } : null,
    clipUrl,
    snapshotUrl,
    clipPath,
    snapshotPath,
  });
}
