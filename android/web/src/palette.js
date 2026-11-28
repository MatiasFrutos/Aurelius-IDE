// Paleta: abrir archivo (por defecto), ">" comandos, ":" ir a línea.
import { icon, fileBadge } from "./icons.js";
import { session } from "./store.js";
import { $, esc, pushLayer, basename, dirname } from "./ui.js";

let commands = [];
let filesProvider = async () => [];

export function setCommands(list) {
  commands = list;
}

export function setFilesProvider(fn) {
  filesProvider = fn;
}

function score(query, text) {
  if (!query) return 1;
  const q = query.toLowerCase();
  const t = text.toLowerCase();
  const direct = t.indexOf(q);
  if (direct >= 0) return 1000 - direct - t.length * 0.01 + (t.endsWith(q) ? 50 : 0);
  let ti = 0, s = 0, streak = 0;
  for (const ch of q) {
    const found = t.indexOf(ch, ti);
    if (found < 0) return 0;
    streak = found === ti ? streak + 1 : 0;
    s += 10 + streak * 5 - Math.min(found - ti, 10);
    ti = found + 1;
  }
  return s;
}

export async function open(initial = "") {
  const root = document.createElement("div");
  root.className = "overlay palette-overlay";
  root.innerHTML = `
    <div class="overlay-scrim"></div>
    <div class="palette">
      <div class="palette-input">
        ${icon("search", 18)}
        <input type="text" placeholder="Buscar archivo · > comandos · : línea" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="go" />
      </div>
      <div class="palette-list"></div>
    </div>`;
  document.body.appendChild(root);
  requestAnimationFrame(() => root.classList.add("open"));
  const input = $("input", root);
  const list = $(".palette-list", root);
  let items = [];
  let sel = 0;
  let files = [];
  const project = session.project;

  const close = () => {
    unlayer();
    root.classList.remove("open");
    setTimeout(() => root.remove(), 180);
  };
  const unlayer = pushLayer(close);
  root.querySelector(".overlay-scrim").onclick = close;

  const draw = () => {
    const q = input.value;
    if (q.startsWith(">")) {
      const term = q.slice(1).trim();
      items = commands
        .filter((c) => !c.when || c.when())
        .map((c) => ({ c, s: score(term, `${c.label} ${c.keywords || ""}`) }))
        .filter((x) => x.s > 0)
        .sort((a, b) => b.s - a.s)
        .slice(0, 60)
        .map(({ c }) => ({ kind: "cmd", label: c.label, hint: c.hint || "", icon: c.icon || "command", run: c.run }));
    } else if (q.startsWith(":")) {
      const n = parseInt(q.slice(1), 10);
      items = [{ kind: "line", label: Number.isFinite(n) ? `Ir a la línea ${n}` : "Escribe un número de línea", icon: "hash", line: n }];
    } else {
      const term = q.trim();
      const recent = (session.recent || []).filter((p) => p.startsWith(project + "/"));
      const pool = term ? files : [...new Set([...recent, ...files])];
      items = pool
        .map((p) => ({ p, s: term ? score(term, p.slice(project.length + 1)) + score(term, basename(p)) * 2 : 1 }))
        .filter((x) => x.s > 0)
        .sort((a, b) => b.s - a.s)
        .slice(0, 80)
        .map(({ p }) => ({ kind: "file", path: p, label: basename(p), hint: dirname(p.slice(project.length + 1)) }));
    }
    sel = Math.min(sel, Math.max(0, items.length - 1));
    list.innerHTML = items.length
      ? items.map((it, i) => `<button class="palette-item ${i === sel ? "sel" : ""}" data-i="${i}">
          ${it.kind === "file" ? fileBadge(it.label) : icon(it.icon, 17)}
          <span class="pi-label">${esc(it.label)}</span>
          ${it.hint ? `<small>${esc(it.hint)}</small>` : ""}
        </button>`).join("")
      : `<div class="palette-empty">Sin resultados</div>`;
  };

  const choose = (i) => {
    const it = items[i];
    if (!it) return;
    close();
    if (it.kind === "file") document.dispatchEvent(new CustomEvent("aurelius:open", { detail: { path: it.path } }));
    else if (it.kind === "cmd") setTimeout(() => it.run(), 30);
    else if (it.kind === "line" && Number.isFinite(it.line)) document.dispatchEvent(new CustomEvent("aurelius:goto", { detail: { line: it.line } }));
  };

  input.addEventListener("input", () => { sel = 0; draw(); });
  input.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown") { sel = Math.min(items.length - 1, sel + 1); draw(); e.preventDefault(); }
    else if (e.key === "ArrowUp") { sel = Math.max(0, sel - 1); draw(); e.preventDefault(); }
    else if (e.key === "Enter") { choose(sel); e.preventDefault(); }
    else if (e.key === "Escape") close();
  });
  list.addEventListener("click", (e) => {
    const b = e.target.closest(".palette-item");
    if (b) choose(Number(b.dataset.i));
  });

  input.value = initial;
  input.focus();
  draw();
  files = project ? await filesProvider() : [];
  draw();
}
