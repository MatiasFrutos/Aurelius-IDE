// Lógica pura de las herramientas «más» (JSON → tipos, JSON → SQL, contraste WCAG, SVG, minificar,
// .env, subredes IPv4, commit convencional, tipografía fluida e inspector Unicode).
// Sin dependencias del navegador: se prueba también con Node.

const enc = new TextEncoder();
export const byteSize = (s) => enc.encode(String(s)).length;

/** 1234 → "1,2 KB" (para mostrar ahorros de tamaño). */
export function formatBytes(n) {
  if (n < 1024) return `${n} B`;
  const kb = n / 1024;
  return kb < 1024 ? `${kb.toFixed(kb < 10 ? 2 : 1)} KB` : `${(kb / 1024).toFixed(2)} MB`;
}

const trimNum = (n, d = 4) => String(Number(Number(n).toFixed(d))).replace(/^-0$/, "0");

/* ------------------------------------------------------------------ */
/* JSON → tipos (TypeScript, Zod, Rust, Go, Python)                    */
/* ------------------------------------------------------------------ */

export const TYPE_TARGETS = [["ts", "TypeScript"], ["zod", "Zod"], ["rust", "Rust"], ["go", "Go"], ["python", "Python"]];

const splitWords = (s) => String(s).replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2").split(/[^A-Za-z0-9]+/).filter(Boolean);
export const pascal = (s) => splitWords(s).map((w) => w[0].toUpperCase() + w.slice(1).toLowerCase()).join("");
export const snake = (s) => splitWords(s).map((w) => w.toLowerCase()).join("_");
const camel = (s) => { const p = pascal(s); return p ? p[0].toLowerCase() + p.slice(1) : p; };

function singular(w) {
  if (/ies$/i.test(w)) return w.slice(0, -3) + "y";
  if (/(ss|us|is)$/i.test(w)) return w;
  if (/(sh|ch|x|z|ss|us)es$/i.test(w)) return w.slice(0, -2);
  if (/s$/i.test(w) && w.length > 3) return w.slice(0, -1);
  return w;
}

// Forma inferida: unión de lo visto en todos los valores.
const shape = () => ({ nul: false, prims: new Set(), arr: null, hasArr: false, obj: null });

function infer(v, s = shape()) {
  if (v === null) s.nul = true;
  else if (Array.isArray(v)) {
    s.hasArr = true;
    s.arr ||= shape();
    for (const x of v) infer(x, s.arr);
  } else if (typeof v === "object") {
    s.obj ||= { fields: new Map(), seen: new Map(), n: 0 };
    s.obj.n++;
    for (const [k, x] of Object.entries(v)) {
      if (!s.obj.fields.has(k)) s.obj.fields.set(k, shape());
      infer(x, s.obj.fields.get(k));
      s.obj.seen.set(k, (s.obj.seen.get(k) || 0) + 1);
    }
  } else if (typeof v === "boolean") s.prims.add("bool");
  else if (typeof v === "number") s.prims.add(Number.isInteger(v) ? "int" : "float");
  else s.prims.add("string");
  return s;
}

const isEmptyShape = (s) => !s.prims.size && !s.hasArr && !s.obj;

/** Asigna nombres a los objetos (Root, Address, Item…) y devuelve la lista en orden de aparición. */
function nameObjects(root, rootName) {
  const used = new Set();
  const list = [];
  const uniq = (n) => { let x = n, i = 2; while (used.has(x)) x = `${n}${i++}`; used.add(x); return x; };
  const walk = (s, hint) => {
    if (s.obj) {
      s.obj.name = uniq(pascal(hint) || "Item");
      list.push(s.obj);
      for (const [k, f] of s.obj.fields) walk(f, /^\d/.test(pascal(k)) ? `${s.obj.name}${pascal(k)}` : pascal(k) || `${s.obj.name}Item`);
    }
    if (s.arr) walk(s.arr, s.obj ? `${hint}Item` : singular(hint));
  };
  walk(root, rootName);
  return list;
}

const TS_ID = /^[A-Za-z_$][\w$]*$/;

function tsType(s) {
  const parts = [];
  if (s.prims.has("string")) parts.push("string");
  if (s.prims.has("int") || s.prims.has("float")) parts.push("number");
  if (s.prims.has("bool")) parts.push("boolean");
  if (s.obj) parts.push(s.obj.name);
  if (s.hasArr) { const inner = isEmptyShape(s.arr) && !s.arr.nul ? "unknown" : tsType(s.arr); parts.push(/[|]/.test(inner) ? `(${inner})[]` : `${inner}[]`); }
  if (!parts.length) return s.nul ? "null" : "unknown";
  if (s.nul) parts.push("null");
  return parts.join(" | ");
}

function zodType(s) {
  const parts = [];
  if (s.prims.has("string")) parts.push("z.string()");
  if (s.prims.has("int") && !s.prims.has("float")) parts.push("z.number().int()");
  else if (s.prims.has("float")) parts.push("z.number()");
  if (s.prims.has("bool")) parts.push("z.boolean()");
  if (s.obj) parts.push(`${s.obj.name}Schema`);
  if (s.hasArr) parts.push(`z.array(${isEmptyShape(s.arr) && !s.arr.nul ? "z.unknown()" : zodType(s.arr)})`);
  if (!parts.length) return s.nul ? "z.null()" : "z.unknown()";
  const base = parts.length > 1 ? `z.union([${parts.join(", ")}])` : parts[0];
  return s.nul ? `${base}.nullable()` : base;
}

const RUST_KW = new Set("as async await break const continue crate dyn else enum extern false fn for if impl in let loop match mod move mut pub ref return self static struct super trait true type unsafe use where while abstract become box do final macro override priv typeof unsized virtual yield try".split(" "));

function rustType(s) {
  const kinds = (s.prims.size ? 1 : 0) + (s.obj ? 1 : 0) + (s.hasArr ? 1 : 0);
  let t;
  const numOnly = s.prims.size && [...s.prims].every((p) => p === "int" || p === "float");
  if (!kinds) t = "serde_json::Value";
  else if (kinds > 1 || (s.prims.size > 1 && !numOnly)) t = "serde_json::Value";
  else if (s.obj) t = s.obj.name;
  else if (s.hasArr) t = `Vec<${isEmptyShape(s.arr) ? "serde_json::Value" : rustType(s.arr)}>`;
  else if (s.prims.has("float")) t = "f64";
  else t = { int: "i64", bool: "bool", string: "String" }[[...s.prims][0]];
  return s.nul && t !== "serde_json::Value" ? `Option<${t}>` : t;
}

const GO_INIT = new Set(["id", "url", "uri", "api", "http", "https", "json", "xml", "sql", "html", "css", "ip", "uuid", "cpu", "dns", "tcp", "udp", "ui", "io", "os", "ttl", "utf8", "ascii", "tls", "ssh", "jwt", "eof"]);
const goName = (k) => {
  const n = splitWords(k).map((w) => (GO_INIT.has(w.toLowerCase()) ? w.toUpperCase() : w[0].toUpperCase() + w.slice(1).toLowerCase())).join("");
  return !n ? "Field" : /^\d/.test(n) ? `F${n}` : n;
};

function goType(s) {
  const kinds = (s.prims.size ? 1 : 0) + (s.obj ? 1 : 0) + (s.hasArr ? 1 : 0);
  const numOnly = s.prims.size && [...s.prims].every((p) => p === "int" || p === "float");
  let t;
  if (!kinds || kinds > 1 || (s.prims.size > 1 && !numOnly)) return "any";
  if (s.obj) t = s.obj.name;
  else if (s.hasArr) return `[]${isEmptyShape(s.arr) ? "any" : goType(s.arr)}`;
  else if (s.prims.has("float")) t = "float64";
  else t = { int: "int64", bool: "bool", string: "string" }[[...s.prims][0]];
  return s.nul ? `*${t}` : t;
}

const PY_KW = new Set("False None True and as assert async await break class continue def del elif else except finally for from global if import in is lambda nonlocal not or pass raise return try while with yield match case type".split(" "));

function pyType(s) {
  const parts = [];
  if (s.prims.has("string")) parts.push("str");
  if (s.prims.has("float")) parts.push("float");
  else if (s.prims.has("int")) parts.push("int");
  if (s.prims.has("bool")) parts.push("bool");
  if (s.obj) parts.push(s.obj.name);
  if (s.hasArr) parts.push(`list[${isEmptyShape(s.arr) && !s.arr.nul ? "Any" : pyType(s.arr)}]`);
  if (!parts.length) return s.nul ? "None" : "Any";
  if (s.nul) parts.push("None");
  return parts.join(" | ");
}

/** Genera tipos a partir de un JSON. Las formas de los objetos de una lista se combinan (campos opcionales si faltan). */
export function jsonToTypes(input, target = "ts", rootName = "Root") {
  let data = input;
  if (typeof input === "string") {
    if (!input.trim()) throw new Error("Pega un JSON");
    try { data = JSON.parse(input); } catch (e) { throw new Error(`JSON no válido: ${e.message}`); }
  }
  const root = infer(data);
  const rname = pascal(rootName) || "Root";
  const objs = nameObjects(root, rname);
  // Alias para la raíz cuando no es un objeto: Root[] → RootList, primitivo → Root.
  const alias = root.obj ? null : root.hasArr ? `${rname}List` : rname;
  const optional = (o, k) => o.seen.get(k) < o.n;
  const out = [];
  if (target === "ts") {
    for (const o of objs) {
      const body = [...o.fields].map(([k, f]) => `  ${TS_ID.test(k) ? k : JSON.stringify(k)}${optional(o, k) ? "?" : ""}: ${tsType(f)};`);
      out.push(`export interface ${o.name} {\n${body.join("\n")}\n}`);
    }
    if (alias) out.unshift(`export type ${alias} = ${tsType(root)};`);
    return out.join("\n\n");
  }
  if (target === "zod") {
    for (const o of [...objs].reverse()) {
      const body = [...o.fields].map(([k, f]) => `  ${TS_ID.test(k) ? k : JSON.stringify(k)}: ${zodType(f)}${optional(o, k) ? ".optional()" : ""},`);
      out.push(`export const ${o.name}Schema = z.object({\n${body.join("\n")}\n});\nexport type ${o.name} = z.infer<typeof ${o.name}Schema>;`);
    }
    if (alias) out.push(`export const ${alias}Schema = ${zodType(root)};\nexport type ${alias} = z.infer<typeof ${alias}Schema>;`);
    return `import { z } from "zod";\n\n${out.join("\n\n")}`;
  }
  if (target === "rust") {
    for (const o of objs) {
      const body = [...o.fields].map(([k, f]) => {
        let n = snake(k) || "field";
        if (/^\d/.test(n)) n = `f_${n}`;
        if (RUST_KW.has(n)) n = `${n}_`;
        let t = rustType(f);
        const opt = optional(o, k);
        if (opt && !t.startsWith("Option<")) t = `Option<${t}>`;
        const attrs = [];
        if (n !== k) attrs.push(`rename = ${JSON.stringify(k)}`);
        if (opt) attrs.push("default", 'skip_serializing_if = "Option::is_none"');
        return `${attrs.length ? `    #[serde(${attrs.join(", ")})]\n` : ""}    pub ${n}: ${t},`;
      });
      out.push(`#[derive(Debug, Clone, Serialize, Deserialize)]\npub struct ${o.name} {\n${body.join("\n")}\n}`);
    }
    if (alias) out.unshift(`pub type ${alias} = ${rustType(root)};`);
    return `use serde::{Deserialize, Serialize};\n\n${out.join("\n\n")}`;
  }
  if (target === "go") {
    for (const o of objs) {
      const used = new Set();
      const rows = [...o.fields].map(([k, f]) => {
        let n = goName(k), i = 2;
        while (used.has(n)) n = `${goName(k)}${i++}`;
        used.add(n);
        return [n, goType(f), `\`json:"${k.replace(/[`"]/g, "")}${optional(o, k) ? ",omitempty" : ""}"\``];
      });
      const w0 = Math.max(0, ...rows.map((r) => r[0].length)), w1 = Math.max(0, ...rows.map((r) => r[1].length));
      out.push(`type ${o.name} struct {\n${rows.map(([a, b, c]) => `\t${a.padEnd(w0)} ${b.padEnd(w1)} ${c}`).join("\n")}\n}`);
    }
    if (alias) out.unshift(`type ${alias} ${goType(root)}`);
    return out.join("\n\n");
  }
  if (target === "python") {
    for (const o of [...objs].reverse()) {
      const fields = [...o.fields].map(([k, f]) => {
        let n = snake(k) || "field";
        if (/^\d/.test(n)) n = `f_${n}`;
        if (PY_KW.has(n)) n = `${n}_`;
        let t = pyType(f);
        const opt = optional(o, k);
        if (opt && !/\bNone\b/.test(t)) t = `${t} | None`;
        return { line: `    ${n}: ${t}${opt ? " = None" : ""}${n !== k ? `  # ${JSON.stringify(k)}` : ""}`, opt };
      });
      // En un dataclass, los campos con valor por defecto van al final.
      const body = [...fields.filter((f) => !f.opt), ...fields.filter((f) => f.opt)].map((f) => f.line);
      out.push(`@dataclass\nclass ${o.name}:\n${body.join("\n") || "    pass"}`);
    }
    if (alias) out.push(`${alias} = ${pyType(root)}`);
    return `from __future__ import annotations\n\nfrom dataclasses import dataclass\nfrom typing import Any\n\n\n${out.join("\n\n\n")}`;
  }
  throw new Error("Lenguaje no soportado");
}

/* ------------------------------------------------------------------ */
/* JSON → SQL (CREATE TABLE + INSERT)                                  */
/* ------------------------------------------------------------------ */

export const SQL_DIALECTS = [["postgres", "PostgreSQL"], ["sqlite", "SQLite"], ["mysql", "MySQL"]];

const SQL_RESERVED = new Set("all and any as asc between by case check column constraint create cross current_date current_time current_timestamp default delete desc distinct drop else end exists false fetch for foreign from full grant group having in index inner insert intersect into is join key left like limit natural not null offset on or order outer primary references right select set table then to true union unique update user using values when where with order range rank rows row date time timestamp year month day hour minute second level comment status password".split(" "));
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const ISO_DT = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?$/;

export function sqlQuote(name, dialect = "postgres") {
  const n = String(name);
  if (/^[a-z_][a-z0-9_]*$/.test(n) && !SQL_RESERVED.has(n)) return n;
  return dialect === "mysql" ? `\`${n.replace(/`/g, "``")}\`` : `"${n.replace(/"/g, '""')}"`;
}

/** Tipo SQL de una columna a partir de sus valores (sin nulos). */
export function sqlColumnType(values, dialect = "postgres") {
  const vs = values.filter((v) => v !== null && v !== undefined);
  const T = {
    postgres: { int: "INTEGER", big: "BIGINT", num: "DOUBLE PRECISION", bool: "BOOLEAN", date: "DATE", ts: "TIMESTAMP", tstz: "TIMESTAMPTZ", json: "JSONB", text: "TEXT" },
    sqlite: { int: "INTEGER", big: "INTEGER", num: "REAL", bool: "INTEGER", date: "TEXT", ts: "TEXT", tstz: "TEXT", json: "TEXT", text: "TEXT" },
    mysql: { int: "INT", big: "BIGINT", num: "DOUBLE", bool: "BOOLEAN", date: "DATE", ts: "DATETIME", tstz: "DATETIME", json: "JSON", text: "TEXT" }
  }[dialect];
  if (!vs.length) return { kind: "text", sql: T.text };
  const all = (f) => vs.every(f);
  let kind = "text";
  if (all((v) => typeof v === "boolean")) kind = "bool";
  else if (all((v) => typeof v === "number" && Number.isInteger(v))) kind = all((v) => Math.abs(v) <= 2147483647) ? "int" : "big";
  else if (all((v) => typeof v === "number")) kind = "num";
  else if (all((v) => typeof v === "string" && ISO_DATE.test(v))) kind = "date";
  else if (all((v) => typeof v === "string" && (ISO_DT.test(v) || ISO_DATE.test(v)))) kind = vs.some((v) => /(Z|[+-]\d{2}:?\d{2})$/.test(v)) ? "tstz" : "ts";
  else if (all((v) => typeof v === "object")) kind = "json";
  let sql = T[kind];
  if (kind === "text" && dialect === "mysql") {
    const max = Math.max(...vs.map((v) => String(typeof v === "object" ? JSON.stringify(v) : v).length));
    sql = max <= 255 ? "VARCHAR(255)" : "TEXT";
  }
  return { kind, sql };
}

function sqlLiteral(v, kind, dialect) {
  if (v === null || v === undefined) return "NULL";
  if (kind === "bool" && typeof v === "boolean") return dialect === "sqlite" ? (v ? "1" : "0") : v ? "TRUE" : "FALSE";
  if ((kind === "int" || kind === "big" || kind === "num") && typeof v === "number") return Number.isFinite(v) ? String(v) : "NULL";
  let s = typeof v === "object" ? JSON.stringify(v) : String(v);
  if (dialect === "mysql" && (kind === "ts" || kind === "tstz") && ISO_DT.test(s)) {
    // MySQL no acepta la «T» ni la zona: se guarda en UTC si la trae.
    const d = /(Z|[+-]\d{2}:?\d{2})$/.test(s) ? new Date(s) : null;
    s = d && !Number.isNaN(d.getTime()) ? d.toISOString().slice(0, 19).replace("T", " ") : s.replace("T", " ").replace(/(\.\d+)?$/, "");
  }
  s = s.replace(/'/g, "''");
  if (dialect === "mysql") s = s.replace(/\\/g, "\\\\");
  return `'${s}'`;
}

/** Array de objetos → CREATE TABLE + INSERT. `pk`: columna existente o nueva columna autoincremental. */
export function jsonToSql(input, { dialect = "postgres", table = "datos", pk = "", batch = 500 } = {}) {
  let data = input;
  if (typeof input === "string") {
    if (!input.trim()) throw new Error("Pega un array JSON de objetos");
    try { data = JSON.parse(input); } catch (e) { throw new Error(`JSON no válido: ${e.message}`); }
  }
  const rows = Array.isArray(data) ? data : [data];
  if (!rows.length) throw new Error("El array está vacío");
  if (!rows.every((r) => r && typeof r === "object" && !Array.isArray(r))) throw new Error("Cada elemento debe ser un objeto");
  const cols = [...new Set(rows.flatMap((r) => Object.keys(r)))];
  if (!cols.length) throw new Error("Los objetos no tienen campos");
  const q = (n) => sqlQuote(n, dialect);
  const tname = q(String(table).trim() || "datos");
  const types = Object.fromEntries(cols.map((c) => [c, sqlColumnType(rows.map((r) => r[c]), dialect)]));
  const key = String(pk).trim();
  const defs = [];
  if (key && !cols.includes(key)) {
    defs.push(`${q(key)} ${{ postgres: "BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY", sqlite: "INTEGER PRIMARY KEY AUTOINCREMENT", mysql: "BIGINT AUTO_INCREMENT PRIMARY KEY" }[dialect]}`);
  }
  for (const c of cols) {
    const notNull = rows.every((r) => r[c] !== null && r[c] !== undefined);
    defs.push(`${q(c)} ${types[c].sql}${c === key ? " PRIMARY KEY" : notNull ? " NOT NULL" : ""}`);
  }
  const out = [`CREATE TABLE ${tname} (\n  ${defs.join(",\n  ")}\n);`];
  for (let i = 0; i < rows.length; i += batch) {
    const chunk = rows.slice(i, i + batch);
    out.push(`INSERT INTO ${tname} (${cols.map(q).join(", ")}) VALUES\n${chunk.map((r) => `  (${cols.map((c) => sqlLiteral(r[c], types[c].kind, dialect)).join(", ")})`).join(",\n")};`);
  }
  return out.join("\n\n");
}

/* ------------------------------------------------------------------ */
/* Contraste WCAG                                                      */
/* ------------------------------------------------------------------ */

const NAMED = { black: "#000000", white: "#ffffff", red: "#ff0000", green: "#008000", blue: "#0000ff", yellow: "#ffff00", orange: "#ffa500", purple: "#800080", gray: "#808080", grey: "#808080", silver: "#c0c0c0", navy: "#000080", teal: "#008080", maroon: "#800000", olive: "#808000", lime: "#00ff00", aqua: "#00ffff", cyan: "#00ffff", fuchsia: "#ff00ff", magenta: "#ff00ff", pink: "#ffc0cb", brown: "#a52a2a", gold: "#ffd700", indigo: "#4b0082", violet: "#ee82ee", coral: "#ff7f50", salmon: "#fa8072", tomato: "#ff6347", crimson: "#dc143c", rebeccapurple: "#663399", transparent: "#ffffff" };

function hslToRgb(h, s, l) {
  h = ((h % 360) + 360) % 360; s = Math.max(0, Math.min(1, s)); l = Math.max(0, Math.min(1, l));
  const k = (n) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return { r: Math.round(f(0) * 255), g: Math.round(f(8) * 255), b: Math.round(f(4) * 255) };
}

export function rgbToHsl({ r, g, b }) {
  const rn = r / 255, gn = g / 255, bn = b / 255;
  const max = Math.max(rn, gn, bn), min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  let h = 0, s = 0;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    h = (max === rn ? (gn - bn) / d + (gn < bn ? 6 : 0) : max === gn ? (bn - rn) / d + 2 : (rn - gn) / d + 4) * 60;
  }
  return { h, s, l };
}

/** #rgb, #rrggbb(aa), rgb(), hsl() o un nombre común → {r, g, b} (sin alfa) o null. */
export function parseCssColor(input) {
  let s = String(input).trim().toLowerCase();
  if (NAMED[s]) s = NAMED[s];
  let m = /^#?([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/.exec(s);
  if (m) {
    let h = m[1];
    if (h.length <= 4) h = [...h.slice(0, 3)].map((c) => c + c).join("");
    return { r: parseInt(h.slice(0, 2), 16), g: parseInt(h.slice(2, 4), 16), b: parseInt(h.slice(4, 6), 16) };
  }
  m = /^rgba?\(\s*([\d.]+%?)[\s,]+([\d.]+%?)[\s,]+([\d.]+%?)(?:\s*[,/]\s*[\d.]+%?)?\s*\)$/.exec(s);
  if (m) {
    const ch = (x) => Math.round(Math.max(0, Math.min(255, x.endsWith("%") ? parseFloat(x) * 2.55 : parseFloat(x))));
    return { r: ch(m[1]), g: ch(m[2]), b: ch(m[3]) };
  }
  m = /^hsla?\(\s*(-?[\d.]+)(?:deg)?[\s,]+([\d.]+)%[\s,]+([\d.]+)%(?:\s*[,/]\s*[\d.]+%?)?\s*\)$/.exec(s);
  if (m) return hslToRgb(Number(m[1]), Number(m[2]) / 100, Number(m[3]) / 100);
  return null;
}

export const toHex = ({ r, g, b }) => `#${[r, g, b].map((x) => Math.round(x).toString(16).padStart(2, "0")).join("")}`;

export function luminance({ r, g, b }) {
  const lin = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

export function contrastRatio(a, b) {
  const A = luminance(a), B = luminance(b);
  return (Math.max(A, B) + 0.05) / (Math.min(A, B) + 0.05);
}

/** Qué niveles WCAG 2.x se cumplen con un contraste dado. */
export function wcagLevels(ratio) {
  const r = Math.floor(ratio * 100) / 100; // WCAG no redondea hacia arriba
  return { aaNormal: r >= 4.5, aaLarge: r >= 3, aaaNormal: r >= 7, aaaLarge: r >= 4.5, ui: r >= 3 };
}

/** Color de texto más parecido (mismo tono y saturación) que alcanza el contraste objetivo, o null. */
export function suggestForeground(fg, bg, target = 4.5) {
  if (contrastRatio(fg, bg) >= target) return toHex(fg);
  const { h, s, l } = rgbToHsl(fg);
  const best = [];
  for (const dir of [-1, 1]) {
    const edge = dir < 0 ? 0 : 1;
    if (contrastRatio(hslToRgb(h, s, edge), bg) < target) continue;
    let lo = l, hi = edge; // lo: no cumple · hi: cumple
    for (let i = 0; i < 30; i++) {
      const mid = (lo + hi) / 2;
      if (contrastRatio(hslToRgb(h, s, mid), bg) >= target) hi = mid; else lo = mid;
    }
    let c = hslToRgb(h, s, hi);
    // El redondeo a 8 bits puede dejarlo justo por debajo: un paso más.
    for (let k = 0; k < 20 && contrastRatio(c, bg) < target; k++) c = hslToRgb(h, s, hi + dir * 0.004 * (k + 1));
    if (contrastRatio(c, bg) >= target) best.push({ c, d: Math.abs(hi - l) });
  }
  if (!best.length) return null;
  best.sort((a, b) => a.d - b.d);
  return toHex(best[0].c);
}

/* ------------------------------------------------------------------ */
/* SVG: optimizar, data URI y componente React                         */
/* ------------------------------------------------------------------ */

const SVG_TOKEN = /<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<![^>]*>|<\?[\s\S]*?\?>|<\/?[A-Za-z][\w:.-]*(?:[^>"']|"[^"]*"|'[^']*')*>|[^<]+|</g;
const ATTR_RE = /([^\s=/>"']+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g;

function parseTag(tok) {
  const m = /^<(\/)?([A-Za-z][\w:.-]*)([\s\S]*?)(\/)?>$/.exec(tok);
  if (!m) return null;
  const attrs = [];
  let a;
  ATTR_RE.lastIndex = 0;
  while ((a = ATTR_RE.exec(m[3]))) attrs.push([a[1], a[2] ?? a[3] ?? a[4] ?? null]);
  return { close: Boolean(m[1]), name: m[2], attrs, self: Boolean(m[4]) };
}

const tagString = (t, quote = '"') => `<${t.name}${t.attrs.map(([k, v]) => (v === null ? ` ${k}` : ` ${k}=${quote}${v.replace(new RegExp(quote, "g"), quote === '"' ? "&quot;" : "&apos;")}${quote}`)).join("")}${t.self ? "/" : ""}>`;

function assertSvg(src) {
  if (!/<svg[\s>]/i.test(String(src))) throw new Error("No parece un SVG (falta la etiqueta <svg>)");
}

const NUMERIC_ATTRS = new Set(["d", "points", "viewBox", "x", "y", "x1", "y1", "x2", "y2", "cx", "cy", "r", "rx", "ry", "fx", "fy", "width", "height", "transform", "gradientTransform", "patternTransform", "stroke-width", "stroke-dashoffset", "stroke-dasharray", "offset", "opacity", "fill-opacity", "stroke-opacity", "stop-opacity", "font-size", "dx", "dy", "stroke-miterlimit"]);
const EDITOR_NS = /^(inkscape|sodipodi|sketch|serif|adobe|i|x|graph|figma|krita|xodm|ns\d+):/i;

/** Optimiza un SVG: quita comentarios, metadatos y atributos de editores, colapsa espacios y redondea números. */
export function svgOptimize(src, { decimals = 2 } = {}) {
  assertSvg(src);
  const round = (v) => v.replace(/-?(?:\d+\.\d+|\.\d+|\d+)(?:e[-+]?\d+)?/gi, (n) => {
    const x = Number(n);
    if (!Number.isFinite(x)) return n;
    return String(Number(x.toFixed(decimals))).replace(/^-0$/, "0");
  });
  const out = [];
  let skip = 0;
  const usesXlink = /\sxlink:/.test(String(src).replace(/xmlns:xlink=/g, ""));
  for (const tok of String(src).match(SVG_TOKEN) || []) {
    if (tok.startsWith("<!--") || tok.startsWith("<?") || /^<!DOCTYPE/i.test(tok)) continue;
    if (tok.startsWith("<![CDATA[")) { if (!skip) out.push(tok); continue; }
    if (tok[0] === "<" && tok.length > 1) {
      const t = parseTag(tok);
      if (!t) continue;
      const drop = /^(metadata|sodipodi:|inkscape:|sketch:)/i.test(t.name) || EDITOR_NS.test(t.name);
      if (t.close) { if (skip) { skip--; continue; } out.push(`</${t.name}>`); continue; }
      if (skip || drop) { if (!t.self) skip++; continue; }
      t.attrs = t.attrs.filter(([k]) => !EDITOR_NS.test(k) && !/^xmlns:(inkscape|sodipodi|sketch|serif|dc|cc|rdf|figma|graph|i|x|adobe)$/i.test(k)
        && !(k === "xmlns:xlink" && !usesXlink) && !["data-name", "xml:space", "enable-background", "version", "baseProfile"].includes(k))
        .map(([k, v]) => [k, v === null ? v : NUMERIC_ATTRS.has(k) ? round(v.replace(/\s+/g, " ").trim()).replace(/\s*,\s*/g, ",") : k === "style" ? v.replace(/\s*([:;])\s*/g, "$1").replace(/;$/, "").trim() : v]);
      out.push(tagString(t));
      continue;
    }
    if (skip) continue;
    const text = tok.replace(/\s+/g, " ");
    if (text.trim()) out.push(text);
  }
  return out.join("").replace(/<(defs|g)><\/\1>/g, "").trim();
}

/** Asegura el xmlns (sin él, un <img> no pinta el SVG). */
export function svgWithNs(src) {
  const s = String(src).trim();
  return /<svg\b[^>]*\sxmlns=/.test(s) ? s : s.replace(/<svg\b/, '<svg xmlns="http://www.w3.org/2000/svg"');
}

/** Data URI compacto (sin base64): legible y más corto. Sirve en url("…"). */
export function svgDataUri(src) {
  assertSvg(src);
  let s = svgWithNs(src).replace(/\s+/g, " ");
  s = s.includes("'") ? s.replace(/"/g, "%22") : s.replace(/"/g, "'");
  return `data:image/svg+xml,${s.replace(/[\r\n%#<>?[\\\]^`{|}]/g, (c) => encodeURIComponent(c))}`;
}

const JSX_KEEP = /^(data-|aria-)/;
const JSX_SPECIAL = { class: "className", for: "htmlFor", "xlink:href": "xlinkHref", "xlink:title": "xlinkTitle", "xml:space": "xmlSpace", "xml:lang": "xmlLang", "xmlns:xlink": "xmlnsXlink", tabindex: "tabIndex" };
const jsxAttr = (k) => JSX_SPECIAL[k] || (JSX_KEEP.test(k) ? k : k.replace(/[:-]([a-z])/g, (_, c) => c.toUpperCase()));

/** "fill:red; stroke-width:2" → '{ fill: "red", strokeWidth: 2 }' */
export function styleToObject(style) {
  const parts = String(style).split(";").map((d) => d.trim()).filter(Boolean).map((d) => {
    const i = d.indexOf(":");
    if (i < 0) return null;
    const k = d.slice(0, i).trim(), v = d.slice(i + 1).trim();
    const key = k.startsWith("--") ? JSON.stringify(k) : k.replace(/^-ms-/, "ms-").replace(/-([a-z])/g, (_, c) => c.toUpperCase());
    return `${key}: ${/^-?\d+(\.\d+)?$/.test(v) ? v : JSON.stringify(v)}`;
  }).filter(Boolean);
  return parts.length ? `{ ${parts.join(", ")} }` : "{}";
}

/** SVG → componente React (JSX): atributos en camelCase, class → className, style → objeto. */
export function svgToJsx(src, name = "Icono") {
  assertSvg(src);
  const comp = pascal(name) || "Icono";
  const lines = [];
  let depth = 0, rootDone = false;
  const pad = () => "  ".repeat(depth + 2);
  for (const tok of String(src).match(SVG_TOKEN) || []) {
    if (tok.startsWith("<!--") || tok.startsWith("<?") || /^<!DOCTYPE/i.test(tok)) continue;
    if (tok.startsWith("<![CDATA[")) { lines.push(`${pad()}{${JSON.stringify(tok.slice(9, -3))}}`); continue; }
    if (tok[0] === "<" && tok.length > 1) {
      const t = parseTag(tok);
      if (!t) continue;
      if (t.close) { depth = Math.max(0, depth - 1); lines.push(`${pad()}</${t.name}>`); continue; }
      const attrs = t.attrs.filter(([k]) => !EDITOR_NS.test(k) && !/^xmlns:(inkscape|sodipodi|sketch|serif|dc|cc|rdf)$/i.test(k)).map(([k, v]) => {
        const n = jsxAttr(k);
        if (v === null) return n;
        if (k === "style") return `style={${styleToObject(v)}}`;
        return /["{}]/.test(v) ? `${n}={${JSON.stringify(v)}}` : `${n}="${v.replace(/\s+/g, " ")}"`;
      });
      const isRoot = !rootDone && t.name === "svg";
      if (isRoot) { rootDone = true; attrs.push("{...props}"); }
      lines.push(`${pad()}<${t.name}${attrs.length ? " " + attrs.join(" ") : ""}${t.self ? " />" : ">"}`);
      if (!t.self) depth++;
      continue;
    }
    const text = tok.replace(/\s+/g, " ").trim();
    if (text) lines.push(`${pad()}{${JSON.stringify(text)}}`);
  }
  return `export default function ${comp}(props) {\n  return (\n${lines.join("\n")}\n  );\n}\n`;
}

/* ------------------------------------------------------------------ */
/* Minificar (CSS, HTML, JSON, SQL)                                    */
/* ------------------------------------------------------------------ */

export const MINIFY_LANGS = [["css", "CSS"], ["html", "HTML"], ["json", "JSON"], ["sql", "SQL"]];

/** Sustituye cadenas (y otros trozos intocables) por marcadores y devuelve una función para restaurarlos. */
function protect(src, re) {
  const saved = [];
  const text = src.replace(re, (m) => `\u0000${saved.push(m) - 1}\u0000`);
  return { text, restore: (s) => s.replace(/\u0000(\d+)\u0000/g, (_, i) => saved[Number(i)]) };
}

const CSS_STR = /"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|url\(\s*(?!["'])[^)]*\)/g;

export function minifyCss(src) {
  const noComments = String(src).replace(/\/\*(?!!)[\s\S]*?\*\/|"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'/g, (m) => (m.startsWith("/*") ? "" : m));
  const p = protect(noComments, CSS_STR);
  let s = p.text;
  s = s.replace(/\s+/g, " ")
    .replace(/\s*([{};,>~])\s*/g, "$1")
    .replace(/([{;(]\s*[-\w]+)\s*:\s*/g, "$1:")
    .replace(/;}/g, "}")
    .replace(/\(\s+/g, "(").replace(/\s+\)/g, ")")
    .replace(/!\s*important/gi, "!important")
    .trim();
  return p.restore(s);
}

export function beautifyCss(src) {
  const p = protect(String(src), CSS_STR);
  const s = p.text;
  const out = [];
  let depth = 0, buf = "", paren = 0;
  const line = (x) => out.push("  ".repeat(depth) + x);
  const decl = (x) => {
    const i = x.indexOf(":");
    return i > 0 && depth > 0 && !x.startsWith("@") ? `${x.slice(0, i).trim()}: ${x.slice(i + 1).trim()}` : x;
  };
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === "/" && s[i + 1] === "*") {
      const end = s.indexOf("*/", i + 2);
      const stop = end < 0 ? s.length : end + 2;
      if (buf.trim()) { line(buf.trim()); buf = ""; }
      line(s.slice(i, stop));
      i = stop - 1;
      continue;
    }
    if (c === "(") paren++;
    if (c === ")") paren = Math.max(0, paren - 1);
    if (paren) { buf += c; continue; }
    if (c === "{") {
      line(`${buf.trim().replace(/\s+/g, " ").replace(/\s*,\s*/g, ", ")} {`);
      buf = ""; depth++;
    } else if (c === ";") {
      if (buf.trim()) line(`${decl(buf.trim().replace(/\s+/g, " "))};`);
      buf = "";
    } else if (c === "}") {
      if (buf.trim()) line(`${decl(buf.trim().replace(/\s+/g, " "))};`);
      buf = ""; depth = Math.max(0, depth - 1);
      line("}");
      if (!depth) out.push("");
    } else buf += c;
  }
  if (buf.trim()) line(buf.trim());
  return p.restore(out.join("\n").replace(/\n{3,}/g, "\n\n").trim());
}

const HTML_BLOCK = "html|head|body|div|p|ul|ol|li|dl|dt|dd|section|header|footer|main|nav|article|aside|h[1-6]|table|thead|tbody|tfoot|tr|td|th|caption|colgroup|col|meta|link|title|script|style|base|br|hr|form|fieldset|legend|option|optgroup|select|figure|figcaption|blockquote|details|summary|template|noscript|picture|source|video|audio|canvas|svg|iframe|!doctype";

export function minifyHtml(src) {
  const raw = [];
  const keep = (m) => `\u0000${raw.push(m) - 1}\u0000`;
  let s = String(src)
    .replace(/(<(pre|textarea)\b[^>]*>)([\s\S]*?)(<\/\2>)/gi, (_, a, __, body, b) => a + keep(body) + b)
    .replace(/(<style\b[^>]*>)([\s\S]*?)(<\/style>)/gi, (_, a, css, b) => a + keep(minifyCss(css)) + b)
    .replace(/(<script\b[^>]*>)([\s\S]*?)(<\/script>)/gi, (_, a, js, b) => a + keep(js.trim()) + b)
    .replace(/<!--(?!\[if)[\s\S]*?-->/g, "")
    .replace(/\s+/g, " ")
    .replace(new RegExp(`\\s*(<\\/?(?:${HTML_BLOCK})\\b[^>]*>)\\s*`, "gi"), "$1")
    .replace(/(<[a-z][^<>]*?)\s+(\/?>)/gi, "$1$2")
    .trim();
  s = s.replace(/\u0000(\d+)\u0000/g, (_, i) => raw[Number(i)]);
  return s;
}

export function minifyJson(src) {
  try { return JSON.stringify(JSON.parse(src)); } catch (e) { throw new Error(`JSON no válido: ${e.message}`); }
}

export function beautifyJson(src, indent = 2) {
  try { return JSON.stringify(JSON.parse(src), null, indent); } catch (e) { throw new Error(`JSON no válido: ${e.message}`); }
}

export function minifySql(src) {
  const s = String(src);
  const P = /[,;()=<>]/;
  let out = "", i = 0, space = false;
  const emit = (piece) => {
    if (space && out && !P.test(out[out.length - 1]) && !P.test(piece[0])) out += " ";
    out += piece;
    space = false;
  };
  while (i < s.length) {
    const c = s[i];
    if (c === "'" || c === '"' || c === "`") {
      let j = i + 1;
      while (j < s.length) {
        if (s[j] === c) { if (s[j + 1] === c) j += 2; else break; }
        else if (s[j] === "\\" && c === "'") j += 2;
        else j++;
      }
      emit(s.slice(i, j + 1)); i = j + 1; continue;
    }
    if (c === "-" && s[i + 1] === "-") { while (i < s.length && s[i] !== "\n") i++; space = true; continue; }
    if (c === "/" && s[i + 1] === "*") { const e = s.indexOf("*/", i + 2); i = e < 0 ? s.length : e + 2; space = true; continue; }
    if (/\s/.test(c)) { space = true; i++; continue; }
    emit(c); i++;
  }
  return out.trim();
}

/** Minifica (o embellece) y devuelve el texto con los tamaños. */
export function minify(src, lang, mode = "min") {
  const text = String(src);
  if (!text.trim()) throw new Error("Escribe o pega el código");
  let out;
  if (mode === "pretty") {
    if (lang === "css") out = beautifyCss(text);
    else if (lang === "json") out = beautifyJson(text);
    else throw new Error("Embellecer solo está disponible para CSS y JSON");
  } else out = { css: minifyCss, html: minifyHtml, json: minifyJson, sql: minifySql }[lang](text);
  const before = byteSize(text), after = byteSize(out);
  return { out, before, after, saved: before - after, pct: before ? Math.round(((before - after) / before) * 1000) / 10 : 0 };
}

/* ------------------------------------------------------------------ */
/* .env                                                                */
/* ------------------------------------------------------------------ */

const ENV_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;

/** Analiza un .env: comentarios, comillas, `export`, valores multilínea entre comillas. */
export function parseEnv(text) {
  const ls = String(text).replace(/\r\n?/g, "\n").split("\n");
  const entries = [], problems = [];
  for (let i = 0; i < ls.length; i++) {
    const raw = ls[i];
    const t = raw.trim();
    if (!t || t.startsWith("#")) continue;
    const m = /^\s*(export\s+)?([^=]*?)\s*=\s?(.*)$/.exec(raw);
    if (!m) { problems.push({ line: i + 1, msg: "Línea sin «=»" }); continue; }
    const [, exp, key] = m;
    let rest = m[3].replace(/^\s+/, "");
    let value, quote = "";
    const start = i;
    if (/^["'`]/.test(rest)) {
      quote = rest[0];
      let body = rest.slice(1), closed = false, acc = "";
      for (;;) {
        let j = 0;
        while (j < body.length) {
          if (quote === '"' && body[j] === "\\" && j + 1 < body.length) { j += 2; continue; }
          if (body[j] === quote) { closed = true; break; }
          j++;
        }
        if (closed) { acc += body.slice(0, j); break; }
        acc += body + "\n";
        if (i + 1 >= ls.length) break;
        body = ls[++i];
      }
      if (!closed) { problems.push({ line: start + 1, msg: "Comillas sin cerrar" }); acc = acc.replace(/\n$/, ""); }
      value = quote === '"' ? acc.replace(/\\(.)/g, (_, c) => ({ n: "\n", r: "\r", t: "\t" }[c] ?? c)) : acc;
    } else {
      value = rest.replace(/(^|\s+)#.*$/, "").trim();
    }
    entries.push({ key, value, quote, exported: Boolean(exp), line: start + 1, endLine: i + 1, issues: [] });
  }
  const seen = new Map();
  for (const e of entries) {
    if (!e.key) e.issues.push("Nombre vacío");
    else if (!ENV_NAME.test(e.key)) e.issues.push("Nombre no válido");
    if (e.value === "") e.issues.push("Vacía");
    if (seen.has(e.key)) {
      e.issues.push(`Duplicada (línea ${seen.get(e.key).line})`);
      e.dup = true;
    } else seen.set(e.key, e);
  }
  return { entries, problems };
}

const envMap = (entries) => { const o = {}; for (const e of entries) if (e.key) o[e.key] = e.value; return o; };

export function envToJson(entries) {
  return JSON.stringify(envMap(entries), null, 2);
}

const shQuote = (s) => (/^[\w@%+=:,./-]+$/.test(s) ? s : `'${s.replace(/'/g, `'\\''`)}'`);

export function envToDocker(entries) {
  return Object.entries(envMap(entries)).map(([k, v]) => `-e ${shQuote(`${k}=${v}`)}`).join(" \\\n");
}

const yamlStr = (s) => (s === "" || /^[\s]|[\s]$|[:#{}[\],&*!|>'"%@`\\\n]|^(true|false|yes|no|on|off|null|~|-?\d[\d._eE+-]*)$/i.test(s)
  ? JSON.stringify(s) : s);

export function envToCompose(entries) {
  const m = envMap(entries);
  return Object.keys(m).length ? `environment:\n${Object.entries(m).map(([k, v]) => `  ${k}: ${yamlStr(v)}`).join("\n")}` : "environment: {}";
}

/** Copia el .env con los valores vacíos (para versionar como .env.example). Conserva comentarios. */
export function envExample(text) {
  const ls = String(text).replace(/\r\n?/g, "\n").split("\n");
  const { entries } = parseEnv(text);
  const byLine = new Map(entries.map((e) => [e.line, e]));
  const out = [];
  for (let i = 1; i <= ls.length; i++) {
    const e = byLine.get(i);
    if (!e) { out.push(ls[i - 1]); continue; }
    const after = ls[i - 1].slice(ls[i - 1].indexOf("=") + 1).trim();
    const comment = !e.quote ? (/(?:^|\s)(#.*)$/.exec(after) || [])[1]
      : e.line === e.endLine ? (/^(["'`])(?:\\.|(?!\1).)*\1\s*(#.*)?$/.exec(after) || [])[2] : "";
    out.push(`${e.exported ? "export " : ""}${e.key}=${comment ? ` ${comment}` : ""}`);
    i = e.endLine;
  }
  return out.join("\n");
}

/* ------------------------------------------------------------------ */
/* Subredes IPv4                                                       */
/* ------------------------------------------------------------------ */

export function ipToInt(s) {
  const m = /^\s*(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})\s*$/.exec(String(s));
  if (!m) return null;
  const p = m.slice(1).map(Number);
  if (p.some((x) => x > 255)) return null;
  return ((p[0] << 24) | (p[1] << 16) | (p[2] << 8) | p[3]) >>> 0;
}

export const intToIp = (n) => [24, 16, 8, 0].map((s) => (n >>> s) & 255).join(".");
const maskOf = (prefix) => (prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0);
const binIp = (n) => [24, 16, 8, 0].map((s) => ((n >>> s) & 255).toString(2).padStart(8, "0")).join(".");

function maskToPrefix(n) {
  const inv = ~n >>> 0;
  if ((inv & (inv + 1)) !== 0) return null; // los unos deben ser contiguos
  return 32 - Math.round(Math.log2(inv + 1));
}

/** "10.0.0.5/24", "10.0.0.5 255.255.255.0" o "10.0.0.5/255.255.255.0" → {ip, prefix}. */
export function parseCidr(input) {
  const s = String(input).trim();
  if (!s) throw new Error("Escribe una dirección, p. ej. 192.168.1.10/24");
  const m = /^(\S+?)\s*(?:\/\s*|\s+)(\S+)$/.exec(s);
  if (!m) {
    if (ipToInt(s) !== null) throw new Error("Falta la máscara: añade /24 o 255.255.255.0");
    throw new Error("Dirección IPv4 no válida");
  }
  const ip = ipToInt(m[1]);
  if (ip === null) throw new Error("Dirección IPv4 no válida");
  let prefix;
  if (/^\d{1,2}$/.test(m[2])) prefix = Number(m[2]);
  else {
    const mask = ipToInt(m[2]);
    prefix = mask === null ? null : maskToPrefix(mask);
    if (prefix === null) throw new Error("Máscara no válida");
  }
  if (!(prefix >= 0 && prefix <= 32)) throw new Error("El prefijo debe estar entre 0 y 32");
  return { ip, prefix };
}

const RANGES = [
  ["0.0.0.0", 8, "«Esta red» (reservada)"], ["10.0.0.0", 8, "Privada (RFC 1918)"], ["100.64.0.0", 10, "CGNAT compartida (RFC 6598)"],
  ["127.0.0.0", 8, "Loopback"], ["169.254.0.0", 16, "Enlace local (APIPA)"], ["172.16.0.0", 12, "Privada (RFC 1918)"],
  ["192.0.0.0", 24, "Asignaciones IETF"], ["192.0.2.0", 24, "Documentación (TEST-NET-1)"], ["192.168.0.0", 16, "Privada (RFC 1918)"],
  ["198.18.0.0", 15, "Pruebas de rendimiento"], ["198.51.100.0", 24, "Documentación (TEST-NET-2)"], ["203.0.113.0", 24, "Documentación (TEST-NET-3)"],
  ["224.0.0.0", 4, "Multicast"], ["255.255.255.255", 32, "Difusión limitada"], ["240.0.0.0", 4, "Reservada (clase E)"]
];

export function ipScope(ip) {
  for (const [base, p, name] of RANGES) if (((ip & maskOf(p)) >>> 0) === ipToInt(base)) return name;
  return "Pública";
}

export function cidrInfo(input) {
  const { ip, prefix } = typeof input === "object" ? input : parseCidr(input);
  const mask = maskOf(prefix);
  const network = (ip & mask) >>> 0;
  const broadcast = (network | (~mask >>> 0)) >>> 0;
  const total = 2 ** (32 - prefix);
  const first = prefix >= 31 ? network : network + 1;
  const last = prefix >= 31 ? broadcast : broadcast - 1;
  const o1 = ip >>> 24;
  const cls = o1 < 128 ? "A" : o1 < 192 ? "B" : o1 < 224 ? "C" : o1 < 240 ? "D" : "E";
  return {
    ip: intToIp(ip), prefix, cidr: `${intToIp(network)}/${prefix}`,
    network: intToIp(network), broadcast: intToIp(broadcast), first: intToIp(first), last: intToIp(last),
    mask: intToIp(mask), wildcard: intToIp(~mask >>> 0), maskBinary: binIp(mask), ipBinary: binIp(ip),
    total, hosts: prefix === 32 ? 1 : prefix === 31 ? 2 : total - 2,
    cls, scope: ipScope(ip), hex: `0x${ip.toString(16).toUpperCase().padStart(8, "0")}`
  };
}

/** Divide la red en N subredes iguales (se redondea a la potencia de 2 siguiente). */
export function cidrSplit(input, n, limit = 256) {
  const { ip, prefix } = typeof input === "object" ? input : parseCidr(input);
  const want = Math.floor(Number(n));
  if (!(want >= 1)) throw new Error("Indica cuántas subredes quieres");
  const bits = Math.ceil(Math.log2(want));
  const np = prefix + bits;
  if (np > 32) throw new Error(`No caben ${want} subredes en una /${prefix}`);
  const count = 2 ** bits;
  const size = 2 ** (32 - np);
  const base = (ip & maskOf(prefix)) >>> 0;
  const subnets = [];
  for (let i = 0; i < Math.min(count, limit); i++) subnets.push(cidrInfo({ ip: base + i * size, prefix: np }));
  return { prefix: np, count, size, subnets, truncated: count > limit };
}

/* ------------------------------------------------------------------ */
/* Commit convencional                                                 */
/* ------------------------------------------------------------------ */

export const COMMIT_TYPES = [
  ["feat", "Nueva funcionalidad"], ["fix", "Corrección de un error"], ["docs", "Solo documentación"],
  ["style", "Formato, sin cambios de lógica"], ["refactor", "Ni corrige ni añade"], ["perf", "Mejora de rendimiento"],
  ["test", "Pruebas"], ["build", "Compilación o dependencias"], ["ci", "Integración continua"],
  ["chore", "Tareas de mantenimiento"], ["revert", "Revierte un commit"]
];

function wrap(text, width = 72) {
  return String(text).split("\n").map((line) => {
    if (line.length <= width || /^\s*([-*]|\d+\.)?\s*\S+$/.test(line)) return line;
    const indent = (/^(\s*(?:[-*]|\d+\.)\s+)/.exec(line) || ["", ""])[1].replace(/\S/g, " ");
    const out = [];
    let cur = "";
    for (const w of line.split(/\s+/).filter(Boolean)) {
      if (cur && (cur + " " + w).length > width) { out.push(cur); cur = indent + w; }
      else cur = cur ? `${cur} ${w}` : (/^\s/.test(line) ? line.match(/^\s*/)[0] : "") + w;
    }
    if (cur) out.push(cur);
    return out.join("\n");
  }).join("\n");
}

/** «12, #15 20» → «Closes #12, #15, #20»; cualquier otro texto se deja tal cual. */
export function normalizeFooter(footer) {
  const f = String(footer).trim();
  if (/^#?\d+([\s,]+#?\d+)*$/.test(f)) return `Closes ${f.split(/[\s,]+/).map((x) => `#${x.replace("#", "")}`).join(", ")}`;
  return f;
}

export function buildCommit({ type = "feat", scope = "", breaking = false, breakingNote = "", subject = "", body = "", footer = "" } = {}) {
  const sc = String(scope).trim().replace(/[()\s]+/g, "-").replace(/^-|-$/g, "");
  const header = `${type}${sc ? `(${sc})` : ""}${breaking ? "!" : ""}: ${String(subject).trim()}`;
  const parts = [header];
  if (String(body).trim()) parts.push(wrap(String(body).trim()));
  const foot = [];
  if (breaking && String(breakingNote).trim()) foot.push(wrap(`BREAKING CHANGE: ${String(breakingNote).trim()}`));
  if (String(footer).trim()) foot.push(normalizeFooter(footer));
  if (foot.length) parts.push(foot.join("\n"));
  return parts.join("\n\n");
}

/** Avisos sobre el mensaje (no bloquean). */
export function commitWarnings(o) {
  const w = [];
  const subject = String(o.subject || "").trim();
  const header = buildCommit(o).split("\n")[0];
  if (!subject) w.push("Falta la descripción");
  if (header.length > 72) w.push("La primera línea supera 72 caracteres");
  if (/\.$/.test(subject)) w.push("La descripción no debería terminar en punto");
  if (/^[A-ZÁÉÍÓÚÑ][a-záéíóúñ]/.test(subject)) w.push("La descripción suele empezar en minúscula");
  if (o.breaking && !String(o.breakingNote || "").trim()) w.push("Explica el cambio incompatible");
  return w;
}

/* ------------------------------------------------------------------ */
/* Tipografía fluida (clamp)                                           */
/* ------------------------------------------------------------------ */

export const TYPE_RATIOS = [[1.067, "Segunda menor"], [1.125, "Segunda mayor"], [1.2, "Tercera menor"], [1.25, "Tercera mayor"], [1.333, "Cuarta justa"], [1.414, "Cuarta aumentada"], [1.5, "Quinta justa"], [1.618, "Proporción áurea"]];

/** Tamaños en la unidad elegida (px o rem), viewports en px. Devuelve el clamp() y una función para calcular el tamaño. */
export function fluidClamp({ minSize, maxSize, minVw = 360, maxVw = 1280, unit = "rem", root = 16 }) {
  const R = Number(root) || 16;
  const toPx = (v) => (unit === "rem" ? Number(v) * R : Number(v));
  const a = toPx(minSize), b = toPx(maxSize), v1 = Number(minVw), v2 = Number(maxVw);
  if (![a, b, v1, v2].every(Number.isFinite)) throw new Error("Revisa los números");
  if (a <= 0 || b <= 0) throw new Error("Los tamaños deben ser mayores que 0");
  if (v1 >= v2) throw new Error("El viewport mínimo debe ser menor que el máximo");
  const slope = (b - a) / (v2 - v1);
  const intercept = a - slope * v1;
  const fmt = (px) => (unit === "rem" ? `${trimNum(px / R)}rem` : `${trimNum(px, 2)}px`);
  const lo = Math.min(a, b), hi = Math.max(a, b);
  const vw = trimNum(slope * 100, 4);
  const pref = slope === 0 ? fmt(a) : `${fmt(intercept)} ${slope >= 0 ? "+" : "-"} ${trimNum(Math.abs(slope * 100), 4)}vw`;
  const css = slope === 0 ? fmt(a) : `clamp(${fmt(lo)}, ${pref}, ${fmt(hi)})`;
  return { css, slope, intercept, vw: Number(vw), at: (w) => Math.min(hi, Math.max(lo, intercept + slope * w)) };
}

/** Escala tipográfica modular fluida → propiedades CSS (--step-0, --step-1…). */
export function typeScale({ minSize, maxSize, minVw = 360, maxVw = 1280, unit = "rem", root = 16, ratio = 1.25, ratioMax = null, up = 5, down = 2, prefix = "step" }) {
  const r1 = Number(ratio), r2 = Number(ratioMax || ratio);
  if (!(r1 > 1 && r2 > 1)) throw new Error("La proporción debe ser mayor que 1");
  const steps = [];
  const name = String(prefix).replace(/[^\w-]/g, "") || "step";
  for (let i = -Math.abs(down); i <= Math.abs(up); i++) {
    const c = fluidClamp({ minSize: minSize * r1 ** i, maxSize: maxSize * r2 ** i, minVw, maxVw, unit, root });
    steps.push({ step: i, name: `--${name}-${i}`, css: c.css, min: (unit === "rem" ? minSize * root : minSize) * r1 ** i, max: (unit === "rem" ? maxSize * root : maxSize) * r2 ** i });
  }
  return { steps, css: `:root {\n${steps.map((s) => `  ${s.name}: ${s.css};`).join("\n")}\n}` };
}

/* ------------------------------------------------------------------ */
/* Inspector Unicode                                                   */
/* ------------------------------------------------------------------ */

const C0 = "NUL SOH STX ETX EOT ENQ ACK BEL BS TAB LF VT FF CR SO SI DLE DC1 DC2 DC3 DC4 NAK SYN ETB CAN EM SUB ESC FS GS RS US".split(" ");
const C0_NAMES = { 0: "NULL", 7: "BELL", 8: "BACKSPACE", 9: "CHARACTER TABULATION", 10: "LINE FEED", 11: "LINE TABULATION", 12: "FORM FEED", 13: "CARRIAGE RETURN", 27: "ESCAPE" };

// [nombre, tipo]: space = espacio no estándar · invisible = ancho cero o formato · bidi = control de dirección
const UNAMES = {
  0x20: ["SPACE", ""], 0x7f: ["DELETE", "control"], 0xa0: ["NO-BREAK SPACE", "space"], 0xad: ["SOFT HYPHEN", "invisible"],
  0x34f: ["COMBINING GRAPHEME JOINER", "invisible"], 0x61c: ["ARABIC LETTER MARK", "bidi"], 0x115f: ["HANGUL CHOSEONG FILLER", "invisible"],
  0x1160: ["HANGUL JUNGSEONG FILLER", "invisible"], 0x1680: ["OGHAM SPACE MARK", "space"], 0x180e: ["MONGOLIAN VOWEL SEPARATOR", "invisible"],
  0x2000: ["EN QUAD", "space"], 0x2001: ["EM QUAD", "space"], 0x2002: ["EN SPACE", "space"], 0x2003: ["EM SPACE", "space"],
  0x2004: ["THREE-PER-EM SPACE", "space"], 0x2005: ["FOUR-PER-EM SPACE", "space"], 0x2006: ["SIX-PER-EM SPACE", "space"],
  0x2007: ["FIGURE SPACE", "space"], 0x2008: ["PUNCTUATION SPACE", "space"], 0x2009: ["THIN SPACE", "space"], 0x200a: ["HAIR SPACE", "space"],
  0x200b: ["ZERO WIDTH SPACE", "invisible"], 0x200c: ["ZERO WIDTH NON-JOINER", "invisible"], 0x200d: ["ZERO WIDTH JOINER", "invisible"],
  0x200e: ["LEFT-TO-RIGHT MARK", "bidi"], 0x200f: ["RIGHT-TO-LEFT MARK", "bidi"], 0x2028: ["LINE SEPARATOR", "space"], 0x2029: ["PARAGRAPH SEPARATOR", "space"],
  0x202a: ["LEFT-TO-RIGHT EMBEDDING", "bidi"], 0x202b: ["RIGHT-TO-LEFT EMBEDDING", "bidi"], 0x202c: ["POP DIRECTIONAL FORMATTING", "bidi"],
  0x202d: ["LEFT-TO-RIGHT OVERRIDE", "bidi"], 0x202e: ["RIGHT-TO-LEFT OVERRIDE", "bidi"], 0x202f: ["NARROW NO-BREAK SPACE", "space"],
  0x205f: ["MEDIUM MATHEMATICAL SPACE", "space"], 0x2060: ["WORD JOINER", "invisible"], 0x2061: ["FUNCTION APPLICATION", "invisible"],
  0x2062: ["INVISIBLE TIMES", "invisible"], 0x2063: ["INVISIBLE SEPARATOR", "invisible"], 0x2064: ["INVISIBLE PLUS", "invisible"],
  0x2066: ["LEFT-TO-RIGHT ISOLATE", "bidi"], 0x2067: ["RIGHT-TO-LEFT ISOLATE", "bidi"], 0x2068: ["FIRST STRONG ISOLATE", "bidi"], 0x2069: ["POP DIRECTIONAL ISOLATE", "bidi"],
  0x3000: ["IDEOGRAPHIC SPACE", "space"], 0x3164: ["HANGUL FILLER", "invisible"], 0xfe0e: ["VARIATION SELECTOR-15", "invisible"], 0xfe0f: ["VARIATION SELECTOR-16", "invisible"],
  0xfeff: ["ZERO WIDTH NO-BREAK SPACE (BOM)", "invisible"], 0xffa0: ["HALFWIDTH HANGUL FILLER", "invisible"], 0xfffc: ["OBJECT REPLACEMENT CHARACTER", ""], 0xfffd: ["REPLACEMENT CHARACTER", ""]
};

// Letras que se confunden con ASCII (cirílico, griego, comillas tipográficas, guiones…).
const CONFUSABLE = {
  "а": "a", "е": "e", "о": "o", "р": "p", "с": "c", "у": "y", "х": "x", "і": "i", "ј": "j", "ѕ": "s", "ԁ": "d", "ԛ": "q", "ԝ": "w", "һ": "h", "ӏ": "l",
  "А": "A", "В": "B", "Е": "E", "К": "K", "М": "M", "Н": "H", "О": "O", "Р": "P", "С": "C", "Т": "T", "Х": "X", "І": "I", "Ј": "J", "Ѕ": "S", "У": "Y",
  "Α": "A", "Β": "B", "Ε": "E", "Ζ": "Z", "Η": "H", "Ι": "I", "Κ": "K", "Μ": "M", "Ν": "N", "Ο": "O", "Ρ": "P", "Τ": "T", "Υ": "Y", "Χ": "X", "ο": "o", "ν": "v", "ι": "i", "α": "a",
  "‘": "'", "’": "'", "‚": "'", "‛": "'", "′": "'", "“": '"', "”": '"', "„": '"', "″": '"',
  "‐": "-", "‑": "-", "‒": "-", "−": "-", "⁃": "-", "․": ".", "⁄": "/", "∕": "/", "ǀ": "|", ";": ";", "ı": "i"
};

const HTML_NAMED = { 0x26: "&amp;", 0x3c: "&lt;", 0x3e: "&gt;", 0x22: "&quot;", 0x27: "&apos;", 0xa0: "&nbsp;", 0xad: "&shy;", 0x200b: "&ZeroWidthSpace;", 0x200c: "&zwnj;", 0x200d: "&zwj;", 0x200e: "&lrm;", 0x200f: "&rlm;", 0x2002: "&ensp;", 0x2003: "&emsp;", 0x2009: "&thinsp;", 0xa9: "&copy;", 0xae: "&reg;", 0x2122: "&trade;", 0x20ac: "&euro;", 0x2013: "&ndash;", 0x2014: "&mdash;", 0x2018: "&lsquo;", 0x2019: "&rsquo;", 0x201c: "&ldquo;", 0x201d: "&rdquo;", 0xab: "&laquo;", 0xbb: "&raquo;", 0x2026: "&hellip;", 0xb7: "&middot;", 0xd7: "&times;", 0xf7: "&divide;", 0x2212: "&minus;", 0xb0: "&deg;", 0xbf: "&iquest;", 0xa1: "&iexcl;", 0xf1: "&ntilde;", 0xd1: "&Ntilde;" };

const PICTO = /\p{Extended_Pictographic}|\p{Regional_Indicator}/u;

function charKind(cp, ch) {
  if (cp < 0x20 || cp === 0x7f) return cp === 9 || cp === 10 || cp === 13 ? "whitespace" : "control";
  if (cp >= 0x80 && cp <= 0x9f) return "control";
  if (UNAMES[cp]) return UNAMES[cp][1] || (cp === 0x20 ? "whitespace" : "");
  if (cp >= 0xe0000 && cp <= 0xe007f) return "invisible"; // etiquetas Unicode (ocultan texto)
  if ((cp >= 0xfe00 && cp <= 0xfe0f) || (cp >= 0xe0100 && cp <= 0xe01ef)) return "invisible";
  if ((cp >= 0x206a && cp <= 0x206f) || (cp >= 0x1d173 && cp <= 0x1d17a)) return "invisible";
  if (cp >= 0xe000 && cp <= 0xf8ff) return "private";
  if (CONFUSABLE[ch]) return "confusable";
  return "";
}

function charName(cp) {
  if (cp < 0x20) return C0_NAMES[cp] ? `${C0_NAMES[cp]} (${C0[cp]})` : `CONTROL ${C0[cp]}`;
  if (cp >= 0x80 && cp <= 0x9f) return "C1 CONTROL";
  if (UNAMES[cp]) return UNAMES[cp][0];
  if (cp >= 0xe0020 && cp <= 0xe007e) return `TAG ${String.fromCharCode(cp - 0xe0000)}`;
  if (cp === 0xe0001 || cp === 0xe007f) return cp === 0xe0001 ? "LANGUAGE TAG" : "CANCEL TAG";
  if (cp >= 0xfe00 && cp <= 0xfe0f) return `VARIATION SELECTOR-${cp - 0xfe00 + 1}`;
  return "";
}

function charGroup(ch) {
  if (/\p{Lu}/u.test(ch)) return "letra mayúscula";
  if (/\p{L}/u.test(ch)) return "letra";
  if (/\p{N}/u.test(ch)) return "número";
  if (/\p{M}/u.test(ch)) return "marca combinante";
  if (/\p{Extended_Pictographic}/u.test(ch)) return "emoji";
  if (/\p{P}/u.test(ch)) return "puntuación";
  if (/\p{S}/u.test(ch)) return "símbolo";
  if (/\p{Z}|\s/u.test(ch)) return "espacio";
  if (/\p{Cf}/u.test(ch)) return "formato";
  return "otro";
}

const hex = (n, w = 4) => n.toString(16).toUpperCase().padStart(w, "0");

export function jsEscape(cp) {
  return cp > 0xffff ? `\\u{${hex(cp)}}` : `\\u${hex(cp)}`;
}

/** Tabla de caracteres. `suspicious`: invisible/control/bidi/espacio raro/confusable fuera de un emoji. */
export function inspectChars(text, limit = Infinity) {
  const chars = [...String(text)];
  const out = [];
  for (let i = 0; i < chars.length && out.length < limit; i++) {
    const ch = chars[i], cp = ch.codePointAt(0);
    let kind = charKind(cp, ch);
    // ZWJ y selectores de variación dentro de un emoji son legítimos.
    const inEmoji = (cp === 0x200d || cp === 0xfe0f || cp === 0xfe0e || (cp >= 0x1f3fb && cp <= 0x1f3ff)) && PICTO.test(chars[i - 1] || "");
    if (inEmoji) kind = "";
    out.push({
      index: i, ch, cp, code: `U+${hex(cp)}`, name: charName(cp), group: charGroup(ch), kind,
      suspicious: ["control", "invisible", "bidi", "space", "confusable"].includes(kind),
      lookalike: kind === "confusable" ? CONFUSABLE[ch] : "",
      utf8: [...enc.encode(ch)].map((b) => hex(b, 2)).join(" "),
      js: jsEscape(cp), html: HTML_NAMED[cp] || `&#x${hex(cp, 1)};`
    });
  }
  return out;
}

export function unicodeStats(text) {
  const rows = inspectChars(text);
  return {
    chars: rows.length, units: String(text).length, bytes: byteSize(text),
    invisible: rows.filter((r) => ["control", "invisible", "bidi"].includes(r.kind)).length,
    spaces: rows.filter((r) => r.kind === "space").length,
    confusable: rows.filter((r) => r.kind === "confusable").length
  };
}

/** Quita invisibles, controles y marcas bidi; los espacios raros pasan a espacio normal. Respeta los emojis. */
export function cleanInvisible(text, { confusables = false } = {}) {
  let out = "";
  for (const r of inspectChars(text)) {
    if (r.kind === "control" || r.kind === "invisible" || r.kind === "bidi") continue;
    if (r.kind === "space") out += r.cp === 0x2028 || r.cp === 0x2029 ? "\n" : " ";
    else if (r.kind === "confusable" && confusables) out += r.lookalike;
    else out += r.ch;
  }
  return out;
}
