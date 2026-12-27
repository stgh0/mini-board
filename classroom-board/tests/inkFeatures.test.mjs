import test from "node:test";
import assert from "node:assert/strict";
import { decode, features, splitLines } from "../src/inkFeatures.js";

test("line grouping retains writing order within each line", () => {
  const top = [[0, 2], [10, 12]], bottom = [[3, 50], [5, 60]], bar = [[3, 0], [5, 5]];
  assert.deepEqual(splitLines([bottom, top, [], bar]), [[top, bar], [bottom]]);
  assert.deepEqual(splitLines([]), []);
});

test("features handle taps, repeated points, a long stroke and impossible frame counts", () => {
  assert.deepEqual([...features([[[0, 0]]])], [0, 0, 0, 0, 1, 1]);
  const data = features([[[1, 1], [1, 1], [10000, 2], [10000, 2]]]);
  assert.ok(data.every(Number.isFinite));
  assert.ok(data.length <= 768 * 6);
  assert.throws(() => features(Array(385).fill([[0, 0], [1, 1]])), /Too many strokes/);
});

test("decoder keeps separate letters across blanks and inserts a TeX command separator", () => {
  const frames = [1, 1, 0, 1, 0, 2, 1].flatMap(i => [0, 1, 2].map(j => i === j ? 20 : 0));
  assert.deepEqual(decode(frames, ["x", "\\pi"]), { latex: "xx\\pi x", score: 1 });
});
