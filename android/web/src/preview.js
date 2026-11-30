// Vista previa y ejecución: HTML en vivo (origen aislado), Markdown y JavaScript con consola.
import { locale } from "./i18n.js";
import { isNative } from "./native.js";
import * as editor from "./editor.js";
import { render as renderMd } from "./markdown.js";
import { icon } from "./icons.js";
import { $, esc, basename } from "./ui.js";

const WS_ORIGIN = "https://workspace.aurelius.invalid";
let root, frameBox, consoleEl, titleEl;
let current = null; // { path, kind }
let logs = [];

export function init(el) {
  root = el;
  root.innerHTML = `
    <div class="pv-head">
      <span class="pv-title"></span>
      <button class="icon-btn" data-act="console" title="Consola">${icon("shell")}</button>
      <button class="icon-btn" data-act="reload" title="Recargar">${icon("reload")}</button>
    </div>
    <div class="pv-frame"></div>
    <div class="pv-console hidden"><div class="pv-console-head"><span>Consola</span><button class="chip" data-act="clear">Limpiar</button></div><div class="pv-logs mono"></div></div>`;
  frameBox = $(".pv-frame", root);
  consoleEl = $(".pv-console", root);
  titleEl = $(".pv-title", root);
  root.addEventListener("click", (e) => {
    const act = e.target.closest("[data-act]")?.dataset.act;
    if (act === "reload") reload();
    if (act === "console") consoleEl.classList.toggle("hidden");
    if (act === "clear") { logs = []; renderLogs(); }
  });
  window.addEventListener("message", (e) => {
    if (!e.data || e.data.__aurelius !== "console") return;
    logs.push({ level: e.data.level, text: e.data.text });
    if (logs.length > 500) logs.shift();
    if (e.data.level === "error") consoleEl.classList.remove("hidden");
    renderLogs();
  });
  editor.events.addEventListener("saved", (e) => {
    if (current && current.kind !== "md" && root.closest(".view.active") && sameProject(e.detail.path)) reload();
  });
  // Markdown en vivo: se re-renderiza mientras escribes (sin esperar a guardar), conservando el scroll.
  let mdTimer = 0;
  editor.events.addEventListener("change", (e) => {
    if (!current || current.kind !== "md" || e.detail.path !== current.path || !root.closest(".view.active")) return;
    clearTimeout(mdTimer);
    mdTimer = setTimeout(() => {
      const art = frameBox.querySelector(".md-preview");
      if (!art) return;
      const top = frameBox.scrollTop;
      art.innerHTML = renderMd(editor.textOf(current.path) ?? "").html;
      frameBox.scrollTop = top;
    }, 180);
  });
}

function sameProject(path) {
  return current && path.split("/")[0] === current.path.split("/")[0];
}

export function kindOf(path) {
  const ext = (path.split(".").pop() || "").toLowerCase();
  if (["html", "htm"].includes(ext)) return "html";
  if (["md", "markdown"].includes(ext)) return "md";
  if (["js", "mjs"].includes(ext)) return "js";
  if (["svg", "png", "jpg", "jpeg", "gif", "webp"].includes(ext)) return "image";
  if (["sh", "bash"].includes(ext)) return "shell";
  return null;
}

export async function show(path) {
  const kind = kindOf(path);
  if (!kind || kind === "shell") return false;
  await editor.save(path, { quiet: true });
  current = { path, kind };
  logs = [];
  renderLogs();
  consoleEl.classList.toggle("hidden", kind !== "js");
  consoleEl.classList.toggle("tall", kind === "js");
  titleEl.innerHTML = `${icon(kind === "md" ? "eye" : "play", 15)} ${esc(basename(path))}`;
  reload();
  return true;
}

function consoleShim() {
  return `<script>(function(){var send=function(l,a){try{parent.postMessage({__aurelius:"console",level:l,text:Array.prototype.map.call(a,function(x){if(x instanceof Error)return x.stack||String(x);if(typeof x==="object"){try{return JSON.stringify(x,null,2)}catch(e){return String(x)}}return String(x)}).join(" ")},"*")}catch(e){}};["log","info","warn","error","debug"].forEach(function(k){var o=console[k];console[k]=function(){send(k,arguments);o&&o.apply(console,arguments)}});window.addEventListener("error",function(e){send("error",[e.message+" (línea "+e.lineno+")"])});window.addEventListener("unhandledrejection",function(e){send("error",["Promesa rechazada: "+(e.reason&&e.reason.message||e.reason)])});})();<\/script>`;
}

async function reload() {
  if (!current) {
    frameBox.innerHTML = `<div class="pv-empty">${icon("play", 28)}<p>Abre un archivo HTML, Markdown o JavaScript y pulsa ▶ para verlo aquí.</p></div>`;
    return;
  }
  const { path, kind } = current;
  const text = editor.textOf(path) ?? "";
  if (kind === "md") {
    frameBox.innerHTML = `<article class="md md-preview">${renderMd(text).html}</article>`;
    return;
  }
  const frame = document.createElement("iframe");
  frame.className = "pv-iframe";
  frame.setAttribute("allow", "clipboard-write");
  if (kind === "html" && isNative) {
    // Servido desde un origen aparte: rutas relativas (css, js, imágenes) funcionan y
    // el código del proyecto no puede leer el almacenamiento de la app. Sin
    // allow-top-navigation: la página no puede sacar al usuario de Aurelius.
    frame.setAttribute("sandbox", "allow-scripts allow-same-origin allow-forms allow-modals allow-popups allow-downloads");
    frame.src = `${WS_ORIGIN}/${path.split("/").map(encodeURIComponent).join("/")}?t=${Date.now()}`;
  } else if (kind === "image" && isNative) {
    frame.src = `${WS_ORIGIN}/${path.split("/").map(encodeURIComponent).join("/")}?t=${Date.now()}`;
  } else if (kind === "html") {
    frame.setAttribute("sandbox", "allow-scripts allow-modals allow-forms allow-popups");
    frame.srcdoc = consoleShim() + text;
  } else if (kind === "js") {
    frame.setAttribute("sandbox", "allow-scripts allow-modals");
    const isModule = /^\s*(import|export)\s/m.test(text) || path.endsWith(".mjs");
    frame.srcdoc = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{font:14px system-ui;color:#ccc;background:#111;margin:12px}</style>${consoleShim()}<script${isModule ? ' type="module"' : ""}>\n${text.replace(/<\/script/gi, "<\\/script")}\n<\/script>`;
    logs.push({ level: "info", text: `▶ ${basename(path)} — ${new Date().toLocaleTimeString(locale())}` });
    renderLogs();
  } else {
    frameBox.innerHTML = `<div class="pv-empty"><p>Vista previa no disponible.</p></div>`;
    return;
  }
  frameBox.replaceChildren(frame);
}

function renderLogs() {
  const box = $(".pv-logs", root);
  if (!box) return;
  box.innerHTML = logs.length
    ? logs.map((l) => `<div class="log log-${esc(l.level)}">${esc(l.text)}</div>`).join("")
    : `<div class="log log-muted">Sin salida.</div>`;
  box.scrollTop = box.scrollHeight;
}

export function hasContent() {
  return Boolean(current);
}

