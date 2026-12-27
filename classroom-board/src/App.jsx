import { latexToMath } from "./mathInput";
import { checkWork } from "./checkWork";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import BoardTools from "./BoardTools";
import { boards, inkColor } from "./boardThemes";
import { activePen, defaultPenSettings, drawLine, inkLayers, strokeStyle } from "./penStyles";
import "./EquationPanel.css";
import HandwritingReview from "./HandwritingReview";
import HandwritingPractice from "./HandwritingPractice";
import NotesDialog from "./NotesDialog";
import { downloadJson, downloadSamples, loadSamples, readInk, recordedPoints, repeatSuggestion,
  saveSample, verifiedText, READ_HELP, READ_TIMEOUT } from "./handwriting";
import { packBoard, START_VIEW, unpackBoard, zoomAt } from "./boardDocument";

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

// Light grid over the visible part of the board (x0,y0 to x1,y1)
function drawGrid(ctx, x0, y0, x1, y1, scale, board) {
  const step = 38;
  ctx.lineWidth = 1 / scale;
  const line = (ax, ay, bx, by, i) => {
    ctx.strokeStyle = i % 5 === 0 ? board.major : board.grid;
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

// Crop selected strokes for the teacher’s preview. Recognition uses the original points.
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
  strokes.forEach((s) => drawLine(ctx, s, strokeStyle(s, boards.White)));
  return c;
}

// A neat typed equation. The local MathJax bundle draws it as SVG.
function Typeset({ latex, size }) {
  const ref = useRef(null);
  useEffect(() => {
    let cancelled = false;
    const mj = window.MathJax;
    if (!mj?.startup?.promise) {
      ref.current.textContent = latex;
      return;
    }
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
  return <span ref={ref} style={{ fontSize: size }} />;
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

function drawPlot(canvas, plans, params, R, source = canvas) {
  const w = source.clientWidth, h = source.clientHeight;
  const ratio = source === canvas ? window.devicePixelRatio || 1 : 1800 / w;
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
  ctx.font = "11px " + getComputedStyle(document.body).fontFamily;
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
function Plot({ latex, onClose, snapshot }) {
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
    if (!good.length) return;
    drawPlot(canvasRef.current, good, params, R);
    snapshot.current = () => {
      const image = document.createElement("canvas");
      drawPlot(image, good, params, R, canvasRef.current);
      const legend = good.map(l => l.line);
      if (names.length) legend.push(names.map(key => key + "=" + params[key]).join(",\\quad "));
      return { image, latex: legend.join("\n") };
    };
    return () => { snapshot.current = null; };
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
      width: "min(460px, calc(100% - var(--rail-space) - 10px))", boxSizing: "border-box",
      maxHeight: "calc(100% - 80px)", overflow: "auto",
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

export default function App({ storage }) {
  const { initial } = storage;
  const [saveStatus, setSaveStatus] = useState(storage.status);
  const canvasRef = useRef(null);
  const current = useRef(null); // the line being drawn right now
  const lastPan = useRef(null);
  const [mode, setMode] = useState("write");
  // Each slide holds strokes (arrays of points) and typed equations (objects)
  const [slides, setSlides] = useState(initial.slides);
  const [slide, setSlide] = useState(initial.slide);
  const items = slides[slide];
  const { highlights, strokes, equations } = useMemo(() => inkLayers(items), [items]);
  const [past, setPast] = useState([]);
  const [selected, setSelected] = useState([]);
  const [rec, setRec] = useState(null); // reading state of the selection
  const [selectedEq, setSelectedEq] = useState(null); // typed equation picked with Select
  const [plot, setPlot] = useState(null); // equation being graphed
  const plotSnapshot = useRef(null);
  const [notes, setNotes] = useState(null);
  const [solved, setSolved] = useState(null); // answer for the selection
  const editorRef = useRef(null);
  const [pen, setPen] = useState(initial.pen);
  const [penSettings, setPenSettings] = useState(initial.penSettings ?? defaultPenSettings);
  const [theme, setTheme] = useState(initial.theme);
  const board = boards[theme];
  const pendingRead = useRef(null);
  const [handwriting, setHandwriting] = useState(null);
  const [sampleCount, setSampleCount] = useState(() => {
    try { return loadSamples().length; } catch { return 0; }
  });
  const eqRefs = useRef({}); // where typed equations are on screen (for the eraser)
  const erasing = useRef(null); // last eraser position
  const [showGrid, setShowGrid] = useState(initial.showGrid);
  const [view, setView] = useState(initial.view);
  const wheelTimer = useRef(null);
  const lesson = useMemo(() => ({ slides, slide, theme, pen, penSettings, showGrid, view }),
    [slides, slide, theme, pen, penSettings, showGrid, view]);

  useLayoutEffect(() => {
    storage.update(lesson, setSaveStatus, !!(lastPan.current || erasing.current || wheelTimer.current));
  }, [lesson, storage]);

  useEffect(() => {
    const onHide = () => { if (document.hidden) storage.flush(); };
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("pagehide", storage.flush);
    return () => {
      document.removeEventListener("visibilitychange", onHide);
      window.removeEventListener("pagehide", storage.flush);
    };
  }, [storage]);

  function remember(snapshot = { slides, slide }) {
    setPast(p => [...p.slice(-49), snapshot]);
  }

  function setItems(next) {
    remember();
    setSlides(slides.map((s, i) => (i === slide ? next : s)));
  }
  const source = selectedEq ? selectedEq.original || [] : selected; // handwriting behind the selection
  const preview = useMemo(
    () => (source.length ? toCanvas(source).toDataURL("image/png") : null),
    [source]);
  const savedText = useMemo(() => {
    if (!selected.length || handwriting || !sampleCount) return null;
    try { return verifiedText(selected); } catch { return null; }
  }, [selected, handwriting, sampleCount]);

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
        (canvas.clientHeight - view.y) / view.scale, view.scale, board);
    }
    const line = current.current;
    highlights.forEach(s => drawLine(ctx, s, strokeStyle(s, board)));
    if (line?.penType === "Highlighter") drawLine(ctx, line, strokeStyle(line, board));
    strokes.forEach((s) => {
      const style = strokeStyle(s, board);
      if (selected.includes(s))
        drawLine(ctx, s, { color: theme === "White" ? "#1d5fd140" : "#69bcff80", weight: style.weight + 8 });
      drawLine(ctx, s, style);
    });
    if (line && line.penType !== "Highlighter") {
      drawLine(ctx, line, mode === "write" ? strokeStyle(line, board) : { color: "#e07b00", weight: 2 });
    }
  }

  useEffect(() => {
    redraw();
    window.addEventListener("resize", redraw);
    return () => window.removeEventListener("resize", redraw);
  }, [items, view, selected, mode, pen, board, showGrid]);

  // A slow response must never be applied to a different selection.
  useEffect(() => () => {
    pendingRead.current?.abort();
    pendingRead.current = null;
  }, [selected, selectedEq]);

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
        return Math.hypot(q.x - (p.x + t * dx), q.y - (p.y + t * dy)) < r + (s.width ?? 3) / 2;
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
      remember();
      erasing.current = null;
      eraseTo(e);
      return;
    }
    if (mode === "pan") {
      lastPan.current = { x: e.clientX, y: e.clientY };
      return;
    }
    current.current = [position(e)];
    if (mode === "write") Object.assign(current.current, activePen(pen, penSettings));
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
      storage.flush();
      return;
    }
    if (!e.isPrimary || !current.current) return;
    const line = current.current;
    current.current = null;
    if (mode === "write") {
      setItems([...items, line]);
    } else {
      // A stroke is selected if most of it lies inside the loop
      const picked = strokes.filter(
        (s) => s.filter((p) => inside(p, line)).length > s.length / 2);
      // With no handwriting inside the loop, pick a typed equation instead
      const eq = picked.length ? null : equations.find(
        (q) => inside({ x: q.x + 4, y: q.y + q.size * 0.6 }, line));
      setSolved(null);
      setSelected(picked);
      setSelectedEq(eq || null);
      setRec(eq ? { status: "done", latex: eq.latex } : null);
    }
  }

  function changeMode(next) {
    setMode(next);
    deselect();
  }

  function restore(snapshot) {
    setSlides(snapshot.slides);
    setSlide(snapshot.slide);
    if (snapshot.view) {
      setPen(snapshot.pen);
      setPenSettings(snapshot.penSettings ?? defaultPenSettings);
      setTheme(snapshot.theme);
      setShowGrid(snapshot.showGrid);
      setView(snapshot.view);
      setPlot(null);
      setMode("write");
    }
    deselect();
  }

  async function openFile(file) {
    try {
      const next = unpackBoard(JSON.parse(await file.text()));
      if ((slides.length > 1 || items.length) &&
          !window.confirm("Replace all slides with this backup? You can undo this until you reload.")) return;
      remember(lesson);
      restore(next);
    } catch {
      window.alert("Could not open this file. Choose a Mini-Board backup. Your slides are unchanged.");
    }
  }

  function downloadBoard() {
    downloadJson(packBoard(lesson), "mini-board-" + new Date().toISOString().slice(0, 10) + ".json");
  }

  function exportNotes() {
    setNotes({ lesson, graph: plotSnapshot.current?.() ?? null });
  }

  function undo() {
    if (!past.length) return;
    const before = past[past.length - 1];
    setPast(past.slice(0, -1));
    restore(before);
  }

  async function readEquation() {
    const controller = new AbortController();
    pendingRead.current = controller;
    const timeout = setTimeout(() => controller.abort(), READ_TIMEOUT);
    const previous = rec?.latex;
    setRec({ status: "working" });
    setSolved(null);
    try {
      const strokes = source.map(st => st.map(({ x, y }) => [x, y]));
      const { latex } = await readInk(strokes, controller.signal);
      if (pendingRead.current !== controller) return;
      setRec(latex
        ? { status: "done", latex, suggestion: repeatSuggestion(latex) }
        : { status: "error", latex: previous, message: "No equation detected. Try circling the writing again." });
    } catch {
      if (pendingRead.current !== controller) return;
      setRec({ status: "error", latex: previous, message: controller.signal.aborted
        ? "The local recognizer took too long. Try again or type your equation."
        : "Could not read locally. " + READ_HELP + " You can also type the equation." });
    } finally {
      clearTimeout(timeout);
      if (pendingRead.current === controller) pendingRead.current = null;
    }
  }

  // Keep the strokes and the confirmed LaTeX of a single-line equation
  function keepSample() {
    if (!rec || rec.status !== "done" || !source.length || rec.latex.includes("\n")) return;
    try {
      setSampleCount(saveSample(recordedPoints(source), rec.latex.trim()).length);
      setRec({ ...rec, notice: "Sample saved on this device." });
    } catch (error) {
      setRec({ ...rec, notice: error instanceof DOMException
        ? "Could not save the sample. Check browser storage." : error.message });
    }
  }

  function exportSamples() {
    try { downloadSamples(loadSamples()); }
    catch { setHandwriting("review"); }
  }

  function replaceWithTyped() {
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
    try {
      setSolved({ status: "done", rows: solveLines(rec.latex) });
    } catch (e) {
      setSolved({ status: "error", message: e.message });
    }
  }

  function editLine(line) {
    const element = editorRef.current;
    const lines = element.value.split("\n");
    const start = lines.slice(0, line - 1).reduce((length, text) => length + text.length + 1, 0);
    element.focus();
    element.setSelectionRange(start, start + lines[line - 1].length);
    element.scrollIntoView({ block: "nearest" });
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

  // Keep edits made to the LaTeX of a typed equation
  function saveEquation() {
    setItems(items.map((i) =>
      (i === selectedEq ? { ...selectedEq, latex: rec.latex } : i)));
    deselect();
  }

  useEffect(() => {
    const canvas = canvasRef.current;
    function wheel(event) {
      const unit = event.deltaMode;
      if (!event.deltaY) return;
      event.preventDefault();
      if (current.current || lastPan.current || erasing.current) return;

      const box = canvas.getBoundingClientRect();
      const x = event.clientX - box.left, y = event.clientY - box.top;
      const pixels = event.deltaY * (unit === WheelEvent.DOM_DELTA_LINE ? 32
        : unit === WheelEvent.DOM_DELTA_PAGE ? box.height : 1);
      const factor = 1.2 ** Math.max(-3, Math.min(3, -pixels / 100));
      setView(v => zoomAt(v, factor, x, y));

      // Save one view at the end of a wheel or trackpad gesture.
      clearTimeout(wheelTimer.current);
      wheelTimer.current = setTimeout(() => {
        wheelTimer.current = null;
        if (!lastPan.current && !erasing.current) storage.flush();
      }, 150);
    }
    canvas.addEventListener("wheel", wheel, { passive: false });
    return () => {
      canvas.removeEventListener("wheel", wheel);
      clearTimeout(wheelTimer.current);
    };
  }, [storage]);

  function zoom(factor) {
    const canvas = canvasRef.current;
    const cx = canvas.clientWidth / 2, cy = canvas.clientHeight / 2;
    setView(v => zoomAt(v, factor, cx, cy));
  }

  function goTo(index) {
    if (index < 0 || index >= slides.length) return;
    setSlide(index);
    deselect();
  }

  function addSlide() {
    remember();
    setSlides([...slides, []]);
    setSlide(slides.length);
    deselect();
  }

  const button = (label, onClick, active) => (
    <button type="button" onClick={onClick} className={active ? "primary" : undefined}>
      {label}
    </button>
  );

  return (
    <div className="classroom" style={{ background: board.background, color: inkColor(board) }}>
      <BoardTools mode={mode} changeMode={changeMode} pen={pen} setPen={setPen}
        penSettings={penSettings} setPenSettings={setPenSettings}
        undo={undo} canUndo={past.length > 0} zoom={zoom} scale={view.scale}
        resetView={() => setView(START_VIEW)}
        saveStatus={saveStatus} downloadBoard={downloadBoard} openFile={openFile} exportNotes={exportNotes}
        theme={theme} setTheme={setTheme} showGrid={showGrid} toggleGrid={() => setShowGrid(!showGrid)}
        clearSlide={() => { setItems([]); deselect(); }}
        slide={slide} count={slides.length} goTo={goTo} addSlide={addSlide}
        sampleCount={sampleCount} exportSamples={exportSamples}
        reviewSamples={() => setHandwriting("review")} practice={() => setHandwriting("practice")} />

      {saveStatus.error && (
        <div className="save-warning" role="alert">
          <span>{saveStatus.error}</span>
          {saveStatus.retry && <button onClick={storage.flush}>Retry</button>}
          <button onClick={downloadBoard}>Download board</button>
        </div>
      )}

      {handwriting === "review" && <HandwritingReview Typeset={Typeset} onClose={() => setHandwriting(null)} />}
      {notes && <NotesDialog {...notes} onClose={() => setNotes(null)} />}
      {handwriting === "practice" && <HandwritingPractice Typeset={Typeset}
        onSave={setSampleCount} onClose={() => setHandwriting(null)} />}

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
              outline: eq === selectedEq ? "2px solid #419bff" : "none" }}>
              <Steps latex={eq.latex} size={eq.size} />
            </div>
          ))}
        </div>
      </div>

      {(selected.length > 0 || selectedEq) && (
        <section className="equation-panel" aria-label="Selected equation">
          {preview && <img src={preview} alt="Selected writing" />}
          {rec?.status === "working" && <div role="status">Reading locally…</div>}
          {rec?.status === "error" && <div role="alert">{rec.message}</div>}
          {(!rec || rec.status === "error") && (
            <div className="equation-actions">
              {button(rec ? "Try again" : "Read equation", readEquation, true)}
              {savedText && button("Use verified text", () => setRec({ status: "done", latex: savedText }))}
              {button(rec?.latex ? "Resume editing" : "Type equation",
                () => setRec({ status: "done", latex: rec?.latex || "" }))}
            </div>
          )}
          {rec && rec.status === "done" && (
            <>
              <textarea ref={editorRef} autoFocus={!rec.latex} value={rec.latex} aria-label="LaTeX of the equation"
                placeholder="Type LaTeX, one line per row"
                rows={Math.min(6, rec.latex.split("\n").length)}
                onChange={(e) => { setRec({ status: "done", latex: e.target.value }); setSolved(null); }} />
              {rec.latex.trim() && (
                <div className="equation-preview" style={{ overflowX: "auto" }}>
                  <Steps latex={rec.latex} size={24} />
                </div>
              )}
              <div className="equation-actions">
                {rec.suggestion ? (
                  <div className="repeat-choice">
                    <span>Did you write one {rec.suggestion.pair[0]} or two?</span>
                    {button("Use " + rec.suggestion.alternative, () =>
                      setRec({ status: "done", latex: rec.suggestion.alternative }), true)}
                    {button("Keep " + rec.suggestion.pair, () =>
                      setRec({ status: "done", latex: rec.latex }))}
                  </div>
                ) : rec.latex.trim() && (
                  <>
                    {button("Plot graph", () => setPlot({ latex: rec.latex }), true)}
                    {button("Solve", solveNow, true)}
                    {button("Check work", () => setSolved({ status: "checked", rows: checkWork(rec.latex, window.math) }))}
                    {selectedEq
                      ? button("Save changes", saveEquation)
                      : button("Replace with neat equation", replaceWithTyped)}
                  </>
                )}
                {source.length > 0 && button("Read again", readEquation)}
                {!selectedEq && button("Keep my writing", deselect)}
              </div>
            </>
          )}
          {solved?.status === "checked" && (
            <section className="work-check" aria-label="Math check" aria-live="polite">
              <strong>Math check</strong>
              {solved.rows.length > 1 && <p>Use a blank line between separate problems.</p>}
              {solved.rows.map(row => (
                <div key={row.line} data-result={row.kind}>
                  <button onClick={() => editLine(row.line)} aria-label={"Edit line " + row.line}>
                    Line {row.line}
                  </button>
                  <span>{row.kind === "issue" && <b>Check this. </b>}{row.message}</span>
                </div>
              ))}
            </section>
          )}
          {solved && solved.status === "error" && (
            <div style={{ color: "#b3261e" }}>{solved.message}</div>
          )}
          {solved && solved.status === "done" && (
            <div style={{ borderTop: "1px solid #ddd", paddingTop: 8, display: "flex",
              flexDirection: "column", gap: 6 }}>
              {solved.rows.map((r, i) => r.answer
                ? <div key={i} style={{ overflowX: "auto" }}><Typeset latex={r.answer} size={23} /></div>
                : <div key={i} style={{ fontSize: 14, color: "#b3261e" }}>{r.note}</div>)}
              {solved.rows.some((r) => r.answer) && button("Put answer on board", putAnswer)}
            </div>
          )}
          {rec?.status === "done" && !rec.suggestion && source.length > 0 && rec.latex.trim() && !rec.latex.includes("\n") && (
            <div className="sample-action">
              <span role="status">{rec.notice || "Does the text match your handwriting?"}</span>
              {button("Confirm sample", keepSample)}
            </div>
          )}
        </section>
      )}

      {plot && <Plot key={plot.latex} latex={plot.latex} snapshot={plotSnapshot}
        onClose={() => setPlot(null)} />}
    </div>
  );
}
