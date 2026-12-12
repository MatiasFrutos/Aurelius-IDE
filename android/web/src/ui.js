// Piezas de interfaz reutilizables: avisos, hojas de acciones y diálogos.
import { icon } from "./icons.js";
import { timeAgo as i18nTimeAgo } from "./i18n.js";

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

export function esc(text) {
  return String(text ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

export function basename(path) {
  return String(path || "").split("/").filter(Boolean).pop() || "";
}

export function dirname(path) {
  const parts = String(path || "").split("/").filter(Boolean);
  parts.pop();
  return parts.join("/");
}

export function joinPath(...parts) {
  return parts.filter((p) => p !== undefined && p !== null && p !== "").join("/").replace(/\/+/g, "/").replace(/^\/|\/$/g, "");
}

/* ------------------------------------------------------------------ */
/* Avisos                                                              */
/* ------------------------------------------------------------------ */

let toastHost;
export function toast(message, { kind = "info", ms = 2200, action } = {}) {
  if (!toastHost) {
    toastHost = document.createElement("div");
    toastHost.className = "toasts";
    document.body.appendChild(toastHost);
  }
  const el = document.createElement("div");
  el.className = `toast toast-${kind}`;
  const ic = { error: "info", warn: "info", info: action ? "history" : "check" }[kind] || "check";
  el.innerHTML = `<span class="toast-ic">${icon(ic, 16)}</span><span class="toast-msg">${esc(message)}</span>${action ? `<button class="toast-action">${esc(action.label)}</button>` : ""}`;
  toastHost.appendChild(el);
  requestAnimationFrame(() => el.classList.add("in"));
  const close = () => {
    el.classList.remove("in");
    setTimeout(() => el.remove(), 220);
  };
  if (action) el.querySelector(".toast-action").onclick = () => { action.run(); close(); };
  setTimeout(close, action ? Math.max(ms, 4000) : ms);
}

/* ------------------------------------------------------------------ */
/* Capas modales con historial (el botón Atrás las cierra)             */
/* ------------------------------------------------------------------ */

const layers = [];

export function pushLayer(close) {
  layers.push(close);
  return () => {
    const i = layers.indexOf(close);
    if (i >= 0) layers.splice(i, 1);
  };
}

/** Cierra la capa superior; devuelve true si había alguna. */
export function popLayer() {
  const close = layers.pop();
  if (!close) return false;
  close();
  return true;
}

function overlay(className) {
  const root = document.createElement("div");
  root.className = `overlay ${className}`;
  root.innerHTML = `<div class="overlay-scrim"></div>`;
  document.body.appendChild(root);
  requestAnimationFrame(() => root.classList.add("open"));
  return root;
}

function closeOverlay(root) {
  root.classList.remove("open");
  setTimeout(() => root.remove(), 200);
}

/**
 * Hoja de acciones inferior. items: [{label, icon, value, danger, hint}] o "-" para separador.
 * Resuelve con el value elegido o null.
 */
export function sheet({ title, items, subtitle, rawTitle = false }) {
  return new Promise((resolve) => {
    const root = overlay("sheet-overlay");
    const panel = document.createElement("div");
    panel.className = "sheet";
    panel.innerHTML = `
      <div class="sheet-grip"></div>
      ${title ? `<div class="sheet-title"${rawTitle ? " data-no-i18n" : ""}>${esc(title)}${subtitle ? `<small>${esc(subtitle)}</small>` : ""}</div>` : ""}
      <div class="sheet-items">
        ${items.map((it, i) => it === "-" ? `<div class="sheet-sep"></div>` : `
          <button class="sheet-item ${it.danger ? "danger" : ""} ${it.active ? "active" : ""}" data-i="${i}" ${it.disabled ? "disabled" : ""}>
            ${it.icon ? icon(it.icon, 19) : ""}
            <span class="sheet-label"${it.raw ? " data-no-i18n" : ""}>${esc(it.label)}${it.hint ? `<small>${esc(it.hint)}</small>` : ""}</span>
            ${it.active ? icon("check", 17) : ""}
          </button>`).join("")}
      </div>`;
    root.appendChild(panel);
    let done = false;
    const finish = (value) => {
      if (done) return;
      done = true;
      unlayer();
      closeOverlay(root);
      resolve(value);
    };
    const unlayer = pushLayer(() => finish(null));
    root.querySelector(".overlay-scrim").onclick = () => finish(null);
    panel.addEventListener("click", (e) => {
      const btn = e.target.closest(".sheet-item");
      if (!btn) return;
      const it = items[Number(btn.dataset.i)];
      finish(it.value !== undefined ? it.value : it.label);
    });
    swipeToClose(panel, () => finish(null));
  });
}

/**
 * Hoja inferior con contenido propio (HTML). Devuelve {body, close, closed}.
 * closed es una promesa que se resuelve al cerrar.
 */
export function panel({ title, subtitle = "", html = "", className = "", rawTitle = false }) {
  const root = overlay("sheet-overlay");
  const el = document.createElement("div");
  el.className = `sheet sheet-panel ${className}`;
  el.innerHTML = `
    <div class="sheet-grip"></div>
    ${title ? `<div class="sheet-title"${rawTitle ? " data-no-i18n" : ""}>${esc(title)}${subtitle ? `<small>${esc(subtitle)}</small>` : ""}</div>` : ""}
    <div class="sheet-body">${html}</div>`;
  root.appendChild(el);
  let done = false, resolveClosed;
  const closed = new Promise((r) => { resolveClosed = r; });
  const close = () => {
    if (done) return;
    done = true;
    unlayer();
    closeOverlay(root);
    resolveClosed();
  };
  const unlayer = pushLayer(close);
  root.querySelector(".overlay-scrim").onclick = close;
  swipeToClose(el, close);
  return { body: el.querySelector(".sheet-body"), el, close, closed };
}

function swipeToClose(panel, close) {
  let startY = 0, dy = 0, dragging = false;
  const grip = panel.querySelector(".sheet-grip") || panel;
  const zone = panel.querySelector(".sheet-title") || grip;
  for (const el of new Set([grip, zone])) {
    el.addEventListener("touchstart", (e) => { startY = e.touches[0].clientY; dy = 0; dragging = true; panel.style.transition = "none"; }, { passive: true });
  }
  window.addEventListener("touchmove", (e) => {
    if (!dragging) return;
    dy = Math.max(0, e.touches[0].clientY - startY);
    panel.style.transform = `translateY(${dy}px)`;
  }, { passive: true });
  window.addEventListener("touchend", () => {
    if (!dragging) return;
    dragging = false;
    panel.style.transition = "";
    panel.style.transform = "";
    if (dy > 90) close();
  });
}

/** Diálogo con campos. fields: [{name, label, value, placeholder, type, options}] */
export function dialog({ title, message, fields = [], ok = "Aceptar", cancel = "Cancelar", danger = false }) {
  return new Promise((resolve) => {
    const root = overlay("dialog-overlay");
    const box = document.createElement("form");
    box.className = "dialog";
    box.autocomplete = "off";
    box.innerHTML = `
      ${title ? `<h3>${esc(title)}</h3>` : ""}
      ${message ? `<p>${esc(message)}</p>` : ""}
      ${fields.map((f) => f.type === "checkbox" ? `
        <label class="check-field">
          <input type="checkbox" name="${f.name}" ${f.value ? "checked" : ""} ${f.disabled ? "disabled" : ""} />
          <span>${esc(f.label)}${f.help ? `<small>${esc(f.help)}</small>` : ""}</span>
        </label>` : `
        <label class="field">
          ${f.label ? `<span>${esc(f.label)}</span>` : ""}
          ${f.type === "select"
            ? `<select name="${f.name}">${f.options.map((o) => `<option value="${esc(o.value)}" ${o.value === f.value ? "selected" : ""}>${esc(o.label)}</option>`).join("")}</select>`
            : f.type === "textarea"
              ? `<textarea name="${f.name}" rows="${f.rows || 4}" placeholder="${esc(f.placeholder || "")}" spellcheck="false">${esc(f.value || "")}</textarea>`
              : `<input name="${f.name}" type="${f.type || "text"}" value="${esc(f.value ?? "")}" placeholder="${esc(f.placeholder || "")}" autocapitalize="off" autocorrect="off" spellcheck="false" />`}
          ${f.help ? `<small>${esc(f.help)}</small>` : ""}
        </label>`).join("")}
      <div class="dialog-actions">
        ${cancel ? `<button type="button" class="btn ghost" data-act="cancel">${esc(cancel)}</button>` : ""}
        <button type="submit" class="btn ${danger ? "danger" : "primary"}">${esc(ok)}</button>
      </div>`;
    root.appendChild(box);
    let done = false;
    const finish = (value) => {
      if (done) return;
      done = true;
      unlayer();
      closeOverlay(root);
      resolve(value);
    };
    const unlayer = pushLayer(() => finish(null));
    root.querySelector(".overlay-scrim").onclick = () => finish(null);
    box.querySelector('[data-act="cancel"]')?.addEventListener("click", () => finish(null));
    box.onsubmit = (e) => {
      e.preventDefault();
      const data = {};
      for (const f of fields) data[f.name] = f.type === "checkbox" ? box.elements[f.name].checked : box.elements[f.name].value;
      finish(fields.length ? data : true);
    };
    const first = box.querySelector("input:not([type=checkbox]), textarea");
    if (first) {
      first.focus();
      if (first.select && first.value) {
        const dot = first.value.lastIndexOf(".");
        if (dot > 0 && first.type === "text") first.setSelectionRange(0, dot);
        else first.select();
      }
    }
  });
}

export async function prompt(title, value = "", { placeholder = "", ok = "Aceptar", help } = {}) {
  const res = await dialog({ title, fields: [{ name: "v", value, placeholder, help }], ok });
  return res ? res.v.trim() : null;
}

export async function confirm(title, message, { ok = "Aceptar", danger = false } = {}) {
  return Boolean(await dialog({ title, message, ok, danger }));
}

/** Pulsación larga (además del evento contextmenu de Android). */
export function onLongPress(el, selector, handler) {
  let timer = 0, startX = 0, startY = 0, target = null, last = 0;
  const fire = (t, e) => {
    if (Date.now() - last < 800) return;
    last = Date.now();
    try { navigator.vibrate?.(10); } catch { /* sin vibración */ }
    window.AureliusNative && document.dispatchEvent(new CustomEvent("aurelius:haptic"));
    handler(t, e);
  };
  el.addEventListener("touchstart", (e) => {
    target = e.target.closest(selector);
    if (!target) return;
    startX = e.touches[0].clientX;
    startY = e.touches[0].clientY;
    timer = setTimeout(() => { fire(target, e); target = null; }, 480);
  }, { passive: true });
  const cancel = () => clearTimeout(timer);
  el.addEventListener("touchmove", (e) => {
    if (Math.abs(e.touches[0].clientX - startX) > 10 || Math.abs(e.touches[0].clientY - startY) > 10) cancel();
  }, { passive: true });
  el.addEventListener("touchend", cancel);
  el.addEventListener("contextmenu", (e) => {
    const t = e.target.closest(selector);
    if (!t) return;
    e.preventDefault();
    cancel();
    fire(t, e);
  });
}

export function debounce(fn, ms) {
  let t = 0;
  const d = (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms); };
  d.flush = (...args) => { clearTimeout(t); fn(...args); };
  d.cancel = () => clearTimeout(t);
  return d;
}

export function timeAgo(ts) {
  return i18nTimeAgo(ts);
}

/**
 * Deslizar hacia abajo para refrescar (cuando la lista está arriba del todo).
 * Muestra un indicador que sigue al dedo y llama a onRefresh al soltar pasado el umbral.
 */
export function pullToRefresh(scroller, onRefresh) {
  const ind = document.createElement("div");
  ind.className = "ptr";
  ind.innerHTML = icon("refresh", 18);
  // El indicador vive fuera de la lista: las vistas que se repintan con innerHTML no lo borran.
  document.body.appendChild(ind);
  let startY = 0, dy = 0, active = false, busy = false;
  const TH = 70;
  scroller.addEventListener("touchstart", (e) => {
    if (busy || scroller.scrollTop > 0 || e.touches.length !== 1) return;
    startY = e.touches[0].clientY;
    dy = 0;
    active = true;
  }, { passive: true });
  scroller.addEventListener("touchmove", (e) => {
    if (!active) return;
    dy = e.touches[0].clientY - startY;
    if (dy <= 0 || scroller.scrollTop > 0) { ind.style.transform = ""; ind.classList.remove("show"); return; }
    const d = Math.min(110, dy * 0.5);
    ind.classList.add("show");
    ind.classList.toggle("ready", dy * 0.5 >= TH * 0.7);
    ind.style.transform = `translate(-50%, ${d}px) rotate(${d * 4}deg)`;
  }, { passive: true });
  scroller.addEventListener("touchend", async () => {
    if (!active) return;
    active = false;
    const go = dy * 0.5 >= TH * 0.7;
    if (!go) { ind.classList.remove("show", "ready"); ind.style.transform = ""; return; }
    busy = true;
    ind.classList.add("spin");
    ind.style.transform = "translate(-50%, 46px)";
    document.dispatchEvent(new CustomEvent("aurelius:haptic"));
    try { await onRefresh(); } finally {
      busy = false;
      ind.classList.remove("show", "ready", "spin");
      ind.style.transform = "";
    }
  });
}
