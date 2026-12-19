import test from "node:test";
import assert from "node:assert/strict";
import { compareReading, loadSamples, saveSample, validateSamples, verifiedText } from "../src/handwriting.js";

const strokes = [[[2, 5], [3, 7]]];
const entry = { id: "board-0", label: "x", strokes };
const validate = samples => validateSamples({ format: "board-samples-v1", samples });

test("validate shape, IDs, labels, points and CTC input capacity", () => {
  assert.equal(validate([entry])[0], entry);
  assert.throws(() => validateSamples({ samples: [entry] }), /board-samples-v1/);
  assert.throws(() => validate([entry, entry]), /duplicate ID/);
  for (const label of ["", "   ", "x\ny", null]) {
    assert.throws(() => validate([{ ...entry, label }]), /single line/);
  }
  for (const bad of [[], [[]], [[[4]]], [[[1, Infinity]]], [[[0, 0, 1]]], [[{ x: 1, y: 2 }]]]) {
    assert.throws(() => validate([{ ...entry, strokes: bad }]), /board-0/);
  }
  assert.throws(() => validate([{ ...entry, strokes: Array(385).fill(strokes[0]) }]), /too many/);
});

test("exact LaTeX and token distance are distinct", () => {
  assert.deepEqual(compareReading("\\sin(x)", "sin(x)"), { exact: false, errors: 0, total: 6 });
  assert.deepEqual(compareReading("10", "1"), { exact: false, errors: 1, total: 2 });
  assert.equal(compareReading("2-3=1", "2-3=-1").errors, 1);
  assert.equal(compareReading("x+1", "").errors, 3);
  assert.equal(compareReading("x^{2}", "x^{2}").exact, true);
});

test("legacy IDs, collisions, verified recall and failed writes", () => {
  const source = [[{ x: 2, y: 5 }, { x: 3, y: 7 }]];
  let text = JSON.stringify([{ ...entry, id: "2|2|5" }]);
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: {
    getItem: () => text,
    setItem: (_, next) => { text = next; },
  } });
  assert.equal(verifiedText(source), null);
  assert.equal(loadSamples()[0].id, "board-0");
  assert.equal(saveSample([[[2, 5], [4, 8]]], "z").length, 2);
  const saved = saveSample(strokes, "y");
  assert.equal(saved.length, 2);
  assert.equal(saved[0].originalLabel, "x");
  assert.equal(verifiedText(source), "y");
  assert.equal(verifiedText([[...source[0]].reverse()]), null);
  text = "damaged";
  assert.throws(() => saveSample(strokes, "z"));
  assert.equal(text, "damaged");
});
