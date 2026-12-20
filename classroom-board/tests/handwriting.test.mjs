import test from "node:test";
import assert from "node:assert/strict";
import { compareReading, loadSamples, repeatSuggestion, sampleRecords, saveSample, validateSamples, verifiedText } from "../src/handwriting.js";
import { reviewReading, summarize } from "../src/accuracy.js";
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

const review = (label, latex, score = 0.94, verified = false) =>
  reviewReading({ ...entry, label, verified }, { latex, score });

test("notation gets a separate diagnosis without changing the strict metrics", () => {
  for (const [label, latex] of [["x^{2}", "x^2"], ["\\sin(x)", "sin(x)"], ["a+b", "a + b"],
    ["\\begin{vmatrix}2&3\\end{vmatrix}", "|\\begin{matrix}2&3\\end{matrix}|"]]) {
    const row = review(label, latex);
    assert.equal(row.exact, false);
    assert.ok(row.issues.includes("notation"));
    assert.deepEqual(row.edits, []);
    assert.equal(row.errors, compareReading(label, latex).errors);
  }
  assert.equal(review("x^{2}", "x^2").errors, 2);
  assert.deepEqual(review("n^{10}", "n^{1}").edits, [{ type: "missing", expected: "0", actual: null }]);
  assert.deepEqual(review("2-3=-1", "2-3=1").edits, [{ type: "missing", expected: "-", actual: null }]);
  assert.ok(!review("2+2", "4").issues.includes("notation"));
});

test("specific differences, lines, blanks and raw score boundaries", () => {
  assert.deepEqual(review("x+1", "xx+1", 0.9, true).issues, ["highScore", "repeated", "content"]);
  assert.deepEqual(review("x+1", "x+11", 0.899, true).issues, ["repeated", "content"]);
  assert.deepEqual(review("x+1", "x+21", null, true).issues, ["extra", "content"]);
  assert.deepEqual(review("x+1", "x-1").edits, [{ type: "changed", expected: "+", actual: "-" }]);
  assert.deepEqual(review("x+1", "x+\n1", null).issues, ["unverified", "lines", "content"]);
  assert.deepEqual(review("x+1", "", null, true).issues, ["blank", "content"]);
  assert.deepEqual(review("x+1", "x+1").issues, []);
});

test("summary counts affected rows once per issue and scores the verified subset separately", () => {
  const rows = [review("2+2", "2", 0.95, true), review("\\sum_{i=1}^{5}i", "\\sum_{i=1}^{5}i"),
    review("x", "x", 0.8, true), review("x=3", "x=2")];
  const s = summarize(rows);
  assert.deepEqual(s.topics.map(t => t.topic), ["Arithmetic", "Sums, products & calculus", "Algebra & other"]);
  assert.equal(s.topics[2].checked, 2);
  assert.equal(s.issueCounts.missing, 1);
  assert.equal(s.issueCounts.unverified, 1);
  assert.equal(s.issueCounts.highScore, 2);
  assert.equal(s.verified.checked, 2);
  assert.equal(s.verified.exactMatches, 1);
  assert.equal(s.verified.tokenErrorRate, 2/4);
  assert.equal(s.tokenErrors, 3);
  assert.equal(s.exactMatchRate, 0.5);
  assert.equal(summarize([]).verified.exactMatchRate, null);
  assert.equal(summarize([]).tokenErrorRate, null);
  assert.equal(JSON.stringify(rows).includes('"strokes"'), false);
});

test("sample exchange preserves explicit verification and skips unrelated fields", () => {
  const roundTrip = verified => sampleRecords([{...entry, originalLabel: "private", verified}])[0];
  assert.deepEqual(roundTrip(true), {...entry, verified: true});
  for (const value of [false, "true", null, undefined]) assert.deepEqual(roundTrip(value), entry);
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
