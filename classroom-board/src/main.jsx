import { createRoot } from "react-dom/client";
import App from "./App.jsx";
import { loadLocalMath } from "./localMath";

loadLocalMath().then(() => {
  createRoot(document.getElementById("root")).render(<App />);
});
