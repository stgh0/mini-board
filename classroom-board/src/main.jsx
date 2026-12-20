import { createRoot } from "react-dom/client";
import App from "./App.jsx";
import { loadLocalMath } from "./localMath";
import { openBoard } from "./boardStorage";

Promise.all([openBoard(), loadLocalMath()]).then(([storage]) => {
  createRoot(document.getElementById("root")).render(<App storage={storage} />);
});
