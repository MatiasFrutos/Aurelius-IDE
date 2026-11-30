#!/usr/bin/env node
// Recorre la interfaz en cada idioma y lista los textos que siguen en español.
// Uso: node android/tests/e2e/i18n-coverage.cjs [códigos…]   (por defecto, todos los idiomas)
// Requisitos: interfaz compilada (npm run android:web) y Playwright con Chromium.
const fs = require("fs");
const path = require("path");
const http = require("http");
const { chromium } = require("playwright");

const SRC = path.resolve(__dirname, "../../web/src/i18n");
const WWW = path.resolve(__dirname, "../../app/src/main/assets/www");
const KEYS = new Set(JSON.parse(fs.readFileSync(path.join(SRC, "keys.json"), "utf8")));
const PORT = 1461;
const MIME = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".woff2": "font/woff2", ".json": "application/json" };

const server = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split("?")[0]);
  if (p === "/") p = "/index.html";
  const f = path.join(WWW, path.normalize(p));
  if (!f.startsWith(WWW) || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { "content-type": MIME[path.extname(f)] || "application/octet-stream" });
  fs.createReadStream(f).pipe(res);
});

// Textos visibles que siguen siendo claves en español (y no son iguales en el idioma destino).
async function collect(page, dict) {
  const texts = await page.evaluate(() => {
    const out = [];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    let n;
    while ((n = walker.nextNode())) {
      const el = n.parentElement;
      if (!el || el.closest(".cm-editor, .md, .term-out, .tool-result, pre, code, textarea, [data-no-i18n], .ex-name, .tab-name")) continue;
      const style = getComputedStyle(el);
      if (style.display === "none" || style.visibility === "hidden") continue;
      const v = n.nodeValue.replace(/\s+/g, " ").trim();
      if (v) out.push(v);
    }
    for (const el of document.querySelectorAll("[placeholder],[title],[aria-label]")) {
      for (const a of ["placeholder", "title", "aria-label"]) { const v = el.getAttribute(a); if (v) out.push(v.trim()); }
    }
    return out;
  });
  // Un texto que ya es una traducción válida (p. ej. «Recortar» en portugués) no cuenta.
  const values = new Set(Object.values(dict));
  return texts.filter((t) => KEYS.has(t) && dict[t] && dict[t] !== t && !values.has(t));
}

async function tour(page, lang, dict) {
  const left = new Set();
  const grab = async () => (await collect(page, dict)).forEach((t) => left.add(t));
  const click = async (sel) => { await page.click(sel, { timeout: 3000 }).catch(() => {}); await page.waitForTimeout(250); };
  const esc = async () => { await page.evaluate(() => { for (let i = 0; i < 3; i++) window.AureliusApp?.back(); }); await page.waitForTimeout(200); };

  for (const nav of ["home", "editor", "search", "terminal", "ai"]) { await click(`[data-nav="${nav}"]`); await grab(); }
  await click('[data-nav="home"]'); await click('[data-home="tools"]'); await grab();
  const tools = await page.$$eval("[data-tool]", (els) => els.map((e) => e.dataset.tool));
  for (const id of tools) {
    await click('[data-nav="home"]'); await click('[data-home="tools"]'); await click(`[data-tool="${id}"]`);
    await page.waitForTimeout(150);
    await grab();
  }
  await click('[data-nav="home"]'); await click('[data-home="git"]'); await page.waitForTimeout(800); await grab();
  await click('[data-act="more"]'); await grab(); await esc();
  await click('[data-act="more"]'); await click('.sheet-item >> nth=-1'); await page.waitForTimeout(300); await grab(); // Ajustes
  await click('[data-act="palette"]'); await page.keyboard.type(">"); await page.waitForTimeout(300); await grab(); await esc();
  await click('[data-act="drawer"]'); await click('[data-act="project-menu"]'); await grab(); await esc(); await esc();
  await click('[data-nav="ai"]'); await click('[data-act="provider"]'); await grab(); await esc();
  return [...left];
}

(async () => {
  const langs = process.argv.slice(2).length ? process.argv.slice(2) : fs.readdirSync(SRC).filter((f) => /^[a-z]{2}\.json$/.test(f)).map((f) => f.slice(0, 2));
  await new Promise((r) => server.listen(PORT, "127.0.0.1", r));
  const browser = await chromium.launch();
  let bad = 0;
  try {
    for (const lang of langs) {
      const dict = JSON.parse(fs.readFileSync(path.join(SRC, `${lang}.json`), "utf8"));
      const ctx = await browser.newContext({ viewport: { width: 412, height: 860 }, hasTouch: true, isMobile: true });
      const page = await ctx.newPage();
      const errors = [];
      page.on("pageerror", (e) => errors.push(e.message));
      await page.addInitScript((l) => { if (!localStorage.getItem("cov")) { localStorage.setItem("cov", "1"); localStorage.setItem("aurelius.mobile.lang", l); } }, lang);
      await page.goto(`http://127.0.0.1:${PORT}/`);
      await page.waitForFunction(() => performance.getEntriesByName("aurelius-ready").length);
      await page.waitForTimeout(500);
      const left = await tour(page, lang, dict);
      const htmlLang = await page.evaluate(() => document.documentElement.lang);
      console.log(`${lang} (${htmlLang}): ${left.length ? `${left.length} textos sin traducir → ${left.slice(0, 12).join(" | ")}` : "todo traducido"}${errors.length ? ` · errores JS: ${errors.join(" | ")}` : ""}`);
      if (left.length || errors.length) bad++;
      await ctx.close();
    }
  } finally {
    await browser.close();
    server.close();
  }
  process.exit(bad ? 1 : 0);
})().catch((err) => { console.error(err); process.exit(1); });
