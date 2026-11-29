// Caja de herramientas para desarrolladores: funcionan sin conexión y se integran con el editor
// (usar la selección como entrada, insertar o reemplazar con el resultado).
import { locale, t as tt, tr } from "./i18n.js";
import * as editor from "./editor.js";
import { call, httpStream } from "./native.js";
import { showDiff } from "./diff.js";
import { icon } from "./icons.js";
import { $, esc, toast } from "./ui.js";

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
