import { iou, pointInPolygon } from "./matcher.js";

// Per-camera temporal memory for action rules (never modifies tracker.js track IDs)
const cameraStates = new Map();

const TRACK_MEMORY_TTL_MS = 6000;
const BREAK_IN_DURATION_MS = 5000;
const FIRE_DURATION_MS = 3000;
const FIGHT_DURATION_MS = 3000;
const FALL_TRANSITION_MS = 1000;
const GAP_TOLERANCE_MS = 500;

export function clearActionState(cameraId) {
  if (cameraId) cameraStates.delete(cameraId);
  else cameraStates.clear();
}

function getCameraState(cameraId) {
  let state = cameraStates.get(cameraId);
  if (!state) {
    state = {
      tracks: new Map(), // trackId -> temporal state
      fire: { startAt: null, lastSeenAt: null },
      fightPairs: new Map(), // "idA|idB" -> { startAt, lastActiveAt }
      untrackedFall: new Map(), // slotKey -> { lastStandingAt, lastSeenAt }
    };
    cameraStates.set(cameraId, state);
  }
  return state;
}

function boxCenter(box) {
  return [(box[0] + box[2]) / 2, (box[1] + box[3]) / 2];
}

function boxBottomCenter(box) {
  return [(box[0] + box[2]) / 2, box[3]];
}

function pointInsideBox(point, box) {
  return point[0] >= box[0] && point[0] <= box[2] && point[1] >= box[1] && point[1] <= box[3];
}

function unionBox(a, b) {
  return [
    Math.min(a[0], b[0]),
    Math.min(a[1], b[1]),
    Math.max(a[2], b[2]),
    Math.max(a[3], b[3]),
  ];
}

function boxesAreClose(boxA, boxB) {
  const wA = Math.max(1, boxA[2] - boxA[0]);
  const wB = Math.max(1, boxB[2] - boxB[0]);
  const avgW = (wA + wB) / 2;
  const cA = boxCenter(boxA);
  const cB = boxCenter(boxB);
  const dist = Math.hypot(cA[0] - cB[0], cA[1] - cB[1]);
  if (dist <= avgW * 1.65) return true;

  // Also check expanded bounding-box intersection
  const pad = avgW * 0.35;
  const expA = [boxA[0] - pad, boxA[1] - pad, boxA[2] + pad, boxA[3] + pad];
  return iou(expA, boxB) > 0;
}

function dist2d(a, b) {
  if (!a || !b) return 0;
  return Math.hypot(a[0] - b[0], a[1] - b[1]);
}

function parseTimeToMinutes(hhmm) {
  const match = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm || "").trim());
  if (!match) return null;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (h < 0 || h > 23 || m < 0 || m > 59) return null;
  return h * 60 + m;
}

function parseScheduleFromName(name) {
  const text = String(name || "").toLowerCase();
  const m = /(\d{1,2})\s*(am|pm)\s*[-–to]+\s*(\d{1,2})\s*(am|pm)/.exec(text);
  if (!m) return null;
  const to24 = (hr, ampm) => {
    let h = Number(hr) % 12;
    if (ampm === "pm") h += 12;
    return `${String(h).padStart(2, "0")}:00`;
  };
  return { start: to24(m[1], m[2]), end: to24(m[3], m[4]) };
}

/**
 * Determine whether a scheduled zone (e.g. Restricted 10pm-6am) is active at `nowDate`.
 */
export function isZoneActiveAt(zone, nowDate = new Date()) {
  let schedule = zone.schedule;
  if (typeof schedule === "string") {
    try {
      schedule = JSON.parse(schedule);
    } catch {
      schedule = null;
    }
  }
  if (!schedule && String(zone.zone_type || "").toLowerCase() === "restricted") {
    schedule = parseScheduleFromName(zone.name);
  }
  if (!schedule || !schedule.start || !schedule.end) return true;

  const startMin = parseTimeToMinutes(schedule.start);
  const endMin = parseTimeToMinutes(schedule.end);
  if (startMin === null || endMin === null) return true;

  const curMin = nowDate.getHours() * 60 + nowDate.getMinutes();
  if (startMin <= endMin) {
    return curMin >= startMin && curMin < endMin;
  }
  // Overnight window e.g. 22:00 -> 06:00
  return curMin >= startMin || curMin < endMin;
}

export function isDoorZone(zone) {
  const zt = String(zone.zone_type || "").toLowerCase();
  const name = String(zone.name || "").toLowerCase();
  return zt === "door" || name.includes("door");
}

export function isRestrictedZone(zone) {
  const zt = String(zone.zone_type || "").toLowerCase();
  const name = String(zone.name || "").toLowerCase();
  return zt === "restricted" || name.includes("restricted");
}

function trackInZone(box, zone) {
  if (!zone?.points || zone.points.length < 3) return false;
  return (
    pointInPolygon(boxCenter(box), zone.points) ||
    pointInPolygon(boxBottomCenter(box), zone.points)
  );
}

/**
 * Associate detected poses with existing DeepSORT/tracker track IDs without creating new IDs.
 */
function associatePosesToTracks(poses, tracks, camState, nowMs) {
  const usedTracks = new Set();
  const associations = [];

  for (const pose of poses) {
    const poseBox = pose.box || [0, 0, 0, 0];
    let matchedTrack = null;
    let bestScore = -1;

    // 1. Match against active face tracks from tracker.js
    for (const track of tracks) {
      if (usedTracks.has(track.id)) continue;
      const fCenter = boxCenter(track.box);
      const inside = pointInsideBox(fCenter, poseBox);
      const overlap = iou(track.box, poseBox);
      if (inside || overlap > 0.05) {
        const score = (inside ? 1.0 : 0) + overlap;
        if (score > bestScore) {
          bestScore = score;
          matchedTrack = track;
        }
      }
    }

    if (matchedTrack) {
      usedTracks.add(matchedTrack.id);
      associations.push({
        trackId: matchedTrack.id,
        identity: matchedTrack.identity,
        faceBox: matchedTrack.box,
        pose,
      });
      continue;
    }

    // 2. Fallback: match against recent trackHistory person box (handles momentary face turn-away)
    let fallbackId = null;
    let fallbackOverlap = 0.2;
    for (const [trackId, hist] of camState.tracks.entries()) {
      if (usedTracks.has(trackId)) continue;
      if (nowMs - hist.lastSeen > TRACK_MEMORY_TTL_MS || !hist.lastPersonBox) continue;
      const overlap = iou(poseBox, hist.lastPersonBox);
      if (overlap > fallbackOverlap) {
        fallbackOverlap = overlap;
        fallbackId = trackId;
      }
    }

    if (fallbackId) {
      usedTracks.add(fallbackId);
      const hist = camState.tracks.get(fallbackId);
      associations.push({
        trackId: fallbackId,
        identity: hist.lastIdentity,
        faceBox: hist.lastFaceBox,
        pose,
      });
    } else {
      associations.push({
        trackId: null,
        identity: null,
        faceBox: null,
        pose,
      });
    }
  }

  return associations;
}

/**
 * Evaluate all action rules for a single frame and return triggered action events
 * plus enriched track annotations for the live overlay.
 */
export function evaluateActions({
  cameraId,
  tracks = [],
  poses = [],
  fire = null,
  zones = [],
  frameWidth = 640,
  frameHeight = 480,
  nowMs = Date.now(),
}) {
  const camState = getCameraState(cameraId);
  const nowDate = new Date(nowMs);
  const events = [];

  // Refresh track memory from current tracker.js output
  for (const track of tracks) {
    const existing = camState.tracks.get(track.id) || {
      trackId: track.id,
      crouchStartAt: null,
      crouchLastAt: null,
      lastStandingAt: null,
      lastWrists: null,
      lastPoseAt: null,
      fastArmUntil: 0,
      lastPersonBox: null,
    };
    existing.lastSeen = nowMs;
    existing.lastIdentity = track.identity;
    existing.lastFaceBox = track.box;
    camState.tracks.set(track.id, existing);
  }

  // Prune stale track states
  for (const [trackId, hist] of camState.tracks.entries()) {
    if (nowMs - hist.lastSeen > TRACK_MEMORY_TTL_MS) {
      camState.tracks.delete(trackId);
    }
  }

  const associations = associatePosesToTracks(poses, tracks, camState, nowMs);
  const doorZones = zones.filter(isDoorZone);
  const restrictedZones = zones.filter((z) => isRestrictedZone(z) && isZoneActiveAt(z, nowDate));

  const activeBodyTracks = []; // Tracks with pose & personBox this frame (for fight detection)

  for (let idx = 0; idx < associations.length; idx += 1) {
    const item = associations[idx];
    const poseLabel = item.pose?.pose || "standing";
    const personBox = item.pose?.box || item.faceBox || [0, 0, 0, 0];
    const personHeight = Math.max(20, personBox[3] - personBox[1]);

    if (item.trackId) {
      const st = camState.tracks.get(item.trackId);
      st.lastSeen = nowMs;
      st.lastPersonBox = personBox;
      st.lastPose = poseLabel;

      // Track wrist speed for fight detection
      const wrists = item.pose?.wrists || {};
      let fastArm = false;
      if (st.lastWrists && st.lastPoseAt && nowMs > st.lastPoseAt) {
        const dtSec = Math.max(0.02, (nowMs - st.lastPoseAt) / 1000);
        const lMove = dist2d(wrists.left, st.lastWrists.left);
        const rMove = dist2d(wrists.right, st.lastWrists.right);
        const speed = (lMove + rMove) / (personHeight * dtSec);
        if (speed >= 1.1) {
          fastArm = true;
          st.fastArmUntil = nowMs + 450;
        }
      }
      if (!fastArm && st.fastArmUntil >= nowMs) {
        fastArm = true;
      }
      st.lastWrists = wrists;
      st.lastPoseAt = nowMs;

      activeBodyTracks.push({
        trackId: item.trackId,
        box: personBox,
        fastArm,
        identity: item.identity,
      });

      // RULE 3a: BREAK-IN / DOOR TAMPERING
      // IF track_id in Door Zone AND pose=crouching AND duration > 5s AND face=unknown
      const matchedDoorZone = doorZones.find((zone) => trackInZone(personBox, zone));
      const isUnknown = item.identity?.label === "UNKNOWN";

      if (matchedDoorZone && poseLabel === "crouching" && isUnknown) {
        if (st.crouchStartAt === null) {
          st.crouchStartAt = nowMs;
        }
        st.crouchLastAt = nowMs;
        const durationMs = nowMs - st.crouchStartAt;
        if (durationMs > BREAK_IN_DURATION_MS) {
          events.push({
            alert_type: "BREAK_IN",
            identity: "Possible break-in attempt",
            person_id: item.identity?.personId || null,
            track_id: item.trackId,
            confidence: Math.max(0.75, item.pose?.score || 0.85),
            box: personBox,
            details: {
              rule: "break_in",
              zone: matchedDoorZone.name,
              pose: poseLabel,
              duration_ms: durationMs,
              face_label: "UNKNOWN",
            },
          });
        }
      } else if (st.crouchLastAt && nowMs - st.crouchLastAt > GAP_TOLERANCE_MS) {
        st.crouchStartAt = null;
        st.crouchLastAt = null;
      }

      // RULE 3c (Part 1): FALLING (standing -> lying in <1s)
      if (poseLabel === "standing") {
        st.lastStandingAt = nowMs;
      } else if (
        poseLabel === "lying" &&
        st.lastStandingAt !== null &&
        nowMs - st.lastStandingAt <= FALL_TRANSITION_MS
      ) {
        const transitionMs = nowMs - st.lastStandingAt;
        st.lastStandingAt = null;
        events.push({
          alert_type: "FALL",
          identity: "Person fallen",
          person_id: item.identity?.personId || null,
          track_id: item.trackId,
          confidence: Math.max(0.75, item.pose?.score || 0.85),
          box: personBox,
          details: {
            rule: "fall",
            transition_ms: transitionMs,
            person_name: item.identity?.name || "Unknown",
          },
        });
      } else if (st.lastStandingAt !== null && nowMs - st.lastStandingAt > FALL_TRANSITION_MS) {
        st.lastStandingAt = null;
      }

      // Restricted Zone Schedule Alert (e.g. Restricted 10pm-6am)
      const activeRestricted = restrictedZones.find((zone) => trackInZone(personBox, zone));
      if (activeRestricted) {
        events.push({
          alert_type: "RESTRICTED_ZONE",
          identity: `Restricted area: ${item.identity?.name || "Unknown"}`,
          person_id: item.identity?.personId || null,
          track_id: item.trackId,
          confidence: Math.max(0.7, item.pose?.score || 0.8),
          box: personBox,
          details: {
            rule: "restricted_zone",
            zone: activeRestricted.name,
            person_name: item.identity?.name || "Unknown",
          },
        });
      }
    } else {
      // Untracked person fallback strictly for emergency fall detection when face wasn't seen yet
      const slotKey = `slot-${idx}`;
      const slot = camState.untrackedFall.get(slotKey) || { lastStandingAt: null, lastSeenAt: nowMs };
      slot.lastSeenAt = nowMs;
      if (poseLabel === "standing") {
        slot.lastStandingAt = nowMs;
      } else if (
        poseLabel === "lying" &&
        slot.lastStandingAt !== null &&
        nowMs - slot.lastStandingAt <= FALL_TRANSITION_MS
      ) {
        const transitionMs = nowMs - slot.lastStandingAt;
        slot.lastStandingAt = null;
        events.push({
          alert_type: "FALL",
          identity: "Person fallen",
          person_id: null,
          track_id: null,
          confidence: Math.max(0.7, item.pose?.score || 0.8),
          box: personBox,
          details: { rule: "fall", transition_ms: transitionMs, person_name: "Unknown" },
        });
      } else if (slot.lastStandingAt !== null && nowMs - slot.lastStandingAt > FALL_TRANSITION_MS) {
        slot.lastStandingAt = null;
      }
      camState.untrackedFall.set(slotKey, slot);
    }
  }

  // Also check Restricted Zones for tracked faces even if pose model is unavailable
  if (!poses.length && restrictedZones.length && tracks.length) {
    for (const track of tracks) {
      const activeRestricted = restrictedZones.find((zone) => trackInZone(track.box, zone));
      if (activeRestricted) {
        events.push({
          alert_type: "RESTRICTED_ZONE",
          identity: `Restricted area: ${track.identity?.name || "Unknown"}`,
          person_id: track.identity?.personId || null,
          track_id: track.id,
          confidence: Math.max(0.7, track.confidence || 0.8),
          box: track.box,
          details: {
            rule: "restricted_zone",
            zone: activeRestricted.name,
            person_name: track.identity?.name || "Unknown",
          },
        });
      }
    }
  }

  // RULE 3c (Part 2): FIGHTING (2+ track_ids close + fast arm movements > 3s)
  const seenPairs = new Set();
  for (let i = 0; i < activeBodyTracks.length; i += 1) {
    for (let j = i + 1; j < activeBodyTracks.length; j += 1) {
      const a = activeBodyTracks[i];
      const b = activeBodyTracks[j];
      const pairIds = [a.trackId, b.trackId].sort();
      const pairKey = pairIds.join("|");
      seenPairs.add(pairKey);

      if (boxesAreClose(a.box, b.box) && (a.fastArm || b.fastArm)) {
        const pairState = camState.fightPairs.get(pairKey) || { startAt: nowMs, lastActiveAt: nowMs };
        pairState.lastActiveAt = nowMs;
        camState.fightPairs.set(pairKey, pairState);

        const durationMs = nowMs - pairState.startAt;
        if (durationMs > FIGHT_DURATION_MS) {
          events.push({
            alert_type: "FIGHT",
            identity: "Possible fight",
            person_id: null,
            track_id: pairIds[0],
            confidence: 0.85,
            box: unionBox(a.box, b.box),
            details: {
              rule: "fight",
              duration_ms: durationMs,
              track_ids: pairIds,
            },
          });
        }
      }
    }
  }
  for (const [pairKey, pairState] of camState.fightPairs.entries()) {
    if (!seenPairs.has(pairKey) || nowMs - pairState.lastActiveAt > GAP_TOLERANCE_MS) {
      if (nowMs - pairState.lastActiveAt > GAP_TOLERANCE_MS) {
        camState.fightPairs.delete(pairKey);
      }
    }
  }

  // RULE 3b: FIRE / SMOKE (YOLO fire model + color + flicker > 3s, does NOT need face)
  if (fire?.detected) {
    if (camState.fire.startAt === null) {
      camState.fire.startAt = nowMs;
    }
    camState.fire.lastSeenAt = nowMs;
    const durationMs = nowMs - camState.fire.startAt;
    if (durationMs > FIRE_DURATION_MS) {
      events.push({
        alert_type: "FIRE",
        identity: "Fire detected",
        person_id: null,
        track_id: null,
        confidence: Math.max(0.7, Number(fire.confidence) || 0.85),
        box: fire.box || [0, 0, frameWidth, frameHeight],
        details: {
          rule: "fire_smoke",
          kind: fire.type || "fire",
          duration_ms: durationMs,
          flicker: fire.flicker || 0,
        },
      });
    }
  } else if (camState.fire.lastSeenAt && nowMs - camState.fire.lastSeenAt > GAP_TOLERANCE_MS) {
    camState.fire.startAt = null;
    camState.fire.lastSeenAt = null;
  }

  // Enrich returned tracks with pose label for UI overlay
  const trackPoseById = new Map();
  for (const item of associations) {
    if (item.trackId && item.pose) {
      trackPoseById.set(item.trackId, item.pose.pose);
    }
  }
  const enrichedTracks = tracks.map((track) => ({
    ...track,
    pose: trackPoseById.get(track.id) || camState.tracks.get(track.id)?.lastPose || null,
  }));

  return { events, enrichedTracks };
}
