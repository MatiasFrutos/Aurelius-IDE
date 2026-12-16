// Aurelius IDE · Android — arranque, navegación y unión de los módulos.
import "@fontsource-variable/jetbrains-mono/wght.css";
import "@fontsource-variable/jetbrains-mono/wght-italic.css";
import "@fontsource-variable/inter/wght.css";
import "@fontsource-variable/source-serif-4/wght.css";
import "./styles.css";
import { isNative, call, on, fs, info, haptic } from "./native.js";
import { settings, setSetting, onSettings, session, saveSession, DEFAULT_SETTINGS } from "./store.js";
import * as editor from "./editor.js";
import * as explorer from "./explorer.js";
import * as search from "./search.js";
import * as terminal from "./terminal.js";
import * as ai from "./ai.js";
import * as preview from "./preview.js";
import * as palette from "./palette.js";
import * as keybar from "./keybar.js";
import * as home from "./home.js";
import * as tools from "./tools-lazy.js";
import * as history from "./history.js";
import * as gitView from "./git-lazy.js";
import { canFormat, format } from "./format.js";
import * as i18n from "./i18n.js";
import * as backup from "./backup.js";
import { purge as purgeTrash } from "./trash.js";
import * as voice from "./voice.js";
import * as insights from "./insights.js";
import { icon, fileBadge } from "./icons.js";
import { WELCOME_PROJECT, WELCOME_FILES, WELCOME_README_EN } from "./welcome.js";
import { $, $$, esc, toast, sheet, confirm, popLayer, basename, dirname, joinPath, prompt, onLongPress, pullToRefresh } from "./ui.js";

const VIEWS = {
  home: { title: "Inicio", icon: "home" },
  tools: { title: "Herramientas", icon: "wrench" },
  git: { title: "Git", icon: "branch" },
  editor: { title: "Editor", icon: "code" },
  search: { title: "Buscar", icon: "search" },
  terminal: { title: "Terminal", icon: "terminal" },
  ai: { title: "IA", icon: "sparkles" },
  orch: { title: "Orquestador", icon: "workflow" },
  preview: { title: "Vista previa", icon: "play" },
  settings: { title: "Ajustes", icon: "settings" }
};

const THEMES = {
  dark: { label: "Oscuro", bg: "#1f1e1d", light: false },
  dim: { label: "Grafito", bg: "#2a2927", light: false },
  amoled: { label: "AMOLED", bg: "#000000", light: false },
  light: { label: "Claro", bg: "#f0eee6", light: true }
};
const ACCENTS = ["#d97757", "#c8956b", "#78b382", "#6fa8dc", "#8b7cff", "#e3b55b", "#e0787f", "#38bdf8"];

let currentView = "editor";
let orchReady = false;
// El orquestador se carga al abrirlo por primera vez (no pesa en el arranque).
let orchMod = null, orchLoaded = null;
const orchLoad = () => (orchMod ||= import("./orchestrator.js").then((m) => (orchLoaded = m)));
const orch = {
  isRunning: () => Boolean(orchLoaded?.isRunning()),
  stop: () => orchLoad().then((m) => m.stop()),
  start: (g) => orchLoad().then((m) => m.start(g)),
  prefill: (g, o) => orchLoad().then((m) => m.prefill(g, o))
};
let drawerOpen = false;
let keyboardOpen = false;
const mql = window.matchMedia("(min-width: 840px)");

/* ------------------------------------------------------------------ */
/* Estructura                                                          */
/* ------------------------------------------------------------------ */

function shell() {
  document.body.insertAdjacentHTML("beforeend", `
    <div class="app" id="app">
      <header class="topbar">
        <button class="icon-btn" data-act="drawer" aria-label="Archivos">${icon("menu", 20)}</button>
        <div class="tabs" role="tablist"></div>
        <div class="view-title"></div>
        <button class="icon-btn lock-btn" data-act="lock" aria-label="Modo lectura">${icon("unlock", 18)}</button>
        <button class="icon-btn save-btn" data-act="save" aria-label="Guardar">${icon("save", 19)}</button>
        <button class="icon-btn" data-act="palette" aria-label="Buscar archivo">${icon("search", 19)}</button>
        <button class="icon-btn run-btn" data-act="run" aria-label="Ejecutar">${icon("play", 19)}</button>
        <button class="icon-btn" data-act="more" aria-label="Más">${icon("more", 20)}</button>
      </header>
      <aside class="drawer" id="drawer"></aside>
      <div class="scrim" id="scrim"></div>
      <main class="main">
        <section class="view" data-view="editor">
          <div class="editor-host" id="editor-host"></div>
          <div class="editor-empty" id="editor-empty"></div>
          <div class="statusbar" id="statusbar"></div>
        </section>
        <section class="view" data-view="home"></section>
        <section class="view" data-view="tools"></section>
        <section class="view" data-view="git"></section>
        <section class="view" data-view="search"></section>
        <section class="view" data-view="terminal"></section>
        <section class="view" data-view="ai"></section>
        <section class="view" data-view="orch"></section>
        <section class="view" data-view="preview"></section>
        <section class="view" data-view="settings"></section>
      </main>
      <div class="keybar" id="keybar"></div>
      <nav class="bottomnav">
        <button data-nav="home"><i class="nav-ic">${icon("home", 21)}</i><span>Inicio</span></button>
        <button data-nav="editor"><i class="nav-ic">${icon("code", 21)}</i><span>Editor</span></button>
        <button data-nav="search"><i class="nav-ic">${icon("search", 21)}</i><span>Buscar</span></button>
        <button data-nav="terminal"><i class="nav-ic">${icon("terminal", 21)}</i><span>Terminal</span></button>
        <button data-nav="ai"><i class="nav-ic">${icon("sparkles", 21)}</i><span>IA</span></button>
      </nav>
    </div>`);
}

/* ------------------------------------------------------------------ */
/* Tema                                                                */
/* ------------------------------------------------------------------ */

function applyTheme() {
  const th = THEMES[settings.theme] || THEMES.dark;
  document.documentElement.dataset.theme = settings.theme;
  document.documentElement.style.setProperty("--accent", settings.accent);
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", th.bg);
  if (isNative) call("app.theme", { bg: th.bg, light: th.light }).catch(() => {});
}

/* ------------------------------------------------------------------ */
/* Navegación                                                          */
/* ------------------------------------------------------------------ */

function wide() {
  return mql.matches;
}

export function showView(name, { focus = false } = {}) {
  if (!VIEWS[name]) return;
  currentView = name;
  session.view = name === "settings" ? session.view : name;
  saveSession();
  document.body.dataset.view = name;
  for (const v of $$(".view")) v.classList.toggle("active", v.dataset.view === name || (wide() && v.dataset.view === "editor"));
  for (const b of $$(".bottomnav [data-nav]")) b.classList.toggle("on", b.dataset.nav === name);
  $(".view-title").innerHTML = `${icon(VIEWS[name].icon, 17)}<span>${VIEWS[name].title}</span>`;
  if (name === "terminal") { terminal.open(); if (focus) terminal.focusInput(); }
  if (name === "search" && focus) search.focus(editor.selection().split("\n")[0] || "");
  if (name === "ai" && focus) ai.focusInput();
  if (name === "settings") renderSettings();
  if (name === "home") home.render();
  if (name === "git") gitView.render();
  if (name === "orch") orchLoad().then((m) => { if (!orchReady) { orchReady = true; m.init($('.view[data-view="orch"]')); } else m.render(); });
  if (name === "editor") requestAnimationFrame(() => { editor.getView()?.requestMeasure(); revealActiveTab(); });
  if (!wide()) closeDrawer();
  updateChrome();
}

function openDrawer() {
  if (wide()) return;
  drawerOpen = true;
  document.body.classList.add("drawer-open");
  explorer.markActive();
}

function closeDrawer() {
  drawerOpen = false;
  document.body.classList.remove("drawer-open");
}

function toggleDrawer() {
  if (drawerOpen) closeDrawer();
  else openDrawer();
}

/** Botón Atrás de Android. Devuelve true si la app lo gestionó. */
function back() {
  if (popLayer()) return true;
  if (drawerOpen) { closeDrawer(); return true; }
  const view = editor.getView();
  if (view && view.dom.querySelector(".cm-search")) { editor.run("find"); return true; }
  if (currentView === "tools" && tools.back()) return true;
  if (document.body.classList.contains("zen")) { setZen(false); return true; }
  if (currentView !== "editor" && currentView !== "home") { showView(editor.active() ? "editor" : "home"); return true; }
  if (keyboardOpen) { editor.blur(); return true; }
  return false;
}

/* ------------------------------------------------------------------ */
/* Barra superior, pestañas y estado                                   */
/* ------------------------------------------------------------------ */

function renderTabs() {
  const box = $(".tabs");
  const prevScroll = box.scrollLeft;
  const paths = editor.openPaths();
  const activePath = editor.active();
  box.innerHTML = paths.map((p) => `
    <div class="tab ${p === activePath ? "on" : ""} ${editor.isDirty(p) ? "dirty" : ""}" data-path="${esc(p)}" role="tab">
      ${fileBadge(basename(p))}
      <span class="tab-name">${esc(basename(p))}</span>
      <button class="tab-close" aria-label="Cerrar">${icon("x", 14)}</button>
    </div>`).join("");
  // Mantiene visible la pestaña activa (sin scrollIntoView, que en WebView también mueve la página).
  box.scrollLeft = prevScroll;
  revealActiveTab();
  updateChrome();
}

function revealActiveTab() {
  const box = $(".tabs");
  const on = box?.querySelector(".tab.on");
  if (!on || !box.clientWidth) return; // oculta (otra vista): se recalcula al volver al editor
  const left = on.offsetLeft - box.offsetLeft, right = left + on.offsetWidth;
  if (left < box.scrollLeft + 8) box.scrollTo({ left: Math.max(0, left - 8), behavior: "instant" });
  else if (right > box.scrollLeft + box.clientWidth - 8) box.scrollTo({ left: right - box.clientWidth + 8, behavior: "instant" });
}

function updateChrome() {
  const path = editor.active();
  document.body.classList.toggle("has-doc", Boolean(path));
  const dirty = path && editor.isDirty(path);
  $(".save-btn").classList.toggle("show", Boolean(dirty) && !settings.autosave);
  $(".save-btn").classList.toggle("dirty", Boolean(dirty));
  $(".lock-btn").classList.toggle("show", Boolean(path));
  $(".lock-btn").classList.toggle("on", editor.isLocked());
  $(".lock-btn").innerHTML = icon(editor.isLocked() ? "lock" : "unlock", 18);
  const runnable = path && (preview.kindOf(path));
  $(".run-btn").classList.toggle("show", Boolean(runnable));
  $("#editor-empty").classList.toggle("show", !path);
  updateStatus();
}

let statusEls = null;
let statusLangPath = "";
function updateStatus() {
  const path = editor.active();
  const bar = $("#statusbar");
  if (!path) { bar.innerHTML = ""; statusEls = null; return; }
  if (!statusEls) {
    bar.innerHTML = `<span class="st-pos"></span><span class="grow"></span><span class="st-lang"></span><span class="dot st-save"></span><button class="st-mic" data-act="voice" aria-label="Voz" title="Editar por voz">${icon("mic", 15)}</button>`;
    statusEls = { pos: bar.querySelector(".st-pos"), lang: bar.querySelector(".st-lang"), save: bar.querySelector(".st-save") };
    statusLangPath = "";
  }
  const c = editor.cursorInfo();
  const dirty = editor.isDirty(path);
  const pos = `Ln ${c?.line ?? 1}, Col ${c?.col ?? 1}${c?.selected ? ` · ${c.selected} sel.` : ""}`;
  if (statusEls.pos.textContent !== pos) statusEls.pos.textContent = pos;
  if (statusLangPath !== path) { statusLangPath = path; statusEls.lang.textContent = editor.languageName(path); }
  const save = dirty ? (settings.autosave ? "Guardando…" : "Sin guardar") : "Guardado";
  if (statusEls.save.textContent !== save) {
    statusEls.save.textContent = save;
    statusEls.save.classList.toggle("dirty", dirty);
  }
}

function renderEmpty() {
  const recent = (session.recent || []).filter((p) => !session.project || p.startsWith(session.project + "/")).slice(0, 6);
  $("#editor-empty").innerHTML = `
    <div class="empty-inner">
      <div class="brand-mark"></div>
      <h2>Aurelius IDE</h2>
      <p class="muted">${esc(session.project ? `Proyecto: ${session.project}` : "Sin proyecto abierto")}</p>
      <div class="empty-actions">
        <button class="btn primary" data-empty="open">${icon("search", 17)} Abrir archivo</button>
        <button class="btn" data-empty="new">${icon("file-plus", 17)} Nuevo archivo</button>
        <button class="btn" data-empty="files">${icon("folder", 17)} Explorar</button>
      </div>
      ${recent.length ? `<div class="recent"><h4>Recientes</h4>${recent.map((p) => `<button class="recent-item" data-recent="${esc(p)}">${fileBadge(basename(p))}<span>${esc(basename(p))}</span><small>${esc(dirname(p))}</small></button>`).join("")}</div>` : ""}
    </div>`;
}

const IMAGE_RE = /\.(png|jpe?g|gif|webp|svg|ico|bmp)$/i;

async function openFile(path, opts = {}) {
  if (IMAGE_RE.test(path) && !/\.svg$/i.test(path)) {
    await preview.show(path);
    showView("preview");
    return;
  }
  const ok = await editor.open(path, opts);
  if (!ok) return;
  showView("editor");
  explorer.reveal(path);
  if (opts.focus) setTimeout(() => editor.focus(), 80);
}

async function closeTab(path) {
  if (editor.isDirty(path)) {
    const choice = await sheet({
      title: `«${basename(path)}» tiene cambios`,
      items: [
        { label: "Guardar y cerrar", value: "save", icon: "save" },
        { label: "Cerrar sin guardar", value: "discard", icon: "trash", danger: true }
      ]
    });
    if (!choice) return;
    if (choice === "save" && !await editor.save(path, { quiet: true })) return;
  }
  editor.close(path);
}

async function runCurrent() {
  const path = editor.active();
  if (!path) return toast("Abre un archivo para ejecutarlo");
  const kind = preview.kindOf(path);
  if (kind === "shell") {
    await editor.save(path, { quiet: true });
    showView("terminal");
    return terminal.runIn(dirname(path), `sh ${JSON.stringify(basename(path))}`);
  }
  if (!kind) return toast("Este tipo de archivo no tiene vista previa");
  await preview.show(path);
  showView("preview");
}

const openAt = (path, line) => openFile(path, { line });
function searchTodos() {
  showView("search");
  search.preset("todo");
}
const projectStats = () => insights.showProjectStats({ openAt, searchTodos });

async function moreMenu() {
  const path = editor.active();
  const items = [
    ...(path ? [
      { label: "Buscar y reemplazar en el archivo", icon: "search", value: "find" },
      { label: "Ir a símbolo…", icon: "braces", value: "symbol", hint: "Funciones, clases, títulos" },
      { label: "Ir a línea…", icon: "hash", value: "goto" },
      ...(canFormat(path) ? [{ label: "Formatear documento", icon: "format", value: "format", hint: "Prettier" }] : []),
      { label: "Historial local", icon: "history", value: "history", hint: "Versiones anteriores de este archivo" },
      { label: "Ver cambios sin guardar", icon: "diff", value: "unsaved" },
      { label: editor.isLocked() ? "Salir del modo lectura" : "Modo lectura", icon: editor.isLocked() ? "unlock" : "lock", value: "lock", hint: "Desplázate sin que aparezca el teclado" },
      { label: "Preguntar a la IA sobre esto", icon: "sparkles", value: "ask" },
      { label: "Editar por voz", icon: "mic", value: "voice", hint: "Comandos, dictado e IA" },
      { label: "Marcadores", icon: "bookmark", value: "bookmarks", hint: "Marca líneas para volver a ellas" },
      { label: "Operaciones con líneas", icon: "sort", value: "lines", hint: "Ordenar, únicas, unir, numerar…" },
      { label: "Guardar", icon: "save", value: "save", hint: settings.autosave ? "El autoguardado está activo" : "" },
      { label: "Cerrar las demás pestañas", icon: "x", value: "close-others" },
      "-"
    ] : []),
    { label: "Paleta de comandos", icon: "command", value: "commands" },
    { label: "Herramientas", icon: "wrench", value: "tools" },
    { label: "Git", icon: "branch", value: "git", hint: "Commit, push, pull, ramas" },
    { label: "Orquestador de IA", icon: "workflow", value: "orch", hint: "Varias IA en paralelo" },
    ...(session.project ? [{ label: "Estadísticas del proyecto", icon: "chart", value: "stats", hint: "Lenguajes, líneas y TODO" }] : []),
    { label: document.body.classList.contains("zen") ? "Salir de pantalla completa" : "Pantalla completa", icon: document.body.classList.contains("zen") ? "minimize" : "maximize", value: "zen" },
    { label: settings.wordWrap ? "Desactivar ajuste de línea" : "Activar ajuste de línea", icon: "wrap", value: "wrap" },
    { label: "Ajustes", icon: "settings", value: "settings" }
  ];
  const act = await sheet({ title: path ? basename(path) : "Aurelius IDE", subtitle: path ? dirname(path) : "", items, rawTitle: Boolean(path) });
  switch (act) {
    case "find": editor.focus(); editor.run("find"); break;
    case "goto": gotoLine(); break;
    case "symbol": palette.open("@"); break;
    case "format": formatCurrent(); break;
    case "history": history.showHistory(); break;
    case "unsaved": history.showUnsaved(); break;
    case "lock": toggleLock(); break;
    case "tools": showView("tools"); break;
    case "git": showView("git"); break;
    case "zen": setZen(!document.body.classList.contains("zen")); break;
    case "ask": showView("ai", { focus: true }); break;
    case "voice": voice.openPanel(); break;
    case "orch": showView("orch"); break;
    case "bookmarks": insights.bookmarkMenu(openAt); break;
    case "lines": insights.linesMenu(); break;
    case "stats": projectStats(); break;
    case "save": editor.save(); break;
    case "close-others": editor.closeAll(path); break;
    case "commands": palette.open(">"); break;
    case "wrap": setSetting("wordWrap", !settings.wordWrap); break;
    case "settings": showView("settings"); break;
    default: break;
  }
}

async function tabMenu(path) {
  const act = await sheet({
    title: basename(path),
    subtitle: dirname(path),
    rawTitle: true,
    items: [
      { label: "Cerrar", icon: "x", value: "close" },
      { label: "Cerrar las demás", icon: "x", value: "others" },
      { label: "Cerrar las de la derecha", icon: "right", value: "right" },
      { label: "Cerrar todas", icon: "x", value: "all" },
      "-",
      { label: explorer.isFavorite(path) ? "Quitar de favoritos" : "Añadir a favoritos", icon: "star", value: "fav" },
      { label: "Mostrar en el explorador", icon: "tree", value: "reveal" },
      { label: "Copiar ruta", icon: "link", value: "copy" }
    ]
  });
  if (act === "close") closeTab(path);
  else if (act === "others") editor.closeAll(path);
  else if (act === "right") editor.closeRight(path);
  else if (act === "all") { for (const p of editor.openPaths()) await closeTab(p); }
  else if (act === "fav") { explorer.toggleFavorite(path); explorer.markActive(); }
  else if (act === "reveal") { await explorer.reveal(path); openDrawer(); }
  else if (act === "copy") { await call("clipboard.set", { text: path }); toast(i18n.t("Ruta copiada")); }
}

async function reopenTab() {
  const p = await editor.reopenClosed();
  if (p) showView("editor");
  else toast(i18n.t("No hay pestañas cerradas recientes"));
}

async function aiOnSelection() {
  const sel = editor.selection();
  if (!sel) return;
  const SKILLS = [
    ["Explicar", "book", "Explica este código paso a paso: propósito, flujo y puntos delicados."],
    ["Corregir", "bug", "Encuentra y corrige los errores de este código. Devuelve el código corregido completo y una lista breve de cambios."],
    ["Refactorizar", "wand", "Refactoriza este código para que sea más legible y mantenible sin cambiar su comportamiento. Devuelve el código completo."],
    ["Documentar", "file-text", "Documenta este código con comentarios idiomáticos (JSDoc, docstrings…) sin cambiar la lógica. Devuelve el archivo completo."],
    ["Tests", "flask", "Escribe tests unitarios para este código (caso feliz, bordes y errores) con el framework más adecuado."]
  ];
  const pick = await sheet({ title: i18n.t("IA sobre la selección"), items: SKILLS.map(([label, ic, prompt]) => ({ label, icon: ic, value: { label, prompt } })) });
  if (!pick) return;
  showView("ai");
  ai.ask(i18n.t(pick.prompt), { forceContext: true, label: i18n.t(pick.label) });
}

async function pickLanguage() {
  const code = await sheet({
    title: i18n.t("Idioma de la interfaz"),
    items: i18n.LANGS.map((l) => ({ label: l.name, value: l.code, icon: "globe", active: l.code === i18n.current() }))
  });
  if (code && code !== i18n.current()) i18n.setLanguage(code);
}

async function formatCurrent() {
  const path = editor.active();
  if (!path) return;
  if (!canFormat(path)) return toast("No hay formateador para este tipo de archivo");
  const before = editor.textOf(path) ?? "";
  try {
    const t0 = performance.now();
    const after = await format(path, before);
    if (after === before) return toast("Ya estaba formateado ✓");
    editor.applyText(path, after);
    toast(`Formateado en ${Math.round(performance.now() - t0)} ms · deshacer con ↶`);
  } catch (err) {
    const msg = String(err.message || err).split("\n")[0];
    toast(`No se pudo formatear: ${msg}`, { kind: "error", ms: 4000 });
  }
}

function toggleLock() {
  editor.setLocked(!editor.isLocked());
  toast(editor.isLocked() ? "Modo lectura: desplázate sin teclado" : "Edición activada", { ms: 1400 });
}

function setZen(on) {
  document.body.classList.toggle("zen", on);
  if (isNative) call("app.fullscreen", { on }).catch(() => {});
  requestAnimationFrame(() => editor.getView()?.requestMeasure());
}

async function gotoLine() {
  if (!editor.active()) return;
  const v = await prompt("Ir a línea", "", { placeholder: `1 – ${editor.lineCount()}` });
  const n = parseInt(v, 10);
  if (Number.isFinite(n)) { showView("editor"); editor.goTo(n); editor.focus(); }
}

/* ------------------------------------------------------------------ */
/* Ajustes                                                             */
/* ------------------------------------------------------------------ */

function renderSettings() {
  const el = $('.view[data-view="settings"]');
  const sw = (key, label, hint = "") => `
    <label class="set-row">
      <span><b>${label}</b>${hint ? `<small>${hint}</small>` : ""}</span>
      <input type="checkbox" class="switch" data-set="${key}" ${settings[key] ? "checked" : ""} />
    </label>`;
  const nfo = info();
  el.innerHTML = `
    <div class="settings">
      <h3>Idioma</h3>
      <div class="set-card">
        <button class="set-row link" data-set-act="lang"><span><b>Idioma de la interfaz</b><small data-no-i18n>${esc(i18n.info().name)}</small></span>${icon("chevron-right", 18)}</button>
      </div>

      <h3>Apariencia</h3>
      <div class="set-card">
        <div class="set-row col">
          <b>Tema</b>
          <div class="seg">${Object.entries(THEMES).map(([id, th]) => `<button data-theme-pick="${id}" class="${settings.theme === id ? "on" : ""}"><i style="background:${th.bg}"></i>${th.label}</button>`).join("")}</div>
        </div>
        <div class="set-row col">
          <b>Color de acento</b>
          <div class="swatches">${ACCENTS.map((c) => `<button data-accent="${c}" class="${settings.accent === c ? "on" : ""}" style="--c:${c}" aria-label="${c}"></button>`).join("")}</div>
        </div>
      </div>

      <h3>Editor</h3>
      <div class="set-card">
        <div class="set-row">
          <span><b>Tamaño de letra</b><small>También puedes pellizcar el editor</small></span>
          <div class="stepper"><button data-step="fontSize:-1">−</button><output>${settings.fontSize}px</output><button data-step="fontSize:1">+</button></div>
        </div>
        <div class="set-row">
          <span><b>Interlineado</b></span>
          <div class="stepper"><button data-step="lineHeight:-0.05">−</button><output>${settings.lineHeight.toFixed(2)}</output><button data-step="lineHeight:0.05">+</button></div>
        </div>
        <div class="set-row">
          <span><b>Tamaño de tabulación</b></span>
          <div class="seg small">${[2, 4, 8].map((n) => `<button data-tab="${n}" class="${settings.tabSize === n ? "on" : ""}">${n}</button>`).join("")}</div>
        </div>
        ${sw("wordWrap", "Ajuste de línea", "Las líneas largas se parten en pantalla")}
        ${sw("lineNumbers", "Números de línea")}
        ${sw("autocomplete", "Autocompletado")}
        ${sw("bracketClose", "Cerrar paréntesis y comillas")}
      </div>

      <h3>Comportamiento</h3>
      <div class="set-card">
        ${sw("autosave", "Guardado automático", "Guarda al dejar de escribir")}
        ${sw("keybar", "Barra de teclas extra", "Tab, flechas y símbolos sobre el teclado")}
        ${sw("haptics", "Vibración al pulsar teclas")}
        ${sw("keepAwake", "Mantener la pantalla encendida", "Mientras Aurelius está abierto")}
        ${sw("formatOnSave", "Formatear al guardar con Ctrl+S", "Con Prettier, en los lenguajes compatibles")}
      </div>

      <h3>Asistente de IA</h3>
      <div class="set-card">
        <button class="set-row link" data-set-act="ai-provider"><span><b>Proveedor y modelo</b><small>${esc(ai.providerSummary())}</small></span>${icon("chevron-right", 18)}</button>
        <button class="set-row link" data-set-act="ai-key"><span><b>Clave de API, URL y modelo</b><small>Se guardan solo en este dispositivo</small></span>${icon("chevron-right", 18)}</button>
      </div>

      <h3>Copia de seguridad</h3>
      <div class="set-card">
        <button class="set-row link" data-set-act="export"><span><b>Exportar configuración</b><small>Ajustes, idioma, IA, Git y más en un archivo .json</small></span>${icon("download", 18)}</button>
        <button class="set-row link" data-set-act="import"><span><b>Importar configuración</b><small>Restaura un archivo exportado en este u otro dispositivo</small></span>${icon("upload", 18)}</button>
      </div>

      <h3>Datos</h3>
      <div class="set-card">
        <button class="set-row link" data-set-act="reset"><span><b>Restablecer ajustes</b><small>No borra tus proyectos</small></span>${icon("reload", 18)}</button>
      </div>

      <p class="about">Aurelius IDE ${esc(nfo.version || "")} · ${esc(nfo.device || "navegador")}${nfo.api ? ` · Android API ${nfo.api}` : ""}<br/>Tus proyectos se guardan en el almacenamiento privado de la app.</p>
    </div>`;
}

function wireSettings() {
  const el = $('.view[data-view="settings"]');
  el.addEventListener("change", (e) => {
    const key = e.target.dataset.set;
    if (key) setSetting(key, e.target.checked);
  });
  el.addEventListener("click", async (e) => {
    const t = e.target.closest("button");
    if (!t) return;
    if (t.dataset.themePick) { setSetting("theme", t.dataset.themePick); renderSettings(); }
    else if (t.dataset.accent) { setSetting("accent", t.dataset.accent); renderSettings(); }
    else if (t.dataset.tab) { setSetting("tabSize", Number(t.dataset.tab)); renderSettings(); }
    else if (t.dataset.step) {
      const [key, d] = t.dataset.step.split(":");
      const lim = key === "fontSize" ? [9, 30] : [1.2, 2.2];
      const v = Math.round(Math.max(lim[0], Math.min(lim[1], settings[key] + Number(d))) * 100) / 100;
      setSetting(key, v);
      renderSettings();
    } else if (t.dataset.setAct === "ai-provider") { await ai.providerMenu(); renderSettings(); }
    else if (t.dataset.setAct === "ai-key") { await ai.editProvider(); renderSettings(); }
    else if (t.dataset.setAct === "lang") pickLanguage();
    else if (t.dataset.setAct === "export") backup.exportConfig();
    else if (t.dataset.setAct === "import") backup.importConfig();
    else if (t.dataset.setAct === "reset") {
      if (!await confirm("Restablecer ajustes", "Se volverá a la configuración por defecto.")) return;
      for (const [k, v] of Object.entries(DEFAULT_SETTINGS)) setSetting(k, v);
      renderSettings();
    }
  });
}

/* ------------------------------------------------------------------ */
/* Teclado en pantalla                                                 */
/* ------------------------------------------------------------------ */

let baseHeight = window.innerHeight;
function setKeyboard(open) {
  keyboardOpen = open;
  document.body.classList.toggle("kb-open", open);
  updateKeybar();
}

function updateKeybar() {
  const editorFocused = editor.getView()?.hasFocus;
  const selected = (editor.cursorInfo()?.selected || 0) > 0;
  document.body.classList.toggle("has-selection", selected && editorFocused);
  document.body.classList.toggle("show-keybar", Boolean(settings.keybar && editorFocused && currentView === "editor" && (keyboardOpen || selected)));
}

function watchKeyboard() {
  on("insets", (ev) => setKeyboard(Boolean(ev.keyboard)));
  window.addEventListener("resize", () => {
    const h = window.innerHeight;
    if (h > baseHeight) baseHeight = h;
    // Respaldo para Android < 11 (sin eventos de insets): el WebView se encoge con el teclado.
    if (Math.abs(window.innerWidth - (window.__lastW || window.innerWidth)) > 80) baseHeight = h;
    window.__lastW = window.innerWidth;
    setKeyboard(h < baseHeight * 0.78);
  });
}

/* ------------------------------------------------------------------ */
/* Comandos                                                            */
/* ------------------------------------------------------------------ */

function registerCommands() {
  const hasDoc = () => Boolean(editor.active());
  palette.setCommands([
    { label: "Guardar", icon: "save", run: () => editor.save(), when: hasDoc, hint: "Ctrl+S" },
    { label: "Guardar todo", icon: "save", run: () => editor.saveAll().then(() => toast("Todo guardado")) },
    { label: "Formatear documento", icon: "format", run: formatCurrent, when: () => hasDoc() && canFormat(editor.active()), hint: "Shift+Alt+F" },
    { label: "Ir a símbolo", icon: "braces", run: () => palette.open("@"), when: hasDoc, hint: "Ctrl+Shift+O" },
    { label: "Insertar snippet", icon: "zap", run: () => palette.open("/"), when: hasDoc, keywords: "snippet fragmento plantilla" },
    { label: "Reabrir pestaña cerrada", icon: "history", run: reopenTab, hint: "Ctrl+Shift+T" },
    { label: "Pestaña siguiente", icon: "right", run: () => editor.cycle(1), when: hasDoc, hint: "Ctrl+Tab" },
    { label: "Pestaña anterior", icon: "left", run: () => editor.cycle(-1), when: hasDoc, hint: "Ctrl+Shift+Tab" },
    { label: "Añadir a favoritos", icon: "star", run: () => explorer.toggleFavorite(editor.active()), when: () => hasDoc() && !explorer.isFavorite(editor.active()) },
    { label: "IA sobre la selección", icon: "sparkles", run: aiOnSelection, when: () => Boolean(editor.selection()) },
    { label: "Historial local del archivo", icon: "history", run: () => history.showHistory(), when: hasDoc },
    { label: "Ver cambios sin guardar", icon: "diff", run: () => history.showUnsaved(), when: hasDoc },
    { label: "Modo lectura (sin teclado)", icon: "lock", run: toggleLock, when: hasDoc },
    { label: "Pantalla completa", icon: "maximize", run: () => setZen(!document.body.classList.contains("zen")) },
    { label: "Inicio", icon: "home", run: () => showView("home") },
    { label: "Herramientas", icon: "wrench", run: () => showView("tools") },
    { label: "Git: cambios y commit", icon: "branch", run: () => showView("git") },
    { label: "Git: clonar repositorio", icon: "download", run: () => gitView.cloneRepo() },
    ...tools.list().map((t) => ({ label: `Herramienta: ${t.name}`, icon: t.icon, keywords: t.desc, run: () => { showView("tools"); tools.open(t.id); } })),
    { label: "Nuevo archivo", icon: "file-plus", run: () => explorer.newFile(session.project) },
    { label: "Nueva carpeta", icon: "folder-plus", run: () => explorer.newFolder(session.project) },
    { label: "Nuevo proyecto", icon: "plus", run: () => explorer.newProject() },
    { label: "Cerrar pestaña", icon: "x", run: () => closeTab(editor.active()), when: hasDoc },
    { label: "Cerrar las demás pestañas", icon: "x", run: () => editor.closeAll(editor.active()), when: hasDoc },
    { label: "Buscar en el archivo", icon: "search", run: () => { showView("editor"); editor.focus(); editor.run("find"); }, when: hasDoc },
    { label: "Buscar en el proyecto", icon: "search", run: () => showView("search", { focus: true }) },
    { label: "Ir a línea", icon: "hash", run: gotoLine, when: hasDoc },
    { label: "Ejecutar / vista previa", icon: "play", run: runCurrent, when: hasDoc },
    { label: "Terminal", icon: "terminal", run: () => showView("terminal", { focus: true }) },
    { label: "Asistente de IA", icon: "sparkles", run: () => showView("ai", { focus: true }) },
    { label: "IA: elegir proveedor", icon: "bot", run: () => ai.providerMenu() },
    { label: "Orquestador de IA", icon: "workflow", keywords: "agentes agents multi orchestrator", run: () => showView("orch") },
    { label: "Orquestador: detener misión", icon: "stop", run: () => orch.stop(), when: () => orch.isRunning() },
    { label: "Marcador: poner o quitar", icon: "bookmark", keywords: "bookmark marcar", run: insights.toggleBookmark, when: hasDoc, hint: "Ctrl+F2" },
    { label: "Marcador siguiente", icon: "down", keywords: "bookmark next", run: () => insights.nextBookmark(1), when: hasDoc, hint: "F2" },
    { label: "Marcador anterior", icon: "up", keywords: "bookmark previous", run: () => insights.nextBookmark(-1), when: hasDoc, hint: "Shift+F2" },
    { label: "Marcadores: ver todos", icon: "bookmark", keywords: "bookmarks lista", run: () => insights.bookmarkMenu(openAt) },
    ...insights.LINE_OP_ITEMS.map((x) => ({ label: x.label, icon: x.icon, keywords: "lines líneas sort", run: () => insights.lineOp(x.op), when: hasDoc })),
    { label: "Buscar TODO y FIXME", icon: "todo", keywords: "todo fixme hack pendientes", run: searchTodos },
    { label: "Estadísticas del proyecto", icon: "chart", keywords: "stats estadísticas lenguajes líneas", run: projectStats, when: () => Boolean(session.project) },
    { label: "Voz: comandos", icon: "mic", keywords: "voice voz hablar dictar", run: () => voice.openPanel({ mode: "command" }) },
    { label: "Voz: dictado", icon: "type", keywords: "voice dictation dictar", run: () => voice.openPanel({ mode: "dictate" }), when: hasDoc },
    { label: "Voz: editar con IA", icon: "sparkles", keywords: "voice ai voz", run: () => voice.openPanel({ mode: "ai" }), when: hasDoc },
    { label: "Alternar ajuste de línea", icon: "wrap", run: () => setSetting("wordWrap", !settings.wordWrap) },
    { label: "Alternar números de línea", icon: "list", run: () => setSetting("lineNumbers", !settings.lineNumbers) },
    { label: "Aumentar tamaño de letra", icon: "type", run: () => setSetting("fontSize", Math.min(30, settings.fontSize + 1)) },
    { label: "Reducir tamaño de letra", icon: "type", run: () => setSetting("fontSize", Math.max(9, settings.fontSize - 1)) },
    ...Object.entries(THEMES).map(([id, th]) => ({ label: `Tema: ${th.label}`, icon: th.light ? "sun" : "moon", run: () => setSetting("theme", id) })),
    { label: "Comentar / descomentar", icon: "hash", run: () => editor.run("toggleComment"), when: hasDoc },
    { label: "Duplicar línea", icon: "copy", run: () => editor.run("copyLineDown"), when: hasDoc },
    { label: "Borrar línea", icon: "trash", run: () => editor.run("deleteLine"), when: hasDoc },
    { label: "Mover línea arriba", icon: "up", run: () => editor.run("moveLineUp"), when: hasDoc },
    { label: "Mover línea abajo", icon: "down", run: () => editor.run("moveLineDown"), when: hasDoc },
    { label: "Seleccionar todo", icon: "select", run: () => editor.run("selectAll"), when: hasDoc },
    { label: "Ampliar selección", icon: "select", run: () => editor.run("selectParentSyntax"), when: hasDoc },
    { label: "Actualizar explorador", icon: "refresh", run: () => explorer.refresh() },
    { label: "Ajustes", icon: "settings", run: () => showView("settings") },
    { label: "Idioma de la interfaz", icon: "globe", keywords: "language idioma langue sprache lingua", run: pickLanguage },
    { label: "Exportar configuración", icon: "download", keywords: "backup export", run: () => backup.exportConfig() },
    { label: "Importar configuración", icon: "upload", keywords: "backup import restore", run: () => backup.importConfig() }
  ]);
  palette.setFilesProvider(() => explorer.allFiles());
}

/* ------------------------------------------------------------------ */
/* Primer arranque y archivos recibidos                                */
/* ------------------------------------------------------------------ */

/** Nombre de carpeta del proyecto de bienvenida en el idioma actual (sin caracteres no válidos). */
function welcomeName() {
  return i18n.t(WELCOME_PROJECT).replace(/[\\/:*?"<>|]/g, "-").trim() || WELCOME_PROJECT;
}

async function firstRun() {
  const projects = await explorer.loadProjects();
  if (projects.length) {
    if (!session.project || !projects.includes(session.project)) session.project = projects[0];
    return false;
  }
  const name = welcomeName();
  for (const [rel, text] of Object.entries(WELCOME_FILES)) {
    await fs.write(joinPath(name, rel), rel === "README.md" && i18n.current() !== "es" ? WELCOME_README_EN : text);
  }
  session.project = name;
  session.tabs = [];
  saveSession(true);
  return true;
}

async function receive(payload) {
  if (!payload?.name) return;
  const dir = "Recibidos";
  const path = joinPath(dir, payload.name);
  await fs.write(path, payload.text ?? "");
  if (session.project !== dir) await explorer.setProject(dir);
  else await explorer.refresh();
  await openFile(path);
  toast(`Abierto ${payload.name}`);
}

/* ------------------------------------------------------------------ */
/* Arranque                                                            */
/* ------------------------------------------------------------------ */

async function boot() {
  await i18n.init();
  shell();
  applyTheme();
  onSettings((key) => {
    if (key === "theme" || key === "accent") applyTheme();
    if (key === "autosave") updateChrome();
    if (key === "keybar") updateKeybar();
    if (key === "keepAwake" && isNative) call("app.keepAwake", { on: settings.keepAwake }).catch(() => {});
  });

  editor.init($("#editor-host"));
  explorer.init($("#drawer"));
  search.init($('.view[data-view="search"]'));
  terminal.init($('.view[data-view="terminal"]'));
  ai.init($('.view[data-view="ai"]'));
  preview.init($('.view[data-view="preview"]'));
  home.init($('.view[data-view="home"]'));
  tools.init($('.view[data-view="tools"]'));
  gitView.init($('.view[data-view="git"]'));
  history.init();
  keybar.init($("#keybar"));
  wireSettings();
  registerCommands();
  watchKeyboard();

  // Eventos del editor
  editor.events.addEventListener("tabs", renderTabs);
  editor.events.addEventListener("active", () => { renderTabs(); explorer.markActive(); if (!editor.active()) renderEmpty(); });
  editor.events.addEventListener("dirty", () => { renderTabs(); explorer.markActive(); });
  // La barra de estado se actualiza como mucho una vez por fotograma (escribir no se frena).
  let statusFrame = 0;
  editor.events.addEventListener("cursor", () => {
    if (!statusFrame) statusFrame = requestAnimationFrame(() => { statusFrame = 0; updateStatus(); updateKeybar(); });
  });
  editor.events.addEventListener("focus", updateKeybar);
  editor.events.addEventListener("lock", updateChrome);
  editor.events.addEventListener("save-request", saveWithFormat);
  document.addEventListener("aurelius:home", (e) => homeAction(e.detail.action, e.detail.value));
  document.addEventListener("aurelius:haptic", () => { if (settings.haptics) haptic(); });
  document.addEventListener("aurelius:ai-selection", aiOnSelection);
  document.addEventListener("aurelius:tool", (e) => { showView("tools"); tools.open(e.detail.id); });
  document.addEventListener("aurelius:voice", (e) => voice.openPanel(e.detail || {}));
  document.addEventListener("aurelius:orch", (e) => { showView("orch"); if (e.detail?.goal) orchLoad().then((m) => setTimeout(() => m.prefill(e.detail.goal, { run: e.detail.run }), 50)); });
  document.addEventListener("aurelius:ai-import", (e) => { ai.importChat(e.detail.title, e.detail.text); showView("ai"); });
  $("#statusbar").addEventListener("click", (e) => { if (e.target.closest(".st-mic")) voice.openPanel(); });
  document.addEventListener("aurelius:lines", () => insights.linesMenu());
  document.addEventListener("aurelius:commit-message", async (e) => {
    showView("git");
    for (let i = 0; i < 40; i++) {
      const ta = document.querySelector(".git-msg");
      if (ta) { ta.value = e.detail || ""; ta.dispatchEvent(new Event("input", { bubbles: true })); toast("Mensaje listo para el commit"); return; }
      await new Promise((r) => setTimeout(r, 100));
    }
  });
  voice.setActions({
    todos: searchTodos,
    stats: projectStats,
    format: formatCurrent,
    run: runCurrent,
    show: (v) => showView(v),
    ask: (q) => { showView("ai"); ai.ask(q, { forceContext: true }); },
    orchestrate: (g) => { showView("orch"); orchLoad().then((m) => setTimeout(() => m.start(g), 50)); },
    newFile: async (name) => {
      if (!session.project) throw new Error(i18n.t("Abre un proyecto primero"));
      const path = joinPath(session.project, name);
      await editor.createAndOpen(path, "");
      document.dispatchEvent(new CustomEvent("aurelius:file-created", { detail: { path } }));
      showView("editor");
    },
    openFile: async (q) => {
      const files = await explorer.allFiles();
      const k = q.toLowerCase().replace(/-/g, "");
      const name = (p) => basename(p).toLowerCase();
      const hit = files.find((p) => name(p) === q.toLowerCase()) || files.find((p) => name(p).replace(/[-_ ]/g, "") === k) || files.find((p) => name(p).startsWith(q.toLowerCase())) || files.find((p) => name(p).replace(/[-_ ]/g, "").includes(k));
      if (!hit) return null;
      await openFile(hit);
      return basename(hit);
    }
  });
  explorer.events.addEventListener("favorites", () => { if (currentView === "home") home.render(); });
  onLongPress($(".tabs"), ".tab", (tab) => tabMenu(tab.dataset.path));
  pullToRefresh($('.view[data-view="home"]'), () => home.render());
  pullToRefresh($('.view[data-view="git"]'), () => gitView.render());
  // Deslizar sobre la barra de estado cambia de pestaña.
  {
    let sx = 0, sy = 0;
    const bar = $("#statusbar");
    bar.addEventListener("touchstart", (e) => { sx = e.touches[0].clientX; sy = e.touches[0].clientY; }, { passive: true });
    bar.addEventListener("touchend", (e) => {
      const dx = e.changedTouches[0].clientX - sx, dy = Math.abs(e.changedTouches[0].clientY - sy);
      if (Math.abs(dx) > 50 && dy < 40 && editor.cycle(dx < 0 ? 1 : -1)) document.dispatchEvent(new CustomEvent("aurelius:haptic"));
    }, { passive: true });
  }

  explorer.events.addEventListener("open", (e) => openFile(e.detail.path, { focus: e.detail.focus }));
  explorer.events.addEventListener("quick-open", () => palette.open());
  explorer.events.addEventListener("git", () => showView("git"));
  explorer.events.addEventListener("project", () => { renderEmpty(); terminal.notifyProjectChanged(); if (currentView === "home") home.render(); if (currentView === "git") gitView.render(); });
  search.events.addEventListener("open", (e) => openFile(e.detail.path, { line: e.detail.line, col: e.detail.col, select: e.detail.select }));
  document.addEventListener("aurelius:open", (e) => openFile(e.detail.path));
  document.addEventListener("aurelius:goto", (e) => { showView("editor"); editor.goTo(e.detail.line); editor.focus(); });
  document.addEventListener("aurelius:show-editor", () => showView("editor"));
  document.addEventListener("aurelius:file-created", () => explorer.refresh());
  document.addEventListener("aurelius:project", async (e) => { await explorer.setProject(e.detail.name); if (currentView === "git") gitView.render(); else if (currentView === "home") home.render(); });

  // Barra superior
  $(".topbar").addEventListener("click", (e) => {
    const close = e.target.closest(".tab-close");
    if (close) { closeTab(close.closest(".tab").dataset.path); return; }
    const tab = e.target.closest(".tab");
    if (tab) { openFile(tab.dataset.path); return; }
    const act = e.target.closest("[data-act]")?.dataset.act;
    if (act === "drawer") toggleDrawer();
    else if (act === "palette") palette.open();
    else if (act === "run") runCurrent();
    else if (act === "save") saveWithFormat();
    else if (act === "lock") toggleLock();
    else if (act === "more") moreMenu();
  });
  $(".bottomnav").addEventListener("click", (e) => {
    const nav = e.target.closest("[data-nav]")?.dataset.nav;
    if (!nav) return;
    showView(nav, { focus: nav === "search" });
  });
  $("#scrim").addEventListener("click", closeDrawer);
  $("#editor-empty").addEventListener("click", (e) => {
    const act = e.target.closest("[data-empty]")?.dataset.empty;
    if (act === "open") palette.open();
    if (act === "new") explorer.newFile(session.project);
    if (act === "files") openDrawer();
    const r = e.target.closest("[data-recent]");
    if (r) openFile(r.dataset.recent);
  });
  setupDrawerSwipe();

  // Atajos con teclado físico
  window.addEventListener("keydown", (e) => {
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key.toLowerCase() === "p") { e.preventDefault(); palette.open(e.shiftKey ? ">" : ""); }
    else if (mod && e.shiftKey && e.key.toLowerCase() === "f") { e.preventDefault(); showView("search", { focus: true }); }
    else if (mod && e.key === "`") { e.preventDefault(); showView("terminal", { focus: true }); }
    else if (mod && e.key.toLowerCase() === "b") { e.preventDefault(); toggleDrawer(); }
    else if (mod && e.key.toLowerCase() === "w") { e.preventDefault(); if (editor.active()) closeTab(editor.active()); }
    else if (mod && e.key.toLowerCase() === "g") { e.preventDefault(); gotoLine(); }
    else if (mod && e.shiftKey && e.key.toLowerCase() === "o") { e.preventDefault(); palette.open("@"); }
    else if (mod && e.shiftKey && e.key.toLowerCase() === "t") { e.preventDefault(); reopenTab(); }
    else if (e.ctrlKey && e.key === "Tab") { e.preventDefault(); editor.cycle(e.shiftKey ? -1 : 1); }
    else if (e.altKey && e.shiftKey && e.key.toLowerCase() === "f") { e.preventDefault(); formatCurrent(); }
    else if (mod && e.key.toLowerCase() === "s" && !e.defaultPrevented) { e.preventDefault(); saveWithFormat(); }
    else if (e.key === "F5") { e.preventDefault(); runCurrent(); }
    else if (e.key === "Escape" && !e.defaultPrevented && back()) e.preventDefault();
  });

  mql.addEventListener("change", () => { closeDrawer(); showView(currentView); });

  window.AureliusApp = {
    back,
    flush: () => { editor.saveAll(); saveSession(true); }
  };
  on("incoming", receive);
  on("toast", (msg) => toast(String(msg), { kind: "error" }));
  document.addEventListener("visibilitychange", () => { if (document.hidden) window.AureliusApp.flush(); });

  // Datos
  const created = await firstRun();
  await explorer.setProject(session.project);
  await editor.restore();
  if (created) await openFile(joinPath(welcomeName(), "README.md"));
  renderTabs();
  renderEmpty();
  const startView = ["editor", "search", "terminal", "ai", "home", "tools", "git"].includes(session.view) ? session.view : "home";
  showView(startView === "editor" && !editor.active() ? "home" : startView);
  if (settings.keepAwake && isNative) call("app.keepAwake", { on: true }).catch(() => {});
  editor.preloadLanguages(["JavaScript", "HTML", "CSS", "Markdown", "JSON", "Python", "TypeScript"]);
  // En segundo plano: vaciar la papelera antigua y precargar Git y el visor de diferencias
  // para que se abran al instante la primera vez.
  setTimeout(() => {
    const idle = window.requestIdleCallback || ((fn) => setTimeout(fn, 300));
    idle(() => purgeTrash().catch(() => {}));
    idle(() => {
      import("./git.js").catch(() => {});
      import("isomorphic-git").catch(() => {});
      import("./diff-view.js").catch(() => {});
      tools.prefetch();
    });
  }, 2500);

  performance.mark("aurelius-ready");
  $("#boot")?.classList.add("gone");
  setTimeout(() => $("#boot")?.remove(), 400);
}

async function saveWithFormat() {
  const path = editor.active();
  if (!path) return;
  if (settings.formatOnSave && canFormat(path)) {
    try {
      const before = editor.textOf(path) ?? "";
      const after = await format(path, before);
      if (after !== before) editor.applyText(path, after);
    } catch { /* se guarda igualmente sin formatear */ }
  }
  editor.save(path);
}

async function homeAction(action, value) {
  switch (action) {
    case "open": return palette.open();
    case "new-file": return explorer.newFile(session.project);
    case "files": return openDrawer();
    case "tools": tools.showGrid(); return showView("tools");
    case "git": return showView("git");
    case "tool": showView("tools"); return tools.open(value);
    case "recent": return openFile(value);
    case "project": await explorer.setProject(value); return home.render();
    case "new-project": await explorer.newProject(); return home.render();
    case "import-folder": await explorer.importFolder(); return home.render();
    case "import-zip": await explorer.importZip(); return home.render();
    case "clone": return gitView.cloneRepo();
    case "ai": return showView("ai", { focus: true });
    case "orch": return showView("orch");
    case "voice": return voice.openPanel();
    default: return null;
  }
}

function setupDrawerSwipe() {
  // Deslizar desde el borde izquierdo abre el explorador; hacia la izquierda lo cierra.
  let sx = 0, sy = 0, tracking = false, fromEdge = false;
  document.addEventListener("touchstart", (e) => {
    const t = e.touches[0];
    sx = t.clientX; sy = t.clientY;
    fromEdge = sx < 22 && !wide();
    tracking = fromEdge || drawerOpen;
  }, { passive: true });
  document.addEventListener("touchend", (e) => {
    if (!tracking) return;
    tracking = false;
    const t = e.changedTouches[0];
    const dx = t.clientX - sx, dy = Math.abs(t.clientY - sy);
    if (dy > 60) return;
    if (fromEdge && dx > 60) openDrawer();
    else if (drawerOpen && dx < -60) closeDrawer();
  }, { passive: true });
}

boot().catch((err) => {
  console.error(err);
  document.body.insertAdjacentHTML("beforeend", `<pre class="fatal">Error al iniciar: ${esc(err.stack || err.message)}</pre>`);
});
