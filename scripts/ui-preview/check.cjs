// Prueba de humo de la interfaz de escritorio con Tauri simulado (sin compilar Rust).
// Uso: npm run dev (en otra terminal) y luego: node scripts/ui-preview/check.cjs [url]
const fs = require("fs");
const path = require("path");
const { chromium } = require("playwright");

const URL = process.argv[2] || "http://127.0.0.1:1420/";
const MOCK = fs.readFileSync(path.join(__dirname, "mock-tauri.js"), "utf8");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const results = [];
function check(name, ok, detail = "") {
  results.push({ name, ok: Boolean(ok), detail });
  console.log(`${ok ? "✓" : "✗"} ${name}${detail ? ` — ${detail}` : ""}`);
}

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.addInitScript(MOCK);

  const started = Date.now();
  await page.goto(URL);
  await page.waitForSelector(".au-tree__row", { timeout: 15000 });
  check("Arranque: explorador visible", true, `${Date.now() - started} ms`);
  check("Estilo Arcilla por defecto", (await page.getAttribute("html", "data-style")) === "clay");

  // Carpeta perezosa: llega sin hijos y se carga al expandirla.
  const lazyRow = page.locator('.au-tree__row.is-folder:has(.au-tree__name:text-is("node_modules"))');
  check("node_modules llega perezosa", (await lazyRow.locator(".au-tree__count").textContent()).trim() === "…");
  await lazyRow.click();
  await page.waitForSelector('.au-tree__name:text-is("left-pad")', { timeout: 4000 }).catch(() => {});
  check("node_modules se carga al expandirla", await page.locator('.au-tree__name:text-is("left-pad")').count() === 1);
  await page.locator('.au-tree__row.is-folder:has(.au-tree__name:text-is("left-pad"))').click();
  await page.waitForSelector('.au-tree__name:text-is("index.js")', { timeout: 4000 }).catch(() => {});
  check("Subcarpeta perezosa también se carga", await page.locator('.au-tree__name:text-is("index.js")').count() >= 1);

  // Escribir: el estado pasa a "sin guardar" y el contenido no se pierde al cambiar de pestaña.
  await page.locator(".cm-content").click();
  await page.keyboard.press("Control+End");
  await page.keyboard.type("\n// hola desde la prueba");
  await sleep(120);
  const dirty = await page.evaluate(() => document.querySelector("[data-file-state]")?.classList.contains("is-dirty"));
  check("Al escribir se marca como sin guardar", dirty);

  await page.locator('.aurelius-tab__button:has-text("README.md")').click();
  await sleep(300);
  await page.locator('.aurelius-tab__button:has-text("main.js")').click();
  await sleep(300);
  const kept = await page.evaluate(() => document.querySelector(".cm-content")?.textContent.includes("hola desde la prueba"));
  check("El texto escrito sigue al volver a la pestaña", kept);

  // Escribir y cambiar de pestaña en el mismo cuadro (sin esperar) tampoco pierde nada.
  await page.locator(".cm-content").click();
  await page.keyboard.press("Control+End");
  await page.keyboard.type("X");
  await page.locator('.aurelius-tab__button:has-text("README.md")').click();
  await sleep(200);
  await page.locator('.aurelius-tab__button:has-text("main.js")').click();
  await sleep(300);
  const keptFast = await page.evaluate(() => document.querySelector(".cm-content")?.textContent.includes("pruebaX"));
  check("Cambio de pestaña inmediato no pierde la última tecla", keptFast);

  // Lenguaje perezoso: Markdown se resalta al abrir README.md.
  await page.locator('.aurelius-tab__button:has-text("README.md")').click();
  await page.waitForFunction(() => document.querySelector(".cm-content .tok-heading, .cm-content [class*='heading'], .cm-content span[class^='ͼ']"), null, { timeout: 5000 }).catch(() => {});
  const mdTokens = await page.evaluate(() => document.querySelectorAll(".cm-content .cm-line span").length);
  check("Markdown se resalta (lenguaje cargado a pedido)", mdTokens > 0, `${mdTokens} tokens`);

  // Terminal: xterm se carga a pedido.
  await page.locator("#terminal-empty-new-btn").click().catch(() => {});
  await page.waitForSelector(".xterm", { timeout: 8000 }).catch(() => {});
  check("La terminal abre (xterm a pedido)", await page.locator(".xterm").count() > 0);

  check("Sin errores de JavaScript", errors.length === 0, errors.slice(0, 3).join(" | "));
  await browser.close();

  const failed = results.filter((r) => !r.ok);
  console.log(failed.length ? `\n${failed.length} fallaron` : "\nTodo correcto");
  process.exit(failed.length ? 1 : 0);
})();
