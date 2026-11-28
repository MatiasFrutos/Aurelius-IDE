// Barra de teclas extra sobre el teclado: tabulador, flechas y símbolos de código.
import * as editor from "./editor.js";
import { settings } from "./store.js";
import { haptic } from "./native.js";
import { icon } from "./icons.js";
import { esc } from "./ui.js";

const KEYS = [
  { label: "⇥", cmd: "tab", title: "Tab" },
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

export function init(el) {
  el.innerHTML = `<div class="kb-scroll">${KEYS.map((k, i) => k.sep
    ? `<span class="kb-sep"></span>`
    : `<button class="kb-key ${k.text || k.pair ? "sym" : ""}" data-i="${i}" title="${esc(k.title || k.text || (k.pair ? k.pair.join("") : ""))}" tabindex="-1">${k.icon ? icon(k.icon, 17) : esc(k.label || k.text || (k.pair ? k.pair[0] + k.pair[1] : ""))}</button>`).join("")}</div>`;

  let repeatTimer = 0;
  let repeatDelay = 0;
  const stop = () => { clearTimeout(repeatDelay); clearInterval(repeatTimer); };

  const fire = (k) => {
    if (k.special === "hide") { editor.blur(); return; }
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
    const k = KEYS[Number(b.dataset.i)];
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
  el.querySelector(".kb-scroll").addEventListener("scroll", stop, { passive: true });
}
