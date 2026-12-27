import { latexToMath } from "./mathInput.js";

// Evaluate only numbers and single-variable linear expressions a*x + b.
// Never execute an unrecognized node as a math.js program.
const zeroDivision = new Error("Division by zero is undefined.");
const unsupported = new Error("Unsupported step");

function bounded(value) {
  // Keep each intermediate product and sum inside JS's exact integer range.
  if (value.n > 1e7 || value.d > 1e7) throw unsupported;
  return value;
}

function readLine(text, math) {
  const plain = text.replace(/\\(?:left|right|[dt]?frac|cdot|times|div)(?![a-zA-Z])/g, " ");
  if (text.length > 400 || /[^a-zA-Z0-9+\-−*/^().{}=\s]|\d(?:\.?\d){7}|[a-zA-Z]{2,}/.test(plain)) throw unsupported;
  const zero = math.fraction(0), one = math.fraction(1);
  let variable;
  const pair = (a, b) => ({ a: bounded(a), b: bounded(b) });
  const multiply = (left, right) => {
    if (left.a.n && right.a.n) throw unsupported;
    return pair(left.a.mul(right.b).add(right.a.mul(left.b)), left.b.mul(right.b));
  };
  function visit(node) {
    if (node.isParenthesisNode) return visit(node.content);
    if (node.isConstantNode && Number.isFinite(node.value)) {
      return pair(zero, math.fraction(String(node.value)));
    }
    if (node.isSymbolNode && /^[a-df-zA-Z]$/.test(node.name)) {
      if (variable && variable !== node.name) throw unsupported;
      variable = node.name;
      return pair(one, zero);
    }
    if (!node.isOperatorNode) throw unsupported;
    const [l, r] = node.args.map(visit);
    if (node.fn === "unaryMinus") return pair(l.a.neg(), l.b.neg());
    if (node.fn === "unaryPlus") return l;
    if (node.fn === "add") return pair(l.a.add(r.a), l.b.add(r.b));
    if (node.fn === "subtract") return pair(l.a.sub(r.a), l.b.sub(r.b));
    if (node.fn === "multiply") return multiply(l, r);
    if (node.fn === "divide") {
      if (r.a.n) throw unsupported;
      if (!r.b.n) throw zeroDivision;
      return pair(l.a.div(r.b), l.b.div(r.b));
    }
    if (node.fn === "pow" && !r.a.n && r.b.d === 1 && r.b.s > 0 && r.b.n <= 12) {
      if (!r.b.n && (l.a.n || !l.b.n)) throw unsupported;
      let result = pair(zero, one);
      for (let i = 0; i < r.b.n; i++) result = multiply(result, l);
      return result;
    }
    throw unsupported;
  }
  const sides = text.split("=");
  if (sides.length < 2 || sides.some(s => !s.trim())) throw unsupported;
  const values = sides.map(s => visit(math.parse(latexToMath(s))));
  if (!variable) {
    const different = values.findIndex(v => !v.b.equals(values[0].b));
    return different === -1
      ? { kind: "ok", message: "Each side equals " + values[0].b.toFraction() + "." }
      : { kind: "issue", message: "The left side equals " + values[0].b.toFraction() +
          ". " + (values.length === 2 ? "The right side" : "Part " + (different + 1)) +
          " equals " + values[different].b.toFraction() + "." };
  }
  if (values.length !== 2) throw unsupported;
  const [left, right] = values;
  const a = bounded(left.a.sub(right.a)), b = bounded(right.b.sub(left.b));
  if (!a.n) return { variable, solution: b.n ? "no solution" : "all values of " + variable };
  return { variable, solution: variable + " = " + bounded(b.div(a)).toFraction() };
}

export function checkWork(latex, math) {
  const rows = [];
  let start;
  for (const [index, text] of latex.split("\n").entries()) {
    const line = index + 1;
    if (!text.trim()) { start = null; continue; }
    try {
      const result = readLine(text, math);
      if (!result.variable) {
        rows.push({ line, ...result });
        start = null;
        continue;
      }
      const answer = result.solution;
      if (start?.variable !== result.variable) {
        start = { line, ...result };
        rows.push({ line, kind: "note", message: "This equation gives " + answer + "." });
      } else if (start.solution === result.solution) {
        rows.push({ line, kind: "ok", message: "Same solution as line " + start.line + "." });
      } else {
        rows.push({ line, kind: "issue", message: "This gives " + answer +
          ". Line " + start.line + " gives " + start.solution + "." });
      }
    } catch (error) {
      rows.push({ line, kind: error === zeroDivision ? "issue" : "skip", message: error === zeroDivision
        ? zeroDivision.message : "Not checked. Use arithmetic or a linear equation in one variable." });
      start = null;
    }
  }
  return rows;
}
