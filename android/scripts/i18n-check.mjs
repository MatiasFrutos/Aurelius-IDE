#!/usr/bin/env node
// Comprueba que cada idioma tenga todas las claves y los mismos marcadores {n}.
// Uso: node android/scripts/i18n-check.mjs
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../web/src/i18n");
const keys = JSON.parse(fs.readFileSync(path.join(DIR, "keys.json"), "utf8"));
const marks = (s) => (s.match(/\{\d+\}/g) || []).sort().join("");
let bad = 0;
for (const f of fs.readdirSync(DIR).filter((f) => /^[a-z]{2}\.json$/.test(f))) {
  const d = JSON.parse(fs.readFileSync(path.join(DIR, f), "utf8"));
  const missing = keys.filter((k) => typeof d[k] !== "string" || !d[k].trim());
  const extra = Object.keys(d).filter((k) => !keys.includes(k));
  const wrong = keys.filter((k) => typeof d[k] === "string" && marks(d[k]) !== marks(k));
  const ok = !missing.length && !extra.length && !wrong.length;
  if (!ok) bad++;
  console.log(`${ok ? "✓" : "✗"} ${f}: ${keys.length - missing.length}/${keys.length}${missing.length ? ` · faltan: ${missing.slice(0, 5).join(" | ")}` : ""}${extra.length ? ` · sobran: ${extra.slice(0, 5).join(" | ")}` : ""}${wrong.length ? ` · marcadores: ${wrong.slice(0, 5).join(" | ")}` : ""}`);
}
process.exit(bad ? 1 : 0);
