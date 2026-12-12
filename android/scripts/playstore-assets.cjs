#!/usr/bin/env node
// Genera los recursos gráficos de Google Play en android/playstore/:
//   icon-512.png, feature-graphic.jpg y capturas de móvil y tablet.
//
// Requisitos: interfaz compilada (npm run android:web), Playwright con Chromium y git.
// Uso: node android/scripts/playstore-assets.cjs
//
// Levanta tres servidores locales: la interfaz (con el sistema de archivos simulado del
// navegador), una IA compatible con OpenAI que responde un texto fijo y un servidor Git HTTP.
const fs = require("fs");
const os = require("os");
const path = require("path");
const http = require("http");
const { spawn, execSync } = require("child_process");
const { chromium } = require("playwright");
const { files: SEED, aiAnswer, orchPlan, orchTask, orchSynth } = require("./playstore-seed.cjs");

const HERE = path.resolve(__dirname, "..");
const WWW = path.join(HERE, "app/src/main/assets/www");
const OUT = path.join(HERE, "playstore");
const SHOTS = path.join(OUT, "screenshots");
const P_UI = 1441, P_AI = 1442, P_GIT = 1443;

if (!fs.existsSync(path.join(WWW, "index.html"))) {
  console.error("Falta la interfaz compilada: ejecuta antes npm run android:web");
  process.exit(1);
}

/* ------------------------------------------------------------------ servidores */

const MIME = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".woff2": "font/woff2", ".svg": "image/svg+xml", ".png": "image/png", ".json": "application/json" };
const ui = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split("?")[0]);
  if (p === "/") p = "/index.html";
  const f = path.join(WWW, path.normalize(p));
  if (!f.startsWith(WWW) || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { "content-type": MIME[path.extname(f)] || "application/octet-stream" });
  fs.createReadStream(f).pipe(res);
});

const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*", "access-control-expose-headers": "*" };
const ai = http.createServer((req, res) => {
  if (req.method === "OPTIONS") { res.writeHead(204, cors); return res.end(); }
  let body = "";
  req.on("data", (d) => { body += d; });
  req.on("end", async () => {
    res.writeHead(200, { ...cors, "content-type": "text/event-stream" });
    // Orquestador: plan en JSON, tareas y una síntesis lenta (para captarla en marcha).
    const synth = body.includes("Combina los resultados");
    const text = body.includes("Responde SOLO con JSON") ? orchPlan : synth ? orchSynth : body.includes("orquestador") ? orchTask(body) : aiAnswer;
    for (const part of text.match(/[\s\S]{1,24}/g)) {
      res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: part } }] })}\n\n`);
      await new Promise((r) => setTimeout(r, synth ? 120 : 4));
    }
    res.end("data: [DONE]\n\n");
  });
});

const gitRoot = fs.mkdtempSync(path.join(os.tmpdir(), "aurelius-git-"));
const git = http.createServer((req, res) => {
  if (req.method === "OPTIONS") { res.writeHead(204, cors); return res.end(); }
  const [p, qs = ""] = req.url.split("?");
  const cgi = spawn("git", ["http-backend"], { env: { ...process.env, GIT_PROJECT_ROOT: gitRoot, GIT_HTTP_EXPORT_ALL: "1", PATH_INFO: p, REQUEST_METHOD: req.method, QUERY_STRING: qs, CONTENT_TYPE: req.headers["content-type"] || "", REMOTE_USER: "demo" } });
  req.pipe(cgi.stdin);
  let head = Buffer.alloc(0), done = false;
  cgi.stdout.on("data", (chunk) => {
    if (done) return res.write(chunk);
    head = Buffer.concat([head, chunk]);
    const i = head.indexOf("\r\n\r\n");
    if (i < 0) return;
    const hdrs = { ...cors };
    let status = 200;
    for (const l of head.slice(0, i).toString().split("\r\n")) {
      const k = l.slice(0, l.indexOf(":")).trim(), v = l.slice(l.indexOf(":") + 1).trim();
      if (k.toLowerCase() === "status") status = parseInt(v, 10); else hdrs[k] = v;
    }
    res.writeHead(status, hdrs);
    done = true;
    res.write(head.slice(i + 4));
  });
  cgi.on("close", () => res.end());
});

function prepareRepo() {
  const work = path.join(gitRoot, "work");
  const sh = (c, cwd = work) => execSync(c, { cwd, stdio: "pipe", env: { ...process.env, GIT_AUTHOR_NAME: "Lucía Martín", GIT_AUTHOR_EMAIL: "lucia@ejemplo.dev", GIT_COMMITTER_NAME: "Lucía Martín", GIT_COMMITTER_EMAIL: "lucia@ejemplo.dev" } });
  execSync(`git init -q --bare -b main ${path.join(gitRoot, "portfolio.git")}`);
  execSync(`git -C ${path.join(gitRoot, "portfolio.git")} config http.receivepack true`);
  fs.mkdirSync(work);
  sh("git init -q -b main");
  const steps = [
    ["feat: estructura inicial del portfolio", ["portfolio/index.html", "portfolio/README.md"]],
    ["feat(css): tema oscuro con degradados", ["portfolio/css/theme.css"]],
    ["feat: utilidades de formato de precios", ["portfolio/js/utils.js"]],
    ["feat(cart): carrito con persistencia local", ["portfolio/js/cart.js"]]
  ];
  for (const [msg, list] of steps) {
    for (const f of list) {
      const dest = path.join(work, f.replace(/^portfolio\//, ""));
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.writeFileSync(dest, SEED[f]);
    }
    sh(`git add -A && git commit -qm ${JSON.stringify(msg)}`);
  }
  sh(`git remote add origin ${path.join(gitRoot, "portfolio.git")} && git push -q origin main`);
}

/* ------------------------------------------------------------------ utilidades de captura */

const listen = (srv, port) => new Promise((r) => srv.listen(port, "127.0.0.1", r));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function seedScript(theme = "dark") {
  const mock = {};
  for (const [k, v] of Object.entries(SEED)) if (!k.startsWith("portfolio/")) mock[k] = v;
  return ({ mock, theme, aiPort, lang }) => {
    if (localStorage.getItem("aurelius.seeded")) return;
    localStorage.setItem("aurelius.seeded", "1");
    localStorage.setItem("aurelius.mobile.lang", lang || "es");
    localStorage.setItem("aurelius.mobile.mockfs", JSON.stringify(mock));
    localStorage.setItem("aurelius.mobile.session.v1", JSON.stringify({ project: "api-tienda", tabs: [], active: "", cursors: {}, expanded: ["portfolio/js"], view: "home", recent: [] }));
    localStorage.setItem("aurelius.mobile.settings.v1", JSON.stringify({ theme, fontSize: 13.5 }));
    localStorage.setItem("aurelius.mobile.git.v1", JSON.stringify({ name: "Lucía Martín", email: "lucia@ejemplo.dev" }));
    localStorage.setItem("aurelius.mobile.ai.v1", JSON.stringify({ provider: "custom", providers: { custom: { apiKey: "demo", baseUrl: `http://127.0.0.1:${aiPort}/v1`, model: "claude-opus-5-5" } } }));
    // Equipo del orquestador (todos contra la IA simulada).
    localStorage.setItem("aurelius.mobile.agents.v1", JSON.stringify([
      { id: "a1", name: "Claude Opus", provider: "custom", model: "claude-opus-5-5", role: "architect", custom: "", color: "#a78bfa", on: true },
      { id: "a2", name: "GPT-5", provider: "custom", model: "gpt-5", role: "coder", custom: "", color: "#34d399", on: true },
      { id: "a3", name: "Gemini", provider: "custom", model: "gemini-2.5-pro", role: "tester", custom: "", color: "#38bdf8", on: true },
      { id: "a4", name: "Llama local", provider: "custom", model: "llama3.3", role: "docs", custom: "", color: "#f59e0b", on: true }
    ]));
    localStorage.setItem("aurelius.mobile.orch.v1", JSON.stringify({ mode: "plan", planner: "a1", concurrency: 3 }));
  };
}

async function newPage(browser, viewport, dpr, theme) {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: dpr, hasTouch: true, isMobile: viewport.width < 800, locale: "es-ES", colorScheme: "dark" });
  const page = await ctx.newPage();
  const mock = {};
  for (const [k, v] of Object.entries(SEED)) if (!k.startsWith("portfolio/")) mock[k] = v;
  await page.addInitScript(seedScript(theme), { mock, theme, aiPort: P_AI });
  await page.goto(`http://127.0.0.1:${P_UI}/`);
  await page.waitForFunction(() => performance.getEntriesByName("aurelius-ready").length);
  await sleep(500);
  return page;
}

async function clonePortfolio(page) {
  await page.click('[data-nav="home"]');
  await page.click('[data-home="clone"]');
  await page.fill('.dialog input[name="url"]', `http://127.0.0.1:${P_GIT}/portfolio.git`);
  await page.click(".dialog button[type=submit]");
  await page.waitForFunction(() => document.querySelector(".toasts")?.innerText.includes("Clonado"), null, { timeout: 30000 });
  await page.evaluate(() => {
    document.querySelector(".toasts")?.remove();
    // Para las capturas, el remoto se muestra como un repositorio de GitHub.
    const f = JSON.parse(localStorage.getItem("aurelius.mobile.mockfs"));
    f["portfolio/.git/config"] = f["portfolio/.git/config"].replace(/url = .*/, "url = https://github.com/lucia-dev/portfolio.git");
    localStorage.setItem("aurelius.mobile.mockfs", JSON.stringify(f));
  });
  await page.reload();
  await page.waitForFunction(() => performance.getEntriesByName("aurelius-ready").length);
  await sleep(400);
}

async function open(page, name) {
  await page.click('[data-act="palette"]');
  await page.keyboard.type(name);
  await sleep(350);
  await page.keyboard.press("Enter");
  await sleep(700);
}

async function clean(page, keepFocus = false) {
  await page.evaluate((keep) => { document.querySelector(".toasts")?.remove(); if (!keep) document.activeElement?.blur?.(); }, keepFocus);
  await sleep(250);
}

/* ------------------------------------------------------------------ composición con titulares */

async function frame(browser, rawPng, title, subtitle, out) {
  const page = await browser.newPage({ viewport: { width: 1080, height: 2160 }, deviceScaleFactor: 1 });
  const img = `data:image/png;base64,${fs.readFileSync(rawPng).toString("base64")}`;
  await page.setContent(`<!doctype html><html><head><style>
    body{margin:0;width:1080px;height:2160px;overflow:hidden;font-family:"Inter",system-ui,sans-serif;color:#e9ecf4;
      background:radial-gradient(70% 40% at 85% 8%,#a78bfa38,transparent 70%),radial-gradient(70% 40% at 10% 30%,#38bdf830,transparent 70%),linear-gradient(180deg,#121625,#07080d)}
    .t{position:absolute;left:84px;right:84px;top:118px}
    h1{margin:0;font-size:76px;line-height:1.06;letter-spacing:-.025em;font-weight:800}
    h1 span{background:linear-gradient(90deg,#38bdf8,#a78bfa);-webkit-background-clip:text;color:transparent}
    p{margin:22px 0 0;font-size:36px;line-height:1.35;color:#a9b1c6;font-weight:450}
    .phone{position:absolute;left:110px;top:500px;width:860px;height:1720px;border-radius:84px;background:#05060a;padding:22px;
      box-shadow:0 0 0 2px #ffffff1f,0 50px 120px -20px #000,inset 0 0 0 2px #ffffff10}
    .phone img{width:816px;height:1632px;border-radius:64px;display:block;object-fit:cover;object-position:top}
    .cam{position:absolute;top:44px;left:50%;width:22px;height:22px;margin-left:-11px;border-radius:50%;background:#000;box-shadow:0 0 0 3px #111}
  </style></head><body>
    <div class="t"><h1>${title}</h1><p>${subtitle}</p></div>
    <div class="phone"><img src="${img}"/><div class="cam"></div></div>
  </body></html>`);
  await page.screenshot({ path: out, type: "jpeg", quality: 92 });
  await page.close();
}

async function icon(browser) {
  const page = await browser.newPage({ viewport: { width: 512, height: 512 }, deviceScaleFactor: 1 });
  await page.setContent(`<html><body style="margin:0"><svg width="512" height="512" viewBox="0 0 108 108" xmlns="http://www.w3.org/2000/svg">
    <defs><linearGradient id="bg" x1="14" y1="7" x2="94" y2="101" gradientUnits="userSpaceOnUse"><stop stop-color="#1B2033"/><stop offset="1" stop-color="#0A0C14"/></linearGradient>
    <linearGradient id="pk" x1="36" y1="74" x2="72" y2="38" gradientUnits="userSpaceOnUse"><stop stop-color="#38BDF8"/><stop offset="1" stop-color="#A78BFA"/></linearGradient></defs>
    <rect width="108" height="108" fill="url(#bg)"/>
    <path d="M33 79 L54 33 L75 79" stroke="url(#pk)" stroke-width="9.2" stroke-linecap="round" stroke-linejoin="round" fill="none"/>
    <rect x="44" y="59.5" width="20" height="6.2" rx="3.1" fill="#E9ECF4"/>
  </svg></body></html>`);
  await page.screenshot({ path: path.join(OUT, "icon-512.png"), omitBackground: false });
  await page.close();
}

async function feature(browser, rawPng) {
  const page = await browser.newPage({ viewport: { width: 1024, height: 500 }, deviceScaleFactor: 1 });
  const img = `data:image/png;base64,${fs.readFileSync(rawPng).toString("base64")}`;
  await page.setContent(`<!doctype html><html><head><style>
    body{margin:0;width:1024px;height:500px;overflow:hidden;font-family:system-ui,sans-serif;color:#e9ecf4;
      background:radial-gradient(60% 90% at 90% 10%,#a78bfa40,transparent 70%),radial-gradient(60% 90% at 0% 100%,#38bdf833,transparent 70%),linear-gradient(135deg,#141a2b,#07080d)}
    .logo{position:absolute;left:64px;top:70px;width:84px;height:84px;border-radius:24px;background:linear-gradient(135deg,#1b2033,#0a0c14);box-shadow:0 0 0 1.5px #ffffff22,0 20px 40px -10px #000}
    .logo svg{position:absolute;inset:0}
    h1{position:absolute;left:64px;top:176px;margin:0;font-size:64px;letter-spacing:-.03em;font-weight:800}
    p{position:absolute;left:64px;top:262px;width:520px;margin:0;font-size:26px;line-height:1.35;color:#a9b1c6}
    .chips{position:absolute;left:64px;top:372px;display:flex;gap:10px}
    .chips span{padding:8px 16px;border-radius:999px;border:1px solid #ffffff22;font-size:17px;color:#c3c9d8;background:#ffffff08}
    .phone{position:absolute;right:70px;top:46px;width:300px;height:600px;border-radius:38px;background:#05060a;padding:9px;box-shadow:0 0 0 1.5px #ffffff22,0 30px 80px -10px #000;transform:rotate(-6deg)}
    .phone img{width:282px;height:582px;border-radius:30px;object-fit:cover;object-position:top}
  </style></head><body>
    <div class="logo"><svg viewBox="0 0 108 108"><defs><linearGradient id="g" x1="36" y1="74" x2="72" y2="38" gradientUnits="userSpaceOnUse"><stop stop-color="#38BDF8"/><stop offset="1" stop-color="#A78BFA"/></linearGradient></defs><path d="M33 79 L54 33 L75 79" stroke="url(#g)" stroke-width="9.2" stroke-linecap="round" stroke-linejoin="round" fill="none"/><rect x="44" y="59.5" width="20" height="6.2" rx="3.1" fill="#E9ECF4"/></svg></div>
    <h1>Aurelius IDE</h1>
    <p>Programa en Android con un editor de verdad: Git, IA y vista previa en vivo.</p>
    <div class="chips"><span>Equipo de IA</span><span>Voz</span><span>Git</span><span>50 herramientas</span></div>
    <div class="phone"><img src="${img}"/></div>
  </body></html>`);
  await page.screenshot({ path: path.join(OUT, "feature-graphic.jpg"), type: "jpeg", quality: 92 });
  await page.close();
}

/* ------------------------------------------------------------------ guion */

async function phone(browser) {
  const raw = fs.mkdtempSync(path.join(os.tmpdir(), "aurelius-raw-"));
  const page = await newPage(browser, { width: 390, height: 780 }, 3, "dark");
  const shot = async (name, keep = false) => { await clean(page, keep); const f = path.join(raw, `${name}.png`); await page.screenshot({ path: f }); return f; };
  const shots = {};

  await clonePortfolio(page);
  await page.click('[data-nav="home"]'); await sleep(900);
  shots.home = await shot("home");

  await open(page, "cart.js");
  await page.click('[data-act="palette"]'); await page.keyboard.type(":17"); await page.keyboard.press("Enter"); await sleep(300);
  await page.keyboard.press("End");
  await page.evaluate(() => { document.querySelector(".cm-scroller").scrollTop = 0; window.__aurNative.event("insets", "{\"keyboard\":true}"); });
  shots.editor = await shot("editor", true);
  await page.evaluate(() => window.__aurNative.event("insets", "{\"keyboard\":false}"));

  await page.click('[data-nav="ai"]');
  await page.click('[data-skill="explain"]');
  await sleep(2200);
  shots.ai = await shot("ai");

  // Selecciona el método add() (líneas 15-21) y aplica la mejora de la IA solo ahí.
  await page.click('[data-nav="editor"]');
  await page.click('[data-act="palette"]'); await page.keyboard.type(":15"); await page.keyboard.press("Enter"); await sleep(300);
  await page.keyboard.press("Home");
  for (let k = 0; k < 7; k++) await page.keyboard.press("Shift+ArrowDown");
  await page.keyboard.press("Shift+End");
  await page.click('[data-nav="ai"]');
  await page.click('[data-code-act="replace"] >> nth=-1');
  await sleep(500);
  await page.keyboard.press("Control+s");
  await sleep(600);

  await page.click('[data-nav="home"]'); await page.click('[data-home="git"]');
  await page.waitForSelector(".git-file", { timeout: 20000 });
  await page.fill(".git-msg", "fix(cart): validar la cantidad al añadir productos");
  await sleep(300);
  shots.git = await shot("git");
  await page.click(".git-file-main >> nth=0");
  await sleep(1300);
  shots.diff = await shot("diff");
  await page.click('.diff-head [data-act="close"]');
  await sleep(300);

  await open(page, "index.html");
  await page.click(".run-btn");
  await sleep(1500);
  shots.preview = await shot("preview");

  await page.click('[data-nav="home"]'); await page.click('[data-home="tools"]'); await sleep(500);
  shots.tools = await shot("tools");

  // Orquestador: plan hecho, tareas terminadas y la síntesis escribiéndose.
  await open(page, "cart.js");
  await page.click('[data-nav="ai"]'); await page.click('.ai-head [data-act="orch"]'); await sleep(400);
  await page.fill(".or-goal-in", "Añade cupones de descuento al carrito con tests y documentación");
  await page.click('[data-act="start"]');
  await page.waitForSelector(".or-job.synth.running", { timeout: 20000 });
  await sleep(2600);
  await page.evaluate(() => { const v = document.querySelector('.view[data-view="orch"]'); v.scrollTop = v.querySelector(".or-board").offsetTop - 12; });
  shots.orch = await shot("orch");
  await page.waitForSelector(".or-job.synth.done", { timeout: 60000 });

  // Voz: comandos reconocidos sobre el editor (reconocedor simulado).
  await open(page, "cart.js");
  await page.evaluate(() => {
    window.__voiceMock = ["ir a la línea 15", "duplicar línea", "deshacer", "renombrar qty a cantidad"];
    document.dispatchEvent(new CustomEvent("aurelius:voice", { detail: { mode: "command", autostart: false } }));
    const c = document.querySelector('.voice-panel [data-vact="continuous"]');
    if (!c.checked) c.click();
    document.querySelector(".voice-panel .vc-orb").click();
  });
  await page.waitForFunction(() => document.querySelectorAll(".vc-log li.ok").length >= 4, null, { timeout: 10000 });
  await page.evaluate(() => {
    const panel = document.querySelector(".voice-panel");
    panel.dataset.state = "listening";
    panel.querySelector(".vc-status").textContent = "Escuchando…";
  });
  await sleep(500);
  shots.voice = await shot("voice");
  await page.click('.vc-card [data-vact="close"]');

  const dir = path.join(SHOTS, "phone");
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  const plan = [
    ["editor", "Un <span>editor de verdad</span>, hecho para el móvil", "Resaltado para 100+ lenguajes, autocompletado y teclas extra sobre el teclado."],
    ["home", "Tu espacio de trabajo, <span>en un vistazo</span>", "Proyectos, recientes, plantillas y accesos rápidos."],
    ["orch", "Un <span>equipo de IA</span> trabajando a la vez", "Claude, GPT, Gemini u Ollama: planifican, se reparten las tareas y combinan el resultado."],
    ["voice", "Edita tu código <span>con la voz</span>", "«Ir a la línea 40», «renombrar total a suma» o pídele el cambio a la IA."],
    ["ai", "IA integrada: <span>explica, corrige y crea</span>", "Claude, OpenAI, Gemini, OpenRouter u Ollama. Tus claves, solo en tu teléfono."],
    ["git", "<span>Git</span> en tu bolsillo", "Clona, haz commit, push y pull con GitHub o GitLab."],
    ["preview", "Vista previa <span>en vivo</span>", "Tus webs se recargan solas al guardar. Markdown y JavaScript con consola."],
    ["tools", "<span>50 herramientas</span> para desarrolladores", "JSON → tipos, SQL, Docker, cURL, regex, JWT, subredes, SVG y más. Sin conexión."]
  ];
  let i = 1;
  for (const [key, title, sub] of plan) {
    await frame(browser, shots[key], title, sub, path.join(dir, `${String(i).padStart(2, "0")}-${key}.jpg`));
    i++;
  }
  await feature(browser, shots.editor);
  await page.context().close();
}

async function tablet(browser, folder, viewport, dpr) {
  const page = await newPage(browser, viewport, dpr, "dark");
  const dir = path.join(SHOTS, folder);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  const shot = async (name) => { await clean(page); await page.screenshot({ path: path.join(dir, `${name}.jpg`), type: "jpeg", quality: 92 }); };
  await clonePortfolio(page);
  await open(page, "cart.js");
  await page.click('[data-nav="ai"]');
  await page.click('[data-skill="explain"]');
  await sleep(2200);
  await shot("01-editor-ia");
  await page.click('[data-nav="home"]'); await sleep(900);
  await shot("02-inicio");
  await open(page, "index.html");
  await page.click(".run-btn"); await sleep(1500);
  await shot("03-vista-previa");
  await page.click('[data-nav="home"]'); await page.click('[data-home="tools"]'); await sleep(400);
  await shot("04-herramientas");
  await page.click('[data-nav="ai"]'); await page.click('.ai-head [data-act="orch"]'); await sleep(400);
  await page.fill(".or-goal-in", "Añade cupones de descuento al carrito con tests y documentación");
  await page.click('[data-act="start"]');
  await page.waitForSelector(".or-job.synth.running", { timeout: 20000 });
  await sleep(2600);
  await shot("05-orquestador");
  await page.waitForSelector(".or-job.synth.done", { timeout: 60000 });
  await page.context().close();
}

(async () => {
  prepareRepo();
  await Promise.all([listen(ui, P_UI), listen(ai, P_AI), listen(git, P_GIT)]);
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch();
  try {
    await icon(browser);
    await phone(browser);
    await tablet(browser, "tablet-10", { width: 1280, height: 800 }, 2);
    await tablet(browser, "tablet-7", { width: 1200, height: 750 }, 1.6);
    console.log(`Recursos generados en ${OUT}`);
  } finally {
    await browser.close();
    ui.close(); ai.close(); git.close();
    fs.rmSync(gitRoot, { recursive: true, force: true });
  }
})().catch((err) => { console.error(err); process.exit(1); });
