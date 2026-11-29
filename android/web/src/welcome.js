// Proyecto de ejemplo que se crea en el primer arranque.
export const WELCOME_PROJECT = "Bienvenida";

/** README de bienvenida para idiomas distintos del español. */
export const WELCOME_README_EN = `# Aurelius IDE for Android

A fast, comfortable code editor built for your phone.

## First steps

- **Files**: tap ☰ or swipe from the left edge. Long-press a file for more options.
- **Run**: with an \`.html\`, \`.md\` or \`.js\` file open, tap ▶ for a live preview.
- **Extra keys**: a bar with ⇥, arrows and symbols appears while you type.
- **Zoom**: pinch the editor to change the font size.
- **AI**: set up Claude, OpenAI, Gemini, OpenRouter or Ollama (on your network) in the *AI* tab.
- **Git**: clone, commit, push and pull from *Home → Git*.
- **Language and backup**: *Settings → Language* and *Settings → Backup*.
`;

export const WELCOME_FILES = {
  "README.md": `# Aurelius IDE para Android

Editor de código rápido y cómodo, pensado para el móvil.

## Primeros pasos

- **Archivos**: toca ☰ o la pestaña *Archivos*. Mantén pulsado un archivo para más opciones.
- **Ejecutar**: con un \`.html\`, \`.md\` o \`.js\` abierto, pulsa ▶ para la vista previa en vivo.
- **Teclas extra**: al escribir aparece una barra con ⇥, flechas y símbolos.
- **Zoom**: pellizca el editor para cambiar el tamaño de letra.
- **IA**: configura Claude, OpenAI, Gemini, OpenRouter u Ollama (en tu red) desde la pestaña *IA*.
- **Terminal**: shell de Android en la carpeta del proyecto.
- **Tus carpetas**: *Proyectos → Importar carpeta del dispositivo* y luego *Guardar en …* para devolver los cambios.

| Acción | Dónde |
| --- | --- |
| Abrir archivo rápido | 🔍 arriba o \`Ctrl+P\` |
| Comandos | \`>\` en la paleta |
| Ir a línea | \`:\` en la paleta |
| Guardar | automático (o \`Ctrl+S\`) |
`,
  "index.html": `<!doctype html>
<html lang="es">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Hola desde Aurelius</title>
  <link rel="stylesheet" href="style.css" />
</head>
<body>
  <main class="card">
    <h1>Hola 👋</h1>
    <p>Edita <code>index.html</code>, <code>style.css</code> o <code>app.js</code> y vuelve a pulsar ▶.</p>
    <button id="btn">Púlsame</button>
    <p id="out"></p>
  </main>
  <script src="app.js"></script>
</body>
</html>
`,
  "style.css": `:root {
  color-scheme: dark;
  --accent: #38bdf8;
}

body {
  margin: 0;
  min-height: 100vh;
  display: grid;
  place-items: center;
  font-family: system-ui, sans-serif;
  background: radial-gradient(circle at 30% 20%, #1b2033, #0a0c14);
  color: #e9ecf4;
}

.card {
  width: min(90vw, 420px);
  padding: 28px;
  border: 1px solid #ffffff1a;
  border-radius: 20px;
  background: #11141f;
}

button {
  padding: 10px 18px;
  border: 0;
  border-radius: 999px;
  background: var(--accent);
  color: #04121c;
  font-weight: 600;
}
`,
  "app.js": `// Pulsa ▶ con este archivo abierto para ejecutarlo y ver la consola.
const btn = document.getElementById("btn");
let clicks = 0;

btn?.addEventListener("click", () => {
  clicks += 1;
  document.getElementById("out").textContent = \`Has pulsado \${clicks} \${clicks === 1 ? "vez" : "veces"}.\`;
});

const fib = (n) => (n < 2 ? n : fib(n - 1) + fib(n - 2));
console.log("Fibonacci(20) =", fib(20));
console.table?.([{ lenguaje: "JavaScript", estado: "listo" }]);
`,
  "scripts/info.sh": `#!/system/bin/sh
# Ejecútalo con ▶ (se abre en la Terminal).
echo "Proyecto: $(pwd)"
echo "Archivos:"
ls -la
`
};
