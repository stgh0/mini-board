import { createRoot } from "react-dom/client";
import App from "./App.jsx";
import { loadLocalMath } from "./localMath";
import { openBoard } from "./boardStorage";

// Canvas labels and PDF headers keep the font they first paint with.
// Load the bundled face alongside math, retaining the system fallback if unavailable.
const fontReady = document.fonts.load("16px Inter").catch(() => {});
Promise.all([openBoard(), loadLocalMath(), fontReady]).then(([storage]) => {
  createRoot(document.getElementById("root")).render(<App storage={storage} />);
});
