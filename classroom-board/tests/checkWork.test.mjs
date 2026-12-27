import assert from "node:assert/strict";
import test from "node:test";
import * as math from "mathjs";
import { checkWork } from "../src/checkWork.js";

const check = text => checkWork(text, math);
const kinds = text => check(text).map(row => row.kind);

test("checks arithmetic using exact fractions and supports equalities in a chain", () => {
  assert.deepEqual(kinds("0.1+0.2=0.3\n2^3=4+4=8\n2+3=6"), ["ok", "ok", "issue"]);
  assert.deepEqual(kinds(String.raw`\frac{1}{2}+\frac{1}{3}=\frac{5}{6}`), ["ok"]);
  assert.match(check("4/0=4")[0].message, /zero/);
  assert.match(check("2+3=7")[0].message, /equals 5/);
});

test("compares each step to the first line and resets at problem boundaries", () => {
  const steps = check("x+5=1\nx=4\nx=-4");
  assert.equal(steps[1].kind, "issue");
  assert.match(steps[1].message, /Line 1 gives x = -4/);
  assert.equal(steps[2].kind, "ok");
  assert.deepEqual(kinds("2(x+1)=8\nx=3\n\nx=4\ny=4"), ["note", "ok", "note", "note"]);
  assert.deepEqual(kinds("x=3\nx=x\nx=x+1"), ["note", "issue", "issue"]);
  assert.deepEqual(kinds("3x=2\nx=2/3"), ["note", "ok"]);
});

test("no correctness verdict on unsupported, ambiguous or incomplete input", () => {
  for (const line of ["x^2=9", "1/x=0", "x+1=y", "x<2", "x=", "sin(x)=0", "\\sqrt{4}=2",
    "0^0=1", "1e10=1", "123456789+1=3", "foo(1)=2", "a[1]=2", "2;4=4"]) {
    assert.deepEqual(kinds(line), ["skip"], line);
  }
});
