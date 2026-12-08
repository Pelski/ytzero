import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes("node_modules/react") || id.includes("node_modules/scheduler")) return "react";
          if (id.includes("node_modules/lucide-react")) return "lucide";
        },
      },
    },
  },
  server: {
    port: 5173,
    proxy: {
      // Pairing links must point back to the browser-facing dev server.
      "/api": { target: "http://localhost:3001", xfwd: true },
      // Keep the public page on the Vite/UI origin during development while
      // forwarding only its token-scoped data and media resources to the API.
      "^/share/[^/]+/(data|thumbnail|avatar|subtitles|media)(?:[/?]|$)": "http://localhost:3001",
      "/favicon.svg": "http://localhost:3001",
      "/icon-maskable.svg": "http://localhost:3001",
      "/apple-touch-icon.png": "http://localhost:3001",
      "/icon-192.png": "http://localhost:3001",
      "/icon-512.png": "http://localhost:3001",
    },
  },
});
