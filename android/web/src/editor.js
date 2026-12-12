// Editor: CodeMirror 6 con un EditorState por pestaña (cada una conserva su historial).
import { EditorView, keymap, runScopeHandlers, lineNumbers, highlightActiveLine, highlightActiveLineGutter, drawSelection,
  dropCursor, highlightSpecialChars, rectangularSelection, crosshairCursor, scrollPastEnd, gutter, GutterMarker, Decoration } from "@codemirror/view";
import { EditorState, Compartment, EditorSelection, StateField, StateEffect, RangeSet } from "@codemirror/state";
import { defaultKeymap, history, historyKeymap, undo, redo, indentMore, indentLess,
  toggleComment, selectLine, cursorCharLeft, cursorCharRight, cursorLineUp, cursorLineDown,
  selectCharLeft, selectCharRight, cursorLineBoundaryBackward, cursorLineBoundaryForward,
  copyLineDown, deleteLine, moveLineUp, moveLineDown, selectParentSyntax } from "@codemirror/commands";
import { syntaxHighlighting, HighlightStyle, indentOnInput, bracketMatching, indentUnit,
  LanguageDescription, foldKeymap } from "@codemirror/language";
import { autocompletion, closeBrackets, closeBracketsKeymap, completionKeymap, snippet, snippetCompletion } from "@codemirror/autocomplete";
import { search, searchKeymap, highlightSelectionMatches, openSearchPanel, closeSearchPanel, searchPanelOpen, selectNextOccurrence } from "@codemirror/search";
import { forPath as snippetsFor } from "./snippets.js";
import { languages } from "@codemirror/language-data";
import { tags as t } from "@lezer/highlight";
import { fs } from "./native.js";
import { settings, session, saveSession, onSettings, setSetting } from "./store.js";
import { toast, basename, debounce } from "./ui.js";
import { t as i18nT } from "./i18n.js";

export const events = new EventTarget();
const emit = (type, detail) => events.dispatchEvent(new CustomEvent(type, { detail }));

const docs = new Map(); // path -> { path, state, saved, dirty, lang, loading }
let view = null;
let host = null;
let activePath = "";
let suppressDirty = false;

const comp = {
  lang: new Compartment(),
  wrap: new Compartment(),
  gutter: new Compartment(),
  indent: new Compartment(),
  complete: new Compartment(),
  brackets: new Compartment(),
  lock: new Compartment(),
  emmet: new Compartment()
};

/* Emmet (HTML/CSS/JSX/Vue): se carga solo cuando se abre un archivo compatible. */
const EMMET_EXT = /\.(html?|vue|svelte|xml|css|scss|sass|less|jsx|tsx|php)$/i;
let emmetExt = null;
async function emmetFor(path) {
  if (!EMMET_EXT.test(path)) return [];
  if (!emmetExt) {
    const m = await import("@emmetio/codemirror6-plugin");
    emmetExt = [m.abbreviationTracker(), keymap.of([{ key: "Mod-e", run: m.expandAbbreviation }])];
  }
  return emmetExt;
}

let locked = false;
const LARGE_FILE = 1_500_000; // sin resaltado por encima de ~1,5 MB para mantener la fluidez

/* ------------------------------------------------------------------ */
/* Tema: colores por variables CSS (cambiar de tema no reconfigura)    */
/* ------------------------------------------------------------------ */

const highlight = HighlightStyle.define([
  { tag: [t.keyword, t.controlKeyword, t.moduleKeyword, t.operatorKeyword], color: "var(--sx-keyword)" },
  { tag: [t.name, t.deleted, t.character, t.macroName], color: "var(--sx-name)" },
  { tag: [t.propertyName], color: "var(--sx-prop)" },
  { tag: [t.function(t.variableName), t.function(t.propertyName), t.labelName], color: "var(--sx-function)" },
  { tag: [t.color, t.constant(t.name), t.standard(t.name)], color: "var(--sx-constant)" },
  { tag: [t.definition(t.name), t.separator], color: "var(--sx-definition)" },
  { tag: [t.typeName, t.className, t.namespace, t.changed, t.annotation, t.modifier, t.self], color: "var(--sx-type)" },
  { tag: [t.number, t.bool, t.null, t.atom], color: "var(--sx-number)" },
  { tag: [t.operator, t.url, t.escape, t.regexp, t.special(t.string)], color: "var(--sx-operator)" },
  { tag: [t.meta, t.comment, t.lineComment, t.blockComment, t.docComment], color: "var(--sx-comment)", fontStyle: "italic" },
  { tag: t.strong, fontWeight: "700" },
  { tag: t.emphasis, fontStyle: "italic" },
  { tag: t.strikethrough, textDecoration: "line-through" },
  { tag: t.link, color: "var(--sx-link)", textDecoration: "underline" },
  { tag: t.heading, fontWeight: "700", color: "var(--sx-heading)" },
  { tag: [t.string, t.inserted, t.attributeValue], color: "var(--sx-string)" },
  { tag: [t.attributeName], color: "var(--sx-attr)" },
  { tag: [t.tagName, t.angleBracket], color: "var(--sx-tag)" },
  { tag: t.invalid, color: "var(--danger)" }
]);

const theme = EditorView.theme({
  "&": { height: "100%", backgroundColor: "var(--ed-bg)", color: "var(--text)", fontSize: "var(--ed-font)" },
  ".cm-scroller": { fontFamily: "var(--mono)", lineHeight: "var(--ed-lh)", overscrollBehavior: "contain" },
  ".cm-content": { padding: "6px 0", caretColor: "var(--accent)" },
  ".cm-line": { padding: "0 10px 0 6px" },
  ".cm-gutters": { backgroundColor: "var(--ed-bg)", color: "var(--muted-2)", border: "none", paddingLeft: "2px" },
  ".cm-lineNumbers .cm-gutterElement": { minWidth: "2.2em", padding: "0 6px 0 2px", fontSize: "0.86em" },
  ".cm-activeLineGutter": { backgroundColor: "transparent", color: "var(--text-2)" },
  ".cm-activeLine": { backgroundColor: "var(--ed-active)" },
  ".cm-cursor, .cm-dropCursor": { borderLeftColor: "var(--accent)", borderLeftWidth: "2px" },
  "&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection": { backgroundColor: "var(--ed-sel) !important" },
  ".cm-selectionMatch": { backgroundColor: "var(--ed-match)" },
  "&.cm-focused .cm-matchingBracket": { backgroundColor: "var(--ed-match)", outline: "1px solid var(--line-strong)" },
  ".cm-searchMatch": { backgroundColor: "var(--ed-search)", outline: "1px solid var(--accent-soft)" },
  ".cm-searchMatch.cm-searchMatch-selected": { backgroundColor: "var(--accent-soft)" },
  ".cm-tooltip": { backgroundColor: "var(--bg-elev)", border: "1px solid var(--line)", borderRadius: "10px", overflow: "hidden", boxShadow: "var(--shadow)" },
  ".cm-tooltip-autocomplete > ul": { fontFamily: "var(--mono)", maxHeight: "40vh" },
  ".cm-tooltip-autocomplete > ul > li": { padding: "6px 10px !important", lineHeight: "1.3" },
  ".cm-tooltip-autocomplete > ul > li[aria-selected]": { backgroundColor: "var(--accent-soft)", color: "var(--text)" },
  ".cm-completionIcon": { opacity: "0.7" },
  ".cm-panels": { backgroundColor: "var(--bg-panel)", color: "var(--text)" },
  ".cm-panels.cm-panels-bottom": { borderTop: "1px solid var(--line)" },
  ".cm-panels.cm-panels-top": { borderBottom: "1px solid var(--line)" },
  ".cm-foldPlaceholder": { backgroundColor: "var(--bg-elev)", border: "none", color: "var(--muted)" },
  ".cm-specialChar": { color: "var(--danger)" }
});

/** Textos internos de CodeMirror en el idioma de la interfaz (búsqueda, diferencias, autocompletado…). */
const PHRASE_SRC = {
  "Find": "Buscar", "Replace": "Reemplazar", "next": "siguiente", "previous": "anterior", "all": "todo",
  "match case": "Aa", "regexp": "regex", "by word": "palabra", "replace": "reemplazar", "replace all": "reemplazar todo",
  "close": "cerrar", "current match": "coincidencia actual", "on line": "en la línea",
  "replaced $ matches": "$ coincidencias reemplazadas", "replaced match on line $": "reemplazada en la línea $",
  "Go to line": "Ir a línea", "go": "ir", "Completions": "Sugerencias", "Control character": "Carácter de control",
  "$ unchanged lines": "$ líneas sin cambios", "$ more lines": "$ líneas más", "Accept": "Aceptar", "Reject": "Rechazar",
  "Revert this chunk": "Revertir este bloque", "Folded lines": "Líneas plegadas", "Unfolded lines": "Líneas desplegadas",
  "folded code": "código plegado", "unfold": "desplegar", "Fold line": "Plegar línea", "Unfold line": "Desplegar línea"
};
let phrasesExt = null;
const PHRASES_FN = () => (phrasesExt ||= EditorState.phrases.of(Object.fromEntries(Object.entries(PHRASE_SRC).map(([k, v]) => [k, i18nT(v)]))));

const mobileAttrs = EditorView.contentAttributes.of({
  autocapitalize: "off",
  autocorrect: "off",
  autocomplete: "off",
  spellcheck: "false",
  "data-gramm": "false",
  translate: "no"
});

function compartmentValues() {
  return {
    wrap: settings.wordWrap ? EditorView.lineWrapping : [],
    gutter: settings.lineNumbers ? [lineNumbers(), highlightActiveLineGutter()] : [],
    indent: [indentUnit.of(" ".repeat(settings.tabSize)), EditorState.tabSize.of(settings.tabSize)],
    complete: settings.autocomplete ? autocompletion({ activateOnTyping: true, activateOnTypingDelay: 120, maxRenderedOptions: 40, icons: true }) : [],
    brackets: settings.bracketClose ? closeBrackets() : [],
    lock: locked ? [EditorState.readOnly.of(true), EditorView.editable.of(false)] : []
  };
}

/* Los snippets aparecen en el autocompletado al escribir su prefijo (p. ej. "log", "fn"). */
const snippetSource = (ctx) => {
  const word = ctx.matchBefore(/[\w.!-]+/);
  if (!word && !ctx.explicit) return null;
  const list = snippetsFor(activePath);
  if (!list.length) return null;
  return {
    from: word ? word.from : ctx.pos,
    options: list.map((sn) => snippetCompletion(sn.body, { label: sn.prefix, detail: i18nT(sn.name), type: "text", boost: -1 })),
    validFor: /^[\w.!-]*$/
  };
};
const snippetData = EditorState.languageData.of(() => [{ autocomplete: snippetSource }]);

/* ------------------------------------------------------------------ */
/* Marcadores de línea (se guardan por archivo y siguen a las ediciones) */
/* ------------------------------------------------------------------ */

const BM_KEY = "aurelius.mobile.bookmarks.v1";
let bmStore = (() => { try { return JSON.parse(localStorage.getItem(BM_KEY)) || {}; } catch { return {}; } })();
const saveBmStore = debounce(() => { try { localStorage.setItem(BM_KEY, JSON.stringify(bmStore)); } catch {} }, 300);

class BookmarkMarker extends GutterMarker {
  toDOM() {
    const el = document.createElement("span");
    el.className = "cm-bm-dot";
    return el;
  }
}
const bmMarker = new BookmarkMarker();
const bmLine = Decoration.line({ class: "cm-bm-line" });
const setBookmarks = StateEffect.define(); // value: array de posiciones de inicio de línea
const toggleBookmarkAt = StateEffect.define(); // value: posición de inicio de línea

const bookmarkField = StateField.define({
  create: () => RangeSet.empty,
  update(set, tr) {
    set = set.map(tr.changes);
    for (const e of tr.effects) {
      if (e.is(setBookmarks)) {
        set = RangeSet.of([...new Set(e.value)].sort((a, b) => a - b).map((pos) => bmLine.range(pos)));
      } else if (e.is(toggleBookmarkAt)) {
        let has = false;
        set.between(e.value, e.value, () => { has = true; });
        set = has ? set.update({ filter: (from) => from !== e.value, filterFrom: e.value, filterTo: e.value })
          : set.update({ add: [bmLine.range(e.value)] });
      }
    }
    // Tras borrar líneas, dos marcas pueden caer en la misma: deja una sola por línea.
    if (tr.docChanged && set.size) {
      const seen = new Set(), keep = [];
      for (const c = set.iter(); c.value; c.next()) {
        const start = tr.state.doc.lineAt(c.from).from;
        if (!seen.has(start)) { seen.add(start); keep.push(start); }
      }
      set = RangeSet.of(keep.map((p) => bmLine.range(p)));
    }
    return set;
  },
  provide: (f) => EditorView.decorations.from(f)
});

const bookmarkGutter = gutter({
  class: "cm-bm-gutter",
  markers: (v) => {
    const pos = [];
    for (const c = v.state.field(bookmarkField).iter(); c.value; c.next()) pos.push(bmMarker.range(c.from));
    return RangeSet.of(pos);
  },
  initialSpacer: () => bmMarker
});

function bookmarkLinesOf(state) {
  const out = [];
  const set = state.field(bookmarkField, false);
  if (!set) return out;
  for (const c = set.iter(); c.value; c.next()) out.push(state.doc.lineAt(c.from).number);
  return out;
}

function withStoredBookmarks(state, path) {
  const lines = (bmStore[path] || []).filter((n) => n >= 1 && n <= state.doc.lines);
  if (!lines.length) return state;
  return state.update({ effects: setBookmarks.of(lines.map((n) => state.doc.line(n).from)) }).state;
}

function persistBookmarks(path, state) {
  if (!path) return;
  const lines = bookmarkLinesOf(state);
  const prev = bmStore[path] || [];
  if (lines.length === prev.length && lines.every((n, i) => n === prev[i])) return;
  if (lines.length) bmStore[path] = lines; else delete bmStore[path];
  saveBmStore();
  emit("bookmarks", { path, lines });
}

/** Pone o quita un marcador en la línea del cursor (o en la línea dada). */
export function toggleBookmark(line) {
  if (!view || !activePath) return null;
  const doc = view.state.doc;
  const ln = line ? doc.line(Math.max(1, Math.min(line, doc.lines))) : doc.lineAt(view.state.selection.main.head);
  const had = bookmarkLinesOf(view.state).includes(ln.number);
  view.dispatch({ effects: toggleBookmarkAt.of(ln.from) });
  return { line: ln.number, on: !had };
}

/** Salta al marcador siguiente (dir = 1) o anterior (dir = -1) del archivo activo. */
export function nextBookmark(dir = 1) {
  if (!view || !activePath) return null;
  const lines = bookmarkLinesOf(view.state);
  if (!lines.length) return null;
  const cur = view.state.doc.lineAt(view.state.selection.main.head).number;
  const target = dir > 0 ? (lines.find((n) => n > cur) ?? lines[0]) : ([...lines].reverse().find((n) => n < cur) ?? lines[lines.length - 1]);
  goTo(target);
  return target;
}

/** Borra los marcadores del archivo activo (o de todos). */
export function clearBookmarks({ all = false } = {}) {
  if (all) {
    bmStore = {};
    saveBmStore();
    for (const d of docs.values()) d.state = d.state.update({ effects: setBookmarks.of([]) }).state;
  }
  if (view && activePath) view.dispatch({ effects: setBookmarks.of([]) });
  if (!all && activePath) { delete bmStore[activePath]; saveBmStore(); }
  emit("bookmarks", { path: activePath, lines: [] });
}

/** Todos los marcadores: [{path, line, text}] (el texto solo de las pestañas abiertas). */
export function allBookmarks() {
  stash();
  const out = [];
  const paths = new Set([...Object.keys(bmStore), ...docs.keys()]);
  for (const path of paths) {
    const d = docs.get(path);
    const lines = d ? bookmarkLinesOf(path === activePath && view ? view.state : d.state) : bmStore[path] || [];
    for (const line of lines) {
      const text = d ? (path === activePath && view ? view.state : d.state).doc.line(line).text.trim() : "";
      out.push({ path, line, text });
    }
  }
  return out;
}

/** Ajusta los marcadores guardados al renombrar o borrar archivos. */
function moveBookmarks(from, to) {
  let changed = false;
  for (const p of Object.keys(bmStore)) {
    if (p === from || p.startsWith(from + "/")) {
      if (to) bmStore[to + p.slice(from.length)] = bmStore[p];
      delete bmStore[p];
      changed = true;
    }
  }
  if (changed) saveBmStore();
}

/* ------------------------------------------------------------------ */
/* Operaciones sobre líneas (selección o documento completo)           */
/* ------------------------------------------------------------------ */

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });
export const LINE_OPS = {
  sortAsc: (ls) => [...ls].sort(collator.compare),
  sortDesc: (ls) => [...ls].sort((a, b) => collator.compare(b, a)),
  sortLength: (ls) => [...ls].sort((a, b) => a.length - b.length || collator.compare(a, b)),
  unique: (ls) => { const seen = new Set(); return ls.filter((l) => (seen.has(l) ? false : (seen.add(l), true))); },
  reverse: (ls) => [...ls].reverse(),
  shuffle: (ls) => { const a = [...ls]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; },
  trimTrailing: (ls) => ls.map((l) => l.replace(/[ \t]+$/, "")),
  removeEmpty: (ls) => ls.filter((l) => l.trim() !== ""),
  join: (ls) => [ls.map((l, i) => (i ? l.trim() : l.replace(/\s+$/, ""))).filter((l, i) => i === 0 || l).join(" ")],
  number: (ls) => { const w = String(ls.length).length; return ls.map((l, i) => `${String(i + 1).padStart(w, " ")}. ${l}`); }
};

/**
 * Aplica una operación de LINE_OPS a las líneas seleccionadas (completas) o a todo el documento.
 * Devuelve {before, after} (número de líneas) o null si no hay cambios.
 */
export function transformLines(op) {
  const fn = LINE_OPS[op];
  if (!view || !activePath || !fn) return null;
  const st = view.state;
  const sel = st.selection.main;
  let from = 0, to = st.doc.length;
  if (!sel.empty) {
    from = st.doc.lineAt(sel.from).from;
    const endLine = st.doc.lineAt(sel.to);
    // Si la selección termina al principio de una línea, esa línea no cuenta.
    to = sel.to === endLine.from && sel.to > sel.from ? st.doc.line(Math.max(1, endLine.number - 1)).to : endLine.to;
  }
  const text = st.sliceDoc(from, to);
  const lines = text.split("\n");
  const out = fn(lines).join("\n");
  if (out === text) return { before: lines.length, after: lines.length, changed: false };
  view.dispatch({
    changes: { from, to, insert: out },
    selection: sel.empty ? undefined : EditorSelection.range(from, from + out.length),
    scrollIntoView: true,
    userEvent: "input.replace"
  });
  return { before: lines.length, after: out.split("\n").length, changed: true };
}

function extensions(lang = []) {
  const v = compartmentValues();
  return [
    comp.emmet.of([]),
    snippetData,
    highlightSpecialChars(),
    history(),
    drawSelection(),
    dropCursor(),
    EditorState.allowMultipleSelections.of(true),
    indentOnInput(),
    syntaxHighlighting(highlight, { fallback: true }),
    bracketMatching(),
    rectangularSelection(),
    crosshairCursor(),
    highlightActiveLine(),
    highlightSelectionMatches({ minSelectionLength: 2 }),
    search({ top: true }),
    scrollPastEnd(),
    keymap.of([
      ...closeBracketsKeymap,
      ...defaultKeymap,
      ...searchKeymap,
      ...historyKeymap,
      ...foldKeymap,
      ...completionKeymap,
      { key: "Tab", run: (v) => COMMANDS.tab(v), shift: indentLess },
      { key: "Mod-F2", run: () => { toggleBookmark(); return true; } },
      { key: "F2", run: () => { nextBookmark(1); return true; } },
      { key: "Shift-F2", run: () => { nextBookmark(-1); return true; } },
      { key: "Mod-s", run: () => { emit("save-request", { path: activePath }); return true; }, preventDefault: true }
    ]),
    theme,
    PHRASES_FN(),
    mobileAttrs,
    comp.lang.of(lang),
    comp.wrap.of(v.wrap),
    bookmarkField,
    bookmarkGutter,
    comp.gutter.of(v.gutter),
    comp.indent.of(v.indent),
    comp.complete.of(v.complete),
    comp.brackets.of(v.brackets),
    comp.lock.of(v.lock),
    EditorView.updateListener.of(onUpdate)
  ];
}

function reconfigureEffects() {
  const v = compartmentValues();
  return [
    comp.wrap.reconfigure(v.wrap),
    comp.gutter.reconfigure(v.gutter),
    comp.indent.reconfigure(v.indent),
    comp.complete.reconfigure(v.complete),
    comp.brackets.reconfigure(v.brackets),
    comp.lock.reconfigure(v.lock)
  ];
}

/* ------------------------------------------------------------------ */
/* Ciclo de vida                                                       */
/* ------------------------------------------------------------------ */

export function init(el) {
  host = el;
  view = new EditorView({ parent: host, state: EditorState.create({ doc: "", extensions: extensions() }) });
  applyCssSettings();
  onSettings((key) => {
    applyCssSettings();
    if (["wordWrap", "lineNumbers", "tabSize", "autocomplete", "bracketClose"].includes(key) && activePath) {
      view.dispatch({ effects: reconfigureEffects() });
    }
  });
  setupPinchZoom();
  return view;
}

function applyCssSettings() {
  document.documentElement.style.setProperty("--ed-font", `${settings.fontSize}px`);
  document.documentElement.style.setProperty("--ed-lh", String(settings.lineHeight));
}

const autosave = debounce(() => {
  if (settings.autosave && activePath && docs.get(activePath)?.dirty) save(activePath, { quiet: true });
}, 900);

const rememberCursor = debounce(() => {
  if (!activePath || !view) return;
  session.cursors[activePath] = view.state.selection.main.head;
  saveSession();
}, 500);

function onUpdate(update) {
  if (!activePath) return;
  const doc = docs.get(activePath);
  if (!doc) return;
  if (update.docChanged && !suppressDirty) {
    // Si ya estaba modificado y la longitud difiere, no hace falta comparar el texto entero.
    const lenDiff = update.state.doc.length !== doc.saved.length;
    const dirty = lenDiff || (doc.dirty && update.state.doc.length > 200_000 ? true : !update.state.doc.eq(doc.saved));
    if (dirty !== doc.dirty) {
      doc.dirty = dirty;
      emit("dirty", { path: activePath, dirty });
    }
    if (dirty) autosave();
    emit("change", { path: activePath });
  }
  if (update.startState.field(bookmarkField, false) !== update.state.field(bookmarkField, false)) persistBookmarks(activePath, update.state);
  if (update.selectionSet || update.docChanged) {
    rememberCursor();
    emit("cursor", cursorInfo());
  }
  if (update.focusChanged) emit("focus", { focused: view.hasFocus });
}

export function cursorInfo() {
  if (!view) return null;
  const head = view.state.selection.main.head;
  const line = view.state.doc.lineAt(head);
  const sel = view.state.selection.ranges.reduce((n, r) => n + (r.to - r.from), 0);
  return { line: line.number, col: head - line.from + 1, selected: sel, lines: view.state.doc.lines };
}

/* ------------------------------------------------------------------ */
/* Lenguajes (carga perezosa con code splitting)                       */
/* ------------------------------------------------------------------ */

const EXTRA_NAMES = { "Dockerfile": "Dockerfile", ".gitignore": "Properties files", ".env": "Properties files" };

function findLanguage(path) {
  const name = basename(path);
  const byName = LanguageDescription.matchFilename(languages, name);
  if (byName) return byName;
  const alias = EXTRA_NAMES[name];
  if (alias) return languages.find((l) => l.name === alias) || null;
  const ext = name.includes(".") ? name.split(".").pop().toLowerCase() : "";
  const map = { mjs: "JavaScript", cjs: "JavaScript", svelte: "HTML", astro: "HTML", kt: "Kotlin", kts: "Kotlin", conf: "Properties files", env: "Properties files" };
  return map[ext] ? languages.find((l) => l.name === map[ext]) : null;
}

export function languageName(path) {
  return findLanguage(path)?.name || "Texto";
}

/** LanguageSupport de una ruta (o [] si no hay), para visores de solo lectura. */
export async function languageSupport(path) {
  const desc = findLanguage(path);
  if (!desc) return [];
  try { return desc.support || await desc.load(); } catch { return []; }
}

/** Extensiones visuales comunes (tema + resaltado) para visores como el de diferencias. */
export function viewerExtensions() {
  return [theme, PHRASES_FN(), syntaxHighlighting(highlight, { fallback: true }), EditorView.lineWrapping, EditorState.readOnly.of(true), EditorView.editable.of(false), mobileAttrs];
}

/** Precarga lenguajes en segundo plano para que el primer archivo abra al instante. */
export function preloadLanguages(names) {
  const idle = window.requestIdleCallback || ((fn) => setTimeout(fn, 200));
  let i = 0;
  const next = () => {
    const desc = languages.find((l) => l.name === names[i++]);
    if (!desc) return;
    desc.load().catch(() => {}).finally(() => { if (i < names.length) idle(next); });
  };
  idle(next);
}

async function loadEmmet(doc) {
  const ext = await emmetFor(doc.path).catch(() => []);
  if (!ext.length) return;
  const current = docs.get(doc.path);
  if (!current) return;
  const effects = comp.emmet.reconfigure(ext);
  if (current.path === activePath) view.dispatch({ effects });
  else current.state = current.state.update({ effects }).state;
}

async function loadLanguage(doc) {
  loadEmmet(doc);
  if (doc.large) return;
  const desc = findLanguage(doc.path);
  if (!desc) return;
  try {
    const support = desc.support || await desc.load();
    const current = docs.get(doc.path);
    if (!current) return;
    const effects = comp.lang.reconfigure(support);
    if (current.path === activePath) view.dispatch({ effects });
    else current.state = current.state.update({ effects }).state;
  } catch (err) {
    console.warn("lenguaje", err);
  }
}

/* ------------------------------------------------------------------ */
/* Documentos y pestañas                                               */
/* ------------------------------------------------------------------ */

export function openPaths() {
  return [...docs.keys()];
}

export function active() {
  return activePath;
}

export function isDirty(path) {
  return Boolean(docs.get(path)?.dirty);
}

export function hasDirty() {
  return [...docs.values()].some((d) => d.dirty);
}

export function getView() {
  return view;
}

function stash() {
  if (!activePath || !view) return;
  const doc = docs.get(activePath);
  if (doc) {
    doc.state = view.state;
    doc.scroll = view.scrollDOM.scrollTop;
  }
}

function activate(path, { focus = false } = {}) {
  const doc = docs.get(path);
  if (!doc) return;
  if (path !== activePath) stash();
  activePath = path;
  suppressDirty = true;
  view.setState(doc.state);
  view.dispatch({ effects: reconfigureEffects() });
  suppressDirty = false;
  doc.state = view.state;
  requestAnimationFrame(() => {
    if (doc.scroll != null) view.scrollDOM.scrollTop = doc.scroll;
  });
  session.active = path;
  saveSession();
  emit("active", { path });
  emit("cursor", cursorInfo());
  if (focus) view.focus();
}

/** Abre un archivo del workspace (o activa su pestaña). */
export async function open(path, { line, col = 0, focus = false, select = 0 } = {}) {
  if (!docs.has(path)) {
    let res;
    try {
      res = await fs.read(path);
    } catch (err) {
      toast(err.message, { kind: "error" });
      return false;
    }
    if (res.binary) { toast("Archivo binario: no se puede editar", { kind: "warn" }); return false; }
    if (res.tooLarge) { toast("Archivo demasiado grande (> 8 MB)", { kind: "warn" }); return false; }
    addDoc(path, res.text ?? "");
  }
  activate(path, { focus });
  if (line) goTo(line, col, select);
  return true;
}

function addDoc(path, text, { dirty = false } = {}) {
  const cursor = Math.min(session.cursors[path] ?? 0, text.length);
  const state = withStoredBookmarks(EditorState.create({ doc: text, selection: EditorSelection.cursor(cursor), extensions: extensions() }), path);
  const doc = { path, state, saved: dirty ? EditorState.create({ doc: "" }).doc : state.doc, dirty, scroll: null, large: text.length > LARGE_FILE };
  if (doc.large) setTimeout(() => toast("Archivo grande: resaltado desactivado para mantener la fluidez", { ms: 2600 }), 300);
  docs.set(path, doc);
  if (!session.tabs.includes(path)) session.tabs.push(path);
  session.recent = [path, ...session.recent.filter((p) => p !== path)].slice(0, 30);
  saveSession();
  emit("tabs", { paths: openPaths() });
  loadLanguage(doc);
  return doc;
}

export function goTo(line, col = 0, length = 0) {
  if (!view) return;
  const doc = view.state.doc;
  const ln = doc.line(Math.max(1, Math.min(line, doc.lines)));
  const from = Math.min(ln.from + col, ln.to);
  const to = Math.min(from + length, ln.to);
  view.dispatch({
    selection: EditorSelection.range(from, to),
    effects: EditorView.scrollIntoView(from, { y: "center" })
  });
}

export async function save(path = activePath, { quiet = false } = {}) {
  const doc = docs.get(path);
  if (!doc) return false;
  if (path === activePath) doc.state = view.state;
  const text = doc.state.doc.toString();
  const snapshot = doc.state.doc;
  const previous = doc.saved.toString();
  try {
    await fs.write(path, text);
    doc.saved = snapshot;
    const current = path === activePath ? view.state.doc : doc.state.doc;
    doc.dirty = !current.eq(snapshot);
    emit("dirty", { path, dirty: doc.dirty });
    emit("saved", { path, previous, text });
    if (!quiet) toast(`Guardado ${basename(path)}`, { ms: 1200 });
    return true;
  } catch (err) {
    toast(`No se pudo guardar: ${err.message}`, { kind: "error" });
    return false;
  }
}

export async function saveAll() {
  stash();
  for (const doc of docs.values()) if (doc.dirty) await save(doc.path, { quiet: true });
}

const closedStack = [];

export function close(path = activePath) {
  if (!docs.has(path)) return;
  closedStack.push(path);
  if (closedStack.length > 20) closedStack.shift();
  const order = openPaths();
  const idx = order.indexOf(path);
  docs.delete(path);
  session.tabs = session.tabs.filter((p) => p !== path);
  if (path === activePath) {
    activePath = "";
    const next = order[idx + 1] || order[idx - 1];
    if (next && docs.has(next)) activate(next);
    else {
      view.setState(EditorState.create({ doc: "", extensions: extensions() }));
      session.active = "";
      emit("active", { path: "" });
    }
  }
  saveSession();
  emit("tabs", { paths: openPaths() });
}

/** Reabre la última pestaña cerrada (si el archivo sigue existiendo). */
export async function reopenClosed() {
  while (closedStack.length) {
    const p = closedStack.pop();
    if (!docs.has(p) && await open(p)) return p;
  }
  return null;
}

/** Pasa a la pestaña siguiente (+1) o anterior (-1). */
export function cycle(dir) {
  const list = openPaths();
  if (list.length < 2) return null;
  const i = list.indexOf(activePath);
  const next = list[(i + dir + list.length) % list.length];
  activate(next);
  return next;
}

/** Cierra las pestañas a la derecha de la indicada. */
export function closeRight(path) {
  const list = openPaths();
  for (const p of list.slice(list.indexOf(path) + 1)) close(p);
}

export function closeAll(except = null) {
  for (const p of openPaths()) if (p !== except) close(p);
}

/** Tras renombrar/mover en el explorador, actualiza las pestañas afectadas. */
export function renamed(from, to) {
  stash();
  moveBookmarks(from, to);
  const moved = [];
  for (const [p, doc] of [...docs.entries()]) {
    if (p === from || p.startsWith(from + "/")) {
      const np = to + p.slice(from.length);
      docs.delete(p);
      doc.path = np;
      docs.set(np, doc);
      moved.push([p, np]);
      loadLanguage(doc);
    }
  }
  session.tabs = session.tabs.map((p) => moved.find(([a]) => a === p)?.[1] || p);
  if (moved.some(([a]) => a === activePath)) {
    activePath = moved.find(([a]) => a === activePath)[1];
    session.active = activePath;
  }
  saveSession();
  emit("tabs", { paths: openPaths() });
  emit("active", { path: activePath });
}

/** Tras borrar en el explorador, cierra las pestañas afectadas (sin guardar). */
export function removed(path) {
  moveBookmarks(path, null);
  for (const p of openPaths()) if (p === path || p.startsWith(path + "/")) {
    const doc = docs.get(p);
    if (doc) doc.dirty = false;
    close(p);
  }
}

/** Recarga una pestaña desde disco (p. ej. tras un reemplazo en el proyecto). */
export async function reloadFromDisk(path) {
  const doc = docs.get(path);
  if (!doc) return;
  const res = await fs.read(path).catch(() => null);
  if (!res || res.text == null) return;
  if (path === activePath) {
    suppressDirty = true;
    const keep = bookmarkLinesOf(view.state);
    view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: res.text } });
    const d2 = view.state.doc;
    view.dispatch({ effects: setBookmarks.of(keep.filter((n) => n <= d2.lines).map((n) => d2.line(n).from)) });
    suppressDirty = false;
    doc.state = view.state;
  } else {
    doc.state = doc.state.update({ changes: { from: 0, to: doc.state.doc.length, insert: res.text } }).state;
  }
  doc.saved = doc.state.doc;
  doc.dirty = false;
  emit("dirty", { path, dirty: false });
}

export function textOf(path) {
  if (path === activePath && view) return view.state.doc.toString();
  return docs.get(path)?.state.doc.toString() ?? null;
}

/* ------------------------------------------------------------------ */
/* Acciones de edición (teclas extra, menús, IA)                       */
/* ------------------------------------------------------------------ */

export function isLocked() {
  return locked;
}

/** Modo lectura: desplazarse sin que salte el teclado. */
export function setLocked(on) {
  locked = Boolean(on);
  if (view && activePath) view.dispatch({ effects: comp.lock.reconfigure(compartmentValues().lock) });
  if (locked) blur();
  emit("lock", { locked });
}

/** Sustituye el texto de una pestaña abierta como un cambio deshacible (p. ej. formatear, aplicar IA). */
export function applyText(path, text) {
  const doc = docs.get(path);
  if (!doc) return false;
  if (path === activePath) {
    const cur = view.state.doc.toString();
    if (cur === text) return true;
    // Cambio mínimo: conserva cursor y scroll mejor que reemplazarlo todo.
    let start = 0;
    while (start < cur.length && start < text.length && cur.charCodeAt(start) === text.charCodeAt(start)) start++;
    let endA = cur.length, endB = text.length;
    while (endA > start && endB > start && cur.charCodeAt(endA - 1) === text.charCodeAt(endB - 1)) { endA--; endB--; }
    view.dispatch({ changes: { from: start, to: endA, insert: text.slice(start, endB) }, userEvent: "input.replace" });
  } else {
    doc.state = doc.state.update({ changes: { from: 0, to: doc.state.doc.length, insert: text } }).state;
    doc.dirty = true;
    emit("dirty", { path, dirty: true });
  }
  return true;
}

export function hasDoc() {
  return Boolean(activePath);
}

export function focus() {
  view?.focus();
}

export function blur() {
  view?.contentDOM.blur();
}

export function selection() {
  if (!view) return "";
  const { from, to } = view.state.selection.main;
  return view.state.sliceDoc(from, to);
}

export function insert(text, { select = false } = {}) {
  if (!view || !activePath) return;
  const { from, to } = view.state.selection.main;
  view.dispatch({
    changes: { from, to, insert: text },
    selection: select ? EditorSelection.range(from, from + text.length) : EditorSelection.cursor(from + text.length),
    scrollIntoView: true,
    userEvent: "input.type"
  });
}

/**
 * Inserta un bloque de código respetando la sangría del punto de inserción
 * (código de la IA, de las herramientas…). Sustituye la selección si la hay.
 */
export function insertCode(code, { select = false } = {}) {
  if (!view || !activePath) return;
  const { state } = view;
  const from = state.selection.main.from;
  const line = state.doc.lineAt(from);
  const base = line.text.match(/^[ \t]*/)[0];
  const lines = code.replace(/\r\n/g, "\n").replace(/\n+$/, "").split("\n");
  if (lines.length === 1) return insert(lines[0], { select });
  const indents = lines.filter((l) => l.trim()).map((l) => l.match(/^[ \t]*/)[0].length);
  const min = indents.length ? Math.min(...indents) : 0;
  const body = lines.map((l, i) => {
    const t = l.slice(Math.min(min, l.match(/^[ \t]*/)[0].length));
    if (!t) return "";
    return i === 0 ? (from - line.from < base.length || from === line.from ? base : "") + t : base + t;
  });
  if (from - line.from < base.length && from !== line.from) body[0] = body[0].slice(from - line.from);
  insert(body.join("\n"), { select });
}

/** Inserta un snippet con campos (${1:nombre}…); ⇥ salta al siguiente campo. */
export function insertSnippet(body) {
  if (!view || !activePath) return;
  const { from, to } = view.state.selection.main;
  snippet(body)(view, null, from, to);
  view.focus();
}

/** Sustituye cada rango seleccionado por fn(texto). */
export function transformSelection(fn) {
  if (!view || !activePath) return;
  const tr = view.state.changeByRange((r) => {
    const text = fn(view.state.sliceDoc(r.from, r.to));
    return { changes: { from: r.from, to: r.to, insert: text }, range: EditorSelection.range(r.from, r.from + text.length) };
  });
  view.dispatch(view.state.update(tr, { scrollIntoView: true, userEvent: "input.replace" }));
}

/** Envuelve la selección con open/close. */
export function wrapSelection(open, close) {
  transformSelection((t) => open + t + close);
}

export function deleteSelection() {
  transformSelection(() => "");
}

/** Inserta un par (paréntesis, llaves…) rodeando la selección. */
export function insertPair(open, close) {
  if (!view || !activePath) return;
  const tr = view.state.changeByRange((range) => ({
    changes: [{ from: range.from, insert: open }, { from: range.to, insert: close }],
    range: range.empty ? EditorSelection.cursor(range.from + open.length) : EditorSelection.range(range.from + open.length, range.to + open.length)
  }));
  view.dispatch(view.state.update(tr, { scrollIntoView: true, userEvent: "input.type" }));
}

export function replaceAll(text) {
  if (!view || !activePath) return;
  view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text }, userEvent: "input.replace" });
}

const COMMANDS = {
  undo, redo, indentMore, indentLess, toggleComment, selectLine, selectParentSyntax,
  left: cursorCharLeft, right: cursorCharRight, up: cursorLineUp, down: cursorLineDown,
  selLeft: selectCharLeft, selRight: selectCharRight,
  home: cursorLineBoundaryBackward, end: cursorLineBoundaryForward,
  copyLineDown, deleteLine, moveLineUp, moveLineDown,
  find: (v) => (searchPanelOpen(v.state) ? closeSearchPanel(v) : openSearchPanel(v)),
  selectAll: (v) => { v.dispatch({ selection: EditorSelection.range(0, v.state.doc.length) }); return true; },
  selectNext: selectNextOccurrence,
  tab: (v) => {
    const sel = v.state.selection.main;
    if (!sel.empty && v.state.doc.lineAt(sel.from).number !== v.state.doc.lineAt(sel.to).number) return indentMore(v);
    insert(v.state.facet(indentUnit));
    return true;
  }
};

export function run(name) {
  if (!view || !activePath) return false;
  if (name === "tab") {
    // Igual que la tecla física: acepta autocompletado, expande Emmet o sangra.
    const ev = new KeyboardEvent("keydown", { key: "Tab", code: "Tab", keyCode: 9 });
    if (runScopeHandlers(view, ev, "editor")) return true;
  }
  const fn = COMMANDS[name];
  if (!fn) return false;
  fn(view);
  return true;
}

export function lineCount() {
  return view ? view.state.doc.lines : 0;
}

/* ------------------------------------------------------------------ */
/* Pellizco para cambiar el tamaño de letra                            */
/* ------------------------------------------------------------------ */

function setupPinchZoom() {
  let startDist = 0, startSize = 0, size = 0;
  const dist = (e) => Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY);
  host.addEventListener("touchstart", (e) => {
    if (e.touches.length === 2) {
      startDist = dist(e);
      startSize = size = settings.fontSize;
    }
  }, { passive: true });
  host.addEventListener("touchmove", (e) => {
    if (e.touches.length !== 2 || !startDist) return;
    size = Math.round(Math.max(9, Math.min(30, startSize * (dist(e) / startDist))));
    document.documentElement.style.setProperty("--ed-font", `${size}px`);
  }, { passive: true });
  host.addEventListener("touchend", (e) => {
    if (!startDist || e.touches.length) return;
    startDist = 0;
    if (size && size !== settings.fontSize) {
      setSetting("fontSize", size);
      view?.requestMeasure();
      toast(`Tamaño de letra: ${size}px`, { ms: 900 });
    }
  });
}

/** Restaura las pestañas de la sesión anterior. */
export async function restore() {
  const tabs = [...session.tabs];
  session.tabs = [];
  for (const p of tabs) {
    const res = await fs.read(p).catch(() => null);
    if (res && res.text != null) addDoc(p, res.text);
  }
  const target = session.active && docs.has(session.active) ? session.active : openPaths()[0];
  if (target) activate(target);
}

/** Crea una pestaña nueva con texto (p. ej. archivo recibido por "Abrir con"). */
export async function createAndOpen(path, text) {
  await fs.write(path, text);
  if (docs.has(path)) await reloadFromDisk(path);
  return open(path);
}
