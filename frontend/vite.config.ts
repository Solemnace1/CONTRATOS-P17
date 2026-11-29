/// <reference types="vitest" />
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import path from "node:path";

const aqui = path.dirname(new URL(import.meta.url).pathname);

export default defineConfig(({ mode }) => ({
  // En GitHub Pages la app vive en /<repo>/; en Vercel y local, en la raíz.
  base: mode === "demo" ? process.env.VITE_BASE ?? "/CONTRATOS-P17/" : "/",
  plugins: [react()],
  resolve: { alias: { "@": path.resolve(aqui, "src") } },
  server: {
    proxy: { "/api": process.env.VITE_PROXY ?? "http://localhost:8000" },
    fs: { allow: [path.resolve(aqui, ".."), aqui] },
  },
  build: { chunkSizeWarningLimit: 1200 },
  test: { environment: "jsdom", setupFiles: ["./src/test/setup.ts"], globals: true, css: false },
}));
