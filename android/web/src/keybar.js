// Barra de teclas extra sobre el teclado: tabulador, flechas y símbolos de código.
import * as editor from "./editor.js";
import { settings } from "./store.js";
import { haptic, call } from "./native.js";
import { icon } from "./icons.js";
import { esc, sheet, toast } from "./ui.js";
import { forPath as snippetsFor } from "./snippets.js";
import { t } from "./i18n.js";

const KEYS = [
  { label: "⇥", cmd: "tab", title: "Tab" },
  { icon: "zap", special: "snippets", title: "Snippets" },
  { icon: "mic", special: "voice", title: "Voz" },
  { icon: "left", cmd: "left", repeat: true },
  { icon: "down", cmd: "down", repeat: true },
  { icon: "up", cmd: "up", repeat: true },
  { icon: "right", cmd: "right", repeat: true },
  { pair: ["{", "}"] }, { pair: ["(", ")"] }, { pair: ["[", "]"] },
  { text: ";" }, { text: "=" }, { pair: ['"', '"'] }, { pair: ["'", "'"] }, { pair: ["`", "`"] },
  { text: "<" }, { text: ">" }, { text: "/" }, { text: ":" }, { text: "." }, { text: "," },
  { text: "-" }, { text: "_" }, { text: "+" }, { text: "*" }, { text: "!" }, { text: "&" }, { text: "|" },
  { text: "?" }, { text: "#" }, { text: "$" }, { text: "%" }, { text: "\\" }, { text: "@" }, { text: "~" }, { text: "^" },
  { sep: true },
  { icon: "undo", cmd: "undo", title: "Deshacer" },
  { icon: "redo", cmd: "redo", title: "Rehacer" },
  { label: "⇤", cmd: "indentLess", title: "Quitar sangría" },
  { label: "//", cmd: "toggleComment", title: "Comentar" },
  { icon: "select", cmd: "selectLine", title: "Seleccionar línea" },
  { label: "⤒", cmd: "home", title: "Inicio de línea" },
  { label: "⤓", cmd: "end", title: "Fin de línea" },
  { icon: "copy", cmd: "copyLineDown", title: "Duplicar línea" },
  { icon: "search", cmd: "find", title: "Buscar en archivo" },
  { icon: "keyboard-off", special: "hide", title: "Ocultar teclado" }
];

// Acciones cuando hay texto seleccionado (sustituyen a la fila de teclas).
const SEL = [
  { icon: "copy", special: "copy", label: "Copiar" },
  { icon: "scissors", special: "cut", label: "Cortar" },
  { icon: "paste", special: "paste", label: "Pegar" },
  { icon: "sparkles", special: "ai", label: "IA" },
  { icon: "select", cmd: "selectNext", label: "Siguiente" },
  { icon: "braces", special: "wrap", label: "Envolver" },
  { icon: "type", special: "case", label: "Aa" },
  { icon: "sort", special: "lines", label: "Líneas" },
  { label: "//", cmd: "toggleComment", text2: "Comentar" },
  { icon: "indent", cmd: "indentMore", label: "Sangrar" },
  { icon: "trash", special: "del", label: "Borrar" },
  { icon: "keyboard-off", special: "hide", label: "Ocultar" }
];
const ALL = [...KEYS, ...SEL];

function keyHtml(k, i) {
  if (k.sep) return `<span class="kb-sep"></span>`;
  const face = k.icon ? icon(k.icon, 17) : esc(k.label || k.text || (k.pair ? k.pair[0] + k.pair[1] : ""));
  return `<button class="kb-key ${k.text || k.pair ? "sym" : ""}" data-i="${i}" title="${esc(k.title || k.text || (k.pair ? k.pair.join("") : ""))}" tabindex="-1">${face}</button>`;
}

function selHtml(k, i) {
  // Las teclas no pasan por la traducción automática (llevan símbolos): se traducen aquí.
  const face = k.icon ? icon(k.icon, 15) : `<b class="mono">${esc(k.label)}</b>`;
  const text = k.icon ? k.label : k.text2;
  const title = k.label === "Aa" ? "Aa" : t(k.label || k.text2 || "");
  return `<button class="kb-key kb-act" data-i="${i}" title="${esc(title)}" aria-label="${esc(t(k.text2 || k.label || ""))}" tabindex="-1">${face}${text && text !== "Aa" ? `<span>${esc(t(text))}</span>` : ""}</button>`;
}

async function special(k) {
  const sel = editor.selection();
  switch (k.special) {
    case "voice": document.dispatchEvent(new CustomEvent("aurelius:voice")); return;
    case "hide": editor.blur(); return;
    case "copy": await call("clipboard.set", { text: sel }); toast(t("Copiado"), { ms: 900 }); return;
    case "cut": await call("clipboard.set", { text: sel }); editor.deleteSelection(); return;
    case "paste": { const text = await call("clipboard.get").catch(() => ""); if (text) editor.insert(text); return; }
    case "case": editor.transformSelection((x) => (x === x.toUpperCase() ? x.toLowerCase() : x.toUpperCase())); return;
    case "del": editor.deleteSelection(); return;
    case "wrap": {
      const pair = await sheet({
        title: t("Envolver selección"),
        items: [["( )", "(", ")"], ["[ ]", "[", "]"], ["{ }", "{", "}"], ['" "', '"', '"'], ["' '", "'", "'"], ["` `", "`", "`"], ["<div>", "<div>", "</div>"], ["<span>", "<span>", "</span>"], ["/* */", "/* ", " */"]]
          .map(([label, a, b]) => ({ label, raw: true, value: [a, b], icon: "braces" }))
      });
      if (pair) editor.wrapSelection(pair[0], pair[1]);
      return;
    }
    case "ai": document.dispatchEvent(new CustomEvent("aurelius:ai-selection")); return;
    case "lines": document.dispatchEvent(new CustomEvent("aurelius:lines")); return;
    case "snippets": {
      const list = snippetsFor(editor.active());
      const choice = await sheet({
        title: t("Snippets"),
        items: [
          ...list.map((sn) => ({ label: `${sn.prefix} — ${t(sn.name)}`, raw: true, value: sn, icon: "zap" })),
          ...(list.length ? ["-"] : []),
          { label: t("Mis snippets…"), value: "manage", icon: "settings" }
        ]
      });
      if (choice === "manage") document.dispatchEvent(new CustomEvent("aurelius:tool", { detail: { id: "snippets" } }));
      else if (choice) editor.insertSnippet(choice.body);
      return;
    }
    default: return;
  }
}

export function init(el) {
  el.innerHTML = `<div class="kb-scroll kb-keys">${KEYS.map(keyHtml).join("")}</div>
    <div class="kb-scroll kb-sel">${SEL.map((k, j) => selHtml(k, KEYS.length + j)).join("")}</div>`;

  let repeatTimer = 0;
  let repeatDelay = 0;
  const stop = () => { clearTimeout(repeatDelay); clearInterval(repeatTimer); };

  const fire = (k) => {
    if (k.special) { special(k); return; }
    if (k.cmd) editor.run(k.cmd);
    else if (k.pair) editor.insertPair(k.pair[0], k.pair[1]);
    else if (k.text) editor.insert(k.text);
  };

  // pointerdown + preventDefault: el editor conserva el foco y el teclado no se cierra.
  // Las teclas normales se disparan al soltar (si se desplaza la barra, llega pointercancel);
  // las flechas se disparan al pulsar y se repiten mientras se mantienen.
  let pressed = null;
  el.addEventListener("pointerdown", (e) => {
    const b = e.target.closest(".kb-key");
    if (!b) return;
    e.preventDefault();
    const k = ALL[Number(b.dataset.i)];
    pressed = { b, k };
    b.classList.add("down");
    if (k.repeat) {
      if (settings.haptics) haptic();
      fire(k);
      repeatDelay = setTimeout(() => { repeatTimer = setInterval(() => fire(k), 55); }, 380);
    }
  });
  const release = (e, commit) => {
    stop();
    for (const d of el.querySelectorAll(".kb-key.down")) d.classList.remove("down");
    const p = pressed;
    pressed = null;
    if (!commit || !p || p.k.repeat) return;
    if (e.target.closest?.(".kb-key") !== p.b) return;
    if (settings.haptics) haptic();
    fire(p.k);
  };
  el.addEventListener("pointerup", (e) => release(e, true));
  el.addEventListener("pointercancel", (e) => release(e, false));
  el.addEventListener("contextmenu", (e) => e.preventDefault());
  // Al desplazar la barra horizontalmente no se repite la tecla.
  for (const sc of el.querySelectorAll(".kb-scroll")) sc.addEventListener("scroll", stop, { passive: true });
}
