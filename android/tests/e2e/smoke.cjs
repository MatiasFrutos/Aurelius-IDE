#!/usr/bin/env node
// Prueba E2E de la interfaz (navegador con el puente simulado): editor, formateo, IA en streaming,
// diferencias, herramientas, Emmet, búsqueda y Git contra un servidor real (git http-backend).
// Requisitos: interfaz compilada (npm run android:web), Playwright con Chromium y git.
// Uso: node android/tests/e2e/smoke.cjs
const fs = require("fs");
const os = require("os");
const path = require("path");
const http = require("http");
const { spawn, execSync } = require("child_process");
const { chromium } = require("playwright");

const WWW = path.resolve(__dirname, "../../app/src/main/assets/www");
const P_UI = 1451, P_AI = 1452, P_GIT = 1453;
const MIME = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".woff2": "font/woff2" };
const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*", "access-control-expose-headers": "*" };

let failures = 0;
const ok = (cond, label, extra = "") => {
  console.log(`${cond ? "✓" : "✗"} ${label}${cond ? "" : `  ${extra}`}`);
  if (!cond) failures++;
};

const ui = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split("?")[0]);
  if (p === "/") p = "/index.html";
  const f = path.join(WWW, path.normalize(p));
  if (!f.startsWith(WWW) || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { "content-type": MIME[path.extname(f)] || "application/octet-stream" });
  fs.createReadStream(f).pipe(res);
});

// Respuestas según el encargo: plan del orquestador (JSON), edición por voz y síntesis con archivos.
const PLAN = JSON.stringify({ plan: "Dos partes", tasks: [{ title: "Lógica", agent: "Claude", prompt: "Escribe la función" }, { title: "Documentación", agent: "Personalizado", prompt: "Documenta la función" }] });
const SYNTH = "Resultado final:\n\n```js:src/orq.js\nexport const orq = 42;\n```\n";
const VOICE_EDIT = "```js\n// editado por voz\nlet suma = 1;\nconsole.log(suma);\nconst b = suma + 1;\n```";
function answerFor(body) {
  if (body.includes("Responde SOLO con JSON")) return PLAN;
  if (body.includes("Combina los resultados")) return SYNTH;
  if (body.includes("Aplica esta instrucción")) return VOICE_EDIT;
  return ANSWER;
}
const ANSWER = "Claro:\n\n```js\nif (!data) {\n  return null;\n}\nreturn data.value;\n```\n";
const ai = http.createServer((req, res) => {
  if (req.method === "OPTIONS") { res.writeHead(204, cors); return res.end(); }
  let body = "";
  req.on("data", (d) => { body += d; });
  req.on("end", async () => {
    const anthropic = req.url.includes("/v1/messages");
    res.writeHead(200, { ...cors, "content-type": "text/event-stream" });
    for (const part of answerFor(body).match(/[\s\S]{1,7}/g)) {
      res.write(anthropic
        ? `event: content_block_delta\ndata: ${JSON.stringify({ type: "content_block_delta", delta: { type: "text_delta", text: part } })}\n\n`
        : `data: ${JSON.stringify({ choices: [{ delta: { content: part } }] })}\n\n`);
      await new Promise((r) => setTimeout(r, 5));
    }
    res.end(anthropic ? 'event: message_delta\ndata: {"type":"message_delta","delta":{"stop_reason":"end_turn"}}\n\n' : "data: [DONE]\n\n");
  });
});

const gitRoot = fs.mkdtempSync(path.join(os.tmpdir(), "aurelius-e2e-"));
const git = http.createServer((req, res) => {
  if (req.method === "OPTIONS") { res.writeHead(204, cors); return res.end(); }
  const [p, qs = ""] = req.url.split("?");
  const cgi = spawn("git", ["http-backend"], { env: { ...process.env, GIT_PROJECT_ROOT: gitRoot, GIT_HTTP_EXPORT_ALL: "1", PATH_INFO: p, REQUEST_METHOD: req.method, QUERY_STRING: qs, CONTENT_TYPE: req.headers["content-type"] || "", REMOTE_USER: "e2e" } });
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

const env = { ...process.env, GIT_AUTHOR_NAME: "Srv", GIT_AUTHOR_EMAIL: "s@s", GIT_COMMITTER_NAME: "Srv", GIT_COMMITTER_EMAIL: "s@s" };
const sh = (c, cwd = gitRoot) => execSync(c, { cwd, env, stdio: "pipe", encoding: "utf8" });

function prepareRepo() {
  sh("git init -q --bare -b main demo.git && git -C demo.git config http.receivepack true");
  sh("git clone -q demo.git w 2>/dev/null; true");
  const w = path.join(gitRoot, "w");
  fs.writeFileSync(path.join(w, "README.md"), "# Demo\n");
  fs.mkdirSync(path.join(w, "src"));
  fs.writeFileSync(path.join(w, "src/app.js"), "export const x = 1;\n");
  fs.writeFileSync(path.join(w, "logo.bin"), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 1, 2, 255]));
  sh("git add -A && git commit -qm 'feat: inicio' && git push -q origin main", w);
}

const listen = (srv, port) => new Promise((r) => srv.listen(port, "127.0.0.1", r));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  if (!fs.existsSync(path.join(WWW, "index.html"))) throw new Error("Compila antes la interfaz: npm run android:web");
  prepareRepo();
  await Promise.all([listen(ui, P_UI), listen(ai, P_AI), listen(git, P_GIT)]);
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 412, height: 860 }, hasTouch: true, isMobile: true, acceptDownloads: true });
  const p = await ctx.newPage();
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  await p.addInitScript((port) => {
    if (localStorage.getItem("e2e")) return;
    localStorage.setItem("e2e", "1");
    localStorage.setItem("aurelius.mobile.lang", "es");
    localStorage.setItem("aurelius.mobile.ai.v1", JSON.stringify({ provider: "anthropic", providers: { anthropic: { apiKey: "k", baseUrl: `http://127.0.0.1:${port}` }, custom: { apiKey: "k", baseUrl: `http://127.0.0.1:${port}/v1`, model: "modelo-local" } } }));
    localStorage.setItem("aurelius.mobile.voice.v1", JSON.stringify({ mode: "command", continuous: true }));
    localStorage.setItem("aurelius.mobile.git.v1", JSON.stringify({ name: "E2E", email: "e2e@test" }));
  }, P_AI);
  const text = () => p.evaluate(() => document.querySelector(".cm-content").innerText);
  const openFile = async (name) => { await p.click('[data-act="palette"]'); await p.keyboard.type(name); await sleep(300); await p.keyboard.press("Enter"); await sleep(500); };
  const toastHas = (t, timeout = 20000) => p.waitForFunction((x) => (document.querySelector(".toasts")?.innerText || "").includes(x), t, { timeout });

  try {
    await p.goto(`http://127.0.0.1:${P_UI}/`);
    await p.waitForFunction(() => performance.getEntriesByName("aurelius-ready").length);
    ok(await p.isVisible(".cm-content"), "arranca y abre el README de bienvenida");

    // Editor + formateo
    await p.evaluate(() => {
      const f = JSON.parse(localStorage.getItem("aurelius.mobile.mockfs"));
      f["Bienvenida/feo.js"] = "const  a={b:1};function f( x ){return x*2}";
      f["Bienvenida/q.sql"] = "select a,b from t where x=1";
      f["Bienvenida/e.html"] = "";
      f["Bienvenida/voz.js"] = "let total = 1;\nconsole.log(total);\nconst b = total + 1;\n";
      f["Bienvenida/lineas.txt"] = "pera\nmanzana\npera\n\nbanana  \nuva // TODO: revisar\n";
      localStorage.setItem("aurelius.mobile.mockfs", JSON.stringify(f));
    });
    await p.reload();
    await p.waitForFunction(() => performance.getEntriesByName("aurelius-ready").length);
    await openFile("feo.js");
    await p.click('[data-act="more"]'); await p.click('.sheet-item:has-text("Formatear documento")');
    await p.waitForFunction(() => document.querySelector(".cm-content").innerText.includes("return x * 2;"), null, { timeout: 15000 }).catch(() => {});
    ok((await text()).includes("function f(x) {\n  return x * 2;\n}"), "Prettier formatea JavaScript", await text());
    await openFile("q.sql");
    await p.click('[data-act="more"]'); await p.click('.sheet-item:has-text("Formatear documento")');
    await sleep(1500);
    ok((await text()).startsWith("SELECT\n  a,\n  b\nFROM"), "formatea SQL", await text());

    // Emmet con la tecla Tab de la barra
    await openFile("e.html");
    await p.click(".cm-content"); await p.keyboard.type("ul>li*2");
    await p.evaluate(() => window.__aurNative.event("insets", "{\"keyboard\":true}"));
    await p.click(".kb-key >> nth=0"); await sleep(300);
    ok((await text()).includes("<ul>\n  <li></li>\n  <li></li>\n</ul>"), "Emmet expande con ⇥", await text());
    await p.evaluate(() => window.__aurNative.event("insets", "{\"keyboard\":false}"));

    // IA (Anthropic, streaming) + aplicar respetando la sangría
    await openFile("app.js");
    await p.click('[data-act="palette"]'); await p.keyboard.type(":6"); await p.keyboard.press("Enter"); await sleep(200);
    await p.keyboard.press("End"); await p.keyboard.press("Shift+Home");
    await p.click('[data-nav="ai"]');
    await p.fill(".ai-input", "mejora esto"); await p.click(".ai-send");
    await p.waitForSelector('[data-msg-act="report"]', { timeout: 15000 });
    ok((await p.textContent(".ai-msgs")).includes("return data.value;"), "IA responde en streaming (Anthropic)");
    await p.click('[data-code-act="replace"] >> nth=-1'); await sleep(300);
    const lines = (await text()).split("\n");
    const at = lines.findIndex((l) => l.includes("if (!data)"));
    ok(at >= 0 && lines[at + 1].startsWith(lines[at].match(/^\s*/)[0] + "  return null"), "el código de la IA respeta la sangría", JSON.stringify(lines.slice(at, at + 3)));
    await p.click('[data-nav="ai"]');
    await p.click('[data-msg-act="report"] >> nth=-1').catch(() => {});
    await p.click('.sheet-item:has-text("Información falsa")').catch(() => {});
    ok(await p.isVisible(".msg-note.reported"), "reportar oculta la respuesta de la IA");

    // Herramientas
    const tool = async (id) => { await p.click('[data-nav="home"]'); await p.click('[data-home="tools"]'); await p.click(`[data-tool="${id}"]`); };
    await tool("hash"); await p.fill(".tool-text", "abc"); await p.click('[data-run="0"]'); await sleep(200);
    ok((await p.textContent(".tool-result")) === "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad", "SHA-256");
    await p.click('[data-run="3"]'); await sleep(100);
    ok((await p.textContent(".tool-result")) === "900150983cd24fb0d6963f7d28e17f72", "MD5");
    await tool("csv"); await p.fill(".tool-text", 'a;b\n"x;y";2'); await p.click('[data-run="0"]'); await sleep(100);
    ok((await p.textContent(".tool-result")).replace(/\s/g, "") === '[{"a":"x;y","b":2}]', "CSV → JSON");
    await tool("yaml"); await p.fill(".tool-text", "a:\n  - 1\n  - dos"); await p.click('[data-run="0"]'); await sleep(800);
    ok((await p.textContent(".tool-result")).replace(/\s/g, "") === '{"a":[1,"dos"]}', "YAML → JSON");
    await tool("cron"); await p.fill(".cron-in", "0 9 * * 1-5"); await sleep(100);
    ok((await p.textContent(".cron-desc")).startsWith("A las 09:00, los lunes"), "cron explicado");
    await tool("jwt"); await p.fill(".tool-text", "eyJhbGciOiJIUzI1NiJ9.eyJuYW1lIjoiQW5hIn0.x"); await p.click('[data-run="0"]');
    ok((await p.textContent(".tool-result")).includes('"name": "Ana"'), "JWT");

    // v1.4: snippets, selección, pestañas, papelera, favoritos y herramientas nuevas
    await openFile("app.js");
    await p.click(".cm-content"); await p.keyboard.press("Control+End"); await p.keyboard.press("Enter");
    await p.evaluate(() => window.__aurNative.event("insets", "{\"keyboard\":true}"));
    await p.click('.kb-keys .kb-key[title="Snippets"]'); await p.click('.sheet-item:has-text("log — console.log")'); await sleep(200);
    await p.keyboard.type("total");
    ok((await text()).includes("console.log(total);"), "snippet con campo editable (⚡)");
    await p.keyboard.press("Home"); await p.keyboard.press("Shift+End"); await sleep(200);
    ok(await p.evaluate(() => document.body.classList.contains("has-selection") && getComputedStyle(document.querySelector(".kb-sel")).display !== "none"), "barra de acciones al seleccionar");
    await p.click('.kb-sel .kb-key[title="Aa"]'); await sleep(100);
    ok((await text()).includes("CONSOLE.LOG(TOTAL);"), "acción de selección: mayúsculas");
    await p.keyboard.press("Control+z"); await sleep(100);
    await p.evaluate(() => window.__aurNative.event("insets", "{\"keyboard\":false}"));
    await openFile("style.css");
    ok(await p.evaluate(() => { const b = document.querySelector(".tabs").getBoundingClientRect(), t = document.querySelector(".tab.on").getBoundingClientRect(); return t.left >= b.left - 1 && t.right <= b.right + 1; }), "la pestaña activa siempre queda a la vista");
    await p.keyboard.press("Control+Tab"); await sleep(200);
    ok((await p.textContent(".tab.on .tab-name")) !== "style.css", "Ctrl+Tab cambia de pestaña");
    const tabsBefore = (await p.$$(".tab")).length;
    await p.dispatchEvent('.tab:has-text("style.css")', "contextmenu");
    await p.click('.sheet-item:has-text("Cerrar las demás")'); await sleep(200);
    ok((await p.$$(".tab")).length === 1 && tabsBefore > 1, "menú de pestaña: cerrar las demás");
    await p.click('[data-act="palette"]'); await p.keyboard.type(">Reabrir pestaña"); await sleep(200); await p.keyboard.press("Enter"); await sleep(400);
    ok((await p.$$(".tab")).length === 2, "reabrir pestaña cerrada");
    // Papelera con deshacer + favoritos
    await p.click('[data-act="drawer"]'); await sleep(200);
    await p.click('.ex-row[data-path="Bienvenida/index.html"] .ex-more'); await p.click('.sheet-item:has-text("Eliminar")');
    await toastHas("eliminado", 5000);
    const gone = await p.evaluate(() => !JSON.parse(localStorage.getItem("aurelius.mobile.mockfs"))["Bienvenida/index.html"]);
    await p.click(".toast-action"); await sleep(600);
    const back = await p.evaluate(() => Boolean(JSON.parse(localStorage.getItem("aurelius.mobile.mockfs"))["Bienvenida/index.html"]));
    ok(gone && back, "borrar va a la papelera y se puede deshacer");
    if (!(await p.isVisible(".ex-tree"))) await p.click('[data-act="drawer"]');
    await sleep(200);
    await p.click('.ex-row[data-path="Bienvenida/style.css"] .ex-more'); await p.click('.sheet-item:has-text("Añadir a favoritos")'); await sleep(200);
    await p.evaluate(() => window.AureliusApp.back());
    await p.click('[data-nav="home"]'); await sleep(500);
    ok((await p.textContent(".home")).includes("Favoritos") && await p.isVisible('.file-card.fav:has-text("style.css")'), "favoritos en el inicio");
    // Herramientas nuevas
    const tool2 = async (id) => { await p.click('[data-nav="home"]'); await p.click('[data-home="tools"]'); await p.click(`[data-tool="${id}"]`); };
    await p.click('[data-nav="home"]'); await p.click('[data-home="tools"]'); await sleep(200);
    const allTools = await p.$$eval("[data-tool]", (els) => els.map((e) => e.dataset.tool));
    ok(allTools.length === 50, "50 herramientas en el catálogo", String(allTools.length));
    for (const id of ["types", "sqlgen", "contrast", "svg", "minify", "env", "cidr", "commit", "clamp", "unicode"]) {
      await tool2(id); await sleep(120);
    }
    ok((await p.$$(".tool-body")).length >= 1, "herramientas 1.6: se abren las 10");
    await tool2("calc"); await p.fill(".calc-in", "(0xff + 1) * 2"); await sleep(100);
    ok((await p.$$eval(".calc-out code", (e) => e.map((x) => x.textContent).join(" "))) === "512 0x200 0b1000000000 0o1000", "calculadora de programador");
    await tool2("jsonq"); await p.fill(".tool-text", '{"users":[{"name":"Ana"},{"name":"Luis"}]}'); await p.fill(".jq-path", "users[*].name"); await sleep(100);
    ok((await p.textContent(".tool-result")).replace(/\s/g, "") === '["Ana","Luis"]', "consultar JSON");
    await tool2("aes"); await p.fill(".aes-pass", "clave"); await p.fill(".tool-text", "secreto ñ"); await p.click('[data-aes="enc"]'); await sleep(1500);
    const cipher = await p.textContent(".tool-result");
    await p.fill(".tool-text", cipher); await p.click('[data-aes="dec"]'); await sleep(1500);
    ok(cipher.startsWith("aurelius:aes1:") && (await p.textContent(".tool-result")) === "secreto ñ", "cifrar y descifrar AES");
    await p.fill(".aes-pass", "otra"); await p.fill(".tool-text", cipher); await p.click('[data-aes="dec"]'); await sleep(1500);
    ok((await p.textContent(".tool-result")).includes("Contraseña incorrecta"), "AES con contraseña incorrecta");
    await tool2("md2html"); await p.fill(".tool-text", "# Hola\n\n**negrita** y [enlace](https://x.dev)"); await p.click('[data-run="0"]');
    const html = await p.textContent(".tool-result");
    ok(html.includes("<h1>Hola</h1>") && html.includes('<a href="https://x.dev">enlace</a>'), "Markdown → HTML");
    await tool2("scale"); await sleep(100);
    ok((await p.$$(".sc-sw")).length === 11, "escala de colores 50–950");
    await tool2("shadow"); await sleep(100);
    ok((await p.textContent(".tool-result")).startsWith("box-shadow:"), "generador de sombras");

    // Voz: comandos, renombrar, dictado y edición con IA (reconocedor simulado)
    await openFile("voz.js");
    await p.evaluate(() => { window.__voiceMock = ["ir a la línea 3", "duplicar línea", "renombrar total a suma", "deshacer", "parar"]; document.dispatchEvent(new CustomEvent("aurelius:voice")); });
    await p.waitForFunction(() => document.querySelectorAll(".vc-log li.ok").length >= 5, null, { timeout: 10000 }).catch(() => {});
    const vlog = await p.$$eval(".vc-log li", (els) => els.map((e) => e.innerText));
    ok(vlog.length === 5 && !vlog.some((x) => x.includes("No entendí")), "voz: cinco comandos reconocidos", vlog.join(" / "));
    let vt = await text();
    ok((vt.match(/const b = total \+ 1;/g) || []).length === 2 && !vt.includes("suma"), "voz: duplicar línea y deshacer el renombrado", JSON.stringify(vt));
    await p.evaluate(() => { window.__voiceMock = ["renombrar total a suma"]; });
    await p.click('.vc-orb'); await sleep(400);
    vt = await text();
    ok(!vt.includes("total") && (vt.match(/suma/g) || []).length === 4, "voz: renombrar variable", JSON.stringify(vt));
    await p.click('[data-vmode="dictate"]');
    await p.evaluate(() => { window.__voiceMock = ["console punto log abrir paréntesis suma cerrar paréntesis punto y coma"]; });
    await p.click('.vc-orb'); await sleep(400);
    ok((await text()).includes("console.log(suma);"), "voz: dictado con símbolos", await text());
    await p.click('[data-vmode="command"]');
    await p.evaluate(() => { window.__voiceMock = ["IA, cambia suma por suma y agrega un comentario"]; });
    await p.click('.vc-orb');
    await p.waitForSelector('.diff-overlay [data-act="accept"], [data-act="accept"]', { timeout: 15000 });
    await p.click('[data-act="accept"]'); await sleep(400);
    ok((await text()).startsWith("// editado por voz"), "voz: edición con IA y revisión de cambios", await text());
    await p.click('.vc-card [data-vact="close"]'); await sleep(300);
    ok(!(await p.$(".voice-panel")), "voz: cerrar el panel");

    // Orquestador: 2 agentes, plan automático, tareas en paralelo, síntesis y aplicar archivo
    await p.click('[data-nav="ai"]'); await p.click('.ai-head [data-act="orch"]'); await sleep(300);
    ok((await p.$$(".or-agent:not(.add)")).length === 2, "orquestador: agentes creados desde los proveedores configurados");
    await p.fill(".or-goal-in", "Crea una función de ejemplo");
    await p.click('[data-act="start"]');
    await p.waitForFunction(() => document.querySelector(".or-job.synth.done"), null, { timeout: 20000 }).catch(() => {});
    const jobs = await p.$$eval(".or-job", (els) => els.map((e) => e.className));
    ok(jobs.length === 4 && jobs.every((c) => c.includes("done")), "orquestador: plan, 2 tareas y síntesis completadas", jobs.join(" / "));
    ok((await p.textContent(".or-mission .or-pill")).includes("Listo"), "orquestador: misión completada");
    await p.click('.or-job.synth [data-job-act="files"]'); await p.click('.sheet-item:has-text("Revisar y aplicar")');
    await p.waitForSelector('[data-act="accept"]', { timeout: 10000 }); await p.click('[data-act="accept"]'); await sleep(500);
    ok(await p.evaluate(() => JSON.parse(localStorage.getItem("aurelius.mobile.mockfs"))["Bienvenida/src/orq.js"] === "export const orq = 42;\n"), "orquestador: aplicar el archivo propuesto");
    await p.click('[data-mode="chain"]'); await sleep(200);
    ok((await p.$$(".or-step")).length === 3, "orquestador: plantilla de cadena con 3 pasos");

    // v1.6: exportar misión, marcadores, operaciones con líneas, TODO y estadísticas
    await p.click('.or-mission [data-act="export"]'); await p.click('.sheet-item:has-text("Guardar en el proyecto")'); await sleep(700);
    ok(await p.evaluate(() => Object.entries(JSON.parse(localStorage.getItem("aurelius.mobile.mockfs"))).some(([k, v]) => k.startsWith("Bienvenida/docs/misiones/") && v.startsWith("# Misión") && v.includes("## Resultado combinado") && v.includes("export const orq = 42;"))), "orquestador: exportar la misión a Markdown");
    const cmd = async (label) => { await p.click('[data-act="palette"]'); await p.keyboard.type(">" + label); await sleep(250); await p.keyboard.press("Enter"); await sleep(350); };
    await openFile("lineas.txt");
    await cmd("Quitar líneas duplicadas");
    await cmd("Quitar líneas vacías");
    await cmd("Quitar espacios al final");
    await cmd("Ordenar líneas (A → Z)");
    ok((await text()) === "banana\nmanzana\npera\nuva // TODO: revisar", "líneas: únicas, sin vacías, sin espacios y ordenadas", JSON.stringify(await text()));
    await p.click(".cm-line >> nth=1");
    await cmd("Marcador: poner o quitar");
    await p.click(".cm-line >> nth=3");
    await cmd("Marcador: poner o quitar");
    ok((await p.$$(".cm-bm-line")).length === 2 && (await p.$$(".cm-bm-dot")).length >= 2, "marcadores: dos líneas marcadas", JSON.stringify(await p.evaluate(() => [document.querySelectorAll(".cm-bm-line").length, document.querySelectorAll(".cm-bm-dot").length, localStorage.getItem("aurelius.mobile.bookmarks.v1"), [...document.querySelectorAll(".toast")].map((x) => x.innerText)])));
    await cmd("Marcador siguiente");
    const curLine = await p.evaluate(() => document.querySelector(".cm-activeLine")?.innerText);
    ok(curLine === "manzana", "marcadores: ir al siguiente (vuelve al primero)", curLine);
    ok(JSON.stringify(await p.evaluate(() => JSON.parse(localStorage.getItem("aurelius.mobile.bookmarks.v1") || "{}")["Bienvenida/lineas.txt"])) === "[2,4]", "marcadores: se guardan", await p.evaluate(() => localStorage.getItem("aurelius.mobile.bookmarks.v1")));
    await p.click('[data-nav="search"]'); await p.fill(".search-input", ""); await sleep(200);
    await p.click('[data-preset="todo"]'); await sleep(900);
    ok((await p.$$eval(".hit mark", (els) => els.map((e) => e.textContent))).includes("TODO"), "búsqueda: atajo TODO / FIXME");
    await cmd("Estadísticas del proyecto");
    await p.waitForSelector(".stx-kpis", { timeout: 10000 }).catch(() => {});
    const kp = await p.$$eval(".stx-kpis b", (els) => els.map((e) => e.textContent));
    ok(kp.length === 4 && Number(kp[0].replace(/\D/g, "")) >= 5 && Number(kp[3]) >= 1, "estadísticas del proyecto", kp.join(" / "));
    ok((await p.$$(".stx-lang")).length >= 2, "estadísticas: lenguajes");
    await p.evaluate(() => window.AureliusApp?.back());
    await sleep(300);

    // Búsqueda en el proyecto
    await p.click('[data-nav="search"]'); await p.fill(".search-input", "clicks"); await sleep(800);
    ok((await p.textContent(".search-status")).includes("coincidencias"), "búsqueda en el proyecto");

    // Git: clonar, cambiar, commit, push y pull
    await p.click('[data-nav="home"]'); await p.click('[data-home="clone"]');
    await p.fill('.dialog input[name="url"]', `http://127.0.0.1:${P_GIT}/demo.git`); await p.click(".dialog button[type=submit]");
    await toastHas("Clonado");
    ok(true, "git clone");
    await p.evaluate(() => {
      const f = JSON.parse(localStorage.getItem("aurelius.mobile.mockfs"));
      f["demo/README.md"] += "Línea desde el móvil\n";
      f["demo/src/nuevo.js"] = "export const y = 2;\n";
      localStorage.setItem("aurelius.mobile.mockfs", JSON.stringify(f));
    });
    await p.reload(); await p.waitForFunction(() => performance.getEntriesByName("aurelius-ready").length);
    await p.click('[data-nav="home"]'); await p.click('[data-home="git"]');
    await p.waitForSelector(".git-file", { timeout: 20000 });
    ok((await p.$$(".git-file")).length === 2, "git status detecta 2 cambios");
    await p.fill(".git-msg", "feat: desde e2e"); await p.click('[data-git="commit"]');
    await p.waitForSelector(".git-clean", { timeout: 20000 });
    await p.click('[data-git="push"]'); await toastHas("Push completado");
    ok(sh("git -C demo.git log -1 --format=%s%n%an").trim() === "feat: desde e2e\nE2E", "push llega al servidor con el autor correcto");
    ok(sh("git -C demo.git cat-file -p main:logo.bin | od -An -tx1").trim() === "89 50 4e 47 00 01 02 ff", "los archivos binarios se conservan");
    sh("rm -rf w2 && git clone -q demo.git w2 && cd w2 && echo remoto > R.md && git add -A && git commit -qm 'chore: remoto' && git push -q origin main");
    await p.click('[data-git="pull"]'); await toastHas("Pull completado");
    ok(await p.evaluate(() => JSON.parse(localStorage.getItem("aurelius.mobile.mockfs"))["demo/R.md"] === "remoto\n"), "git pull trae los cambios remotos");

    // Exportar configuración (sin claves por defecto) e importarla en otro "dispositivo"
    await p.evaluate(() => {
      const ai = JSON.parse(localStorage.getItem("aurelius.mobile.ai.v1"));
      ai.providers.anthropic.model = "claude-opus-5-5";
      localStorage.setItem("aurelius.mobile.ai.v1", JSON.stringify(ai));
      localStorage.setItem("aurelius.mobile.settings.v1", JSON.stringify({ ...JSON.parse(localStorage.getItem("aurelius.mobile.settings.v1") || "{}"), theme: "amoled", fontSize: 17 }));
    });
    await p.reload(); await p.waitForFunction(() => performance.getEntriesByName("aurelius-ready").length);
    await p.click('[data-act="more"]'); await p.click('.sheet-item:has-text("Ajustes")');
    await p.click('[data-set-act="export"]'); await p.click(".dialog button[type=submit]");
    const [dl] = await Promise.all([p.waitForEvent("download"), p.click('.sheet-item:has-text("Guardar como archivo")')]);
    const exportFile = path.join(gitRoot, "config.json");
    await dl.saveAs(exportFile);
    const exported = JSON.parse(fs.readFileSync(exportFile, "utf8"));
    ok(exported.format === "aurelius-ide/config" && exported.data["aurelius.mobile.settings.v1"].theme === "amoled", "exportar configuración");
    ok(!JSON.stringify(exported).includes('"apiKey"'), "la exportación no incluye claves de API por defecto");
    const ctx2 = await browser.newContext({ viewport: { width: 412, height: 860 } });
    const p2 = await ctx2.newPage();
    p2.on("pageerror", (e) => errors.push(`p2: ${e.message}`));
    await p2.addInitScript(() => { if (!localStorage.getItem("e2e2")) { localStorage.setItem("e2e2", "1"); localStorage.setItem("aurelius.mobile.lang", "es"); localStorage.setItem("aurelius.mobile.ai.v1", JSON.stringify({ provider: "anthropic", providers: { anthropic: { apiKey: "clave-local" } } })); } });
    await p2.goto(`http://127.0.0.1:${P_UI}/`); await p2.waitForFunction(() => performance.getEntriesByName("aurelius-ready").length);
    await p2.click('[data-act="more"]'); await p2.click('.sheet-item:has-text("Ajustes")');
    await p2.click('[data-set-act="import"]');
    const [chooser] = await Promise.all([p2.waitForEvent("filechooser"), p2.click('.sheet-item:has-text("Desde un archivo")')]);
    await chooser.setFiles(exportFile);
    await p2.click(".dialog button[type=submit]");
    await p2.waitForTimeout(1500);
    await p2.waitForFunction(() => performance.getEntriesByName("aurelius-ready").length);
    const imported = await p2.evaluate(() => ({ theme: document.documentElement.dataset.theme, ai: JSON.parse(localStorage.getItem("aurelius.mobile.ai.v1")) }));
    ok(imported.theme === "amoled" && imported.ai.providers.anthropic.model === "claude-opus-5-5", "importar configuración en otro dispositivo");
    ok(imported.ai.providers.anthropic.apiKey === "clave-local", "importar conserva la clave local");
    await ctx2.close();

    // Cambiar de idioma
    await p.click('[data-set-act="lang"]'); await p.click('.sheet-item:has-text("English")');
    await p.waitForTimeout(800);
    await p.waitForFunction(() => performance.getEntriesByName("aurelius-ready").length);
    await p.click('[data-nav="home"]'); await sleep(300);
    ok(await p.evaluate(() => document.documentElement.lang === "en" && document.querySelector('[data-nav="home"] span').textContent === "Home"), "cambiar el idioma a inglés");
    await p.click('[data-act="more"]'); await p.click('.sheet-item:has-text("Settings")');
    await p.click('[data-set-act="lang"]'); await p.click('.sheet-item:has-text("日本語")');
    await p.waitForTimeout(800);
    await p.waitForFunction(() => performance.getEntriesByName("aurelius-ready").length);
    ok(await p.evaluate(() => document.documentElement.lang === "ja"), "cambiar el idioma a japonés");

    ok(errors.length === 0, "sin errores de JavaScript", errors.join(" | "));
  } finally {
    await browser.close();
    ui.close(); ai.close(); git.close();
    fs.rmSync(gitRoot, { recursive: true, force: true });
  }
  console.log(failures ? `\n${failures} comprobación(es) fallida(s)` : "\nTodo correcto");
  process.exit(failures ? 1 : 0);
})().catch((err) => { console.error(err); process.exit(1); });
