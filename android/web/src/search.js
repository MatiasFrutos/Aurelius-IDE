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
    <div class="search-results"></div>`;
  input = $(".search-input", root);
  replaceInput = $(".replace-input", root);
  results = $(".search-results", root);
  status = $(".search-status", root);

  const run = debounce(runSearch, 260);
  input.addEventListener("input", run);
  input.addEventListener("keydown", (e) => { if (e.key === "Enter") { run.flush(); input.blur(); } });
  root.addEventListener("click", (e) => {
    const opt = e.target.closest("[data-opt]");
    if (opt) {
      opts[opt.dataset.opt] = !opts[opt.dataset.opt];
      opt.classList.toggle("on", opts[opt.dataset.opt]);
      return runSearch();
    }
    if (e.target.closest('[data-act="replace-all"]')) return replaceAll();
    const hit = e.target.closest(".hit");
    if (hit) {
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
