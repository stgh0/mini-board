import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// host: true makes the app reachable from your phone on the same Wi-Fi
export default defineConfig({ plugins: [react()], server: { host: true } });
