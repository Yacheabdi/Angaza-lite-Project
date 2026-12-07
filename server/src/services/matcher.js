export const cosineSimilarity = (a, b) => {
if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length || !a.length) return 0;
let dot = 0;
let normA = 0;
let normB = 0;
for (let i = 0; i < a.length; i += 1) {
dot += a[i] * b[i];
normA += a[i] * a[i];
normB += b[i] * b[i];
}
const denominator = Math.sqrt(normA) * Math.sqrt(normB);
return denominator === 0 ? 0 : dot / denominator;
};
export const matchFace = (embedding, people) => {
let best = null;
for (const person of people) {
for (const vector of person.embeddings || []) {
const score = cosineSimilarity(embedding, vector);
if (!best || score > best.score) best = { person, score };
}
}
const score = best?.score ?? 0;
const label = score >= 0.45 ? "KNOWN" : score >= 0.35 ? "UNCERTAIN" : "UNKNOWN";
return {
label,
score,
personId: label === "UNKNOWN" ? null : best.person.id,
name: label === "UNKNOWN" ? "Unknown" : best.person.name,
watchlist: label === "UNKNOWN" ? false : Boolean(best.person.watchlist)
};
};
export const pointInPolygon = (point, points) => {
if (!Array.isArray(points) || points.length < 3) return false;
const x = point[0];
const y = point[1];
let inside = false;
for (let i = 0, j = points.length - 1; i < points.length; j = i, i += 1) {
const xi = points[i][0];
const yi = points[i][1];
const xj = points[j][0];
const yj = points[j][1];
const intersects = (yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi + Number.EPSILON) +
xi;
if (intersects) inside = !inside;
}
return inside;
};
export const inAnyZone = (box, zones) => {
if (!zones.length) return true;
const center = [(box[0] + box[2]) / 2, (box[1] + box[3]) / 2];
return zones.some((zone) => pointInPolygon(center, zone.points));
};
export const iou = (a, b) => {
const x1 = Math.max(a[0], b[0]);
const y1 = Math.max(a[1], b[1]);
const x2 = Math.min(a[2], b[2]);
const y2 = Math.min(a[3], b[3]);
const intersection = Math.max(0, x2 - x1) * Math.max(0, y2 - y1);
const areaA = Math.max(0, a[2] - a[0]) * Math.max(0, a[3] - a[1]);
const areaB = Math.max(0, b[2] - b[0]) * Math.max(0, b[3] - b[1]);
const union = areaA + areaB - intersection;
return union === 0 ? 0 : intersection / union;
};