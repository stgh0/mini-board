// Tokenization matches inkmodel.normalize_board_label and inkmodel.tokenize.
function tokens(latex) {
  return latex.replace(/\\(sin|cos|tan|cot|sec|csc|log|ln|exp|lim)(?![A-Za-z])/g, "$1")
    .match(/\\[A-Za-z]+|\\.|\S/g) ?? [];
}

// Keep the original token error metric. Only the diagnostic alignment ignores
// braces around a single simple script and the two common determinant spellings.
function diagnosticTokens(latex) {
  return tokens(latex.replace(/([_^])\s*([a-zA-Z0-9])/g, "$1{$2}")
    .replace(/\\begin\{vmatrix\}([\s\S]*?)\\end\{vmatrix\}/g,
      "|\\begin{matrix}$1\\end{matrix}|"));
}

// Row i consumes i expected tokens, column j consumes j predicted tokens.
// Backtrack only when listing edits. Every non-match costs one.
function align(expected, actual, trace = false) {
  const width = actual.length + 1;
  const paths = trace ? new Uint8Array((expected.length + 1) * width) : null;
  let prev = Uint32Array.from({ length: width }, (_, j) => j);
  let row = new Uint32Array(width);
  for (let i = 1; i <= expected.length; i++) {
    row[0] = i;
    for (let j = 1; j < width; j++) {
      const same = expected[i-1] === actual[j-1];
      const change = prev[j-1] + Number(!same);
      const missing = prev[j] + 1;
      const extra = row[j-1] + 1;
      const cost = Math.min(change, missing, extra);
      row[j] = cost;
      if (trace) paths[i * width + j] = same ? 0 : cost === change ? 1 : cost === missing ? 2 : 3;
    }
    [row, prev] = [prev, row];
  }
  if (!trace) return prev[actual.length];
  const edits = [];
  let i = expected.length, j = actual.length;
  while (i || j) {
    const op = !i ? 3 : !j ? 2 : paths[i * width + j];
    if (op === 0) { i--; j--; continue; }
    const from = op === 3 ? null : expected[--i];
    const to = op === 2 ? null : actual[--j];
    const repeated = op === 3 && /^[a-zA-Z0-9]$/.test(to) &&
      (actual[j - 1] === to || actual[j + 1] === to);
    edits.push({ type: op === 1 ? "changed" : op === 2 ? "missing" : repeated ? "repeated" : "extra",
      expected: from, actual: to });
  }
  return edits.reverse();
}

export function compareReading(label, prediction) {
  const truth = tokens(label);
  const exact = label === prediction;
  return { exact, errors: exact ? 0 : align(truth, tokens(prediction)), total: truth.length };
}

// One group per reference label, independent of what the model predicted.
function topic(label) {
  if (/\\begin\{[^}]*matrix\}/.test(label)) return "Matrices";
  if (/\\(?:sum|prod|int|lim|partial)(?![A-Za-z])/.test(label)) return "Sums, products & calculus";
  if (/(?:^|[^A-Za-z])(?:sin|cos|tan|cot|sec|csc|log|ln|exp)(?![A-Za-z])/.test(label))
    return "Trig & functions";
  if (/\\(?:[dt]?frac|sqrt)(?![A-Za-z])/.test(label)) return "Fractions & roots";
  if (/[_^]/.test(label)) return "Powers & indices";
  if (/^[\d.,+\-*/=()\s]+$/.test(label.replace(/\\(?:times|div)/g, "*"))) return "Arithmetic";
  return "Algebra & other";
}

export const issueNames = {
  content: "Beyond notation", unverified: "Unverified labels", highScore: "Score ≥ 0.90", blank: "No reading",
  lines: "Split into lines", notation: "Notation only", missing: "Missing symbols",
  repeated: "Repeated letters or digits", extra: "Extra symbols", changed: "Changed symbols",
};

export function reviewReading({ id, label, verified }, { latex, score }) {
  const comparison = compareReading(label, latex);
  const edits = comparison.exact ? [] : align(diagnosticTokens(label), diagnosticTokens(latex), true);
  const issues = new Set();
  if (!comparison.exact) {
    if (verified !== true) issues.add("unverified");
    if (Number.isFinite(score) && score >= 0.9) issues.add("highScore");
    if (!latex.trim()) issues.add("blank");
    else {
      if (latex.includes("\n")) issues.add("lines");
      else if (!edits.length) issues.add("notation");
      for (const edit of edits) issues.add(edit.type);
    }
    if (!issues.has("notation")) issues.add("content");
  }
  return { id, label, verified: verified === true, prediction: latex, score: score ?? null,
    ...comparison, topic: topic(label), issues: [...issues], edits };
}

function counts(rows) {
  const checked = rows.length;
  const exactMatches = rows.filter(r => r.exact).length;
  const notationOnly = rows.filter(r => r.issues.includes("notation")).length;
  const tokenErrors = rows.reduce((n, r) => n + r.errors, 0);
  const expectedTokens = rows.reduce((n, r) => n + r.total, 0);
  return { checked, exactMatches, notationOnly, exactMatchRate: checked ? exactMatches / checked : null,
    tokenErrors, expectedTokens, tokenErrorRate: expectedTokens ? tokenErrors / expectedTokens : null };
}

export function summarize(results) {
  const groups = new Map();
  const issueCounts = {};
  for (const row of results) {
    if (!groups.has(row.topic)) groups.set(row.topic, []);
    groups.get(row.topic).push(row);
    // Each issue counts the affected samples, even if a token was missed twice.
    for (const issue of row.issues) issueCounts[issue] = (issueCounts[issue] ?? 0) + 1;
  }
  return { ...counts(results), verified: counts(results.filter(r => r.verified)),
    topics: [...groups].map(([topic, rows]) => ({ topic, ...counts(rows) })), issueCounts };
}
