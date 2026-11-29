// Interfaz móvil de Aurelius IDE → app/src/main/assets/www (la sirve MainActivity).
import { defineConfig } from "vite";
import { fileURLToPath } from "node:url";

const here = (p) => fileURLToPath(new URL(p, import.meta.url));

export default defineConfig({
  root: here("./web"),
  base: "./",
  clearScreen: false,
  publicDir: false,
  server: { host: "127.0.0.1", port: 1430, strictPort: true },
  build: {
    outDir: here("./app/src/main/assets/www"),
    emptyOutDir: true,
    target: "es2020",
    cssCodeSplit: false,
    assetsInlineLimit: 0,
    modulePreload: { polyfill: false },
    chunkSizeWarningLimit: 1200,
    reportCompressedSize: false
  }
});
