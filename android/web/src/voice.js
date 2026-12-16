// Voz: dictado, comandos del editor ("ir a la línea 20", "renombrar total a suma"…) y edición con IA
// ("agrega validación de email a esta función"). Usa el reconocedor de voz del sistema (sin permiso de micrófono).
import { call, haptic } from "./native.js";
import * as editor from "./editor.js";
import * as ai from "./ai.js";
import { showDiff } from "./diff.js";
import { icon } from "./icons.js";
import { t, current as currentLang, info as langInfo } from "./i18n.js";
import { $, esc, toast, pushLayer } from "./ui.js";
import { EditorSelection } from "@codemirror/state";
import { helpFor, hintFor } from "./voice-help.js";
import { isolateHistory } from "@codemirror/commands";

const PREFS_KEY = "aurelius.mobile.voice.v1";
const prefs = Object.assign({ mode: "command", continuous: false }, (() => { try { return JSON.parse(localStorage.getItem(PREFS_KEY)) || {}; } catch { return {}; } })());
const savePrefs = () => { try { localStorage.setItem(PREFS_KEY, JSON.stringify(prefs)); } catch { /* nada */ } };

let actions = {}; // acciones de la app (guardar, formatear, abrir…) que registra main.js
let panel = null;
let listening = false;
const log = [];

export function setActions(a) {
  actions = a;
}

/** Idioma para el reconocedor: el de la app, con la región del sistema si coincide. */
function speechLang() {
  const code = currentLang();
  const nav = navigator.language || "";
  if (nav.toLowerCase().startsWith(code)) return nav;
  return { es: "es-ES", en: "en-US", pt: "pt-BR", zh: "zh-CN" }[code] || langInfo().locale;
}

export async function available() {
  try { return Boolean(await call("voice.available")); } catch { return false; }
}

/** Escucha una frase y devuelve el texto (o null si se cancela). */
export async function listen({ prompt = "" } = {}) {
  const res = await call("voice.listen", { lang: speechLang(), prompt: prompt || t("Habla ahora") });
  const list = Array.isArray(res) ? res.filter(Boolean) : res ? [String(res)] : [];
  return list[0] || null;
}

/* ------------------------------------------------------------------ */
/* Normalización y números                                             */
/* ------------------------------------------------------------------ */

export function norm(s) {
  return String(s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[¿¡!?,;]+/g, " ").replace(/\.+$/, "").replace(/\s+/g, " ").trim();
}

const UNITS = {
  cero: 0, un: 1, uno: 1, una: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10,
  once: 11, doce: 12, trece: 13, catorce: 14, quince: 15, dieciseis: 16, diecisiete: 17, dieciocho: 18, diecinueve: 19,
  veinte: 20, veintiuno: 21, veintidos: 22, veintitres: 23, veinticuatro: 24, veinticinco: 25, veintiseis: 26, veintisiete: 27, veintiocho: 28, veintinueve: 29,
  treinta: 30, cuarenta: 40, cincuenta: 50, sesenta: 60, setenta: 70, ochenta: 80, noventa: 90, cien: 100, ciento: 100,
  doscientos: 200, trescientos: 300, cuatrocientos: 400, quinientos: 500, seiscientos: 600, setecientos: 700, ochocientos: 800, novecientos: 900, mil: 1000,
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
  thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20, thirty: 30,
  forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90, hundred: 100, thousand: 1000
};

/** "treinta y dos" → 32, "120" → 120, "one hundred five" → 105. */
export function parseNumber(s) {
  s = norm(s);
  if (/^\d+$/.test(s)) return Number(s);
  const words = s.split(/[\s-]+/).filter((w) => w && w !== "y" && w !== "and");
  if (!words.length) return NaN;
  let total = 0, cur = 0;
  for (const w of words) {
    if (/^\d+$/.test(w)) { cur += Number(w); continue; }
    if (!(w in UNITS)) return NaN;
    const v = UNITS[w];
    if (v === 1000) { total += (cur || 1) * 1000; cur = 0; }
    else if (v === 100 && (w === "hundred")) cur = (cur || 1) * 100;
    else cur += v;
  }
  return total + cur;
}

/* ------------------------------------------------------------------ */
/* Dictado: símbolos hablados                                          */
/* ------------------------------------------------------------------ */

const SPOKEN = [
  [/\b(nueva linea|salto de linea|new line|newline)\b/g, "\n"],
  [/\b(punto y coma|semicolon)\b/g, ";"],
  [/\b(dos puntos|colon)\b/g, ":"],
  [/\b(abrir parentesis|open paren(thesis)?)\b/g, "("],
  [/\b(cerrar parentesis|close paren(thesis)?)\b/g, ")"],
  [/\b(abrir llave|open (curly )?brace)\b/g, "{"],
  [/\b(cerrar llave|close (curly )?brace)\b/g, "}"],
  [/\b(abrir corchete|open bracket)\b/g, "["],
  [/\b(cerrar corchete|close bracket)\b/g, "]"],
  [/\b(comillas dobles|double quote)\b/g, '"'],
  [/\b(comillas|comilla simple|quote)\b/g, "'"],
  [/\b(flecha|arrow)\b/g, "=>"],
  [/\b(igual a|igual|equals)\b/g, "="],
  [/\b(tabulador|tab)\b/g, "\t"],
  [/\b(coma|comma)\b/g, ","],
  [/\b(punto|period|dot)\b/g, "."]
];

/** Convierte palabras de puntuación en símbolos («console punto log abrir paréntesis…» → «console.log(…»). */
export function spokenToText(raw) {
  const src = String(raw).normalize("NFC").trim();
  const plain = src.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const hay = plain.length === src.length ? plain : src.toLowerCase();
  const hits = [];
  for (const [re, sym] of SPOKEN) for (const m of hay.matchAll(new RegExp(re.source, "g"))) hits.push({ at: m.index, end: m.index + m[0].length, sym });
  hits.sort((x, y) => x.at - y.at || (y.end - y.at) - (x.end - x.at));
  const pieces = [];
  let pos = 0;
  for (const h of hits) {
    if (h.at < pos) continue;
    pieces.push({ text: src.slice(pos, h.at) }, { sym: h.sym });
    pos = h.end;
  }
  pieces.push({ text: src.slice(pos) });
  let res = "", attach = false, afterDot = false;
  const open = { "'": false, '"': false };
  for (const p of pieces) {
    if (p.text !== undefined) {
      const w = p.text.trim();
      if (!w) continue;
      if (!res || attach || /[\n\t([{ ]$/.test(res) || (afterDot && /^[a-z_$]/.test(w))) res += w;
      else res += ` ${w}`;
      attach = afterDot = false;
      continue;
    }
    const s = p.sym;
    afterDot = false;
    if (s === "\n" || s === "\t") { res = res.replace(/ +$/, "") + s; attach = true; }
    else if (s === "," || s === ";" || s === ":" || s === ")" || s === "]" || s === "}") { res = res.trimEnd() + s; attach = false; }
    else if (s === ".") { res = res.trimEnd() + s; attach = false; afterDot = true; }
    else if (s === "(" || s === "[") { res = res.trimEnd() + s; attach = true; }
    else if (s === "{") { res = `${res.trimEnd()}${res ? " " : ""}{`; attach = false; }
    else if (s === "=>" || s === "=") { res = `${res.trimEnd()} ${s} `; attach = true; }
    else if (s in open) {
      if (!open[s]) { res += res && !/[\s([{]$/.test(res) ? ` ${s}` : s; attach = true; }
      else { res = res.trimEnd() + s; attach = false; }
      open[s] = !open[s];
    }
  }
  return res;
}

/* ------------------------------------------------------------------ */
/* Comandos                                                            */
/* ------------------------------------------------------------------ */

function view() {
  return editor.getView();
}

function needDoc() {
  if (!editor.active() || !view()) throw new Error(t("Abre un archivo primero"));
  if (editor.isLocked()) editor.setLocked(false);
}

/** Selecciona la siguiente aparición de `term` desde el cursor (con vuelta al inicio). */
function findNext(term) {
  needDoc();
  const v = view();
  const doc = v.state.doc.toString();
  const lower = doc.toLowerCase(), q = term.toLowerCase();
  const from = v.state.selection.main.to;
  let i = lower.indexOf(q, from);
  if (i < 0) i = lower.indexOf(q);
  if (i < 0) return false;
  v.dispatch({ selection: EditorSelection.range(i, i + term.length), scrollIntoView: true });
  return true;
}

function escapeRe(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Reemplaza en la selección (si hay) o en todo el archivo. Devuelve el número de cambios. */
function replaceIn(from, to, { word = false } = {}) {
  needDoc();
  const v = view();
  const sel = v.state.selection.main;
  const start = sel.empty ? 0 : sel.from, end = sel.empty ? v.state.doc.length : sel.to;
  const text = v.state.sliceDoc(start, end);
  const re = new RegExp(word ? `\\b${escapeRe(from)}\\b` : escapeRe(from), "gi");
  const changes = [];
  for (const m of text.matchAll(re)) changes.push({ from: start + m.index, to: start + m.index + m[0].length, insert: to });
  if (changes.length) v.dispatch({ changes, userEvent: "input.replace", annotations: isolateHistory.of("full") });
  return changes.length;
}

// Identificador hablado: "nombre de usuario" → nombreDeUsuario (para renombrar), salvo que ya sea una palabra.
function identifier(s) {
  const w = s.trim().split(/\s+/);
  if (w.length === 1) return w[0];
  return w.map((x, i) => (i ? x[0].toUpperCase() + x.slice(1) : x.toLowerCase())).join("");
}

function fileName(spoken) {
  return spoken.trim().replace(/\s+(punto|dot)\s+/gi, ".").replace(/\s+(barra|slash)\s+/gi, "/").replace(/\s+(guion bajo|underscore)\s+/gi, "_").replace(/\s+(guion|dash)\s+/gi, "-").replace(/\s+/g, "-");
}

const run = (name, label) => () => { needDoc(); editor.run(name); return label; };

/**
 * Tabla de comandos. Cada patrón se prueba sobre el texto normalizado (sin tildes, minúsculas).
 * La función recibe los grupos y el texto original; devuelve una etiqueta para el registro.
 */
function lineOp(op) {
  needDoc();
  const r = editor.transformLines(op);
  if (!r || !r.changed) return t("No hubo cambios");
  const diff = r.before - r.after;
  return diff > 0 ? t("{0} líneas menos", diff) : t("Hecho");
}

const COMMANDS = [
  { re: /^(?:ir a (?:la )?linea|linea|go to line|line) (.+)$/, label: "Ir a la línea", fn: (m) => { needDoc(); const n = parseNumber(m[1]); if (!Number.isFinite(n)) throw new Error(t("No entendí el número de línea")); editor.goTo(n); return t("Línea {0}", n); } },
  { re: /^(?:ir al|ve al|go to(?: the)?) (?:inicio|principio|comienzo|top|start)(?: del archivo| of (?:the )?file)?$/, label: "Ir al inicio", fn: () => { needDoc(); editor.goTo(1); return t("Inicio del archivo"); } },
  { re: /^(?:ir al|ve al|go to(?: the)?) (?:final|fin|end|bottom)(?: del archivo| of (?:the )?file)?$/, label: "Ir al final", fn: () => { needDoc(); editor.goTo(editor.lineCount()); return t("Final del archivo"); } },
  { re: /^(?:deshacer|undo)(?: (.+?) veces| (.+?) times)?$/, label: "Deshacer", fn: (m) => { needDoc(); const n = Math.min(50, parseNumber(m[1] || m[2] || "1") || 1); for (let i = 0; i < n; i++) editor.run("undo"); return n > 1 ? t("Deshacer ×{0}", n) : t("Deshacer"); } },
  { re: /^(?:rehacer|redo)$/, label: "Rehacer", fn: run("redo", "Rehacer") },
  { re: /^(?:guardar todo|save all)$/, label: "Guardar todo", fn: async () => { await editor.saveAll(); return t("Todo guardado"); } },
  { re: /^(?:guardar|guarda|save)(?: (?:el )?archivo| file)?$/, label: "Guardar", fn: async () => { needDoc(); await editor.save(); return t("Guardado"); } },
  { re: /^(?:formatear|formatea|dar formato|format)(?: (?:el )?(?:archivo|codigo|documento)| (?:the )?(?:file|code|document))?$/, label: "Formatear", fn: async () => { needDoc(); await actions.format?.(); return t("Formateado"); } },
  { re: /^(?:seleccionar|selecciona|select) (?:todo|all)$/, label: "Seleccionar todo", fn: run("selectAll", "Todo seleccionado") },
  { re: /^(?:seleccionar|selecciona|select) (?:la )?(?:linea|line)$/, label: "Seleccionar línea", fn: run("selectLine", "Línea seleccionada") },
  { re: /^(?:seleccionar|selecciona|select) (?:el )?(?:bloque|block)$/, label: "Seleccionar bloque", fn: run("selectParentSyntax", "Bloque seleccionado") },
  { re: /^(?:borrar|borra|eliminar|elimina|delete) (?:la )?(?:linea|line)$/, label: "Borrar línea", fn: run("deleteLine", "Línea borrada") },
  { re: /^(?:borrar|borra|eliminar|elimina|delete) (?:la )?(?:seleccion|selection)$/, label: "Borrar selección", fn: () => { needDoc(); editor.deleteSelection(); return t("Selección borrada"); } },
  { re: /^(?:duplicar|duplica|duplicate) (?:la )?(?:linea|line)$/, label: "Duplicar línea", fn: run("copyLineDown", "Línea duplicada") },
  { re: /^(?:subir|sube|mover arriba|move up)(?: la)?(?: linea| line)?$/, label: "Subir línea", fn: run("moveLineUp", "Línea subida") },
  { re: /^(?:bajar|baja|mover abajo|move down)(?: la)?(?: linea| line)?$/, label: "Bajar línea", fn: run("moveLineDown", "Línea bajada") },
  { re: /^(?:comentar|comenta|descomentar|descomenta|comment|uncomment)(?: (?:la )?(?:linea|seleccion|line|selection))?$/, label: "Comentar", fn: run("toggleComment", "Comentario alternado") },
  { re: /^(?:sangrar|indentar|indent)$/, label: "Sangrar", fn: run("indentMore", "Sangrado") },
  { re: /^(?:quitar sangria|desindentar|outdent|unindent)$/, label: "Quitar sangría", fn: run("indentLess", "Sangría quitada") },
  { re: /^(?:copiar|copia|copy)$/, label: "Copiar", fn: async () => { needDoc(); const s = editor.selection(); if (!s) throw new Error(t("No hay selección")); await call("clipboard.set", { text: s }); return t("Copiado"); } },
  { re: /^(?:cortar|corta|cut)$/, label: "Cortar", fn: async () => { needDoc(); const s = editor.selection(); if (!s) throw new Error(t("No hay selección")); await call("clipboard.set", { text: s }); editor.deleteSelection(); return t("Cortado"); } },
  { re: /^(?:pegar|pega|paste)$/, label: "Pegar", fn: async () => { needDoc(); const s = await call("clipboard.get"); if (s) editor.insert(s); return t("Pegado"); } },
  { re: /^(?:siguiente marcador|proximo marcador|ir al siguiente marcador|next bookmark)$/, label: "Marcador siguiente", fn: () => { needDoc(); const n = editor.nextBookmark(1); if (n == null) throw new Error(t("Este archivo no tiene marcadores")); return t("Línea {0}", n); } },
  { re: /^(?:marcador anterior|ir al marcador anterior|previous bookmark)$/, label: "Marcador anterior", fn: () => { needDoc(); const n = editor.nextBookmark(-1); if (n == null) throw new Error(t("Este archivo no tiene marcadores")); return t("Línea {0}", n); } },
  { re: /^(?:marcador|poner marcador|pon un marcador|quitar marcador|marcar(?: la)? linea|bookmark|toggle bookmark|add bookmark)$/, label: "Marcador", fn: () => { needDoc(); const r = editor.toggleBookmark(); return r.on ? t("Marcador en la línea {0}", r.line) : t("Marcador quitado de la línea {0}", r.line); } },
  { re: /^(?:ordenar|ordena|sort)(?: las)? (?:lineas|lines)(?: (?:al reves|descendente|descending|reverse))?$/, label: "Ordenar líneas", fn: (m, raw) => lineOp(/reves|descend|reverse/i.test(norm(raw)) ? "sortDesc" : "sortAsc") },
  { re: /^(?:quitar|quita|eliminar|elimina|remove)(?: las)? (?:lineas )?(?:duplicad[ao]s|repetid[ao]s|duplicates|duplicate lines)$/, label: "Quitar duplicados", fn: () => lineOp("unique") },
  { re: /^(?:quitar|quita|eliminar|elimina|remove)(?: las)? (?:lineas vacias|lineas en blanco|empty lines|blank lines)$/, label: "Quitar líneas vacías", fn: () => lineOp("removeEmpty") },
  { re: /^(?:quitar|quita|eliminar|elimina|remove|trim)(?: los)? (?:espacios(?: al final| finales)?|trailing (?:spaces|whitespace)|whitespace)$/, label: "Quitar espacios al final", fn: () => lineOp("trimTrailing") },
  { re: /^(?:invertir|invierte|reverse)(?: las)? (?:lineas|lines)$/, label: "Invertir líneas", fn: () => lineOp("reverse") },
  { re: /^(?:unir|une|juntar|junta|join)(?: las)? (?:lineas|lines)$/, label: "Unir líneas", fn: () => lineOp("join") },
  { re: /^(?:buscar|busca|mostrar|muestra|ver|find|show)(?: los| las| all)? (?:todos?|pendientes|fixme|todos? y fixme|todo comments)$/, label: "Buscar TODO", fn: () => { actions.todos?.(); return t("Buscando TODO y FIXME"); } },
  { re: /^(?:estadisticas|estadisticas del proyecto|mostrar estadisticas|stats|project stats|statistics)$/, label: "Estadísticas", fn: () => { actions.stats?.(); return t("Estadísticas del proyecto"); } },
  { re: /^(?:buscar|busca|find|search(?: for)?) (.+)$/, label: "Buscar", fn: (m, raw) => { const term = raw.replace(/^\S+(\s+for)?\s+/i, ""); if (!findNext(term)) throw new Error(t("No se encontró «{0}»", term)); return t("Encontrado «{0}»", term); } },
  { re: /^(?:renombrar|renombra|rename) (.+?) (?:a|por|como|to) (.+)$/, label: "Renombrar", fn: (m, raw) => {
    const r = raw.match(/^\S+\s+(.+?)\s+(?:a|por|como|to)\s+(.+)$/i);
    const from = identifier(r[1]), to = identifier(r[2]);
    const n = replaceIn(from, to, { word: true });
    if (!n) throw new Error(t("No se encontró «{0}»", from));
    return t("«{0}» → «{1}» ({2})", from, to, n);
  } },
  { re: /^(?:reemplazar|reemplaza|cambiar|cambia|sustituir|replace) (.+?) (?:por|con|with|by) (.+)$/, label: "Reemplazar", fn: (m, raw) => {
    const r = raw.match(/^\S+\s+(.+?)\s+(?:por|con|with|by)\s+(.+)$/i);
    const n = replaceIn(r[1].trim(), r[2].trim());
    if (!n) throw new Error(t("No se encontró «{0}»", r[1].trim()));
    return t("«{0}» → «{1}» ({2})", r[1].trim(), r[2].trim(), n);
  } },
  { re: /^(?:nuevo archivo|crear archivo|crea (?:un )?archivo|new file|create file) (.+)$/, label: "Nuevo archivo", fn: async (m, raw) => { const name = fileName(raw.replace(/^(nuevo archivo|crear archivo|crea (un )?archivo|new file|create file)\s+/i, "")); await actions.newFile?.(name); return t("Creado {0}", name); } },
  { re: /^(?:mostrar|muestra|abrir|abre|ver|show|go to) (?:el |la )?(inicio|home|terminal|git|herramientas|tools|buscar|busqueda|search|ia|ai|chat|orquestador|orchestrator|editor|ajustes|settings)$/, label: "Mostrar vista", fn: (m) => {
    const map = { inicio: "home", home: "home", terminal: "terminal", git: "git", herramientas: "tools", tools: "tools", buscar: "search", busqueda: "search", search: "search", ia: "ai", ai: "ai", chat: "ai", orquestador: "orch", orchestrator: "orch", editor: "editor", ajustes: "settings", settings: "settings" };
    actions.show?.(map[m[1]]);
    return t("Vista: {0}", m[1]);
  } },
  { re: /^(?:abrir|abre|open)(?: (?:el )?archivo| file)? (.+)$/, label: "Abrir archivo", fn: async (m) => { const name = fileName(m[1]); const ok = await actions.openFile?.(name); if (!ok) throw new Error(t("No se encontró «{0}»", name)); return t("Abierto {0}", ok); } },
  { re: /^(?:cerrar|cierra|close)(?: (?:la )?(?:pestana|archivo|tab|file))?$/, label: "Cerrar pestaña", fn: () => { needDoc(); editor.close(); return t("Pestaña cerrada"); } },
  { re: /^(?:siguiente pestana|pestana siguiente|next tab)$/, label: "Siguiente pestaña", fn: () => { editor.cycle(1); return t("Siguiente pestaña"); } },
  { re: /^(?:pestana anterior|anterior pestana|previous tab)$/, label: "Pestaña anterior", fn: () => { editor.cycle(-1); return t("Pestaña anterior"); } },
  { re: /^(?:reabrir|reopen)(?: (?:la )?(?:pestana|tab))?$/, label: "Reabrir pestaña", fn: async () => { await editor.reopenClosed(); return t("Pestaña reabierta"); } },
  { re: /^(?:ejecutar|ejecuta|correr|run|vista previa|preview)$/, label: "Ejecutar", fn: () => { needDoc(); actions.run?.(); return t("Ejecutando"); } },
  { re: /^(?:preguntar|pregunta|preguntale a la ia|ask(?: ai)?) (.+)$/, label: "Preguntar a la IA", fn: (m, raw) => { const q = raw.replace(/^(preguntale a la ia|preguntar|pregunta|ask ai|ask)\s+/i, ""); actions.ask?.(q); return t("Pregunta enviada"); } },
  { re: /^(?:orquestar|orquesta|orquestador|orchestrate|mision|mission) (.+)$/, label: "Orquestar", fn: (m, raw) => { const g = raw.replace(/^\S+\s+/, ""); actions.orchestrate?.(g); return t("Misión iniciada"); } },
  { re: /^(?:escribir|escribe|dictar|dicta|insertar|inserta|type|write|insert) (.+)$/, label: "Escribir", fn: (m, raw) => { needDoc(); const text = spokenToText(raw.replace(/^\S+\s+/, "")); editor.insert(text); return t("Escrito"); } },
  { re: /^(?:nueva linea|new line|enter|intro)$/, label: "Nueva línea", fn: () => { needDoc(); editor.insert("\n"); return t("Nueva línea"); } },
  { re: /^(?:ayuda|comandos|que puedo decir|help|commands)$/, label: "Ayuda", fn: () => { showHelp(); return t("Ayuda"); } }
];

const STOP_RE = /^(?:parar|para|detener|deten|basta|listo|terminar|stop|done|cancel(?:ar)?)$/;
const AI_RE = /^(?:ia|ai|inteligencia artificial|asistente|aurelius)[\s:,]+(.+)$/;

/** Busca un comando local. Devuelve { cmd, m } o null. */
export function match(text) {
  const n = norm(text);
  for (const cmd of COMMANDS) {
    const m = n.match(cmd.re);
    if (m) return { cmd, m };
  }
  return null;
}

/* ------------------------------------------------------------------ */
/* Edición con IA                                                      */
/* ------------------------------------------------------------------ */

function extractCode(text) {
  const m = text.match(/```[^\n]*\n([\s\S]*?)\n?```/);
  return (m ? m[1] : text).replace(/\s+$/, "");
}

/** Pide a la IA que aplique la instrucción a la selección (o al archivo) y muestra las diferencias. */
export async function aiEdit(instruction) {
  needDoc();
  const path = editor.active();
  const v = view();
  const sel = v.state.selection.main;
  const whole = sel.empty;
  const original = whole ? v.state.doc.toString() : v.state.sliceDoc(sel.from, sel.to);
  setStatus("thinking", t("La IA está editando…"));
  const prompt = [
    t("Aplica esta instrucción al código: {0}", instruction),
    t("Archivo: {0} ({1}).", path.split("/").pop(), editor.languageName(path)),
    whole ? t("Devuelve el archivo COMPLETO modificado.") : t("Devuelve SOLO el fragmento modificado que reemplazará a la selección, con la misma sangría."),
    t("Responde únicamente con un bloque de código, sin explicaciones."),
    `\`\`\`\n${original}\n\`\`\``,
    whole ? "" : `${t("Contexto (archivo completo, no lo devuelvas)")}:\n\`\`\`\n${v.state.doc.toString().slice(0, 40000)}\n\`\`\``
  ].filter(Boolean).join("\n\n");
  let out;
  try {
    out = await ai.generate(prompt, { system: t("Eres un editor de código preciso. Aplicas exactamente la instrucción pedida y devuelves solo código.") });
  } finally {
    setStatus("idle");
  }
  let code = extractCode(out);
  if (whole && original.endsWith("\n") && !code.endsWith("\n")) code += "\n";
  const full = whole ? code : v.state.sliceDoc(0, sel.from) + code + v.state.sliceDoc(sel.to);
  const ok = await showDiff({ title: t("Edición por voz"), subtitle: instruction, path, original: v.state.doc.toString(), modified: full, accept: "Aplicar" });
  if (ok === null) return t("Sin cambios");
  if (!ok) return t("Descartado");
  if (whole) editor.applyText(path, full);
  else {
    const cur = view();
    cur.dispatch({ changes: { from: sel.from, to: sel.to, insert: code }, selection: EditorSelection.range(sel.from, sel.from + code.length), userEvent: "input.replace", annotations: isolateHistory.of("full"), scrollIntoView: true });
  }
  return t("Cambios aplicados · deshacer con ↶");
}

/* ------------------------------------------------------------------ */
/* Procesar una frase                                                  */
/* ------------------------------------------------------------------ */

/** Ejecuta una frase según el modo. Devuelve { kind, label } para el registro; lanza si falla. */
export async function handle(text, mode = prefs.mode) {
  const n = norm(text);
  if (STOP_RE.test(n)) { prefs._stop = true; return { kind: "stop", label: t("Escucha detenida") }; }
  if (mode === "dictate") {
    const hit = match(text);
    // En dictado solo se respetan comandos de control explícitos.
    if (hit && /^(Deshacer|Rehacer|Guardar|Nueva línea|Ayuda)$/.test(hit.cmd.label)) return { kind: "cmd", label: await hit.cmd.fn(hit.m, text) };
    needDoc();
    const prev = view().state.sliceDoc(Math.max(0, view().state.selection.main.from - 1), view().state.selection.main.from);
    let ins = spokenToText(text);
    if (prev && !/\s|[([{]/.test(prev) && !/^[\n.,;:)\]}]/.test(ins)) ins = ` ${ins}`;
    editor.insert(ins);
    return { kind: "dictate", label: ins.trim() };
  }
  const ai2 = n.match(AI_RE);
  if (mode === "ai" || ai2) {
    const instruction = ai2 ? text.replace(/^\s*\S+[\s:,]+/, "") : text;
    return { kind: "ai", label: await aiEdit(instruction) };
  }
  const hit = match(text);
  if (hit) return { kind: "cmd", label: await hit.cmd.fn(hit.m, text) };
  // Sin comando reconocido: si hay un archivo abierto, la frase es una instrucción para la IA.
  if (editor.active()) return { kind: "ai", label: await aiEdit(text) };
  throw new Error(t("No entendí «{0}». Di «ayuda» para ver los comandos.", text));
}

/* ------------------------------------------------------------------ */
/* Panel de voz                                                        */
/* ------------------------------------------------------------------ */

const MODES = [
  { id: "command", label: "Comandos", icon: "command", help: "Di un comando o una instrucción para la IA." },
  { id: "dictate", label: "Dictado", icon: "type", help: "Lo que digas se escribe en el cursor. Di «coma», «punto», «nueva línea»…" },
  { id: "ai", label: "IA", icon: "sparkles", help: "Describe el cambio y la IA editará la selección o el archivo." }
];



function setStatus(state, text = "") {
  if (!panel) return;
  panel.dataset.state = state;
  const s = panel.querySelector(".vc-status");
  if (s) s.textContent = text || (state === "listening" ? t("Escuchando…") : t("Toca el micrófono para hablar"));
}

function renderLog() {
  if (!panel) return;
  panel.querySelector(".vc-log").innerHTML = log.slice(-6).reverse().map((e) => `<li class="${e.ok ? "ok" : "err"}">
    <span class="vc-said" data-no-i18n>«${esc(e.said)}»</span>
    <small>${icon(e.ok ? (e.kind === "ai" ? "sparkles" : e.kind === "dictate" ? "type" : "check") : "info", 12)}<span data-no-i18n>${esc(e.result)}</span></small>
  </li>`).join("") || `<li class="vc-hint" data-no-i18n>${esc(hintFor(currentLang()))}</li>`;
}

function showHelp() {
  if (!panel) return;
  panel.classList.toggle("help-open");
}

async function loop() {
  if (listening || !panel) return;
  listening = true;
  prefs._stop = false;
  try {
    do {
      setStatus("listening");
      let said;
      try { said = await listen({ prompt: t((MODES.find((x) => x.id === prefs.mode) || MODES[0]).help) }); } catch (err) { toast(err.message, { kind: "error" }); break; }
      if (!said || !panel) break;
      haptic();
      setStatus("working", said);
      try {
        const res = await handle(said);
        log.push({ said, result: res.label, ok: true, kind: res.kind });
        if (res.kind === "stop") break;
      } catch (err) {
        log.push({ said, result: err.message, ok: false });
      }
      renderLog();
    } while (prefs.continuous && panel && !prefs._stop);
  } finally {
    listening = false;
    setStatus("idle");
    renderLog();
  }
}

/** Abre el panel de voz (barra inferior flotante) y empieza a escuchar. */
export function openPanel({ mode, autostart = true } = {}) {
  if (mode) { prefs.mode = mode; savePrefs(); }
  if (panel) { if (autostart) loop(); return; }
  panel = document.createElement("div");
  panel.className = "voice-panel";
  panel.dataset.state = "idle";
  panel.innerHTML = `
    <div class="vc-card">
      <div class="vc-top">
        <div class="vc-modes">${MODES.map((m) => `<button data-vmode="${m.id}" class="${m.id === prefs.mode ? "on" : ""}">${icon(m.icon, 14)}<span>${esc(m.label)}</span></button>`).join("")}</div>
        <button class="icon-btn" data-vact="help" title="Comandos de voz">${icon("info", 17)}</button>
        <button class="icon-btn" data-vact="close" aria-label="Cerrar">${icon("x", 18)}</button>
      </div>
      <div class="vc-main">
        <button class="vc-orb" data-vact="talk" aria-label="Hablar"><span class="vc-ring"></span><span class="vc-ring r2"></span>${icon("mic", 26)}</button>
        <div class="vc-info">
          <p class="vc-status"></p>
          <label class="vc-cont"><input type="checkbox" ${prefs.continuous ? "checked" : ""} data-vact="continuous"/><span>Escucha continua</span></label>
        </div>
      </div>
      <ul class="vc-log"></ul>
      <div class="vc-help">${helpFor(currentLang()).map(([h, items]) => `<div><b>${esc(t(h))}</b><p data-no-i18n>${items.map((i) => `<span>«${esc(i)}»</span>`).join("")}</p></div>`).join("")}</div>
    </div>`;
  document.body.appendChild(panel);
  requestAnimationFrame(() => panel?.classList.add("open"));
  const unlayer = pushLayer(() => closePanel(true));
  panel._unlayer = unlayer;
  panel.addEventListener("click", (e) => {
    const m = e.target.closest("[data-vmode]");
    if (m) {
      prefs.mode = m.dataset.vmode; savePrefs();
      for (const b of panel.querySelectorAll("[data-vmode]")) b.classList.toggle("on", b === m);
      return;
    }
    const act = e.target.closest("[data-vact]")?.dataset.vact;
    if (act === "close") closePanel();
    if (act === "talk") loop();
    if (act === "help") showHelp();
  });
  panel.addEventListener("change", (e) => {
    if (e.target.dataset.vact === "continuous") { prefs.continuous = e.target.checked; savePrefs(); }
  });
  setStatus("idle");
  renderLog();
  if (autostart) loop();
}

export function closePanel(fromBack = false) {
  if (!panel) return;
  const p = panel;
  panel = null;
  prefs._stop = true;
  if (!fromBack) p._unlayer?.();
  p.classList.remove("open");
  setTimeout(() => p.remove(), 200);
}

export function isOpen() {
  return Boolean(panel);
}
