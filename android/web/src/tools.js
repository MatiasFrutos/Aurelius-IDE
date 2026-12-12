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
