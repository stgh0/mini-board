import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// Match the single-origin production app served by ink-server.
const proxy = { "^/read$": "http://127.0.0.1:8000" };
export default defineConfig({
  plugins: [react()],
  server: { proxy },
  preview: { proxy },
});
