// Plantillas para "Nuevo proyecto".
const webBase = (title, body, extraHead = "") => `<!doctype html>
<html lang="es">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${title}</title>
  ${extraHead}
</head>
<body>
${body}
</body>
</html>
`;

export const TEMPLATES = [
  {
    id: "web", name: "Web", icon: "globe", desc: "HTML, CSS y JavaScript", open: "index.html",
    files: {
      "index.html": webBase("Mi web", `  <header class="hero">
    <h1>Mi web</h1>
    <p>Edita <code>index.html</code> y pulsa ▶ para la vista previa en vivo.</p>
    <button id="cta">Empezar</button>
  </header>
  <script src="js/app.js"></script>`, `<link rel="stylesheet" href="css/style.css" />`),
      "css/style.css": `:root {
  color-scheme: light dark;
  --accent: #38bdf8;
  font-family: system-ui, sans-serif;
}

body { margin: 0; }

.hero {
  min-height: 100vh;
  display: grid;
  place-content: center;
  text-align: center;
  padding: 24px;
}

button {
  padding: 12px 22px;
  border: 0;
  border-radius: 999px;
  background: var(--accent);
  color: #04121c;
  font-weight: 600;
}
`,
      "js/app.js": `document.getElementById("cta").addEventListener("click", () => {
  alert("¡Funciona!");
});
`
    }
  },
  {
    id: "tailwind", name: "Landing Tailwind", icon: "rocket", desc: "Tailwind por CDN, sin compilar", open: "index.html",
    files: {
      "index.html": webBase("Landing", `  <main class="min-h-screen bg-slate-950 text-slate-100 grid place-items-center p-6">
    <section class="max-w-xl text-center space-y-6">
      <span class="inline-block rounded-full border border-white/10 px-3 py-1 text-xs text-sky-300">Nuevo</span>
      <h1 class="text-4xl font-bold tracking-tight">Lanza tu idea hoy</h1>
      <p class="text-slate-400">Una landing lista para editar desde el móvil con Aurelius IDE.</p>
      <a href="#" class="inline-block rounded-xl bg-sky-400 px-6 py-3 font-semibold text-slate-950">Empezar</a>
    </section>
  </main>`, `<script src="https://cdn.tailwindcss.com"></script>`)
    }
  },
  {
    id: "react", name: "React (sin build)", icon: "atom", desc: "Módulos ES desde esm.sh + htm", open: "app.js",
    files: {
      "index.html": webBase("React", `  <div id="root"></div>
  <script type="module" src="app.js"></script>`, `<link rel="stylesheet" href="style.css" />`),
      "app.js": `import { h, render } from "https://esm.sh/preact@10.24.3";
import { useState } from "https://esm.sh/preact@10.24.3/hooks";
import htm from "https://esm.sh/htm@3.1.1";

const html = htm.bind(h);

function Contador() {
  const [n, setN] = useState(0);
  return html\`
    <main>
      <h1>Contador: \${n}</h1>
      <button onClick=\${() => setN(n + 1)}>Sumar</button>
    </main>
  \`;
}

render(html\`<\${Contador} />\`, document.getElementById("root"));
`,
      "style.css": `body { font-family: system-ui, sans-serif; display: grid; place-items: center; min-height: 100vh; margin: 0; }
button { font-size: 18px; padding: 10px 20px; border-radius: 12px; border: 0; background: #a78bfa; color: #fff; }
`
    }
  },
  {
    id: "node", name: "API Node + Express", icon: "server", desc: "package.json y servidor REST", open: "src/server.js",
    files: {
      "package.json": JSON.stringify({ name: "mi-api", version: "1.0.0", type: "module", scripts: { start: "node src/server.js", dev: "node --watch src/server.js" }, dependencies: { express: "^4.21.0" } }, null, 2) + "\n",
      "src/server.js": `import express from "express";

const app = express();
app.use(express.json());

const items = [];

app.get("/api/items", (req, res) => res.json(items));

app.post("/api/items", (req, res) => {
  const item = { id: items.length + 1, ...req.body };
  items.push(item);
  res.status(201).json(item);
});

const port = process.env.PORT || 3000;
app.listen(port, () => console.log(\`API en http://localhost:\${port}\`));
`,
      "README.md": "# mi-api\n\n```bash\nnpm install\nnpm run dev\n```\n",
      ".gitignore": "node_modules\n.env\n"
    }
  },
  {
    id: "python", name: "Python", icon: "code", desc: "Script con main y tests", open: "main.py",
    files: {
      "main.py": `"""Punto de entrada."""


def saludar(nombre: str) -> str:
    return f"Hola, {nombre}"


def main() -> None:
    print(saludar("mundo"))


if __name__ == "__main__":
    main()
`,
      "test_main.py": `from main import saludar


def test_saludar():
    assert saludar("Ana") == "Hola, Ana"
`,
      "requirements.txt": "pytest\n"
    }
  },
  {
    id: "notes", name: "Notas Markdown", icon: "notebook", desc: "Apuntes con vista previa", open: "notas.md",
    files: {
      "notas.md": `# Notas

- [ ] Tarea pendiente
- Idea importante

## Código

\`\`\`js
console.log("hola");
\`\`\`

Pulsa ▶ para ver la vista previa.
`
    }
  },
  { id: "empty", name: "Vacío", icon: "folder", desc: "Solo un README", open: "README.md", files: { "README.md": "# Proyecto\n" } }
];
