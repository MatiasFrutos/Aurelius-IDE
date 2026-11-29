// Punto de entrada ligero de Git: isomorphic-git y el polyfill de Buffer solo se cargan
// al abrir la pantalla de Git o al clonar.
import { fs } from "./native.js";
import { session } from "./store.js";

let mod = null;
let rootEl = null;

async function load() {
  if (!mod) {
    mod = await import("./git.js");
    mod.init(rootEl);
  }
  return mod;
}

export function init(el) {
  rootEl = el;
}

export async function render() {
  if (!mod && rootEl) rootEl.innerHTML = `<div class="git"><div class="git-loading">Cargando Git…</div></div>`;
  return (await load()).render();
}

export async function cloneRepo() {
  return (await load()).cloneRepo();
}

/** Rama actual leyendo .git/HEAD directamente (sin cargar isomorphic-git). */
export async function summary(project = session.project) {
  if (!project) return null;
  const head = await fs.read(`${project}/.git/HEAD`).catch(() => null);
  if (!head?.text) return null;
  const m = head.text.match(/ref:\s*refs\/heads\/(.+)/);
  return { branch: m ? m[1].trim() : head.text.trim().slice(0, 7) };
}
