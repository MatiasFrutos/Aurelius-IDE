// Entrada ligera de las herramientas: el catálogo se pinta sin cargar tools.js, que llega
// (desde los assets locales, al instante) la primera vez que abres una herramienta.
import { TOOL_META } from "./tools-meta.js";
import { icon } from "./icons.js";
import { esc } from "./ui.js";

let mod = null;
let root = null;

async function load() {
  if (!mod) {
    mod = await import("./tools.js");
    mod.init(root);
  }
  return mod;
}

function renderGrid() {
  root.innerHTML = `
    <div class="tools">
      <p class="tools-intro">Utilidades sin conexión. Usa la selección del editor como entrada e inserta el resultado.</p>
      <div class="tools-grid">
        ${TOOL_META.map((t) => `<button class="tool-card" data-tool="${t.id}"><span class="tool-ic">${icon(t.icon, 20)}</span><b>${esc(t.name)}</b><small>${esc(t.desc)}</small></button>`).join("")}
      </div>
    </div>`;
}

export function init(el) {
  root = el;
  renderGrid();
  root.onclick = (e) => {
    const card = e.target.closest("[data-tool]");
    if (card && !mod) open(card.dataset.tool);
  };
}

export function list() {
  return TOOL_META;
}

export async function open(id) {
  return (await load()).open(id);
}

export function showGrid() {
  mod?.showGrid();
}

export function back() {
  return mod ? mod.back() : false;
}

/** Precarga en segundo plano (no bloquea). */
export function prefetch() {
  load().catch(() => {});
}
