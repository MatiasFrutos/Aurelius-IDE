// Formatear documento con Prettier. Se carga bajo demanda (chunks separados):
// no pesa en el arranque y funciona sin conexión.
import { settings } from "./store.js";

const PARSERS = {
  js: ["babel", ["babel", "estree"]], mjs: ["babel", ["babel", "estree"]], cjs: ["babel", ["babel", "estree"]],
  jsx: ["babel", ["babel", "estree"]], ts: ["babel-ts", ["babel", "estree"]], tsx: ["babel-ts", ["babel", "estree"]],
  json: ["json", ["babel", "estree"]], jsonc: ["json", ["babel", "estree"]], json5: ["json5", ["babel", "estree"]],
  css: ["css", ["postcss"]], scss: ["scss", ["postcss"]], less: ["less", ["postcss"]],
  html: ["html", ["html", "babel", "estree", "postcss"]], htm: ["html", ["html", "babel", "estree", "postcss"]],
  vue: ["vue", ["html", "babel", "estree", "postcss"]],
  md: ["markdown", ["markdown"]], markdown: ["markdown", ["markdown"]],
  yml: ["yaml", ["yaml"]], yaml: ["yaml", ["yaml"]]
};

const LOADERS = {
  babel: () => import("prettier/plugins/babel"),
  estree: () => import("prettier/plugins/estree"),
  postcss: () => import("prettier/plugins/postcss"),
  html: () => import("prettier/plugins/html"),
  markdown: () => import("prettier/plugins/markdown"),
  yaml: () => import("prettier/plugins/yaml")
};

function ext(path) {
  return (String(path).split(".").pop() || "").toLowerCase();
}

const SQL_EXT = new Set(["sql", "psql", "pgsql", "mysql"]);

export function canFormat(path) {
  return Boolean(PARSERS[ext(path)]) || SQL_EXT.has(ext(path));
}

export async function format(path, text) {
  if (SQL_EXT.has(ext(path))) {
    const { format: sql } = await import("sql-formatter");
    const language = { psql: "postgresql", pgsql: "postgresql", mysql: "mysql" }[ext(path)] || "sql";
    return `${sql(text, { language, keywordCase: "upper", tabWidth: settings.tabSize }).trimEnd()}\n`;
  }
  const conf = PARSERS[ext(path)];
  if (!conf) throw new Error("No hay formateador para este tipo de archivo");
  const [parser, names] = conf;
  const [prettier, ...plugins] = await Promise.all([import("prettier/standalone"), ...names.map((n) => LOADERS[n]())]);
  return prettier.format(text, {
    parser,
    plugins: plugins.map((p) => p.default || p),
    tabWidth: settings.tabSize,
    printWidth: 100,
    singleQuote: false,
    trailingComma: "none",
    proseWrap: "preserve"
  });
}
