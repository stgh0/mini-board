import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// Match the single-origin production app served by ink-server.
const local = process.env.BOARD_API || "http://127.0.0.1:8000";
const proxy = {
  "^/read$": local,
  // Preserve the teacher's Host so the sharing API can check the browser Origin.
  "^/api/notes(?:[/?]|$)": { target: local, changeOrigin: false },
};
export default defineConfig({
  plugins: [react()],
  server: { proxy },
  preview: { proxy },
});
