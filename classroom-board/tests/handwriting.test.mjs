import test from "node:test";
import assert from "node:assert/strict";
import { compareReading, loadSamples, repeatSuggestion, saveSample, validateSamples, verifiedText } from "../src/handwriting.js";
import { prompts, remainingPrompts } from "../src/practice.js";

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

test("offer a single alternative only for an isolated pair in plain algebra", () => {
  assert.deepEqual(repeatSuggestion("xx+1=y"), { pair: "xx", alternative: "x+1=y" });
  assert.deepEqual(repeatSuggestion("3yy-11=0"), { pair: "yy", alternative: "3y-11=0" });
  for (const value of ["x+1=y", "x^{2}", "xy", "xxx", "xx+yy", "11+22", "x*x", "x+x",
    "maxx", "\\text{xx}", "\\ll", "\\frac{xx}{2}", "xx\nyy", "xx\n1=2"]) {
    assert.equal(repeatSuggestion(value), null, value);
  }
});

test("50 unique practice examples count distinct verified labels only", () => {
  assert.equal(new Set(prompts).size, 50);
  assert.equal(prompts.length, 50);
  const verified = prompts.map(label => ({ label, verified: true }));
  assert.deepEqual(remainingPrompts(verified), []);
  const samples = [verified[0], verified[0], { label: prompts[1] }, { ...entry, verified: true }];
  assert.deepEqual(remainingPrompts(samples), prompts.slice(1));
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
  assert.throws(() => saveSample(strokes, "x+1=y", { requireNew: true }), /already saved/);
  assert.equal(loadSamples()[0].label, "x");
  const saved = saveSample(strokes, "y");
  assert.equal(saved.length, 2);
  assert.equal(saved[0].originalLabel, "x");
  assert.equal(verifiedText(source), "y");
  assert.equal(verifiedText([[...source[0]].reverse()]), null);
  text = "damaged";
  assert.throws(() => saveSample(strokes, "z"));
  assert.equal(text, "damaged");
});
