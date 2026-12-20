const icons = {
  Marker: "M5 15 16.5 3.5a2 2 0 0 1 3 0l1 1a2 2 0 0 1 0 3L9 19ZM5 15l-2 5 1 1 5-2M9 11l4 4M11 21h10",
  Highlighter: "m8 12 10-10 4 4-10 10-4-4Zm0 0-4 2 6 6 2-4M5.5 15.5 2 19h6l.5-.5M12 21h10",
  Dashed: "m5 12 10-10 4 4L9 16l-6 2 2-6Zm0 0 4 4M2 22h3m4 0h3m4 0h3",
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
  QR: "M3 3h7v7H3ZM14 3h7v7h-7ZM3 14h7v7H3ZM14 14h3v3h-3ZM21 14v3M14 21h3m4-1v1h-1",
  Notes: "M5 3h9l5 5v13H5zM14 3v6h5M9 13h6M9 17h4",
  Review: "M5 4h14v16H5zM8 9h8m-8 5 2 2 5-5",
  Saved: "M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0Zm-15 0 3.5 3.5L17 9",
  Paused: "M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0ZM12 7v6m0 4h.01",
  Saving: "M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0ZM12 6v6l4 2",
  Reset: "M3 10a9 9 0 1 1 2 8M3 4v6h6",
};

export default function BoardIcon({ name }) {
  return <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24"
    fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"
    strokeLinejoin="round">
    {name === "Select"
      ? <><circle cx="12" cy="12" r="10" strokeDasharray="4 3.85" /><path d="M17 17l4 4" /></>
      : <path d={icons[name]} />}
  </svg>;
}
