// Datos de ejemplo para las capturas de Play Store (proyectos, archivos y respuesta de la IA).
const portfolioHtml = `<!doctype html>
<html lang="es">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Lucía Martín · Desarrolladora</title>
  <style>
    :root { --a: #38bdf8; --b: #a78bfa; }
    * { box-sizing: border-box; }
    body { margin: 0; font-family: system-ui, sans-serif; background: #0a0c14; color: #e9ecf4; }
    header { padding: 56px 24px 40px; background: radial-gradient(120% 80% at 100% 0%, #a78bfa33, transparent 60%), radial-gradient(90% 70% at 0% 100%, #38bdf833, transparent 60%); }
    .tag { display: inline-block; padding: 4px 12px; border: 1px solid #ffffff22; border-radius: 999px; font-size: 13px; color: var(--a); }
    h1 { font-size: 38px; line-height: 1.1; margin: 18px 0 10px; letter-spacing: -0.02em; }
    h1 span { background: linear-gradient(90deg, var(--a), var(--b)); -webkit-background-clip: text; color: transparent; }
    p { color: #a4abbd; line-height: 1.6; }
    .btn { display: inline-block; margin-top: 12px; padding: 12px 22px; border-radius: 14px; background: var(--a); color: #04121c; font-weight: 700; text-decoration: none; }
    .grid { display: grid; gap: 14px; padding: 8px 24px 40px; }
    .card { padding: 18px; border-radius: 18px; background: #11141f; border: 1px solid #ffffff12; }
    .card b { display: block; margin-bottom: 6px; }
    .chips { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 10px; }
    .chips i { font-style: normal; font-size: 12px; padding: 3px 10px; border-radius: 999px; background: #ffffff0d; color: #c3c9d8; }
  </style>
</head>
<body>
  <header>
    <span class="tag">Disponible para proyectos</span>
    <h1>Hola, soy <span>Lucía</span>.<br />Creo apps rápidas.</h1>
    <p>Full stack con JavaScript, Rust y bases de datos. Me encanta convertir ideas en productos.</p>
    <a class="btn" href="#">Ver proyectos</a>
  </header>
  <section class="grid">
    <div class="card"><b>Tienda online</b><p>Pagos, inventario y panel en tiempo real.</p><div class="chips"><i>Node</i><i>PostgreSQL</i><i>Stripe</i></div></div>
    <div class="card"><b>App de rutas</b><p>Mapas sin conexión para ciclistas.</p><div class="chips"><i>Tauri</i><i>Rust</i><i>SQLite</i></div></div>
  </section>
</body>
</html>
`;

const appJs = `// Carrito de compras con persistencia local
import { formatPrice } from "./utils.js";

const STORAGE_KEY = "carrito.v2";

export class Cart {
  #items = new Map();

  constructor(storage = localStorage) {
    this.storage = storage;
    const saved = JSON.parse(storage.getItem(STORAGE_KEY) ?? "[]");
    for (const item of saved) this.#items.set(item.id, item);
  }

  add(product, qty = 1) {
    const current = this.#items.get(product.id);
    const next = { ...product, qty: (current?.qty ?? 0) + qty };
    this.#items.set(product.id, next);
    this.#save();
    return next;
  }

  remove(id) {
    this.#items.delete(id);
    this.#save();
  }

  get total() {
    let sum = 0;
    for (const { price, qty } of this.#items.values()) sum += price * qty;
    return sum;
  }

  summary() {
    return \`\${this.#items.size} productos · \${formatPrice(this.total)}\`;
  }

  #save() {
    this.storage.setItem(STORAGE_KEY, JSON.stringify([...this.#items.values()]));
  }
}
`;

const files = {
  "portfolio/index.html": portfolioHtml,
  "portfolio/js/cart.js": appJs,
  "portfolio/js/utils.js": `export const formatPrice = (n) =>\n  new Intl.NumberFormat("es-AR", { style: "currency", currency: "ARS" }).format(n);\n`,
  "portfolio/css/theme.css": `:root {\n  --a: #38bdf8;\n  --b: #a78bfa;\n}\n`,
  "portfolio/README.md": "# Portfolio\n\nSitio personal hecho desde el móvil con **Aurelius IDE**.\n",
  "api-tienda/src/server.js": `import express from "express";\nimport { router as products } from "./routes/products.js";\n\nconst app = express();\napp.use(express.json());\napp.use("/api/products", products);\n\napp.listen(process.env.PORT ?? 3000, () => {\n  console.log("API lista en http://localhost:3000");\n});\n`,
  "api-tienda/src/routes/products.js": `import { Router } from "express";\n\nexport const router = Router();\nconst items = [];\n\nrouter.get("/", (req, res) => res.json(items));\nrouter.post("/", (req, res) => {\n  const item = { id: crypto.randomUUID(), ...req.body };\n  items.push(item);\n  res.status(201).json(item);\n});\n`,
  "api-tienda/package.json": JSON.stringify({ name: "api-tienda", version: "1.0.0", type: "module", scripts: { start: "node src/server.js" }, dependencies: { express: "^4.21.0" } }, null, 2) + "\n",
  "notas/ideas.md": "# Ideas\n\n- [ ] Modo offline\n- [x] Pagos con QR\n"
};

const aiAnswer = `Este archivo define la clase **Cart**, un carrito de compras que se guarda solo en \`localStorage\`:

1. **Constructor**: carga los productos guardados.
2. **add()**: suma cantidades si el producto ya existe.
3. **total**: getter que calcula el importe.
4. **#save()**: método privado que persiste el estado.

Una mejora: validar la cantidad para evitar valores negativos.

\`\`\`js
add(product, qty = 1) {
  if (!Number.isInteger(qty) || qty < 1) {
    throw new RangeError("La cantidad debe ser un entero positivo");
  }
  const current = this.#items.get(product.id);
  const next = { ...product, qty: (current?.qty ?? 0) + qty };
  this.#items.set(product.id, next);
  this.#save();
  return next;
}
\`\`\`
`;

// Orquestador: plan del arquitecto, respuesta de cada agente y síntesis final.
const orchPlan = JSON.stringify({
  plan: "Cupones en tres frentes: lógica, pruebas y documentación.",
  tasks: [
    { title: "Lógica de cupones en Cart", agent: "GPT-5", prompt: "Añade applyCoupon(code) a la clase Cart con porcentaje y monto fijo, validando caducidad y mínimo de compra." },
    { title: "Tests del carrito con cupones", agent: "Gemini", prompt: "Escribe tests con node:test para applyCoupon: válidos, caducados, mínimo no alcanzado y total nunca negativo." },
    { title: "Documentación", agent: "Llama local", prompt: "Documenta los cupones en el README con ejemplos de uso." }
  ]
});

const ORCH_ANSWERS = {
  "Lógica de cupones": "Añado `applyCoupon()` con dos tipos de descuento:\n\n```js:js/coupons.js\nexport const COUPONS = {\n  BIENVENIDA10: { type: \"percent\", value: 10, min: 0 },\n  ENVIO5: { type: \"fixed\", value: 5, min: 30 }\n};\n\nexport function discount(total, code, now = Date.now()) {\n  const c = COUPONS[code];\n  if (!c) throw new Error(\"Cupón no válido\");\n  if (total < c.min) throw new Error(`Mínimo de ${c.min} €`);\n  const off = c.type === \"percent\" ? total * c.value / 100 : c.value;\n  return Math.min(off, total);\n}\n```\n",
  "Tests del carrito": "Cuatro casos cubiertos:\n\n```js:test/coupons.test.js\nimport test from \"node:test\";\nimport assert from \"node:assert/strict\";\nimport { discount } from \"../js/coupons.js\";\n\ntest(\"porcentaje\", () => assert.equal(discount(100, \"BIENVENIDA10\"), 10));\ntest(\"mínimo\", () => assert.throws(() => discount(20, \"ENVIO5\")));\n```\n",
  "Documentación": "## Cupones\n\nUsa `cart.applyCoupon(\"BIENVENIDA10\")` para aplicar un 10 % de descuento. Los cupones de importe fijo exigen un mínimo de compra."
};
const orchTask = (body) => Object.entries(ORCH_ANSWERS).find(([k]) => body.includes(k))?.[1] || aiAnswer;
const orchSynth = "Listo: los tres agentes coinciden. Resumen de los cambios:\n\n1. **js/coupons.js** — cupones de porcentaje e importe fijo, con mínimo de compra.\n2. **Cart.applyCoupon()** — aplica el descuento sin dejar el total en negativo.\n3. **test/coupons.test.js** — 4 pruebas con node:test.\n4. **README** — sección de cupones con ejemplos.\n\n```js:js/coupons.js\nexport const COUPONS = {\n  BIENVENIDA10: { type: \"percent\", value: 10, min: 0 },\n  ENVIO5: { type: \"fixed\", value: 5, min: 30 }\n};\n```\n";

module.exports = { files, aiAnswer, orchPlan, orchTask, orchSynth };
