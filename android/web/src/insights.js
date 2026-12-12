// Marcadores, operaciones con líneas y estadísticas del proyecto.
import { fs } from "./native.js";
import { session } from "./store.js";
import * as editor from "./editor.js";
import { icon, fileBadge } from "./icons.js";
import { esc, toast, sheet, panel, basename, dirname } from "./ui.js";
import { t } from "./i18n.js";

/* ------------------------------------------------------------------ */
/* Marcadores                                                          */
/* ------------------------------------------------------------------ */

export function toggleBookmark() {
  const r = editor.toggleBookmark();
  if (!r) return toast("Abre un archivo primero");
  toast(r.on ? t("Marcador en la línea {0}", r.line) : t("Marcador quitado de la línea {0}", r.line), { ms: 1200 });
}

export function nextBookmark(dir = 1) {
  const n = editor.nextBookmark(dir);
  if (n == null) toast("Este archivo no tiene marcadores");
  return n;
}

/** Hoja con todos los marcadores del proyecto y las acciones. */
export async function bookmarkMenu(openAt) {
  const list = editor.allBookmarks().filter((b) => !session.project || b.path.startsWith(session.project + "/") || !b.path.includes("/"));
  const active = editor.active();
  const items = [
    ...(active ? [
      { label: "Poner o quitar marcador aquí", icon: "bookmark", value: "toggle", hint: "Ctrl+F2" },
      { label: "Marcador siguiente", icon: "down", value: "next", hint: "F2" },
      { label: "Marcador anterior", icon: "up", value: "prev", hint: "Shift+F2" }
    ] : []),
    ...(list.length ? ["-"] : []),
    ...list.map((b, i) => ({
      label: `${basename(b.path)}:${b.line}`,
      hint: b.text || dirname(b.path.slice((session.project || "").length + 1)),
      icon: "bookmark",
      value: `go:${i}`,
      raw: true
    })),
    ...(list.length ? ["-", { label: "Borrar los marcadores de este archivo", icon: "trash", value: "clear", danger: true }, { label: "Borrar todos los marcadores", icon: "trash", value: "clear-all", danger: true }] : [])
  ];
  if (!active && !list.length) return toast("Todavía no hay marcadores");
  const act = await sheet({ title: "Marcadores", subtitle: list.length ? t("{0} en el proyecto", list.length) : t("Marca líneas para volver a ellas"), items });
  if (!act) return;
  if (act === "toggle") return toggleBookmark();
  if (act === "next") return nextBookmark(1);
  if (act === "prev") return nextBookmark(-1);
  if (act === "clear") { editor.clearBookmarks(); return toast("Marcadores borrados"); }
  if (act === "clear-all") { editor.clearBookmarks({ all: true }); return toast("Marcadores borrados"); }
  if (act.startsWith("go:")) {
    const b = list[Number(act.slice(3))];
    openAt(b.path, b.line);
  }
}

/* ------------------------------------------------------------------ */
/* Operaciones con líneas                                              */
/* ------------------------------------------------------------------ */

export const LINE_OP_ITEMS = [
  { op: "sortAsc", label: "Ordenar líneas (A → Z)", icon: "sort" },
  { op: "sortDesc", label: "Ordenar líneas (Z → A)", icon: "sort" },
  { op: "sortLength", label: "Ordenar por longitud", icon: "sort" },
  { op: "unique", label: "Quitar líneas duplicadas", icon: "filter" },
  { op: "removeEmpty", label: "Quitar líneas vacías", icon: "filter" },
  { op: "trimTrailing", label: "Quitar espacios al final", icon: "scissors" },
  { op: "reverse", label: "Invertir el orden", icon: "repeat" },
  { op: "join", label: "Unir líneas", icon: "merge" },
  { op: "number", label: "Numerar líneas", icon: "list" },
  { op: "shuffle", label: "Mezclar al azar", icon: "shuffle" }
];

export function lineOp(op) {
  const r = editor.transformLines(op);
  if (!r) return toast("Abre un archivo primero");
  if (!r.changed) return toast("No hubo cambios", { ms: 1200 });
  const diff = r.before - r.after;
  toast(diff > 0 ? t("{0} líneas menos", diff) : t("{0} líneas", r.after), { ms: 1400 });
}

export async function linesMenu() {
  if (!editor.active()) return toast("Abre un archivo primero");
  const sel = editor.selection();
  const op = await sheet({
    title: "Operaciones con líneas",
    subtitle: sel ? t("Sobre las líneas seleccionadas") : t("Sobre todo el archivo"),
    items: LINE_OP_ITEMS.map((x) => ({ label: x.label, icon: x.icon, value: x.op }))
  });
  if (op) lineOp(op);
}

/* ------------------------------------------------------------------ */
/* Estadísticas del proyecto                                           */
/* ------------------------------------------------------------------ */

const SKIP_DIR = /(^|\/)(node_modules|\.git|dist|build|target|\.next|\.gradle|vendor|__pycache__|\.venv)(\/|$)/;
const BINARY = /\.(png|jpe?g|gif|webp|ico|bmp|svgz|pdf|zip|gz|tgz|rar|7z|jar|apk|aab|so|dll|exe|bin|class|o|a|wasm|woff2?|ttf|otf|eot|mp3|mp4|wav|ogg|webm|mov|avi|db|sqlite3?|lock)$/i;
const TODO_RE = /\b(TODO|FIXME|HACK|XXX|BUG)\b/g;

const LANG_NAMES = {
  js: "JavaScript", mjs: "JavaScript", cjs: "JavaScript", jsx: "JavaScript (JSX)", ts: "TypeScript", tsx: "TypeScript (TSX)",
  html: "HTML", htm: "HTML", css: "CSS", scss: "SCSS", less: "Less", json: "JSON", md: "Markdown", py: "Python", rs: "Rust",
  go: "Go", java: "Java", kt: "Kotlin", swift: "Swift", c: "C", h: "C", cpp: "C++", hpp: "C++", cs: "C#", php: "PHP", rb: "Ruby",
  sh: "Shell", bash: "Shell", zsh: "Shell", sql: "SQL", yml: "YAML", yaml: "YAML", toml: "TOML", xml: "XML", vue: "Vue",
  svelte: "Svelte", dart: "Dart", lua: "Lua", txt: "Texto", svg: "SVG", gradle: "Gradle", dockerfile: "Dockerfile"
};
const LANG_COLORS = ["#f7df1e", "#3178c6", "#e34c26", "#563d7c", "#3572a5", "#dea584", "#00add8", "#b07219", "#89e051", "#888"];

function langOf(path) {
  const name = basename(path).toLowerCase();
  if (name === "dockerfile") return "Dockerfile";
  if (name === "makefile") return "Makefile";
  const ext = name.includes(".") ? name.split(".").pop() : "";
  return LANG_NAMES[ext] || (ext ? ext.toUpperCase() : t("Sin extensión"));
}

/** Recorre el proyecto y cuenta archivos, líneas, lenguajes y TODO. */
export async function computeStats(root, { onProgress } = {}) {
  const all = (await fs.tree(root, 20000).catch(() => [])).filter((p) => !SKIP_DIR.test(p.slice(root.length)));
  const text = all.filter((p) => !BINARY.test(p)).slice(0, 4000);
  const stats = { files: all.length, textFiles: 0, lines: 0, bytes: 0, todos: 0, langs: new Map(), biggest: [], skipped: Math.max(0, all.filter((p) => !BINARY.test(p)).length - text.length) };
  for (let i = 0; i < text.length; i += 60) {
    const batch = text.slice(i, i + 60);
    const got = await fs.readMany(batch).catch(() => ({}));
    for (const p of batch) {
      const body = got[p];
      if (typeof body !== "string" || body.startsWith("\u0000b64:")) continue;
      const lines = body ? body.split("\n").length : 0;
      stats.textFiles++;
      stats.lines += lines;
      stats.bytes += body.length;
      stats.todos += (body.match(TODO_RE) || []).length;
      const lang = langOf(p);
      const cur = stats.langs.get(lang) || { files: 0, lines: 0 };
      cur.files++; cur.lines += lines;
      stats.langs.set(lang, cur);
      stats.biggest.push({ path: p, lines });
    }
    onProgress?.(Math.min(1, (i + batch.length) / text.length));
  }
  stats.biggest.sort((a, b) => b.lines - a.lines);
  stats.biggest = stats.biggest.slice(0, 6);
  return stats;
}

const fmt = (n) => new Intl.NumberFormat().format(n);
function fmtBytes(b) {
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`;
  return `${(b / 1024 / 1024).toFixed(1)} MB`;
}

export async function showProjectStats({ openAt, searchTodos }) {
  const root = session.project;
  if (!root) return toast("Abre un proyecto primero");
  const p = panel({
    title: "Estadísticas del proyecto",
    subtitle: basename(root),
    className: "stats-panel",
    html: `<div class="stx-loading"><div class="stx-bar"><i></i></div><p>${esc(t("Analizando archivos…"))}</p></div>`
  });
  await editor.saveAll().catch(() => {});
  const stats = await computeStats(root, {
    onProgress: (f) => { const i = p.body.querySelector(".stx-bar i"); if (i) i.style.width = `${Math.round(f * 100)}%`; }
  });
  const langs = [...stats.langs.entries()].sort((a, b) => b[1].lines - a[1].lines);
  const top = langs.slice(0, 7);
  const rest = langs.slice(7).reduce((acc, [, v]) => ({ files: acc.files + v.files, lines: acc.lines + v.lines }), { files: 0, lines: 0 });
  if (rest.files) top.push([t("Otros"), rest]);
  const total = Math.max(1, stats.lines);
  const rel = (path) => path.slice(root.length + 1);
  p.body.innerHTML = `
    <div class="stx-kpis">
      <div><b>${fmt(stats.files)}</b><span>${esc(t("Archivos"))}</span></div>
      <div><b>${fmt(stats.lines)}</b><span>${esc(t("Líneas"))}</span></div>
      <div><b>${fmtBytes(stats.bytes)}</b><span>${esc(t("Texto"))}</span></div>
      <button class="stx-todo" data-act="todos"><b>${fmt(stats.todos)}</b><span>TODO / FIXME</span></button>
    </div>
    ${top.length ? `
    <div class="stx-strip">${top.map(([, v], i) => `<i style="flex:${v.lines || 0.5};background:${LANG_COLORS[i % LANG_COLORS.length]}"></i>`).join("")}</div>
    <h4>${esc(t("Lenguajes"))}</h4>
    <div class="stx-langs">${top.map(([name, v], i) => `
      <div class="stx-lang">
        <span class="dot" style="background:${LANG_COLORS[i % LANG_COLORS.length]}"></span>
        <span class="nm">${esc(name)}</span>
        <small>${esc(t("{0} arch.", fmt(v.files)))}</small>
        <span class="pc">${((v.lines / total) * 100).toFixed(v.lines / total < 0.1 ? 1 : 0)}%</span>
      </div>`).join("")}</div>` : `<p class="stx-empty">${esc(t("El proyecto no tiene archivos de texto."))}</p>`}
    ${stats.biggest.length ? `
    <h4>${esc(t("Archivos más largos"))}</h4>
    <div class="stx-files">${stats.biggest.map((f) => `
      <button class="stx-file" data-path="${esc(f.path)}">${fileBadge(f.path)}<span class="stx-name" data-no-i18n>${esc(basename(f.path))}<small>${esc(dirname(rel(f.path)))}</small></span><b>${fmt(f.lines)}</b></button>`).join("")}</div>` : ""}
    ${stats.skipped ? `<p class="stx-note">${esc(t("Se analizaron los primeros 4000 archivos de texto."))}</p>` : ""}`;
  p.body.addEventListener("click", (e) => {
    const f = e.target.closest(".stx-file");
    if (f) { p.close(); openAt(f.dataset.path, 1); return; }
    if (e.target.closest('[data-act="todos"]')) { p.close(); searchTodos(); }
  });
  return stats;
}

