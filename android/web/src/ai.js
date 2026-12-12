// Asistente de IA con streaming. Las peticiones salen por el HTTP nativo (sin CORS),
// así funciona también Ollama en la red local. Las claves quedan solo en el teléfono.
import { httpStream, call } from "./native.js";
import { session } from "./store.js";
import * as editor from "./editor.js";
import { render as renderMd } from "./markdown.js";
import { showDiff } from "./diff.js";
import { listen } from "./voice.js";
import { REPORT_EMAIL } from "./config.js";
import { t, info as langInfo } from "./i18n.js";
import { icon } from "./icons.js";
import { $, esc, toast, sheet, dialog, prompt, confirm, basename, joinPath, timeAgo } from "./ui.js";

const CONFIG_KEY = "aurelius.mobile.ai.v1";
const CHATS_KEY = "aurelius.mobile.chats.v1";

export const PROVIDERS = {
  anthropic: { label: "Claude (Anthropic)", protocol: "anthropic", baseUrl: "https://api.anthropic.com", model: "claude-opus-5-5", key: true },
  openai: { label: "OpenAI", protocol: "openai", baseUrl: "https://api.openai.com/v1", model: "gpt-5-mini", key: true },
  openrouter: { label: "OpenRouter", protocol: "openai", baseUrl: "https://openrouter.ai/api/v1", model: "openai/gpt-5-mini", key: true },
  gemini: { label: "Google Gemini", protocol: "openai", baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai", model: "gemini-2.5-flash", key: true },
  ollama: { label: "Ollama (red local)", protocol: "openai", baseUrl: "http://192.168.1.100:11434/v1", model: "llama3.2", key: false },
  custom: { label: "Compatible con OpenAI", protocol: "openai", baseUrl: "", model: "", key: true }
};

// Modelos de Anthropic que admiten el respaldo automático del servidor ante un rechazo.
const FALLBACK_MODELS = new Set(["claude-opus-5-5", "claude-sonnet-5-5", "claude-fable-5-2", "claude-fable-5-1", "claude-opus-5"]);

const SKILLS = [
  { id: "explain", label: "Explicar", icon: "book", prompt: "Explica este código paso a paso: propósito, flujo y puntos delicados.", ctx: true },
  { id: "review", label: "Revisar", icon: "scan", prompt: "Revisa este código como un senior: bugs, riesgos y mejoras, ordenados por severidad, con el arreglo propuesto.", ctx: true },
  { id: "fix", label: "Corregir", icon: "bug", prompt: "Encuentra y corrige los errores de este código. Devuelve el código corregido completo y una lista breve de cambios.", ctx: true },
  { id: "refactor", label: "Refactorizar", icon: "wand", prompt: "Refactoriza este código para que sea más legible y mantenible sin cambiar su comportamiento. Devuelve el código completo.", ctx: true },
  { id: "tests", label: "Tests", icon: "flask", prompt: "Escribe tests unitarios para este código (caso feliz, bordes y errores) con el framework más adecuado.", ctx: true },
  { id: "docs", label: "Documentar", icon: "file-text", prompt: "Documenta este código con comentarios idiomáticos (JSDoc, docstrings…) sin cambiar la lógica. Devuelve el archivo completo.", ctx: true }
];

const SYSTEM_SRC = [
  "Eres Aurelius AI, el asistente de programación integrado en Aurelius IDE para Android.",
  "Responde en el idioma del usuario (por defecto, {0}), de forma clara y concisa: la pantalla es pequeña.",
  "Cuando propongas código, entrégalo completo y listo para usar, en bloques con el lenguaje indicado.",
  "Si te pasan un archivo o una selección, céntrate en ese contexto."
];
const systemPrompt = () => SYSTEM_SRC.map((l) => t(l, langInfo().name)).join(" ");

function load(key, fallback) {
  try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; }
}
function store(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* sin espacio */ }
}

const config = load(CONFIG_KEY, { provider: "anthropic", providers: {} });
let chats = load(CHATS_KEY, []);
let chat = null;
let streaming = null;
let root, msgsEl, inputEl, sendBtn, ctxFile = true, ctxSel = true;

function pconf(id = config.provider) {
  const base = PROVIDERS[id];
  const saved = config.providers[id] || {};
  return { ...base, ...saved, baseUrl: saved.baseUrl || base.baseUrl, model: saved.model || base.model, apiKey: saved.apiKey || "" };
}

export function init(el) {
  root = el;
  root.innerHTML = `
    <div class="ai-head">
      <button class="ai-provider" data-act="provider">${icon("bot", 17)}<span class="ai-provider-label"></span>${icon("updown", 14)}</button>
      <button class="icon-btn" data-act="orch" title="Orquestador">${icon("workflow")}</button>
      <button class="icon-btn" data-act="history" title="Historial">${icon("history")}</button>
      <button class="icon-btn" data-act="new" title="Nueva conversación">${icon("new-chat")}</button>
    </div>
    <div class="ai-msgs"></div>
    <div class="ai-dock">
      <div class="ai-skills">${SKILLS.map((s) => `<button class="chip" data-skill="${s.id}">${icon(s.icon, 14)}${esc(s.label)}</button>`).join("")}</div>
      <div class="ai-ctx">
        <button class="ctx-chip on" data-ctx="file">${icon("file", 13)}<span class="ctx-file-label">Archivo actual</span></button>
        <button class="ctx-chip on" data-ctx="sel">${icon("select", 13)}Selección</button>
      </div>
      <form class="ai-form">
        <button class="ai-mic" type="button" data-act="mic" aria-label="Dictar">${icon("mic", 18)}</button>
        <textarea class="ai-input" rows="1" placeholder="Pregunta o pide un cambio…" enterkeyhint="enter" spellcheck="true"></textarea>
        <button class="ai-send" type="submit" aria-label="Enviar">${icon("send", 19)}</button>
      </form>
    </div>`;
  msgsEl = $(".ai-msgs", root);
  inputEl = $(".ai-input", root);
  sendBtn = $(".ai-send", root);

  inputEl.addEventListener("input", autosize);
  inputEl.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); submit(); }
  });
  $(".ai-form", root).addEventListener("submit", (e) => { e.preventDefault(); submit(); });
  root.addEventListener("click", onClick);
  chat = chats[0] || null;
  updateProviderLabel();
  renderChat();
  editor.events.addEventListener("active", updateCtxLabel);
  updateCtxLabel();
}

function autosize() {
  inputEl.style.height = "auto";
  inputEl.style.height = `${Math.min(inputEl.scrollHeight, 160)}px`;
}

function updateProviderLabel() {
  const p = pconf();
  $(".ai-provider-label", root).textContent = `${p.label.split(" (")[0]} · ${p.model || "sin modelo"}`;
}

function updateCtxLabel() {
  const path = editor.active();
  $(".ctx-file-label", root).textContent = path ? basename(path) : "Archivo actual";
}

async function onClick(e) {
  const act = e.target.closest("[data-act]")?.dataset.act;
  if (act === "provider") return providerMenu();
  if (act === "history") return historyMenu();
  if (act === "orch") { document.dispatchEvent(new CustomEvent("aurelius:orch")); return; }
  if (act === "mic") {
    const text = await listen({ prompt: t("Haz tu pregunta") }).catch((err) => { toast(err.message, { kind: "error" }); return null; });
    if (text) { inputEl.value = inputEl.value ? `${inputEl.value.trimEnd()} ${text}` : text; autosize(); inputEl.focus(); }
    return;
  }
  if (act === "new") { chat = null; renderChat(); inputEl.focus(); return; }
  const skill = e.target.closest("[data-skill]");
  if (skill) {
    const s = SKILLS.find((x) => x.id === skill.dataset.skill);
    if (!editor.active()) return toast("Abre un archivo primero");
    return send(t(s.prompt), { forceContext: true, label: t(s.label) });
  }
  const ctx = e.target.closest("[data-ctx]");
  if (ctx) {
    if (ctx.dataset.ctx === "file") ctxFile = !ctxFile;
    else ctxSel = !ctxSel;
    ctx.classList.toggle("on");
    return;
  }
  const msgAct = e.target.closest("[data-msg-act]");
  if (msgAct) return messageAction(msgAct.dataset.msgAct, Number(msgAct.dataset.i));
  const link = e.target.closest("[data-href]");
  if (link) { e.preventDefault(); return call("app.open", { url: link.dataset.href }); }
  const codeAct = e.target.closest("[data-code-act]");
  if (codeAct) return codeAction(codeAct.dataset.codeAct, Number(codeAct.closest("[data-block]").dataset.block));
  const quick = e.target.closest("[data-example]");
  if (quick) { inputEl.value = quick.dataset.example; autosize(); inputEl.focus(); }
  const retry = e.target.closest("[data-retry]");
  if (retry) return regenerate();
}

/* ------------------------------------------------------------------ */
/* Configuración de proveedor                                          */
/* ------------------------------------------------------------------ */

export async function providerMenu() {
  const choice = await sheet({
    title: "Proveedor de IA",
    items: [
      ...Object.entries(PROVIDERS).map(([id, p]) => ({
        label: p.label, value: id, icon: id === "ollama" ? "zap" : "bot", active: id === config.provider,
        hint: pconf(id).model + (p.key && !pconf(id).apiKey ? " · sin clave" : "")
      })),
      "-",
      { label: "Configurar el proveedor actual", value: "__edit", icon: "settings" }
    ]
  });
  if (!choice) return;
  if (choice === "__edit") return editProvider(config.provider);
  config.provider = choice;
  store(CONFIG_KEY, config);
  updateProviderLabel();
  const p = pconf(choice);
  if ((p.key && !p.apiKey) || !p.baseUrl || !p.model) return editProvider(choice);
}

export async function editProvider(id = config.provider, { activate = true } = {}) {
  const p = pconf(id);
  const fields = [
    { name: "model", label: "Modelo", value: p.model, placeholder: PROVIDERS[id].model || "nombre-del-modelo" },
    { name: "baseUrl", label: "URL base", value: p.baseUrl, placeholder: "https://…", help: id === "ollama" ? "IP de tu PC con Ollama (OLLAMA_HOST=0.0.0.0). Ej.: http://192.168.1.50:11434/v1" : "" }
  ];
  if (PROVIDERS[id].key) fields.unshift({ name: "apiKey", label: "Clave de API", type: "password", value: p.apiKey, placeholder: "Se guarda solo en este dispositivo" });
  const res = await dialog({ title: PROVIDERS[id].label, fields, ok: "Guardar" });
  if (!res) return false;
  config.providers[id] = { ...config.providers[id], ...res };
  if (activate) config.provider = id;
  store(CONFIG_KEY, config);
  updateProviderLabel();
  toast("Proveedor guardado");
  return true;
}

/* ------------------------------------------------------------------ */
/* Conversaciones                                                      */
/* ------------------------------------------------------------------ */

function persist() {
  if (chat && !chats.includes(chat)) chats.unshift(chat);
  chats.sort((a, b) => b.updated - a.updated);
  chats = chats.slice(0, 40);
  store(CHATS_KEY, chats);
}

async function historyMenu() {
  if (!chats.length) return toast("Todavía no hay conversaciones");
  const choice = await sheet({
    title: "Conversaciones",
    items: [
      ...chats.map((c) => ({ label: c.title, raw: true, value: c.id, hint: timeAgo(c.updated), icon: "quote", active: c === chat })),
      "-",
      { label: "Borrar todas", value: "__clear", icon: "trash", danger: true }
    ]
  });
  if (!choice) return;
  if (choice === "__clear") {
    if (!await confirm("Borrar conversaciones", "Se eliminará todo el historial del asistente.", { ok: "Borrar", danger: true })) return;
    chats = [];
    chat = null;
    store(CHATS_KEY, chats);
    return renderChat();
  }
  chat = chats.find((c) => c.id === choice) || null;
  renderChat();
}

function renderChat() {
  if (!chat || !chat.messages.length) {
    msgsEl.innerHTML = `
      <div class="ai-empty">
        <div class="ai-logo">${icon("sparkles", 28)}</div>
        <h3>Aurelius AI</h3>
        <p>Pregunta sobre tu código, pide cambios o usa una acción rápida. El archivo abierto se envía como contexto.</p>
        <div class="ai-examples">
          ${["¿Qué hace este archivo?", "Añade validación de errores", "Conviértelo a async/await", "Crea un README para el proyecto"].map((q) => t(q)).map((q) => `<button class="chip" data-example="${esc(q)}">${esc(q)}</button>`).join("")}
        </div>
      </div>`;
    return;
  }
  let offset = 0;
  msgsEl.innerHTML = chat.messages.map((m, i) => {
    const html = messageHtml(m, i, offset);
    offset += m.role === "assistant" ? renderMd(m.content).blocks.length : 0;
    return html;
  }).join("");
  decorateBlocks();
  msgsEl.scrollTop = msgsEl.scrollHeight;
}

function messageHtml(m, i, offset) {
  if (m.role === "user") {
    return `<div class="msg user"><div class="bubble">${esc(m.display || m.content)}${m.ctxLabel ? `<span class="msg-ctx">${icon("file", 12)}${esc(m.ctxLabel)}</span>` : ""}</div></div>`;
  }
  if (m.reported) {
    return `<div class="msg assistant" data-i="${i}"><div class="msg-note reported">${icon("info", 14)} Respuesta ocultada (reportada: ${esc(m.reported)}).</div></div>`;
  }
  const { html } = renderMd(m.content, { blockOffset: offset });
  const done = m.content && !m.error && !(streaming && i === chat.messages.length - 1);
  return `<div class="msg assistant" data-i="${i}"><div class="md">${html || (m.error ? "" : '<span class="typing"><i></i><i></i><i></i></span>')}</div>
    ${m.error ? `<div class="msg-error">${icon("info", 14)} ${esc(m.error)} <button class="btn small ghost" data-retry>Reintentar</button></div>` : ""}
    ${m.note ? `<div class="msg-note">${esc(m.note)}</div>` : ""}
    ${done ? `<div class="msg-actions"><button data-msg-act="copy" data-i="${i}">${icon("copy", 13)}Copiar</button><button data-msg-act="report" data-i="${i}">${icon("info", 13)}Reportar</button></div>` : ""}</div>`;
}

async function messageAction(act, i) {
  const m = chat?.messages[i];
  if (!m) return;
  if (act === "copy") {
    await call("clipboard.set", { text: m.content });
    return toast("Respuesta copiada");
  }
  if (act === "report") {
    const reason = await sheet({
      title: "Reportar respuesta",
      subtitle: "Se ocultará en este dispositivo",
      items: ["Ofensiva o inapropiada", "Peligrosa o dañina", "Información falsa", "Otro motivo"].map((r) => ({ label: r, value: r, icon: "info" }))
    });
    if (!reason) return;
    m.reported = reason;
    persist();
    renderChat();
    toast("Gracias. La respuesta se ocultó.");
    if (REPORT_EMAIL) {
      const body = `Motivo: ${reason}\nProveedor: ${providerSummary()}\n\n${m.content.slice(0, 1500)}`;
      call("app.open", { url: `mailto:${REPORT_EMAIL}?subject=${encodeURIComponent("Reporte de respuesta de IA · Aurelius IDE")}&body=${encodeURIComponent(body)}` });
    }
  }
}

function allBlocks() {
  const out = [];
  for (const m of chat?.messages || []) if (m.role === "assistant") out.push(...renderMd(m.content).blocks);
  return out;
}

function decorateBlocks() {
  for (const el of msgsEl.querySelectorAll(".md-code-actions")) {
    if (el.childElementCount) continue;
    el.innerHTML = `
      <button data-code-act="copy">${icon("copy", 14)}Copiar</button>
      <button data-code-act="insert">${icon("enter", 14)}Insertar</button>
      <button data-code-act="replace">${icon("replace", 14)}Aplicar</button>
      <button data-code-act="new">${icon("file-plus", 14)}Archivo</button>`;
  }
}

async function codeAction(act, index) {
  const block = allBlocks()[index];
  if (!block) return;
  const code = block.code;
  if (act === "copy") {
    await call("clipboard.set", { text: code });
    return toast("Código copiado");
  }
  if (act === "new") {
    const ext = { javascript: "js", js: "js", typescript: "ts", ts: "ts", python: "py", py: "py", html: "html", css: "css", json: "json", bash: "sh", sh: "sh", shell: "sh", rust: "rs", go: "go", java: "java", kotlin: "kt", sql: "sql", markdown: "md", md: "md", yaml: "yml", php: "php", jsx: "jsx", tsx: "tsx" }[block.lang.toLowerCase()] || "txt";
    if (!session.project) return toast("Abre un proyecto primero");
    const name = await prompt("Guardar como archivo nuevo", `nuevo.${ext}`);
    if (!name) return;
    const path = joinPath(session.project, name);
    await editor.createAndOpen(path, code);
    document.dispatchEvent(new CustomEvent("aurelius:file-created", { detail: { path } }));
    return toast(`Creado ${name}`);
  }
  if (!editor.active()) return toast("Abre un archivo primero");
  if (act === "insert") {
    editor.insertCode(code);
    document.dispatchEvent(new CustomEvent("aurelius:show-editor"));
    return toast("Insertado en el cursor");
  }
  if (act === "replace") {
    if (editor.selection()) {
      editor.insertCode(code, { select: true });
      document.dispatchEvent(new CustomEvent("aurelius:show-editor"));
      return toast("Selección reemplazada · deshacer con ↶");
    }
    const path = editor.active();
    const current = editor.textOf(path) ?? "";
    const ok = await showDiff({ title: "Aplicar al archivo", subtitle: `${basename(path)} · revisa los cambios`, path, original: current, modified: code.endsWith("\n") || !current.endsWith("\n") ? code : `${code}\n`, accept: "Aplicar" });
    if (ok === null) return toast("El archivo ya tiene ese contenido");
    if (!ok) return;
    editor.applyText(path, code.endsWith("\n") || !current.endsWith("\n") ? code : `${code}\n`);
    document.dispatchEvent(new CustomEvent("aurelius:show-editor"));
    toast("Archivo actualizado · deshacer con ↶");
  }
}

/* ------------------------------------------------------------------ */
/* Envío y streaming                                                   */
/* ------------------------------------------------------------------ */

function submit() {
  if (streaming) return stop();
  const text = inputEl.value.trim();
  if (!text) return;
  inputEl.value = "";
  autosize();
  send(text);
}

function buildContext(force) {
  const path = editor.active();
  if (!path) return null;
  const sel = editor.selection();
  const lang = editor.languageName(path);
  const fence = (s) => "```" + lang.toLowerCase().replace(/[^a-z0-9+#-]/g, "") + "\n" + s + "\n```";
  if (sel && (ctxSel || force)) {
    return { label: `selección de ${basename(path)}`, text: `Selección de \`${path}\` (${lang}):\n${fence(sel.slice(0, 60000))}` };
  }
  if (ctxFile || force) {
    const text = editor.textOf(path) || "";
    const cut = text.length > 80000 ? `${text.slice(0, 80000)}\n… (recortado)` : text;
    return { label: basename(path), text: `Archivo actual \`${path}\` (${lang}):\n${fence(cut)}` };
  }
  return null;
}

async function send(text, { forceContext = false, label } = {}) {
  const p = pconf();
  if (p.key && !p.apiKey) { toast("Configura la clave de API"); return editProvider(); }
  if (!p.baseUrl || !p.model) { toast("Configura el proveedor"); return editProvider(); }
  if (!chat) chat = { id: `c${Date.now().toString(36)}`, title: (label || text).slice(0, 60), messages: [], updated: Date.now() };
  const ctx = buildContext(forceContext);
  chat.messages.push({ role: "user", content: ctx ? `${ctx.text}\n\n${text}` : text, display: label || text, ctxLabel: ctx?.label || "" });
  chat.updated = Date.now();
  persist();
  return complete();
}

function regenerate() {
  if (!chat) return;
  while (chat.messages.length && chat.messages[chat.messages.length - 1].role === "assistant") chat.messages.pop();
  if (chat.messages.length) complete();
}

async function complete() {
  const p = pconf();
  const reply = { role: "assistant", content: "" };
  chat.messages.push(reply);
  renderChat();
  setStreaming(true);
  const history = chat.messages.filter((m) => m !== reply && !m.error).slice(-20).map((m) => ({ role: m.role, content: m.content }));
  const req = p.protocol === "anthropic" ? anthropicRequest(p, history) : openaiRequest(p, history);
  let status = 0;
  let raw = "";
  let sseBuf = "";
  let frame = 0;
  const replyIndex = chat.messages.indexOf(reply);
  const before = chat.messages.slice(0, replyIndex).filter((m) => m.role === "assistant").reduce((n, m) => n + renderMd(m.content).blocks.length, 0);
  let el = null;
  const paint = () => {
    frame = 0;
    el = el || msgsEl.querySelector(`.msg.assistant[data-i="${replyIndex}"] .md`);
    if (!el) return;
    const nearEnd = msgsEl.scrollHeight - msgsEl.scrollTop - msgsEl.clientHeight < 120;
    el.innerHTML = renderMd(reply.content, { blockOffset: before }).html || '<span class="typing"><i></i><i></i><i></i></span>';
    decorateBlocks();
    if (nearEnd) msgsEl.scrollTop = msgsEl.scrollHeight;
  };
  const schedule = () => { if (!frame) frame = requestAnimationFrame(paint); };

  const handle = httpStream({
    url: req.url,
    headers: req.headers,
    body: JSON.stringify(req.body),
    onStatus: (s) => { status = s; },
    onData: (chunk) => {
      if (status >= 400) { raw += chunk; return; }
      sseBuf += chunk;
      let idx;
      while ((idx = sseBuf.search(/\r?\n\r?\n/)) >= 0) {
        const evt = sseBuf.slice(0, idx);
        sseBuf = sseBuf.slice(idx).replace(/^\r?\n\r?\n/, "");
        const delta = req.parse(evt, reply);
        if (delta) { reply.content += delta; schedule(); }
      }
    }
  });
  streaming = handle;
  try {
    await handle.done;
    if (sseBuf.trim() && status < 400) {
      const delta = req.parse(sseBuf, reply);
      if (delta) reply.content += delta;
    }
    if (status >= 400) reply.error = apiError(status, raw);
    else if (!reply.content && !reply.error) reply.error = "Respuesta vacía del modelo.";
  } catch (err) {
    if (err.message !== "abortado") reply.error = `Sin conexión: ${err.message}`;
    else reply.note = "Detenido.";
  } finally {
    streaming = null;
    setStreaming(false);
    chat.updated = Date.now();
    persist();
    renderChat();
  }
}

function apiError(status, raw) {
  let msg = raw;
  try {
    const j = JSON.parse(raw);
    msg = j.error?.message || j.error || j.message || raw;
  } catch { /* texto plano */ }
  const hint = status === 401 || status === 403 ? " Revisa la clave de API." : status === 404 ? " Revisa el modelo o la URL." : status === 429 ? " Límite de uso alcanzado; espera un momento." : "";
  return `Error ${status}: ${String(msg).slice(0, 300)}${hint}`;
}

function stop() {
  streaming?.abort();
}

function setStreaming(on) {
  sendBtn.innerHTML = icon(on ? "stop" : "send", 19);
  sendBtn.classList.toggle("stop", on);
  sendBtn.setAttribute("aria-label", on ? "Detener" : "Enviar");
}

function sseData(evt) {
  const out = { event: "", data: "" };
  for (const line of evt.split(/\r?\n/)) {
    if (line.startsWith("event:")) out.event = line.slice(6).trim();
    else if (line.startsWith("data:")) out.data += line.slice(5).trimStart();
  }
  return out;
}

function anthropicRequest(p, messages) {
  const headers = {
    "content-type": "application/json",
    "x-api-key": p.apiKey,
    "anthropic-version": "2023-06-01"
  };
  const body = { model: p.model, max_tokens: 64000, system: systemPrompt(), messages, stream: true };
  if (FALLBACK_MODELS.has(p.model)) {
    // Si el modelo rechaza la petición, el servidor la reintenta con un modelo de respaldo.
    headers["anthropic-beta"] = "server-side-fallback-2026-07-01";
    body.fallbacks = "default";
  }
  return {
    url: `${p.baseUrl.replace(/\/+$/, "")}/v1/messages`,
    headers,
    body,
    parse(evt, reply) {
      const { data } = sseData(evt);
      if (!data) return "";
      let j;
      try { j = JSON.parse(data); } catch { return ""; }
      if (j.type === "content_block_delta" && j.delta?.type === "text_delta") return j.delta.text;
      if (j.type === "message_delta" && j.delta?.stop_reason === "refusal") reply.note = "El modelo declinó responder a esta petición.";
      if (j.type === "message_delta" && j.delta?.stop_reason === "max_tokens") reply.note = "Respuesta cortada por longitud.";
      if (j.type === "error") reply.error = j.error?.message || "Error del servidor";
      return "";
    }
  };
}

function openaiRequest(p, messages) {
  const headers = { "content-type": "application/json" };
  if (p.apiKey) headers.authorization = `Bearer ${p.apiKey}`;
  if (p.baseUrl.includes("openrouter.ai")) headers["x-title"] = "Aurelius IDE";
  return {
    url: `${p.baseUrl.replace(/\/+$/, "")}/chat/completions`,
    headers,
    body: { model: p.model, stream: true, messages: [{ role: "system", content: systemPrompt() }, ...messages] },
    parse(evt, reply) {
      const { data } = sseData(evt);
      if (!data || data === "[DONE]") return "";
      let j;
      try { j = JSON.parse(data); } catch { return ""; }
      if (j.error) { reply.error = j.error.message || String(j.error); return ""; }
      const choice = j.choices?.[0];
      if (choice?.finish_reason === "length") reply.note = "Respuesta cortada por longitud.";
      return choice?.delta?.content || "";
    }
  };
}

/** Configuración efectiva de un proveedor (con el modelo opcional de un agente del orquestador). */
export function providerConfig(id = config.provider, model = "") {
  if (!PROVIDERS[id]) id = config.provider;
  const p = pconf(id);
  return { ...p, id, model: model || p.model };
}

/** Proveedores listos para usar (con clave si la necesitan, URL y modelo). */
export function readyProviders({ saved = false } = {}) {
  return Object.keys(PROVIDERS).filter((id) => {
    if (saved && !config.providers[id]) return false; // solo los que el usuario configuró
    const p = pconf(id);
    return p.baseUrl && p.model && (!p.key || p.apiKey);
  });
}

export function currentProvider() {
  return config.provider;
}

/**
 * Petición en streaming con cualquier proveedor. Devuelve { done, abort }: done resuelve con el texto completo.
 * La usan generate(), la voz y el orquestador (varias a la vez, una por agente).
 */
export function streamText(p, { messages, system = systemPrompt(), onDelta } = {}) {
  if (p.key && !p.apiKey) return { done: Promise.reject(new Error(t("Falta la clave de API de {0}", p.label))), abort() {} };
  if (!p.baseUrl || !p.model) return { done: Promise.reject(new Error(t("Configura el proveedor {0}", p.label))), abort() {} };
  const req = p.protocol === "anthropic" ? anthropicRequest(p, messages) : openaiRequest(p, messages);
  if (p.protocol === "anthropic") req.body.system = system;
  else req.body.messages[0] = { role: "system", content: system };
  const reply = { role: "assistant", content: "" };
  let status = 0, raw = "", buf = "";
  const take = (evt) => {
    const d = req.parse(evt, reply);
    if (d) { reply.content += d; onDelta?.(d, reply.content); }
  };
  const h = httpStream({
    url: req.url, headers: req.headers, body: JSON.stringify(req.body),
    onStatus: (st) => { status = st; },
    onData: (chunk) => {
      if (status >= 400) { raw += chunk; return; }
      buf += chunk;
      let idx;
      while ((idx = buf.search(/\r?\n\r?\n/)) >= 0) {
        const evt = buf.slice(0, idx);
        buf = buf.slice(idx).replace(/^\r?\n\r?\n/, "");
        take(evt);
      }
    }
  });
  const done = h.done.then(() => {
    if (buf.trim() && status < 400) take(buf);
    if (status >= 400) throw new Error(apiError(status, raw));
    if (reply.error) throw new Error(reply.error);
    if (!reply.content.trim()) throw new Error(t("La IA no devolvió texto"));
    return reply.content;
  });
  return { done, abort: () => h.abort() };
}

/**
 * Respuesta completa a un único prompt, sin tocar el chat (mensajes de commit, explicaciones de errores…).
 * Usa el mismo proveedor y modelo configurados.
 */
export async function generate(prompt, { system = systemPrompt() } = {}) {
  const p = pconf();
  if (p.key && !p.apiKey) { editProvider(); throw new Error("Configura la clave de API de la IA"); }
  if (!p.baseUrl || !p.model) { editProvider(); throw new Error("Configura el proveedor de IA"); }
  return streamText(p, { messages: [{ role: "user", content: prompt }], system }).done;
}

export { systemPrompt };

/** Abre como conversación nueva un resultado del orquestador para seguir trabajando con él. */
export function importChat(title, text) {
  chat = { id: `c${Date.now().toString(36)}`, title: String(title).slice(0, 60), updated: Date.now(), messages: [{ role: "user", content: title }, { role: "assistant", content: text }] };
  persist();
  renderChat();
}

/** Envía una pregunta desde fuera (p. ej. menú "Preguntar a la IA sobre la selección"). */
export function ask(text, opts) {
  return send(text, opts);
}

export function focusInput() {
  setTimeout(() => inputEl?.focus(), 60);
}

export function providerSummary() {
  const p = pconf();
  return `${p.label} · ${p.model}`;
}

