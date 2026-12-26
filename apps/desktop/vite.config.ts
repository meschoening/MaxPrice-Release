import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

// The desktop app version, read from package.json at config time and injected
// as the compile-time constant __APP_VERSION__ (declared in src/globals.d.ts).
// The status bar renders it so the displayed version can't drift from here.
const pkg = JSON.parse(readFileSync(resolve(__dirname, "package.json"), "utf8")) as {
  version: string;
};

// https://v2.tauri.app/start/frontend/vite/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
  },
  resolve: {
    alias: {
      "@": resolve(__dirname, "./src"),
    },
  },
  // Tauri expects a fixed port and the dev server bound only to localhost.
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    host: "127.0.0.1",
    watch: {
      ignored: ["**/src-tauri/**"],
    },
  },
  // The dev server's dependency scan reads this app's pages alone. Its default,
  // every `**/*.html`, also reads the copies each Rust build leaves under
  // src-tauri/target, so the first page load slows with every build.
  optimizeDeps: {
    entries: ["*.html", "test/*.html"],
  },
  envPrefix: ["VITE_", "TAURI_"],
  build: {
    // Local WebView assets have no network transfer cost. Keep a 1 MB warning
    // for unexpected growth in both renderers (ADR-0095, issue #190).
    chunkSizeWarningLimit: 1000,
    target: "es2022",
    minify: !process.env.TAURI_DEBUG,
    sourcemap: !!process.env.TAURI_DEBUG,
  },
});
