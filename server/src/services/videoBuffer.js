import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { clipsDir } from "../db.js";

const execFileAsync = promisify(execFile);

// Keep strictly the last 10 seconds of frames per camera in RAM (no 24/7 disk recording)
export const BUFFER_WINDOW_MS = 10_000;
export const BEFORE_ALERT_MS = 5_000;
export const AFTER_ALERT_MS = 5_000;
const MAX_FRAMES_PER_CAMERA = 350;

const cameraBuffers = new Map(); // cameraId -> Array<{ buffer: Buffer, timestamp: number }>
const pendingCaptures = new Map(); // cameraId -> Set<{ endAt: number, frames: Array, finish: Function }>

const pad2 = (n) => String(n).padStart(2, "0");

export function formatClipTimestamp(ts = Date.now()) {
  const d = new Date(ts);
  const date = `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  const time = `${pad2(d.getHours())}-${pad2(d.getMinutes())}-${pad2(d.getSeconds())}`;
  return `${date}_${time}`;
}

export function sanitizeSegment(value, fallback = "NONE") {
  const raw = String(value ?? "").trim();
  if (!raw) return fallback;
  return raw.replace(/[^A-Za-z0-9_-]/g, "-");
}

/**
 * Build base filename (without extension):
 * YYYY-MM-DD_HH-MM-SS_CAMERAID_ALERT-TYPE_TRACKID
 */
export function buildClipBasename({ timestamp = Date.now(), cameraId, alertType, trackId }) {
  const tsPart = formatClipTimestamp(timestamp);
  const camPart = sanitizeSegment(cameraId, "CAM");
  const typePart = sanitizeSegment(String(alertType || "ALERT").toUpperCase(), "ALERT");
  const trackPart = sanitizeSegment(trackId, "NONE");
  return `${tsPart}_${camPart}_${typePart}_${trackPart}`;
}

/**
 * Push a JPEG frame into the camera's 10-second rolling circular buffer in RAM.
 */
export function pushFrame(cameraId, buffer, timestamp = Date.now()) {
  if (!cameraId || !buffer) return;
  let ring = cameraBuffers.get(cameraId);
  if (!ring) {
    ring = [];
    cameraBuffers.set(cameraId, ring);
  }

  ring.push({ buffer, timestamp });

  // Evict frames older than 10 seconds or exceeding safety cap
  const cutoff = timestamp - BUFFER_WINDOW_MS;
  while (ring.length > 0 && (ring[0].timestamp < cutoff || ring.length > MAX_FRAMES_PER_CAMERA)) {
    ring.shift();
  }

  // Feed any active post-alert 5-second capture windows for this camera
  const active = pendingCaptures.get(cameraId);
  if (active && active.size > 0) {
    for (const capture of active) {
      if (timestamp > capture.alertTime && timestamp <= capture.endAt) {
        capture.afterFrames.push({ buffer, timestamp });
      }
    }
  }
}

export function getBufferFrames(cameraId, fromTs = 0, toTs = Number.POSITIVE_INFINITY) {
  const ring = cameraBuffers.get(cameraId) || [];
  return ring.filter((item) => item.timestamp >= fromTs && item.timestamp <= toTs);
}

export function getBufferStats(cameraId) {
  const ring = cameraBuffers.get(cameraId) || [];
  if (!ring.length) return { count: 0, spanMs: 0, approxFps: 0 };
  const spanMs = Math.max(0, ring[ring.length - 1].timestamp - ring[0].timestamp);
  const approxFps = spanMs > 0 ? Number(((ring.length - 1) / (spanMs / 1000)).toFixed(1)) : ring.length;
  return { count: ring.length, spanMs, approxFps };
}

export function clearCameraBuffer(cameraId) {
  if (cameraId) {
    cameraBuffers.delete(cameraId);
    pendingCaptures.delete(cameraId);
  } else {
    cameraBuffers.clear();
    pendingCaptures.clear();
  }
}

/**
 * Encode an ordered list of JPEG frames with timestamps into a browser-compatible H.264 MP4.
 */
export async function encodeFramesToMp4(frames, outputPath) {
  if (!frames || frames.length === 0) {
    throw new Error("Cannot encode empty frame sequence");
  }

  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "angaza-clip-"));

  try {
    const sorted = [...frames].sort((a, b) => a.timestamp - b.timestamp);
    const concatLines = [];

    for (let i = 0; i < sorted.length; i += 1) {
      const frameName = `frame_${String(i).padStart(5, "0")}.jpg`;
      const framePath = path.join(tempDir, frameName);
      fs.writeFileSync(framePath, sorted[i].buffer);

      let durationSec = 0.066; // ~15fps fallback for final frame
      if (i < sorted.length - 1) {
        const dtSec = (sorted[i + 1].timestamp - sorted[i].timestamp) / 1000;
        durationSec = Math.min(1.0, Math.max(0.02, dtSec));
      } else if (i > 0) {
        const prevDt = (sorted[i].timestamp - sorted[i - 1].timestamp) / 1000;
        durationSec = Math.min(1.0, Math.max(0.02, prevDt));
      }

      concatLines.push(`file '${framePath.replaceAll("'", "'\\''")}'`);
      concatLines.push(`duration ${durationSec.toFixed(4)}`);
    }
    // ffmpeg concat demuxer requires the last file repeated without duration
    const lastFramePath = path.join(tempDir, `frame_${String(sorted.length - 1).padStart(5, "0")}.jpg`);
    concatLines.push(`file '${lastFramePath.replaceAll("'", "'\\''")}'`);

    const concatFile = path.join(tempDir, "frames.txt");
    fs.writeFileSync(concatFile, concatLines.join("\n"));

    await execFileAsync("ffmpeg", [
      "-y",
      "-f",
      "concat",
      "-safe",
      "0",
      "-i",
      concatFile,
      "-vf",
      "scale=trunc(iw/2)*2:trunc(ih/2)*2",
      "-c:v",
      "libx264",
      "-preset",
      "veryfast",
      "-crf",
      "26",
      "-pix_fmt",
      "yuv420p",
      "-movflags",
      "+faststart",
      outputPath,
    ]);

    return outputPath;
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
}

/**
 * Save snapshot JPG immediately and asynchronously record a 10-second MP4 clip
 * consisting of 5 seconds BEFORE alertTime + 5 seconds AFTER alertTime.
 *
 * Returns { basename, snapshotFilename, clipFilename, snapshotPath, clipPath, clipPromise }.
 */
export function captureAlertClip({
  cameraId,
  alertType,
  trackId,
  alertFrameBuffer,
  alertTime = Date.now(),
  beforeMs = BEFORE_ALERT_MS,
  afterMs = AFTER_ALERT_MS,
  targetDir = clipsDir,
  encoder = encodeFramesToMp4,
}) {
  fs.mkdirSync(targetDir, { recursive: true });

  const basename = buildClipBasename({
    timestamp: alertTime,
    cameraId,
    alertType,
    trackId,
  });

  const snapshotFilename = `${basename}.jpg`;
  const clipFilename = `${basename}.mp4`;
  const snapshotPath = path.join(targetDir, snapshotFilename);
  const clipPath = path.join(targetDir, clipFilename);

  // Grab the 5 seconds BEFORE alert immediately so ring eviction cannot drop them
  const beforeFrames = getBufferFrames(cameraId, alertTime - beforeMs, alertTime);
  const snapBuffer = alertFrameBuffer || beforeFrames[beforeFrames.length - 1]?.buffer;
  if (snapBuffer) {
    fs.writeFileSync(snapshotPath, snapBuffer);
  }

  // Ensure the exact alert frame is included if not already the last entry in beforeFrames
  const baseFrames = [...beforeFrames];
  if (
    alertFrameBuffer &&
    (!baseFrames.length || Math.abs(baseFrames[baseFrames.length - 1].timestamp - alertTime) > 10)
  ) {
    baseFrames.push({ buffer: alertFrameBuffer, timestamp: alertTime });
  }

  const captureSession = {
    alertTime,
    endAt: alertTime + afterMs,
    afterFrames: [],
  };

  let set = pendingCaptures.get(cameraId);
  if (!set) {
    set = new Set();
    pendingCaptures.set(cameraId, set);
  }
  set.add(captureSession);

  const clipPromise = new Promise((resolve, reject) => {
    const timer = setTimeout(async () => {
      set.delete(captureSession);
      try {
        const allFrames = [...baseFrames, ...captureSession.afterFrames];
        if (!allFrames.length && snapBuffer) {
          allFrames.push({ buffer: snapBuffer, timestamp: alertTime });
        }
        await encoder(allFrames, clipPath);
        resolve({
          basename,
          snapshotFilename,
          clipFilename,
          snapshotPath,
          clipPath,
          frameCount: allFrames.length,
          beforeCount: baseFrames.length,
          afterCount: captureSession.afterFrames.length,
        });
      } catch (err) {
        reject(err);
      }
    }, afterMs);
    if (typeof timer.unref === "function") {
      timer.unref();
    }
  });

  return {
    basename,
    snapshotFilename,
    clipFilename,
    snapshotPath,
    clipPath,
    clipPromise,
  };
}
