// Puente con Android (AureliusNative). En el navegador (desarrollo/pruebas) usa
// un sistema de archivos simulado en localStorage para poder probar la interfaz.

const listeners = new Map();
const pending = new Map();
let seq = 0;
// Token incrustado en index.html por AssetServer (solo en el documento principal).
let token = (window.top === window && window.__aurBootToken) || null;
const waitingToken = [];

export const isNative = typeof window.AureliusNative !== "undefined";

export function on(type, fn) {
  if (!listeners.has(type)) listeners.set(type, new Set());
  listeners.get(type).add(fn);
  return () => listeners.get(type).delete(fn);
}

function emit(type, payload) {
  const set = listeners.get(type);
  if (set) for (const fn of set) {
    try { fn(payload); } catch (err) { console.error(err); }
  }
}

window.__aurNative = {
  done(id, ok, json) {
    const p = pending.get(id);
    if (!p) return;
    pending.delete(id);
    let value = null;
    try { value = JSON.parse(json); } catch { value = json; }
    if (ok) p.resolve(value);
    else p.reject(new Error(typeof value === "string" ? value : "Error nativo"));
  },
  event(type, json) {
    let payload = json;
    try { payload = JSON.parse(json); } catch { /* texto */ }
    emit(type, payload);
  }
};

window.__aurSetToken = (t) => {
  token = t;
  while (waitingToken.length) waitingToken.shift()();
};

function nativeCall(method, args = {}) {
  return new Promise((resolve, reject) => {
    const send = () => {
      const id = `c${++seq}`;
      pending.set(id, { resolve, reject });
      window.AureliusNative.call(token, id, method, JSON.stringify(args));
    };
    if (token) send();
    else waitingToken.push(send);
  });
}

/* ------------------------------------------------------------------ */
/* Simulación para navegador                                           */
/* ------------------------------------------------------------------ */

const MOCK_KEY = "aurelius.mobile.mockfs";
const mock = {
  files: (() => { try { return JSON.parse(localStorage.getItem(MOCK_KEY)) || {}; } catch { return {}; } })(),
  save() { try { localStorage.setItem(MOCK_KEY, JSON.stringify(this.files)); } catch { /* lleno */ } },
  norm(p) { return String(p || "").replace(/^\/+|\/+$/g, "").replace(/\/+/g, "/"); },
  isDir(p) {
    p = this.norm(p);
    if (!p) return true;
    if (this.files[p + "/"] !== undefined) return true;
    return Object.keys(this.files).some((k) => k.startsWith(p + "/"));
  },
  children(p) {
    p = this.norm(p);
    const prefix = p ? p + "/" : "";
    const seen = new Map();
    for (const key of Object.keys(this.files)) {
      if (!key.startsWith(prefix) || key === prefix) continue;
      const rest = key.slice(prefix.length);
      const name = rest.split("/")[0];
      if (!name) continue;
      const dir = rest.includes("/");
      if (!seen.has(name) || dir) seen.set(name, { name, path: prefix + name, dir, size: dir ? 0 : (this.files[key] || "").length, mtime: Date.now() });
    }
    return [...seen.values()].sort((a, b) => (a.dir !== b.dir ? (a.dir ? -1 : 1) : a.name.localeCompare(b.name)));
  }
};

const mockShells = new Map();

async function mockCall(method, a = {}) {
  await new Promise((r) => setTimeout(r, 0));
  const n = (p) => mock.norm(p);
  switch (method) {
    case "fs.list": return mock.children(a.path);
    case "fs.tree": {
      const prefix = n(a.path) ? n(a.path) + "/" : "";
      return Object.keys(mock.files).filter((k) => k.startsWith(prefix) && !k.endsWith("/")).sort();
    }
    case "fs.read": {
      const p = n(a.path);
      if (mock.files[p] === undefined) throw new Error(`No existe: ${p}`);
      if (mock.files[p].startsWith("\u0000b64:")) return { binary: true, size: mock.files[p].length };
      return { text: mock.files[p], size: mock.files[p].length, mtime: Date.now() };
    }
    case "fs.write": {
      const p = n(a.path);
      mock.files[p] = String(a.text ?? "");
      const parent = p.split("/").slice(0, -1).join("/");
      if (parent) delete mock.files[parent + "/"];
      mock.save();
      return { exists: true, path: p, size: mock.files[p].length };
    }
    case "fs.mkdir": mock.files[n(a.path) + "/"] = ""; mock.save(); return true;
    case "fs.readB64": {
      const p = n(a.path);
      const v = mock.files[p];
      if (v === undefined) throw new Error(`ENOENT: ${p}`);
      const b64 = v.startsWith("\u0000b64:") ? v.slice(5) : bytesToB64(new TextEncoder().encode(v));
      return { b64, size: v.length, mtime: Date.now() };
    }
    case "fs.writeB64": {
      const p = n(a.path);
      let text = null;
      try { text = new TextDecoder("utf-8", { fatal: true }).decode(b64ToBytes(a.b64)); } catch { /* binario */ }
      mock.files[p] = text !== null && !text.includes("\u0000") ? text : `\u0000b64:${a.b64}`;
      mock.save();
      return true;
    }
    case "fs.readMany": {
      const o = {};
      for (const p of a.paths || []) o[p] = mock.files[n(p)] ?? null;
      return o;
    }
    case "fs.delete": {
      const p = n(a.path);
      for (const k of Object.keys(mock.files)) if (k === p || k.startsWith(p + "/")) delete mock.files[k];
      mock.save();
      return true;
    }
    case "fs.rename": case "fs.copy": {
      const from = n(a.from), to = n(a.to);
      if (method === "fs.rename" && (mock.files[to] !== undefined || mock.isDir(to) && Object.keys(mock.files).some((k) => k.startsWith(to + "/")))) throw new Error(`Ya existe: ${to}`);
      for (const k of Object.keys(mock.files)) {
        if (k === from || k.startsWith(from + "/")) {
          mock.files[to + k.slice(from.length)] = mock.files[k];
          if (method === "fs.rename") delete mock.files[k];
        }
      }
      mock.save();
      return true;
    }
    case "fs.stat": {
      const p = n(a.path);
      if (mock.files[p] !== undefined) return { exists: true, dir: false, path: p, size: mock.files[p].length };
      if (mock.isDir(p) && Object.keys(mock.files).some((k) => k.startsWith(p + "/"))) return { exists: true, dir: true, path: p };
      return { exists: false };
    }
    case "fs.search": {
      const prefix = n(a.path) ? n(a.path) + "/" : "";
      const flags = a.caseSensitive ? "" : "i";
      const re = new RegExp(a.regex ? a.query : a.query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), flags);
      const out = [];
      for (const [k, v] of Object.entries(mock.files)) {
        if (!k.startsWith(prefix) || k.endsWith("/")) continue;
        v.split("\n").forEach((line, i) => {
          const m = re.exec(line);
          if (m && out.length < (a.max || 500)) out.push({ path: k, line: i + 1, col: m.index, len: Math.max(1, m[0].length), text: line.slice(0, 300) });
        });
      }
      return out;
    }
    case "clipboard.set": try { await navigator.clipboard.writeText(a.text); } catch { /* sin permiso */ } return true;
    case "clipboard.get": try { return await navigator.clipboard.readText(); } catch { return ""; }
    case "app.share": try { await navigator.share?.({ title: a.title, text: a.text }); } catch { /* cancelado */ } return true;
    case "app.open": window.open(a.url, "_blank", "noopener"); return true;
    case "shell.open": {
      mockShells.set(a.id, true);
      setTimeout(() => emit("shell", { id: a.id, type: "data", data: "Terminal simulada (navegador). En Android se ejecuta /system/bin/sh.\n" }), 10);
      return { id: a.id };
    }
    case "shell.write": {
      const cmd = String(a.data).split("\n")[0];
      setTimeout(() => emit("shell", { id: a.id, type: "data", data: `${cmd ? `sh: ${cmd.split(" ")[0]}: simulado\n` : ""}\u001e0|/workspace\u001e\n` }), 20);
      return true;
    }
    case "shell.kill": mockShells.delete(a.id); return true;
    case "http.request": mockHttp(a); return true;
    case "http.abort": mockAborts.get(a.id)?.abort(); return true;
    case "sync.info": return { linked: false };
    case "voice.available": return Boolean(window.__voiceMock || window.SpeechRecognition || window.webkitSpeechRecognition);
    case "voice.listen": return mockVoice(a);
    case "fs.du": {
      const prefix = n(a.path) ? n(a.path) + "/" : "";
      const keys = Object.keys(mock.files).filter((k) => k.startsWith(prefix) && !k.endsWith("/"));
      return { files: keys.length, dirs: 0, bytes: keys.reduce((t, k) => t + mock.files[k].length, 0), mtime: Date.now() };
    }
    case "app.keepAwake": case "app.fullscreen": case "app.theme": case "app.haptic": return true;
    case "export.text": {
      const url = URL.createObjectURL(new Blob([a.text], { type: a.mime || "application/json" }));
      const link = Object.assign(document.createElement("a"), { href: url, download: a.name || "aurelius.json" });
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      return true;
    }
    case "import.files": case "import.folder": case "import.zip": case "export.zip": case "export.file": case "export.folder":
      throw new Error("Disponible solo en Android");
    default: return null;
  }
}

const mockAborts = new Map();
// Navegador: Web Speech API. Las pruebas inyectan window.__voiceMock (función o lista de frases).
function mockVoice(a) {
  const m = window.__voiceMock;
  if (typeof m === "function") return Promise.resolve(m(a));
  if (Array.isArray(m)) return Promise.resolve(m.length ? [m.shift()] : null);
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) return Promise.reject(new Error("Este dispositivo no tiene reconocimiento de voz"));
  return new Promise((resolve, reject) => {
    const r = new SR();
    r.lang = a.lang || "es-ES";
    r.maxAlternatives = 5;
    let got = null;
    r.onresult = (e) => { got = [...e.results[0]].map((x) => x.transcript); };
    r.onerror = (e) => (e.error === "no-speech" || e.error === "aborted" ? resolve(null) : reject(new Error(e.error)));
    r.onend = () => resolve(got);
    r.start();
  });
}

async function mockHttp(a) {
  const ctrl = new AbortController();
  mockAborts.set(a.id, ctrl);
  try {
    const body = a.bodyB64 ? b64ToBytes(a.bodyB64) : a.body ?? undefined;
    const res = await fetch(a.url, { method: a.method || "GET", headers: a.headers || {}, body, signal: ctrl.signal });
    emit("http", { id: a.id, type: "status", status: res.status, headers: Object.fromEntries(res.headers.entries()) });
    const reader = res.body.getReader();
    const dec = new TextDecoder();
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      if (a.binary) emit("http", { id: a.id, type: "data", b64: bytesToB64(value) });
      else emit("http", { id: a.id, type: "data", data: dec.decode(value, { stream: true }) });
    }
    emit("http", { id: a.id, type: "end" });
  } catch (err) {
    emit("http", { id: a.id, type: "error", message: err.message });
  } finally {
    mockAborts.delete(a.id);
  }
}

/* ------------------------------------------------------------------ */
/* API pública                                                         */
/* ------------------------------------------------------------------ */

export const call = isNative ? nativeCall : mockCall;

export function info() {
  if (!isNative) return { platform: "web", version: "dev" };
  try { return JSON.parse(window.AureliusNative.info()); } catch { return { platform: "android" }; }
}

export const fs = {
  list: (path) => call("fs.list", { path }),
  tree: (path, limit) => call("fs.tree", { path, limit }),
  read: (path) => call("fs.read", { path }),
  write: (path, text) => call("fs.write", { path, text }),
  mkdir: (path) => call("fs.mkdir", { path }),
  remove: (path) => call("fs.delete", { path }),
  rename: (from, to) => call("fs.rename", { from, to }),
  copy: (from, to) => call("fs.copy", { from, to }),
  stat: (path) => call("fs.stat", { path }),
  search: (opts) => call("fs.search", opts),
  du: (path) => call("fs.du", { path }),
  readB64: (path) => call("fs.readB64", { path }),
  writeB64: (path, b64) => call("fs.writeB64", { path, b64 }),
  readMany: (paths) => call("fs.readMany", { paths })
};

/** Petición HTTP en streaming. onData recibe texto; devuelve {status, abort, done}. */
/**
 * Petición HTTP en streaming por el lado nativo (sin CORS).
 * Texto: onData(string). Binario (binary: true, bodyB64 opcional): onData(Uint8Array).
 */
export function httpStream({ url, method = "POST", headers = {}, body = null, bodyB64 = null, binary = false, onStatus, onData }) {
  const id = `h${++seq}${Math.random().toString(36).slice(2, 6)}`;
  let off;
  const done = new Promise((resolve, reject) => {
    off = on("http", (ev) => {
      if (ev.id !== id) return;
      if (ev.type === "status") onStatus?.(ev.status, ev.headers || {});
      else if (ev.type === "data") onData?.(binary ? b64ToBytes(ev.b64 || "") : ev.data);
      else if (ev.type === "end") { off(); resolve(); }
      else if (ev.type === "error") { off(); reject(new Error(ev.message || "Error de red")); }
    });
  });
  call("http.request", { id, url, method, headers, body, bodyB64, binary }).catch((err) => {
    emit("http", { id, type: "error", message: err.message });
  });
  return { id, done, abort: () => call("http.abort", { id }) };
}

export function b64ToBytes(b64) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function bytesToB64(bytes) {
  let bin = "";
  const CH = 0x8000;
  for (let i = 0; i < bytes.length; i += CH) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + CH));
  return btoa(bin);
}

export function haptic() {
  if (isNative) call("app.haptic").catch(() => {});
  else navigator.vibrate?.(8);
}
