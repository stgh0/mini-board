import { useEffect, useMemo, useRef, useState } from "react";
import { layoutPage, pageList, paintPreview } from "./notesDocument";
import { android, androidNotes, downloadFile } from "./android";
import Icon from "./BoardIcon";
import "./NotesDialog.css";

async function notesRequest(path = "", method = "GET", body, title) {
  if (android) return androidNotes(path, method, body, title);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), body ? 30000 : 6000);
  try {
    const headers = { "X-Mini-Board": "notes" };
    if (body) {
      headers["Content-Type"] = "application/pdf";
      headers["X-Notes-Title"] = encodeURIComponent(title);
    }
    const response = await fetch("/api/notes" + path, {
      method, headers, body, signal: controller.signal, cache: "no-store", redirect: "error",
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.detail || "Check the local sharing service.");
    return data;
  } catch (e) {
    if (e instanceof SyntaxError || e instanceof TypeError || controller.signal.aborted) {
      throw new Error("Cannot reach the sharing service. Check the local board server and try again.");
    }
    throw e;
  } finally {
    clearTimeout(timeout);
  }
}

function Choice({ label, value, set, choices, disabled }) {
  return (
    <fieldset>
      <legend>{label}</legend>
      <div className="notes-choice">
        {choices.map(([name, option]) => (
          <button key={name} type="button" disabled={disabled}
            aria-pressed={value === option} onClick={() => set(option)}>{name}</button>
        ))}
      </div>
    </fieldset>
  );
}

function SharedNotes({ active, busy, renew, stop, onError }) {
  const qr = useRef(null);
  const [now, setNow] = useState(Date.now);
  const remaining = Math.max(0, Math.ceil((active.until - now) / 1000));
  useEffect(() => {
    const interval = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(interval);
  }, []);
  useEffect(() => {
    let cancelled = false;
    const canvas = qr.current;
    import("qrcode").then(async ({ default: QRCode }) => {
      if (cancelled) return;
      await QRCode.toCanvas(canvas, active.url, { margin: 4, width: 840, errorCorrectionLevel: "M" });
      // Keep the pixels sharp but let the layout size the code for the screen.
      canvas.removeAttribute("style");
    }).catch(() => { if (!cancelled) onError("QR unavailable. Use the link below."); });
    return () => { cancelled = true; };
  }, [active.url, onError]);
  return (
    <div className="notes-sharing">
      <h3>{active.title}</h3>
      <p>Connect to the classroom Wi-Fi and scan to download.</p>
      {remaining > 0
        ? <canvas key={active.url} ref={qr} role="img" aria-label="Scan for class notes" />
        : <p>This link has expired.</p>}
      <span className="notes-link">{active.url}</span>
      <div className="notes-stats">
        <span>{Math.floor(remaining / 60)}:{String(remaining % 60).padStart(2, "0")} left</span>
        <span>{active.downloads} {active.downloads === 1 ? "download" : "downloads"}</span>
      </div>
      <div className="notes-actions">
        <button disabled={busy || !remaining} onClick={renew}>Regenerate QR</button>
        <button className="stop" disabled={busy} onClick={stop}>Stop sharing</button>
      </div>
      <p>Regenerating disables the old link. The timer continues.</p>
    </div>
  );
}

export default function NotesDialog({ lesson, graph, onClose }) {
  const dialog = useRef(null);
  const preview = useRef(null);
  const [name, setName] = useState("Class notes");
  const [all, setAll] = useState(true);
  const [original, setOriginal] = useState(false);
  const [portrait, setPortrait] = useState(false);
  const [grid, setGrid] = useState(false);
  const [includeGraph, setIncludeGraph] = useState(!!graph);
  const [page, setPage] = useState(0);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [renderError, setRenderError] = useState("");
  const [addresses, setAddresses] = useState(null);
  const [address, setAddress] = useState("");
  const [active, setActive] = useState(null);
  const [refresh, setRefresh] = useState(0);
  const options = useMemo(() => ({ title: name.trim() || "Class notes", original, portrait, grid }),
    [name, original, portrait, grid]);
  const pages = pageList(lesson, all, includeGraph);
  const index = pages[page];
  const busyNow = Boolean(busy);

  useEffect(() => {
    const el = dialog.current;
    el.showModal();
    return () => el.close();
  }, []);

  useEffect(() => {
    if (active) return;
    let cancelled = false;
    setRenderError("");
    layoutPage(lesson, options, index, graph).then(layout => {
      if (!cancelled) paintPreview(preview.current, layout);
    }).catch(e => { if (!cancelled) setRenderError(e.message); });
    return () => { cancelled = true; };
  }, [lesson, options, index, graph, active]);

  useEffect(() => {
    if (busyNow) return;
    let cancelled = false, timer;
    async function check() {
      try {
        const state = await notesRequest();
        if (cancelled) return;
        setAddresses(state.addresses);
        setAddress(value => state.addresses.includes(value) ? value
          : state.addresses.length === 1 ? state.addresses[0] : "");
        setActive(current => state.active ? {
          ...state.active, until: current?.session === state.active.session
            ? current.until : Date.now() + state.active.remaining * 1000,
        } : null);
        if (state.active) timer = setTimeout(check, 2500);
      } catch (e) {
        if (cancelled) return;
        setAddresses([]);
        setAddress("");
        setError(e.message);
      }
    }
    check();
    return () => { cancelled = true; clearTimeout(timer); };
  }, [refresh, busyNow]);

  async function prepare(share) {
    setError("");
    setBusy("Preparing PDF…");
    try {
      const { createNotes } = await import("./notesPdf");
      const file = await createNotes(lesson, options, pages, graph,
        n => setBusy("Preparing page " + n + " of " + pages.length + "…"));
      if (share) {
        setBusy("Starting Wi-Fi sharing…");
        const params = new URLSearchParams({ address });
        const info = await notesRequest("?" + params, "POST", file, options.title);
        setActive({ ...info, until: Date.now() + info.remaining * 1000 });
        dialog.current.scrollTop = 0;
      } else {
        await downloadFile(file, options.title.replace(/[\\/:*?"<>|]/g, "-") + ".pdf");
      }
    } catch (e) {
      setError(e.message || "Could not prepare notes. Try the current slide only.");
    } finally { setBusy(""); }
  }

  async function changeShare(renew) {
    setBusy(renew ? "Updating QR…" : "Stopping sharing…");
    setError("");
    try {
      const session = "?session=" + encodeURIComponent(active.session);
      if (renew) {
        const info = await notesRequest("/renew" + session, "POST");
        setActive({ ...info, until: active.until });
      } else {
        await notesRequest(session, "DELETE");
        setActive(null);
      }
    } catch (e) {
      setError(e.message);
    } finally { setBusy(""); }
  }

  function close() {
    if (busyNow) return;
    if (!active || window.confirm("Hide the QR? Sharing will continue until it expires. Reopen Export PDF & share to stop it.")) {
      onClose();
    }
  }

  return (
    <dialog className="notes" ref={dialog} aria-labelledby="notes-title"
      onCancel={e => { e.preventDefault(); close(); }}>
      <header>
        <h2 id="notes-title">{active ? "Classroom Wi-Fi" : "Export notes"}</h2>
        <button disabled={busyNow} onClick={close} aria-label={active ? "Hide QR" : "Close"}>
          {active ? "Hide QR" : <Icon name="Close" />}
        </button>
      </header>
      {error && <p role="alert">{error}</p>}
      {active ? <SharedNotes active={active} busy={busyNow} renew={() => changeShare(true)}
        stop={() => changeShare(false)} onError={setError} /> : (
        <div className="notes-layout">
          <section className="notes-preview" aria-label="PDF preview">
            <div className="notes-paper">
              {renderError && <p role="alert">{renderError}</p>}
              <canvas ref={preview} hidden={!!renderError} aria-label="Page preview" />
            </div>
            <div className="notes-pager">
              <button disabled={page === 0 || busyNow} aria-label="Previous page" onClick={() => setPage(page - 1)}>
                <Icon name="Previous" />
              </button>
              <span aria-live="polite">Page {page + 1} of {pages.length}</span>
              <button disabled={page === pages.length - 1 || busyNow} aria-label="Next page" onClick={() => setPage(page + 1)}>
                <Icon name="Next" />
              </button>
            </div>
          </section>
          <section className="notes-settings" aria-label="Export settings">
            <label>Lesson title
              <input maxLength={80} value={name} disabled={busyNow} placeholder="Class notes"
                onChange={e => setName(e.target.value)} />
            </label>
            <Choice label="Slides" choices={[["All slides", true], ["Current slide", false]]}
              value={all} set={value => { setPage(0); setAll(value); }} disabled={busyNow} />
            <Choice label="Paper" choices={[["Print on white", false], ["Board colors", true]]}
              value={original} set={setOriginal} disabled={busyNow} />
            <Choice label="Orientation" choices={[["Landscape", false], ["Portrait", true]]}
              value={portrait} set={setPortrait} disabled={busyNow} />
            <div className="notes-checks">
              <label><input type="checkbox" checked={grid} disabled={busyNow}
                onChange={e => setGrid(e.target.checked)} />Include grid</label>
              {graph && <label><input type="checkbox" checked={includeGraph} disabled={busyNow}
                onChange={e => { setIncludeGraph(e.target.checked); setPage(0); }} />Add graph page</label>}
            </div>
            {addresses?.length > 1 && (
              <label>Classroom network
                <select value={address} disabled={busyNow} onChange={e => setAddress(e.target.value)}>
                  <option value="">Choose the Wi-Fi address</option>
                  {addresses.map(ip => <option key={ip}>{ip}</option>)}
                </select>
              </label>
            )}
            <div className="notes-actions">
              <button disabled={busyNow || !!renderError} onClick={() => prepare(false)}>
                <Icon name="Export" />Download PDF
              </button>
              <button className="primary" disabled={busyNow || !address || !!renderError}
                onClick={() => prepare(true)}><Icon name="QR" />Share by QR</button>
            </div>
            {busyNow ? <p role="status">{busy}</p> : addresses?.length === 0
              ? <div className="notes-offline"><p>Connect to classroom Wi-Fi to share. PDF download works offline.</p>
                  <button onClick={() => { setError(""); setRefresh(n => n + 1); }}>Retry</button></div>
              : <p>Anyone with the link on this network can download for 15 minutes. No internet needed.</p>}
          </section>
        </div>
      )}
    </dialog>
  );
}
