import test from "node:test";
import assert from "node:assert/strict";
import { cosineSimilarity, matchFace, pointInPolygon, inAnyZone, iou } from "../services/matcher.js";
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