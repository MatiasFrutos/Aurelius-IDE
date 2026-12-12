// Búsqueda y reemplazo en todo el proyecto (la búsqueda corre en Java).
import { fs } from "./native.js";
import { session } from "./store.js";
import * as editor from "./editor.js";
import { icon, fileBadge } from "./icons.js";
import { $, esc, toast, confirm, debounce, basename, dirname } from "./ui.js";

export const events = new EventTarget();
let root, input, replaceInput, results, status;
const opts = { regex: false, caseSensitive: false };
let lastResults = [];
let token = 0;
let quick;

const HIST_KEY = "aurelius.mobile.searchhist.v1";
const PRESETS = [
  { id: "todo", label: "TODO / FIXME", icon: "todo", query: "\\b(TODO|FIXME|HACK|XXX|BUG)\\b", regex: true, caseSensitive: true },
  { id: "log", label: "console.log", icon: "terminal", query: "console\\.(log|debug|info)\\(", regex: true, caseSensitive: true },
  { id: "debugger", label: "debugger / print", icon: "bug", query: "\\bdebugger\\b|\\bprint\\(|\\bdbg!\\(|\\bprintln!\\(", regex: true, caseSensitive: true },
  { id: "secrets", label: "Claves en el código", icon: "key", query: "(api[_-]?key|secret|token|password)\\s*[:=]\\s*[\"'][^\"']{8,}", regex: true, caseSensitive: false }
];
const history = () => { try { return JSON.parse(localStorage.getItem(HIST_KEY)) || []; } catch { return []; } };
function remember(q) {
  if (!q || q.length < 2) return;
  const next = [{ q, regex: opts.regex, caseSensitive: opts.caseSensitive }, ...history().filter((h) => h.q !== q)].slice(0, 8);
  try { localStorage.setItem(HIST_KEY, JSON.stringify(next)); } catch {}
}

function setOpts(o) {
  for (const k of ["regex", "caseSensitive"]) {
    opts[k] = Boolean(o[k]);
    root.querySelector(`[data-opt="${k}"]`)?.classList.toggle("on", opts[k]);
  }
}

function renderQuick() {
  if (!quick) return;
  const hist = history();
  quick.hidden = Boolean(input.value);
  quick.innerHTML = `
    <div class="sq-row">${PRESETS.map((p) => `<button class="chip" data-preset="${p.id}">${icon(p.icon, 14)}<span>${esc(p.label)}</span></button>`).join("")}</div>
    ${hist.length ? `<div class="sq-head"><span>Búsquedas recientes</span><button class="sq-clear" data-act="clear-hist">Borrar</button></div>
    <div class="sq-hist">${hist.map((h, i) => `<button class="sq-item" data-hist="${i}">${icon(h.regex ? "regex" : "history", 15)}<span data-no-i18n>${esc(h.q)}</span></button>`).join("")}</div>` : ""}`;
}

/** Lanza una búsqueda predefinida (p. ej. "todo"). */
export function preset(id) {
  const p = PRESETS.find((x) => x.id === id);
  if (!p) return;
  setOpts(p);
  input.value = p.query;
  renderQuick();
  runSearch();
}

export function init(el) {
  root = el;
  root.innerHTML = `
    <div class="pane-head">
      <div class="search-box">
        ${icon("search", 17)}
        <input class="search-input" type="search" placeholder="Buscar en el proyecto" enterkeyhint="search" autocapitalize="off" autocorrect="off" spellcheck="false" />
        <button class="toggle" data-opt="caseSensitive" title="Distinguir mayúsculas">${icon("case", 18)}</button>
        <button class="toggle" data-opt="regex" title="Expresión regular">${icon("regex", 18)}</button>
      </div>
      <div class="search-box replace-box">
        ${icon("replace", 17)}
        <input class="replace-input" type="text" placeholder="Reemplazar por…" autocapitalize="off" autocorrect="off" spellcheck="false" />
        <button class="btn small" data-act="replace-all">Reemplazar todo</button>
      </div>
      <div class="search-status"></div>
    </div>
    <div class="search-quick"></div>
    <div class="search-results"></div>`;
  input = $(".search-input", root);
  replaceInput = $(".replace-input", root);
  results = $(".search-results", root);
  status = $(".search-status", root);
  quick = $(".search-quick", root);
  renderQuick();

  const run = debounce(runSearch, 260);
  input.addEventListener("input", () => { renderQuick(); run(); });
  input.addEventListener("keydown", (e) => { if (e.key === "Enter") { run.flush(); remember(input.value); input.blur(); } });
  root.addEventListener("click", (e) => {
    const opt = e.target.closest("[data-opt]");
    if (opt) {
      opts[opt.dataset.opt] = !opts[opt.dataset.opt];
      opt.classList.toggle("on", opts[opt.dataset.opt]);
      return runSearch();
    }
    if (e.target.closest('[data-act="replace-all"]')) return replaceAll();
    const pr = e.target.closest("[data-preset]");
    if (pr) return preset(pr.dataset.preset);
    const h = e.target.closest("[data-hist]");
    if (h) {
      const item = history()[Number(h.dataset.hist)];
      if (!item) return;
      setOpts(item);
      input.value = item.q;
      renderQuick();
      return runSearch();
    }
    if (e.target.closest('[data-act="clear-hist"]')) {
      try { localStorage.removeItem(HIST_KEY); } catch {}
      return renderQuick();
    }
    const hit = e.target.closest(".hit");
    if (hit) {
      remember(input.value);
      const r = lastResults[Number(hit.dataset.i)];
      events.dispatchEvent(new CustomEvent("open", { detail: { path: r.path, line: r.line, col: r.col, select: r.len } }));
    }
  });
  status.textContent = "Escribe para buscar en todos los archivos.";
}

export function focus(prefill) {
  if (prefill) input.value = prefill;
  setTimeout(() => input.focus(), 50);
  if (prefill) runSearch();
}

async function runSearch() {
  const q = input.value;
  const my = ++token;
  if (!q || !session.project) {
    lastResults = [];
    results.innerHTML = "";
    status.textContent = session.project ? "Escribe para buscar en todos los archivos." : "Abre un proyecto para buscar.";
    return;
  }
  if (opts.regex) {
    try { new RegExp(q); } catch { status.textContent = "Expresión regular no válida."; return; }
  }
  await editor.saveAll();
  status.textContent = "Buscando…";
  let found;
  try {
    found = await fs.search({ path: session.project, query: q, regex: opts.regex, caseSensitive: opts.caseSensitive, max: 1000 });
  } catch (err) {
    status.textContent = err.message;
    return;
  }
  if (my !== token) return;
  lastResults = found;
  const byFile = new Map();
  found.forEach((r, i) => {
    if (!byFile.has(r.path)) byFile.set(r.path, []);
    byFile.get(r.path).push([r, i]);
  });
  status.textContent = found.length
    ? `${found.length}${found.length >= 1000 ? "+" : ""} ${found.length === 1 ? "coincidencia" : "coincidencias"} en ${byFile.size} ${byFile.size === 1 ? "archivo" : "archivos"}`
    : "Sin resultados.";
  let html = "";
  for (const [path, hits] of byFile) {
    const rel = path.slice(session.project.length + 1);
    html += `<div class="hit-file">${fileBadge(path)}<b>${esc(basename(rel))}</b><small>${esc(dirname(rel))}</small><span class="count">${hits.length}</span></div>`;
    for (const [r, i] of hits.slice(0, 50)) {
      const text = r.text;
      const start = Math.max(0, r.col - 40);
      const before = (start > 0 ? "…" : "") + text.slice(start, r.col).replace(/^\s+/, "");
      html += `<button class="hit" data-i="${i}"><span class="ln">${r.line}</span><span class="tx">${esc(before)}<mark>${esc(text.slice(r.col, r.col + r.len))}</mark>${esc(text.slice(r.col + r.len, r.col + r.len + 120))}</span></button>`;
    }
  }
  results.innerHTML = html;
}

async function replaceAll() {
  const q = input.value;
  if (!q || !lastResults.length) return toast("Primero busca algo");
  const files = [...new Set(lastResults.map((r) => r.path))];
  if (!await confirm("Reemplazar en el proyecto", `Se reemplazarán las coincidencias en ${files.length} archivos.`, { ok: "Reemplazar" })) return;
  const flags = (opts.caseSensitive ? "" : "i") + "gu";
  const re = new RegExp(opts.regex ? q : q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), flags);
  const rep = replaceInput.value;
  let changed = 0;
  for (const path of files) {
    const res = await fs.read(path).catch(() => null);
    if (!res || res.text == null) continue;
    const next = res.text.replace(re, opts.regex ? rep : () => rep);
    if (next !== res.text) {
      await fs.write(path, next);
      await editor.reloadFromDisk(path);
      changed++;
    }
  }
  toast(`Reemplazado en ${changed} ${changed === 1 ? "archivo" : "archivos"}`);
  runSearch();
}
