// Terminal: /system/bin/sh persistente. Sin PTY: los programas interactivos no funcionan,
// pero comandos, scripts y herramientas del sistema (ls, cat, grep, sed, toybox…) sí.
import { call, on, isNative } from "./native.js";
import { session } from "./store.js";
import { icon } from "./icons.js";
import { t } from "./i18n.js";
import { $, esc, toast } from "./ui.js";

const MARK = "\u001e";
const MAX_OUTPUT = 400_000;
let root, out, input, promptEl;
let shellId = "";
let cwd = "";
let home = "";
let running = false;
let carry = "";
let renderQueued = false;
const hist = JSON.parse(localStorage.getItem("aurelius.mobile.termhist") || "[]");
let histIdx = -1;

const QUICK = ["ls -la", "pwd", "clear", "cat ", "grep -rn \"\" .", "find . -name \"*.js\"", "du -sh *", "env", "uname -a", "toybox"];

export function init(el) {
  root = el;
  root.innerHTML = `
    <div class="term-out" tabindex="-1"><pre></pre></div>
    <div class="term-quick">${QUICK.map((q) => `<button class="chip mono" data-q="${esc(q)}">${esc(q.trim())}</button>`).join("")}</div>
    <form class="term-bar">
      <span class="term-prompt">$</span>
      <input class="term-input mono" type="text" enterkeyhint="send" autocapitalize="off" autocorrect="off" autocomplete="off" spellcheck="false" placeholder="Escribe un comando…" />
      <button type="button" class="icon-btn" data-act="hist-up" title="Anterior">${icon("up")}</button>
      <button type="button" class="icon-btn" data-act="stop" title="Detener (reinicia la sesión)">${icon("circle-stop")}</button>
      <button type="submit" class="icon-btn accent" title="Ejecutar">${icon("enter")}</button>
    </form>`;
  out = $(".term-out pre", root);
  input = $(".term-input", root);
  promptEl = $(".term-prompt", root);

  on("shell", (ev) => {
    if (ev.id !== shellId) return;
    if (ev.type === "data") ingest(ev.data);
    else if (ev.type === "exit") {
      append(`\n[${t("sesión terminada ({0})", ev.code)}]\n`, "sys");
      shellId = "";
      running = false;
      updatePrompt();
    }
  });

  $(".term-bar", root).addEventListener("submit", (e) => {
    e.preventDefault();
    const cmd = input.value;
    input.value = "";
    exec(cmd);
  });
  input.addEventListener("keydown", (e) => {
    if (e.key === "ArrowUp") { e.preventDefault(); histStep(1); }
    else if (e.key === "ArrowDown") { e.preventDefault(); histStep(-1); }
    else if (e.key === "c" && e.ctrlKey) { e.preventDefault(); restart(); }
  });
  root.addEventListener("click", (e) => {
    const q = e.target.closest("[data-q]");
    if (q) {
      const v = q.dataset.q;
      if (v.endsWith(" ") || v.includes('""')) {
        input.value = v;
        input.focus();
        const at = v.indexOf('""');
        if (at >= 0) input.setSelectionRange(at + 1, at + 1);
      } else exec(v);
      return;
    }
    const act = e.target.closest("[data-act]")?.dataset.act;
    if (act === "hist-up") { histStep(1); input.focus(); }
    if (act === "stop") restart();
  });
}

function histStep(dir) {
  if (!hist.length) return;
  histIdx = Math.max(-1, Math.min(hist.length - 1, histIdx + dir));
  input.value = histIdx >= 0 ? hist[histIdx] : "";
  requestAnimationFrame(() => input.setSelectionRange(input.value.length, input.value.length));
}

async function ensureShell() {
  if (shellId) return;
  shellId = `sh${Date.now().toString(36)}`;
  const start = session.project || "";
  try {
    const res = await call("shell.open", { id: shellId, cwd: start });
    home = res?.home || "";
    cwd = start;
    // Colores en ls cuando toybox lo admite (sin PTY, "auto" nunca colorea).
    call("shell.write", { id: shellId, data: "ls --color=always / >/dev/null 2>&1 && alias ls='ls --color=always'\n" }).catch(() => {});
    if (!out.childNodes.length) {
      append(isNative
        ? `${t("Aurelius · shell de Android (sin PTY). Carpeta: {0}", start || "workspace")}\n${t("Los comandos interactivos (vi, top…) no están disponibles.")}\n\n`
        : "", "sys");
    }
    updatePrompt();
  } catch (err) {
    shellId = "";
    append(`${t("No se pudo abrir la shell: {0}", err.message)}\n`, "err");
  }
}

export async function open() {
  await ensureShell();
  setTimeout(() => scrollEnd(), 30);
}

export function focusInput() {
  input?.focus();
}

export async function exec(cmd) {
  if (cmd.trim() === "clear") {
    out.textContent = "";
    total = 0;
    sgr = { fg: "", bold: false, dim: false };
    return;
  }
  await ensureShell();
  if (cmd.trim()) {
    if (hist[0] !== cmd) hist.unshift(cmd);
    hist.length = Math.min(hist.length, 200);
    try { localStorage.setItem("aurelius.mobile.termhist", JSON.stringify(hist)); } catch { /* sin espacio */ }
  }
  histIdx = -1;
  append(`${promptLabel()} ${cmd}\n`, "cmd");
  running = true;
  updatePrompt();
  const wrapped = `${cmd}\nprintf '\\n${MARK}%s|%s${MARK}\\n' "$?" "$PWD"\n`;
  try {
    await call("shell.write", { id: shellId, data: wrapped });
  } catch (err) {
    append(`${err.message}\n`, "err");
    shellId = "";
    running = false;
    updatePrompt();
  }
}

/** Ejecuta un comando en una carpeta concreta (p. ej. "sh script.sh"). */
export async function runIn(dir, cmd) {
  await ensureShell();
  const q = (s) => `'${String(s).replace(/'/g, "'\\''")}'`;
  await exec(`cd ${q(home ? `${home}/${dir}` : dir)} && ${cmd}`);
}

async function restart() {
  if (shellId) await call("shell.kill", { id: shellId }).catch(() => {});
  shellId = "";
  running = false;
  append(`^C — ${t("sesión reiniciada")}\n`, "sys");
  await ensureShell();
}

function ingest(data) {
  data = carry + data;
  carry = "";
  // Un marcador puede llegar partido entre dos bloques.
  const lastMark = data.lastIndexOf(MARK);
  const opens = (data.match(new RegExp(MARK, "g")) || []).length;
  if (opens % 2 === 1 && lastMark >= 0) {
    carry = data.slice(lastMark);
    data = data.slice(0, lastMark);
  }
  const re = new RegExp(`\\n?${MARK}(-?\\d+)\\|([^${MARK}]*)${MARK}\\n?`, "g");
  let last = 0;
  let m;
  while ((m = re.exec(data))) {
    append(clean(data.slice(last, m.index)));
    const code = Number(m[1]);
    const dir = m[2];
    if (home && dir.startsWith(home)) cwd = dir.slice(home.length).replace(/^\//, "");
    else cwd = dir;
    if (code !== 0) append(`[${t("código {0}", code)}]\n`, "err");
    running = false;
    updatePrompt();
    last = re.lastIndex;
  }
  append(clean(data.slice(last)));
}

function clean(text) {
  // Conserva los colores (SGR); quita el resto de secuencias de control de cursor/ventana.
  return text
    .replace(/\u001b\][^\u0007]*(\u0007|\u001b\\)/g, "")
    .replace(/\u001b\[[0-9;?]*[ -\/]*[@-ln-~]/g, "")
    .replace(/\r(?!\n)/g, "");
}

/* Salida incremental: solo se añaden nodos nuevos (sin repintar todo el historial). */
const pendingOut = [];
let total = 0;
let sgr = { fg: "", bold: false, dim: false };

function append(text, kind = "") {
  if (!text) return;
  pendingOut.push([text, kind]);
  if (!renderQueued) {
    renderQueued = true;
    requestAnimationFrame(render);
  }
}

const ANSI = ["black", "red", "green", "yellow", "blue", "magenta", "cyan", "white"];

function ansiFragment(text, frag) {
  const re = /\u001b\[([0-9;]*)m/g;
  let last = 0, m;
  const push = (chunk) => {
    if (!chunk) return;
    if (!sgr.fg && !sgr.bold && !sgr.dim) { frag.append(chunk); return; }
    const span = document.createElement("span");
    span.className = [sgr.fg && `a-${sgr.fg}`, sgr.bold && "a-bold", sgr.dim && "a-dim"].filter(Boolean).join(" ");
    span.textContent = chunk;
    frag.append(span);
  };
  while ((m = re.exec(text))) {
    push(text.slice(last, m.index));
    last = re.lastIndex;
    const codes = m[1] === "" ? [0] : m[1].split(";").map(Number);
    for (let i = 0; i < codes.length; i++) {
      const c = codes[i];
      if (c === 0) sgr = { fg: "", bold: false, dim: false };
      else if (c === 1) sgr.bold = true;
      else if (c === 2) sgr.dim = true;
      else if (c === 22) { sgr.bold = false; sgr.dim = false; }
      else if (c >= 30 && c <= 37) sgr.fg = ANSI[c - 30];
      else if (c >= 90 && c <= 97) sgr.fg = `br-${ANSI[c - 90]}`;
      else if (c === 39) sgr.fg = "";
      else if (c === 38 || c === 48) i += codes[i + 1] === 5 ? 2 : 4; // 256/RGB: se ignora el color exacto
    }
  }
  push(text.slice(last));
}

function render() {
  renderQueued = false;
  if (!pendingOut.length) return;
  const box = out.parentElement;
  const atEnd = box.scrollHeight - box.scrollTop - box.clientHeight < 60;
  const frag = document.createDocumentFragment();
  for (const [text, kind] of pendingOut.splice(0)) {
    total += text.length;
    if (kind) {
      const span = document.createElement("span");
      span.className = `t-${kind}`;
      span.textContent = text.replace(/\u001b\[[0-9;]*m/g, "");
      frag.append(span);
    } else {
      ansiFragment(text, frag);
    }
  }
  out.append(frag);
  while (total > MAX_OUTPUT && out.firstChild) {
    total -= out.firstChild.textContent.length;
    out.firstChild.remove();
  }
  if (atEnd) scrollEnd();
}

function scrollEnd() {
  const box = out?.parentElement;
  if (box) box.scrollTop = box.scrollHeight;
}

function promptLabel() {
  const short = cwd ? cwd.split("/").slice(-2).join("/") : "~";
  return `${short} $`;
}

function updatePrompt() {
  if (!promptEl) return;
  promptEl.textContent = running ? "…" : promptLabel();
  promptEl.classList.toggle("busy", running);
}

export function cwdPath() {
  return cwd;
}

export function notifyProjectChanged() {
  if (shellId && session.project) exec(`cd "$HOME/${session.project.replace(/"/g, '\\"')}"`).catch(() => toast("No se pudo cambiar de carpeta"));
}
