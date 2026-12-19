import { useEffect, useMemo, useRef, useState } from "react";

// Is point p inside the loop drawn by the teacher?
function inside(p, loop) {
  let hit = false;
  for (let i = 0, j = loop.length - 1; i < loop.length; j = i++) {
    const a = loop[i], b = loop[j];
    if ((a.y > p.y) !== (b.y > p.y) &&
        p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) hit = !hit;
  }
  return hit;
}

function drawLine(ctx, points, color, width = 3) {
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.lineCap = ctx.lineJoin = "round";
  ctx.beginPath();
  ctx.moveTo(points[0].x, points[0].y);
  points.forEach((p) => ctx.lineTo(p.x, p.y));
  ctx.stroke();
}

// Light grid over the visible part of the board (x0,y0 to x1,y1)
function drawGrid(ctx, x0, y0, x1, y1, scale) {
  const step = 30; // thin line every 30, darker every 150
  ctx.lineWidth = 1 / scale;
  const line = (ax, ay, bx, by, i) => {
    ctx.strokeStyle = i % 5 === 0 ? "#cfd6e0" : "#e8ecf1";
    ctx.beginPath();
    ctx.moveTo(ax, ay);
    ctx.lineTo(bx, by);
    ctx.stroke();
  };
  for (let i = Math.floor(x0 / step); i * step <= x1; i++)
    line(i * step, y0, i * step, y1, i);
  for (let j = Math.floor(y0 / step); j * step <= y1; j++)
    line(x0, j * step, x1, j * step, j);
}

// Crop the selected strokes onto a white canvas (the recognizer reads this)
function toCanvas(strokes) {
  const xs = strokes.flat().map((p) => p.x);
  const ys = strokes.flat().map((p) => p.y);
  const pad = 20;
  const left = Math.min(...xs) - pad, top = Math.min(...ys) - pad;
  const c = document.createElement("canvas");
  c.width = Math.max(...xs) - left + pad;
  c.height = Math.max(...ys) - top + pad;
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.translate(-left, -top);
  strokes.forEach((s) => drawLine(ctx, s, "#000"));
  return c;
}

// A neat typed equation. MathJax (loaded in index.html) draws it as SVG.
function Typeset({ latex, size }) {
  const ref = useRef(null);
  useEffect(() => {
    let cancelled = false;
    const mj = window.MathJax;
    if (!mj || !mj.startup) return;
    mj.startup.promise.then(() => {
      if (cancelled || !ref.current) return;
      ref.current.textContent = "";
      try {
        ref.current.appendChild(mj.tex2svg(latex || " "));
      } catch {
        ref.current.textContent = latex;
      }
    });
    return () => { cancelled = true; };
  }, [latex]);
  return <span ref={ref} style={{ fontSize: size, color: "#111" }} />;
}

// Several lines of working, typed neatly one under the other
function Steps({ latex, size }) {
  return (
    <div>
      {latex.split("\n").filter((l) => l.trim()).map((l, i) => (
        <div key={i} style={{ marginBottom: 4 }}>
          <Typeset latex={l} size={size} />
        </div>
      ))}
    </div>
  );
}

const FUNCS = new Set(["sin", "cos", "tan", "cot", "sec", "csc", "lg", "log",
  "exp", "asin", "acos", "atan", "sqrt", "nthRoot", "abs", "pi", "e"]);

// Turn LaTeX such as \frac{x^2}{3} into text that math.js understands
function latexToMath(src) {
  let t = src.replace(/\\left|\\right/g, "").replace(/−/g, "-")
    .replace(/\\[,;:! ]/g, " ").replace(/\\(cdot|times)/g, "*").replace(/\\div/g, "/")
    .replace(/\\pi/g, " pi ").replace(/\\arcsin/g, " asin ")
    .replace(/\\arccos/g, " acos ").replace(/\\arctan/g, " atan ")
    .replace(/\\ln/g, " log ").replace(/\\log/g, " lg ")
    .replace(/\\(sin|cos|tan|cot|sec|csc|exp)/g, " $1 ");
  for (let i = 0; i < 8; i++) {
    t = t.replace(/\\[dt]?frac\s*\{([^{}]*)\}\s*\{([^{}]*)\}/g, "(($1)/($2))")
      .replace(/\\sqrt\s*\[([^\]]*)\]\s*\{([^{}]*)\}/g, "nthRoot($2,$1)")
      .replace(/\\sqrt\s*\{([^{}]*)\}/g, "sqrt($1)")
      .replace(/\^\s*\{([^{}]*)\}/g, "^($1)");
  }
  return t
    .replace(/[{}]/g, (c) => (c === "{" ? "(" : ")"))
    .replace(/\|([^|]*)\|/g, "abs($1)")
    .replace(/(asin|acos|atan|sin|cos|tan|cot|sec|csc|lg|log|exp)(?!\s*\()\s*([a-zA-Z0-9.]+)/g, "$1($2)")
    .replace(/[a-zA-Z]+/g, (w, i, str) => {
      if (FUNCS.has(w)) return w;
      const letters = w.split("").join("*");
      return /^\s*\(/.test(str.slice(i + w.length)) ? letters + "*" : letters;
    })
    .replace(/(^|[^a-zA-Z0-9.])(\d+\.?\d*)\s*\(/g, "$1$2*(")
    .replace(/\)\s*\(/g, ")*(");
}

// Work out what kind of graph an equation needs
function buildPlot(latex) {
  const m = window.math;
  if (!m) throw new Error("Graphing is not available on this page.");
  if (/\\(le|ge|leq|geq|lt|gt)\b|[<>]/.test(latex))
    throw new Error("Inequalities cannot be graphed yet.");
  const parts = latex.replace(/\\left|\\right/g, "").split("=").map((q) => q.trim());
  if (parts.length > 2 || parts.some((q) => !q))
    throw new Error("Use one equals sign, with something on both sides.");
  const isY = (q) => q === "y" || q === "f(x)";
  let kind = "explicit", expr;
  if (parts.length === 1) expr = latexToMath(parts[0]);
  else if (isY(parts[0])) expr = latexToMath(parts[1]);
  else if (isY(parts[1])) expr = latexToMath(parts[0]);
  else {
    kind = "implicit"; // such as x² + y² = 25
    expr = "(" + latexToMath(parts[0]) + ")-(" + latexToMath(parts[1]) + ")";
  }
  const fail = new Error("Could not graph this equation. Check the LaTeX above and edit it.");
  let node;
  try { node = m.parse(expr); } catch { throw fail; }
  const names = new Set();
  node.traverse((n, path, parent) => {
    const isCall = parent && parent.isFunctionNode && path === "fn";
    if (n.isSymbolNode && !isCall && n.name !== "pi" && n.name !== "e") names.add(n.name);
  });
  if (names.has("z")) throw new Error("Graphs with z need a 3D view, which is not added yet.");
  if (kind === "implicit" && !names.has("x") && !names.has("y"))
    throw new Error("There is no x or y to graph.");
  const params = [...names].filter((n) => n !== "x" && n !== "y"); // constants get sliders
  const code = node.compile();
  try {
    code.evaluate({ lg: Math.log10, x: 1, y: 1,
      ...Object.fromEntries(params.map((n) => [n, 1])) });
  } catch { throw fail; }
  return { kind, code, params };
}

function drawPlot(canvas, plans, params, R) {
  const ratio = window.devicePixelRatio || 1;
  const w = canvas.clientWidth, h = canvas.clientHeight;
  canvas.width = w * ratio;
  canvas.height = h * ratio;
  const ctx = canvas.getContext("2d");
  ctx.scale(ratio, ratio);
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, w, h);
  const yr = (R * h) / w; // same scale on both axes, so circles look round
  const px = (x) => ((x + R) / (2 * R)) * w;
  const py = (y) => ((yr - y) / (2 * yr)) * h;
  const line = (x1, y1, x2, y2, color) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  };
  const raw = R / 4, mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const step = [1, 2, 5, 10].map((k) => k * mag).find((v) => v >= raw);
  ctx.font = "11px sans-serif";
  ctx.fillStyle = "#667";
  for (let k = Math.ceil(-R / step); k * step <= R; k++) {
    const x = k * step;
    line(px(x), 0, px(x), h, k ? "#e3e7ee" : "#444");
    if (k) ctx.fillText(String(+x.toPrecision(6)), px(x) + 2, py(0) + 12);
  }
  for (let k = Math.ceil(-yr / step); k * step <= yr; k++) {
    const y = k * step;
    line(0, py(y), w, py(y), k ? "#e3e7ee" : "#444");
    if (k) ctx.fillText(String(+y.toPrecision(6)), px(0) + 4, py(y) - 2);
  }
  plans.forEach(({ plan, color }, idx) => {
  const f = (x, y) => {
    try {
      const v = plan.code.evaluate({ lg: Math.log10, ...params, x, y });
      return typeof v === "number" ? v : NaN;
    } catch { return NaN; }
  };
  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(2, 5 - idx * 1.2); // later lines are thinner, so equal graphs show both
  ctx.lineJoin = "round";
  ctx.beginPath();
  if (plan.kind === "explicit") {
    let pen = false, prev = 0;
    for (let i = 0; i <= w; i++) {
      const y = f(-R + (i / w) * 2 * R, 0);
      if (!isFinite(y) || (pen && Math.abs(y - prev) > 2 * yr)) pen = false;
      if (!isFinite(y)) continue;
      if (pen) ctx.lineTo(i, py(y)); else ctx.moveTo(i, py(y));
      pen = true;
      prev = y;
    }
  } else {
    // Implicit curve: find where the value changes sign across small cells
    const cs = 4, nx = Math.ceil(w / cs), ny = Math.ceil(h / cs);
    const val = [];
    for (let j = 0; j <= ny; j++)
      for (let i = 0; i <= nx; i++)
        val.push(f(-R + ((i * cs) / w) * 2 * R, yr - ((j * cs) / h) * 2 * yr));
    const at = (i, j) => val[j * (nx + 1) + i];
    for (let j = 0; j < ny; j++) {
      for (let i = 0; i < nx; i++) {
        const x0 = i * cs, y0 = j * cs, pts = [];
        const cross = (p, q, x1, y1, x2, y2) => {
          if (isFinite(p) && isFinite(q) && (p < 0) !== (q < 0)) {
            const t = p / (p - q);
            pts.push([x1 + (x2 - x1) * t, y1 + (y2 - y1) * t]);
          }
        };
        cross(at(i, j), at(i + 1, j), x0, y0, x0 + cs, y0);
        cross(at(i + 1, j), at(i + 1, j + 1), x0 + cs, y0, x0 + cs, y0 + cs);
        cross(at(i, j + 1), at(i + 1, j + 1), x0, y0 + cs, x0 + cs, y0 + cs);
        cross(at(i, j), at(i, j + 1), x0, y0, x0, y0 + cs);
        for (let k = 0; k + 1 < pts.length; k += 2) {
          ctx.moveTo(pts[k][0], pts[k][1]);
          ctx.lineTo(pts[k + 1][0], pts[k + 1][1]);
        }
      }
    }
  }
  ctx.stroke();
  });
}

const PLOT_COLORS = ["#1d5fd1", "#d1471d", "#1d9a4a", "#8a3fd1", "#c28a00"];

// Floating card with the graph. Drag the top row to move it.
function Plot({ latex, onClose }) {
  const canvasRef = useRef(null);
  const dragging = useRef(null);
  const [pos, setPos] = useState({ x: 10, y: 70 });
  // One graph per line of working, each in its own colour
  const lines = useMemo(() => latex.split("\n").filter((l) => l.trim()).map((line, i) => {
    const color = PLOT_COLORS[i % PLOT_COLORS.length];
    try { return { line, color, plan: buildPlot(line) }; }
    catch (e) { return { line, color, error: e.message }; }
  }), [latex]);
  const good = lines.filter((l) => l.plan);
  const names = [...new Set(good.flatMap((l) => l.plan.params))];
  const [R, setR] = useState(10); // the graph shows x from -R to R
  const [params, setParams] = useState(() =>
    Object.fromEntries(names.map((n) => [n, 1])));
  useEffect(() => {
    if (good.length) drawPlot(canvasRef.current, good, params, R);
  });

  function grab(e) {
    if (e.target.closest("button")) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragging.current = { dx: e.clientX - pos.x, dy: e.clientY - pos.y };
  }
  function carry(e) {
    if (!dragging.current) return;
    setPos({
      x: Math.min(window.innerWidth - 60, Math.max(0, e.clientX - dragging.current.dx)),
      y: Math.min(window.innerHeight - 40, Math.max(0, e.clientY - dragging.current.dy)),
    });
  }
  const drop = () => { dragging.current = null; };

  const small = (label, onClick, aria) => (
    <button onClick={onClick} aria-label={aria} style={{ padding: "6px 12px",
      borderRadius: 6, border: "1px solid #1d5fd1", background: "#fff",
      color: "#1d5fd1", fontSize: 15 }}>{label}</button>
  );
  return (
    <div style={{ position: "absolute", left: pos.x, top: pos.y, zIndex: 5,
      width: "min(460px, calc(100% - 20px))", boxSizing: "border-box",
      padding: 12, background: "#fff", color: "#111", borderRadius: 8,
      border: "1px solid #1d5fd1", boxShadow: "0 4px 16px rgba(0,0,0,0.18)",
      display: "flex", flexDirection: "column", gap: 8 }}>
      <div onPointerDown={grab} onPointerMove={carry} onPointerUp={drop}
        onPointerCancel={drop} style={{ display: "flex", alignItems: "center",
          justifyContent: "space-between", gap: 8, cursor: "grab",
          touchAction: "none", userSelect: "none" }}>
        <span style={{ fontSize: 14, color: "#555" }}>⠿ Drag here to move</span>
        {small("Close", onClose, "Close graph")}
      </div>
      {lines.map((l, i) => (
        <div key={i} style={{ display: "flex", alignItems: "center", gap: 8,
          overflowX: "auto" }}>
          <span style={{ width: 14, height: 14, borderRadius: 7, flex: "none",
            background: l.color }} />
          <Typeset latex={l.line} size={18} />
          {l.error && <span style={{ fontSize: 14, color: "#b3261e" }}>{l.error}</span>}
        </div>
      ))}
      {good.length > 0 && (
        <>
          <canvas ref={canvasRef} style={{ display: "block", width: "100%",
            height: 260, border: "1px solid #ddd", borderRadius: 6 }} />
          {names.map((n) => (
            <label key={n} style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <span style={{ minWidth: 70 }}>{n} = {params[n]}</span>
              <input type="range" min="-10" max="10" step="0.1" value={params[n]}
                onChange={(e) => setParams({ ...params, [n]: +e.target.value })}
                style={{ flex: 1 }} />
            </label>
          ))}
          <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
            {small("−", () => setR(Math.min(500, R * 1.5)), "Zoom out")}
            {small("+", () => setR(Math.max(0.5, R / 1.5)), "Zoom in")}
            <span style={{ fontSize: 14, color: "#555" }}>
              x from −{+R.toFixed(2)} to {+R.toFixed(2)}
            </span>
          </div>
        </>
      )}
    </div>
  );
}

// Clean Claude's answer into one LaTeX line per row
function cleanLatex(text) {
  return text.replace(/```(latex)?/g, "").replace(/\$/g, "").split("\n")
    .map((l) => l.replace(/\\\\\s*$/, "").replace(/&/g, "").trim())
    .filter(Boolean).join("\n");
}

// Corrections the teacher makes are kept on this device and shown to
// Claude as examples of their handwriting on later reads
const KEY = "board-corrections";
function loadCorrections() {
  try { return JSON.parse(localStorage.getItem(KEY) || "[]"); } catch { return []; }
}
function dataUrlToBlob(url) {
  const bytes = atob(url.split(",")[1]);
  const arr = new Uint8Array(bytes.length);
  for (let i = 0; i < bytes.length; i++) arr[i] = bytes.charCodeAt(i);
  return new Blob([arr], { type: "image/png" });
}

// Handwriting the teacher confirmed (strokes plus the right LaTeX), kept on
// this device so it can be exported to train a recognizer
const SAMPLES = "board-samples";
function loadSamples() {
  try { return JSON.parse(localStorage.getItem(SAMPLES) || "[]"); } catch { return []; }
}

// The letters (unknowns) used in a parsed expression
function symbolsOf(node) {
  const names = new Set();
  node.traverse((n, path, parent) => {
    const isCall = parent && parent.isFunctionNode && path === "fn";
    if (n.isSymbolNode && !isCall && n.name !== "pi" && n.name !== "e") names.add(n.name);
  });
  return [...names].sort();
}

const toNerdamer = (t) => t.replace(/nthRoot\(/g, "nthroot(").replace(/lg\(/g, "log10(");
const fail = (message) => Object.assign(new Error(message), { keep: true });

// Solve each line (or a set of simultaneous equations). Every answer is
// checked by putting it back into the equation, and dropped if it fails.
function solveLines(latex) {
  const m = window.math, N = window.nerdamer;
  if (!m || !N || !N.solve) throw fail("Solving is not available on this page.");
  try {
    const parsed = latex.split("\n").filter((l) => l.trim()).map((raw) => {
      const parts = raw.replace(/\\left|\\right/g, "").split("=").map((q) => q.trim());
      if (parts.length > 1 && (parts[parts.length - 1] === "" || parts[parts.length - 1] === "?")) parts.pop();
      if (parts.length > 2 || parts.some((q) => !q))
        throw fail("Use one equals sign per line, with something on both sides.");
      const sides = parts.map(latexToMath);
      const vars = [...new Set(sides.flatMap((sd) => symbolsOf(m.parse(sd))))];
      if (vars.includes("z")) throw fail("Equations with z are not supported yet.");
      return { raw: parts.join(" = "), sides, vars };
    });
    const guess = (names) => Object.fromEntries(names.map((n, i) => [n, 1.3 + 0.7 * i]));
    const gap = (sides, scope) => { // how far the two sides are from equal
      const [a, b] = sides.length === 2 ? sides : [sides[0], "0"];
      return m.abs(m.evaluate("(" + a + ")-(" + b + ")", { lg: Math.log10, ...scope }));
    };

    // Simultaneous equations: as many unknowns as lines
    const all = [...new Set(parsed.flatMap((q) => q.vars))];
    if (parsed.length > 1 && all.length === parsed.length && parsed.every((q) => q.sides.length === 2)) {
      try {
        const res = N.solveEquations(parsed.map((q) => toNerdamer(q.sides[0]) + "=" + toNerdamer(q.sides[1])));
        const flat = (Array.isArray(res) ? res.flat(3) : []).map(String);
        const scope = {}, tex = [];
        for (let i = 0; i + 1 < flat.length; i += 2) {
          scope[flat[i]] = m.evaluate(flat[i + 1]);
          tex.push(flat[i] + " = " + N(flat[i + 1]).toTeX());
        }
        if (Object.keys(scope).length === all.length && parsed.every((q) => gap(q.sides, scope) < 1e-6))
          return [{ answer: tex.join(",\\ ") }];
      } catch { /* fall back to solving line by line */ }
    }

    return parsed.map((q) => {
      const none = { note: "Could not solve this line automatically." };
      try {
        if (!q.vars.length) { // plain arithmetic
          if (q.sides.length === 2)
            return { answer: q.raw + "\\quad\\text{(" + (gap(q.sides, {}) < 1e-9 ? "true" : "false") + ")}" };
          const exact = N(toNerdamer(q.sides[0])).toTeX();
          const value = m.evaluate(q.sides[0]);
          const approx = typeof value === "number" && /\\sqrt|\\pi/.test(exact)
            ? "\\ \\approx " + +value.toPrecision(6) : "";
          return { answer: q.raw + " = " + exact + approx };
        }
        const unknown = q.vars.includes("x") ? "x" : q.vars[0];
        const scope = guess(q.vars.filter((v) => v !== unknown));
        const eq = q.sides.length === 2
          ? toNerdamer(q.sides[0]) + "=" + toNerdamer(q.sides[1])
          : toNerdamer(q.sides[0]) + "=0";
        const roots = String(N.solve(eq, unknown)).replace(/^\[|\]$/g, "")
          .split(",").map((t) => t.trim()).filter(Boolean);
        const good = [];
        roots.forEach((r) => {
          try {
            const v = m.evaluate(r, { ...scope });
            if (gap(q.sides, { ...scope, [unknown]: v }) < 1e-6 &&
                !good.some((g) => m.abs(m.subtract(g.v, v)) < 1e-9)) good.push({ r, v });
          } catch { /* a root that cannot be checked is dropped */ }
        });
        if (!good.length || roots.length > 6) return none;
        return { answer: good.map((g) => unknown + " = " + N(g.r).toTeX()).join(",\\ ") };
      } catch { return none; }
    });
  } catch (e) {
    throw e.keep ? e : fail("Could not read this as maths. Check the LaTeX above and edit it.");
  }
}

function errorText(code) {
  if (code === "not_granted") return "Claude access was declined, so the equation cannot be read.";
  if (code === "rate_limited") return "Too many requests. Wait a moment, then try again.";
  if (code === "unavailable" || code === "images_unavailable")
    return "Reading handwriting works only when this page is open in Claude.";
  return "Something went wrong. Try again.";
}

export default function App() {
  const canvasRef = useRef(null);
  const current = useRef(null); // the line being drawn right now
  const lastPan = useRef(null);
  const [mode, setMode] = useState("write");
  // Each slide holds strokes (arrays of points) and typed equations (objects)
  const [slides, setSlides] = useState([[]]);
  const [slide, setSlide] = useState(0);
  const items = slides[slide];
  const strokes = items.filter(Array.isArray);
  const equations = items.filter((i) => !Array.isArray(i));
  const [past, setPast] = useState([]); // earlier versions of the slides, for Undo
  const setItems = (next) => {
    setPast((p) => [...p.slice(-49), slides]);
    setSlides(slides.map((s, i) => (i === slide ? next : s)));
  };
  const [selected, setSelected] = useState([]);
  const [rec, setRec] = useState(null); // reading state of the selection
  const [selectedEq, setSelectedEq] = useState(null); // typed equation picked with Select
  const [plot, setPlot] = useState(null); // equation being graphed
  const [solved, setSolved] = useState(null); // answer for the selection
  const [penColor, setPenColor] = useState("#111");
  const [learned, setLearned] = useState(() => loadCorrections().length);
  const [sampleCount, setSampleCount] = useState(() => loadSamples().length);
  const [canSave, setCanSave] = useState(false); // can this page offer a file download?
  const eqRefs = useRef({}); // where typed equations are on screen (for the eraser)
  const erasing = useRef(null); // last eraser position
  const [showGrid, setShowGrid] = useState(true);
  const [view, setView] = useState({ scale: 1, x: 0, y: 0 }); // zoom and pan
  const source = selectedEq ? selectedEq.original || [] : selected; // handwriting behind the selection
  const preview = useMemo(
    () => (source.length ? toCanvas(source).toDataURL("image/png") : null),
    [source]);

  function deselect() {
    setSelected([]);
    setSelectedEq(null);
    setRec(null);
    setSolved(null);
  }

  function redraw() {
    const canvas = canvasRef.current;
    const ratio = window.devicePixelRatio || 1;
    canvas.width = canvas.clientWidth * ratio;
    canvas.height = canvas.clientHeight * ratio;
    const ctx = canvas.getContext("2d");
    ctx.scale(ratio, ratio);
    ctx.translate(view.x, view.y);
    ctx.scale(view.scale, view.scale);
    if (showGrid) {
      drawGrid(ctx, -view.x / view.scale, -view.y / view.scale,
        (canvas.clientWidth - view.x) / view.scale,
        (canvas.clientHeight - view.y) / view.scale, view.scale);
    }
    strokes.forEach((s) => {
      if (selected.includes(s))
        drawLine(ctx, s, "rgba(29,95,209,0.25)", 11); // soft blue halo
      drawLine(ctx, s, s.color || "#111");
    });
    if (current.current) {
      if (mode === "write") drawLine(ctx, current.current, penColor);
      else drawLine(ctx, current.current, "#e07b00", 2);
    }
  }

  useEffect(() => {
    redraw();
    window.addEventListener("resize", redraw);
    return () => window.removeEventListener("resize", redraw);
  });

  useEffect(() => {
    let on = true;
    Promise.resolve(window.claude && window.claude.use("downloads"))
      .then((d) => { if (on && d) setCanSave(true); }).catch(() => {});
    return () => { on = false; };
  }, []);

  function position(e) {
    const box = canvasRef.current.getBoundingClientRect();
    return {
      x: (e.clientX - box.left - view.x) / view.scale,
      y: (e.clientY - box.top - view.y) / view.scale,
    };
  }

  // Erase whatever the eraser touches between its last and current position
  function eraseTo(e) {
    const to = position(e);
    const from = erasing.current || to;
    erasing.current = to;
    const r = 14 / view.scale;
    const n = Math.max(1, Math.ceil(Math.hypot(to.x - from.x, to.y - from.y) / (r / 2)));
    const probes = Array.from({ length: n + 1 }, (_, i) => ({
      x: from.x + ((to.x - from.x) * i) / n,
      y: from.y + ((to.y - from.y) * i) / n,
    }));
    const touches = (s) => s.some((p, k) => {
      const b = s[k + 1] || p;
      const dx = b.x - p.x, dy = b.y - p.y, len = dx * dx + dy * dy;
      return probes.some((q) => {
        const t = len ? Math.max(0, Math.min(1, ((q.x - p.x) * dx + (q.y - p.y) * dy) / len)) : 0;
        return Math.hypot(q.x - (p.x + t * dx), q.y - (p.y + t * dy)) < r;
      });
    });
    const gone = new Set(equations.filter((q, i) => {
      const el = eqRefs.current[i];
      if (!el) return false;
      const b = el.getBoundingClientRect();
      return e.clientX >= b.left && e.clientX <= b.right &&
        e.clientY >= b.top && e.clientY <= b.bottom;
    }));
    setSlides((all) => all.map((sl, i) => (i !== slide ? sl : sl.filter(
      (item) => (Array.isArray(item) ? !touches(item) : !gone.has(item))))));
  }

  function start(e) {
    if (!e.isPrimary) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    if (mode === "erase") {
      setPast((p) => [...p.slice(-49), slides]);
      erasing.current = null;
      eraseTo(e);
      return;
    }
    if (mode === "pan") {
      lastPan.current = { x: e.clientX, y: e.clientY };
      return;
    }
    current.current = [position(e)];
    redraw();
  }

  function move(e) {
    if (mode === "erase" && erasing.current && e.isPrimary) {
      eraseTo(e);
      return;
    }
    if (mode === "pan" && lastPan.current && e.isPrimary) {
      const dx = e.clientX - lastPan.current.x;
      const dy = e.clientY - lastPan.current.y;
      lastPan.current = { x: e.clientX, y: e.clientY };
      setView((v) => ({ ...v, x: v.x + dx, y: v.y + dy }));
      return;
    }
    if (!e.isPrimary || !current.current) return;
    current.current.push(position(e));
    redraw();
  }

  function end(e) {
    if (mode === "pan" || mode === "erase") {
      lastPan.current = null;
      erasing.current = null;
      return;
    }
    if (!e.isPrimary || !current.current) return;
    const line = current.current;
    current.current = null;
    if (mode === "write") {
      line.color = penColor;
      setItems([...items, line]);
    } else {
      // A stroke is selected if most of it lies inside the loop
      const picked = strokes.filter(
        (s) => s.filter((p) => inside(p, line)).length > s.length / 2);
      // With no handwriting inside the loop, pick a typed equation instead
      const eq = picked.length ? null : equations.find(
        (q) => inside({ x: q.x + 4, y: q.y + q.size * 0.6 }, line));
      setSelected(picked);
      setSelectedEq(eq || null);
      setRec(eq ? { status: "done", latex: eq.latex, read: eq.latex } : null);
    }
  }

  function changeMode(next) {
    setMode(next);
    deselect();
  }

  // Undo goes back to the previous version of the slides
  function undo() {
    if (!past.length) return;
    const before = past[past.length - 1];
    setPast(past.slice(0, -1));
    setSlides(before);
    setSlide(Math.min(slide, before.length - 1));
    deselect();
  }

  // Ask Claude to read the selected handwriting as LaTeX. When retry is true
  // the first reading was wrong, so Claude is told that and takes more care.
  // This is the one function to swap for your own recognizer later.
  async function readEquation(retry) {
    const previous = retry && rec && rec.latex;
    setRec({ status: "working" });
    setSolved(null);
    try {
      // Your own trained model comes first when a server for it is set up
      // (see server.py). Tapping Read again asks Claude for a second opinion.
      if (!retry && window.BOARD_MODEL_URL) {
        try {
          const res = await fetch(window.BOARD_MODEL_URL, {
            method: "POST", headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ strokes: source.map((st) => st.map((q) => [q.x, q.y])) }),
          });
          const data = await res.json();
          const own = (data.lines || []).map((l) => l.latex).filter(Boolean).join("\n");
          if (own) { setRec({ status: "done", latex: own, read: own }); return; }
        } catch { /* the server is not running: fall back to Claude */ }
      }
      const sample = await (window.claude && window.claude.use("sample"));
      if (!sample) throw { code: "unavailable" };
      // Earlier corrections go along as examples of this teacher's handwriting
      const limits = await sample.limits().catch(() => null);
      const room = limits && limits.images ? limits.images.maxCount - 1 : 0;
      const keep = Math.max(0, Math.min(4, room));
      const examples = keep ? loadCorrections().slice(-keep) : [];
      const target = await new Promise((done) =>
        toCanvas(source).toBlob(done, "image/png"));
      const intro = examples.length
        ? "The first " + examples.length + " image(s) are earlier examples of this teacher's handwriting with the correct LaTeX: " +
          examples.map((c, i) => "image " + (i + 1) + " is " + c.latex.replace(/\n/g, " ; ")).join(" | ") +
          ". Learn how this teacher writes. The LAST image is the one to read. "
        : "";
      const hint = previous
        ? ` A first reading, "${previous}", was wrong, so look at the image again carefully and correct it.`
        : "";
      const { text } = await sample(
        intro + "The image shows handwritten maths on one or more lines. When there are several lines, each line is the next step of one piece of working and follows from the line above, so use the neighbouring lines to work out unclear symbols. Common mix-ups: a single closed loop is the digit 0, never the letter o, unless it is clearly part of a word; a single vertical stroke is 1; a letter x is two crossing strokes while a multiplication sign is smaller and sits between numbers; y has a tail below the line; an equals sign is two short horizontal strokes. Reply with only the LaTeX, one row per written line, in order, with no dollar signs, no align environment and no explanation. If you cannot read it, reply with a single question mark." + hint,
        { images: [...examples.map((c) => dataUrlToBlob(c.img)), target],
          modelTier: retry ? "default" : "quick", cache: false });
      const latex = cleanLatex(text);
      setRec(latex && latex !== "?"
        ? { status: "done", latex, read: latex }
        : { status: "error",
            message: "Could not read this. Try writing it larger or more neatly." });
    } catch (e) {
      setRec({ status: "error", message: errorText(e && e.code) });
    }
  }

  // Keep the strokes and the confirmed LaTeX of a single-line equation
  function keepSample() {
    if (!rec || rec.status !== "done" || !source.length || rec.latex.includes("\n")) return;
    try {
      const list = loadSamples();
      const first = source[0][0];
      const id = source.flat().length + "|" + Math.round(first.x) + "|" + Math.round(first.y);
      const entry = { id, label: rec.latex,
        strokes: source.map((st) => st.map((q) => [Math.round(q.x * 10) / 10, Math.round(q.y * 10) / 10])) };
      const at = list.findIndex((q) => q.id === id);
      if (at >= 0) list[at] = entry; else list.push(entry);
      const kept = list.slice(-200);
      localStorage.setItem(SAMPLES, JSON.stringify(kept));
      setSampleCount(kept.length);
    } catch { /* storage full or unavailable: skip */ }
  }

  // Save every kept sample as one file for the training notebook
  async function exportSamples() {
    const samples = loadSamples().map((q, i) => ({ id: "board-" + i, label: q.label, strokes: q.strokes }));
    const data = JSON.stringify({ format: "board-samples-v1", samples });
    try {
      const downloads = await (window.claude && window.claude.use("downloads"));
      if (downloads) {
        await downloads.save({ filename: "board-samples.json", data });
      } else if (!window.claude) { // running in your own project: plain download
        const a = document.createElement("a");
        a.href = URL.createObjectURL(new Blob([data], { type: "application/json" }));
        a.download = "board-samples.json";
        a.click();
      }
    } catch { /* the viewer declined or saving is unavailable */ }
  }

  // When the teacher fixes a reading, keep the fix as a worked example
  function saveCorrection() {
    keepSample();
    if (!rec || rec.status !== "done" || !rec.read || rec.latex === rec.read || !preview) return;
    try {
      const list = loadCorrections().filter((c) => c.latex !== rec.latex);
      list.push({ img: preview, latex: rec.latex });
      localStorage.setItem(KEY, JSON.stringify(list.slice(-6)));
      setLearned(list.slice(-6).length);
    } catch { /* storage unavailable: skip */ }
  }

  function replaceWithTyped() {
    saveCorrection();
    const pts = selected.flat();
    const left = Math.min(...pts.map((p) => p.x));
    const top = Math.min(...pts.map((p) => p.y));
    const height = Math.max(...pts.map((p) => p.y)) - top;
    const lineCount = rec.latex.split("\n").filter(Boolean).length || 1;
    const eq = {
      latex: rec.latex, x: left, y: top,
      size: Math.min(56, Math.max(22, (height / lineCount) * 0.8)),
      original: selected,
    };
    setItems([...items.filter((i) => !selected.includes(i)), eq]);
    deselect();
  }

  function solveNow() {
    saveCorrection();
    try {
      setSolved({ status: "done", rows: solveLines(rec.latex) });
    } catch (e) {
      setSolved({ status: "error", message: e.message });
    }
  }

  // Write the answer on the board, under the selection
  function putAnswer() {
    const answers = solved.rows.filter((r) => r.answer).map((r) => r.answer).join("\n");
    let left, bottom;
    if (source.length) {
      const pts = source.flat();
      left = Math.min(...pts.map((p) => p.x));
      bottom = Math.max(...pts.map((p) => p.y));
    } else {
      left = selectedEq.x;
      bottom = selectedEq.y + selectedEq.size * 1.6 * rec.latex.split("\n").length;
    }
    setItems([...items, { latex: answers, x: left, y: bottom + 24, size: 26 }]);
    deselect();
  }

  // Claude writes the working towards the answer that was already checked
  async function showSteps() {
    const answers = solved.rows.filter((r) => r.answer).map((r) => r.answer).join(" ; ");
    setSolved((v) => ({ ...v, steps: { status: "working" } }));
    try {
      const sample = await (window.claude && window.claude.use("sample"));
      if (!sample) throw { code: "unavailable" };
      const { text } = await sample(
        "A teacher is solving this on a board:\n" + rec.latex + "\nThe checked answer is:\n" + answers +
        "\nWrite the working as LaTeX, one row per step, ending with that answer. No dollar signs, no words outside LaTeX, at most 8 rows.",
        { modelTier: "default", cache: false });
      setSolved((v) => ({ ...v, steps: { status: "done", latex: cleanLatex(text) } }));
    } catch (e) {
      setSolved((v) => ({ ...v, steps: { status: "error", message: errorText(e && e.code) } }));
    }
  }

  // Keep edits made to the LaTeX of a typed equation
  function saveEquation() {
    saveCorrection();
    setItems(items.map((i) =>
      (i === selectedEq ? { ...selectedEq, latex: rec.latex } : i)));
    deselect();
  }

  // Zoom around the middle of the screen
  function zoom(factor) {
    const canvas = canvasRef.current;
    const cx = canvas.clientWidth / 2, cy = canvas.clientHeight / 2;
    setView((v) => {
      const scale = Math.min(4, Math.max(0.25, v.scale * factor));
      const wx = (cx - v.x) / v.scale, wy = (cy - v.y) / v.scale;
      return { scale, x: cx - wx * scale, y: cy - wy * scale };
    });
  }

  function goTo(index) {
    if (index < 0 || index >= slides.length) return;
    setSlide(index);
    deselect();
  }

  function addSlide() {
    setPast((p) => [...p.slice(-49), slides]);
    setSlides([...slides, []]);
    setSlide(slides.length);
    deselect();
  }

  const button = (label, onClick, active) => (
    <button onClick={onClick} style={{
      padding: "10px 18px", borderRadius: 6, border: "1px solid #1d5fd1",
      background: active ? "#1d5fd1" : "#fff",
      color: active ? "#fff" : "#1d5fd1", fontSize: 16,
    }}>{label}</button>
  );

  return (
    <div style={{ position: "fixed", inset: 0, display: "flex",
      flexDirection: "column", background: "#fff", color: "#111" }}>
      <div style={{ display: "flex", gap: 8, padding: 10, flexWrap: "wrap",
        borderBottom: "1px solid #ddd" }}>
        {button("Write", () => changeMode("write"), mode === "write")}
        {[["#111", "Black"], ["#1d5fd1", "Blue"], ["#d1241d", "Red"],
          ["#1d8a3a", "Green"], ["#7a3fd1", "Purple"]].map(([c, name]) => (
          <button key={c} aria-label={name + " pen"}
            onClick={() => { setPenColor(c); changeMode("write"); }}
            style={{ width: 34, height: 34, borderRadius: 17, background: c,
              border: "3px solid #fff", cursor: "pointer",
              boxShadow: penColor === c ? "0 0 0 2px " + c : "none" }} />
        ))}
        {button("Erase", () => changeMode("erase"), mode === "erase")}
        {button("Select", () => changeMode("select"), mode === "select")}
        {button("Pan", () => changeMode("pan"), mode === "pan")}
        {button("Undo", undo)}
        {button("Clear", () => { setItems([]); deselect(); })}
        {button("Grid", () => setShowGrid(!showGrid), showGrid)}
        {button("−", () => zoom(1 / 1.25))}
        {button(`${Math.round(view.scale * 100)}%`,
          () => setView({ scale: 1, x: 0, y: 0 }))}
        {button("+", () => zoom(1.25))}
        {sampleCount > 0 && (canSave || !window.claude) &&
          button("Export " + sampleCount, exportSamples)}
        <span style={{ marginLeft: "auto", display: "flex", gap: 8,
          alignItems: "center" }}>
          {button("◀", () => goTo(slide - 1))}
          <span style={{ minWidth: 56, textAlign: "center", fontSize: 16 }}>
            {slide + 1} / {slides.length}
          </span>
          {button("▶", () => goTo(slide + 1))}
          {button("Add slide", addSlide)}
        </span>
      </div>

      <div style={{ flex: 1, minHeight: 0, position: "relative",
        overflow: "hidden" }}>
        <canvas ref={canvasRef}
          onPointerDown={start} onPointerMove={move}
          onPointerUp={end} onPointerCancel={end}
          style={{ position: "absolute", inset: 0, width: "100%",
            height: "100%", touchAction: "none",
            cursor: mode === "pan" ? "grab" : mode === "erase" ? "cell" : "crosshair" }} />
        {/* Typed equations sit on top, moving and zooming with the board */}
        <div style={{ position: "absolute", left: 0, top: 0,
          transformOrigin: "0 0", pointerEvents: "none",
          transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})` }}>
          {equations.map((eq, i) => (
            <div key={i} ref={(el) => { eqRefs.current[i] = el; }}
              style={{ position: "absolute", left: eq.x,
              top: eq.y, whiteSpace: "nowrap", outlineOffset: 4,
              outline: eq === selectedEq ? "2px solid #1d5fd1" : "none" }}>
              <Steps latex={eq.latex} size={eq.size} />
            </div>
          ))}
        </div>
      </div>

      {(selected.length > 0 || selectedEq) && (
        <div style={{ position: "absolute", left: 10, bottom: 10, zIndex: 4,
          width: "min(420px, calc(100% - 20px))", boxSizing: "border-box",
          padding: 12, background: "#fff", color: "#111", maxHeight: "65vh",
          overflowY: "auto", border: "1px solid #1d5fd1", borderRadius: 8,
          display: "flex", flexDirection: "column", gap: 8 }}>
          {preview && <img src={preview} alt="Selected writing"
            style={{ display: "block", maxWidth: "100%", maxHeight: 100,
              alignSelf: "flex-start" }} />}
          {!rec && button("Read equation", () => readEquation(false), true)}
          {rec && rec.status === "working" && <div>Reading the equation…</div>}
          {rec && rec.status === "error" && (
            <>
              <div>{rec.message}</div>
              {button("Try again", () => readEquation(false))}
            </>
          )}
          {rec && rec.status === "done" && (
            <>
              <textarea value={rec.latex} aria-label="LaTeX of the equation"
                rows={Math.max(2, rec.latex.split("\n").length)}
                onChange={(e) => { setRec({ ...rec, latex: e.target.value }); setSolved(null); }}
                style={{ fontSize: 16, padding: 8, borderRadius: 6,
                  border: "1px solid #bbb", color: "#111", background: "#fff",
                  fontFamily: "inherit", resize: "vertical" }} />
              <div style={{ overflowX: "auto", padding: "4px 0" }}>
                <Steps latex={rec.latex} size={28} />
              </div>
              <div style={{ fontSize: 14, color: "#555" }}>
                Each row is one line you wrote. Wrong? Edit it, or read again.
                {learned > 0 && (
                  <> Learning from {learned} of your corrections on this device.{" "}
                    <button onClick={() => {
                      try { localStorage.removeItem(KEY); } catch { /* ignore */ }
                      setLearned(0);
                    }} style={{ border: 0, background: "none", color: "#1d5fd1",
                      textDecoration: "underline", fontSize: 14, padding: 0 }}>
                      Forget them
                    </button>
                  </>
                )}
              </div>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                {button("Plot graph", () => { saveCorrection(); setPlot({ latex: rec.latex }); }, true)}
                {button("Solve", solveNow, true)}
                {selectedEq
                  ? button("Save changes", saveEquation)
                  : button("Replace with neat equation", replaceWithTyped)}
                {source.length > 0 && button("Read again", () => readEquation(true))}
                {!selectedEq && button("Keep my writing", () => setRec(null))}
              </div>
            </>
          )}
          {solved && solved.status === "error" && (
            <div style={{ color: "#b3261e" }}>{solved.message}</div>
          )}
          {solved && solved.status === "done" && (
            <div style={{ borderTop: "1px solid #ddd", paddingTop: 8, display: "flex",
              flexDirection: "column", gap: 6 }}>
              {solved.rows.map((r, i) => r.answer
                ? <div key={i} style={{ overflowX: "auto" }}><Typeset latex={r.answer} size={26} /></div>
                : <div key={i} style={{ fontSize: 14, color: "#b3261e" }}>{r.note}</div>)}
              {solved.rows.some((r) => r.answer) && (
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  {button("Put answer on board", putAnswer)}
                  {!solved.steps && button("Show steps", showSteps)}
                </div>
              )}
              {solved.steps && solved.steps.status === "working" && <div>Writing the steps…</div>}
              {solved.steps && solved.steps.status === "error" && <div>{solved.steps.message}</div>}
              {solved.steps && solved.steps.status === "done" && (
                <>
                  <Steps latex={solved.steps.latex} size={22} />
                  <div style={{ fontSize: 13, color: "#555" }}>
                    The answer is checked by putting it back into the equation. The steps are written by Claude.
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      )}

      {plot && <Plot key={plot.latex} latex={plot.latex}
        onClose={() => setPlot(null)} />}
    </div>
  );
}
