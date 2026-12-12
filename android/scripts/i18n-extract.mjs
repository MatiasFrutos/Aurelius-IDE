#!/usr/bin/env node
// Extrae los textos visibles de la interfaz (en español) para traducirlos.
// Usa el parser de Babel incluido en Prettier, así que entiende JS moderno y plantillas anidadas.
// Uso: node android/scripts/i18n-extract.mjs  → android/web/src/i18n/keys.json
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parsers } from "prettier/plugins/babel";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SRC = path.resolve(HERE, "../web/src");
const SKIP_FILES = new Set(["voice-help.js", "tools-extra.js", "snippets.js", "welcome.js", "templates.js", "icons.js", "outline.js", "markdown.js", "native.js", "config.js", "i18n.js"]);

// Clases CSS y palabras de código: no son texto para traducir.
const css = fs.readFileSync(path.join(SRC, "styles.css"), "utf8");
const CODE_WORDS = new Set([...css.matchAll(/\.([a-zA-Z][\w-]*)/g)].map((m) => m[1]));
"div span button input textarea select option label form section pre code b small i h3 h4 p ul ol li mark details summary svg a output true false null undefined on off show hidden active dirty open primary ghost danger small chip".split(" ").forEach((w) => CODE_WORDS.add(w));

// Textos que no se traducen (códigos, nombres técnicos, valores internos).
const DENY = new Set(["a-{0}", "br-{0}", "c{0}", "sh{0}", "t-{0}", "mi-{0}", "nuevo.{0}", "aurelius-config-{0}.json", "aurelius@localhost",
  "Byte", "EEXIST", "ENOENT", "ENOTDIR", "ENOTEMPTY", "ENOTSUP", "gemini-2.5-flash", "Mod-e", "Mod-s", 'type="module"', "unknown[]", "Item", "Root",
  "Dockerfile", "Kotlin", "DELETE", "PATCH", "POST", "HEAD", "A-Z", "Aa", "Ctrl+S", "Ctrl+Shift+O", "Shift+Alt+F", "SHA-1", "SHA-256", "SHA-512",
  "(0xff + 2 ** 10) / 3", "{0}{1}px {2}px {3}px {4}px {5}", "{0}{1}px {2}px {3}px 0px {4}", "0b{0}", "0o{0}", "0x{0}", "AES-GCM", "PBKDF2",
  "aurelius:aes1:", "tools-meta.js no coincide con tools.js", "Ctrl+Shift+T", "Ctrl+Shift+Tab", "Ctrl+Tab", "users[0].name", "Data URI", "Tailwind",
  "Base64", "JSON", "HTML", "JavaScript", "TypeScript", "Markdown", "Python", "MySQL", "PostgreSQL", "SQLite", "OpenAI", "OpenRouter", "Git", "Push", "Pull",
  "Prettier", "Regex", "UUID", "Cron", "Hash", "AMOLED", "Aurelius", "Aurelius AI", "Aurelius IDE", "Tab", "Email", "PascalCase", "6px 0", "URL-safe", "Des-HTML",
  "{0}-{1}-{2}T{3}:{4}", "1.x", "Cargo.toml", "Claude", "docker-compose.yml", "f{0}", "Gemini", "Ollama", "Pipfile", "Postgres", "Redis", "ls -l",
  "sv-verdict {0}", "SQL INSERT", "agentes agents multi orchestrator", "voice ai voz", "voice dictation dictar", "voice voz hablar dictar", "Docker"]);

// 1.6: nombres de lenguajes, atajos, palabras clave de la paleta y código generado por herramientas.
const DENY_16 = new Set(["C#", "C++", "Dart", "Gradle", "Less", "Lua", "Makefile", "Ruby", "SCSS", "Shell", "Svelte", "Swift", "TOML", "Vue", "YAML", "Java",
  "Go", "Rust", "Zod", "React", "JavaScript (JSX)", "TypeScript (TSX)", "Mod-F2", "Shift-F2", "Ctrl+F2", "Shift+F2", "bookmark marcar", "bookmark next",
  "bookmark previous", "bookmarks lista", "lines líneas sort", "stats estadísticas lenguajes líneas", "todo fixme hack pendientes", "sheet sheet-panel {0}",
  "go:{0}", "{0}-{1}.md", "Any", "None", "Field", "Option", "String", "Vec", "Aa Bb", "docker -e", "environment:\n{0}", "xml:space", "Viewport", "Wildcard",
  "Broadcast", "Loopback", "Multicast", "debugger / print", "TODO / FIXME", "Closes #12", "UTF-8", "IP hex", "Hola mundo\u200b — раypal.com “citas” 👋🏽",
  "192.168.1.10/24 o 10.0.0.5 255.255.0.0", "CLAVE=valor"]);
const DENY_16_RE = [/^z\./, /^`json:/, /^\{0\}(\.nullable|Item|List|Schema| \| None| pub | \{1\} \{2\}vw)/, /^export const \{0\}Schema/, /^from __future__/,
  /^list\[/, /^type \{0\}/, /^serde_json/, /^skip_serializing/, /^,omitempty/, /^\\u\{0\}/, /^-e \{0\}/, /^html\|head/, /^ct-score/, /^sus k-/, /^f_\{0\}$/,
  /^F\{0\}$/, /^= None$/, /^\\b\(TODO/, /^\\bdebugger/, /^console\\\./, /^U\+\{0\}$/, /^NUL SOH/];

const keys = new Map(); // texto → archivos

// Renumera {n} a {0},{1}… en orden de aparición.
function renumber(t) {
  let i = 0;
  const map = new Map();
  return t.replace(/\{(\d+)\}/g, (_, n) => { if (!map.has(n)) map.set(n, i++); return `{${map.get(n)}}`; });
}

function add(text, file, markup = false) {
  // En HTML el espacio no importa; en textos de JS se conservan los saltos de línea.
  let t = (markup ? text.replace(/\s+/g, " ") : text.replace(/[ \t]+/g, " ")).trim();
  // En plantillas HTML, un {n} al principio o al final suele ser un ícono u otro elemento.
  if (markup) t = t.replace(/^(\{\d+\}\s*)+/, "").replace(/(\s*\{\d+\})+$/, "").trim();
  t = renumber(t);
  if (/^__|!important|printf|function\(|\(min-width|2-digit|^[A-Z]{10,}$|^[a-z]+\/[\w.+-]+$/.test(t)) return;
  if (/^[\d.\s-]+(px|em|rem|vh|vw|%|ms|s|d)?(\s+[\d.\s-]+(px|em|rem|vh|vw|%))*$/.test(t)) return;
  if (/^\{\d+\}\s*[a-zA-Z%]{1,3}$/.test(t)) return;
  if (/^[^\s]*\/[^\s]*$/.test(t) && !/[áéíóúñ]/.test(t)) return;
  if (!t || !/[A-Za-zÁÉÍÓÚÜÑáéíóúüñ¿¡]/.test(t)) return;
  if (/^[a-z]{2}-[A-Z]{2}$/.test(t) || /^curl\s/.test(t)) return; // códigos de idioma y comandos de ejemplo
  if (/^\{\d+\}$/.test(t)) return;
  if (/^(https?:|mailto:|data:|\.\/|\/|#|\.|\[|@|--|\$)/.test(t)) return;
  const bare = t.replace(/\{\d+\}/g, "").trim();
  if (/[{};=]\s*$|=>|\bfunction\b|^\w+\(|\bvar\(--/.test(bare) && !/[áéíóúñ¿¡]/i.test(bare)) return;
  const words = t.split(/[\s,]+/).filter(Boolean);
  if (words.every((w) => CODE_WORDS.has(w) || /^[a-z]+(-[a-z0-9]+)+$/.test(w) || /^[\w.-]+\.(js|css|html|json|md|ts|sh|py)$/.test(w))) return;
  if (/^[a-z][\w.]*$/.test(t) && !/[áéíóúñ]/.test(t)) return; // identificadores sueltos
  if (/^[A-Z0-9_]+$/.test(t) && t.length < 4) return;
  if (DENY.has(t)) return;
  if (DENY_16.has(t) || DENY_16_RE.some((re) => re.test(t))) return;
  // Herramientas 1.6: nombres Unicode, tipos SQL y fragmentos de código generado (todo en mayúsculas).
  if (file === "tools-more.js" && !/[a-záéíóúñ]/.test(t)) return;
  if (/autocapitalize=|\$\{/.test(t)) return; // restos de atributos y plantillas de código
  if (t === "IA") { keys.set(t, new Set([file])); return; } // sigla visible (pestaña y título)
  if (!keys.has(t)) keys.set(t, new Set());
  keys.get(t).add(file);
}

const ATTRS = /(placeholder|title|aria-label|data-empty|data-label)="([^"]*)"/g;

function fromMarkup(text, file) {
  // Atributos traducibles
  for (const m of text.matchAll(ATTRS)) add(m[2], file, true);
  // Texto entre etiquetas
  const stripped = text.replace(/<[^>]*>/g, "\u0000");
  for (const seg of stripped.split("\u0000")) add(seg, file, true);
}

function walk(node, file) {
  if (!node || typeof node !== "object") return;
  if (Array.isArray(node)) { node.forEach((n) => walk(n, file)); return; }
  if (node.type === "StringLiteral") {
    if (node.value.includes("<")) fromMarkup(node.value, file);
    else add(node.value, file);
  } else if (node.type === "TemplateLiteral") {
    let s = "";
    node.quasis.forEach((q, i) => { s += q.value.cooked ?? q.value.raw; if (i < node.expressions.length) s += `{${i}}`; });
    if (s.includes("<")) fromMarkup(s, file);
    else add(s, file);
  }
  for (const k of Object.keys(node)) {
    if (k === "loc" || k === "start" || k === "end" || k === "extra" || k === "comments" || k === "leadingComments" || k === "trailingComments") continue;
    // Las rutas de import y las claves de objetos no son texto visible.
    if (node.type === "ImportDeclaration" || node.type === "ExportNamedDeclaration" && k === "source") continue;
    if ((node.type === "ObjectProperty" || node.type === "ClassProperty") && k === "key") continue;
    if (node.type === "MemberExpression" && k === "property") continue;
    if (node.type === "CallExpression" && node.callee?.type === "MemberExpression" && ["querySelector", "querySelectorAll", "closest", "getItem", "setItem", "removeItem", "addEventListener", "removeEventListener", "toggle", "add", "remove", "contains", "setAttribute", "getAttribute", "dispatchEvent", "createElement", "matches", "setProperty", "startsWith", "endsWith", "includes", "split", "replace", "join", "padStart", "padEnd", "call", "emit", "run"].includes(node.callee.property?.name) && k === "arguments") {
      // Aun así se recorren argumentos que no son literales simples (p. ej. plantillas dentro de toggle)
      for (const a of node.arguments) if (a.type !== "StringLiteral") walk(a, file);
      continue;
    }
    if (node.type === "CallExpression" && ["$", "$$", "call", "import", "require", "on", "CustomEvent", "Event", "KeyboardEvent", "RegExp", "Error"].includes(node.callee?.name) && k === "arguments") {
      if (node.callee.name === "Error") walk(node.arguments, file);
      else for (const a of node.arguments) if (a.type !== "StringLiteral" && a.type !== "TemplateLiteral") walk(a, file);
      continue;
    }
    if (node.type === "NewExpression" && ["CustomEvent", "RegExp", "Map", "Set", "URL", "KeyboardEvent", "Compartment"].includes(node.callee?.name) && k === "arguments") continue;
    if (node.type === "BinaryExpression" && ["===", "!==", "==", "!="].includes(node.operator)) continue;
    if (node.type === "SwitchCase" && k === "test") continue;
    walk(node[k], file);
  }
}

for (const f of fs.readdirSync(SRC).filter((f) => f.endsWith(".js") && !SKIP_FILES.has(f))) {
  const code = fs.readFileSync(path.join(SRC, f), "utf8");
  const ast = parsers.babel.parse(code, { filepath: f });
  walk(ast.program ?? ast, f);
}

// Mensajes de error de la parte nativa (Java) que acaban en avisos de la interfaz.
const JAVA = path.resolve(HERE, "../app/src/main/java/com/aurelius/ide");
for (const f of fs.readdirSync(JAVA)) {
  const code = fs.readFileSync(path.join(JAVA, f), "utf8");
  for (const m of code.matchAll(/new \w*Exception\("([^"]+)"(\s*\+\s*\w+)?\)/g)) add(m[1] + (m[2] ? "{0}" : ""), f);
}

// Textos de CSS (content: "…") e index.html
for (const m of css.matchAll(/content:\s*"([^"]{3,})"/g)) add(m[1], "styles.css");

// Claves usadas a través de constantes (el análisis estático no las ve).
for (const k of ["Bienvenida"]) add(k, "forzada");
// Descripciones de los snippets incluidos (las plantillas son código y no se traducen).
const { BUILTIN, LANG_OPTIONS } = await import(path.join(SRC, "snippets.js"));
for (const sn of BUILTIN) add(sn.name, "snippets.js");
for (const o of LANG_OPTIONS) add(o.label, "snippets.js");

// tools-extra.js genera contenido (Dockerfile, .gitignore, código) que no se traduce: solo sus
// mensajes de error, los nombres visibles y la tabla de códigos HTTP.
{
  const code = fs.readFileSync(path.join(SRC, "tools-extra.js"), "utf8");
  for (const m of code.matchAll(/throw new Error\((["`])((?:(?!\1).)+)\1\)/g)) {
    if (/^HTTP \$/.test(m[2])) continue;
    add(m[2].replace(/\$\{[^}]+\}/g, "{0}"), "tools-extra.js");
  }
  for (const m of code.matchAll(/\bname: "([^"]*[a-záéíóúñ ][^"]*)"/g)) if (/[áéíóúñ(]|\s/.test(m[1]) && !/^(VS Code)$/.test(m[1])) add(m[1], "tools-extra.js");
  const { HTTP_CODES } = await import(path.join(SRC, "tools-extra.js"));
  for (const [, , name, desc] of HTTP_CODES) { add(name, "tools-extra.js"); add(desc, "tools-extra.js"); }
}

const out = [...keys.keys()].sort((a, b) => a.localeCompare(b, "es"));
fs.mkdirSync(path.join(SRC, "i18n"), { recursive: true });
fs.writeFileSync(path.join(SRC, "i18n/keys.json"), JSON.stringify(out, null, 1) + "\n");
console.log(`${out.length} textos → android/web/src/i18n/keys.json`);
