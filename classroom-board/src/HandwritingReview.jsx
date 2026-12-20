import { useEffect, useRef, useState } from "react";
import { compareReading, downloadJson, downloadSamples, loadSamples, readInk, saveSample,
  validateSamples, READ_HELP, READ_TIMEOUT } from "./handwriting";
import "./HandwritingReview.css";

function Ink({ strokes }) {
  let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
  for (const stroke of strokes) {
    for (const [x, y] of stroke) {
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
    }
  }
  const pad = Math.max(8, (right - left) * 0.04);
  const box = [left - pad, top - pad, right - left + 2 * pad, bottom - top + 2 * pad];
  return (
    <svg className="review-ink" viewBox={box.join(" ")} role="img" aria-label="Original handwriting"
      fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
      {strokes.map((line, i) => (
        <polyline key={i} points={[line[0], ...line].join(" ")} vectorEffect="non-scaling-stroke" />
      ))}
    </svg>
  );
}

function deviceCollection() {
  try { return { items: loadSamples() }; }
  catch { return { items: [], error: "Could not load the saved samples. Device data was left unchanged." }; }
}

export default function HandwritingReview({ Typeset, onClose }) {
  const dialog = useRef(null);
  const fileInput = useRef(null);
  const run = useRef(null);
  const [collection, setCollection] = useState(deviceCollection);
  const { items, file } = collection;
  const [index, setIndex] = useState(0);
  const [draft, setDraft] = useState(null);
  const [results, setResults] = useState([]);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState("");
  const sample = items[index];
  const result = results[index];
  const label = draft ?? sample?.label;
  const verified = items.filter(s => s.verified);
  const different = results.filter(r => !r.exact).length;
  const total = results.reduce((n, r) => n + r.total, 0);
  const errors = results.reduce((n, r) => n + r.errors, 0);

  useEffect(() => {
    const el = dialog.current;
    el.showModal();
    return () => {
      run.current?.abort();
      el.close();
    };
  }, []);

  function canLeave() {
    if (draft !== null && draft !== sample.label && !window.confirm("Discard the unconfirmed edit?")) return false;
    return !collection.unsaved || window.confirm("Leave without exporting your verified samples?");
  }

  function changeCollection(next) {
    setCollection(next);
    setIndex(0);
    setDraft(null);
    setResults([]);
    setError("");
  }

  async function openFile(event) {
    const input = event.target.files[0];
    event.target.value = "";
    if (!input || !canLeave()) return;
    try {
      if (input.size > 10 * 1024 * 1024) throw new Error("Choose a JSON file under 10 MB.");
      const samples = validateSamples(JSON.parse(await input.text()));
      if (!samples.length) throw new Error("This file contains no samples.");
      changeCollection({
        file: input.name,
        items: samples.map(({ id, label, strokes }) => ({ id, label, strokes })),
      });
    } catch (e) {
      setError(e instanceof SyntaxError ? "This file is not valid JSON." : e.message);
    }
  }

  function select(next) {
    if (draft !== null && draft !== sample.label && !window.confirm("Discard the unconfirmed edit?")) return;
    setDraft(null);
    setIndex(next);
  }

  function nextDifference() {
    const next = results.findIndex((r, i) => i > index && !r.exact);
    select(next < 0 ? results.findIndex(r => !r.exact) : next);
  }

  // Take a snapshot of the target text. Editing a transcription after a run
  // must never silently change that run's score.
  async function check() {
    setResults([]);
    setError("");
    setRunning(true);
    const controller = new AbortController();
    run.current = controller;
    for (const { id, strokes, label } of items) {
      const timer = setTimeout(() => controller.abort("timeout"), READ_TIMEOUT);
      try {
        const { latex, score } = await readInk(strokes, controller.signal);
        if (controller.signal.aborted) break;
        const row = { id, label, prediction: latex, score, ...compareReading(label, latex) };
        setResults(previous => [...previous, row]);
      } catch {
        if (!controller.signal.aborted || controller.signal.reason === "timeout") {
          setError("Check stopped at " + id + ". " + READ_HELP);
        }
        break;
      } finally {
        clearTimeout(timer);
      }
    }
    run.current = null;
    setRunning(false);
  }

  function verify() {
    const text = label.trim();
    try {
      if (file) {
        const next = { ...sample, label: text, originalLabel: sample.originalLabel ?? sample.label, verified: true };
        setCollection({ file, unsaved: true, items: items.map((s, i) => i === index ? next : s) });
      } else {
        setCollection({ items: saveSample(sample.strokes, text) });
      }
      setDraft(null);
      setError("");
    } catch {
      setError("Could not save this transcription. Check the browser's local storage.");
    }
  }

  const close = () => { if (canLeave()) onClose(); };
  return (
    <dialog className="review" ref={dialog} aria-labelledby="review-title"
      onCancel={e => { e.preventDefault(); close(); }}>
      <header>
        <div>
          <h2 id="review-title">Handwriting review</h2>
          <div className="review-source">{file || "This device"} · {items.length} {items.length === 1 ? "sample" : "samples"}</div>
        </div>
        <button type="button" onClick={close}>Close</button>
      </header>
      <div className="review-actions">
        <input hidden type="file" ref={fileInput} accept=".json,application/json" onChange={openFile} />
        {file && <button disabled={running} onClick={() => canLeave() && changeCollection(deviceCollection())}>This device</button>}
        <button disabled={running} onClick={() => fileInput.current.click()}>Open JSON</button>
        {items.length > 0 && (
          <button className="primary" disabled={draft !== null && !running}
            onClick={running ? () => run.current.abort() : check}>{running ? "Stop check" : "Run check"}</button>
        )}
        {verified.length > 0 && <button disabled={draft !== null} onClick={() => {
          downloadSamples(verified, "board-samples-verified.json");
          setCollection({ ...collection, unsaved: false });
        }}>Export verified ({verified.length})</button>}
      </div>
      {(error || collection.error) && <p role="alert">{error || collection.error}</p>}
      {!sample ? (
        <p>Circle an equation on the board and choose <b>Confirm sample</b> after checking the text, or open a board-samples-v1 export.</p>
      ) : (
        <>
          {(running || results.length > 0) && (
            <div className="review-stats">
              <span role="status">{results.length}/{items.length} checked</span>
              <b>{results.length - different} exact</b>
              <button disabled={!different} onClick={nextDifference}>
                Next difference ({different})
              </button>
              {total > 0 && <span>{(100 * errors / total).toFixed(1)}% token error</span>}
              <button disabled={running || !results.length} onClick={() => downloadJson({
                format: "board-check-v1",
                source: file || "This device",
                sampleCount: items.length,
                checked: results.length,
                exactMatches: results.length - different,
                tokenErrors: errors,
                expectedTokens: total,
                tokenErrorRate: total ? errors / total : null,
                results,
              }, "board-check.json")}>Save results</button>
            </div>
          )}
          <div className="review-picker">
            <button disabled={index === 0} onClick={() => select(index - 1)}>Previous</button>
            <select aria-label="Sample" value={index} onChange={e => select(Number(e.target.value))}>
              {items.map((s, i) => (
                <option key={s.id} value={i}>{s.id}{results[i]?.exact === false ? " · differs" : ""}</option>
              ))}
            </select>
            <button disabled={index === items.length - 1} onClick={() => select(index + 1)}>Next</button>
          </div>
          <Ink strokes={sample.strokes} />
          <div className="review-comparison">
            <section>
              <h3>Model reading</h3>
              {result ? <>
                <div className="review-math">
                  {result.prediction.split("\n").map((line, i) => line
                    ? <Typeset key={i} latex={line} size={22} /> : "No reading")}
                </div>
                <code>{result.prediction}</code>
                <p>{result.exact ? "Exact match" : "Different from label"}{result.score !== null &&
                  " · Model score " + result.score.toFixed(3)}</p>
                {result.label !== sample.label && <p>Checked against <code>{result.label}</code>. Run again to update.</p>}
              </> : <p>{running ? "Waiting for the local recognizer…" : "Run a check to compare the saved labels with the local model."}</p>}
            </section>
            <section>
              <h3>Written transcription</h3>
              <div className="review-math"><Typeset latex={label} size={22} /></div>
              <input aria-label="Written transcription" value={label} maxLength={1024} disabled={running}
                onChange={e => setDraft(e.target.value === sample.label ? null : e.target.value)} />
              {sample.originalLabel && sample.originalLabel !== sample.label && <p>Original label <code>{sample.originalLabel}</code></p>}
              <p>Copy what is written, even if the math is wrong.</p>
              <button className="primary" disabled={running || !label.trim() || (sample.verified && draft === null)}
                onClick={verify}>{sample.verified && draft === null ? "Verified" : "Verify transcription"}</button>
            </section>
          </div>
          <p className="review-note">{file
            ? "Export verified samples to keep your edits. The original file and device collection stay unchanged."
            : "Verified text is stored in this browser."} A model score does not guarantee correctness.</p>
        </>
      )}
    </dialog>
  );
}
