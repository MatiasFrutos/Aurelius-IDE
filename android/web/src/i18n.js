// Idiomas de la interfaz. El español es el idioma fuente: los textos del código son las claves.
// En otro idioma, un MutationObserver traduce al vuelo los textos y atributos que se insertan en
// la página (antes de que se pinten), sin tocar el contenido del usuario (código, archivos, IA).
// En español no hay observador: coste cero.

export const LANGS = [
  { code: "es", name: "Español", locale: "es" },
  { code: "en", name: "English", locale: "en" },
  { code: "pt", name: "Português", locale: "pt-BR" },
  { code: "fr", name: "Français", locale: "fr" },
  { code: "de", name: "Deutsch", locale: "de" },
  { code: "it", name: "Italiano", locale: "it" },
  { code: "pl", name: "Polski", locale: "pl" },
  { code: "tr", name: "Türkçe", locale: "tr" },
  { code: "ru", name: "Русский", locale: "ru" },
  { code: "zh", name: "简体中文", locale: "zh-CN" },
  { code: "ja", name: "日本語", locale: "ja" },
  { code: "ko", name: "한국어", locale: "ko" }
];

const LANG_KEY = "aurelius.mobile.lang";
const loaders = import.meta.glob("./i18n/??.json");

let lang = "es";
let dict = null; // clave española → traducción
let exact = new Map();
let patterns = [];

function detect() {
  try {
    const saved = localStorage.getItem(LANG_KEY);
    if (saved && LANGS.some((l) => l.code === saved)) return saved;
  } catch { /* sin almacenamiento */ }
  for (const pref of navigator.languages || [navigator.language || "es"]) {
    const code = String(pref).toLowerCase().split("-")[0];
    if (LANGS.some((l) => l.code === code)) return code;
  }
  return "en";
}

export function current() {
  return lang;
}

export function info(code = lang) {
  return LANGS.find((l) => l.code === code) || LANGS[0];
}

export function locale() {
  return info().locale;
}

/** Cambia el idioma y recarga la interfaz (la sesión se restaura sola). */
export function setLanguage(code) {
  try { localStorage.setItem(LANG_KEY, code); } catch { /* nada */ }
  window.AureliusApp?.flush?.();
  setTimeout(() => location.reload(), 60);
}

const fill = (s, args) => (args.length ? s.replace(/\{(\d+)\}/g, (m, i) => (args[i] !== undefined ? String(args[i]) : m)) : s);

/** Traduce una clave española (para textos que no pasan por el DOM: prompts, títulos…). */
export function t(key, ...args) {
  if (!dict) return fill(key, args);
  const hit = dict[key];
  return fill(typeof hit === "string" && hit ? hit : key, args);
}

/** Traduce un texto ya compuesto (p. ej. un mensaje de error con datos) usando también los patrones. */
export function tr(text) {
  if (!dict) return text;
  return lookup(String(text)) ?? text;
}

/* ------------------------------------------------------------------ */
/* Traducción del DOM                                                  */
/* ------------------------------------------------------------------ */

const ATTRS = ["placeholder", "title", "aria-label", "data-empty"];
// Contenido del usuario: nunca se traduce (código, nombres de archivo, respuestas de la IA…).
const EXCLUDE = [
  ".cm-editor", ".md", ".term-out", ".tool-result", ".rx-result", ".http-meta pre", "textarea", "input", "select option[data-raw]",
  ".ex-name", ".ex-project-name", ".tab-name", ".fc-name", ".recent-item", ".file-card small", ".git-file-main", ".git-commit-row",
  ".git-branch", ".git-remote", ".hit", ".hit-file", ".kv code", "pre", "code", ".msg.user .bubble", ".pv-frame", ".pv-title",
  ".proj-card:not(.ghost) b", ".hero h1", ".diff-title", ".diff-body", ".log:not(.log-muted)", ".term-prompt", ".fbadge", ".kb-key", ".cron-out .kv span",
  ".palette-item small", ".hero-branch", ".cron-desc", "[data-no-i18n]", ".qr-box", ".color-swatch", ".grad-preview"
].join(",");
const INSIDE_ALLOWED = ".md-code-head";

const translated = new WeakMap(); // nodo de texto → valor que pusimos (evita traducir dos veces)

function lookup(text) {
  const trimmed = text.trim();
  if (!trimmed || trimmed.length > 1200 || !/[A-Za-zÁÉÍÓÚáéíóúñÑ¿¡]/.test(trimmed)) return null;
  // Primero tal cual (conserva saltos de línea) y luego con los espacios normalizados.
  const variants = trimmed.includes("\n") || /\s\s/.test(trimmed) ? [trimmed, trimmed.replace(/\s+/g, " ")] : [trimmed];
  for (const core of variants) {
    const hit = exact.get(core);
    if (hit !== undefined) return hit;
  }
  for (const core of variants) {
    for (const p of patterns) {
      if (core.length < p.min) continue;
      const m = p.re.exec(core);
      if (m) return p.out.replace(/\{(\d+)\}/g, (_, i) => m[Number(i) + 1] ?? "");
    }
  }
  return null;
}

function excluded(el) {
  if (!el || el.nodeType !== 1) return false;
  const ex = el.closest(EXCLUDE);
  if (!ex) return false;
  const ok = el.closest(INSIDE_ALLOWED);
  return !(ok && ex.contains(ok));
}

function translateText(node) {
  const raw = node.nodeValue;
  if (!raw || translated.get(node) === raw) return;
  const out = lookup(raw);
  if (out === null) return;
  const lead = raw.match(/^\s*/)[0], trail = raw.match(/\s*$/)[0];
  const value = lead + out + trail;
  translated.set(node, value);
  if (value !== raw) node.nodeValue = value;
}

function translateAttrs(el) {
  for (const a of ATTRS) {
    const v = el.getAttribute?.(a);
    if (!v || el[`__i18n_${a}`] === v) continue;
    const out = lookup(v);
    if (out !== null) {
      el[`__i18n_${a}`] = out;
      if (out !== v) el.setAttribute(a, out);
    }
  }
}

function translateTree(root) {
  if (root.nodeType === 3) {
    if (!excluded(root.parentElement)) translateText(root);
    return;
  }
  if (root.nodeType !== 1) return;
  translateAttrs(root);
  const skipRoot = excluded(root);
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
    acceptNode(n) {
      if (n.nodeType === 1) {
        translateAttrs(n);
        if (n.matches(EXCLUDE) && !n.querySelector(INSIDE_ALLOWED)) return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_SKIP;
      }
      return NodeFilter.FILTER_ACCEPT;
    }
  });
  let n;
  while ((n = walker.nextNode())) {
    if (skipRoot || excluded(n.parentElement)) continue;
    translateText(n);
  }
}

function observe() {
  const obs = new MutationObserver((records) => {
    for (const r of records) {
      if (r.type === "childList") r.addedNodes.forEach(translateTree);
      else if (r.type === "characterData") { if (!excluded(r.target.parentElement)) translateText(r.target); }
      else if (r.type === "attributes") translateAttrs(r.target);
    }
  });
  obs.observe(document.documentElement, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ATTRS });
  translateTree(document.body);
}

function compile() {
  exact = new Map();
  patterns = [];
  for (const [k, v] of Object.entries(dict)) {
    if (typeof v !== "string" || !v) continue;
    if (/\{\d+\}/.test(k)) {
      const literal = k.replace(/\{\d+\}/g, "");
      if (!/[A-Za-zÁÉÍÓÚáéíóúñÑ]/.test(literal)) continue;
      // Los {n} de la clave pueden ir en cualquier orden en la traducción.
      const order = [...k.matchAll(/\{(\d+)\}/g)].map((m) => Number(m[1]));
      const src = k.split(/\{\d+\}/).map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("(.+?)");
      const out = v.replace(/\{(\d+)\}/g, (_, i) => `{${order.indexOf(Number(i))}}`);
      patterns.push({ re: new RegExp(`^${src}$`, "s"), out, min: literal.length });
    } else {
      exact.set(k, v);
    }
  }
  patterns.sort((a, b) => b.min - a.min);
}

/** Carga el idioma antes de pintar la interfaz. */
export async function init() {
  lang = detect();
  document.documentElement.lang = info().locale;
  if (lang === "es") return;
  const load = loaders[`./i18n/${lang}.json`];
  if (!load) { lang = "es"; return; }
  try {
    const mod = await load();
    dict = mod.default || mod;
    compile();
    observe();
  } catch (err) {
    console.error("idioma", err);
    lang = "es";
    dict = null;
  }
}

/** Fecha relativa localizada ("hace 5 min", "5 minutes ago"…). */
export function timeAgo(ts) {
  const s = Math.round((ts - Date.now()) / 1000);
  const rtf = new Intl.RelativeTimeFormat(locale(), { numeric: "auto", style: "short" });
  const abs = Math.abs(s);
  if (abs < 45) return rtf.format(0, "second");
  if (abs < 3600) return rtf.format(Math.round(s / 60), "minute");
  if (abs < 86400) return rtf.format(Math.round(s / 3600), "hour");
  return rtf.format(Math.round(s / 86400), "day");
}
