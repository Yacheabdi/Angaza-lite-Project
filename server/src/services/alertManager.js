import crypto from "node:crypto";
import { db, now } from "../db.js";
import { captureAlertClip } from "./videoBuffer.js";
import { sendAlertVideoNotification } from "./notify.js";

/**
 * Persist an alert, capture snapshot JPG immediately, record 10-second MP4 clip
 * (5s before + 5s after) using the existing DeepSORT/tracker track_id, emit realtime
 * updates to the dashboard, and dispatch video notifications once ready.
 */
export function triggerAlert({
  camera,
  alertType,
  identity,
  personId = null,
  trackId = null,
  confidence = 0,
  box = [0, 0, 0, 0],
  frameBuffer = null,
  details = null,
  io = null,
  alertTime = Date.now(),
}) {
  const id = crypto.randomUUID();
  const createdAt = now();

  const clipJob = captureAlertClip({
    cameraId: camera.id,
    alertType,
    trackId,
    alertFrameBuffer: frameBuffer,
    alertTime,
  });

  const alertRecord = {
    id,
    camera_id: camera.id,
    person_id: personId,
    track_id: trackId || null,
    identity,
    alert_type: alertType,
    confidence: Number(confidence) || 0,
    box: JSON.stringify(box),
    crop: null,
    snapshot: clipJob.snapshotFilename,
    clip: clipJob.clipFilename,
    clip_status: "recording",
    details: details ? JSON.stringify(details) : null,
    acknowledged: 0,
    created_at: createdAt,
  };

  db.prepare(`
    INSERT INTO alerts (
      id, camera_id, person_id, track_id, identity, alert_type,
      confidence, box, crop, snapshot, clip, clip_status, details, acknowledged, created_at
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)
  `).run(
    alertRecord.id,
    alertRecord.camera_id,
    alertRecord.person_id,
    alertRecord.track_id,
    alertRecord.identity,
    alertRecord.alert_type,
    alertRecord.confidence,
    alertRecord.box,
    alertRecord.crop,
    alertRecord.snapshot,
    alertRecord.clip,
    alertRecord.clip_status,
    alertRecord.details,
    alertRecord.created_at
  );

  if (alertRecord.person_id) {
    db.prepare("UPDATE people SET last_seen = ? WHERE id = ?").run(createdAt, alertRecord.person_id);
  }

  const emittedAlert = {
    ...alertRecord,
    box,
    details,
    camera_name: camera.name,
  };

  if (io) {
    io.emit("alert", emittedAlert);
  }

  // Wait for the 5-second post-alert capture + MP4 encode, then notify & update dashboard
  clipJob.clipPromise
    .then((clipResult) => {
      db.prepare("UPDATE alerts SET clip_status = 'ready' WHERE id = ?").run(id);
      const readyAlert = { ...emittedAlert, clip_status: "ready" };
      if (io) {
        io.emit("alert_updated", readyAlert);
      }
      return sendAlertVideoNotification({
        alert: readyAlert,
        camera,
        clipPath: clipResult.clipPath,
        snapshotPath: clipResult.snapshotPath,
      });
    })
    .catch((error) => {
      console.error("Alert video clip/notification failed:", error.message);
      db.prepare("UPDATE alerts SET clip_status = 'failed' WHERE id = ?").run(id);
      const failedAlert = { ...emittedAlert, clip_status: "failed" };
      if (io) {
        io.emit("alert_updated", failedAlert);
      }
      sendAlertVideoNotification({
        alert: failedAlert,
        camera,
        clipPath: null,
        snapshotPath: clipJob.snapshotPath,
      }).catch((err) => console.error("Fallback notification failed:", err.message));
    });

  return emittedAlert;
}
