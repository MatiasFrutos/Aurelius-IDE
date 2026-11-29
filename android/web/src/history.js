// Historial local: guarda versiones anteriores de cada archivo al guardarlo
// (como máximo una cada 2 minutos por archivo, se conservan las 30 últimas).
import { locale } from "./i18n.js";
import { fs } from "./native.js";
import * as editor from "./editor.js";
import { showDiff } from "./diff.js";
import { sheet, toast, basename, timeAgo } from "./ui.js";

const ROOT = ".aurelius-history";
const KEEP = 30;
const MIN_GAP = 120_000;
const last = new Map();

const dirOf = (path) => `${ROOT}/${path}`;

export function init() {
  editor.events.addEventListener("saved", (e) => {
    const { path, previous, text } = e.detail;
    if (!previous || previous === text || path.startsWith(ROOT)) return;
    const now = Date.now();
    if (now - (last.get(path) || 0) < MIN_GAP) return;
    last.set(path, now);
    snapshot(path, previous, now).catch(() => {});
  });
}

async function snapshot(path, text, ts) {
  await fs.write(`${dirOf(path)}/${ts}.snap`, text);
  const list = await versions(path);
  for (const old of list.slice(KEEP)) await fs.remove(old.path).catch(() => {});
}

async function versions(path) {
  const entries = await fs.list(dirOf(path)).catch(() => []);
  return entries
    .filter((e) => !e.dir && e.name.endsWith(".snap"))
    .map((e) => ({ path: e.path, ts: Number(e.name.replace(".snap", "")), size: e.size }))
    .filter((v) => Number.isFinite(v.ts))
    .sort((a, b) => b.ts - a.ts);
}

function when(ts) {
  const d = new Date(ts);
  return `${d.toLocaleDateString(locale())} ${d.toLocaleTimeString(locale(), { hour: "2-digit", minute: "2-digit" })}`;
}

/** Lista las versiones y permite comparar/restaurar. */
export async function showHistory(path = editor.active()) {
  if (!path) return toast("Abre un archivo");
  const list = await versions(path);
  if (!list.length) return toast("Aún no hay versiones anteriores de este archivo");
  const choice = await sheet({
    title: "Historial local",
    subtitle: basename(path),
    items: list.map((v) => ({ label: timeAgo(v.ts), hint: `${when(v.ts)} · ${(v.size / 1024).toFixed(1)} KB`, icon: "history", value: v.path }))
  });
  if (!choice) return;
  const old = await fs.read(choice);
  const current = editor.textOf(path) ?? "";
  const ok = await showDiff({
    title: "Restaurar versión",
    subtitle: `${basename(path)} · ${when(Number(basename(choice).replace(".snap", "")))} → actual`,
    path,
    original: current,
    modified: old.text ?? "",
    accept: "Restaurar"
  });
  if (ok === null) return toast("Esa versión es idéntica a la actual");
  if (ok) {
    editor.applyText(path, old.text ?? "");
    toast("Versión restaurada · deshacer con ↶");
  }
}

/** Compara lo que hay en el editor con lo guardado en disco. */
export async function showUnsaved(path = editor.active()) {
  if (!path) return;
  const disk = await fs.read(path).catch(() => ({ text: "" }));
  const res = await showDiff({
    title: "Cambios sin guardar",
    subtitle: basename(path),
    path,
    original: disk.text ?? "",
    modified: editor.textOf(path) ?? "",
    accept: "Guardar",
    reject: "Cerrar"
  });
  if (res === null) toast("No hay cambios respecto al disco");
  if (res) editor.save(path);
}
