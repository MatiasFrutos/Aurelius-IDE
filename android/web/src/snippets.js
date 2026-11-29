// Fragmentos de código (snippets): incluidos por lenguaje + los del usuario.
// Plantillas con campos de CodeMirror: ${1:nombre} … se recorren con ⇥.

const KEY = "aurelius.mobile.snippets.v1";

const GROUPS = {
  js: ["js", "mjs", "cjs", "jsx", "ts", "tsx", "vue", "svelte"],
  html: ["html", "htm", "vue", "svelte", "php"],
  css: ["css", "scss", "sass", "less"],
  py: ["py"],
  md: ["md", "markdown"],
  sql: ["sql", "psql", "pgsql", "mysql"],
  sh: ["sh", "bash", "zsh"],
  rs: ["rs"],
  go: ["go"]
};

export const BUILTIN = [
  // JavaScript / TypeScript
  { lang: "js", prefix: "log", name: "console.log", body: "console.log(${1:valor});" },
  { lang: "js", prefix: "fn", name: "función", body: "function ${1:nombre}(${2:args}) {\n\t${3}\n}" },
  { lang: "js", prefix: "afn", name: "función async", body: "async function ${1:nombre}(${2:args}) {\n\t${3}\n}" },
  { lang: "js", prefix: "arrow", name: "función flecha", body: "const ${1:nombre} = (${2:args}) => {\n\t${3}\n};" },
  { lang: "js", prefix: "class", name: "clase", body: "class ${1:Nombre} {\n\tconstructor(${2}) {\n\t\t${3}\n\t}\n}" },
  { lang: "js", prefix: "forof", name: "for…of", body: "for (const ${1:item} of ${2:lista}) {\n\t${3}\n}" },
  { lang: "js", prefix: "fori", name: "for con índice", body: "for (let ${1:i} = 0; ${1:i} < ${2:n}; ${1:i}++) {\n\t${3}\n}" },
  { lang: "js", prefix: "if", name: "if", body: "if (${1:condición}) {\n\t${2}\n}" },
  { lang: "js", prefix: "try", name: "try/catch", body: "try {\n\t${1}\n} catch (${2:err}) {\n\tconsole.error(${2:err});\n}" },
  { lang: "js", prefix: "fetch", name: "fetch JSON", body: "const res = await fetch(${1:\"https://api.ejemplo.com\"});\nif (!res.ok) throw new Error(`HTTP ${res.status}`);\nconst ${2:data} = await res.json();" },
  { lang: "js", prefix: "imp", name: "import", body: "import { ${2:nombre} } from \"${1:módulo}\";" },
  { lang: "js", prefix: "map", name: "array.map", body: "${1:lista}.map((${2:item}) => ${3:item})" },
  { lang: "js", prefix: "timeout", name: "setTimeout", body: "setTimeout(() => {\n\t${1}\n}, ${2:1000});" },
  { lang: "js", prefix: "listener", name: "addEventListener", body: "${1:elemento}.addEventListener(\"${2:click}\", (${3:e}) => {\n\t${4}\n});" },
  // HTML
  { lang: "html", prefix: "html5", name: "documento HTML5", body: "<!doctype html>\n<html lang=\"${1:es}\">\n<head>\n\t<meta charset=\"utf-8\" />\n\t<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\" />\n\t<title>${2:Título}</title>\n</head>\n<body>\n\t${3}\n</body>\n</html>" },
  { lang: "html", prefix: "link", name: "hoja de estilos", body: "<link rel=\"stylesheet\" href=\"${1:style.css}\" />" },
  { lang: "html", prefix: "script", name: "script", body: "<script src=\"${1:app.js}\"></script>" },
  { lang: "html", prefix: "img", name: "imagen", body: "<img src=\"${1:imagen.png}\" alt=\"${2:descripción}\" />" },
  { lang: "html", prefix: "btn", name: "botón", body: "<button type=\"button\">${1:Texto}</button>" },
  { lang: "html", prefix: "form", name: "formulario", body: "<form action=\"${1}\" method=\"${2:post}\">\n\t<label>${3:Nombre} <input name=\"${4:nombre}\" /></label>\n\t<button type=\"submit\">${5:Enviar}</button>\n</form>" },
  // CSS
  { lang: "css", prefix: "center", name: "centrar con flex", body: "display: flex;\nalign-items: center;\njustify-content: center;" },
  { lang: "css", prefix: "grid", name: "grid adaptable", body: "display: grid;\ngrid-template-columns: repeat(auto-fill, minmax(${1:200px}, 1fr));\ngap: ${2:16px};" },
  { lang: "css", prefix: "media", name: "media query", body: "@media (max-width: ${1:768px}) {\n\t${2}\n}" },
  { lang: "css", prefix: "dark", name: "modo oscuro", body: "@media (prefers-color-scheme: dark) {\n\t${1}\n}" },
  { lang: "css", prefix: "trans", name: "transición", body: "transition: ${1:all} ${2:0.2s} ${3:ease};" },
  // Python
  { lang: "py", prefix: "def", name: "función", body: "def ${1:nombre}(${2:args}):\n\t${3:pass}" },
  { lang: "py", prefix: "class", name: "clase", body: "class ${1:Nombre}:\n\tdef __init__(self, ${2:args}):\n\t\t${3:pass}" },
  { lang: "py", prefix: "main", name: "if __name__ == \"__main__\"", body: "if __name__ == \"__main__\":\n\t${1:main()}" },
  { lang: "py", prefix: "for", name: "for", body: "for ${1:item} in ${2:lista}:\n\t${3:pass}" },
  { lang: "py", prefix: "try", name: "try/except", body: "try:\n\t${1:pass}\nexcept ${2:Exception} as ${3:e}:\n\t${4:print(e)}" },
  { lang: "py", prefix: "with", name: "abrir archivo", body: "with open(\"${1:archivo.txt}\", \"${2:r}\", encoding=\"utf-8\") as ${3:f}:\n\t${4:datos = f.read()}" },
  // Markdown
  { lang: "md", prefix: "table", name: "tabla", body: "| ${1:Columna} | ${2:Columna} |\n| --- | --- |\n| ${3} | ${4} |" },
  { lang: "md", prefix: "code", name: "bloque de código", body: "```${1:js}\n${2}\n```" },
  { lang: "md", prefix: "link", name: "enlace", body: "[${1:texto}](${2:https://})" },
  { lang: "md", prefix: "task", name: "tarea", body: "- [ ] ${1:tarea}" },
  // SQL
  { lang: "sql", prefix: "sel", name: "SELECT", body: "SELECT ${1:*}\nFROM ${2:tabla}\nWHERE ${3:condición};" },
  { lang: "sql", prefix: "ins", name: "INSERT", body: "INSERT INTO ${1:tabla} (${2:columnas})\nVALUES (${3:valores});" },
  { lang: "sql", prefix: "upd", name: "UPDATE", body: "UPDATE ${1:tabla}\nSET ${2:columna} = ${3:valor}\nWHERE ${4:condición};" },
  { lang: "sql", prefix: "create", name: "CREATE TABLE", body: "CREATE TABLE ${1:tabla} (\n\tid INTEGER PRIMARY KEY,\n\t${2:nombre} TEXT NOT NULL\n);" },
  // Shell
  { lang: "sh", prefix: "shebang", name: "#!/bin/sh", body: "#!/bin/sh\nset -eu\n\n${1}" },
  { lang: "sh", prefix: "if", name: "if", body: "if [ ${1:condición} ]; then\n\t${2}\nfi" },
  { lang: "sh", prefix: "for", name: "for", body: "for ${1:f} in ${2:*}; do\n\t${3:echo \"$f\"}\ndone" },
  // Rust / Go
  { lang: "rs", prefix: "fn", name: "función", body: "fn ${1:nombre}(${2}) -> ${3:()} {\n\t${4}\n}" },
  { lang: "rs", prefix: "test", name: "test", body: "#[test]\nfn ${1:prueba}() {\n\tassert_eq!(${2}, ${3});\n}" },
  { lang: "go", prefix: "func", name: "función", body: "func ${1:nombre}(${2}) ${3:error} {\n\t${4}\n}" },
  { lang: "go", prefix: "iferr", name: "if err != nil", body: "if err != nil {\n\treturn ${1:err}\n}" }
];

function load() {
  try { return JSON.parse(localStorage.getItem(KEY)) || []; } catch { return []; }
}

export function userSnippets() {
  return load();
}

export function saveUserSnippets(list) {
  try { localStorage.setItem(KEY, JSON.stringify(list)); } catch { /* sin espacio */ }
}

export function groupOf(path) {
  const ext = String(path || "").split(".").pop().toLowerCase();
  for (const [g, exts] of Object.entries(GROUPS)) if (exts.includes(ext)) return g;
  return "";
}

/** Snippets aplicables a una ruta (los del usuario primero). "*" = cualquier lenguaje. */
export function forPath(path) {
  const groups = new Set();
  const ext = String(path || "").split(".").pop().toLowerCase();
  for (const [g, exts] of Object.entries(GROUPS)) if (exts.includes(ext)) groups.add(g);
  return [...load(), ...BUILTIN].filter((s) => s.lang === "*" || groups.has(s.lang));
}

export const LANG_OPTIONS = [
  { value: "*", label: "Cualquiera" },
  ...Object.keys(GROUPS).map((g) => ({ value: g, label: g.toUpperCase() }))
];
