// Ajustes y estado persistente (localStorage).

const SETTINGS_KEY = "aurelius.mobile.settings.v1";
const SESSION_KEY = "aurelius.mobile.session.v1";

export const DEFAULT_SETTINGS = {
  theme: "dark", // dark | amoled | dim | light
  accent: "#38bdf8",
  fontSize: 14,
  lineHeight: 1.55,
  wordWrap: true,
  lineNumbers: true,
  tabSize: 2,
  autosave: true,
  autosaveDelay: 900,
  keybar: true,
  haptics: true,
  autocomplete: true,
  bracketClose: true,
  keepAwake: false,
  formatOnSave: false
};

function load(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? { ...fallback, ...JSON.parse(raw) } : { ...fallback };
  } catch {
    return { ...fallback };
  }
}

function save(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* lleno o bloqueado */ }
}

export const settings = load(SETTINGS_KEY, DEFAULT_SETTINGS);
const subs = new Set();

export function setSetting(key, value) {
  settings[key] = value;
  save(SETTINGS_KEY, settings);
  for (const fn of subs) fn(key, value);
}

export function onSettings(fn) {
  subs.add(fn);
  return () => subs.delete(fn);
}

/** Sesión: proyecto activo, pestañas abiertas, cursores, carpetas expandidas. */
export const session = load(SESSION_KEY, {
  project: "",
  tabs: [],
  active: "",
  cursors: {},
  expanded: [],
  view: "editor",
  recent: []
});

let sessionTimer = 0;
export function saveSession(now = false) {
  clearTimeout(sessionTimer);
  if (now) save(SESSION_KEY, session);
  else sessionTimer = setTimeout(() => save(SESSION_KEY, session), 400);
}
