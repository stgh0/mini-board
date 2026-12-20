import { useEffect, useRef, useState } from "react";
import { boards, inkColor } from "./boardThemes";
import Icon from "./BoardIcon";
import "./BoardTools.css";

// Preview the same paper, grid and pen combination that the canvas will use.
function Paper({ board, pen, showGrid, sample = false, selected = false }) {
  return (
    <span className={"paper-preview" + (sample ? " stroke-preview" : "")} aria-hidden="true"
      style={{ backgroundColor: board.background, color: inkColor(board, pen),
        "--paper-line": showGrid ? board.grid : "transparent" }}>
      <svg viewBox={sample ? "0 0 180 48" : "0 0 52 40"} fill="none" stroke="currentColor"
        strokeWidth={sample ? 3 : 2.4} strokeLinecap="round" strokeLinejoin="round">
        {sample
          ? <path d="M4 35C29 33 51 5 57 8S30 46 45 40 99 1 99 9 66 45 83 38 123 11 125 18 111 38 125 32 148 22 176 26" />
          : <path d="M7 20Q14 11 18 21L21 30Q23 36 29 30M31 16Q27 12 21 22L15 31Q11 36 7 32M33 9Q38 2 42 6C46 11 34 16 32 19L44 18" />}
      </svg>
      {selected && <i><Icon name="Check" /></i>}
    </span>
  );
}

function SaveStatus({ status }) {
  const icon = status.error ? "Paused" : status.message === "Saving…" ? "Saving" : "Saved";
  return (
    <span role="status" className="board-save" data-state={icon}>
      <Icon name={icon} />{status.message || "Autosave paused"}
    </span>
  );
}

export default function BoardTools({
  mode, changeMode, pen, setPen, undo, canUndo, zoom, scale, resetView,
  theme, setTheme, showGrid, toggleGrid, clearSlide, slide, count, goTo,
  addSlide, sampleCount, exportSamples, reviewSamples, practice, saveStatus, downloadBoard, openFile, exportNotes,
}) {
  const [panel, setPanel] = useState(null);
  const tools = useRef(null);
  const trigger = useRef(null);
  const settings = useRef(null);
  const fileInput = useRef(null);
  const board = boards[theme];
  const color = inkColor(board, pen);

  useEffect(() => {
    if (!panel) return;
    if (trigger.current?.matches(":focus-visible")) {
      settings.current.querySelector('[aria-pressed="true"], [data-initial]')?.focus({ preventScroll: true });
    }
    function outside(e) {
      if (!tools.current.contains(e.target)) setPanel(null);
    }
    function escape(e) {
      if (e.key === "Escape") {
        setPanel(null);
        trigger.current?.focus();
      }
    }
    document.addEventListener("pointerdown", outside);
    document.addEventListener("focusin", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("focusin", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [panel]);

  function finish(action) {
    action?.();
    setPanel(null);
    trigger.current?.focus();
  }

  function tool(name, action, active, disabled = false) {
    const opens = !action;
    return (
      <button type="button" className="board-tool" aria-label={name} title={name}
        aria-controls={opens && panel === name ? "board-settings" : undefined}
        aria-pressed={active} aria-expanded={opens ? panel === name : undefined}
        disabled={disabled} onClick={(e) => {
          trigger.current = e.currentTarget;
          if (name === "Pen") changeMode("write");
          if (opens) setPanel(panel === name ? null : name);
          else finish(action);
        }}>
        <Icon name={name} />
        <span>{name}</span>
        {name === "Pen" && <i className="pen-dot" style={{ background: color }} />}
      </button>
    );
  }

  return (
    <aside className="board-tools" aria-label="Board tools" ref={tools}>
      <div className="tool-rail">
        {tool("Pen", null, mode === "write")}
        {tool("Erase", () => changeMode("erase"), mode === "erase")}
        {tool("Select", () => changeMode("select"), mode === "select")}
        {tool("Pan", () => changeMode("pan"), mode === "pan")}
        <hr />
        {tool("Undo", undo, undefined, !canUndo)}
        {tool("Zoom")}
        <hr />
        {tool("Board")}
        {tool("Slides")}
      </div>
      {panel && (
        <section key={panel} ref={settings} id="board-settings" className="tool-panel"
          data-panel={panel} aria-label={panel + " settings"}>
          <header>
            <div className="panel-title">
              <h2>{panel}</h2>
              {panel === "Board" && <SaveStatus status={saveStatus} />}
            </div>
            <button type="button" aria-label="Close settings" onClick={() => finish()}>
              <Icon name="Close" />
            </button>
          </header>
          {panel === "Pen" && (
            <>
              <Paper board={board} pen={pen} showGrid={showGrid} sample />
              <div className="ink-options" role="group" aria-label="Pen color">
                {Object.entries(board.ink).map(([name, shade]) => (
                  <button type="button" key={name} aria-label={name + " pen"} title={name}
                    aria-pressed={color === shade} onClick={() => finish(() => setPen(name))}>
                    <span className="ink-swatch" style={{ background: shade, color: theme === "White" ? "#fff" : "#071d39" }}>
                      {color === shade && <Icon name="Check" />}
                    </span>
                    {name}
                  </button>
                ))}
              </div>
            </>
          )}
          {panel === "Zoom" && (
            <div className="tool-row">
              <button type="button" aria-label="Zoom out" disabled={scale <= .25}
                onClick={() => zoom(1 / 1.25)}><Icon name="Minus" /></button>
              <button type="button" className="reset-zoom" aria-label="Reset view" aria-describedby="zoom-value"
                data-initial onClick={resetView}>
                <strong id="zoom-value" aria-live="polite">{Math.round(scale * 100)}%</strong>
                <span><Icon name="Reset" />Reset view</span>
              </button>
              <button type="button" aria-label="Zoom in" disabled={scale >= 4}
                onClick={() => zoom(1.25)}><Icon name="Plus" /></button>
            </div>
          )}
          {panel === "Board" && (
            <div className="board-settings">
              <div className="board-appearance">
                <h3 id="background-label">Background</h3>
                <div className="board-options" role="group" aria-labelledby="background-label">
                  {Object.entries(boards).map(([name, option]) => (
                    <button type="button" key={name} aria-pressed={theme === name}
                      onClick={() => setTheme(name)}>
                      <Paper board={option} showGrid={showGrid} pen={pen} selected={theme === name} />
                      {name}
                    </button>
                  ))}
                </div>
                <button type="button" className="tool-action grid-option" role="switch" aria-checked={showGrid}
                  onClick={toggleGrid}><Icon name="Grid" />Grid<i className="grid-switch" /></button>
              </div>
              <div className="board-files">
                <div className="backup-actions">
                  <button type="button" title="Download a Mini-Board backup" onClick={() => finish(downloadBoard)}>
                    <Icon name="Export" />Save a copy
                  </button>
                  <button type="button" onClick={() => fileInput.current.click()}>
                    <Icon name="Open" />Open board
                  </button>
                </div>
                <button type="button" className="tool-primary" onClick={() => finish(exportNotes)}>
                  <Icon name="Notes" />Export PDF &amp; share
                </button>
                <input type="file" ref={fileInput} hidden accept=".json,application/json"
                  aria-label="Board backup" onChange={e => {
                    const file = e.target.files[0];
                    e.target.value = "";
                    if (file) finish(() => openFile(file));
                  }} />
                <button type="button" className="tool-action clear-slide" onClick={() => finish(clearSlide)}>
                  <Icon name="Clear" />Clear slide
                </button>
              </div>
            </div>
          )}
          {panel === "Slides" && (
            <>
              <div className="tool-row">
                <button type="button" aria-label="Previous slide" disabled={slide === 0}
                  onClick={() => goTo(slide - 1)}><Icon name="Previous" /></button>
                <span aria-live="polite">{slide + 1} / {count}</span>
                <button type="button" aria-label="Next slide" disabled={slide === count - 1}
                  onClick={() => goTo(slide + 1)}><Icon name="Next" /></button>
              </div>
              <button type="button" className="tool-primary" data-initial onClick={() => finish(addSlide)}>
                <Icon name="Plus" />Add slide
              </button>
              <h3 className="handwriting-label">Handwriting</h3>
              <button type="button" className="tool-action" onClick={() => finish(practice)}>
                <Icon name="Pen" />Collect handwriting
              </button>
              <button type="button" className="tool-action" onClick={() => finish(reviewSamples)}>
                <Icon name="Review" />Review handwriting
              </button>
              {sampleCount > 0 && (
                <button type="button" className="tool-action" onClick={() => finish(exportSamples)}>
                  <Icon name="Export" />Export samples <span className="sample-count">({sampleCount})</span>
                </button>
              )}
            </>
          )}
        </section>
      )}
    </aside>
  );
}
