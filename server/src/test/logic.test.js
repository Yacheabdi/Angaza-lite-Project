import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { cosineSimilarity, matchFace, pointInPolygon, inAnyZone, iou } from "../services/matcher.js";
import { updateTracks } from "../services/tracker.js";
import {
  buildClipBasename,
  captureAlertClip,
  clearCameraBuffer,
  getBufferFrames,
  pushFrame,
} from "../services/videoBuffer.js";
import {
  clearActionState,
  evaluateActions,
  isZoneActiveAt,
} from "../services/actionDetector.js";
import { buildNotificationDetails } from "../services/notify.js";

test("cosine similarity identifies identical vectors", () => {
  assert.equal(cosineSimilarity([1, 0, 0], [1, 0, 0]), 1);
  assert.equal(cosineSimilarity([1, 0], [0, 1]), 0);
  assert.equal(cosineSimilarity([], [1]), 0);
});

test("matchFace uses the original thresholds", () => {
  const people = [{ id: "p1", name: "Alice", watchlist: 0, embeddings: [[1, 0]] }];
  assert.equal(matchFace([1, 0], people).label, "KNOWN");
  assert.equal(matchFace([0.4, 0.9], people).label, "UNCERTAIN");
  assert.equal(matchFace([0, 1], people).label, "UNKNOWN");
});

test("point in polygon and zone filter", () => {
  const square = [[0, 0], [10, 0], [10, 10], [0, 10]];
  assert.equal(pointInPolygon([5, 5], square), true);
  assert.equal(pointInPolygon([15, 5], square), false);
  assert.equal(inAnyZone([0, 0, 10, 10], [{ points: square }]), true);
  assert.equal(inAnyZone([20, 20, 30, 30], [{ points: square }]), false);
  assert.equal(inAnyZone([20, 20, 30, 30], []), true);
});

test("iou measures overlapping boxes", () => {
  assert.equal(iou([0, 0, 10, 10], [0, 0, 10, 10]), 1);
  assert.equal(iou([0, 0, 10, 10], [20, 20, 30, 30]), 0);
});

test("rolling circular buffer keeps last 10 seconds and captures 5s before + 5s after clip", async () => {
  const camId = "cam-test-1";
  clearCameraBuffer(camId);
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "angaza-buf-test-"));

  try {
    const baseTime = 1_700_000_000_000;
    // Push frames from t-12s to t=0 (frames older than 10s should be evicted)
    for (let s = -12; s <= 0; s += 1) {
      pushFrame(camId, Buffer.from(`frame-${s}`), baseTime + s * 1000);
    }
    const kept = getBufferFrames(camId);
    assert.equal(kept[0].timestamp, baseTime - 10000);
    assert.equal(kept[kept.length - 1].timestamp, baseTime);

    let encodedFrames = [];
    const job = captureAlertClip({
      cameraId: camId,
      alertType: "UNKNOWN",
      trackId: "cam-test-1-track42",
      alertFrameBuffer: Buffer.from("alert-frame"),
      alertTime: baseTime,
      beforeMs: 5000,
      afterMs: 80, // shortened wait window for unit test speed
      targetDir: tmpDir,
      encoder: async (frames, outPath) => {
        encodedFrames = frames;
        fs.writeFileSync(outPath, "mock-mp4");
      },
    });

    assert.match(job.clipFilename, /^\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}_cam-test-1_UNKNOWN_cam-test-1-track42\.mp4$/);
    assert.match(job.snapshotFilename, /^\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}_cam-test-1_UNKNOWN_cam-test-1-track42\.jpg$/);
    assert.equal(fs.existsSync(job.snapshotPath), true);

    // Push post-alert frames within afterMs window
    pushFrame(camId, Buffer.from("after-1"), baseTime + 20);
    pushFrame(camId, Buffer.from("after-2"), baseTime + 50);

    const result = await job.clipPromise;
    assert.equal(result.beforeCount, 6); // t=-5,-4,-3,-2,-1,0
    assert.equal(result.afterCount, 2);
    assert.equal(encodedFrames.length, 8);
    assert.equal(fs.existsSync(job.clipPath), true);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
    clearCameraBuffer(camId);
  }
});

test("buildClipBasename formats YYYY-MM-DD_HH-MM-SS_CAMERAID_ALERT-TYPE_TRACKID", () => {
  const name = buildClipBasename({
    timestamp: new Date(2026, 11, 7, 16, 5, 9).getTime(),
    cameraId: "cam01",
    alertType: "BREAK_IN",
    trackId: "cam01-1700-abc",
  });
  assert.equal(name, "2026-12-07_16-05-09_cam01_BREAK_IN_cam01-1700-abc");
});

test("actionDetector detects break-in (>5s crouching in Door zone with unknown face) using existing track_id", () => {
  const camId = "cam-breakin";
  clearActionState(camId);
  const doorZone = {
    id: "z1",
    name: "Door",
    zone_type: "door",
    points: [[0, 0], [300, 0], [300, 400], [0, 400]],
  };

  const t0 = 10_000;
  const face = {
    box: [100, 80, 160, 140],
    embedding: [0, 1],
    score: 0.9,
    confidence: 0.9,
    identity: { label: "UNKNOWN", name: "Unknown", personId: null, score: 0.1, watchlist: false },
  };
  const tracks0 = updateTracks(camId, [face], t0);
  const existingTrackId = tracks0[0].id;

  const pose = { box: [70, 70, 210, 320], score: 0.9, pose: "crouching", wrists: {} };
  const res1 = evaluateActions({
    cameraId: camId,
    tracks: tracks0,
    poses: [pose],
    zones: [doorZone],
    nowMs: t0,
  });
  assert.equal(res1.events.length, 0);

  // At +5.2s still crouching in Door zone with same track_id
  const tracks1 = updateTracks(camId, [face], t0 + 1000);
  updateTracks(camId, [face], t0 + 2500);
  updateTracks(camId, [face], t0 + 4000);
  const tracks5 = updateTracks(camId, [face], t0 + 5200);
  assert.equal(tracks5[0].id, existingTrackId);

  const res2 = evaluateActions({
    cameraId: camId,
    tracks: tracks5,
    poses: [pose],
    zones: [doorZone],
    nowMs: t0 + 5200,
  });
  assert.equal(res2.events.length, 1);
  assert.equal(res2.events[0].alert_type, "BREAK_IN");
  assert.equal(res2.events[0].identity, "Possible break-in attempt");
  assert.equal(res2.events[0].track_id, existingTrackId);
});

test("actionDetector detects fire (>3s) without needing any face", () => {
  const camId = "cam-fire";
  clearActionState(camId);
  const fireSig = { detected: true, type: "fire", confidence: 0.88, box: [50, 50, 180, 180], flicker: 0.45 };

  const r1 = evaluateActions({ cameraId: camId, tracks: [], poses: [], fire: fireSig, nowMs: 1000 });
  assert.equal(r1.events.length, 0);

  const r2 = evaluateActions({ cameraId: camId, tracks: [], poses: [], fire: fireSig, nowMs: 4200 });
  assert.equal(r2.events.length, 1);
  assert.equal(r2.events[0].alert_type, "FIRE");
  assert.equal(r2.events[0].identity, "Fire detected");
  assert.equal(r2.events[0].track_id, null);
});

test("actionDetector detects person falling (standing -> lying in <1s) and fighting (2+ tracks close + fast arms >3s)", () => {
  const camId = "cam-fall-fight";
  clearActionState(camId);

  const faceA = {
    box: [80, 60, 130, 110],
    embedding: [1, 0],
    score: 0.9,
    confidence: 0.9,
    identity: { label: "KNOWN", name: "Bob", personId: "p1", score: 0.8, watchlist: false },
  };
  const faceB = {
    box: [140, 60, 190, 110],
    embedding: [0, 1],
    score: 0.9,
    confidence: 0.9,
    identity: { label: "UNKNOWN", name: "Unknown", personId: null, score: 0.1, watchlist: false },
  };

  // Fall test: standing at t=1000, lying at t=1600 (<1s)
  const tStart = 1000;
  const tr0 = updateTracks(camId, [faceA], tStart);
  evaluateActions({
    cameraId: camId,
    tracks: tr0,
    poses: [{ box: [60, 50, 150, 350], score: 0.9, pose: "standing", wrists: { left: [70, 150], right: [140, 150] } }],
    nowMs: tStart,
  });

  const trFall = updateTracks(camId, [faceA], tStart + 600);
  const fallRes = evaluateActions({
    cameraId: camId,
    tracks: trFall,
    poses: [{ box: [40, 260, 310, 360], score: 0.9, pose: "lying", wrists: { left: [70, 280], right: [140, 280] } }],
    nowMs: tStart + 600,
  });
  assert.equal(fallRes.events.some((e) => e.alert_type === "FALL" && e.identity === "Person fallen"), true);

  // Fight test: 2 close tracks with fast arm movements sustained >3s
  clearActionState(camId);
  let t = 20_000;
  let fightTriggered = false;
  for (let step = 0; step <= 18; step += 1) {
    t += 200;
    const trBoth = updateTracks(camId, [faceA, faceB], t);
    const swing = step % 2 === 0 ? 0 : 90;
    const res = evaluateActions({
      cameraId: camId,
      tracks: trBoth,
      poses: [
        { box: [60, 50, 150, 350], score: 0.9, pose: "standing", wrists: { left: [70 + swing, 120], right: [130 + swing, 140] } },
        { box: [120, 50, 210, 350], score: 0.9, pose: "standing", wrists: { left: [130 + swing, 130], right: [190 + swing, 120] } },
      ],
      nowMs: t,
    });
    if (res.events.some((e) => e.alert_type === "FIGHT" && e.identity === "Possible fight")) {
      fightTriggered = true;
    }
  }
  assert.equal(fightTriggered, true);
});

test("isZoneActiveAt evaluates overnight Restricted 10pm-6am schedule", () => {
  const restricted = { name: "Restricted 10pm-6am", zone_type: "restricted", schedule: { start: "22:00", end: "06:00" } };
  assert.equal(isZoneActiveAt(restricted, new Date("2026-12-07T23:30:00")), true);
  assert.equal(isZoneActiveAt(restricted, new Date("2026-12-07T02:15:00")), true);
  assert.equal(isZoneActiveAt(restricted, new Date("2026-12-07T14:00:00")), false);
});

test("buildNotificationDetails includes required fields and playable clip link", () => {
  const details = buildNotificationDetails(
    {
      alert_type: "BREAK_IN",
      camera_id: "cam1",
      track_id: "cam1-123",
      identity: "Possible break-in attempt",
      confidence: 0.91,
      clip: "2026-12-07_16-00-00_cam1_BREAK_IN_cam1-123.mp4",
      snapshot: "2026-12-07_16-00-00_cam1_BREAK_IN_cam1-123.jpg",
      created_at: "2026-12-07T13:00:00.000Z",
    },
    { id: "cam1", name: "Front Door" },
    { publicBaseUrl: "http://localhost:3000" }
  );
  assert.match(details.text, /Alert Type: BREAK_IN/);
  assert.match(details.text, /Front Door \(cam1\)/);
  assert.match(details.text, /Track ID: cam1-123/);
  assert.match(details.text, /Confidence: 91%/);
  assert.match(details.text, /http:\/\/localhost:3000\/alerts\/clips\/2026-12-07_16-00-00_cam1_BREAK_IN_cam1-123\.mp4/);
});
