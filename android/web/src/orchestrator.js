// Orquestador: varios agentes de IA (proveedor + modelo + rol) trabajando a la vez sobre un objetivo.
// Modos: planificar y repartir, la misma tarea a todos, cadena (cada paso recibe el anterior) y manual.
// Los agentes reutilizan las claves de los proveedores de la IA; nada sale del teléfono salvo hacia esos proveedores.
import * as ai from "./ai.js";
import { PROVIDERS } from "./ai.js";
import * as editor from "./editor.js";
import * as explorer from "./explorer.js";
import { call, haptic } from "./native.js";
import { session } from "./store.js";
import { render as renderMd } from "./markdown.js";
import { showDiff } from "./diff.js";
import { listen } from "./voice.js";
import { icon } from "./icons.js";
import { t, info as langInfo } from "./i18n.js";
import { $, esc, toast, sheet, dialog, confirm, basename, joinPath, timeAgo } from "./ui.js";

const AGENTS_KEY = "aurelius.mobile.agents.v1";
const MISSIONS_KEY = "aurelius.mobile.missions.v1";
const ORCH_KEY = "aurelius.mobile.orch.v1";
const COLORS = ["#7c9cff", "#f59e0b", "#34d399", "#f472b6", "#22d3ee", "#a78bfa", "#fb7185", "#facc15"];
const MAX_FILE = 60000;
const MAX_OUT = 24000;

export const ROLES = [
  { id: "general", label: "General", text: "" },
  { id: "architect", label: "Arquitecto", text: "Diseña la solución: estructura, decisiones, interfaces y riesgos. Sé concreto y breve." },
  { id: "coder", label: "Programador", text: "Escribe código completo, limpio, idiomático y listo para producción." },
  { id: "reviewer", label: "Revisor", text: "Revisa con ojo crítico: bugs, seguridad, rendimiento y casos borde. Propón arreglos concretos con código." },
  { id: "tester", label: "Tester", text: "Escribe pruebas exhaustivas (caso feliz, bordes y errores) con el framework más adecuado." },
  { id: "docs", label: "Documentador", text: "Escribe documentación clara: README, comentarios y ejemplos de uso." },
  { id: "designer", label: "Diseñador UI", text: "Cuida la interfaz: accesibilidad, diseño adaptable y una estética cuidada." },
  { id: "security", label: "Seguridad", text: "Busca vulnerabilidades (inyección, XSS, secretos, permisos, validación) y propone mitigaciones." }
];

export const MODES = [
  { id: "plan", label: "Auto", icon: "brain", help: "Un agente planifica, reparte las tareas y se combinan los resultados." },
  { id: "all", label: "Todos", icon: "users", help: "El mismo encargo a todos los agentes; luego se combinan las respuestas." },
  { id: "chain", label: "Cadena", icon: "route", help: "Pasos en orden: cada agente recibe el resultado del anterior." },
  { id: "manual", label: "Manual", icon: "list-checks", help: "Tú defines las tareas y a qué agente va cada una; corren en paralelo." }
];

// Plantillas de pasos para los modos Cadena y Manual. {goal} se sustituye por el objetivo.
const PRESETS = [
  { id: "build", label: "Implementar, probar y revisar", mode: "chain", steps: [
    ["coder", "Implementa lo siguiente con código completo: {goal}"],
    ["tester", "Escribe pruebas para la implementación anterior y señala los fallos que detectes."],
    ["reviewer", "Revisa la implementación y las pruebas anteriores. Entrega la versión final corregida de cada archivo."]
  ] },
  { id: "review", label: "Revisión 360°", mode: "manual", steps: [
    ["security", "Revisa la seguridad del código del contexto. {goal}"],
    ["reviewer", "Revisa errores, casos borde y rendimiento del código del contexto. {goal}"],
    ["docs", "Evalúa la legibilidad y documenta el código del contexto. {goal}"]
  ] },
  { id: "feature", label: "Funcionalidad completa", mode: "manual", steps: [
    ["architect", "Diseña la arquitectura y los archivos necesarios para: {goal}"],
    ["coder", "Implementa la lógica principal de: {goal}"],
    ["designer", "Implementa la interfaz de usuario de: {goal}"],
    ["docs", "Escribe la documentación y los ejemplos de uso de: {goal}"]
  ] },
  { id: "debug", label: "Depurar un error", mode: "chain", steps: [
    ["reviewer", "Analiza la causa raíz de este problema: {goal}"],
    ["coder", "Aplica el arreglo a partir del análisis anterior. Entrega los archivos completos."],
    ["tester", "Escribe una prueba que reproduzca el error y confirme el arreglo anterior."]
  ] }
];

const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const store = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* sin espacio */ } };
const uid = () => Math.random().toString(36).slice(2, 10);

let agents = load(AGENTS_KEY, null);
let missions = load(MISSIONS_KEY, []);
// Una misión que quedó a medias (app cerrada) se marca como detenida.
for (const m of missions) {
  if (m.status === "running" || m.status === "pending") m.status = "stopped";
  for (const j of [m.plan, m.synth, ...(m.tasks || [])]) if (j && (j.status === "running" || j.status === "pending")) j.status = "stopped";
}
const prefs = Object.assign({ mode: "plan", concurrency: 3, planner: "", synth: true, maxTasks: 5, ctxFile: true, ctxSel: true, ctxTree: true, steps: [] }, load(ORCH_KEY, {}));

let root = null;
let mission = missions[0] || null; // misión mostrada
let running = null; // { mission, handles:Set, stopped }
const paintQueue = new Set();
let paintTimer = 0;

/* ------------------------------------------------------------------ */
/* Agentes                                                             */
/* ------------------------------------------------------------------ */

function shortLabel(pid) {
  return { anthropic: "Claude", openai: "GPT", openrouter: "OpenRouter", gemini: "Gemini", ollama: "Ollama", custom: "Personalizado" }[pid] || pid;
}

function seedAgents() {
  const ready = ai.readyProviders({ saved: true });
  const ids = ready.length ? ready.slice(0, 4) : [ai.currentProvider()];
  const roles = ["architect", "coder", "reviewer", "tester"];
  return ids.map((pid, i) => ({ id: uid(), name: shortLabel(pid), provider: pid, model: "", role: ready.length > 1 ? roles[i] : "general", custom: "", color: COLORS[i % COLORS.length], on: true }));
}

export function list() {
  if (!agents || !agents.length) { agents = seedAgents(); store(AGENTS_KEY, agents); }
  return agents;
}

const enabled = () => list().filter((a) => a.on !== false);
const agentById = (id) => list().find((a) => a.id === id);
const modelOf = (a) => a.model || ai.providerConfig(a.provider).model;
const roleOf = (a) => ROLES.find((r) => r.id === a.role) || ROLES[0];
const ready = (a) => { const p = ai.providerConfig(a.provider, a.model); return Boolean(p.baseUrl && p.model && (!p.key || p.apiKey)); };

function saveAgents() {
  store(AGENTS_KEY, agents);
  render();
}

async function editAgent(agent = null) {
  const a = agent || { id: uid(), name: "", provider: ai.currentProvider(), model: "", role: "general", custom: "", color: COLORS[list().length % COLORS.length], on: true };
  const res = await dialog({
    title: agent ? t("Editar agente") : t("Nuevo agente"),
    fields: [
      { name: "name", label: "Nombre", value: a.name, placeholder: "Ej.: Revisor Claude" },
      { name: "provider", label: "Proveedor", type: "select", value: a.provider, options: Object.entries(PROVIDERS).map(([id, p]) => ({ value: id, label: `${t(p.label)}${ai.readyProviders().includes(id) ? "" : ` · ${t("sin configurar")}`}` })) },
      { name: "model", label: "Modelo", value: a.model, placeholder: t("Por defecto: {0}", ai.providerConfig(a.provider).model) },
      { name: "role", label: "Rol", type: "select", value: a.role, options: ROLES.map((r) => ({ value: r.id, label: t(r.label) })) },
      { name: "custom", label: "Instrucciones extra", type: "textarea", rows: 3, value: a.custom, placeholder: "Opcional: estilo, restricciones, lenguaje preferido…" },
      { name: "on", type: "checkbox", label: "Activo", value: a.on !== false }
    ],
    ok: "Guardar"
  });
  if (!res) return;
  Object.assign(a, { name: res.name.trim() || shortLabel(res.provider), provider: res.provider, model: res.model.trim(), role: res.role, custom: res.custom.trim(), on: res.on });
  if (!agent) agents.push(a);
  saveAgents();
  if (!ready(a)) {
    toast(t("Falta configurar {0}", t(PROVIDERS[a.provider].label)), { ms: 3500, action: { label: "Configurar", run: () => ai.editProvider(a.provider, { activate: false }).then(render) } });
  }
}

async function agentMenu(agent) {
  const choice = await sheet({
    title: agent.name,
    subtitle: `${t(PROVIDERS[agent.provider]?.label || agent.provider)} · ${modelOf(agent)}`,
    rawTitle: true,
    items: [
      { label: "Editar", icon: "pencil", value: "edit" },
      { label: agent.on === false ? "Activar" : "Desactivar", icon: agent.on === false ? "check" : "x", value: "toggle" },
      { label: "Configurar proveedor y clave", icon: "settings", value: "provider" },
      { label: "Duplicar", icon: "copy", value: "dup" },
      { label: "Usar como planificador", icon: "crown", value: "planner", active: prefs.planner === agent.id },
      "-",
      { label: "Eliminar", icon: "trash", value: "del", danger: true }
    ]
  });
  if (choice === "edit") return editAgent(agent);
  if (choice === "toggle") { agent.on = agent.on === false; return saveAgents(); }
  if (choice === "provider") { await ai.editProvider(agent.provider, { activate: false }); return render(); }
  if (choice === "dup") { agents.push({ ...agent, id: uid(), name: `${agent.name} 2`, color: COLORS[agents.length % COLORS.length] }); return saveAgents(); }
  if (choice === "planner") { prefs.planner = agent.id; savePrefs(); return toast(t("{0} planificará las misiones", agent.name)); }
  if (choice === "del") {
    if (agents.length <= 1) return toast("Debe quedar al menos un agente");
    if (!(await confirm(t("Eliminar agente"), agent.name, { ok: "Eliminar", danger: true }))) return;
    agents = agents.filter((x) => x !== agent);
    saveAgents();
  }
}

function savePrefs() {
  store(ORCH_KEY, prefs);
}

function planner() {
  const on = enabled();
  return agentById(prefs.planner) && agentById(prefs.planner).on !== false ? agentById(prefs.planner) : on.find((a) => a.role === "architect") || on[0];
}

/* ------------------------------------------------------------------ */
/* Contexto y prompts                                                  */
/* ------------------------------------------------------------------ */

async function snapshotContext() {
  const ctx = { project: session.project || "" };
  const path = editor.active();
  if (prefs.ctxFile && path) {
    ctx.file = path.slice((session.project || "").length + 1) || basename(path);
    ctx.lang = editor.languageName(path);
    ctx.fileText = (editor.textOf(path) || "").slice(0, MAX_FILE);
  }
  if (prefs.ctxSel && path) {
    const sel = editor.selection();
    if (sel) ctx.selection = sel.slice(0, MAX_FILE);
  }
  if (prefs.ctxTree && session.project) {
    try {
      const files = await explorer.allFiles();
      ctx.tree = files.map((f) => f.slice(session.project.length + 1)).slice(0, 400);
    } catch { /* sin árbol */ }
  }
  return ctx;
}

function contextText(ctx) {
  if (!ctx) return "";
  const out = [];
  if (ctx.project) out.push(`${t("Proyecto")}: ${ctx.project}`);
  if (ctx.tree?.length) out.push(`${t("Archivos del proyecto")}:\n${ctx.tree.join("\n")}`);
  if (ctx.file) out.push(`${t("Archivo actual")} \`${ctx.file}\`:\n\`\`\`${(ctx.lang || "").toLowerCase()}\n${ctx.fileText}\n\`\`\``);
  if (ctx.selection) out.push(`${t("Selección")}:\n\`\`\`\n${ctx.selection}\n\`\`\``);
  return out.length ? `\n\n--- ${t("Contexto")} ---\n${out.join("\n\n")}` : "";
}

function agentSystem(a) {
  const role = roleOf(a);
  return [
    t("Eres {0}, un agente de IA dentro del orquestador de Aurelius IDE para Android.", a.name),
    t("Trabajas en equipo con otros agentes: haz solo tu parte, de forma completa y concreta."),
    t("Responde en {0}.", langInfo().name),
    role.text ? t(role.text) : "",
    a.custom || "",
    t("Si creas o modificas archivos del proyecto, entrega cada archivo COMPLETO en un bloque de código cuya cerca de apertura incluya la ruta relativa, por ejemplo ```js:src/app.js")
  ].filter(Boolean).join(" ");
}

/* ------------------------------------------------------------------ */
/* Archivos en las respuestas                                          */
/* ------------------------------------------------------------------ */

/** Bloques de código con ruta (```js:src/a.js, ```js src/a.js, ```js path=src/a.js). El último de cada ruta gana. */
export function extractFiles(text) {
  const files = new Map();
  const lines = String(text || "").replace(/\r\n/g, "\n").split("\n");
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(/^\s*(`{3,}|~{3,})\s*([\w.+#-]*)\s*(?::|\s+(?:path=|file=)?)\s*["']?([^\s"'`]+)["']?\s*$/);
    if (!m) continue;
    const fence = m[1];
    let path = m[3].replace(/^\.\//, "");
    const body = [];
    let j = i + 1;
    for (; j < lines.length; j++) {
      if (lines[j].trim().startsWith(fence[0].repeat(3)) && lines[j].trim().replace(/[`~]/g, "") === "") break;
      body.push(lines[j]);
    }
    i = j;
    if (!/[./]/.test(path) || path.startsWith("/") || path.split("/").includes("..") || /^https?:/.test(path)) continue;
    path = path.replace(/^\/+/, "");
    files.set(path, { path, lang: m[2] || "", text: body.join("\n").replace(/\n?$/, "\n") });
  }
  return [...files.values()];
}

async function currentText(full) {
  const open = editor.textOf(full);
  if (open !== null && open !== undefined) return open;
  try {
    const r = await call("fs.read", { path: full });
    return r?.text ?? null;
  } catch { return null; }
}

async function applyFiles(files, { review = true } = {}) {
  if (!session.project) return toast("Abre un proyecto primero");
  let applied = 0;
  for (let i = 0; i < files.length; i++) {
    const f = files[i];
    const full = joinPath(session.project, f.path);
    const before = await currentText(full);
    if (review) {
      const ok = await showDiff({ title: before === null ? t("Crear archivo") : t("Aplicar cambios"), subtitle: `${f.path} · ${i + 1}/${files.length}`, path: full, original: before ?? "", modified: f.text, accept: before === null ? "Crear" : "Aplicar" });
      if (ok === null || !ok) continue;
    }
    try {
      if (editor.openPaths().includes(full)) { editor.applyText(full, f.text); await editor.save(full, { quiet: true }); }
      else await call("fs.write", { path: full, text: f.text });
      applied++;
    } catch (err) {
      toast(err.message, { kind: "error" });
    }
  }
  if (applied) {
    document.dispatchEvent(new CustomEvent("aurelius:file-created"));
    haptic();
    toast(applied === 1 ? t("1 archivo aplicado") : t("{0} archivos aplicados", applied), { action: files.length === 1 ? { label: "Abrir", run: () => document.dispatchEvent(new CustomEvent("aurelius:open", { detail: { path: joinPath(session.project, files[0].path) } })) } : undefined });
  }
}

async function filesMenu(text) {
  const files = extractFiles(text);
  if (!files.length) return toast("Esta respuesta no trae archivos con ruta");
  const choice = await sheet({
    title: files.length === 1 ? t("1 archivo") : t("{0} archivos", files.length),
    items: [
      { label: "Revisar y aplicar uno a uno", icon: "diff", value: "review" },
      { label: "Aplicar todos sin revisar", icon: "check", value: "all" },
      "-",
      ...files.map((f, i) => ({ label: f.path, icon: "file", value: `f${i}`, raw: true }))
    ]
  });
  if (!choice) return;
  if (choice === "review") return applyFiles(files);
  if (choice === "all") {
    if (await confirm(t("Aplicar todos"), t("Se escribirán {0} archivos en el proyecto.", files.length), { ok: "Aplicar" })) applyFiles(files, { review: false });
    return;
  }
  applyFiles([files[Number(choice.slice(1))]]);
}

/* ------------------------------------------------------------------ */
/* Ejecución                                                           */
/* ------------------------------------------------------------------ */

function persist() {
  missions = missions.filter((m) => m !== mission);
  if (mission) missions.unshift(mission);
  missions = missions.slice(0, 25);
  // Recorta salidas muy largas antes de guardar.
  const slim = missions.map((m) => ({ ...m, ctx: m === mission ? m.ctx : { project: m.ctx?.project, file: m.ctx?.file } }));
  store(MISSIONS_KEY, slim);
}

function stream(job, agent, system, content) {
  const p = ai.providerConfig(agent.provider, agent.model);
  job.status = "running";
  job.started = Date.now();
  job.output = "";
  job.error = "";
  job.model = p.model;
  queuePaint(job);
  const h = ai.streamText(p, { system, messages: [{ role: "user", content }], onDelta: (_, full) => { job.output = full; queuePaint(job); } });
  running?.handles.add(h);
  return h.done.then(
    (text) => { job.output = text.slice(0, 200000); job.status = "done"; },
    (err) => {
      if (running?.stopped || err.message === "abortado") { job.status = "stopped"; }
      else { job.status = "error"; job.error = err.message; }
    }
  ).finally(() => {
    running?.handles.delete(h);
    job.ms = Date.now() - job.started;
    queuePaint(job, true);
  });
}

function parsePlan(text) {
  const clean = text.replace(/```(?:json)?/g, "");
  const a = clean.indexOf("{"), b = clean.lastIndexOf("}");
  if (a < 0 || b <= a) throw new Error(t("El planificador no devolvió un plan válido"));
  const json = JSON.parse(clean.slice(a, b + 1));
  const tasks = Array.isArray(json.tasks) ? json.tasks : [];
  if (!tasks.length) throw new Error(t("El planificador no devolvió un plan válido"));
  return { summary: String(json.plan || json.summary || ""), tasks };
}

async function runPlan(m) {
  const on = enabled();
  const boss = planner();
  m.plan = { agentId: boss.id, status: "pending", output: "" };
  const roster = on.map((a) => `- ${a.name} (${modelOf(a)})${roleOf(a).text ? `: ${t(roleOf(a).label)}` : ""}${a.custom ? ` — ${a.custom}` : ""}`).join("\n");
  const content = [
    `${t("Objetivo")}: ${m.goal}`,
    t("Divide el objetivo en entre 2 y {0} tareas que puedan hacerse en paralelo y asigna cada una al agente más adecuado.", prefs.maxTasks),
    `${t("Agentes disponibles")}:\n${roster}`,
    t("Cada tarea debe ser autosuficiente: el agente solo verá su tarea, el objetivo y el contexto."),
    t("Responde SOLO con JSON, sin texto adicional, con esta forma:"),
    '{"plan":"…","tasks":[{"title":"…","agent":"…","prompt":"…"}]}'
  ].join("\n\n") + contextText(m.ctx);
  await stream(m.plan, boss, agentSystem(boss), content);
  if (m.plan.status !== "done") return false;
  let plan;
  try { plan = parsePlan(m.plan.output); } catch (err) { m.plan.status = "error"; m.plan.error = err.message; return false; }
  m.plan.summary = plan.summary;
  m.tasks = plan.tasks.slice(0, prefs.maxTasks).map((x, i) => {
    const name = String(x.agent || "").toLowerCase();
    const a = on.find((ag) => ag.name.toLowerCase() === name) || on.find((ag) => name && ag.name.toLowerCase().includes(name)) || on[i % on.length];
    return { id: uid(), title: String(x.title || t("Tarea {0}", i + 1)), prompt: String(x.prompt || x.title || ""), agentId: a.id, status: "pending", output: "" };
  });
  render();
  return true;
}

function taskContent(m, task, previous) {
  return [
    `${t("Objetivo general")}: ${m.goal}`,
    `${t("Tu tarea")}: ${task.title}\n${task.prompt}`,
    previous ? `--- ${t("Resultado del paso anterior")} ---\n${previous.slice(0, MAX_OUT)}` : ""
  ].filter(Boolean).join("\n\n") + contextText(m.ctx);
}

async function runParallel(m) {
  const queue = m.tasks.filter((x) => x.status !== "done");
  const workers = Array.from({ length: Math.max(1, Math.min(prefs.concurrency, queue.length)) }, async () => {
    while (queue.length && !running?.stopped) {
      const task = queue.shift();
      const a = agentById(task.agentId) || enabled()[0];
      await stream(task, a, agentSystem(a), taskContent(m, task));
    }
  });
  await Promise.all(workers);
}

async function runChain(m) {
  let previous = "";
  for (const task of m.tasks) {
    if (running?.stopped) break;
    if (task.status === "done") { previous = task.output; continue; }
    const a = agentById(task.agentId) || enabled()[0];
    await stream(task, a, agentSystem(a), taskContent(m, task, previous));
    if (task.status !== "done") break;
    previous = task.output;
  }
}

async function runSynth(m) {
  const done = m.tasks.filter((x) => x.status === "done");
  if (done.length < 2) return;
  const boss = planner();
  m.synth = { agentId: boss.id, status: "pending", output: "" };
  const parts = done.map((x) => `### ${x.title} — ${agentById(x.agentId)?.name || "?"}\n${x.output.slice(0, MAX_OUT)}`).join("\n\n");
  const content = [
    `${t("Objetivo")}: ${m.goal}`,
    t("Combina los resultados de los agentes en una respuesta final única y coherente. Resuelve contradicciones, elimina duplicados y quédate con lo mejor de cada uno."),
    t("Si hay archivos, entrega la versión final completa de cada uno con su ruta en la cerca del bloque (```js:src/app.js)."),
    `--- ${t("Resultados")} ---\n${parts}`
  ].join("\n\n") + contextText({ project: m.ctx?.project, file: m.ctx?.file, fileText: m.ctx?.fileText, lang: m.ctx?.lang });
  await stream(m.synth, boss, agentSystem(boss), content);
}

function buildTasks(m) {
  const on = enabled();
  if (m.mode === "all") return on.map((a) => ({ id: uid(), title: a.name, prompt: m.goal, agentId: a.id, status: "pending", output: "" }));
  const steps = prefs.steps.filter((s) => s.prompt?.trim() || m.goal);
  if (!steps.length) return [];
  return steps.map((s, i) => ({
    id: uid(),
    title: `${m.mode === "chain" ? t("Paso {0}", i + 1) : t("Tarea {0}", i + 1)}`,
    prompt: (s.prompt || "{goal}").replaceAll("{goal}", m.goal),
    agentId: agentById(s.agentId)?.on !== false && agentById(s.agentId) ? s.agentId : on[i % on.length].id,
    status: "pending",
    output: ""
  }));
}

async function execute(m, { resume = false } = {}) {
  if (running) return toast("Ya hay una misión en curso");
  const on = enabled();
  if (!on.length) return toast("Activa al menos un agente");
  const missing = [...new Set(on.filter((a) => !ready(a)).map((a) => a.provider))];
  if (missing.length && !resume) {
    toast(t("Falta configurar {0}", missing.map((p) => t(PROVIDERS[p].label)).join(", ")), { kind: "error", ms: 4000, action: { label: "Configurar", run: () => ai.editProvider(missing[0], { activate: false }).then(render) } });
    return;
  }
  running = { mission: m, handles: new Set(), stopped: false };
  mission = m;
  m.status = "running";
  m.started = m.started || Date.now();
  render();
  try {
    if (m.mode === "plan" && !m.tasks?.length) {
      const ok = await runPlan(m);
      if (!ok) { m.status = running.stopped ? "stopped" : "error"; return; }
    }
    if (m.mode === "chain") await runChain(m);
    else await runParallel(m);
    const wantSynth = m.synth !== false && prefs.synth && (m.mode === "plan" || m.mode === "all" || m.mode === "manual");
    if (!running.stopped && wantSynth && (!m.synth || m.synth.status !== "done")) await runSynth(m);
    const st = m.tasks.map((x) => x.status);
    m.status = running.stopped ? "stopped" : st.every((s) => s === "done") ? "done" : st.some((s) => s === "done") ? "partial" : "error";
  } catch (err) {
    m.status = "error";
    m.error = err.message;
  } finally {
    m.ms = Date.now() - m.started;
    running = null;
    persist();
    render();
    if (m.status === "done") { haptic(); toast(t("Misión completada en {0}", fmtMs(m.ms))); }
  }
}

export async function start(goal = "", mode = prefs.mode) {
  goal = goal.trim();
  if (!goal) return toast("Escribe el objetivo de la misión");
  if ((mode === "chain" || mode === "manual") && !prefs.steps.length) return toast("Añade al menos un paso");
  const m = { id: uid(), goal, mode, created: Date.now(), status: "pending", tasks: [], ctx: await snapshotContext() };
  m.tasks = mode === "plan" ? [] : buildTasks(m);
  if (mode === "all" && enabled().length < 2) m.synth = false;
  mission = m;
  persist();
  execute(m);
}

export function stop() {
  if (!running) return;
  running.stopped = true;
  for (const h of running.handles) h.abort();
}

function retryTask(task) {
  if (!mission || running) return;
  task.status = "pending";
  task.output = "";
  task.error = "";
  if (mission.synth) mission.synth = null;
  execute(mission, { resume: true });
}

export function isRunning() {
  return Boolean(running);
}

/* ------------------------------------------------------------------ */
/* Interfaz                                                            */
/* ------------------------------------------------------------------ */

function fmtMs(ms) {
  if (!ms && ms !== 0) return "";
  return ms < 1000 ? `${ms} ms` : ms < 60000 ? `${(ms / 1000).toFixed(1)} s` : `${Math.floor(ms / 60000)} min ${Math.round((ms % 60000) / 1000)} s`;
}

const STATUS = {
  pending: ["En cola", "clock"], running: ["Trabajando…", "loader"], done: ["Listo", "check-circle"],
  error: ["Error", "x-circle"], stopped: ["Detenido", "stop"], partial: ["Parcial", "info"]
};

function statusPill(st) {
  const [label, ic] = STATUS[st] || STATUS.pending;
  return `<span class="or-pill ${st}">${icon(ic, 12)}<span>${esc(label)}</span></span>`;
}

function avatar(a, size = "") {
  if (!a) return `<span class="or-av ${size}">?</span>`;
  const initials = a.name.split(/\s+/).map((w) => w[0]).join("").slice(0, 2).toUpperCase();
  return `<span class="or-av ${size}" style="--c:${esc(a.color)}" data-no-i18n>${esc(initials)}</span>`;
}

function agentsHtml() {
  return `<div class="or-agents">
    ${list().map((a) => `<button class="or-agent ${a.on === false ? "off" : ""} ${ready(a) ? "" : "warn"}" data-agent="${a.id}">
      ${avatar(a)}
      <span class="or-agent-txt"><b data-no-i18n>${esc(a.name)}</b><small data-no-i18n>${esc(modelOf(a))}</small><em>${esc(t(roleOf(a).label))}${prefs.planner === a.id ? " · ★" : ""}</em></span>
    </button>`).join("")}
    <button class="or-agent add" data-act="add-agent"><span class="or-av ghost">${icon("plus", 16)}</span><span class="or-agent-txt"><b>Agente</b><small>Añadir</small></span></button>
  </div>`;
}

function stepsHtml() {
  if (prefs.mode !== "chain" && prefs.mode !== "manual") return "";
  const on = list();
  return `<div class="or-steps">
    ${prefs.steps.map((s, i) => `<div class="or-step" data-step="${i}">
      <span class="or-step-n">${prefs.mode === "chain" ? i + 1 : "•"}</span>
      <div class="or-step-body">
        <select data-step-agent="${i}">${on.map((a) => `<option value="${a.id}" ${a.id === s.agentId ? "selected" : ""}>${esc(a.name)} · ${esc(modelOf(a))}</option>`).join("")}</select>
        <textarea data-step-prompt="${i}" rows="2" placeholder="Instrucción del paso ({goal} = objetivo)">${esc(s.prompt || "")}</textarea>
      </div>
      <button class="icon-btn" data-step-del="${i}" aria-label="Quitar paso">${icon("x", 16)}</button>
    </div>`).join("")}
    <div class="or-step-actions">
      <button class="chip" data-act="add-step">${icon("plus", 14)}Añadir paso</button>
      <button class="chip" data-act="presets">${icon("layers", 14)}Plantillas</button>
    </div>
  </div>`;
}

function composeHtml() {
  const mode = MODES.find((x) => x.id === prefs.mode) || MODES[0];
  const n = enabled().length;
  return `<section class="or-compose">
    <div class="or-modes" role="tablist">${MODES.map((x) => `<button class="${x.id === prefs.mode ? "on" : ""}" data-mode="${x.id}">${icon(x.icon, 15)}<span>${esc(x.label)}</span></button>`).join("")}</div>
    <p class="or-help">${esc(mode.help)}</p>
    <div class="or-goal">
      <textarea class="or-goal-in" rows="3" placeholder="¿Qué quieres que hagan? Ej.: crea una API REST de tareas con Express y SQLite, con tests y README" spellcheck="true"></textarea>
      <button class="or-mic" data-act="mic" aria-label="Dictar">${icon("mic", 19)}</button>
    </div>
    ${stepsHtml()}
    <div class="or-ctx">
      <button class="ctx-chip ${prefs.ctxFile ? "on" : ""}" data-ctx="ctxFile">${icon("file", 13)}Archivo actual</button>
      <button class="ctx-chip ${prefs.ctxSel ? "on" : ""}" data-ctx="ctxSel">${icon("select", 13)}Selección</button>
      <button class="ctx-chip ${prefs.ctxTree ? "on" : ""}" data-ctx="ctxTree">${icon("tree", 13)}Estructura</button>
    </div>
    <div class="or-go">
      <small>${n === 1 ? t("1 agente") : t("{0} agentes", n)} · ${prefs.mode === "chain" ? t("en cadena") : t("{0} en paralelo", prefs.concurrency)}</small>
      <button class="btn primary or-start" data-act="start">${icon("rocket", 17)}<span>Iniciar misión</span></button>
    </div>
  </section>`;
}

function jobHtml(job, { kind = "task", title = "", index = 0 } = {}) {
  const a = agentById(job.agentId);
  const live = job.status === "running";
  const files = job.status === "done" ? extractFiles(job.output) : [];
  const body = job.error
    ? `<p class="or-err">${esc(job.error)}</p>`
    : live
      ? `<pre class="or-live">${esc(tail(job.output)) || '<span class="typing"><i></i><i></i><i></i></span>'}</pre>`
      : job.output ? `<div class="md or-md">${renderMd(job.output).html}</div>` : "";
  return `<article class="or-job ${kind} ${job.status}" data-job="${esc(job.id || kind)}" style="--c:${esc(a?.color || "var(--accent)")}">
    <header>
      ${avatar(a, "sm")}
      <div class="or-job-t"><b>${esc(title || job.title || "")}</b><small><span data-no-i18n>${esc(a?.name || "")}</span> · <span data-no-i18n>${esc(job.model || (a ? modelOf(a) : ""))}</span>${job.ms ? ` · ${fmtMs(job.ms)}` : ""}</small></div>
      ${statusPill(job.status)}
    </header>
    ${kind === "task" && job.prompt && job.prompt !== mission?.goal ? `<p class="or-job-p">${esc(job.prompt)}</p>` : ""}
    ${kind === "plan" && job.summary ? `<p class="or-job-p">${esc(job.summary)}</p>` : ""}
    ${body && (kind !== "plan" || live || job.error) ? `<div class="or-out ${job.output && job.output.length > 900 && !live ? "clip" : ""}">${body}</div>` : ""}
    ${job.status === "done" || job.status === "error" || job.status === "stopped" ? `<footer>
      ${job.output && job.output.length > 900 ? `<button class="chip" data-job-act="expand" data-i="${index}" data-kind="${kind}">${icon("maximize", 13)}Ver todo</button>` : ""}
      ${job.output ? `<button class="chip" data-job-act="copy" data-i="${index}" data-kind="${kind}">${icon("copy", 13)}Copiar</button>` : ""}
      ${files.length ? `<button class="chip accent" data-job-act="files" data-i="${index}" data-kind="${kind}">${icon("file-plus", 13)}${files.length === 1 ? t("1 archivo") : t("{0} archivos", files.length)}</button>` : ""}
      ${job.output ? `<button class="chip" data-job-act="chat" data-i="${index}" data-kind="${kind}">${icon("sparkles", 13)}Al chat</button>` : ""}
      ${kind === "task" && (job.status === "error" || job.status === "stopped") ? `<button class="chip" data-job-act="retry" data-i="${index}">${icon("reload", 13)}Reintentar</button>` : ""}
    </footer>` : ""}
  </article>`;
}

function tail(text) {
  const lines = String(text || "").split("\n");
  return lines.slice(-10).join("\n");
}

function boardHtml() {
  const m = mission;
  if (!m) return `<section class="or-empty">
    <div class="or-empty-art">${icon("workflow", 34)}</div>
    <b>Varias IA, un solo objetivo</b>
    <p>Configura agentes con distintos proveedores y modelos, escribe el objetivo y el orquestador reparte el trabajo, lo ejecuta en paralelo y combina los resultados. Los archivos que propongan se aplican con revisión de cambios.</p>
  </section>`;
  const tasks = m.tasks || [];
  const done = tasks.filter((x) => x.status === "done").length;
  const steps = tasks.length + (m.mode === "plan" ? 1 : 0) + (m.synth ? 1 : 0);
  const finished = done + (m.plan?.status === "done" ? 1 : 0) + (m.synth?.status === "done" ? 1 : 0);
  const pct = steps ? Math.round((finished / steps) * 100) : m.status === "running" ? 5 : 0;
  const isRun = running?.mission === m;
  return `<section class="or-board">
    <div class="or-mission">
      <div class="or-mission-top">
        ${statusPill(isRun ? "running" : m.status)}
        <small>${esc(t((MODES.find((x) => x.id === m.mode) || MODES[0]).label))} · ${esc(timeAgo(m.created))}${m.ms ? ` · ${fmtMs(m.ms)}` : ""}</small>
      </div>
      <p class="or-mission-goal" data-no-i18n>${esc(m.goal)}</p>
      <div class="or-progress ${isRun ? "run" : ""}"><i style="width:${pct}%"></i></div>
      <div class="or-mission-acts">
        ${isRun ? `<button class="btn small danger" data-act="stop">${icon("stop", 14)}Detener</button>` : `<button class="btn small" data-act="rerun">${icon("reload", 14)}Repetir</button><button class="btn small" data-act="export">${icon("file-down", 14)}Exportar</button>`}
        ${m.ctx?.file ? `<span class="or-ctx-note">${icon("file", 12)}<span data-no-i18n>${esc(basename(m.ctx.file))}</span></span>` : ""}
      </div>
    </div>
    ${m.plan ? jobHtml(m.plan, { kind: "plan", title: t("Plan") }) : ""}
    <div class="or-jobs">${tasks.map((x, i) => jobHtml(x, { index: i })).join("")}</div>
    ${m.synth ? jobHtml(m.synth, { kind: "synth", title: t("Resultado combinado") }) : ""}
  </section>`;
}

export function render() {
  if (!root) return;
  const goal = root.querySelector(".or-goal-in")?.value ?? "";
  const scroll = root.scrollTop;
  root.innerHTML = `<div class="orch">
    <section class="or-head">
      <div class="or-head-t">
        <span class="or-logo">${icon("workflow", 20)}</span>
        <div><b>Orquestador</b><small>Equipo de IA en paralelo</small></div>
      </div>
      <div class="or-head-acts">
        <button class="icon-btn" data-act="history" title="Misiones anteriores">${icon("history")}</button>
        <button class="icon-btn" data-act="settings" title="Ajustes del orquestador">${icon("sliders")}</button>
      </div>
    </section>
    ${agentsHtml()}
    ${composeHtml()}
    ${boardHtml()}
  </div>`;
  const ta = root.querySelector(".or-goal-in");
  if (ta) ta.value = goal;
  root.scrollTop = scroll;
}

function queuePaint(job, now = false) {
  paintQueue.add(job);
  if (now) { clearTimeout(paintTimer); paintTimer = 0; flushPaint(true); return; }
  if (!paintTimer) paintTimer = setTimeout(() => { paintTimer = 0; flushPaint(); }, 90);
}

function flushPaint(full = false) {
  if (!root || !mission) return;
  if (full) { paintQueue.clear(); render(); return; }
  for (const job of paintQueue) {
    const kind = job === mission.plan ? "plan" : job === mission.synth ? "synth" : "task";
    const el = root.querySelector(`[data-job="${CSS.escape(job.id || kind)}"]`);
    if (!el) { render(); break; }
    const live = el.querySelector(".or-live");
    if (live && job.status === "running") {
      live.textContent = tail(job.output);
      continue;
    }
    const idx = kind === "task" ? mission.tasks.indexOf(job) : 0;
    el.outerHTML = jobHtml(job, { kind, index: idx, title: kind === "plan" ? t("Plan") : kind === "synth" ? t("Resultado combinado") : "" });
  }
  paintQueue.clear();
  const bar = root.querySelector(".or-progress i");
  if (bar && mission.tasks) {
    const steps = mission.tasks.length + (mission.mode === "plan" ? 1 : 0) + (mission.synth ? 1 : 0);
    const finished = mission.tasks.filter((x) => x.status === "done").length + (mission.plan?.status === "done" ? 1 : 0) + (mission.synth?.status === "done" ? 1 : 0);
    if (steps) bar.style.width = `${Math.round((finished / steps) * 100)}%`;
  }
}

function jobFrom(el) {
  const kind = el.dataset.kind || "task";
  if (kind === "plan") return mission.plan;
  if (kind === "synth") return mission.synth;
  return mission.tasks[Number(el.dataset.i)];
}

async function onClick(e) {
  const agentBtn = e.target.closest("[data-agent]");
  if (agentBtn) return agentMenu(agentById(agentBtn.dataset.agent));
  const modeBtn = e.target.closest("[data-mode]");
  if (modeBtn) {
    prefs.mode = modeBtn.dataset.mode;
    if ((prefs.mode === "chain" || prefs.mode === "manual") && !prefs.steps.length) applyPreset(PRESETS.find((p) => p.mode === prefs.mode) || PRESETS[0], false);
    savePrefs();
    return render();
  }
  const ctxBtn = e.target.closest("[data-ctx]");
  if (ctxBtn) { prefs[ctxBtn.dataset.ctx] = !prefs[ctxBtn.dataset.ctx]; savePrefs(); ctxBtn.classList.toggle("on", prefs[ctxBtn.dataset.ctx]); return; }
  const del = e.target.closest("[data-step-del]");
  if (del) { prefs.steps.splice(Number(del.dataset.stepDel), 1); savePrefs(); return render(); }
  const jobAct = e.target.closest("[data-job-act]");
  if (jobAct && mission) {
    const job = jobFrom(jobAct);
    const act = jobAct.dataset.jobAct;
    if (act === "copy") { await call("clipboard.set", { text: job.output }); return toast("Copiado"); }
    if (act === "files") return filesMenu(job.output);
    if (act === "retry") return retryTask(job);
    if (act === "chat") { document.dispatchEvent(new CustomEvent("aurelius:ai-import", { detail: { title: mission.goal, text: job.output } })); return; }
    if (act === "expand") { jobAct.closest(".or-job").querySelector(".or-out")?.classList.toggle("clip"); jobAct.remove(); return; }
  }
  const act = e.target.closest("[data-act]")?.dataset.act;
  if (!act) return;
  if (act === "add-agent") return editAgent();
  if (act === "start") return start(root.querySelector(".or-goal-in").value);
  if (act === "stop") return stop();
  if (act === "rerun" && mission) { const m = mission; mission = null; return start(m.goal, m.mode); }
  if (act === "export" && mission) return exportMission(mission);
  if (act === "mic") return dictateGoal();
  if (act === "add-step") { const on = enabled(); prefs.steps.push({ agentId: on[prefs.steps.length % on.length]?.id, prompt: "" }); savePrefs(); return render(); }
  if (act === "presets") return presetsMenu();
  if (act === "history") return historyMenu();
  if (act === "settings") return settingsDialog();
}

function applyPreset(p, rerender = true) {
  const on = enabled();
  prefs.mode = p.mode;
  prefs.steps = p.steps.map(([role, prompt], i) => ({ agentId: (on.find((a) => a.role === role) || on[i % on.length])?.id, prompt: t(prompt) }));
  savePrefs();
  if (rerender) render();
}

async function presetsMenu() {
  const id = await sheet({ title: "Plantillas", items: PRESETS.map((p) => ({ label: p.label, icon: p.mode === "chain" ? "route" : "list-checks", value: p.id, hint: p.mode === "chain" ? t("Cadena") : t("Manual") })) });
  const p = PRESETS.find((x) => x.id === id);
  if (p) applyPreset(p);
}

async function dictateGoal() {
  const text = await listen({ prompt: t("Describe la misión") }).catch((err) => { toast(err.message, { kind: "error" }); return null; });
  if (!text) return;
  const ta = root.querySelector(".or-goal-in");
  ta.value = ta.value ? `${ta.value.trimEnd()} ${text}` : text;
  ta.focus();
}

/** Misión completa como Markdown (objetivo, plan, tareas y resultado). */
export function missionMarkdown(m) {
  const who = (job) => { const a = agentById(job.agentId); return a ? `${a.name} · ${modelOf(a)}` : ""; };
  const section = (title, job) => job ? `## ${title}\n\n_${who(job)}${job.ms ? ` · ${fmtMs(job.ms)}` : ""}_\n\n${job.error ? `> ${job.error}` : (job.output || "").trim()}\n` : "";
  const mode = t((MODES.find((x) => x.id === m.mode) || MODES[0]).label);
  return [
    `# ${t("Misión")}: ${m.goal.split("\n")[0].slice(0, 120)}`,
    "",
    `- **${t("Objetivo")}:** ${m.goal.replace(/\n/g, " ")}`,
    `- **${t("Modo")}:** ${mode}`,
    `- **${t("Fecha")}:** ${new Date(m.created).toLocaleString()}`,
    m.ms ? `- **${t("Duración")}:** ${fmtMs(m.ms)}` : "",
    "",
    section(t("Plan"), m.plan),
    ...(m.tasks || []).map((x) => section(x.title, x)),
    section(t("Resultado combinado"), m.synth)
  ].filter((l) => l !== undefined).join("\n").replace(/\n{3,}/g, "\n\n").trim() + "\n";
}

async function exportMission(m) {
  const act = await sheet({
    title: "Exportar misión",
    items: [
      { label: "Copiar como Markdown", icon: "copy", value: "copy" },
      ...(session.project ? [{ label: "Guardar en el proyecto", icon: "file-down", value: "save", hint: "docs/misiones/…md" }] : [])
    ]
  });
  if (!act) return;
  const md = missionMarkdown(m);
  if (act === "copy") { await call("clipboard.set", { text: md }); return toast("Copiado"); }
  const slug = m.goal.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 48) || "mision";
  const d = new Date(m.created);
  const stamp = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const path = joinPath(session.project, "docs", "misiones", `${stamp}-${slug}.md`);
  await editor.createAndOpen(path, md);
  document.dispatchEvent(new CustomEvent("aurelius:file-created", { detail: { path } }));
  document.dispatchEvent(new CustomEvent("aurelius:show-editor"));
  toast(t("Guardado en {0}", path.slice(session.project.length + 1)));
}

async function historyMenu() {
  if (!missions.length) return toast("Todavía no hay misiones");
  const choice = await sheet({
    title: "Misiones anteriores",
    items: [
      ...missions.map((m, i) => ({ label: m.goal.slice(0, 80), hint: `${t((MODES.find((x) => x.id === m.mode) || MODES[0]).label)} · ${timeAgo(m.created)} · ${t((STATUS[m.status] || STATUS.pending)[0])}`, icon: (STATUS[m.status] || STATUS.pending)[1], value: String(i), raw: true })),
      "-",
      { label: "Borrar historial", icon: "trash", value: "clear", danger: true }
    ]
  });
  if (choice === "clear") {
    if (running) return toast("Espera a que termine la misión");
    missions = [];
    mission = null;
    store(MISSIONS_KEY, []);
    return render();
  }
  if (choice !== null && choice !== undefined && missions[Number(choice)]) { mission = missions[Number(choice)]; render(); }
}

async function settingsDialog() {
  const on = enabled();
  const res = await dialog({
    title: "Ajustes del orquestador",
    fields: [
      { name: "planner", label: "Planificador y síntesis", type: "select", value: planner()?.id, options: on.map((a) => ({ value: a.id, label: `${a.name} · ${modelOf(a)}` })) },
      { name: "concurrency", label: "Agentes a la vez", type: "select", value: String(prefs.concurrency), options: ["1", "2", "3", "4", "6"].map((v) => ({ value: v, label: v })) },
      { name: "maxTasks", label: "Máximo de tareas en modo Auto", type: "select", value: String(prefs.maxTasks), options: ["2", "3", "4", "5", "6", "8"].map((v) => ({ value: v, label: v })) },
      { name: "synth", type: "checkbox", label: "Combinar los resultados al final", value: prefs.synth, help: "El planificador une las respuestas en una sola, con los archivos finales." }
    ],
    ok: "Guardar"
  });
  if (!res) return;
  Object.assign(prefs, { planner: res.planner, concurrency: Number(res.concurrency), maxTasks: Number(res.maxTasks), synth: res.synth });
  savePrefs();
  render();
}

export function init(el) {
  root = el;
  root.addEventListener("click", onClick);
  root.addEventListener("input", (e) => {
    const sp = e.target.dataset.stepPrompt;
    if (sp !== undefined) { prefs.steps[Number(sp)].prompt = e.target.value; savePrefs(); }
  });
  root.addEventListener("change", (e) => {
    const sa = e.target.dataset.stepAgent;
    if (sa !== undefined) { prefs.steps[Number(sa)].agentId = e.target.value; savePrefs(); }
  });
  render();
}

/** Precarga el objetivo (p. ej. desde la voz o la paleta) y opcionalmente lo inicia. */
export function prefill(goal, { run = false } = {}) {
  const ta = root?.querySelector(".or-goal-in");
  if (ta) ta.value = goal;
  if (run) start(goal);
}

export { applyFiles };
