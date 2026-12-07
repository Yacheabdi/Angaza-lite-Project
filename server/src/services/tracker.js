import { iou } from "./matcher.js";
const cameras = new Map();
export function updateTracks(cameraId, faces, now = Date.now(), ttl = 1600) {
const current = cameras.get(cameraId) || [];
const active = current.filter((track) => now - track.seen < ttl);
const claimed = new Set();
const tracks = faces.map((face) => {
let best = null;
for (const track of active) {
if (claimed.has(track.id)) continue;
const overlap = iou(face.box, track.box);
if (overlap > 0.25 && (!best || overlap > best.overlap)) best = { track, overlap };
}
if (best) {
claimed.add(best.track.id);
return {
...best.track,
box: face.box,
embedding: face.embedding,
score: face.score,
identity: face.identity,
confidence: face.confidence,
seen: now
};
}
return {
id: `${cameraId}-${now}-${Math.random().toString(36).slice(2, 7)}`,
box: face.box,
embedding: face.embedding,
score: face.score,
identity: face.identity,
confidence: face.confidence,
seen: now
};
});
cameras.set(cameraId, tracks);
return tracks.map(({ seen, embedding, ...track }) => track);
}