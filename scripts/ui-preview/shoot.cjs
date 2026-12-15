// Capturas de la interfaz de escritorio con Tauri simulado.
// Uso: npm run dev (en otra terminal) y luego: node scripts/ui-preview/shoot.cjs [salida] [url]
const fs = require("fs");
const path = require("path");
const { chromium } = require("playwright");

const OUT = path.resolve(process.argv[2] || "ui-shots");
const URL = process.argv[3] || "http://127.0.0.1:1420/";
const MOCK = fs.readFileSync(path.join(__dirname, "mock-tauri.js"), "utf8");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch();
  const errors = [];
  for (const theme of ["dark", "light"]) {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
    page.on("pageerror", (e) => errors.push(`${theme}: ${e.message}`));
    await page.addInitScript(MOCK);
    await page.addInitScript((t) => { try { localStorage.setItem("aurelius.preview.theme", t); } catch {} }, theme);
    await page.goto(URL);
    await sleep(2500);
    await page.evaluate((t) => { document.documentElement.dataset.theme = t; document.body.dataset.theme = t; }, theme);
    await sleep(400);
    await page.screenshot({ path: path.join(OUT, `${theme}-main.png`) });
    if (theme === "dark" || process.env.ALL_VIEWS) {
      // Otras vistas: cada botón de la barra de actividad y la paleta de comandos.
      const buttons = page.locator(".au-activity__button");
      const count = await buttons.count();
      for (let i = 1; i < count; i += 1) {
        await buttons.nth(i).click({ timeout: 3000 }).catch((e) => errors.push(`vista ${i}: ${e.message.split("\n")[0]}`));
        await sleep(700);
        await page.screenshot({ path: path.join(OUT, `${theme}-view${i}.png`) });
      }
      await buttons.nth(0).click({ timeout: 3000 }).catch(() => {});
      await sleep(300);
      await page.keyboard.press("Control+Shift+P");
      await sleep(600);
      await page.screenshot({ path: path.join(OUT, `${theme}-palette.png`) });
      await page.keyboard.press("Escape");
    }
    await browser.contexts()[0]?.pages();
    await page.close();
  }
  console.log(errors.length ? errors.join("\n") : "sin errores");
  await browser.close();
})();
