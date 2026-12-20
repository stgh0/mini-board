import { useEffect, useRef, useState } from "react";
import { loadSamples, readInk, saveSample, READ_HELP, READ_TIMEOUT } from "./handwriting";
import { prompts, remainingPrompts } from "./practice";
import "./HandwritingPractice.css";

// Keep a fixed coordinate system when the board rotates. Only update the
// active polyline while the pen moves, then commit the whole stroke.
function PracticePad({ strokes, onChange, disabled }) {
  const live = useRef(null);
  const pen = useRef(null);

  function append(e) {
    if (pen.current?.id !== e.pointerId) return;
    const { x, y } = new DOMPoint(e.clientX, e.clientY)
      .matrixTransform(e.currentTarget.getScreenCTM().inverse());
    const line = pen.current.line;
    const point = [Math.round(x * 10) / 10, Math.round(y * 10) / 10];
    const last = line[line.length - 1];
    if (last && last[0] === point[0] && last[1] === point[1]) return;
    line.push(point);
    live.current.setAttribute("points", [line[0], ...line].join(" "));
  }

  function start(e) {
    if (disabled || pen.current || !e.isPrimary || e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    pen.current = { id: e.pointerId, line: [] };
    append(e);
  }

  function finish(e) {
    if (pen.current?.id !== e.pointerId) return;
    if (e.type === "pointerup") append(e);
    const { line } = pen.current;
    pen.current = null;
    live.current.removeAttribute("points");
    if (e.type === "pointerup") onChange([...strokes, line]);
  }

  return (
    <svg className="practice-pad" aria-label="Handwriting pad" viewBox="0 0 720 260"
      fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"
      onPointerDown={start} onPointerMove={append} onPointerUp={finish}
      onPointerCancel={finish} onLostPointerCapture={finish}>
      {strokes.map((line, i) => <polyline key={i} points={[line[0], ...line].join(" ")} />)}
      <polyline ref={live} />
    </svg>
  );
}

function initialPractice() {
  try { return { queue: remainingPrompts(loadSamples()) }; }
  catch { return { queue: [], error: "Could not open your samples. Stored data was left unchanged." }; }
}

export default function HandwritingPractice({ Typeset, onSave, onClose }) {
  const dialog = useRef(null);
  const pending = useRef(null);
  const [{ queue, error }, setPractice] = useState(initialPractice);
  const [strokes, setStrokes] = useState([]);
  const [reading, setReading] = useState(false);
  const [prediction, setPrediction] = useState(null);
  const target = queue[0];
  const done = prompts.length - queue.length;

  useEffect(() => {
    const el = dialog.current;
    el.showModal();
    return () => {
      pending.current?.abort();
      pending.current = null;
      el.close();
    };
  }, []);

  function reset(next, ink = []) {
    setStrokes(ink);
    setPrediction(null);
    setPractice({ queue: next });
  }

  async function check() {
    const controller = new AbortController();
    pending.current = controller;
    const timer = setTimeout(() => controller.abort(), READ_TIMEOUT);
    setReading(true);
    setPractice({ queue });
    try {
      const { latex } = await readInk(strokes, controller.signal);
      if (pending.current === controller) setPrediction(latex);
    } catch {
      if (pending.current === controller) {
        setPractice({ queue, error: "Could not read locally. " + READ_HELP });
      }
    } finally {
      clearTimeout(timer);
      pending.current = null;
      setReading(false);
    }
  }

  function save() {
    try {
      const samples = saveSample(strokes, target, { requireNew: true });
      onSave(samples.length);
      const remaining = remainingPrompts(samples);
      // Preserve skipped examples at the end of this session.
      const order = new Set([...queue.slice(1), ...remaining]);
      reset([...order].filter(p => remaining.includes(p)));
    } catch (e) {
      setPractice({ queue, error: e instanceof DOMException
        ? "Could not save. Check browser storage." : e.message });
    }
  }

  return (
    <dialog className="review practice" ref={dialog} aria-labelledby="practice-title"
      onCancel={e => { e.preventDefault(); onClose(); }}>
      <div className="practice-head">
        <h2 id="practice-title">Collect handwriting</h2>
        <button onClick={onClose}>Close</button>
      </div>
      {error && <p role="alert">{error}</p>}
      {target ? <>
        <div className="practice-prompt">
          <div className="practice-head">
            <p role="status">{done}/{prompts.length} examples verified</p>
            <button disabled={reading || queue.length < 2}
              onClick={() => reset([...queue.slice(1), target])}>Skip</button>
          </div>
          <progress value={done} max={prompts.length} aria-label="Examples verified" />
          <div className="practice-example" aria-live="polite">
            <Typeset latex={target} size={27} />
          </div>
          <p>Copy the example in your usual handwriting.</p>
        </div>
        <PracticePad key={target} strokes={strokes} disabled={reading}
          onChange={ink => reset(queue, ink)} />
        {prediction !== null && (
          <div className="practice-result" role="status">
            <strong>{prediction === target ? "Exact match" : prediction ? "Different reading" : "No reading"}</strong>
            {prediction && <code>{prediction}</code>}
            <p>Save only if you copied the example exactly.</p>
          </div>
        )}
        <div className="practice-controls">
          <button disabled={reading || !strokes.length} onClick={() => reset(queue, strokes.slice(0, -1))}>Undo stroke</button>
          <button disabled={reading || !strokes.length} onClick={() => reset(queue)}>Clear</button>
          {prediction === null
            ? <button className="primary" disabled={reading || !strokes.length} onClick={check}>
                {reading ? "Reading…" : "Check writing"}
              </button>
            : <button className="primary" onClick={save}>Save &amp; next</button>}
        </div>
      </> : !error && <p role="status">All {prompts.length} examples verified. Open Slides → Review handwriting to check or export them.</p>}
    </dialog>
  );
}
