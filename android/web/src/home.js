// Inicio: panel con el proyecto actual, archivos recientes, proyectos, herramientas y estado de la IA.
import { call } from "./native.js";
import { session } from "./store.js";
import * as explorer from "./explorer.js";
import * as tools from "./tools-lazy.js";
import * as ai from "./ai.js";
import { icon, fileBadge } from "./icons.js";
import { esc, basename, dirname, timeAgo } from "./ui.js";
import * as gitLazy from "./git-lazy.js";
import { t } from "./i18n.js";

// Resumen del equipo del orquestador sin cargar el módulo (se lee su configuración guardada).
function orchSummary() {
  let on = [];
  try { on = (JSON.parse(localStorage.getItem("aurelius.mobile.agents.v1")) || []).filter((a) => a.on !== false); } catch { /* sin agentes */ }
  if (!on.length) return t("Varias IA trabajando en paralelo");
  return `${on.length === 1 ? t("1 agente") : t("{0} agentes", on.length)} · ${on.map((a) => a.name).slice(0, 3).join(", ")}`;
}

let root;
const stats = new Map();
let renderToken = 0;

export function init(el) {
  root = el;
  root.addEventListener("click", (e) => {
    const t = e.target.closest("[data-home]");
    if (!t) return;
    document.dispatchEvent(new CustomEvent("aurelius:home", { detail: { action: t.dataset.home, value: t.dataset.value } }));
  });
}

function greeting() {
  const h = new Date().getHours();
  return h < 6 ? "Buenas noches" : h < 13 ? "Buenos días" : h < 20 ? "Buenas tardes" : "Buenas noches";
}

function size(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

export async function render() {
  if (!root) return;
  const my = ++renderToken;
  const projects = await explorer.loadProjects();
  const favs = (session.favorites || []).slice(0, 8);
  const recent = (session.recent || []).filter((p) => !favs.includes(p)).slice(0, 6);
  const toolList = tools.list().slice(0, 8);
  root.innerHTML = `
    <div class="home">
      <section class="hero">
        <div class="hero-glow"></div>
        <p class="hero-greet">${esc(greeting())}</p>
        <h1>${esc(session.project || "Aurelius IDE")}</h1>
        <p class="hero-sub" data-stat="${esc(session.project)}">${session.project ? "Proyecto activo" : "Crea o importa un proyecto para empezar"}</p>
        <div class="quick">
          <button data-home="open">${icon("search", 20)}<span>Abrir</span></button>
          <button data-home="new-file">${icon("file-plus", 20)}<span>Archivo</span></button>
          <button data-home="files">${icon("folder-open", 20)}<span>Explorar</span></button>
          <button data-home="git">${icon("branch", 20)}<span>Git</span></button>
          <button data-home="tools">${icon("wrench", 20)}<span>Herram.</span></button>
          <button data-home="voice">${icon("mic", 20)}<span>Voz</span></button>
        </div>
      </section>

      ${favs.length ? `
      <section>
        <div class="sec-head"><h3>Favoritos</h3></div>
        <div class="recent-grid">
          ${favs.map((p) => `<button class="file-card fav" data-home="recent" data-value="${esc(p)}">
            ${fileBadge(basename(p))}
            <span class="fc-name">${esc(basename(p))}</span>
            <small>${esc(dirname(p) || "/")}</small>
          </button>`).join("")}
        </div>
      </section>` : ""}

      ${recent.length ? `
      <section>
        <div class="sec-head"><h3>Continuar</h3></div>
        <div class="recent-grid">
          ${recent.map((p) => `<button class="file-card" data-home="recent" data-value="${esc(p)}">
            ${fileBadge(basename(p))}
            <span class="fc-name">${esc(basename(p))}</span>
            <small>${esc(dirname(p) || "/")}</small>
          </button>`).join("")}
        </div>
      </section>` : ""}

      <section>
        <div class="sec-head"><h3>Proyectos</h3><button class="chip" data-home="new-project">${icon("plus", 14)}Nuevo</button></div>
        <div class="proj-grid">
          ${projects.map((p) => `<button class="proj-card ${p === session.project ? "on" : ""}" data-home="project" data-value="${esc(p)}">
            <span class="proj-ic">${icon(p === session.project ? "folder-open" : "folder", 20)}</span>
            <b>${esc(p)}</b>
            <small data-stat="${esc(p)}"></small>
            ${p === session.project ? `<span class="proj-badge">Activo</span>` : ""}
          </button>`).join("")}
          <button class="proj-card ghost" data-home="import-folder"><span class="proj-ic">${icon("sync", 20)}</span><b>Importar carpeta</b><small>Del almacenamiento</small></button>
          <button class="proj-card ghost" data-home="clone"><span class="proj-ic">${icon("branch", 20)}</span><b>Clonar con Git</b><small>GitHub, GitLab…</small></button>
          <button class="proj-card ghost" data-home="import-zip"><span class="proj-ic">${icon("package", 20)}</span><b>Importar .zip</b><small>Proyecto comprimido</small></button>
        </div>
      </section>

      <section>
        <div class="sec-head"><h3>Herramientas</h3><button class="chip" data-home="tools">Ver todas</button></div>
        <div class="tool-strip">
          ${toolList.map((t) => `<button class="tool-mini" data-home="tool" data-value="${t.id}"><span class="tool-ic">${icon(t.icon, 18)}</span><span>${esc(t.name)}</span></button>`).join("")}
        </div>
      </section>

      <section>
        <button class="ai-card" data-home="ai">
          <span class="ai-card-ic">${icon("sparkles", 22)}</span>
          <span><b>Aurelius AI</b><small>${esc(ai.providerSummary())}</small></span>
          ${icon("chevron-right", 18)}
        </button>
        <button class="ai-card orch-card" data-home="orch">
          <span class="ai-card-ic">${icon("workflow", 22)}</span>
          <span><b>Orquestador</b><small>${esc(orchSummary())}</small></span>
          ${icon("chevron-right", 18)}
        </button>
      </section>

      <p class="home-foot">Desliza desde el borde izquierdo para abrir los archivos · <b>@</b> en la paleta para ir a un símbolo</p>
    </div>`;

  // Rama de Git del proyecto activo.
  gitLazy.summary().then((sum) => {
    if (!sum || my !== renderToken) return;
    const sub = root.querySelector(".hero-sub");
    if (sub && !sub.querySelector(".hero-branch")) sub.insertAdjacentHTML("beforeend", ` <span class="hero-branch">${icon("branch", 12)}${esc(sum.branch)}</span>`);
  }).catch(() => {});

  // Estadísticas de cada proyecto, en segundo plano.
  for (const p of projects) {
    const fill = (st) => {
      if (my !== renderToken) return;
      for (const el of root.querySelectorAll(`[data-stat="${CSS.escape(p)}"]`)) {
        const text = `${st.files === 1 ? t("1 archivo") : t("{0} archivos", st.files)} · ${size(st.bytes)}${st.mtime ? ` · ${timeAgo(st.mtime)}` : ""}`;
        if (el.classList.contains("hero-sub")) {
          const branch = el.querySelector(".hero-branch");
          el.textContent = `Proyecto activo · ${text}`;
          if (branch) el.append(" ", branch);
        } else el.textContent = text;
      }
    };
    if (stats.has(p)) fill(stats.get(p));
    call("fs.du", { path: p }).then((st) => { stats.set(p, st); fill(st); }).catch(() => {});
  }
}
