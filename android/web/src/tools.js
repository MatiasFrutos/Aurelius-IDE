// Caja de herramientas para desarrolladores: funcionan sin conexión y se integran con el editor
// (usar la selección como entrada, insertar o reemplazar con el resultado).
import { locale, t as tt, tr } from "./i18n.js";
import { TOOL_META } from "./tools-meta.js";
import * as editor from "./editor.js";
import { call, httpStream } from "./native.js";
import { showDiff } from "./diff.js";
import { icon } from "./icons.js";
import { $, esc, toast, dialog, confirm, sheet, joinPath } from "./ui.js";
import { fs as nfs, bytesToB64 } from "./native.js";
import { session } from "./store.js";
import { render as renderMd } from "./markdown.js";
import { userSnippets, saveUserSnippets, LANG_OPTIONS, groupOf } from "./snippets.js";
import * as X from "./tools-extra.js";
import "./tools-extra.css";
import * as Y from "./tools-more.js";
import "./tools-more.css";

/* ------------------------------------------------------------------ */
/* Utilidades                                                          */
/* ------------------------------------------------------------------ */

const enc = new TextEncoder();
const dec = new TextDecoder();
const b64encode = (s) => { let bin = ""; for (const b of enc.encode(s)) bin += String.fromCharCode(b); return btoa(bin); };
const b64decode = (s) => dec.decode(Uint8Array.from(atob(s.replace(/\s+/g, "").replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0)));
const words = (s) => s.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/[_\-./]+/g, " ").trim().split(/\s+/).filter(Boolean);
const lines = (s) => s.split("\n");

function jsonError(text, err) {
  const m = /position (\d+)/.exec(err.message);
  if (!m) return err.message;
  const pos = Number(m[1]);
  const before = text.slice(0, pos);
  const line = before.split("\n").length;
  const col = pos - before.lastIndexOf("\n");
  return `${err.message} (línea ${line}, columna ${col})`;
}

/* MD5 compacto (RFC 1321) para quien lo necesite; para seguridad usa SHA-256. */
function md5(str) {
  const bytes = enc.encode(str);
  const n = (((bytes.length + 8) >>> 6) + 1) * 16;
  const w = new Array(n).fill(0);
  for (let i = 0; i < bytes.length; i++) w[i >> 2] |= bytes[i] << ((i % 4) * 8);
  w[bytes.length >> 2] |= 0x80 << ((bytes.length % 4) * 8);
  w[n - 2] = bytes.length * 8;
  const K = Array.from({ length: 64 }, (_, i) => Math.floor(Math.abs(Math.sin(i + 1)) * 2 ** 32) | 0);
  const R = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21];
  let [a0, b0, c0, d0] = [0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476];
  for (let j = 0; j < n; j += 16) {
    let [a, b, c, d] = [a0, b0, c0, d0];
    for (let i = 0; i < 64; i++) {
      const r = i >> 4;
      let f, g;
      if (r === 0) { f = (b & c) | (~b & d); g = i; }
      else if (r === 1) { f = (d & b) | (~d & c); g = (5 * i + 1) % 16; }
      else if (r === 2) { f = b ^ c ^ d; g = (3 * i + 5) % 16; }
      else { f = c ^ (b | ~d); g = (7 * i) % 16; }
      const tmp = d;
      d = c;
      c = b;
      const x = (a + f + K[i] + w[j + g]) | 0;
      const s = R[r * 4 + (i % 4)];
      b = (b + ((x << s) | (x >>> (32 - s)))) | 0;
      a = tmp;
    }
    a0 = (a0 + a) | 0; b0 = (b0 + b) | 0; c0 = (c0 + c) | 0; d0 = (d0 + d) | 0;
  }
  return [a0, b0, c0, d0].map((v) => Array.from({ length: 4 }, (_, i) => ((v >>> (i * 8)) & 255).toString(16).padStart(2, "0")).join("")).join("");
}

async function sha(algo, str) {
  const buf = await crypto.subtle.digest(algo, enc.encode(str));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

const LOREM = "lorem ipsum dolor sit amet consectetur adipiscing elit sed do eiusmod tempor incididunt ut labore et dolore magna aliqua ut enim ad minim veniam quis nostrud exercitation ullamco laboris nisi ut aliquip ex ea commodo consequat duis aute irure dolor in reprehenderit in voluptate velit esse cillum dolore eu fugiat nulla pariatur excepteur sint occaecat cupidatat non proident sunt in culpa qui officia deserunt mollit anim id est laborum".split(" ");
function lorem(paras) {
  const out = [];
  for (let p = 0; p < paras; p++) {
    const sentences = [];
    const ns = 4 + Math.floor(Math.random() * 3);
    for (let s = 0; s < ns; s++) {
      const len = 8 + Math.floor(Math.random() * 9);
      const ws = Array.from({ length: len }, () => LOREM[Math.floor(Math.random() * LOREM.length)]);
      if (p === 0 && s === 0) ws.splice(0, 5, "lorem", "ipsum", "dolor", "sit", "amet");
      sentences.push(ws.join(" ").replace(/^./, (c) => c.toUpperCase()) + ".");
    }
    out.push(sentences.join(" "));
  }
  return out.join("\n\n");
}

function password(len, sets) {
  const pools = { a: "abcdefghijkmnopqrstuvwxyz", A: "ABCDEFGHJKLMNPQRSTUVWXYZ", 9: "23456789", "#": "!@#$%^&*()-_=+[]{};:,.?" };
  const pool = sets.map((k) => pools[k]).join("") || pools.a;
  const rnd = new Uint32Array(len);
  crypto.getRandomValues(rnd);
  return Array.from(rnd, (r) => pool[r % pool.length]).join("");
}

function parseColor(input) {
  const ctx = document.createElement("canvas").getContext("2d");
  ctx.fillStyle = "#010203";
  ctx.fillStyle = input.trim();
  const v = ctx.fillStyle;
  if (v === "#010203" && !/^#?010203$/i.test(input.trim())) return null;
  let r, g, b, a = 1;
  if (v.startsWith("#")) { r = parseInt(v.slice(1, 3), 16); g = parseInt(v.slice(3, 5), 16); b = parseInt(v.slice(5, 7), 16); }
  else { [r, g, b, a = 1] = v.match(/[\d.]+/g).map(Number); }
  const rn = r / 255, gn = g / 255, bn = b / 255;
  const max = Math.max(rn, gn, bn), min = Math.min(rn, gn, bn);
  let h = 0, s = 0;
  const l = (max + min) / 2;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    h = max === rn ? (gn - bn) / d + (gn < bn ? 6 : 0) : max === gn ? (bn - rn) / d + 2 : (rn - gn) / d + 4;
    h *= 60;
  }
  const hex = `#${[r, g, b].map((x) => x.toString(16).padStart(2, "0")).join("")}${a < 1 ? Math.round(a * 255).toString(16).padStart(2, "0") : ""}`;
  return { hex, rgb: a < 1 ? `rgba(${r}, ${g}, ${b}, ${a})` : `rgb(${r}, ${g}, ${b})`, hsl: `hsl(${Math.round(h)} ${Math.round(s * 100)}% ${Math.round(l * 100)}%${a < 1 ? ` / ${a}` : ""})`, r, g, b };
}

function parseCsv(text) {
  const first = text.split("\n")[0] || "";
  const delim = [",", ";", "\t", "|"].map((d) => [d, first.split(d).length]).sort((a, b) => b[1] - a[1])[0][0];
  const rows = [];
  let row = [], cell = "", quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"' && cell === "") quoted = true;
    else if (c === delim) { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(cell); cell = "";
      if (row.length > 1 || row[0] !== "") rows.push(row);
      row = [];
    } else cell += c;
  }
  row.push(cell);
  if (row.length > 1 || row[0] !== "") rows.push(row);
  return rows;
}

function csvValue(v) {
  if (v === "") return "";
  if (/^-?\d+(\.\d+)?$/.test(v) && !/^0\d/.test(v)) return Number(v);
  if (v === "true" || v === "false") return v === "true";
  if (v === "null") return null;
  return v;
}

function toCsv(data) {
  const arr = Array.isArray(data) ? data : [data];
  const cols = [...new Set(arr.flatMap((o) => (o && typeof o === "object" ? Object.keys(o) : [])))];
  const esc2 = (v) => {
    const s = v == null ? "" : typeof v === "object" ? JSON.stringify(v) : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [cols.join(","), ...arr.map((o) => cols.map((c) => esc2(o?.[c])).join(","))].join("\n");
}

function mdTable(rows) {
  if (!rows.length) return "";
  const w = rows[0].map((_, i) => Math.max(3, ...rows.map((r) => (r[i] ?? "").length)));
  const line = (r) => `| ${w.map((n, i) => (r[i] ?? "").padEnd(n)).join(" | ")} |`;
  return [line(rows[0]), `| ${w.map((n) => "-".repeat(n)).join(" | ")} |`, ...rows.slice(1).map(line)].join("\n");
}

/* Cron: explicación en español y próximas ejecuciones. */
const CRON_ALIAS = { "@yearly": "0 0 1 1 *", "@annually": "0 0 1 1 *", "@monthly": "0 0 1 * *", "@weekly": "0 0 * * 0", "@daily": "0 0 * * *", "@midnight": "0 0 * * *", "@hourly": "0 * * * *" };

function cronField(expr, min, max, names) {
  const set = new Set();
  for (let part of expr.toLowerCase().split(",")) {
    if (names) names.forEach((n, i) => { part = part.replace(new RegExp(n.slice(0, 3), "g"), String(i + min)); });
    const [range, stepRaw] = part.split("/");
    const step = stepRaw ? Number(stepRaw) : 1;
    let [a, b] = range === "*" ? [min, max] : range.split("-").map(Number);
    if (b === undefined) b = stepRaw ? max : a;
    if (![a, b, step].every(Number.isFinite) || a < min || b > max || step < 1) throw new Error(`Valor fuera de rango: «${part}»`);
    for (let v = a; v <= b; v += step) set.add(v);
  }
  return set;
}

function cronParse(src) {
  const expr = (CRON_ALIAS[src.trim()] || src).trim().split(/\s+/);
  if (expr.length !== 5) throw new Error("Una expresión cron tiene 5 campos: minuto hora día-del-mes mes día-de-la-semana");
  const [mi, h, dom, mon, dow] = expr;
  return {
    raw: expr,
    min: cronField(mi, 0, 59), hour: cronField(h, 0, 23), dom: cronField(dom, 1, 31),
    mon: cronField(mon, 1, 12, ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"]),
    dow: new Set([...cronField(dow, 0, 7, ["sun", "mon", "tue", "wed", "thu", "fri", "sat"])].map((d) => d % 7)),
    domAny: dom === "*", dowAny: dow === "*"
  };
}

function cronDescribe(c) {
  const [mi, h, dom, mon, dow] = c.raw;
  const L = locale();
  const dayName = (d) => new Date(2023, 0, 1 + d).toLocaleDateString(L, { weekday: "long" }); // 1/1/2023 fue domingo
  const monthName = (m) => new Date(2023, m - 1, 1).toLocaleDateString(L, { month: "long" });
  const list = (set, fmt) => new Intl.ListFormat(L, { type: "conjunction" }).format([...set].sort((a, b) => a - b).map(fmt));
  const hhmm = (hh, mm) => `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`;
  let when;
  if (mi === "*" && h === "*") when = tt("cada minuto");
  else if (mi.startsWith("*/") && h === "*") when = tt("cada {0} minutos", mi.slice(2));
  else if (h === "*") when = tt("en el minuto {0} de cada hora", list(c.min, String));
  else if (h.startsWith("*/")) when = tt("cada {0} horas, en el minuto {1}", h.slice(2), list(c.min, String));
  else when = tt("a las {0}", [...c.hour].sort((a, b) => a - b).flatMap((hh) => [...c.min].sort((a, b) => a - b).map((mm) => hhmm(hh, mm))).slice(0, 12).join(", "));
  const parts = [when];
  if (dom !== "*") parts.push(tt("el día {0} del mes", list(c.dom, String)));
  if (dow !== "*") parts.push(dom !== "*" ? tt("o los {0}", list(c.dow, dayName)) : tt("los {0}", list(c.dow, dayName)));
  if (mon !== "*") parts.push(tt("en {0}", list(c.mon, monthName)));
  return parts.join(", ");
}

function cronNext(c, count = 6) {
  const out = [];
  const d = new Date();
  d.setSeconds(0, 0);
  d.setMinutes(d.getMinutes() + 1);
  for (let i = 0; i < 527040 && out.length < count; i++) {
    const domOk = c.dom.has(d.getDate()), dowOk = c.dow.has(d.getDay());
    const dayOk = c.domAny && c.dowAny ? true : c.domAny ? dowOk : c.dowAny ? domOk : domOk || dowOk;
    if (c.mon.has(d.getMonth() + 1) && dayOk && c.hour.has(d.getHours()) && c.min.has(d.getMinutes())) out.push(new Date(d));
    d.setMinutes(d.getMinutes() + 1);
  }
  return out;
}

/* Calculadora de programador: analizador propio (sin eval). */
const CALC_FN = {
  sqrt: Math.sqrt, cbrt: Math.cbrt, abs: Math.abs, round: Math.round, floor: Math.floor, ceil: Math.ceil, trunc: Math.trunc,
  sin: Math.sin, cos: Math.cos, tan: Math.tan, asin: Math.asin, acos: Math.acos, atan: Math.atan,
  log: Math.log10, ln: Math.log, log2: Math.log2, exp: Math.exp, min: Math.min, max: Math.max, pow: Math.pow, hypot: Math.hypot
};
const CALC_CONST = { pi: Math.PI, e: Math.E, tau: Math.PI * 2 };

export function calc(src, ans = 0) {
  const toks = [];
  const re = /\s*(0x[0-9a-f]+|0b[01]+|0o[0-7]+|\d+(?:\.\d*)?(?:e[+-]?\d+)?|\.\d+|\*\*|<<|>>|[a-z_]\w*|[-+*/%^&|~(),])/giy;
  let m;
  const text = String(src).replace(/×/g, "*").replace(/÷/g, "/").replace(/,(?=\d{3}\b)/g, "");
  while (re.lastIndex < text.length && (m = re.exec(text))) toks.push(m[1]);
  if (text.slice(re.lastIndex).trim()) throw new Error("Expresión no válida");
  let i = 0;
  const peek = () => toks[i];
  const take = (v) => { if (v !== undefined && toks[i] !== v) throw new Error("Expresión no válida"); return toks[i++]; };
  const int = (x) => { if (!Number.isFinite(x)) throw new Error("Expresión no válida"); return BigInt(Math.trunc(x)); };
  const bin = (next, ops) => () => {
    let a = next();
    while (ops[peek()]) { const op = take(); a = ops[op](a, next()); }
    return a;
  };
  const primary = () => {
    const t0 = take();
    if (t0 === undefined) throw new Error("Expresión incompleta");
    if (t0 === "(") { const v = orExpr(); take(")"); return v; }
    if (/^0[xbo]/i.test(t0)) return Number(t0);
    if (/^[\d.]/.test(t0)) return parseFloat(t0);
    const id = t0.toLowerCase();
    if (id === "ans") return ans;
    if (id in CALC_CONST) return CALC_CONST[id];
    if (id in CALC_FN) {
      take("(");
      const args = [orExpr()];
      while (peek() === ",") { take(); args.push(orExpr()); }
      take(")");
      return CALC_FN[id](...args);
    }
    throw new Error(`Función desconocida: ${t0}`);
  };
  const power = () => { const b = primary(); if (peek() === "**") { take(); return b ** unary(); } return b; };
  const unary = () => {
    if (peek() === "-") { take(); return -unary(); }
    if (peek() === "+") { take(); return unary(); }
    if (peek() === "~") { take(); return Number(~int(unary())); }
    return power();
  };
  const mul = bin(unary, { "*": (a, b) => a * b, "/": (a, b) => a / b, "%": (a, b) => a % b });
  const add = bin(mul, { "+": (a, b) => a + b, "-": (a, b) => a - b });
  const shift = bin(add, { "<<": (a, b) => Number(int(a) << int(b)), ">>": (a, b) => Number(int(a) >> int(b)) });
  const andE = bin(shift, { "&": (a, b) => Number(int(a) & int(b)) });
  const xorE = bin(andE, { "^": (a, b) => Number(int(a) ^ int(b)) });
  const orExpr = bin(xorE, { "|": (a, b) => Number(int(a) | int(b)) });
  const v = orExpr();
  if (i < toks.length) throw new Error("Expresión no válida");
  return v;
}

function hexOf(r, g, b) {
  return `#${[r, g, b].map((x) => Math.round(Math.max(0, Math.min(255, x))).toString(16).padStart(2, "0")).join("")}`;
}

/** Escala de tonos 50…950 mezclando el color base con blanco o negro. */
export function colorScale(c) {
  const steps = [[50, 0.95, 255], [100, 0.88, 255], [200, 0.74, 255], [300, 0.56, 255], [400, 0.3, 255], [500, 0, 0], [600, 0.16, 0], [700, 0.33, 0], [800, 0.48, 0], [900, 0.62, 0], [950, 0.76, 0]];
  return steps.map(([n, w, to]) => [n, hexOf(c.r + (to - c.r) * w, c.g + (to - c.g) * w, c.b + (to - c.b) * w)]);
}

/* Cifrado AES-GCM con contraseña (PBKDF2-SHA-256, 210 000 iteraciones). */
const AES_PREFIX = "aurelius:aes1:";
async function aesKey(password, salt) {
  const base = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "PBKDF2", salt, iterations: 210_000, hash: "SHA-256" }, base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}
export async function aesEncrypt(text, password) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await aesKey(password, salt), enc.encode(text)));
  const all = new Uint8Array(salt.length + iv.length + ct.length);
  all.set(salt); all.set(iv, 16); all.set(ct, 28);
  return AES_PREFIX + bytesToB64(all);
}
export async function aesDecrypt(data, password) {
  const raw = String(data).trim().replace(AES_PREFIX, "");
  let all;
  try { all = Uint8Array.from(atob(raw), (ch) => ch.charCodeAt(0)); } catch { throw new Error("El texto cifrado no es válido"); }
  if (all.length < 29) throw new Error("El texto cifrado no es válido");
  try {
    const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: all.slice(16, 28) }, await aesKey(password, all.slice(0, 16)), all.slice(28));
    return dec.decode(pt);
  } catch {
    throw new Error("Contraseña incorrecta o datos dañados");
  }
}

/* Consulta de JSON: a.b[0].c, items[*].id, ["clave con espacios"], $ opcional. */
export function jsonQuery(data, path) {
  const segs = [];
  const re = /\.?([A-Za-z_$][\w$-]*)|\[(\d+|\*|"[^"]*"|'[^']*')\]|\.\*/gy;
  const p = String(path).trim().replace(/^\$/, "");
  let m;
  while (re.lastIndex < p.length && (m = re.exec(p))) {
    if (m[0] === ".*") segs.push("*");
    else if (m[1] !== undefined) segs.push(m[1]);
    else if (m[2] === "*") segs.push("*");
    else if (/^\d+$/.test(m[2])) segs.push(Number(m[2]));
    else segs.push(m[2].slice(1, -1));
  }
  if (re.lastIndex < p.length && p.slice(re.lastIndex).trim()) throw new Error("Ruta no válida");
  let cur = [data], wild = false;
  for (const sg of segs) {
    const next = [];
    for (const v of cur) {
      if (v === null || typeof v !== "object") continue;
      if (sg === "*") { wild = true; next.push(...(Array.isArray(v) ? v : Object.values(v))); }
      else if (sg === "length" && Array.isArray(v)) next.push(v.length);
      else if (sg in v) next.push(v[sg]);
    }
    cur = next;
  }
  return wild ? cur : cur[0];
}

/* ------------------------------------------------------------------ */
/* Catálogo                                                            */
/* ------------------------------------------------------------------ */

const TOOLS = [
  { id: "json", name: "JSON", icon: "braces", desc: "Formatear, minificar y validar", actions: [
    ["Formatear", (t) => { try { return JSON.stringify(JSON.parse(t), null, 2); } catch (e) { throw new Error(jsonError(t, e)); } }],
    ["Minificar", (t) => { try { return JSON.stringify(JSON.parse(t)); } catch (e) { throw new Error(jsonError(t, e)); } }],
    ["Ordenar claves", (t) => { const sort = (v) => Array.isArray(v) ? v.map(sort) : v && typeof v === "object" ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sort(v[k])])) : v; return JSON.stringify(sort(JSON.parse(t)), null, 2); }],
    ["→ TypeScript", (t) => toTs(JSON.parse(t))]
  ] },
  { id: "base64", name: "Base64", icon: "package", desc: "Codificar y decodificar (UTF-8)", actions: [["Codificar", b64encode], ["Decodificar", b64decode], ["URL-safe", (t) => b64encode(t).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")]] },
  { id: "url", name: "URL", icon: "link", desc: "Codificar, decodificar y analizar", actions: [
    ["Codificar", encodeURIComponent], ["Decodificar", decodeURIComponent],
    ["Analizar", (t) => { const u = new URL(t.trim()); const q = [...u.searchParams].map(([k, v]) => `  ${k} = ${v}`).join("\n"); return `${tt("protocolo")}: ${u.protocol}\nhost: ${u.host}\n${tt("ruta")}: ${u.pathname}\nhash: ${u.hash || "—"}\n${tt("parámetros")}:\n${q || "  —"}`; }]
  ] },
  { id: "hash", name: "Hash", icon: "hash", desc: "SHA-256, SHA-512, SHA-1, MD5", actions: [
    ["SHA-256", (t) => sha("SHA-256", t)], ["SHA-512", (t) => sha("SHA-512", t)], ["SHA-1", (t) => sha("SHA-1", t)], ["MD5", md5]
  ] },
  { id: "jwt", name: "JWT", icon: "scan", desc: "Decodificar cabecera y payload", actions: [
    ["Decodificar", (t) => {
      const [h, p] = t.trim().split(".");
      if (!p) throw new Error("No parece un JWT (cabecera.payload.firma)");
      const header = JSON.parse(b64decode(h));
      const payload = JSON.parse(b64decode(p));
      const dates = ["exp", "iat", "nbf"].filter((k) => payload[k]).map((k) => `// ${k}: ${new Date(payload[k] * 1000).toLocaleString(locale())}${k === "exp" ? (payload.exp * 1000 < Date.now() ? ` ${tt("(CADUCADO)")}` : ` ${tt("(vigente)")}`) : ""}`).join("\n");
      return `// ${tt("Cabecera")}\n${JSON.stringify(header, null, 2)}\n\n// Payload\n${JSON.stringify(payload, null, 2)}${dates ? `\n\n${dates}` : ""}\n\n// ${tt("La firma no se verifica.")}`;
    }]
  ] },
  { id: "case", name: "Mayúsculas y casos", icon: "type", desc: "camelCase, snake_case, kebab…", actions: [
    ["camelCase", (t) => lines(t).map((l) => words(l).map((w, i) => i ? w[0].toUpperCase() + w.slice(1).toLowerCase() : w.toLowerCase()).join("")).join("\n")],
    ["PascalCase", (t) => lines(t).map((l) => words(l).map((w) => w[0].toUpperCase() + w.slice(1).toLowerCase()).join("")).join("\n")],
    ["snake_case", (t) => lines(t).map((l) => words(l).join("_").toLowerCase()).join("\n")],
    ["kebab-case", (t) => lines(t).map((l) => words(l).join("-").toLowerCase()).join("\n")],
    ["CONSTANTE", (t) => lines(t).map((l) => words(l).join("_").toUpperCase()).join("\n")],
    ["Título", (t) => t.toLowerCase().replace(/(^|\s)\S/g, (c) => c.toUpperCase())],
    ["MAYÚSCULAS", (t) => t.toUpperCase()], ["minúsculas", (t) => t.toLowerCase()]
  ] },
  { id: "lines", name: "Líneas y texto", icon: "list", desc: "Ordenar, únicas, numerar, estadísticas", actions: [
    ["Ordenar", (t) => lines(t).sort((a, b) => a.localeCompare(b, undefined, { numeric: true })).join("\n")],
    ["Únicas", (t) => [...new Set(lines(t))].join("\n")],
    ["Invertir", (t) => lines(t).reverse().join("\n")],
    ["Numerar", (t) => lines(t).map((l, i) => `${i + 1}. ${l}`).join("\n")],
    ["Recortar", (t) => lines(t).map((l) => l.trim()).filter((l, i, a) => l || (a[i - 1] ?? "") !== "").join("\n")],
    ["Estadísticas", (t) => [[tt("caracteres"), t.length], [tt("sin espacios"), t.replace(/\s/g, "").length], [tt("palabras"), (t.match(/\S+/g) || []).length], [tt("líneas"), lines(t).length], [tt("bytes (UTF-8)"), enc.encode(t).length], [tt("lectura"), `~${Math.max(1, Math.round((t.match(/\S+/g) || []).length / 220))} min`]].map(([k, v]) => `${k}: ${v}`).join("\n")]
  ] },
  { id: "html", name: "Escapar", icon: "xml", desc: "HTML, JSON string y regex", actions: [
    ["HTML", (t) => t.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]))],
    ["Des-HTML", (t) => { const d = document.createElement("textarea"); d.innerHTML = t; return d.value; }],
    ["Cadena JSON", (t) => JSON.stringify(t)],
    ["Regex", (t) => t.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&")]
  ] },
  { id: "base", name: "Bases numéricas", icon: "hash", desc: "Decimal, hex, binario, octal", actions: [
    ["Convertir", (t) => lines(t).filter((l) => l.trim()).map((l) => {
      const s = l.trim().toLowerCase();
      const n = s.startsWith("0x") ? BigInt(s) : s.startsWith("0b") ? BigInt(s) : s.startsWith("0o") ? BigInt(s) : BigInt(s.replace(/[_,]/g, ""));
      return `${l.trim()}\n  dec ${n.toString(10)}\n  hex 0x${n.toString(16)}\n  bin 0b${n.toString(2)}\n  oct 0o${n.toString(8)}`;
    }).join("\n\n")]
  ] },
  { id: "http", name: "Cliente HTTP", icon: "request", desc: "Prueba APIs REST (sin CORS)", custom: "http" },
  { id: "csv", name: "CSV y tablas", icon: "table", desc: "CSV ⇄ JSON y tabla Markdown", actions: [
    ["CSV → JSON", (t) => { const rows = parseCsv(t); const [head, ...body] = rows; return JSON.stringify(body.map((r) => Object.fromEntries(head.map((h, i) => [h.trim(), csvValue((r[i] ?? "").trim())]))), null, 2); }],
    ["JSON → CSV", (t) => toCsv(JSON.parse(t))],
    ["→ Tabla Markdown", (t) => mdTable(t.trim().startsWith("[") || t.trim().startsWith("{") ? parseCsv(toCsv(JSON.parse(t))) : parseCsv(t))]
  ] },
  { id: "yaml", name: "YAML ⇄ JSON", icon: "file-text", desc: "Convierte y valida", actions: [
    ["YAML → JSON", async (t) => { const Y = await import("yaml"); return JSON.stringify(Y.parse(t), null, 2); }],
    ["JSON → YAML", async (t) => { const Y = await import("yaml"); return Y.stringify(JSON.parse(t)); }]
  ] },
  { id: "sql", name: "SQL", icon: "database", desc: "Formatear consultas", actions: [
    ["Formatear", async (t) => { const { format } = await import("sql-formatter"); return format(t, { language: "sql", keywordCase: "upper", tabWidth: 2 }); }],
    ["PostgreSQL", async (t) => { const { format } = await import("sql-formatter"); return format(t, { language: "postgresql", keywordCase: "upper", tabWidth: 2 }); }],
    ["MySQL", async (t) => { const { format } = await import("sql-formatter"); return format(t, { language: "mysql", keywordCase: "upper", tabWidth: 2 }); }],
    ["SQLite", async (t) => { const { format } = await import("sql-formatter"); return format(t, { language: "sqlite", keywordCase: "upper", tabWidth: 2 }); }],
    ["Minificar", (t) => t.replace(/--.*$/gm, "").replace(/\s+/g, " ").trim()]
  ] },
  { id: "regex", name: "Probador de regex", icon: "regex", desc: "Coincidencias y grupos en vivo", custom: "regex" },
  { id: "calc", name: "Calculadora", icon: "calculator", desc: "Expresiones, hex, binario y bits", custom: "calc" },
  { id: "jsonq", name: "Consultar JSON", icon: "filesearch", desc: "Rutas como users[*].name", custom: "jsonq" },
  { id: "md2html", name: "Markdown → HTML", icon: "code", desc: "Convierte a HTML limpio", actions: [
    ["→ HTML", (t) => renderMd(t, { clean: true }).html.replace(/></g, ">\n<")],
    ["Documento completo", (t) => `<!doctype html>\n<html lang="es">\n<head>\n<meta charset="utf-8" />\n<meta name="viewport" content="width=device-width, initial-scale=1" />\n<title>${esc((t.match(/^#\s+(.+)$/m) || [])[1] || "Documento")}</title>\n</head>\n<body>\n${renderMd(t, { clean: true }).html.replace(/></g, ">\n<")}\n</body>\n</html>`]
  ] },
  { id: "aes", name: "Cifrar texto", icon: "key", desc: "AES-256 con contraseña", custom: "aes" },
  { id: "img64", name: "Imagen → Base64", icon: "image", desc: "Data URI para CSS y HTML", custom: "img64" },
  { id: "scale", name: "Escala de colores", icon: "swatch", desc: "Tonos 50–950 desde un color", custom: "scale" },
  { id: "shadow", name: "Sombras CSS", icon: "box", desc: "Diseña box-shadow", custom: "shadow" },
  { id: "snippets", name: "Mis snippets", icon: "zap", desc: "Fragmentos de código propios", custom: "snippets" },
  { id: "curl", name: "cURL → código", icon: "terminal", desc: "fetch, axios, Python, Node y HTTPie", custom: "curl" },
  { id: "gitignore", name: ".gitignore", icon: "branch", desc: "Combina plantillas por tecnología", custom: "gitignore" },
  { id: "docker", name: "Docker", icon: "layers", desc: "Dockerfile, compose y .dockerignore", custom: "docker" },
  { id: "chmod", name: "Permisos chmod", icon: "unlock", desc: "Octal ⇄ rwx con bits especiales", custom: "chmod" },
  { id: "httpcodes", name: "Códigos HTTP", icon: "server", desc: "Qué significa cada estado", custom: "httpcodes" },
  { id: "mock", name: "Datos de prueba", icon: "wand", desc: "JSON, CSV o SQL con datos falsos", custom: "mock" },
  { id: "tz", name: "Zonas horarias", icon: "globe", desc: "La misma hora en todo el mundo", custom: "tz" },
  { id: "semver", name: "Versiones semver", icon: "rocket", desc: "Rangos, comparar e incrementar", custom: "semver" },
  { id: "types", name: "JSON → tipos", icon: "json", desc: "TypeScript, Zod, Rust, Go y Python", custom: "types" },
  { id: "sqlgen", name: "JSON → SQL", icon: "database", desc: "CREATE TABLE e INSERT por dialecto", custom: "sqlgen" },
  { id: "contrast", name: "Contraste WCAG", icon: "contrast", desc: "AA y AAA con vista previa", custom: "contrast" },
  { id: "svg", name: "SVG", icon: "vector", desc: "Optimiza, data URI y componente React", custom: "svg" },
  { id: "minify", name: "Minificar", icon: "minimize", desc: "CSS, HTML, JSON y SQL", custom: "minify" },
  { id: "env", name: ".env", icon: "sliders", desc: "Valida y convierte a JSON o compose", custom: "env" },
  { id: "cidr", name: "Subredes IPv4", icon: "network", desc: "CIDR, máscaras, rangos y división", custom: "cidr" },
  { id: "commit", name: "Commit convencional", icon: "commit", desc: "Mensajes feat, fix… con vista previa", custom: "commit" },
  { id: "clamp", name: "Tipografía fluida", icon: "text-size", desc: "clamp() y escala modular", custom: "clamp" },
  { id: "unicode", name: "Inspector Unicode", icon: "pilcrow", desc: "Caracteres invisibles y confusables", custom: "unicode" },
  { id: "cron", name: "Cron", icon: "timer", desc: "Explica y calcula próximas ejecuciones", custom: "cron" },
  { id: "qr", name: "Código QR", icon: "qr", desc: "Genera QR de URL o texto", custom: "qr" },
  { id: "gradient", name: "Gradientes CSS", icon: "brush", desc: "Diseña y copia el CSS", custom: "gradient" },
  { id: "units", name: "Unidades CSS", icon: "ruler", desc: "px ⇄ rem ⇄ em ⇄ pt ⇄ %", custom: "units" },
  { id: "color", name: "Colores", icon: "palette", desc: "HEX, RGB, HSL y selector", custom: "color" },
  { id: "time", name: "Fechas y timestamps", icon: "history", desc: "Unix ⇄ fecha legible", custom: "time" },
  { id: "uuid", name: "UUID", icon: "zap", desc: "Generar identificadores v4", custom: "uuid" },
  { id: "password", name: "Contraseñas", icon: "lock", desc: "Aleatorias y seguras", custom: "password" },
  { id: "lorem", name: "Lorem ipsum", icon: "file-text", desc: "Texto de relleno", custom: "lorem" },
  { id: "diff", name: "Comparar textos", icon: "replace", desc: "Diferencias entre dos textos", custom: "diff" }
];

function toTs(value, name = "Root") {
  const out = [];
  const typeOf = (v, key) => {
    if (v === null) return "null";
    if (Array.isArray(v)) return v.length ? `${typeOf(v[0], key)}[]` : "unknown[]";
    if (typeof v === "object") { const n = key.replace(/(^|[_-])(\w)/g, (_, __, c) => c.toUpperCase()).replace(/s$/, ""); emit(n || "Item", v); return n || "Item"; }
    return typeof v;
  };
  const emit = (n, obj) => {
    const body = Object.entries(obj).map(([k, v]) => `  ${/^[A-Za-z_$][\w$]*$/.test(k) ? k : JSON.stringify(k)}: ${typeOf(v, k)};`).join("\n");
    out.push(`export interface ${n} {\n${body}\n}`);
  };
  if (Array.isArray(value)) typeOf(value, name);
  else emit(name, value);
  return [...new Set(out)].reverse().join("\n\n");
}

/* ------------------------------------------------------------------ */
/* Interfaz                                                            */
/* ------------------------------------------------------------------ */

let root;

export function init(el) {
  root = el;
  // El catálogo ligero (tools-meta.js) debe coincidir con las implementaciones.
  const metaIds = TOOL_META.map((t) => t.id).join(",");
  if (metaIds !== TOOLS.map((t) => t.id).join(",")) console.error("tools-meta.js no coincide con tools.js");
  renderGrid();
}

export function list() {
  return TOOLS;
}

function renderGrid() {
  root.innerHTML = `
    <div class="tools">
      <p class="tools-intro">Utilidades sin conexión. Usa la selección del editor como entrada e inserta el resultado.</p>
      <div class="tools-grid">
        ${TOOLS.map((t) => `<button class="tool-card" data-tool="${t.id}"><span class="tool-ic">${icon(t.icon, 20)}</span><b>${esc(t.name)}</b><small>${esc(t.desc)}</small></button>`).join("")}
      </div>
    </div>`;
  root.onclick = (e) => {
    const card = e.target.closest("[data-tool]");
    if (card) open(card.dataset.tool);
  };
}

export function open(id) {
  const tool = TOOLS.find((t) => t.id === id);
  if (!tool) return;
  root.innerHTML = `
    <div class="tool">
      <div class="tool-head">
        <button class="icon-btn" data-act="back" aria-label="Volver">${icon("left", 20)}</button>
        <span class="tool-ic">${icon(tool.icon, 18)}</span>
        <div><b>${esc(tool.name)}</b><small>${esc(tool.desc)}</small></div>
      </div>
      <div class="tool-body"></div>
    </div>`;
  const body = $(".tool-body", root);
  root.onclick = (e) => {
    if (e.target.closest('[data-act="back"]')) renderGrid();
  };
  if (tool.custom) CUSTOM[tool.custom](body);
  else transformTool(body, tool);
}

export function showGrid() {
  if (root?.querySelector(".tool")) renderGrid();
}

export function back() {
  if (root?.querySelector(".tool")) { renderGrid(); return true; }
  return false;
}

function ioButtons() {
  return `<div class="tool-out-actions">
    <button class="chip" data-out="copy">${icon("copy", 14)}Copiar</button>
    <button class="chip" data-out="insert">${icon("enter", 14)}Insertar</button>
    <button class="chip" data-out="replace">${icon("replace", 14)}Reemplazar selección</button>
  </div>`;
}

function wireOutput(body, getText) {
  body.addEventListener("click", async (e) => {
    const act = e.target.closest("[data-out]")?.dataset.out;
    if (!act) return;
    const text = getText();
    if (!text) return toast("No hay resultado");
    if (act === "copy") { await call("clipboard.set", { text }); return toast("Copiado"); }
    if (!editor.active()) return toast("Abre un archivo en el editor");
    if (act === "insert" || act === "replace") {
      if (editor.isLocked()) editor.setLocked(false);
      editor.insertCode(text, { select: act === "replace" });
      toast(act === "insert" ? "Insertado en el cursor" : "Selección reemplazada");
    }
  });
}

function inputBox(placeholder, rows = 6) {
  return `<div class="tool-in">
    <div class="tool-in-actions">
      <button class="chip" data-in="selection">${icon("select", 14)}Usar selección</button>
      <button class="chip" data-in="paste">${icon("paste", 14)}Pegar</button>
      <button class="chip" data-in="clear">${icon("x", 14)}Limpiar</button>
    </div>
    <textarea class="tool-text mono" rows="${rows}" placeholder="${esc(placeholder)}" spellcheck="false" autocapitalize="off" autocorrect="off"></textarea>
  </div>`;
}

function wireInput(body, onChange) {
  body.addEventListener("click", async (e) => {
    const act = e.target.closest("[data-in]")?.dataset.in;
    if (!act) return;
    const ta = e.target.closest(".tool-in").querySelector("textarea");
    if (act === "selection") ta.value = editor.selection() || editor.textOf(editor.active()) || "";
    if (act === "paste") ta.value = await call("clipboard.get").catch(() => "") || ta.value;
    if (act === "clear") ta.value = "";
    onChange?.();
  });
}

function transformTool(body, tool) {
  body.innerHTML = `
    ${inputBox("Escribe o pega el texto…")}
    <div class="tool-actions">${tool.actions.map(([label], i) => `<button class="btn small ${i === 0 ? "primary" : ""}" data-run="${i}">${esc(label)}</button>`).join("")}</div>
    <div class="tool-out"><pre class="tool-result mono" data-empty="El resultado aparecerá aquí"></pre>${ioButtons()}</div>`;
  const ta = $("textarea", body);
  const out = $(".tool-result", body);
  let result = "";
  wireInput(body);
  wireOutput(body, () => result);
  body.addEventListener("click", async (e) => {
    const btn = e.target.closest("[data-run]");
    if (!btn) return;
    for (const b of body.querySelectorAll("[data-run]")) b.classList.toggle("primary", b === btn);
    try {
      result = String(await tool.actions[Number(btn.dataset.run)][1](ta.value));
      out.classList.remove("err");
      out.textContent = result || tt("(vacío)");
    } catch (err) {
      result = "";
      out.classList.add("err");
      out.textContent = tr(err.message || String(err));
    }
  });
}

const CUSTOM = {
  regex(body) {
    body.innerHTML = `
      <div class="search-box"><span class="mono muted">/</span><input class="rx-pattern mono" placeholder="patrón" autocapitalize="off" autocorrect="off" spellcheck="false"/><span class="mono muted">/</span><input class="rx-flags mono" value="g" style="max-width:56px"/></div>
      ${inputBox("Texto de prueba…", 7)}
      <div class="tool-out"><div class="rx-result mono"></div><pre class="tool-result mono rx-groups"></pre></div>`;
    const pat = $(".rx-pattern", body), flags = $(".rx-flags", body), ta = $("textarea", body);
    const res = $(".rx-result", body), groups = $(".rx-groups", body);
    const run = () => {
      if (!pat.value) { res.textContent = ""; groups.textContent = tt("Escribe un patrón."); return; }
      let re;
      try { re = new RegExp(pat.value, flags.value.includes("g") ? flags.value : flags.value + "g"); } catch (e) { groups.textContent = tr(e.message); groups.classList.add("err"); res.textContent = ""; return; }
      groups.classList.remove("err");
      const text = ta.value;
      let html = "", last = 0, n = 0;
      const info = [];
      for (const m of text.matchAll(re)) {
        if (m[0] === "" && n > 2000) break;
        html += esc(text.slice(last, m.index)) + `<mark>${esc(m[0]) || "∅"}</mark>`;
        last = m.index + m[0].length;
        if (n < 50) info.push(`#${n + 1} "${m[0]}" @${m.index}${m.length > 1 ? "\n" + m.slice(1).map((g, i) => `   $${i + 1} = ${g === undefined ? "—" : JSON.stringify(g)}`).join("\n") : ""}${m.groups ? "\n" + Object.entries(m.groups).map(([k, v]) => `   ${k} = ${JSON.stringify(v)}`).join("\n") : ""}`);
        n++;
      }
      res.innerHTML = html + esc(text.slice(last));
      groups.textContent = n ? `${n === 1 ? tt("1 coincidencia") : tt("{0} coincidencias", n)}\n\n${info.join("\n")}` : tt("Sin coincidencias.");
    };
    for (const el of [pat, flags, ta]) el.addEventListener("input", run);
    wireInput(body, run);
    run();
  },

  color(body) {
    body.innerHTML = `
      <div class="color-row"><input type="color" class="color-pick" value="#38bdf8"/><input class="color-in mono field-like" value="#38bdf8" placeholder="#hex, rgb(), hsl(), nombre" autocapitalize="off" spellcheck="false"/></div>
      <div class="color-swatch"></div>
      <div class="color-values"></div>`;
    const pick = $(".color-pick", body), input = $(".color-in", body);
    const run = () => {
      const c = parseColor(input.value);
      if (!c) { $(".color-values", body).innerHTML = `<p class="muted">Color no válido.</p>`; return; }
      $(".color-swatch", body).style.background = input.value;
      pick.value = c.hex.slice(0, 7);
      const contrastW = contrast(c, 255), contrastB = contrast(c, 0);
      $(".color-values", body).innerHTML = [["HEX", c.hex], ["RGB", c.rgb], ["HSL", c.hsl], ["CSS var", `--color: ${c.hex};`]]
        .map(([k, v]) => `<button class="kv" data-copy="${esc(v)}"><span>${k}</span><code>${esc(v)}</code>${icon("copy", 14)}</button>`).join("")
        + `<p class="muted small-note">Contraste con blanco ${contrastW.toFixed(2)}:1 · con negro ${contrastB.toFixed(2)}:1</p>`;
    };
    const contrast = (c, other) => {
      const lum = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
      const L = 0.2126 * lum(c.r) + 0.7152 * lum(c.g) + 0.0722 * lum(c.b);
      const O = other ? 1 : 0;
      return (Math.max(L, O) + 0.05) / (Math.min(L, O) + 0.05);
    };
    pick.addEventListener("input", () => { input.value = pick.value; run(); });
    input.addEventListener("input", run);
    body.addEventListener("click", async (e) => {
      const b = e.target.closest("[data-copy]");
      if (b) { await call("clipboard.set", { text: b.dataset.copy }); toast("Copiado"); }
    });
    const sel = editor.selection();
    if (sel && parseColor(sel)) input.value = sel.trim();
    run();
  },

  time(body) {
    body.innerHTML = `
      <div class="tool-actions"><button class="btn small primary" data-now>Ahora</button></div>
      <input class="time-in mono field-like" placeholder="1735689600, 1735689600000 o 2026-01-01T10:00" autocapitalize="off" spellcheck="false"/>
      <div class="color-values time-values"></div>`;
    const input = $(".time-in", body);
    const run = () => {
      const v = input.value.trim();
      let d;
      if (/^-?\d+(\.\d+)?$/.test(v)) d = new Date(v.length > 11 ? Number(v) : Number(v) * 1000);
      else d = new Date(v);
      if (!v || Number.isNaN(d.getTime())) { $(".time-values", body).innerHTML = `<p class="muted">Introduce un timestamp o una fecha.</p>`; return; }
      const rel = Math.round((d - Date.now()) / 1000);
      const abs = Math.abs(rel);
      const rtf = new Intl.RelativeTimeFormat(locale(), { numeric: "auto" });
      const relTxt = abs < 60 ? rtf.format(rel, "second") : abs < 3600 ? rtf.format(Math.round(rel / 60), "minute") : abs < 86400 ? rtf.format(Math.round(rel / 3600), "hour") : rtf.format(Math.round(rel / 86400), "day");
      $(".time-values", body).innerHTML = [["Unix (s)", Math.floor(d / 1000)], ["Unix (ms)", d.getTime()], ["ISO 8601", d.toISOString()], ["Local", d.toLocaleString(locale())], ["UTC", d.toUTCString()], ["Relativo", relTxt]]
        .map(([k, val]) => `<button class="kv" data-copy="${esc(String(val))}"><span>${k}</span><code>${esc(String(val))}</code>${icon("copy", 14)}</button>`).join("");
    };
    input.addEventListener("input", run);
    body.addEventListener("click", async (e) => {
      if (e.target.closest("[data-now]")) { input.value = String(Math.floor(Date.now() / 1000)); run(); }
      const b = e.target.closest("[data-copy]");
      if (b) { await call("clipboard.set", { text: b.dataset.copy }); toast("Copiado"); }
    });
    input.value = String(Math.floor(Date.now() / 1000));
    run();
  },

  http(body) {
    const KEY = "aurelius.mobile.http.v1";
    let saved = {};
    try { saved = JSON.parse(localStorage.getItem(KEY)) || {}; } catch { /* nada */ }
    body.innerHTML = `
      <div class="http-line">
        <select class="http-method field-like">${["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD"].map((m) => `<option ${saved.method === m ? "selected" : ""}>${m}</option>`).join("")}</select>
        <input class="http-url field-like mono" placeholder="https://api.github.com/zen" value="${esc(saved.url || "https://api.github.com/zen")}" autocapitalize="off" autocorrect="off" spellcheck="false" inputmode="url"/>
      </div>
      <details class="http-more" ${saved.headers || saved.body ? "open" : ""}>
        <summary>Cabeceras y cuerpo</summary>
        <textarea class="tool-text mono http-headers" rows="3" placeholder="Authorization: Bearer …&#10;Content-Type: application/json" spellcheck="false" autocapitalize="off">${esc(saved.headers || "")}</textarea>
        <textarea class="tool-text mono http-body" rows="5" placeholder='{"clave": "valor"}' spellcheck="false" autocapitalize="off">${esc(saved.body || "")}</textarea>
      </details>
      <div class="tool-actions"><button class="btn small primary" data-send>${icon("send", 15)} Enviar</button><button class="btn small" data-curl>Copiar como cURL</button></div>
      <div class="http-meta"></div>
      <div class="tool-out"><pre class="tool-result mono" data-empty="El resultado aparecerá aquí"></pre>${ioButtons()}</div>`;
    let result = "";
    const val = (sel) => $(sel, body).value;
    const headersObj = () => Object.fromEntries(val(".http-headers").split("\n").map((l) => l.trim()).filter((l) => l.includes(":")).map((l) => [l.slice(0, l.indexOf(":")).trim(), l.slice(l.indexOf(":") + 1).trim()]));
    wireOutput(body, () => result);
    let current = null;
    body.addEventListener("click", async (e) => {
      if (e.target.closest("[data-curl]")) {
        const h = Object.entries(headersObj()).map(([k, v]) => ` -H ${JSON.stringify(`${k}: ${v}`)}`).join("");
        const b = val(".http-body") && val(".http-method") !== "GET" ? ` --data ${JSON.stringify(val(".http-body"))}` : "";
        await call("clipboard.set", { text: `curl -X ${val(".http-method")} ${JSON.stringify(val(".http-url"))}${h}${b}` });
        return toast("Comando cURL copiado");
      }
      if (!e.target.closest("[data-send]")) return;
      if (current) { current.abort(); return; }
      const method = val(".http-method"), url = val(".http-url").trim();
      if (!/^https?:\/\//.test(url)) return toast("La URL debe empezar por http:// o https://");
      try { localStorage.setItem(KEY, JSON.stringify({ method, url, headers: val(".http-headers"), body: val(".http-body") })); } catch { /* nada */ }
      const btn = $("[data-send]", body);
      btn.innerHTML = `${icon("stop", 15)} Cancelar`;
      const meta = $(".http-meta", body), out = $(".tool-result", body);
      out.classList.remove("err");
      out.textContent = "";
      meta.innerHTML = `<span class="muted">Enviando…</span>`;
      const t0 = performance.now();
      let status = 0, headers = {}, text = "";
      const hdrs = headersObj();
      if (val(".http-body") && !Object.keys(hdrs).some((k) => k.toLowerCase() === "content-type")) hdrs["Content-Type"] = "application/json";
      try {
        current = httpStream({ url, method, headers: hdrs, body: method === "GET" || method === "HEAD" ? null : val(".http-body") || null, onStatus: (st, h) => { status = st; headers = h; }, onData: (c) => { text += c; } });
        await current.done;
        const ms = Math.round(performance.now() - t0);
        let pretty = text;
        try { pretty = JSON.stringify(JSON.parse(text), null, 2); } catch { /* no es JSON */ }
        result = pretty;
        const cls = status < 300 ? "ok" : status < 400 ? "warn" : "bad";
        meta.innerHTML = `<span class="http-status ${cls}">${status}</span><span>${ms} ms</span><span>${(new TextEncoder().encode(text).length / 1024).toFixed(1)} KB</span><details><summary>${Object.keys(headers).length} cabeceras</summary><pre class="mono">${esc(Object.entries(headers).map(([k, v]) => `${k}: ${v}`).join("\n"))}</pre></details>`;
        out.textContent = pretty || tt("(sin cuerpo)");
      } catch (err) {
        result = "";
        out.classList.add("err");
        out.textContent = err.message === "abortado" ? tt("Cancelado.") : tt("Error: {0}", tr(err.message));
        meta.innerHTML = "";
      } finally {
        current = null;
        btn.innerHTML = `${icon("send", 15)} Enviar`;
      }
    });
  },

  cron(body) {
    body.innerHTML = `
      <input class="cron-in field-like mono" value="*/15 9-18 * * 1-5" placeholder="min hora día mes día-semana" autocapitalize="off" spellcheck="false"/>
      <div class="tool-in-actions">${["0 * * * *", "*/5 * * * *", "0 9 * * 1-5", "30 2 * * 0", "0 0 1 * *", "@daily"].map((x) => `<button class="chip mono" data-cron="${x}">${x}</button>`).join("")}</div>
      <div class="cron-out"></div>`;
    const input = $(".cron-in", body);
    const run = () => {
      const out = $(".cron-out", body);
      try {
        const c = cronParse(input.value);
        const next = cronNext(c);
        out.innerHTML = `<p class="cron-desc">${esc(cronDescribe(c).replace(/^./, (x) => x.toUpperCase()))}.</p>
          <div class="color-values">${next.map((d) => `<div class="kv"><span>${esc(d.toLocaleDateString(locale(), { weekday: "short", day: "numeric", month: "short" }))}</span><code>${esc(d.toLocaleTimeString(locale(), { hour: "2-digit", minute: "2-digit" }))}</code></div>`).join("") || `<p class="muted">No se ejecuta en el próximo año.</p>`}</div>`;
      } catch (err) {
        out.innerHTML = `<p class="tool-result err">${esc(tr(err.message))}</p>`;
      }
    };
    input.addEventListener("input", run);
    body.addEventListener("click", (e) => { const b = e.target.closest("[data-cron]"); if (b) { input.value = b.dataset.cron; run(); } });
    run();
  },

  async qr(body) {
    body.innerHTML = `${inputBox("URL o texto para el código QR", 3)}
      <div class="seg small qr-ec">${["L", "M", "Q", "H"].map((l) => `<button data-ec="${l}" class="${l === "M" ? "on" : ""}">${l}</button>`).join("")}</div>
      <div class="qr-box"></div>
      <div class="tool-out-actions"><button class="chip" data-qr="svg">${icon("copy", 14)}Copiar SVG</button><button class="chip" data-qr="insert">${icon("enter", 14)}Insertar SVG en el editor</button></div>`;
    const ta = $("textarea", body);
    ta.value = editor.selection() || "https://github.com/MatiasFrutos/Aurelius-IDE";
    let ec = "M", svg = "";
    const qrcode = (await import("qrcode-generator")).default;
    const run = () => {
      const box = $(".qr-box", body);
      try {
        const qr = qrcode(0, ec);
        qr.addData(ta.value || " ", "Byte");
        qr.make();
        svg = qr.createSvgTag({ cellSize: 6, margin: 3, scalable: true });
        box.innerHTML = svg;
      } catch {
        svg = "";
        box.innerHTML = `<p class="muted">Texto demasiado largo para un QR.</p>`;
      }
    };
    ta.addEventListener("input", run);
    wireInput(body, run);
    body.addEventListener("click", async (e) => {
      const b = e.target.closest("[data-ec]");
      if (b) { ec = b.dataset.ec; for (const x of body.querySelectorAll("[data-ec]")) x.classList.toggle("on", x === b); run(); }
      const q = e.target.closest("[data-qr]")?.dataset.qr;
      if (q === "svg") { await call("clipboard.set", { text: svg }); toast("SVG copiado"); }
      if (q === "insert") { if (!editor.active()) return toast("Abre un archivo"); editor.insert(svg); toast("SVG insertado"); }
    });
    run();
  },

  gradient(body) {
    body.innerHTML = `
      <div class="grad-preview"></div>
      <div class="seg small grad-type"><button data-gt="linear" class="on">Lineal</button><button data-gt="radial">Radial</button><button data-gt="conic">Cónico</button></div>
      <div class="grad-stops">${["#38bdf8", "#a78bfa", "#f472b6"].map((c, i) => `<label class="grad-stop"><input type="color" value="${c}" data-stop="${i}"/><input type="checkbox" ${i < 2 ? "checked disabled" : ""} data-use="${i}"/></label>`).join("")}</div>
      <label class="set-row"><span><b>Ángulo</b></span><input type="range" min="0" max="360" value="135" class="grad-angle"/><output class="mono">135°</output></label>
      <div class="tool-out"><pre class="tool-result mono" data-empty="El resultado aparecerá aquí"></pre>${ioButtons()}</div>`;
    let type = "linear", result = "";
    const run = () => {
      const stops = [...body.querySelectorAll("[data-stop]")].filter((el, i) => body.querySelector(`[data-use="${i}"]`).checked).map((el) => el.value);
      const angle = $(".grad-angle", body).value;
      $("output", body).textContent = `${angle}°`;
      const css = type === "linear" ? `linear-gradient(${angle}deg, ${stops.join(", ")})` : type === "radial" ? `radial-gradient(circle at center, ${stops.join(", ")})` : `conic-gradient(from ${angle}deg, ${stops.join(", ")}, ${stops[0]})`;
      $(".grad-preview", body).style.background = css;
      result = `background: ${css};`;
      $(".tool-result", body).textContent = result;
    };
    body.addEventListener("input", run);
    body.addEventListener("click", (e) => {
      const b = e.target.closest("[data-gt]");
      if (b) { type = b.dataset.gt; for (const x of body.querySelectorAll("[data-gt]")) x.classList.toggle("on", x === b); run(); }
    });
    wireOutput(body, () => result);
    run();
  },

  units(body) {
    body.innerHTML = `
      <div class="http-line"><input class="u-val field-like mono" value="24" inputmode="decimal"/><select class="u-from field-like">${["px", "rem", "em", "pt", "%", "vw"].map((u) => `<option>${u}</option>`).join("")}</select></div>
      <label class="set-row"><span><b>Tamaño base</b><small>font-size raíz</small></span><input class="u-base field-like mono" value="16" inputmode="decimal" style="max-width:90px"/></label>
      <label class="set-row"><span><b>Ancho de pantalla</b><small>para vw</small></span><input class="u-vw field-like mono" value="1440" inputmode="decimal" style="max-width:90px"/></label>
      <div class="color-values u-out"></div>`;
    const run = () => {
      const v = parseFloat($(".u-val", body).value), base = parseFloat($(".u-base", body).value) || 16, vw = parseFloat($(".u-vw", body).value) || 1440;
      const from = $(".u-from", body).value;
      if (!Number.isFinite(v)) { $(".u-out", body).innerHTML = ""; return; }
      const px = { px: v, rem: v * base, em: v * base, pt: v * (96 / 72), "%": (v / 100) * base, vw: (v / 100) * vw }[from];
      const r = (n) => String(Math.round(n * 10000) / 10000);
      $(".u-out", body).innerHTML = [["px", `${r(px)}px`], ["rem", `${r(px / base)}rem`], ["em", `${r(px / base)}em`], ["pt", `${r(px * 72 / 96)}pt`], ["%", `${r((px / base) * 100)}%`], ["vw", `${r((px / vw) * 100)}vw`]]
        .map(([k, x]) => `<button class="kv" data-copy="${x}"><span>${k}</span><code>${x}</code>${icon("copy", 14)}</button>`).join("");
    };
    body.addEventListener("input", run);
    body.addEventListener("click", async (e) => { const b = e.target.closest("[data-copy]"); if (b) { await call("clipboard.set", { text: b.dataset.copy }); toast("Copiado"); } });
    run();
  },

  calc(body) {
    const HKEY = "aurelius.mobile.calc.v1";
    let hist = [];
    try { hist = JSON.parse(localStorage.getItem(HKEY)) || []; } catch { /* nada */ }
    body.innerHTML = `
      <input class="calc-in field-like mono" placeholder="(0xff + 2 ** 10) / 3" autocapitalize="off" autocorrect="off" spellcheck="false" inputmode="text" enterkeyhint="done"/>
      <div class="calc-pad">${["7", "8", "9", "/", "(", "4", "5", "6", "*", ")", "1", "2", "3", "-", "**", "0", ".", "ans", "+", "%", "&", "|", "^", "<<", ">>"].map((k) => `<button class="calc-k mono" data-k="${k}">${k === "*" ? "×" : k === "/" ? "÷" : k}</button>`).join("")}</div>
      <div class="tool-actions"><button class="btn small" data-calc="clear">C</button><button class="btn small" data-calc="back">⌫</button><button class="btn small primary" data-calc="eq">=</button></div>
      <div class="color-values calc-out"></div>
      <div class="calc-hist"></div>`;
    const input = $(".calc-in", body);
    let ans = hist[0]?.v ?? 0;
    const show = () => {
      const out = $(".calc-out", body);
      if (!input.value.trim()) { out.innerHTML = ""; return null; }
      try {
        const v = calc(input.value, ans);
        const rows = [["=", Number.isInteger(v) ? String(v) : String(+v.toPrecision(15))]];
        if (Number.isInteger(v) && Math.abs(v) < 2 ** 53) {
          const n = BigInt(v), u = n < 0n ? (n & 0xFFFFFFFFFFFFFFFFn) : n;
          rows.push(["hex", `0x${u.toString(16)}`], ["bin", `0b${u.toString(2)}`], ["oct", `0o${u.toString(8)}`]);
        }
        out.innerHTML = rows.map(([k, x]) => `<button class="kv" data-copy="${esc(x)}"><span>${k}</span><code>${esc(x)}</code>${icon("copy", 14)}</button>`).join("");
        return v;
      } catch (err) {
        out.innerHTML = `<p class="muted">${esc(tr(err.message))}</p>`;
        return null;
      }
    };
    const drawHist = () => {
      $(".calc-hist", body).innerHTML = hist.slice(0, 8).map((h, i) => `<button class="calc-h mono" data-h="${i}"><span>${esc(h.e)}</span><b>= ${esc(String(+(+h.v).toPrecision(12)))}</b></button>`).join("");
    };
    const commit = () => {
      const v = show();
      if (v === null) return;
      hist = [{ e: input.value, v }, ...hist.filter((h) => h.e !== input.value)].slice(0, 30);
      try { localStorage.setItem(HKEY, JSON.stringify(hist)); } catch { /* nada */ }
      ans = v;
      drawHist();
    };
    input.addEventListener("input", show);
    input.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); commit(); } });
    body.addEventListener("click", async (e) => {
      const k = e.target.closest("[data-k]")?.dataset.k;
      if (k) { input.value += k; show(); return; }
      const c = e.target.closest("[data-calc]")?.dataset.calc;
      if (c === "clear") { input.value = ""; show(); }
      if (c === "back") { input.value = input.value.slice(0, -1); show(); }
      if (c === "eq") commit();
      const h = e.target.closest("[data-h]");
      if (h) { input.value = hist[Number(h.dataset.h)].e; show(); }
      const cp = e.target.closest("[data-copy]");
      if (cp) { await call("clipboard.set", { text: cp.dataset.copy }); toast(tt("Copiado")); }
    });
    drawHist();
  },

  jsonq(body) {
    body.innerHTML = `
      ${inputBox('{"users":[{"name":"Ana"},{"name":"Luis"}]}', 6)}
      <input class="jq-path field-like mono" value="users[*].name" placeholder="users[0].name" autocapitalize="off" autocorrect="off" spellcheck="false"/>
      <div class="tool-out"><pre class="tool-result mono" data-empty="El resultado aparecerá aquí"></pre>${ioButtons()}</div>`;
    const ta = $("textarea", body), path = $(".jq-path", body), out = $(".tool-result", body);
    let result = "";
    const run = () => {
      if (!ta.value.trim()) { out.textContent = ""; result = ""; return; }
      try {
        const v = jsonQuery(JSON.parse(ta.value), path.value);
        result = v === undefined ? "" : JSON.stringify(v, null, 2);
        out.classList.remove("err");
        out.textContent = v === undefined ? tt("Sin resultados.") : result;
      } catch (err) {
        result = "";
        out.classList.add("err");
        out.textContent = tr(err.message);
      }
    };
    ta.addEventListener("input", run);
    path.addEventListener("input", run);
    wireInput(body, run);
    wireOutput(body, () => result);
  },

  aes(body) {
    body.innerHTML = `
      <input class="aes-pass field-like" type="password" placeholder="Contraseña" autocomplete="new-password"/>
      ${inputBox("Texto a cifrar o texto cifrado (aurelius:aes1:…)", 5)}
      <div class="tool-actions"><button class="btn small primary" data-aes="enc">${icon("lock", 15)} Cifrar</button><button class="btn small" data-aes="dec">${icon("unlock", 15)} Descifrar</button></div>
      <div class="tool-out"><pre class="tool-result mono" data-empty="El resultado aparecerá aquí"></pre>${ioButtons()}</div>
      <p class="muted small-note">AES-256-GCM con PBKDF2 (210 000 iteraciones). Sin la contraseña no se puede recuperar.</p>`;
    let result = "";
    wireInput(body);
    wireOutput(body, () => result);
    body.addEventListener("click", async (e) => {
      const act = e.target.closest("[data-aes]")?.dataset.aes;
      if (!act) return;
      const pass = $(".aes-pass", body).value, text = $("textarea", body).value, out = $(".tool-result", body);
      if (!pass) return toast(tt("Escribe una contraseña"));
      try {
        result = act === "enc" ? await aesEncrypt(text, pass) : await aesDecrypt(text, pass);
        out.classList.remove("err");
        out.textContent = result;
      } catch (err) {
        result = "";
        out.classList.add("err");
        out.textContent = tr(err.message);
      }
    });
  },

  async img64(body) {
    body.innerHTML = `
      <div class="tool-actions"><button class="btn small primary" data-img="pick">${icon("image", 15)} Elegir imagen del proyecto</button><button class="btn small" data-img="import">${icon("download", 15)} Importar al proyecto</button></div>
      <div class="img-prev"></div>
      <div class="color-values img-out"></div>`;
    const pick = async () => {
      const files = (await nfs.tree(session.project, 20000).catch(() => [])).filter((f) => /\.(png|jpe?g|gif|webp|svg|ico|bmp|avif)$/i.test(f));
      if (!files.length) return toast(tt("No hay imágenes en el proyecto"));
      const path = await sheet({ title: tt("Elegir imagen del proyecto"), items: files.slice(0, 200).map((f) => ({ label: f.split("/").pop(), hint: f, raw: true, value: f, icon: "image" })) });
      if (path) await load(path);
    };
    const load = async (path) => {
      const ext = path.split(".").pop().toLowerCase();
      const mime = { jpg: "image/jpeg", jpeg: "image/jpeg", svg: "image/svg+xml", ico: "image/x-icon" }[ext] || `image/${ext}`;
      const { b64, size } = await nfs.readB64(path);
      const uri = `data:${mime};base64,${b64}`;
      $(".img-prev", body).innerHTML = `<img src="${uri}" alt=""/><small>${esc(path.split("/").pop())} · ${(size / 1024).toFixed(1)} KB${size > 150_000 ? ` · ${esc(tt("grande: mejor como archivo"))}` : ""}</small>`;
      $(".img-out", body).innerHTML = [["Data URI", uri], ["CSS", `background-image: url("${uri}");`], ["HTML", `<img src="${uri}" alt="" />`], ["Base64", b64]]
        .map(([k, v]) => `<button class="kv" data-copy="${esc(v)}"><span>${k}</span><code>${esc(v.slice(0, 60))}…</code>${icon("copy", 14)}</button>`).join("");
    };
    body.addEventListener("click", async (e) => {
      const act = e.target.closest("[data-img]")?.dataset.img;
      if (act === "pick") pick();
      if (act === "import") {
        try {
          const files = await call("import.files", { dest: session.project });
          if (files?.length) await load(files[0]);
        } catch (err) { toast(err.message, { kind: "error" }); }
      }
      const cp = e.target.closest("[data-copy]");
      if (cp) { await call("clipboard.set", { text: cp.dataset.copy }); toast(tt("Copiado")); }
    });
  },

  scale(body) {
    body.innerHTML = `
      <div class="color-row"><input type="color" class="color-pick" value="#38bdf8"/><input class="color-in field-like mono" value="#38bdf8" autocapitalize="off" spellcheck="false"/><input class="sc-name field-like mono" value="primary" style="max-width:120px" autocapitalize="off" spellcheck="false"/></div>
      <div class="scale-grid"></div>
      <div class="tool-out"><pre class="tool-result mono" data-empty="El resultado aparecerá aquí"></pre>${ioButtons()}</div>
      <div class="seg small sc-fmt"><button data-fmt="css" class="on">CSS</button><button data-fmt="tw">Tailwind</button><button data-fmt="json">JSON</button></div>`;
    let fmt = "css", result = "";
    const pickEl = $(".color-pick", body), input = $(".color-in", body), name = $(".sc-name", body);
    const run = () => {
      const c = parseColor(input.value);
      if (!c) { $(".scale-grid", body).innerHTML = `<p class="muted">${esc(tt("Color no válido."))}</p>`; return; }
      pickEl.value = c.hex.slice(0, 7);
      const sc = colorScale(c);
      const nm = (name.value || "color").replace(/[^\w-]/g, "");
      $(".scale-grid", body).innerHTML = sc.map(([n, h]) => `<button class="sc-sw" data-copy="${h}" style="--c:${h}"><i></i><span>${n}</span><code>${h}</code></button>`).join("");
      result = fmt === "css" ? `:root {\n${sc.map(([n, h]) => `  --${nm}-${n}: ${h};`).join("\n")}\n}`
        : fmt === "tw" ? `${nm}: {\n${sc.map(([n, h]) => `  ${n}: "${h}",`).join("\n")}\n}`
        : JSON.stringify(Object.fromEntries(sc), null, 2);
      $(".tool-result", body).textContent = result;
    };
    pickEl.addEventListener("input", () => { input.value = pickEl.value; run(); });
    input.addEventListener("input", run);
    name.addEventListener("input", run);
    body.addEventListener("click", async (e) => {
      const f = e.target.closest("[data-fmt]");
      if (f) { fmt = f.dataset.fmt; for (const x of body.querySelectorAll("[data-fmt]")) x.classList.toggle("on", x === f); run(); }
      const cp = e.target.closest(".sc-sw");
      if (cp) { await call("clipboard.set", { text: cp.dataset.copy }); toast(`${tt("Copiado")} ${cp.dataset.copy}`); }
    });
    wireOutput(body, () => result);
    run();
  },

  shadow(body) {
    const S = [["x", "X", -40, 40, 0], ["y", "Y", -40, 60, 12], ["blur", "Desenfoque", 0, 100, 32], ["spread", "Expansión", -40, 40, -8], ["alpha", "Opacidad", 0, 100, 35]];
    body.innerHTML = `
      <div class="shadow-stage"><div class="shadow-card"></div></div>
      ${S.map(([k, label, min, max, v]) => `<label class="set-row"><span><b>${label}</b></span><input type="range" min="${min}" max="${max}" value="${v}" data-sh="${k}"/><output class="mono">${v}</output></label>`).join("")}
      <div class="color-row"><input type="color" class="sh-color color-pick" value="#000000"/><label class="check-field"><input type="checkbox" class="sh-inset"/><span>inset</span></label><label class="check-field"><input type="checkbox" class="sh-layers" checked/><span>Suave (2 capas)</span></label></div>
      <div class="tool-out"><pre class="tool-result mono" data-empty="El resultado aparecerá aquí"></pre>${ioButtons()}</div>`;
    let result = "";
    const run = () => {
      const v = Object.fromEntries([...body.querySelectorAll("[data-sh]")].map((el) => { el.nextElementSibling.textContent = el.value; return [el.dataset.sh, Number(el.value)]; }));
      const c = parseColor($(".sh-color", body).value);
      const inset = $(".sh-inset", body).checked ? "inset " : "";
      const rgba = (a) => `rgba(${c.r}, ${c.g}, ${c.b}, ${(a / 100).toFixed(2)})`;
      const layers = [`${inset}${v.x}px ${v.y}px ${v.blur}px ${v.spread}px ${rgba(v.alpha)}`];
      if ($(".sh-layers", body).checked) layers.unshift(`${inset}${Math.round(v.x / 4)}px ${Math.round(v.y / 4)}px ${Math.round(v.blur / 4)}px 0px ${rgba(v.alpha * 0.6)}`);
      const css = layers.join(",\n    ");
      $(".shadow-card", body).style.boxShadow = layers.join(", ");
      result = `box-shadow: ${css};`;
      $(".tool-result", body).textContent = result;
    };
    body.addEventListener("input", run);
    wireOutput(body, () => result);
    run();
  },

  snippets(body) {
    const draw = () => {
      const list = userSnippets();
      body.innerHTML = `
        <div class="tool-actions"><button class="btn small primary" data-sn="new">${icon("plus", 15)} Nuevo snippet</button><button class="btn small" data-sn="from-sel">${icon("select", 15)} Desde la selección</button></div>
        <p class="muted small-note">Escribe el prefijo en el editor y elígelo en el autocompletado, o pulsa ⚡ en la barra de teclas.</p>
        <p class="muted small-note"><code data-no-i18n>\${1:nombre}</code> → <span>campo editable (⇥ salta al siguiente)</span></p>
        <div class="sn-list">${list.length ? list.map((sn, i) => `
          <div class="sn-item"><div><b class="mono" data-no-i18n>${esc(sn.prefix)}</b><small data-no-i18n>${esc(sn.name)} · ${esc(sn.lang === "*" ? "*" : sn.lang.toUpperCase())}</small><pre class="mono">${esc(sn.body.slice(0, 160))}</pre></div>
          <button class="icon-btn" data-sn="edit" data-i="${i}" aria-label="Editar">${icon("pencil", 16)}</button>
          <button class="icon-btn" data-sn="del" data-i="${i}" aria-label="Eliminar">${icon("trash", 16)}</button></div>`).join("") : `<p class="muted">Todavía no tienes snippets propios.</p>`}</div>`;
    };
    const edit = async (sn = {}, index = -1) => {
      const res = await dialog({
        title: index >= 0 ? tt("Editar snippet") : tt("Nuevo snippet"),
        fields: [
          { name: "prefix", label: tt("Prefijo"), value: sn.prefix || "", placeholder: "miLog" },
          { name: "name", label: tt("Descripción"), value: sn.name || "", placeholder: "console.log con etiqueta" },
          { name: "lang", label: tt("Lenguaje"), type: "select", value: sn.lang || "*", options: LANG_OPTIONS.map((o) => ({ ...o, label: tt(o.label) })) },
          { name: "body", label: tt("Código"), type: "textarea", rows: 6, value: sn.body || "", placeholder: "console.log(\"${1:etiqueta}\", ${2:valor});" }
        ],
        ok: tt("Guardar")
      });
      if (!res) return;
      if (!res.prefix.trim() || !res.body) return toast(tt("El prefijo y el código son obligatorios"));
      const list = userSnippets();
      const item = { prefix: res.prefix.trim(), name: res.name.trim() || res.prefix.trim(), lang: res.lang, body: res.body };
      if (index >= 0) list[index] = item; else list.unshift(item);
      saveUserSnippets(list);
      toast(tt("Snippet guardado"));
      draw();
    };
    body.addEventListener("click", async (e) => {
      const b = e.target.closest("[data-sn]");
      if (!b) return;
      const list = userSnippets();
      const i = Number(b.dataset.i);
      if (b.dataset.sn === "new") return edit({ lang: "*" });
      if (b.dataset.sn === "from-sel") {
        const sel = editor.selection();
        if (!sel) return toast(tt("Selecciona código en el editor primero"));
        const lang = groupOf(editor.active()) || "*";
        return edit({ body: sel, lang });
      }
      if (b.dataset.sn === "edit") return edit(list[i], i);
      if (b.dataset.sn === "del") {
        if (!await confirm(tt("Eliminar snippet"), `«${list[i].prefix}»`, { ok: tt("Eliminar"), danger: true })) return;
        list.splice(i, 1);
        saveUserSnippets(list);
        draw();
      }
    });
    draw();
  },

  curl(body) {
    const KEY = "aurelius.mobile.curl.v1";
    let target = "fetch";
    try { target = localStorage.getItem(KEY) || "fetch"; } catch { /* nada */ }
    if (!X.CURL_TARGETS.some(([id]) => id === target)) target = "fetch";
    body.innerHTML = `
      ${inputBox("curl https://api.ejemplo.com -H 'Accept: application/json'", 6)}
      <div class="seg xt-seg">${X.CURL_TARGETS.map(([id, label]) => `<button data-cu="${id}" class="${id === target ? "on" : ""}" data-no-i18n>${label}</button>`).join("")}</div>
      <div class="http-meta cu-meta"></div>
      <div class="tool-out"><pre class="tool-result mono" data-empty="El resultado aparecerá aquí"></pre>${ioButtons()}</div>`;
    const ta = $("textarea", body), out = $(".tool-result", body), meta = $(".cu-meta", body);
    const sel = editor.selection();
    ta.value = sel && /^\s*(\$\s+)?curl\s/.test(sel) ? sel.trim() : `curl -X POST https://api.ejemplo.com/v1/usuarios \\\n  -H 'Content-Type: application/json' \\\n  -H 'Authorization: Bearer TOKEN' \\\n  -d '{"nombre": "Ana", "edad": 30, "activo": true}'`;
    let result = "";
    const run = () => {
      if (!ta.value.trim()) { result = ""; out.textContent = ""; out.classList.remove("err"); meta.innerHTML = ""; return; }
      try {
        const req = X.parseCurl(ta.value);
        result = X.curlToCode(req, target);
        out.classList.remove("err");
        out.textContent = result;
        let host = req.url;
        try { const u = new URL(req.url); host = u.host + u.pathname; } catch { /* nada */ }
        const tags = [tt("{0} cabeceras", req.headers.length)];
        if (req.json) tags.push(tt("cuerpo JSON"));
        else if (req.form.length) tags.push(tt("formulario"));
        else if (req.body !== null) tags.push(tt("cuerpo"));
        if (req.auth) tags.push(tt("auth básica"));
        const cls = req.method === "GET" || req.method === "HEAD" ? "ok" : req.method === "DELETE" ? "bad" : "warn";
        meta.innerHTML = `<span class="http-status ${cls}" data-no-i18n>${esc(req.method)}</span><span class="cu-host" data-no-i18n>${esc(host)}</span>${tags.map((x) => `<span>${esc(x)}</span>`).join("")}`;
      } catch (err) {
        result = "";
        meta.innerHTML = "";
        out.classList.add("err");
        out.textContent = tr(err.message);
      }
    };
    ta.addEventListener("input", run);
    wireInput(body, run);
    wireOutput(body, () => result);
    body.addEventListener("click", (e) => {
      const b = e.target.closest("[data-cu]");
      if (!b) return;
      target = b.dataset.cu;
      try { localStorage.setItem(KEY, target); } catch { /* nada */ }
      for (const x of body.querySelectorAll("[data-cu]")) x.classList.toggle("on", x === b);
      run();
    });
    run();
  },

  gitignore(body) {
    const KEY = "aurelius.mobile.gitignore.v1";
    let on = ["node", "builds", "env", "logs", "macos", "windows", "vscode"];
    try { on = JSON.parse(localStorage.getItem(KEY)) || on; } catch { /* nada */ }
    body.innerHTML = `
      <div class="xt-chips">${X.GITIGNORE.map((s) => `<button class="chip ${on.includes(s.id) ? "on" : ""}" data-gi="${s.id}">${icon("check", 14)}${esc(s.name)}</button>`).join("")}</div>
      <div class="tool-actions"><button class="btn small" data-gi-act="detect">${icon("scan", 15)} Detectar en el proyecto</button><button class="btn small ghost" data-gi-act="none">Ninguno</button></div>
      <div class="tool-out"><pre class="tool-result mono" data-empty="Elige al menos una tecnología"></pre>${ioButtons()}</div>
      <button class="btn primary xt-wide" data-gi-act="write">${icon("file-plus", 17)} Crear .gitignore en el proyecto</button>`;
    let result = "";
    const run = () => {
      try { localStorage.setItem(KEY, JSON.stringify(on)); } catch { /* nada */ }
      for (const c of body.querySelectorAll("[data-gi]")) c.classList.toggle("on", on.includes(c.dataset.gi));
      result = X.gitignoreFor(on);
      $(".tool-result", body).textContent = result;
    };
    const detect = async () => {
      if (!session.project) return toast(tt("Abre un proyecto primero"));
      const names = new Set((await nfs.list(session.project).catch(() => [])).map((e) => e.name));
      const any = (...xs) => xs.some((x) => names.has(x));
      const found = new Set(["env", "logs"]);
      if (any("package.json")) found.add("node");
      if ([...names].some((n) => /^(vite|next|nuxt|astro|svelte)\.config\./.test(n)) || any("index.html")) found.add("builds");
      if (any("requirements.txt", "pyproject.toml", "setup.py", "Pipfile")) found.add("python");
      if (any("Cargo.toml")) found.add("rust");
      if (any("go.mod")) found.add("go");
      if (any("build.gradle", "build.gradle.kts", "pom.xml", "settings.gradle", "settings.gradle.kts")) found.add("java");
      if (any("gradlew") && any("app")) found.add("android");
      if (any("src-tauri")) { found.add("tauri"); found.add("rust"); }
      if (any("Dockerfile", "docker-compose.yml", "compose.yml")) found.add("docker");
      if (any(".vscode")) found.add("vscode");
      if (any(".idea")) found.add("jetbrains");
      on = [...new Set([...on.filter((id) => ["macos", "windows", "linux", "vscode", "jetbrains"].includes(id)), ...found])];
      run();
      toast(tt("Detectado: {0}", X.GITIGNORE.filter((s) => found.has(s.id)).map((s) => s.name).join(", ")));
    };
    body.addEventListener("click", async (e) => {
      const c = e.target.closest("[data-gi]");
      if (c) { const id = c.dataset.gi; on = on.includes(id) ? on.filter((x) => x !== id) : [...on, id]; run(); return; }
      const act = e.target.closest("[data-gi-act]")?.dataset.giAct;
      if (act === "none") { on = []; run(); }
      if (act === "detect") detect();
      if (act === "write") {
        if (!result) return toast(tt("Elige al menos una tecnología"));
        writeProjectFiles({ ".gitignore": result });
      }
    });
    wireOutput(body, () => result);
    run();
  },

  docker(body) {
    const KEY = "aurelius.mobile.docker.v1";
    const OPTS = [["multiStage", "Multi-stage", "Imagen final más pequeña"], ["nonRoot", "Usuario no root", "Más seguro"], ["healthcheck", "Healthcheck", "Comprobación de salud"], ["compose", "docker-compose", "Archivo de servicios"], ["postgres", "Postgres", "Base de datos en compose"], ["redis", "Redis", "Caché en compose"]];
    let o = { stack: "node", port: 3000, multiStage: true, nonRoot: true, healthcheck: true, compose: true, postgres: false, redis: false };
    try { o = { ...o, ...JSON.parse(localStorage.getItem(KEY)) }; } catch { /* nada */ }
    let tab = "dockerfile";
    body.innerHTML = `
      <div class="gen-opts">
        <label class="set-row"><span><b>Tecnología</b></span><select class="field-like xt-select dk-stack">${X.DOCKER_STACKS.map((s) => `<option value="${s.id}" ${s.id === o.stack ? "selected" : ""}>${esc(s.name)}</option>`).join("")}</select></label>
        <label class="set-row"><span><b>Puerto</b><small>En el que escucha la app</small></span><input class="field-like mono dk-port xt-num" inputmode="numeric" maxlength="5" value="${Number(o.port) || 3000}"/></label>
        <div class="xt-checks">${OPTS.map(([k, label, hint]) => `<label class="check-field"><input type="checkbox" data-dk="${k}" ${o[k] ? "checked" : ""}/><span>${label}<small>${hint}</small></span></label>`).join("")}</div>
      </div>
      <div class="seg xt-seg dk-tabs"><button data-dk-tab="dockerfile" class="on" data-no-i18n>Dockerfile</button><button data-dk-tab="compose" data-no-i18n>compose.yml</button><button data-dk-tab="dockerignore" data-no-i18n>.dockerignore</button></div>
      <div class="tool-out"><pre class="tool-result mono" data-empty="Activa docker-compose para generar este archivo"></pre>${ioButtons()}</div>
      <button class="btn primary xt-wide" data-dk-write>${icon("file-plus", 17)} Crear archivos en el proyecto</button>`;
    let files = {};
    const run = () => {
      o.stack = $(".dk-stack", body).value;
      o.port = Number($(".dk-port", body).value.replace(/\D/g, "")) || X.DOCKER_STACKS.find((s) => s.id === o.stack).port;
      for (const cb of body.querySelectorAll("[data-dk]")) o[cb.dataset.dk] = cb.checked;
      try { localStorage.setItem(KEY, JSON.stringify(o)); } catch { /* nada */ }
      files = X.dockerFiles(o);
      $(".tool-result", body).textContent = files[tab];
    };
    $(".dk-stack", body).addEventListener("change", () => {
      $(".dk-port", body).value = X.DOCKER_STACKS.find((s) => s.id === $(".dk-stack", body).value).port;
      run();
    });
    body.addEventListener("input", (e) => { if (!e.target.closest(".dk-stack")) run(); });
    body.addEventListener("click", (e) => {
      const t = e.target.closest("[data-dk-tab]");
      if (t) { tab = t.dataset.dkTab; for (const x of body.querySelectorAll("[data-dk-tab]")) x.classList.toggle("on", x === t); run(); }
      if (e.target.closest("[data-dk-write]")) {
        const out = { Dockerfile: files.dockerfile, ".dockerignore": files.dockerignore };
        if (files.compose) out["compose.yml"] = files.compose;
        writeProjectFiles(out);
      }
    });
    wireOutput(body, () => files[tab]);
    run();
  },

  chmod(body) {
    const WHO = [["Propietario", 6], ["Grupo", 3], ["Otros", 0]];
    const PERM = [["r", 4], ["w", 2], ["x", 1]];
    const PRESETS = [["644", "archivos"], ["755", "ejecutables y carpetas"], ["600", "privado"], ["700", "carpeta privada"], ["400", "solo lectura"], ["777", "todos (inseguro)"]];
    let mode = 0o755;
    body.innerHTML = `
      <div class="cm-show"></div>
      <div class="cm-grid">
        <span></span><b>Lectura</b><b>Escritura</b><b>Ejecución</b>
        ${WHO.map(([who, sh]) => `<span>${who}</span>${PERM.map(([p, v]) => `<button class="cm-bit mono" data-bit="${v << sh}" aria-label="${p}">${p}</button>`).join("")}`).join("")}
      </div>
      <div class="xt-chips">${[["setuid", 0o4000], ["setgid", 0o2000], ["sticky", 0o1000]].map(([n, v]) => `<button class="chip" data-bit="${v}" data-no-i18n>${icon("check", 14)}${n}</button>`).join("")}</div>
      <div class="xt-fields">
        <label class="xt-field"><small>Octal</small><input class="field-like mono cm-oct" inputmode="numeric" maxlength="4" autocapitalize="off" spellcheck="false"/></label>
        <label class="xt-field"><small>Simbólico</small><input class="field-like mono cm-sym" maxlength="10" autocapitalize="off" autocorrect="off" spellcheck="false"/></label>
      </div>
      <div class="color-values cm-out"></div>
      <p class="xt-label">Habituales</p>
      <div class="xt-chips">${PRESETS.map(([m, d]) => `<button class="chip" data-cm="${m}"><code data-no-i18n>${m}</code><small>${d}</small></button>`).join("")}</div>`;
    const oct = $(".cm-oct", body), sym = $(".cm-sym", body);
    const draw = (from) => {
      for (const b of body.querySelectorAll("[data-bit]")) b.classList.toggle("on", Boolean(mode & Number(b.dataset.bit)));
      const o = X.modeToOctal(mode), s = X.modeToSymbolic(mode);
      if (from !== "oct") oct.value = o;
      if (from !== "sym") sym.value = s;
      oct.classList.remove("bad"); sym.classList.remove("bad");
      $(".cm-show", body).innerHTML = `<b class="mono">${o}</b><span class="mono">${[0, 3, 6].map((i) => `<i>${s.slice(i, i + 3)}</i>`).join("")}</span>`;
      $(".cm-out", body).innerHTML = [["Octal", `chmod ${o} archivo`], ["Simbólico", `chmod ${X.modeToChmodSymbolic(mode)} archivo`], ["ls -l", `-${s}`]]
        .map(([k, v]) => `<button class="kv" data-copy="${esc(v)}"><span>${k}</span><code>${esc(v)}</code>${icon("copy", 14)}</button>`).join("");
    };
    oct.addEventListener("input", () => { const m = X.modeFromOctal(oct.value); if (m === null) { oct.classList.add("bad"); return; } mode = m; draw("oct"); });
    sym.addEventListener("input", () => { const m = X.modeFromSymbolic(sym.value); if (m === null) { sym.classList.add("bad"); return; } mode = m; draw("sym"); });
    body.addEventListener("click", async (e) => {
      const b = e.target.closest("[data-bit]");
      if (b) { mode ^= Number(b.dataset.bit); draw(); return; }
      const p = e.target.closest("[data-cm]");
      if (p) { mode = X.modeFromOctal(p.dataset.cm); draw(); return; }
      const cp = e.target.closest("[data-copy]");
      if (cp) { await call("clipboard.set", { text: cp.dataset.copy }); toast(tt("Copiado")); }
    });
    draw();
  },

  httpcodes(body) {
    let cls = 0;
    body.innerHTML = `
      <div class="search-box">${icon("search", 16)}<input class="hc-q" type="search" placeholder="Buscar por número o texto…" autocapitalize="off" autocorrect="off" spellcheck="false"/></div>
      <div class="seg xt-seg hc-cls"><button data-hc="0" class="on">Todos</button>${[1, 2, 3, 4, 5].map((c) => `<button data-hc="${c}" data-no-i18n>${c}xx</button>`).join("")}</div>
      <div class="hc-list"></div>`;
    const q = $(".hc-q", body);
    const norm = (s) => String(s).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
    const run = () => {
      const term = norm(q.value.trim());
      const rows = X.HTTP_CODES.filter(([code, phrase, name, desc]) => (!cls || Math.floor(code / 100) === cls)
        && (!term || norm(`${code} ${phrase} ${name} ${desc} ${tt(name)} ${tt(desc)}`).includes(term)));
      let html = "", last = 0;
      for (const [code, phrase, name, desc] of rows) {
        const c = Math.floor(code / 100);
        if (c !== last) { html += `<p class="xt-label hc-group"><span data-no-i18n>${c}xx</span> · <span>${X.HTTP_CLASSES[c]}</span></p>`; last = c; }
        html += `<button class="hc-row" data-code="${code}"><span class="hc-badge c${c}" data-no-i18n>${code}</span><div><b>${esc(name)}</b><small><i data-no-i18n>${esc(phrase)}</i> · <span>${esc(desc)}</span></small></div></button>`;
      }
      $(".hc-list", body).innerHTML = html || `<p class="muted small-note">Sin resultados.</p>`;
    };
    q.addEventListener("input", run);
    body.addEventListener("click", async (e) => {
      const b = e.target.closest("[data-hc]");
      if (b) { cls = Number(b.dataset.hc); for (const x of body.querySelectorAll("[data-hc]")) x.classList.toggle("on", x === b); run(); return; }
      const r = e.target.closest("[data-code]");
      if (r) { await call("clipboard.set", { text: r.dataset.code }); toast(`${tt("Copiado")} ${r.dataset.code}`); }
    });
    run();
  },

  mock(body) {
    let fmt = "json", rows = [], result = "";
    body.innerHTML = `
      ${inputBox('{"id": "uuid", "nombre": "name"}', 9)}
      <details class="http-more"><summary>Tipos disponibles</summary><div class="xt-chips xt-types">${X.MOCK_TYPES.map((t) => `<button class="chip mono" data-mt="${t}" data-no-i18n>${t}</button>`).join("")}</div><p class="muted small-note">Toca un tipo para copiarlo. Admite objetos anidados y listas con ["tipo", n].</p></details>
      <div class="gen-opts">
        <label class="set-row"><span><b>Registros</b></span><input type="range" min="1" max="100" value="10" class="gen-n"/><output class="mono">10</output></label>
        <label class="set-row"><span><b>Tabla SQL</b></span><input class="field-like mono mk-table xt-num-wide" value="usuarios" autocapitalize="off" autocorrect="off" spellcheck="false"/></label>
      </div>
      <div class="tool-actions"><div class="seg xt-seg mk-fmt"><button data-mk="json" class="on" data-no-i18n>JSON</button><button data-mk="csv" data-no-i18n>CSV</button><button data-mk="sql" data-no-i18n>SQL INSERT</button></div><button class="btn primary xt-gen" data-mk-gen>${icon("refresh", 16)} Generar</button></div>
      <div class="tool-out"><pre class="tool-result mono" data-empty="El resultado aparecerá aquí"></pre>${ioButtons()}</div>`;
    const ta = $("textarea", body), out = $(".tool-result", body);
    ta.value = X.MOCK_TEMPLATE;
    const render = () => {
      result = fmt === "csv" ? toCsv(rows) : fmt === "sql" ? X.toSqlInsert(rows, $(".mk-table", body).value.trim() || "tabla") : JSON.stringify(rows, null, 2);
      out.classList.remove("err");
      out.textContent = result;
    };
    const gen = () => {
      const n = Number($(".gen-n", body).value);
      $("output", body).textContent = n;
      try {
        rows = X.mockRecords(ta.value, n);
        render();
      } catch (err) {
        rows = []; result = "";
        out.classList.add("err");
        out.textContent = err instanceof SyntaxError ? tt("Plantilla JSON no válida: {0}", jsonError(ta.value, err)) : tr(err.message);
      }
    };
    ta.addEventListener("input", gen);
    $(".gen-n", body).addEventListener("input", gen);
    $(".mk-table", body).addEventListener("input", () => { if (rows.length) render(); });
    wireInput(body, gen);
    wireOutput(body, () => result);
    body.addEventListener("click", async (e) => {
      const f = e.target.closest("[data-mk]");
      if (f) { fmt = f.dataset.mk; for (const x of body.querySelectorAll("[data-mk]")) x.classList.toggle("on", x === f); if (rows.length) render(); return; }
      if (e.target.closest("[data-mk-gen]")) gen();
      const t = e.target.closest("[data-mt]");
      if (t) { await call("clipboard.set", { text: t.dataset.mt }); toast(`${tt("Copiado")} ${t.dataset.mt}`); }
    });
    gen();
  },

  tz(body) {
    const KEY = "aurelius.mobile.tz.v1";
    let extra = [];
    try { extra = (JSON.parse(localStorage.getItem(KEY)) || []).filter(X.isValidZone); } catch { /* nada */ }
    const local = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
    const zones = () => [...new Set([...X.TZ_DEFAULT, ...extra])];
    const all = typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("timeZone") : [];
    const city = (z) => (z === "UTC" ? "UTC" : z.split("/").pop().replace(/_/g, " "));
    const pad = (n) => String(n).padStart(2, "0");
    const srcOptions = () => [...new Set([local, ...zones()])].map((z) => `<option value="${esc(z)}" data-raw>${esc(z === local ? `${city(z)} · ${tt("local")}` : city(z))}</option>`).join("");
    body.innerHTML = `
      <div class="http-line"><input type="datetime-local" class="field-like mono tz-dt"/><button class="btn xt-tall" data-tz="now">Ahora</button></div>
      <label class="set-row"><span><b>Zona de origen</b><small class="tz-src-name mono" data-no-i18n></small></span><select class="field-like xt-select tz-src">${srcOptions()}</select></label>
      <div class="tz-note"></div>
      <div class="tz-list"></div>
      <div class="http-line"><input class="field-like mono tz-add" list="tz-all" placeholder="Añadir zona (p. ej. Europe/Paris)" autocapitalize="off" autocorrect="off" spellcheck="false"/><button class="btn xt-tall" data-tz="add">${icon("plus", 16)} Añadir</button></div>
      <datalist id="tz-all">${all.map((z) => `<option value="${esc(z)}"></option>`).join("")}</datalist>`;
    const dt = $(".tz-dt", body), src = $(".tz-src", body);
    src.value = local;
    const setNow = () => {
      const w = X.wallIn(Date.now(), src.value);
      dt.value = `${w.y}-${pad(w.mo)}-${pad(w.d)}T${pad(w.h)}:${pad(w.mi)}`;
    };
    const run = () => {
      $(".tz-src-name", body).textContent = src.value;
      const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(dt.value);
      if (!m) { $(".tz-list", body).innerHTML = `<p class="muted small-note">Elige una fecha y hora.</p>`; return; }
      const wall = { y: +m[1], mo: +m[2], d: +m[3], h: +m[4], mi: +m[5] };
      const { ms, gap } = X.zonedToInstant(wall, src.value);
      $(".tz-note", body).innerHTML = gap ? `<p class="xt-note">${esc(tt("Esa hora no existe en {0} por el cambio de horario; se usa la siguiente hora válida.", city(src.value)))}</p>` : "";
      const L = locale();
      const srcWall = X.wallIn(ms, src.value);
      $(".tz-list", body).innerHTML = zones().map((z) => {
        const w = X.wallIn(ms, z);
        const diff = X.dayDiff(srcWall, w);
        const off = X.formatOffset(X.tzOffset(ms, z));
        const date = new Date(ms).toLocaleDateString(L, { timeZone: z, weekday: "short", day: "numeric", month: "short" });
        const time = `${pad(w.h)}:${pad(w.mi)}`;
        const copy = `${w.y}-${pad(w.mo)}-${pad(w.d)} ${time} (${z}, ${off})`;
        return `<div class="tz-row ${z === src.value ? "src" : ""}" data-copy="${esc(copy)}" role="button" tabindex="0">
          <div class="tz-main"><b data-no-i18n>${esc(city(z))}</b><small data-no-i18n>${off} · ${esc(z)}</small></div>
          <div class="tz-time"><b class="mono">${time}</b><small data-no-i18n>${esc(date)}${diff ? `<em class="tz-day">${diff > 0 ? "+" : "−"}${Math.abs(diff)}</em>` : ""}</small></div>
          ${extra.includes(z) ? `<button class="tz-del" data-del="${esc(z)}" aria-label="Quitar">${icon("x", 15)}</button>` : ""}
        </div>`;
      }).join("");
    };
    const add = () => {
      const inp = $(".tz-add", body);
      const raw = inp.value.trim();
      const z = all.find((x) => x.toLowerCase() === raw.toLowerCase()) || raw;
      if (!X.isValidZone(z)) return toast(tt("Zona horaria no válida"));
      const canon = new Intl.DateTimeFormat("en-US", { timeZone: z }).resolvedOptions().timeZone || z;
      if (!zones().includes(canon)) extra.push(canon);
      try { localStorage.setItem(KEY, JSON.stringify(extra)); } catch { /* nada */ }
      inp.value = "";
      const cur = src.value;
      src.innerHTML = srcOptions();
      src.value = cur;
      run();
    };
    dt.addEventListener("input", run);
    src.addEventListener("change", run);
    $(".tz-add", body).addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); add(); } });
    body.addEventListener("click", async (e) => {
      const act = e.target.closest("[data-tz]")?.dataset.tz;
      if (act === "now") { setNow(); run(); return; }
      if (act === "add") { add(); return; }
      const del = e.target.closest("[data-del]");
      if (del) {
        extra = extra.filter((z) => z !== del.dataset.del);
        try { localStorage.setItem(KEY, JSON.stringify(extra)); } catch { /* nada */ }
        const cur = src.value;
        src.innerHTML = srcOptions();
        src.value = [...src.options].some((o) => o.value === cur) ? cur : local;
        run();
        return;
      }
      const cp = e.target.closest("[data-copy]");
      if (cp) { await call("clipboard.set", { text: cp.dataset.copy }); toast(tt("Copiado")); }
    });
    setNow();
    run();
  },

  semver(body) {
    const RANGES = ["^1.2.0", "~1.2.0", "1.x", ">=1.0.0 <2.0.0", "1.2.3 - 2.3.4", "^1.0.0 || ^2.0.0", "*"];
    const INC = ["major", "minor", "patch", "premajor", "preminor", "prepatch", "prerelease"];
    body.innerHTML = `
      <div class="xt-fields sv-fields">
        <label class="xt-field"><small>Versión</small><input class="field-like mono sv-v" value="1.4.2" autocapitalize="off" autocorrect="off" spellcheck="false"/></label>
        <label class="xt-field"><small>Rango</small><input class="field-like mono sv-r" value="^1.2.0" autocapitalize="off" autocorrect="off" spellcheck="false"/></label>
      </div>
      <div class="sv-verdict"></div>
      <div class="xt-chips">${RANGES.map((r) => `<button class="chip mono" data-sv-r="${esc(r)}" data-no-i18n>${esc(r)}</button>`).join("")}</div>
      <p class="xt-label">Comparar</p>
      <div class="sv-cmp"><input class="field-like mono sv-a" value="1.2.3-beta.1" autocapitalize="off" spellcheck="false"/><span class="sv-op mono">?</span><input class="field-like mono sv-b" value="1.2.3" autocapitalize="off" spellcheck="false"/></div>
      <p class="muted small-note sv-cmp-txt"></p>
      <p class="xt-label">Incrementar</p>
      <label class="set-row xt-card"><span><b>Identificador</b><small>Para las prerelease (alpha, beta, rc…)</small></span><input class="field-like mono sv-id xt-num-wide" value="beta" autocapitalize="off" spellcheck="false"/></label>
      <div class="color-values sv-inc"></div>`;
    const val = (s) => $(s, body).value.trim();
    const run = () => {
      const v = val(".sv-v"), r = val(".sv-r");
      const box = $(".sv-verdict", body);
      try {
        if (!X.semverParse(v)) throw new Error("Versión no válida");
        const ok = X.semverSatisfies(v, r);
        box.className = `sv-verdict ${ok ? "ok" : "bad"}`;
        box.innerHTML = `${icon(ok ? "check" : "x", 18)}<div><b>${esc(ok ? tt("{0} cumple el rango", v) : tt("{0} no cumple el rango", v))}</b><small class="mono" data-no-i18n>${esc(X.semverRangeText(r))}</small></div>`;
      } catch (err) {
        box.className = "sv-verdict bad";
        box.innerHTML = `${icon("info", 18)}<div><b>${esc(tr(err.message))}</b></div>`;
      }
      const a = val(".sv-a"), b = val(".sv-b");
      const op = $(".sv-op", body), txt = $(".sv-cmp-txt", body);
      if (X.semverParse(a) && X.semverParse(b)) {
        const c = X.semverCompare(a, b);
        op.textContent = c < 0 ? "<" : c > 0 ? ">" : "=";
        const d = X.semverDiff(a, b);
        txt.textContent = c === 0 ? tt("Las versiones son equivalentes.") : tt("{0} es {1} que {2}", a, c < 0 ? tt("menor") : tt("mayor"), b) + (d ? ` · ${tt("diferencia: {0}", d)}` : "");
      } else {
        op.textContent = "?";
        txt.textContent = tt("Versión no válida");
      }
      const id = val(".sv-id").replace(/[^0-9A-Za-z-]/g, "");
      $(".sv-inc", body).innerHTML = X.semverParse(v) ? INC.map((k) => {
        const x = X.semverInc(v, k, k.startsWith("pre") ? id : "");
        return `<button class="kv" data-copy="${esc(x)}"><span data-no-i18n>${k}</span><code>${esc(x)}</code>${icon("copy", 14)}</button>`;
      }).join("") : "";
    };
    body.addEventListener("input", run);
    body.addEventListener("click", async (e) => {
      const r = e.target.closest("[data-sv-r]");
      if (r) { $(".sv-r", body).value = r.dataset.svR; run(); return; }
      const cp = e.target.closest("[data-copy]");
      if (cp) { await call("clipboard.set", { text: cp.dataset.copy }); toast(`${tt("Copiado")} ${cp.dataset.copy}`); }
    });
    run();
  },

  types(body) {
    const KEY = "aurelius.mobile.types.v1";
    const st = recall(KEY, { json: TYPES_SAMPLE, root: "Root", lang: "ts" });
    if (!Y.TYPE_TARGETS.some(([id]) => id === st.lang)) st.lang = "ts";
    body.innerHTML = `
      ${inputBox('{"id": 1, "nombre": "Ana"}', 8)}
      <label class="set-row xt-card"><span><b>Nombre raíz</b><small>Nombre del tipo principal</small></span><input class="field-like mono ty-root xt-num-wide" value="${esc(st.root)}" autocapitalize="off" autocorrect="off" spellcheck="false"/></label>
      <div class="seg xt-seg">${Y.TYPE_TARGETS.map(([id, label]) => `<button data-ty="${id}" class="${id === st.lang ? "on" : ""}" data-no-i18n>${label}</button>`).join("")}</div>
      <div class="tool-out"><pre class="tool-result mono" data-empty="El resultado aparecerá aquí"></pre>${ioButtons()}</div>`;
    const ta = $("textarea", body), out = $(".tool-result", body), rootIn = $(".ty-root", body);
    const sel = editor.selection();
    ta.value = sel && /^\s*[[{]/.test(sel) ? sel.trim() : st.json;
    let result = "";
    const run = () => {
      st.json = ta.value;
      st.root = rootIn.value.trim() || "Root";
      remember(KEY, st);
      result = "";
      out.classList.remove("err");
      if (!ta.value.trim()) { out.textContent = ""; return; }
      try { result = Y.jsonToTypes(ta.value, st.lang, st.root); out.textContent = result; } catch (err) { out.classList.add("err"); out.textContent = tr(err.message); }
    };
    ta.addEventListener("input", run);
    rootIn.addEventListener("input", run);
    wireInput(body, run);
    wireOutput(body, () => result);
    body.addEventListener("click", (e) => {
      const b = e.target.closest("[data-ty]");
      if (!b) return;
      st.lang = b.dataset.ty;
      for (const x of body.querySelectorAll("[data-ty]")) x.classList.toggle("on", x === b);
      run();
    });
    run();
  },

  sqlgen(body) {
    const KEY = "aurelius.mobile.sqlgen.v1";
    const st = recall(KEY, { json: SQL_SAMPLE, table: "usuarios", pk: "id", dialect: "postgres" });
    if (!Y.SQL_DIALECTS.some(([id]) => id === st.dialect)) st.dialect = "postgres";
    body.innerHTML = `
      ${inputBox('[{"id": 1, "nombre": "Ana"}]', 8)}
      <div class="gen-opts">
        <label class="set-row"><span><b>Tabla</b></span><input class="field-like mono sg-table xt-num-wide" value="${esc(st.table)}" autocapitalize="off" autocorrect="off" spellcheck="false"/></label>
        <label class="set-row"><span><b>Clave primaria</b><small>Columna existente o nueva autoincremental; vacío: ninguna</small></span><input class="field-like mono sg-pk xt-num-wide" value="${esc(st.pk)}" placeholder="id" autocapitalize="off" autocorrect="off" spellcheck="false"/></label>
      </div>
      <div class="seg xt-seg">${Y.SQL_DIALECTS.map(([id, label]) => `<button data-sg="${id}" class="${id === st.dialect ? "on" : ""}" data-no-i18n>${label}</button>`).join("")}</div>
      <div class="http-meta sg-meta"></div>
      <div class="tool-out"><pre class="tool-result mono" data-empty="El resultado aparecerá aquí"></pre>${ioButtons()}</div>`;
    const ta = $("textarea", body), out = $(".tool-result", body), meta = $(".sg-meta", body);
    const sel = editor.selection();
    ta.value = sel && /^\s*[[{]/.test(sel) ? sel.trim() : st.json;
    let result = "";
    const run = () => {
      st.json = ta.value;
      st.table = $(".sg-table", body).value.trim();
      st.pk = $(".sg-pk", body).value.trim();
      remember(KEY, st);
      result = ""; meta.innerHTML = "";
      out.classList.remove("err");
      if (!ta.value.trim()) { out.textContent = ""; return; }
      try {
        result = Y.jsonToSql(ta.value, { dialect: st.dialect, table: st.table || "datos", pk: st.pk });
        out.textContent = result;
        const data = JSON.parse(ta.value);
        const rows = Array.isArray(data) ? data : [data];
        const cols = new Set(rows.flatMap((r) => Object.keys(r)));
        meta.innerHTML = `<span>${esc(rows.length === 1 ? tt("1 fila") : tt("{0} filas", rows.length))}</span><span>${esc(cols.size === 1 ? tt("1 columna") : tt("{0} columnas", cols.size))}</span>`;
      } catch (err) { out.classList.add("err"); out.textContent = tr(err.message); }
    };
    body.addEventListener("input", run);
    wireInput(body, run);
    wireOutput(body, () => result);
    body.addEventListener("click", (e) => {
      const b = e.target.closest("[data-sg]");
      if (!b) return;
      st.dialect = b.dataset.sg;
      for (const x of body.querySelectorAll("[data-sg]")) x.classList.toggle("on", x === b);
      run();
    });
    run();
  },

  contrast(body) {
    const KEY = "aurelius.mobile.contrast.v1";
    const st = recall(KEY, { fg: "#38bdf8", bg: "#ffffff", target: 4.5 });
    const LEVELS = [["aaNormal", "AA · texto normal", "4.5:1"], ["aaLarge", "AA · texto grande", "3:1"], ["aaaNormal", "AAA · texto normal", "7:1"], ["aaaLarge", "AAA · texto grande", "4.5:1"], ["ui", "Componentes e iconos", "3:1"]];
    const TARGETS = [[4.5, "AA"], [7, "AAA"], [3, "Grande y UI"]];
    const field = (k, label) => `<div class="xt-field"><small>${label}</small><div class="color-row"><input type="color" class="color-pick ct-pick" data-ct="${k}"/><input class="field-like mono ct-in" data-ct="${k}" autocapitalize="off" autocorrect="off" spellcheck="false"/></div></div>`;
    body.innerHTML = `
      <div class="ct-preview"><b class="ct-aa">Aa</b><div class="ct-lines"><p class="ct-large">Texto grande</p><p class="ct-normal">Texto normal de 16 px para leer con comodidad.</p></div><span class="ct-ui">${icon("check", 16)}</span></div>
      <div class="xt-fields">${field("fg", "Texto")}${field("bg", "Fondo")}</div>
      <div class="ct-score"><div><b class="ct-ratio mono" data-no-i18n></b><small class="ct-verdict"></small></div><button class="btn small" data-ct-swap>${icon("replace", 15)} Invertir</button></div>
      <div class="ct-grid"></div>
      <p class="xt-label">Sugerir color de texto</p>
      <div class="tool-actions"><div class="seg xt-seg ct-target">${TARGETS.map(([v, l]) => `<button data-ct-t="${v}" class="${v === Number(st.target) ? "on" : ""}">${l}</button>`).join("")}</div><button class="btn primary xt-gen" data-ct-sug>${icon("wand", 16)} Sugerir</button></div>
      <div class="color-values ct-sug"></div>`;
    const ins = { fg: $('.ct-in[data-ct="fg"]', body), bg: $('.ct-in[data-ct="bg"]', body) };
    const picks = { fg: $('.ct-pick[data-ct="fg"]', body), bg: $('.ct-pick[data-ct="bg"]', body) };
    ins.fg.value = st.fg; ins.bg.value = st.bg;
    let cur = null;
    const run = (from) => {
      const c = {};
      for (const k of ["fg", "bg"]) {
        c[k] = Y.parseCssColor(ins[k].value);
        ins[k].classList.toggle("bad", !c[k]);
        if (c[k] && from !== k) picks[k].value = Y.toHex(c[k]);
      }
      if (!c.fg || !c.bg) { $(".ct-ratio", body).textContent = "—"; $(".ct-verdict", body).textContent = tt("Color no válido."); cur = null; return; }
      cur = c;
      st.fg = ins.fg.value.trim(); st.bg = ins.bg.value.trim();
      remember(KEY, st);
      const pv = $(".ct-preview", body);
      pv.style.background = Y.toHex(c.bg);
      pv.style.color = Y.toHex(c.fg);
      const ratio = Y.contrastRatio(c.fg, c.bg);
      const lv = Y.wcagLevels(ratio);
      $(".ct-ratio", body).textContent = `${(Math.floor(ratio * 100) / 100).toFixed(2)}:1`;
      $(".ct-verdict", body).textContent = lv.aaaNormal ? tt("Excelente: cumple AAA") : lv.aaNormal ? tt("Bien: cumple AA") : lv.aaLarge ? tt("Solo para texto grande") : tt("Contraste insuficiente");
      $(".ct-score", body).className = `ct-score ${lv.aaNormal ? "ok" : lv.aaLarge ? "mid" : "bad"}`;
      $(".ct-grid", body).innerHTML = LEVELS.map(([k, label, min]) => `<div class="ct-badge ${lv[k] ? "ok" : "bad"}">${icon(lv[k] ? "check" : "x", 15)}<span><b>${label}</b><small data-no-i18n>${min}</small></span></div>`).join("");
      $(".ct-sug", body).innerHTML = "";
    };
    const suggest = () => {
      if (!cur) return toast(tt("Color no válido."));
      const hex = Y.suggestForeground(cur.fg, cur.bg, Number(st.target));
      const box = $(".ct-sug", body);
      if (!hex) { box.innerHTML = `<p class="muted small-note">${esc(tt("Ningún tono de este color alcanza {0}:1 sobre este fondo.", st.target))}</p>`; return; }
      const r = Y.contrastRatio(Y.parseCssColor(hex), cur.bg);
      box.innerHTML = `<div class="ct-sug-row"><i style="background:${hex}"></i><button class="kv" data-copy="${hex}"><span>${(Math.floor(r * 100) / 100).toFixed(2)}:1</span><code>${hex}</code>${icon("copy", 14)}</button><button class="btn small" data-ct-apply="${hex}">Aplicar</button></div>`;
    };
    for (const k of ["fg", "bg"]) {
      picks[k].addEventListener("input", () => { ins[k].value = picks[k].value; run(k); });
      ins[k].addEventListener("input", () => run(k));
    }
    wireCopy(body);
    body.addEventListener("click", (e) => {
      if (e.target.closest("[data-ct-swap]")) { [ins.fg.value, ins.bg.value] = [ins.bg.value, ins.fg.value]; run(); return; }
      const tg = e.target.closest("[data-ct-t]");
      if (tg) { st.target = Number(tg.dataset.ctT); remember(KEY, st); for (const x of body.querySelectorAll("[data-ct-t]")) x.classList.toggle("on", x === tg); if ($(".ct-sug", body).innerHTML) suggest(); return; }
      if (e.target.closest("[data-ct-sug]")) { suggest(); return; }
      const ap = e.target.closest("[data-ct-apply]");
      if (ap) { ins.fg.value = ap.dataset.ctApply; run(); }
    });
    run();
  },

  svg(body) {
    const KEY = "aurelius.mobile.svg.v1";
    const TABS = [["opt", "Optimizado"], ["uri", "Data URI"], ["css", "CSS"], ["jsx", "React"]];
    const st = recall(KEY, { src: SVG_SAMPLE, decimals: 2, tab: "opt", name: "Icono" });
    if (!TABS.some(([id]) => id === st.tab)) st.tab = "opt";
    body.innerHTML = `
      ${inputBox("<svg viewBox=\"0 0 24 24\">…</svg>", 7)}
      <div class="svg-stage"><img class="svg-img" alt=""/><p class="muted small-note svg-bad" hidden>No se puede mostrar este SVG.</p></div>
      <div class="gen-opts">
        <label class="set-row"><span><b>Decimales</b><small>Redondeo al optimizar</small></span><input type="range" min="0" max="5" value="${Number(st.decimals)}" class="svg-dec"/><output class="mono">${Number(st.decimals)}</output></label>
        <label class="set-row"><span><b>Componente</b><small>Nombre para React</small></span><input class="field-like mono svg-name xt-num-wide" value="${esc(st.name)}" autocapitalize="off" autocorrect="off" spellcheck="false"/></label>
      </div>
      <div class="http-meta svg-meta"></div>
      <div class="seg xt-seg">${TABS.map(([id, label]) => `<button data-svg-tab="${id}" class="${id === st.tab ? "on" : ""}">${label}</button>`).join("")}</div>
      <div class="tool-out"><pre class="tool-result mono" data-empty="El resultado aparecerá aquí"></pre>${ioButtons()}</div>
      <button class="btn xt-wide" data-svg-use>${icon("wand", 16)} Usar el optimizado como entrada</button>`;
    const ta = $("textarea", body), out = $(".tool-result", body), img = $(".svg-img", body), meta = $(".svg-meta", body);
    const sel = editor.selection();
    ta.value = sel && /<svg[\s>]/i.test(sel) ? sel.trim() : st.src;
    let result = "", optimized = "";
    img.addEventListener("error", () => { if (img.getAttribute("src")) { img.hidden = true; $(".svg-bad", body).hidden = false; } });
    img.addEventListener("load", () => { img.hidden = false; $(".svg-bad", body).hidden = true; });
    const run = () => {
      st.src = ta.value;
      st.decimals = Number($(".svg-dec", body).value);
      st.name = $(".svg-name", body).value.trim() || "Icono";
      $("output", body).textContent = st.decimals;
      remember(KEY, st);
      result = ""; optimized = ""; meta.innerHTML = "";
      out.classList.remove("err");
      if (!ta.value.trim()) { out.textContent = ""; img.removeAttribute("src"); img.hidden = true; return; }
      try {
        optimized = Y.svgOptimize(ta.value, { decimals: st.decimals });
        const uri = Y.svgDataUri(optimized);
        result = st.tab === "opt" ? optimized : st.tab === "uri" ? uri : st.tab === "css" ? `background-image: url("${uri}");` : Y.svgToJsx(optimized, st.name);
        out.textContent = result;
        // Vista previa segura: como imagen (los scripts de un SVG no se ejecutan en <img>).
        img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(Y.svgWithNs(optimized))}`;
        const a = Y.byteSize(ta.value), b = Y.byteSize(optimized);
        const pct = a ? Math.round(((a - b) / a) * 100) : 0;
        meta.innerHTML = `<span data-no-i18n>${Y.formatBytes(a)} → ${Y.formatBytes(b)}</span><span class="http-status ${pct > 0 ? "ok" : "warn"}" data-no-i18n>${pct > 0 ? "−" : ""}${Math.abs(pct)}%</span><span>${esc(tt("data URI: {0}", Y.formatBytes(Y.byteSize(uri))))}</span>`;
      } catch (err) {
        out.classList.add("err"); out.textContent = tr(err.message);
        img.removeAttribute("src"); img.hidden = true;
      }
    };
    body.addEventListener("input", run);
    wireInput(body, run);
    wireOutput(body, () => result);
    body.addEventListener("click", (e) => {
      const b = e.target.closest("[data-svg-tab]");
      if (b) { st.tab = b.dataset.svgTab; for (const x of body.querySelectorAll("[data-svg-tab]")) x.classList.toggle("on", x === b); run(); return; }
      if (e.target.closest("[data-svg-use]")) {
        if (!optimized) return toast(tt("No hay resultado"));
        ta.value = optimized; run(); toast(tt("Listo"));
      }
    });
    run();
  },

  minify(body) {
    const KEY = "aurelius.mobile.minify.v1";
    const st = recall(KEY, { text: MINIFY_SAMPLE, lang: "css", mode: "min" });
    if (!Y.MINIFY_LANGS.some(([id]) => id === st.lang)) st.lang = "css";
    body.innerHTML = `
      ${inputBox("Pega CSS, HTML, JSON o SQL…", 8)}
      <div class="seg xt-seg">${Y.MINIFY_LANGS.map(([id, label]) => `<button data-mn="${id}" data-no-i18n>${label}</button>`).join("")}</div>
      <div class="seg xt-seg"><button data-mn-mode="min">${icon("minimize", 14)} Minificar</button><button data-mn-mode="pretty">${icon("maximize", 14)} Embellecer</button></div>
      <div class="http-meta mn-meta"></div>
      <div class="tool-out"><pre class="tool-result mono" data-empty="El resultado aparecerá aquí"></pre>${ioButtons()}</div>`;
    const ta = $("textarea", body), out = $(".tool-result", body), meta = $(".mn-meta", body);
    const sel = editor.selection();
    ta.value = sel || st.text;
    if (sel) {
      const s = sel.trim();
      st.lang = /^[[{]/.test(s) ? "json" : /^</.test(s) ? "html" : /^(select|insert|update|delete|create|with|alter)\b/i.test(s) ? "sql" : "css";
    }
    let result = "";
    const run = () => {
      const pretty = st.lang === "css" || st.lang === "json";
      if (!pretty) st.mode = "min";
      for (const x of body.querySelectorAll("[data-mn]")) x.classList.toggle("on", x.dataset.mn === st.lang);
      for (const x of body.querySelectorAll("[data-mn-mode]")) { x.classList.toggle("on", x.dataset.mnMode === st.mode); x.disabled = x.dataset.mnMode === "pretty" && !pretty; }
      st.text = ta.value;
      remember(KEY, st);
      result = ""; meta.innerHTML = "";
      out.classList.remove("err");
      if (!ta.value.trim()) { out.textContent = ""; return; }
      try {
        const r = Y.minify(ta.value, st.lang, st.mode);
        result = r.out;
        out.textContent = result;
        const cls = r.saved > 0 ? "ok" : "warn";
        meta.innerHTML = `<span data-no-i18n>${Y.formatBytes(r.before)} → ${Y.formatBytes(r.after)}</span><span class="http-status ${cls}" data-no-i18n>${r.saved > 0 ? "−" : "+"}${Math.abs(r.pct)}%</span><span>${esc(r.saved > 0 ? tt("ahorro de {0}", Y.formatBytes(r.saved)) : tt("{0} más", Y.formatBytes(-r.saved)))}</span>`;
      } catch (err) { out.classList.add("err"); out.textContent = tr(err.message); }
    };
    ta.addEventListener("input", run);
    wireInput(body, run);
    wireOutput(body, () => result);
    body.addEventListener("click", (e) => {
      const l = e.target.closest("[data-mn]");
      if (l) { st.lang = l.dataset.mn; run(); return; }
      const m = e.target.closest("[data-mn-mode]");
      if (m && !m.disabled) { st.mode = m.dataset.mnMode; run(); }
    });
    run();
  },

  env(body) {
    // Los valores de un .env suelen ser secretos: solo se recuerdan las opciones, nunca el texto.
    const KEY = "aurelius.mobile.env.v1";
    const TABS = [["json", "JSON"], ["docker", "docker -e"], ["compose", "compose"], ["example", ".env.example"]];
    const st = recall(KEY, { tab: "json", show: false });
    if (!TABS.some(([id]) => id === st.tab)) st.tab = "json";
    body.innerHTML = `
      ${inputBox("CLAVE=valor", 8)}
      <div class="env-head"><span class="env-sum"></span><button class="chip" data-env-show></button></div>
      <div class="env-problems"></div>
      <div class="env-list"></div>
      <div class="seg xt-seg">${TABS.map(([id, label]) => `<button data-env-tab="${id}" class="${id === st.tab ? "on" : ""}" data-no-i18n>${label}</button>`).join("")}</div>
      <div class="tool-out"><pre class="tool-result mono" data-empty="El resultado aparecerá aquí"></pre>${ioButtons()}</div>
      <button class="btn primary xt-wide" data-env-write>${icon("file-plus", 17)} Crear .env.example en el proyecto</button>`;
    const ta = $("textarea", body), out = $(".tool-result", body);
    const sel = editor.selection();
    ta.value = sel && /^\s*(export\s+)?[A-Za-z_]\w*\s*=/m.test(sel) ? sel : ENV_SAMPLE;
    let result = "", parsed = { entries: [], problems: [] };
    const mask = (v) => (v === "" ? "" : "•".repeat(Math.min(14, Math.max(6, v.length))));
    const run = () => {
      remember(KEY, st);
      const btn = $("[data-env-show]", body);
      btn.innerHTML = `${icon(st.show ? "lock" : "eye", 14)}${st.show ? "Ocultar valores" : "Mostrar valores"}`;
      parsed = Y.parseEnv(ta.value);
      const { entries, problems } = parsed;
      const bad = entries.filter((e) => e.issues.length).length;
      $(".env-sum", body).textContent = entries.length ? `${entries.length === 1 ? tt("1 variable") : tt("{0} variables", entries.length)}${bad ? ` · ${bad === 1 ? tt("1 con avisos") : tt("{0} con avisos", bad)}` : ""}` : tt("Sin variables");
      $(".env-problems", body).innerHTML = problems.length ? `<p class="xt-note">${problems.map((p) => esc(`${tt("Línea {0}", p.line)}: ${tt(p.msg)}`)).join("<br/>")}</p>` : "";
      $(".env-list", body).innerHTML = entries.map((e) => `<div class="env-row ${e.issues.length ? "warn" : ""}" data-copy="${esc(e.value)}" role="button" tabindex="0">
          <div class="env-main"><b class="mono" data-no-i18n>${esc(e.key || "∅")}</b><small class="mono ${st.show ? "" : "masked"}" data-no-i18n>${e.value === "" ? `<i>${esc(tt("(vacía)"))}</i>` : esc(st.show ? e.value.replace(/\n/g, "⏎") : mask(e.value))}</small></div>
          ${e.issues.length ? `<div class="env-tags">${e.issues.map((x) => `<span>${esc(tr(x))}</span>`).join("")}</div>` : ""}
        </div>`).join("");
      out.classList.remove("err");
      result = st.tab === "json" ? Y.envToJson(entries) : st.tab === "docker" ? Y.envToDocker(entries) : st.tab === "compose" ? Y.envToCompose(entries) : Y.envExample(ta.value);
      if (!entries.length && st.tab !== "example") result = "";
      out.textContent = result;
    };
    ta.addEventListener("input", run);
    wireInput(body, run);
    wireOutput(body, () => result);
    body.addEventListener("click", async (e) => {
      const b = e.target.closest("[data-env-tab]");
      if (b) { st.tab = b.dataset.envTab; for (const x of body.querySelectorAll("[data-env-tab]")) x.classList.toggle("on", x === b); run(); return; }
      if (e.target.closest("[data-env-show]")) { st.show = !st.show; run(); return; }
      if (e.target.closest("[data-env-write]")) {
        if (!parsed.entries.length) return toast(tt("Sin variables"));
        writeProjectFiles({ ".env.example": `${Y.envExample(ta.value).replace(/\n+$/, "")}\n` });
        return;
      }
      const row = e.target.closest(".env-row");
      if (row) { await call("clipboard.set", { text: row.dataset.copy }); toast(tt("Valor copiado")); }
    });
    run();
  },

  cidr(body) {
    const KEY = "aurelius.mobile.cidr.v1";
    const EXAMPLES = ["192.168.1.10/24", "10.0.0.0/8", "172.16.5.4/20", "100.64.0.1/10", "203.0.113.7/29"];
    const st = recall(KEY, { input: "192.168.1.10/24", split: 4 });
    body.innerHTML = `
      <input class="field-like mono ci-in" placeholder="192.168.1.10/24 o 10.0.0.5 255.255.0.0" autocapitalize="off" autocorrect="off" spellcheck="false" inputmode="decimal" enterkeyhint="done"/>
      <div class="xt-chips">${EXAMPLES.map((x) => `<button class="chip mono" data-ci="${x}" data-no-i18n>${x}</button>`).join("")}</div>
      <div class="sv-verdict ci-head"></div>
      <div class="color-values ci-out"></div>
      <p class="xt-label">Dividir en subredes</p>
      <label class="set-row xt-card"><span><b>Número de subredes</b><small class="ci-note"></small></span><input class="field-like mono ci-n xt-num" inputmode="numeric" maxlength="6" value="${Number(st.split) || 4}"/></label>
      <div class="tool-out"><pre class="tool-result mono ci-list" data-empty="El resultado aparecerá aquí"></pre>${ioButtons()}</div>`;
    const input = $(".ci-in", body), head = $(".ci-head", body);
    input.value = st.input;
    let result = "";
    const run = () => {
      st.input = input.value;
      st.split = Number($(".ci-n", body).value.replace(/\D/g, "")) || 1;
      remember(KEY, st);
      const outEl = $(".tool-result", body);
      result = "";
      try {
        const i = Y.cidrInfo(input.value);
        input.classList.remove("bad");
        head.className = "sv-verdict ci-head ok";
        head.innerHTML = `${icon("network", 18)}<div><b class="mono" data-no-i18n>${esc(i.cidr)}</b><small>${esc(tt(i.scope))} · ${esc(tt("clase {0}", i.cls))} · ${esc(i.hosts === 1 ? tt("1 host") : tt("{0} hosts", i.hosts.toLocaleString(locale())))}</small></div>`;
        const rows = [["Red", i.network], ["Broadcast", i.broadcast], ["Primer host", i.first], ["Último host", i.last], ["Hosts útiles", String(i.hosts)], ["Direcciones", String(i.total)], ["Máscara", `${i.mask} (/${i.prefix})`], ["Wildcard", i.wildcard], ["Máscara bin.", i.maskBinary], ["IP bin.", i.ipBinary], ["IP hex", i.hex]];
        $(".ci-out", body).innerHTML = rows.map(([k, v]) => `<button class="kv ${/bin/.test(k) ? "ci-bin" : ""}" data-copy="${esc(v)}"><span>${esc(k)}</span><code>${esc(v)}</code>${icon("copy", 14)}</button>`).join("");
        try {
          const s = Y.cidrSplit(input.value, st.split);
          const hosts = s.subnets[0].hosts;
          $(".ci-note", body).textContent = `${s.count !== st.split ? tt("Se crean {0} de /{1} (potencia de 2)", s.count, s.prefix) : tt("{0} subredes /{1}", s.count, s.prefix)} · ${hosts === 1 ? tt("1 host cada una") : tt("{0} hosts cada una", hosts)}`;
          const w = Math.max(...s.subnets.map((x) => x.cidr.length));
          result = s.subnets.map((x) => `${x.cidr.padEnd(w)}  ${x.first} – ${x.last}`).join("\n") + (s.truncated ? `\n… ${tt("y {0} más", s.count - s.subnets.length)}` : "");
          outEl.classList.remove("err");
          outEl.textContent = result;
        } catch (err) { outEl.classList.add("err"); outEl.textContent = tr(err.message); $(".ci-note", body).textContent = ""; }
      } catch (err) {
        input.classList.toggle("bad", Boolean(input.value.trim()));
        head.className = "sv-verdict ci-head bad";
        head.innerHTML = `${icon("info", 18)}<div><b>${esc(tr(err.message))}</b></div>`;
        $(".ci-out", body).innerHTML = "";
        $(".ci-note", body).textContent = "";
        outEl.classList.remove("err");
        outEl.textContent = "";
      }
    };
    body.addEventListener("input", run);
    wireCopy(body);
    wireOutput(body, () => result);
    body.addEventListener("click", (e) => {
      const c = e.target.closest("[data-ci]");
      if (c) { input.value = c.dataset.ci; run(); }
    });
    run();
  },

  commit(body) {
    const KEY = "aurelius.mobile.commit.v1";
    const st = recall(KEY, { type: "feat", scope: "", breaking: false, breakingNote: "", subject: "", body: "", footer: "" });
    body.innerHTML = `
      <div class="gen-opts">
        <label class="set-row"><span><b>Tipo</b><small class="cc-desc"></small></span><select class="field-like xt-select cc-type">${Y.COMMIT_TYPES.map(([id]) => `<option value="${id}" data-raw>${id}</option>`).join("")}</select></label>
        <label class="set-row"><span><b>Ámbito</b><small>Opcional: api, ui, auth…</small></span><input class="field-like mono xt-num-wide cc-scope" autocapitalize="off" autocorrect="off" spellcheck="false"/></label>
        <label class="set-row"><span><b>Cambio incompatible</b><small>Añade «!» y BREAKING CHANGE</small></span><input type="checkbox" class="switch cc-breaking"/></label>
      </div>
      <label class="xt-field cc-bnote-field"><small>Qué se rompe</small><textarea class="tool-text cc-bnote" rows="2" placeholder="Qué deja de funcionar y cómo migrar"></textarea></label>
      <div class="xt-field"><small class="cc-count-row"><span>Descripción</span><b class="cc-count mono" data-no-i18n></b></small><input class="field-like cc-subject" maxlength="120" placeholder="añade inicio de sesión con GitHub" autocapitalize="off" enterkeyhint="next"/></div>
      <textarea class="tool-text cc-body" rows="4" placeholder="Cuerpo (opcional): qué cambia y por qué"></textarea>
      <label class="xt-field"><small>Pie · issues que cierra (12, 15) o texto libre</small><input class="field-like mono cc-footer" placeholder="Closes #12" autocapitalize="off" autocorrect="off" spellcheck="false"/></label>
      <div class="cc-warn"></div>
      <div class="tool-out"><pre class="tool-result mono" data-empty="El resultado aparecerá aquí"></pre>${ioButtons()}</div>
      <div class="tool-actions cc-actions"><button class="btn ghost" data-cc-new>${icon("x", 16)} Vaciar</button><button class="btn primary" data-cc-git>${icon("commit", 17)} Usar en Git</button></div>`;
    const el = (s) => $(s, body);
    el(".cc-type").value = st.type; el(".cc-scope").value = st.scope; el(".cc-breaking").checked = st.breaking;
    el(".cc-bnote").value = st.breakingNote; el(".cc-subject").value = st.subject; el(".cc-body").value = st.body; el(".cc-footer").value = st.footer;
    let result = "";
    const run = () => {
      Object.assign(st, { type: el(".cc-type").value, scope: el(".cc-scope").value, breaking: el(".cc-breaking").checked, breakingNote: el(".cc-bnote").value, subject: el(".cc-subject").value, body: el(".cc-body").value, footer: el(".cc-footer").value });
      remember(KEY, st);
      el(".cc-bnote-field").hidden = !st.breaking;
      el(".cc-desc").textContent = tt(Y.COMMIT_TYPES.find(([id]) => id === st.type)?.[1] || "");
      result = st.subject.trim() ? Y.buildCommit(st) : "";
      el(".tool-result").textContent = result;
      const len = Y.buildCommit(st).split("\n")[0].length;
      el(".cc-count").textContent = `${len}/72`;
      el(".cc-count").classList.toggle("over", len > 72);
      const warns = Y.commitWarnings(st).filter((w) => st.subject.trim() || w === "Falta la descripción");
      el(".cc-warn").innerHTML = warns.map((w) => `<span>${icon("info", 13)}${esc(tt(w))}</span>`).join("");
    };
    body.addEventListener("input", run);
    body.addEventListener("change", run);
    wireOutput(body, () => result);
    body.addEventListener("click", (e) => {
      if (e.target.closest("[data-cc-new]")) {
        for (const s of [".cc-scope", ".cc-bnote", ".cc-subject", ".cc-body", ".cc-footer"]) el(s).value = "";
        el(".cc-breaking").checked = false;
        run();
        el(".cc-subject").focus();
        return;
      }
      if (e.target.closest("[data-cc-git]")) {
        if (!result) { toast(tt("Falta la descripción")); el(".cc-subject").focus(); return; }
        document.dispatchEvent(new CustomEvent("aurelius:commit-message", { detail: result }));
      }
    });
    run();
  },

  clamp(body) {
    const KEY = "aurelius.mobile.clamp.v1";
    const st = recall(KEY, { unit: "rem", minSize: 1, maxSize: 1.5, minVw: 360, maxVw: 1280, root: 16, ratio: 1.25, up: 5, down: 2, prefix: "step", vw: 820 });
    const num = (cls, v, mode = "decimal") => `<input class="field-like mono ${cls}" inputmode="${mode}" value="${esc(String(v))}" autocapitalize="off" spellcheck="false"/>`;
    body.innerHTML = `
      <div class="seg xt-seg cl-unit"><button data-cl-unit="rem" data-no-i18n>rem</button><button data-cl-unit="px" data-no-i18n>px</button></div>
      <div class="xt-fields">
        <label class="xt-field"><small>Tamaño mínimo <i class="cl-u" data-no-i18n></i></small>${num("cl-min", st.minSize)}</label>
        <label class="xt-field"><small>Tamaño máximo <i class="cl-u" data-no-i18n></i></small>${num("cl-max", st.maxSize)}</label>
        <label class="xt-field"><small>Viewport mínimo (px)</small>${num("cl-vmin", st.minVw, "numeric")}</label>
        <label class="xt-field"><small>Viewport máximo (px)</small>${num("cl-vmax", st.maxVw, "numeric")}</label>
      </div>
      <label class="set-row xt-card cl-root-row"><span><b>Tamaño raíz</b><small>font-size del html, en px</small></span>${num("cl-root xt-num", st.root)}</label>
      <div class="cl-stage"><p class="cl-sample">Texto fluido</p></div>
      <label class="set-row xt-card"><span><b>Viewport</b><small class="cl-at mono" data-no-i18n></small></span><input type="range" class="cl-vw" step="1"/></label>
      <div class="tool-out cl-out1"><pre class="tool-result mono" data-empty="El resultado aparecerá aquí"></pre>${ioButtons()}</div>
      <p class="xt-label">Escala tipográfica</p>
      <div class="gen-opts">
        <label class="set-row"><span><b>Proporción</b></span><select class="field-like xt-select cl-ratio">${Y.TYPE_RATIOS.map(([r, name]) => `<option value="${r}">${r} · ${name}</option>`).join("")}</select></label>
        <label class="set-row"><span><b>Pasos hacia arriba</b></span>${num("cl-up xt-num", st.up, "numeric")}</label>
        <label class="set-row"><span><b>Pasos hacia abajo</b></span>${num("cl-down xt-num", st.down, "numeric")}</label>
        <label class="set-row"><span><b>Prefijo</b><small>Nombre de las variables</small></span><input class="field-like mono cl-prefix xt-num-wide" value="${esc(st.prefix)}" autocapitalize="off" autocorrect="off" spellcheck="false"/></label>
      </div>
      <div class="cl-scale"></div>
      <div class="tool-out cl-out2"><pre class="tool-result mono" data-empty="El resultado aparecerá aquí"></pre>${ioButtons()}</div>`;
    const el = (s) => $(s, body);
    el(".cl-ratio").value = String(st.ratio);
    if (!el(".cl-ratio").value) el(".cl-ratio").value = "1.25";
    let css1 = "", css2 = "";
    const f = (s) => parseFloat(String(el(s).value).replace(",", "."));
    const run = () => {
      for (const b of body.querySelectorAll("[data-cl-unit]")) b.classList.toggle("on", b.dataset.clUnit === st.unit);
      for (const u of body.querySelectorAll(".cl-u")) u.textContent = `(${st.unit})`;
      el(".cl-root-row").hidden = st.unit !== "rem";
      Object.assign(st, { minSize: f(".cl-min"), maxSize: f(".cl-max"), minVw: f(".cl-vmin"), maxVw: f(".cl-vmax"), root: f(".cl-root") || 16, ratio: Number(el(".cl-ratio").value), up: Math.min(12, Math.max(0, parseInt(el(".cl-up").value, 10) || 0)), down: Math.min(6, Math.max(0, parseInt(el(".cl-down").value, 10) || 0)), prefix: el(".cl-prefix").value.trim() || "step" });
      const out1 = el(".cl-out1 .tool-result"), out2 = el(".cl-out2 .tool-result");
      css1 = ""; css2 = "";
      try {
        const c = Y.fluidClamp(st);
        const range = el(".cl-vw");
        range.min = Math.max(200, Math.round(st.minVw - 160));
        range.max = Math.round(st.maxVw + 320);
        if (!(st.vw >= Number(range.min) && st.vw <= Number(range.max))) st.vw = Math.round((st.minVw + st.maxVw) / 2);
        range.value = st.vw;
        const px = c.at(st.vw);
        el(".cl-sample").style.fontSize = `${px}px`;
        el(".cl-at").textContent = `${st.vw}px → ${Math.round(px * 100) / 100}px`;
        css1 = `font-size: ${c.css};`;
        out1.classList.remove("err");
        out1.textContent = css1;
        const sc = Y.typeScale(st);
        css2 = sc.css;
        out2.classList.remove("err");
        out2.textContent = css2;
        el(".cl-scale").innerHTML = sc.steps.slice().reverse().map((s) => {
          const size = Math.min(Math.max(s.min, s.max), Math.max(Math.min(s.min, s.max), s.min + ((s.max - s.min) * (st.vw - st.minVw)) / (st.maxVw - st.minVw)));
          return `<div class="cl-step"><small class="mono" data-no-i18n>${esc(s.name)} · ${Math.round(size * 10) / 10}px</small><span style="font-size:${Math.min(size, 64)}px" data-no-i18n>Aa Bb</span></div>`;
        }).join("");
        remember(KEY, st);
      } catch (err) {
        out1.classList.add("err"); out1.textContent = tr(err.message);
        out2.textContent = ""; el(".cl-scale").innerHTML = "";
      }
    };
    body.addEventListener("input", (e) => {
      if (e.target.closest(".cl-vw")) st.vw = Number(e.target.value);
      run();
    });
    body.addEventListener("change", run);
    wireOutput(el(".cl-out1"), () => css1);
    wireOutput(el(".cl-out2"), () => css2);
    body.addEventListener("click", (e) => {
      const u = e.target.closest("[data-cl-unit]");
      if (!u || u.dataset.clUnit === st.unit) return;
      // Convierte los tamaños a la nueva unidad para que no cambie el resultado.
      const R = f(".cl-root") || 16;
      for (const s of [".cl-min", ".cl-max"]) { const v = f(s); if (Number.isFinite(v)) el(s).value = String(+(u.dataset.clUnit === "px" ? v * R : v / R).toFixed(4)); }
      st.unit = u.dataset.clUnit;
      run();
    });
    run();
  },

  unicode(body) {
    const KEY = "aurelius.mobile.unicode.v1";
    const MAX = 400;
    const st = recall(KEY, { text: UNICODE_SAMPLE });
    body.innerHTML = `
      ${inputBox("Pega el texto a inspeccionar…", 4)}
      <div class="http-meta uc-meta"></div>
      <div class="uc-view mono" data-no-i18n></div>
      <div class="tool-actions"><button class="btn small primary" data-uc="clean">${icon("wand", 15)} Limpiar invisibles</button><button class="btn small" data-uc="conf">${icon("replace", 15)} Reemplazar confusables</button></div>
      <div class="tool-out uc-clean" hidden><pre class="tool-result mono" data-empty="(vacío)"></pre>${ioButtons()}<button class="chip uc-use" data-uc="use">${icon("enter", 14)}Usar como entrada</button></div>
      <div class="uc-wrap"><table class="uc-table"><thead><tr><th></th><th>Código</th><th>Nombre</th><th>UTF-8</th><th>JS</th><th>HTML</th></tr></thead><tbody></tbody></table></div>
      <p class="muted small-note uc-more"></p>`;
    const ta = $("textarea", body);
    const sel = editor.selection();
    ta.value = sel || st.text;
    let cleaned = "";
    const ABBR = { 0xfeff: "BOM", 0xa0: "NBSP", 0xad: "SHY", 0x200b: "ZWSP", 0x200c: "ZWNJ", 0x200d: "ZWJ", 0x200e: "LRM", 0x200f: "RLM", 0x202e: "RLO", 0x202d: "LRO", 0x2060: "WJ", 0x202f: "NNBSP" };
    const abbr = (r) => (ABBR[r.cp] ? ABBR[r.cp] : r.cp === 0x20 ? "␣" : r.cp < 0x20 ? String.fromCodePoint(0x2400 + r.cp) : r.cp === 0x7f ? "␡"
      : (r.name || "?").replace(/\(.*?\)/g, "").split(/[\s-]+/).filter(Boolean).map((w) => w[0]).join("").slice(0, 4));
    const glyph = (r) => (r.kind && r.kind !== "confusable" && r.kind !== "private" || r.cp === 0x20 ? `<i class="uc-ctl">${esc(abbr(r))}</i>` : esc(r.ch));
    const KIND = { control: "control", invisible: "invisible", bidi: "dirección (bidi)", space: "espacio especial", confusable: "confusable", whitespace: "espacio", private: "uso privado" };
    const run = () => {
      st.text = ta.value;
      remember(KEY, st);
      const rows = Y.inspectChars(ta.value);
      const s = Y.unicodeStats(ta.value);
      const tag = (n, one, many, cls) => (n ? `<span class="uc-tag ${cls}">${esc(n === 1 ? tt(one) : tt(many, n))}</span>` : "");
      $(".uc-meta", body).innerHTML = rows.length ? `<span>${esc(s.chars === 1 ? tt("1 carácter") : tt("{0} caracteres", s.chars))}</span><span>${esc(tt("{0} bytes UTF-8", s.bytes))}</span>${tag(s.invisible, "1 invisible", "{0} invisibles", "bad")}${tag(s.spaces, "1 espacio raro", "{0} espacios raros", "warn")}${tag(s.confusable, "1 confusable", "{0} confusables", "warn")}${!s.invisible && !s.spaces && !s.confusable ? `<span class="uc-tag ok">${esc(tt("Sin caracteres sospechosos"))}</span>` : ""}` : "";
      // Texto con los caracteres sospechosos resaltados.
      let view = "";
      for (const r of rows.slice(0, 4000)) {
        if (r.suspicious) view += `<mark class="uc-mark k-${r.kind}" title="${esc(`${r.code} ${r.name}`)}">${r.kind === "confusable" ? esc(r.ch) : esc(abbr(r))}</mark>${r.cp === 10 || r.cp === 0x2028 || r.cp === 0x2029 ? "\n" : ""}`;
        else view += esc(r.ch);
      }
      $(".uc-view", body).innerHTML = view;
      $(".uc-view", body).hidden = !rows.length;
      const cell = (v, cls = "") => `<td class="${cls}" data-copy="${esc(v)}">${esc(v)}</td>`;
      $(".uc-table tbody", body).innerHTML = rows.slice(0, MAX).map((r) => `<tr class="${r.suspicious ? `sus k-${r.kind}` : ""}">
          <td class="uc-g" data-copy="${esc(r.ch)}">${glyph(r)}</td>${cell(r.code, "mono")}
          <td class="uc-name"><b data-no-i18n>${esc(r.name || "—")}</b><small>${esc(tt(KIND[r.kind] || r.group))}${r.lookalike ? ` <span data-no-i18n>≈ ${esc(r.lookalike)}</span>` : ""}</small></td>
          ${cell(r.utf8, "mono")}${cell(r.js, "mono")}${cell(r.html, "mono")}</tr>`).join("");
      $(".uc-wrap", body).hidden = !rows.length;
      $(".uc-more", body).textContent = rows.length > MAX ? tt("Se muestran los primeros {0} de {1} caracteres.", MAX, rows.length) : "";
    };
    ta.addEventListener("input", run);
    wireInput(body, run);
    wireOutput(body, () => cleaned);
    body.addEventListener("click", async (e) => {
      const act = e.target.closest("[data-uc]")?.dataset.uc;
      if (act === "clean" || act === "conf") {
        cleaned = Y.cleanInvisible(ta.value, { confusables: act === "conf" });
        const box = $(".uc-clean", body);
        box.hidden = false;
        $(".tool-result", box).textContent = cleaned;
        const n = [...ta.value].length - [...cleaned].length;
        toast(cleaned === ta.value ? tt("No había nada que limpiar") : act === "clean" ? (n === 1 ? tt("1 carácter eliminado") : tt("{0} caracteres eliminados", n)) : tt("Texto normalizado"));
        return;
      }
      if (act === "use") { ta.value = cleaned; $(".uc-clean", body).hidden = true; run(); return; }
      const cp = e.target.closest("td[data-copy]");
      if (cp) { await call("clipboard.set", { text: cp.dataset.copy }); toast(tt("Copiado")); }
    });
    run();
  },

  uuid(body) { generator(body, "Cantidad", 5, (n) => Array.from({ length: n }, () => crypto.randomUUID()).join("\n")); },
  lorem(body) { generator(body, "Párrafos", 3, lorem); },
  password(body) {
    body.innerHTML = `
      <div class="gen-opts">
        <label class="set-row"><span><b>Longitud</b></span><input type="range" min="8" max="64" value="20" class="pw-len"/><output class="mono">20</output></label>
        <div class="seg multi">${[["a", "a-z"], ["A", "A-Z"], ["9", "0-9"], ["#", "!@#"]].map(([k, l]) => `<button class="on" data-set="${k}">${l}</button>`).join("")}</div>
      </div>
      <div class="tool-actions"><button class="btn small primary" data-gen>Generar</button></div>
      <div class="tool-out"><pre class="tool-result mono" data-empty="El resultado aparecerá aquí"></pre>${ioButtons()}</div>`;
    let result = "";
    const gen = () => {
      const len = Number($(".pw-len", body).value);
      $("output", body).textContent = len;
      const sets = [...body.querySelectorAll("[data-set].on")].map((b) => b.dataset.set);
      result = Array.from({ length: 5 }, () => password(len, sets)).join("\n");
      $(".tool-result", body).textContent = result;
    };
    $(".pw-len", body).addEventListener("input", gen);
    body.addEventListener("click", (e) => {
      const s = e.target.closest("[data-set]");
      if (s) { s.classList.toggle("on"); gen(); }
      if (e.target.closest("[data-gen]")) gen();
    });
    wireOutput(body, () => result.split("\n")[0]);
    gen();
  },

  diff(body) {
    body.innerHTML = `
      ${inputBox("Texto original…", 5)}
      ${inputBox("Texto nuevo…", 5)}
      <div class="tool-actions"><button class="btn small primary" data-compare>${icon("replace", 15)} Comparar</button></div>`;
    wireInput(body);
    body.addEventListener("click", async (e) => {
      if (!e.target.closest("[data-compare]")) return;
      const [a, b] = body.querySelectorAll("textarea");
      const res = await showDiff({ title: "Comparar textos", original: a.value, modified: b.value, readOnly: true });
      if (res === null) toast("Los textos son idénticos");
    });
  }
};

/* Estado recordado de las herramientas (localStorage; sin él, se usan los valores por defecto). */
function recall(key, def) {
  try {
    const v = JSON.parse(localStorage.getItem(key));
    return v && typeof v === "object" ? { ...def, ...v } : { ...def };
  } catch { return { ...def }; }
}

function remember(key, value) {
  try {
    const s = JSON.stringify(value);
    if (s.length < 200_000) localStorage.setItem(key, s);
  } catch { /* nada */ }
}

function wireCopy(body) {
  body.addEventListener("click", async (e) => {
    const cp = e.target.closest("[data-copy]");
    if (cp) { await call("clipboard.set", { text: cp.dataset.copy }); toast(tt("Copiado")); }
  });
}

const TYPES_SAMPLE = `{
  "id": 42,
  "nombre": "Ana",
  "email": null,
  "activo": true,
  "puntos": 9.5,
  "etiquetas": ["admin", "beta"],
  "direccion": { "ciudad": "Lima", "codigoPostal": "15001" },
  "pedidos": [
    { "id": 1, "total": 19.9, "pagado": true },
    { "id": 2, "total": 5, "cupon": "VERANO" }
  ]
}`;

const SQL_SAMPLE = `[
  { "id": 1, "nombre": "Ana", "email": "ana@ejemplo.com", "activo": true, "saldo": 120.5, "creado": "2026-03-01T10:00:00Z" },
  { "id": 2, "nombre": "Luis O'Brien", "email": null, "activo": false, "saldo": 0, "creado": "2026-03-02T16:30:00Z" }
]`;

const SVG_SAMPLE = `<?xml version="1.0" encoding="UTF-8"?>
<!-- Generado por un editor -->
<svg xmlns="http://www.w3.org/2000/svg" xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape" width="24" height="24" viewBox="0 0 24 24" version="1.1">
  <metadata>Datos del editor</metadata>
  <g fill="none" stroke="#38bdf8" stroke-width="2.0000" stroke-linecap="round" stroke-linejoin="round" inkscape:label="Capa 1">
    <path d="M 12.000000 2.500000 L 21.500000 7.250000 L 12.000000 12.000000 L 2.500000 7.250000 Z"/>
    <path d="M 2.500000 16.750000 L 12.000000 21.500000 L 21.500000 16.750000"/>
    <path d="M 2.500000 12.000000 L 12.000000 16.750000 L 21.500000 12.000000"/>
  </g>
</svg>`;

const MINIFY_SAMPLE = `/* Botón principal */
.boton {
  display: inline-flex;
  padding: 12px 20px;
  border-radius: 12px;
  background: linear-gradient(135deg, #38bdf8, #a78bfa);
}

.boton:hover > .icono {
  transform: translateX(2px);
}`;

const ENV_SAMPLE = `# Servidor
PORT=3000
NODE_ENV=development

# Base de datos
DATABASE_URL="postgres://app:secreto@localhost:5432/app"
REDIS_URL=
API_KEY='sk-demo-123' # clave de pruebas
PORT=8080`;

const UNICODE_SAMPLE = "Hola\u00a0mundo\u200b — раypal.com “citas” 👋🏽\uFEFF";

function generator(body, label, def, fn) {
  body.innerHTML = `
    <div class="gen-opts"><label class="set-row"><span><b>${label}</b></span><input type="range" min="1" max="20" value="${def}" class="gen-n"/><output class="mono">${def}</output></label></div>
    <div class="tool-actions"><button class="btn small primary" data-gen>Generar</button></div>
    <div class="tool-out"><pre class="tool-result mono" data-empty="El resultado aparecerá aquí"></pre>${ioButtons()}</div>`;
  let result = "";
  const gen = () => {
    const n = Number($(".gen-n", body).value);
    $("output", body).textContent = n;
    result = fn(n);
    $(".tool-result", body).textContent = result;
  };
  $(".gen-n", body).addEventListener("input", gen);
  body.addEventListener("click", (e) => { if (e.target.closest("[data-gen]")) gen(); });
  wireOutput(body, () => result);
  gen();
}

/** Escribe archivos en la raíz del proyecto abierto (pide confirmación si ya existen). */
async function writeProjectFiles(files) {
  if (!session.project) return toast(tt("Abre un proyecto primero"));
  const entries = Object.entries(files).map(([rel, text]) => [joinPath(session.project, rel), text, rel]);
  const exists = [];
  for (const [path, , rel] of entries) if ((await nfs.stat(path).catch(() => ({})))?.exists) exists.push(rel);
  if (exists.length && !await confirm(tt("Sobrescribir archivos"), tt("Ya existe: {0}", exists.join(", ")), { ok: tt("Sobrescribir"), danger: true })) return;
  try {
    for (const [path, text] of entries) {
      await nfs.write(path, text);
      if (editor.openPaths?.().includes(path)) await editor.reloadFromDisk(path);
    }
    document.dispatchEvent(new CustomEvent("aurelius:file-created"));
    toast(tt("Creado: {0}", entries.map(([, , rel]) => rel).join(", ")));
  } catch (err) {
    toast(tr(err.message || String(err)), { kind: "error" });
  }
}
