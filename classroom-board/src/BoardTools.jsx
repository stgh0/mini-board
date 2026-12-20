import { useEffect, useRef, useState } from "react";
import { boards, inkColor } from "./boardThemes";
import "./BoardTools.css";

const icons = {
  Pen: "M3 21l1.4-5.8L16.7 2.9a2 2 0 0 1 2.8 0l1.6 1.6a2 2 0 0 1 0 2.8L8.8 19.6Z M15 4.6 19.4 9 M4.4 15.2l4.4 4.4",
  Erase: "M9 21H6L2.6 17.6a2 2 0 0 1 0-2.8L14 3.4a2 2 0 0 1 2.8 0l4.6 4.6a2 2 0 0 1 0 2.8L11.2 21H9Zm-2-10.6 7.4 7.4M10 21h12",
  Pan: "M7 12V5a1.6 1.6 0 0 1 3.2 0v5-7a1.6 1.6 0 0 1 3.2 0v7-5a1.6 1.6 0 0 1 3.2 0v6-3a1.6 1.6 0 0 1 3.2 0v6a7.5 7.5 0 0 1-13.5 4.5l-4-6a1.8 1.8 0 0 1 2.8-2.2L7 12Z",
  Undo: "m9 4-6 6 6 6M3 10h11a6 6 0 0 1 0 12h-2",
  Zoom: "M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0Zm-2.3 5.7L22 22M6.5 10h7M10 6.5v7",
  Board: "M3 3h18a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1ZM12 17l-4 5m4-5 4 5",
  Slides: "M4 16V5a2 2 0 0 1 2-2h11M9 7h11a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2Z",
  Close: "M6 6l12 12M18 6 6 18",
  Grid: "M3 3h18v18H3ZM9 3v18m6 0V3M3 9h18M3 15h18",
  Clear: "M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7",
  Check: "m4 12 5 5L20 6",
  Plus: "M5 12h14M12 5v14",
  Minus: "M5 12h14",
  Previous: "m15 6-6 6 6 6",
  Next: "m9 6 6 6-6 6",
  Export: "M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5",
  Open: "M3 18V5h6l2 3h9v3M3 19l3-8h16l-3 8Z",
  Notes: "M5 3h9l5 5v13H5zM14 3v6h5M9 13h6M9 17h4",
  Review: "M5 4h14v16H5zM8 9h8m-8 5 2 2 5-5",
};

function Icon({ name }) {
  return <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24"
    fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"
    strokeLinejoin="round">
    {name === "Select"
      ? <><circle cx="12" cy="12" r="10" strokeDasharray="4 3.85" /><path d="M17 17l4 4" /></>
      : <path d={icons[name]} />}
  </svg>;
}

export default function BoardTools({
  mode, changeMode, pen, setPen, undo, canUndo, zoom, scale, resetView,
  theme, setTheme, showGrid, toggleGrid, clearSlide, slide, count, goTo,
  addSlide, sampleCount, exportSamples, reviewSamples, practice, saveStatus, downloadBoard, openFile, exportNotes,
}) {
  const [panel, setPanel] = useState(null);
  const tools = useRef(null);
  const trigger = useRef(null);
  const fileInput = useRef(null);
  const board = boards[theme];
  const color = inkColor(board, pen);

  useEffect(() => {
    if (!panel) return;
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
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside);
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
        <section className="tool-panel" data-panel={panel} aria-label={panel + " settings"}>
          <header>
            <h2>{panel}</h2>
            <button type="button" aria-label="Close settings" onClick={() => finish()}>
              <Icon name="Close" />
            </button>
          </header>
          {panel === "Pen" && (
            <div className="ink-options">
              {Object.entries(board.ink).map(([name, shade]) => (
                <button type="button" key={name} aria-label={name + " pen"} title={name}
                  aria-pressed={color === shade} onClick={() => finish(() => setPen(name))}>
                  <span style={{ background: shade, color: theme === "White" ? "#fff" : "#071d39" }}>
                    {color === shade && <Icon name="Check" />}
                  </span>
                </button>
              ))}
            </div>
          )}
          {panel === "Zoom" && (
            <div className="tool-row">
              <button type="button" aria-label="Zoom out" disabled={scale <= .25}
                onClick={() => zoom(1 / 1.25)}><Icon name="Minus" /></button>
              <button type="button" title="Reset view" aria-label="Reset view" onClick={resetView}>
                {Math.round(scale * 100)}%
              </button>
              <button type="button" aria-label="Zoom in" disabled={scale >= 4}
                onClick={() => zoom(1.25)}><Icon name="Plus" /></button>
            </div>
          )}
          {panel === "Board" && (
            <>
              <div className="board-options">
                {Object.entries(boards).map(([name, option]) => (
                  <button type="button" key={name} aria-pressed={theme === name}
                    onClick={() => setTheme(name)}>
                    <span style={{ background: option.background, color: inkColor(option) }}>
                      {theme === name && <Icon name="Check" />}
                    </span>
                    {name}
                  </button>
                ))}
              </div>
              <button type="button" className="tool-action" role="switch" aria-checked={showGrid}
                onClick={toggleGrid}><Icon name="Grid" />Grid<i className="grid-switch" /></button>
              <div className="board-files">
                <span role="status" className={saveStatus.error ? "save-off" : ""}>
                  {saveStatus.message || "Autosave paused"}
                </span>
                <div>
                  <button type="button" title="Download a Mini-Board backup" onClick={() => finish(downloadBoard)}>
                    <Icon name="Export" />Save a copy
                  </button>
                  <button type="button" onClick={() => fileInput.current.click()}>
                    <Icon name="Open" />Open board
                  </button>
                </div>
                <button type="button" className="export-notes" onClick={() => finish(exportNotes)}>
                  <Icon name="Notes" />Export PDF &amp; share
                </button>
                <input type="file" ref={fileInput} hidden accept=".json,application/json"
                  aria-label="Board backup" onChange={e => {
                    const file = e.target.files[0];
                    e.target.value = "";
                    if (file) finish(() => openFile(file));
                  }} />
              </div>
              <button type="button" className="tool-action clear-slide" onClick={() => finish(clearSlide)}>
                <Icon name="Clear" />Clear slide
              </button>
            </>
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
              <button type="button" className="tool-action" onClick={() => finish(addSlide)}>
                <Icon name="Plus" />Add slide
              </button>
              <button type="button" className="tool-action" onClick={() => finish(practice)}>
                <Icon name="Pen" />Collect handwriting
              </button>
              <button type="button" className="tool-action" onClick={() => finish(reviewSamples)}>
                <Icon name="Review" />Review handwriting
              </button>
              {sampleCount > 0 && (
                <button type="button" className="tool-action" onClick={() => finish(exportSamples)}>
                  <Icon name="Export" />Export samples ({sampleCount})
                </button>
              )}
            </>
          )}
        </section>
      )}
    </aside>
  );
}
