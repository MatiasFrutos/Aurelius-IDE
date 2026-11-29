// Esquema del archivo (funciones, clases, títulos…) para "ir a símbolo" (@ en la paleta).
// Patrones por lenguaje: rápido y suficiente para navegar en el móvil.

const NOT_METHOD = /^(if|for|while|switch|catch|return|function|else|do|try|with|typeof|new|await|super)$/;

const RULES = {
  js: [
    [/^\s*(?:export\s+)?(?:default\s+)?(?:async\s+)?function\*?\s*([\w$]+)/, "fn"],
    [/^\s*(?:export\s+)?(?:default\s+)?(?:abstract\s+)?class\s+([\w$]+)/, "class"],
    [/^\s*(?:export\s+)?(?:interface|type|enum)\s+([\w$]+)/, "type"],
    [/^\s*(?:export\s+)?(?:const|let|var)\s+([\w$]+)\s*=\s*(?:async\s*)?(?:\([^)]*\)|[\w$]+)\s*=>/, "fn"],
    [/^\s*(?:export\s+)?(?:const|let|var)\s+([\w$]+)\s*=\s*(?:async\s+)?function/, "fn"],
    [/^\s+(?:static\s+|async\s+|get\s+|set\s+|public\s+|private\s+|protected\s+)*([\w$#]+)\s*\([^)]*\)\s*(?::\s*[^{]+)?\{\s*$/, "method"]
  ],
  py: [[/^\s*(?:async\s+)?def\s+(\w+)/, "fn"], [/^\s*class\s+(\w+)/, "class"]],
  rs: [[/^\s*(?:pub(?:\([^)]*\))?\s+)?(?:async\s+)?fn\s+(\w+)/, "fn"], [/^\s*(?:pub\s+)?(?:struct|enum|trait|mod|type)\s+(\w+)/, "type"], [/^\s*impl(?:<[^>]*>)?\s+([\w:<>, ]+?)\s*\{/, "class"]],
  go: [[/^func\s+(?:\([^)]*\)\s*)?(\w+)/, "fn"], [/^type\s+(\w+)/, "type"]],
  java: [[/^\s*(?:public|private|protected|static|final|abstract|\s)*(?:class|interface|enum|record)\s+(\w+)/, "class"], [/^\s+(?:public|private|protected|static|final|synchronized|override|suspend|\s)*(?:fun\s+)?[\w<>\[\], ?]*\s+(\w+)\s*\([^;]*\)\s*(?::\s*[\w<>?]+\s*)?\{?\s*$/, "method"], [/^\s*(?:private\s+|public\s+|internal\s+)?fun\s+(\w+)/, "fn"]],
  php: [[/^\s*(?:public|private|protected|static|\s)*function\s+(\w+)/, "fn"], [/^\s*(?:abstract\s+|final\s+)?class\s+(\w+)/, "class"]],
  rb: [[/^\s*def\s+([\w.?!]+)/, "fn"], [/^\s*(?:class|module)\s+([\w:]+)/, "class"]],
  sh: [[/^\s*(?:function\s+)?([\w-]+)\s*\(\)\s*\{?/, "fn"]],
  css: [[/^\s*([^{}@/][^{]*?)\s*\{\s*$/, "rule"], [/^\s*(@media[^{]*)\{/, "rule"]],
  md: [[/^(#{1,6})\s+(.+)$/, "heading"]],
  html: [[/<(h[1-6])[^>]*>([^<]+)/i, "heading"], [/\sid="([^"]+)"/, "id"]],
  sql: [[/^\s*create\s+(?:or\s+replace\s+)?(?:table|view|function|procedure|index)\s+(?:if\s+not\s+exists\s+)?([\w."]+)/i, "type"]],
  yaml: [[/^([\w-]+):/, "key"]]
};

const ALIAS = { mjs: "js", cjs: "js", jsx: "js", ts: "js", tsx: "js", vue: "js", svelte: "js", kt: "java", kts: "java", cs: "java", scss: "css", less: "css", sass: "css", markdown: "md", htm: "html", bash: "sh", zsh: "sh", yml: "yaml", c: "java", cpp: "java", h: "java", hpp: "java", swift: "java", dart: "java" };

export function symbols(path, text) {
  const ext = (String(path).split(".").pop() || "").toLowerCase();
  const rules = RULES[ALIAS[ext] || ext];
  if (!rules) return [];
  const out = [];
  const lines = text.split("\n");
  let fence = false;
  for (let i = 0; i < lines.length && out.length < 2000; i++) {
    const line = lines[i];
    if ((ALIAS[ext] || ext) === "md" && /^\s*(```|~~~)/.test(line)) { fence = !fence; continue; }
    if (fence || line.length > 400) continue;
    for (const [re, kind] of rules) {
      const m = line.match(re);
      if (!m) continue;
      let name, depth = 0;
      if (kind === "heading") {
        name = (m[2] || "").replace(/[*_`]/g, "").trim();
        depth = (m[1].replace(/\D/g, "") || m[1].length) - 1;
      } else {
        name = m[1].trim();
        if (kind === "method" && NOT_METHOD.test(name)) continue;
        depth = Math.min(4, Math.floor((line.match(/^\s*/)[0].replace(/\t/g, "  ").length) / 2));
      }
      if (!name) continue;
      out.push({ name: name.slice(0, 80), kind, line: i + 1, depth });
      break;
    }
  }
  return out;
}

export const KIND_LABEL = { fn: "función", method: "método", class: "clase", type: "tipo", rule: "regla", heading: "título", id: "id", key: "clave" };
