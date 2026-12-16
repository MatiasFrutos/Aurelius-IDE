// Pruebas de la lógica pura de las herramientas «más» (tipos, SQL, contraste, SVG, minificar, .env,
// subredes, commits, clamp() y Unicode).
// Uso: node android/tests/unit/tools-more.test.mjs
import assert from "node:assert/strict";
import * as M from "../../web/src/tools-more.js";

let n = 0;
const t = (name, fn) => { fn(); n++; console.log("ok -", name); };

const USERS = JSON.stringify([
  { id: 1, userName: "ana", email: "a@x.dev", score: 9.5, active: true, tags: ["a"], address: { city: "Lima", zip: null }, created_at: "2026-01-02T10:00:00Z" },
  { id: 2, userName: "luis", email: null, score: 7, active: false, tags: [], address: { city: "Quito", zip: "170" }, nick: "lu", created_at: "2026-01-03T11:30:00Z" }
]);

t("tipos: TypeScript combina objetos y marca opcionales", () => {
  const ts = M.jsonToTypes(USERS, "ts", "User");
  assert.match(ts, /^export type UserList = User\[\];/);
  assert.match(ts, /export interface User \{/);
  assert.match(ts, /  id: number;/);
  assert.match(ts, /  email: string \| null;/);
  assert.match(ts, /  nick\?: string;/);
  assert.match(ts, /  address: Address;/);
  assert.match(ts, /export interface Address \{\n  city: string;\n  zip: string \| null;\n\}/);
  assert.match(ts, /  tags: string\[\];/);
  assert.match(M.jsonToTypes('{"a-b": 1, "list": [{"x": 1}, {"x": "y"}]}', "ts"), /"a-b": number;[\s\S]*list: List\[\];[\s\S]*x: string \| number;/);
  assert.equal(M.jsonToTypes("42", "ts"), "export type Root = number;");
  assert.throws(() => M.jsonToTypes("{nope", "ts"), /JSON no válido/);
});

t("tipos: Zod", () => {
  const z = M.jsonToTypes(USERS, "zod", "User");
  assert.match(z, /^import \{ z \} from "zod";/);
  assert.ok(z.indexOf("AddressSchema = z.object") < z.indexOf("UserSchema = z.object"), "dependencias primero");
  assert.match(z, /id: z\.number\(\)\.int\(\),/);
  assert.match(z, /score: z\.number\(\),/);
  assert.match(z, /email: z\.string\(\)\.nullable\(\),/);
  assert.match(z, /nick: z\.string\(\)\.optional\(\),/);
  assert.match(z, /export const UserListSchema = z\.array\(UserSchema\);/);
});

t("tipos: Rust con serde", () => {
  const r = M.jsonToTypes(USERS, "rust", "User");
  assert.match(r, /^use serde::\{Deserialize, Serialize\};/);
  assert.match(r, /#\[derive\(Debug, Clone, Serialize, Deserialize\)\]\npub struct User \{/);
  assert.match(r, /    #\[serde\(rename = "userName"\)\]\n    pub user_name: String,/);
  assert.match(r, /    pub id: i64,/);
  assert.match(r, /    pub score: f64,/);
  assert.match(r, /    pub email: Option<String>,/);
  assert.match(r, /    pub tags: Vec<String>,/);
  assert.match(r, /#\[serde\(default, skip_serializing_if = "Option::is_none"\)\]\n    pub nick: Option<String>,/);
  assert.match(M.jsonToTypes('{"type": 1}', "rust"), /#\[serde\(rename = "type"\)\]\n    pub type_: i64,/);
});

t("tipos: Go y Python", () => {
  const g = M.jsonToTypes(USERS, "go", "User");
  assert.match(g, /^type UserList \[\]User/);
  assert.match(g, /\tID +int64 +`json:"id"`/);
  assert.match(g, /\tEmail +\*string +`json:"email"`/);
  assert.match(g, /\tNick +string +`json:"nick,omitempty"`/);
  assert.match(g, /\tAddress +Address +`json:"address"`/);
  const p = M.jsonToTypes(USERS, "python", "User");
  assert.match(p, /from dataclasses import dataclass/);
  assert.match(p, /@dataclass\nclass Address:\n    city: str\n    zip: str \| None/);
  assert.match(p, /    user_name: str  # "userName"/);
  assert.match(p, /    nick: str \| None = None\n/);
  // los campos con valor por defecto van al final
  const user = p.slice(p.indexOf("class User:"));
  assert.ok(user.indexOf("nick") > user.indexOf("created_at"));
  assert.match(p, /UserList = list\[User\]$/);
});

t("JSON → SQL (PostgreSQL)", () => {
  const sql = M.jsonToSql(USERS, { dialect: "postgres", table: "users", pk: "id" });
  assert.match(sql, /^CREATE TABLE users \(\n  id INTEGER PRIMARY KEY,/);
  assert.match(sql, /"userName" TEXT NOT NULL/);
  assert.match(sql, /score DOUBLE PRECISION NOT NULL/);
  assert.match(sql, /active BOOLEAN NOT NULL/);
  assert.match(sql, /tags JSONB NOT NULL/);
  assert.match(sql, /email TEXT,/);
  assert.match(sql, /created_at TIMESTAMPTZ NOT NULL/);
  assert.match(sql, /INSERT INTO users \(id, "userName", email, score, active, tags, address, created_at, nick\) VALUES\n  \(1, 'ana', 'a@x\.dev', 9\.5, TRUE, '\["a"\]', '\{"city":"Lima","zip":null\}', '2026-01-02T10:00:00Z', NULL\),/);
});

t("JSON → SQL (SQLite y MySQL, escapes)", () => {
  const rows = [{ name: "O'Brien \\ x", ok: true, n: 3000000000, d: "2026-05-01", "order": 1 }];
  const lite = M.jsonToSql(rows, { dialect: "sqlite", table: "t", pk: "id" });
  assert.match(lite, /id INTEGER PRIMARY KEY AUTOINCREMENT/);
  assert.match(lite, /\('O''Brien \\ x', 1, 3000000000, '2026-05-01', 1\)/);
  assert.match(lite, /"order" INTEGER NOT NULL/);
  const my = M.jsonToSql(rows, { dialect: "mysql", table: "my table" });
  assert.match(my, /^CREATE TABLE `my table` \(/);
  assert.match(my, /name VARCHAR\(255\) NOT NULL/);
  assert.match(my, /n BIGINT NOT NULL/);
  assert.match(my, /d DATE NOT NULL/);
  assert.match(my, /`order` INT NOT NULL/);
  assert.match(my, /\('O''Brien \\\\ x', TRUE, 3000000000, '2026-05-01', 1\)/);
  assert.match(M.jsonToSql([{ at: "2026-01-02T10:00:00Z" }], { dialect: "mysql" }), /'2026-01-02 10:00:00'/);
  assert.throws(() => M.jsonToSql("[1,2]"), /objeto/);
  assert.throws(() => M.jsonToSql("[]"), /vacío/);
  // varios INSERT por lotes
  const many = M.jsonToSql(Array.from({ length: 5 }, (_, i) => ({ i })), { batch: 2 });
  assert.equal((many.match(/INSERT INTO/g) || []).length, 3);
});

t("contraste WCAG", () => {
  const w = M.parseCssColor("#fff"), b = M.parseCssColor("black");
  assert.equal(Math.round(M.contrastRatio(w, b) * 100) / 100, 21);
  assert.deepEqual(M.parseCssColor("rgb(255 0 0 / 50%)"), { r: 255, g: 0, b: 0 });
  assert.deepEqual(M.parseCssColor("hsl(120, 100%, 25%)"), { r: 0, g: 128, b: 0 });
  assert.equal(M.parseCssColor("nope"), null);
  const r = M.contrastRatio(M.parseCssColor("#767676"), w);
  assert.ok(r > 4.5 && r < 4.6);
  assert.deepEqual(M.wcagLevels(r), { aaNormal: true, aaLarge: true, aaaNormal: false, aaaLarge: true, ui: true });
  assert.equal(M.wcagLevels(4.499).aaNormal, false);
  const fg = M.parseCssColor("#38bdf8"), bg = M.parseCssColor("#ffffff");
  const s = M.suggestForeground(fg, bg, 4.5);
  assert.match(s, /^#[0-9a-f]{6}$/);
  assert.ok(M.contrastRatio(M.parseCssColor(s), bg) >= 4.5);
  const s7 = M.suggestForeground(fg, M.parseCssColor("#0b0c10"), 7);
  assert.ok(M.contrastRatio(M.parseCssColor(s7), M.parseCssColor("#0b0c10")) >= 7);
  assert.equal(M.suggestForeground(b, w, 4.5), "#000000");
  assert.equal(M.suggestForeground(M.parseCssColor("#777"), M.parseCssColor("#777"), 7), null);
});

const SVG = `<?xml version="1.0" encoding="UTF-8"?>
<!-- Creado con Inkscape -->
<svg xmlns="http://www.w3.org/2000/svg" xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape" xmlns:sodipodi="x" width="24.000" height="24" viewBox="0 0 24 24" version="1.1" inkscape:version="1.2">
  <metadata><rdf:RDF><cc:Work/></rdf:RDF></metadata>
  <sodipodi:namedview id="nv" pagecolor="#fff"/>
  <g class="icon" style="fill: none; stroke-width: 2">
    <path d="M 3.14159 2.71828 L 10.123456,20.5" stroke-linecap="round" inkscape:label="x"/>
    <circle cx="12.0001" cy="12" r="3.33333" fill-opacity=".5"/>
  </g>
</svg>`;

t("SVG: optimizar", () => {
  const o = M.svgOptimize(SVG, { decimals: 2 });
  assert.doesNotMatch(o, /inkscape|sodipodi|metadata|<!--|<\?xml|version=/);
  assert.match(o, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" width="24" height="24" viewBox="0 0 24 24">/);
  assert.match(o, /d="M 3.14 2.72 L 10.12,20.5"/);
  assert.match(o, /cx="12" cy="12" r="3.33" fill-opacity="0.5"/);
  assert.match(o, /style="fill:none;stroke-width:2"/);
  assert.match(o, /<\/g><\/svg>$/);
  assert.ok(M.byteSize(o) < M.byteSize(SVG));
  assert.match(M.svgOptimize(SVG, { decimals: 0 }), /d="M 3 3 L 10,21"/);
  assert.throws(() => M.svgOptimize("<div></div>"), /SVG/);
});

t("SVG: data URI y JSX", () => {
  const uri = M.svgDataUri('<svg viewBox="0 0 2 2"><path d="M0 0h2" fill="#f00"/></svg>');
  assert.equal(uri, "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 2 2'%3E%3Cpath d='M0 0h2' fill='%23f00'/%3E%3C/svg%3E");
  assert.doesNotMatch(M.svgDataUri(`<svg font-family="'A'"></svg>`), /"/);
  const jsx = M.svgToJsx(M.svgOptimize(SVG), "mi icono");
  assert.match(jsx, /^export default function MiIcono\(props\) \{\n  return \(\n    <svg /);
  assert.match(jsx, /viewBox="0 0 24 24" \{\.\.\.props\}>/);
  assert.match(jsx, /<g className="icon" style=\{\{ fill: "none", strokeWidth: 2 \}\}>/);
  assert.match(jsx, /strokeLinecap="round" \/>/);
  assert.match(jsx, /fillOpacity="0.5" \/>/);
  assert.match(jsx, /\n    <\/svg>\n  \);\n\}\n$/);
  assert.equal(M.styleToObject("--x: 1; background-color:red"), '{ "--x": 1, backgroundColor: "red" }');
  assert.match(M.svgToJsx('<svg xmlns:xlink="x"><use xlink:href="#a" data-id="1" aria-label="b"/></svg>'), /<use xlinkHref="#a" data-id="1" aria-label="b" \/>/);
});

t("minificar CSS / HTML / JSON / SQL", () => {
  const css = "/* c */\na  >  b , .c { color : red ; margin: 0 auto; content: \"a  ;  b\"; }\n@media (max-width : 600px) { .x:hover { top: 1px } }";
  assert.equal(M.minifyCss(css), 'a>b,.c{color:red;margin:0 auto;content:"a  ;  b"}@media (max-width:600px){.x:hover{top:1px}}');
  const pretty = M.beautifyCss(M.minifyCss(css));
  assert.equal(pretty, 'a>b, .c {\n  color: red;\n  margin: 0 auto;\n  content: "a  ;  b";\n}\n\n@media (max-width:600px) {\n  .x:hover {\n    top: 1px;\n  }\n}');
  assert.match(M.minifyCss("a { width: calc(100% - 2px) }"), /calc\(100% - 2px\)/);
  const html = `<!doctype html>\n<html>\n  <head>\n    <style>\n      p { color : red; }\n    </style>\n  </head>\n  <body>\n    <!-- comentario -->\n    <p>Hola   <b>mundo</b> !</p>\n    <pre>  a\n   b</pre>\n  </body>\n</html>`;
  assert.equal(M.minifyHtml(html), "<!doctype html><html><head><style>p{color:red}</style></head><body><p>Hola <b>mundo</b> !</p><pre>  a\n   b</pre></body></html>");
  assert.equal(M.minifyJson('{ "a": [1, 2],\n "b": "x y" }'), '{"a":[1,2],"b":"x y"}');
  assert.equal(M.beautifyJson('{"a":1}'), '{\n  "a": 1\n}');
  assert.throws(() => M.minifyJson("{a}"), /JSON no válido/);
  assert.equal(M.minifySql("SELECT a,  b -- c\nFROM t\nWHERE x = 'it''s  ok' AND y IN ( 1, 2 ) /* z */ ;"), "SELECT a,b FROM t WHERE x='it''s  ok' AND y IN(1,2);");
  assert.equal(M.minifySql("SELECT a - -1"), "SELECT a - -1");
  const r = M.minify(css, "css");
  assert.equal(r.before, M.byteSize(css));
  assert.ok(r.saved > 0 && r.pct > 0);
  assert.throws(() => M.minify("x", "sql", "pretty"), /CSS y JSON/);
  assert.equal(M.formatBytes(512), "512 B");
  assert.equal(M.formatBytes(2048), "2.00 KB");
});

const ENV = `# Base de datos
export DB_HOST=localhost
DB_PASS="p@ss \\"x\\"\\nline"
API_KEY='abc # no es comentario'
EMPTY=
1BAD=x
DB_HOST=127.0.0.1 # duplicada
CERT="-----BEGIN-----
abc
-----END-----"
PORT=8080 # puerto
sin igual`;

t(".env: analizar", () => {
  const { entries, problems } = M.parseEnv(ENV);
  assert.deepEqual(entries.map((e) => e.key), ["DB_HOST", "DB_PASS", "API_KEY", "EMPTY", "1BAD", "DB_HOST", "CERT", "PORT"]);
  assert.equal(entries[0].exported, true);
  assert.equal(entries[1].value, 'p@ss "x"\nline');
  assert.equal(entries[2].value, "abc # no es comentario");
  assert.deepEqual(entries[3].issues, ["Vacía"]);
  assert.deepEqual(entries[4].issues, ["Nombre no válido"]);
  assert.equal(entries[5].value, "127.0.0.1");
  assert.deepEqual(entries[5].issues, ["Duplicada (línea 2)"]);
  assert.equal(entries[6].value, "-----BEGIN-----\nabc\n-----END-----");
  assert.equal(entries[6].line, 8);
  assert.equal(entries[6].endLine, 10);
  assert.equal(entries[7].value, "8080");
  assert.deepEqual(problems, [{ line: 12, msg: "Línea sin «=»" }]);
  assert.match(M.parseEnv('A="sin cerrar\nB=1').problems[0].msg, /Comillas/);
  assert.equal(M.parseEnv("A= # solo comentario").entries[0].value, "");
  assert.equal(M.parseEnv("A=x#y").entries[0].value, "x#y");
});

t(".env: convertir", () => {
  const { entries } = M.parseEnv(ENV);
  const json = JSON.parse(M.envToJson(entries));
  assert.equal(json.DB_HOST, "127.0.0.1");
  assert.equal(json.CERT, "-----BEGIN-----\nabc\n-----END-----");
  const d = M.envToDocker(entries);
  assert.match(d, /^-e DB_HOST=127\.0\.0\.1 \\\n/);
  assert.match(d, /-e 'API_KEY=abc # no es comentario'/);
  const c = M.envToCompose(entries);
  assert.match(c, /^environment:\n  DB_HOST: "127\.0\.0\.1"\n/);
  assert.match(c, /  1BAD: x\n/);
  assert.match(c, /  EMPTY: ""/);
  assert.match(c, /  PORT: "8080"/);
  assert.match(c, /  CERT: "-----BEGIN-----\\nabc\\n-----END-----"/);
  const ex = M.envExample(ENV);
  assert.equal(M.envExample("K='v' # nota\nL=\"a\\\"b\" # otra"), "K= # nota\nL= # otra");
  assert.equal(ex, "# Base de datos\nexport DB_HOST=\nDB_PASS=\nAPI_KEY=\nEMPTY=\n1BAD=\nDB_HOST= # duplicada\nCERT=\nPORT= # puerto\nsin igual");
});

t("subredes IPv4", () => {
  const i = M.cidrInfo("192.168.1.130/26");
  assert.equal(i.network, "192.168.1.128");
  assert.equal(i.broadcast, "192.168.1.191");
  assert.equal(i.first, "192.168.1.129");
  assert.equal(i.last, "192.168.1.190");
  assert.equal(i.hosts, 62);
  assert.equal(i.mask, "255.255.255.192");
  assert.equal(i.wildcard, "0.0.0.63");
  assert.equal(i.maskBinary, "11111111.11111111.11111111.11000000");
  assert.equal(i.cls, "C");
  assert.match(i.scope, /Privada/);
  assert.deepEqual(M.cidrInfo("10.1.2.3 255.0.0.0").cidr, "10.0.0.0/8");
  assert.equal(M.cidrInfo("8.8.8.8/255.255.255.255").hosts, 1);
  assert.equal(M.cidrInfo("8.8.8.8/32").scope, "Pública");
  assert.equal(M.cidrInfo("1.2.3.4/31").hosts, 2);
  assert.equal(M.cidrInfo("0.0.0.0/0").total, 4294967296);
  assert.equal(M.cidrInfo("172.20.0.1/16").scope, "Privada (RFC 1918)");
  assert.throws(() => M.cidrInfo("10.0.0.1"), /máscara/);
  assert.throws(() => M.cidrInfo("10.0.0.1 255.0.255.0"), /Máscara no válida/);
  assert.throws(() => M.cidrInfo("300.0.0.1/8"), /no válida/);
  assert.throws(() => M.cidrInfo("10.0.0.1/33"), /entre 0 y 32/);
  const s = M.cidrSplit("10.0.0.0/24", 3);
  assert.equal(s.prefix, 26);
  assert.equal(s.count, 4);
  assert.deepEqual(s.subnets.map((x) => x.cidr), ["10.0.0.0/26", "10.0.0.64/26", "10.0.0.128/26", "10.0.0.192/26"]);
  assert.equal(s.subnets[1].last, "10.0.0.126");
  assert.throws(() => M.cidrSplit("10.0.0.0/31", 4), /No caben/);
  assert.equal(M.cidrSplit("10.0.0.0/8", 1024, 100).subnets.length, 100);
});

t("commit convencional", () => {
  const m = M.buildCommit({ type: "feat", scope: "api", breaking: true, breakingNote: "el endpoint /v1 desaparece", subject: "nuevo login con OAuth", body: "Se añade el flujo PKCE. ".repeat(6).trim(), footer: "12, #15" });
  const [header, , body] = m.split("\n");
  assert.equal(header, "feat(api)!: nuevo login con OAuth");
  assert.ok(body.length <= 72);
  assert.match(m, /\n\nBREAKING CHANGE: el endpoint \/v1 desaparece\nCloses #12, #15$/);
  assert.equal(M.buildCommit({ type: "fix", subject: "typo" }), "fix: typo");
  assert.equal(M.normalizeFooter("Refs: abc"), "Refs: abc");
  assert.deepEqual(M.commitWarnings({ type: "fix", subject: "Arregla algo." }), ["La descripción no debería terminar en punto", "La descripción suele empezar en minúscula"]);
  assert.ok(M.commitWarnings({ type: "feat", subject: "x".repeat(80) }).includes("La primera línea supera 72 caracteres"));
  assert.ok(M.commitWarnings({ type: "feat", subject: "" }).includes("Falta la descripción"));
  assert.equal(M.COMMIT_TYPES.length, 11);
});

t("tipografía fluida", () => {
  const c = M.fluidClamp({ minSize: 1, maxSize: 1.5, minVw: 360, maxVw: 1280, unit: "rem", root: 16 });
  assert.equal(c.css, "clamp(1rem, 0.8043rem + 0.8696vw, 1.5rem)");
  assert.equal(c.at(200), 16);
  assert.equal(c.at(2000), 24);
  assert.ok(Math.abs(c.at(820) - 20) < 1e-9);
  const px = M.fluidClamp({ minSize: 16, maxSize: 24, minVw: 320, maxVw: 1200, unit: "px" });
  assert.equal(px.css, "clamp(16px, 13.09px + 0.9091vw, 24px)");
  const down = M.fluidClamp({ minSize: 40, maxSize: 20, minVw: 320, maxVw: 1200, unit: "px" });
  assert.match(down.css, /^clamp\(20px, [\d.]+px - [\d.]+vw, 40px\)$/);
  assert.equal(M.fluidClamp({ minSize: 1, maxSize: 1, unit: "rem" }).css, "1rem");
  assert.throws(() => M.fluidClamp({ minSize: 1, maxSize: 2, minVw: 900, maxVw: 400 }), /viewport mínimo/);
  const s = M.typeScale({ minSize: 1, maxSize: 1.25, ratio: 1.25, up: 3, down: 1, unit: "rem" });
  assert.deepEqual(s.steps.map((x) => x.name), ["--step--1", "--step-0", "--step-1", "--step-2", "--step-3"]);
  assert.match(s.css, /^:root \{\n  --step--1: clamp\(0\.8rem, /);
  assert.match(s.css, /  --step-0: clamp\(1rem, [^;]+, 1\.25rem\);/);
  assert.ok(Math.abs(s.steps[4].max - 20 * 1.25 ** 3) < 1e-9);
});

t("inspector Unicode", () => {
  const txt = "a b​c‮﻿раураl 👨‍👩‍👧 ❤️ “x” \u{E0041}";
  const rows = M.inspectChars(txt);
  const by = (cp) => rows.find((r) => r.cp === cp);
  assert.equal(by(0xa0).name, "NO-BREAK SPACE");
  assert.equal(by(0xa0).kind, "space");
  assert.equal(by(0xa0).html, "&nbsp;");
  assert.equal(by(0xa0).utf8, "C2 A0");
  assert.equal(by(0x200b).kind, "invisible");
  assert.equal(by(0x202e).kind, "bidi");
  assert.equal(by(0xfeff).name, "ZERO WIDTH NO-BREAK SPACE (BOM)");
  assert.equal(by(0x0440).kind, "confusable");
  assert.equal(by(0x0440).lookalike, "p");
  assert.equal(by(0x1f468).js, "\\u{1F468}");
  assert.equal(by(0x1f468).utf8, "F0 9F 91 A8");
  assert.equal(by(0xe0041).name, "TAG A");
  assert.equal(by(0xe0041).kind, "invisible");
  // el ZWJ y el selector de variación del emoji no son sospechosos
  assert.ok(rows.filter((r) => r.cp === 0x200d).every((r) => !r.suspicious));
  assert.equal(rows.find((r) => r.cp === 0xfe0f).suspicious, false);
  assert.equal(M.inspectChars("\t")[0].name, "CHARACTER TABULATION (TAB)");
  assert.equal(M.inspectChars("\x07")[0].kind, "control");
  assert.equal(M.inspectChars("A")[0].js, "\\u0041");
  assert.equal(M.inspectChars("&")[0].html, "&amp;");
  assert.equal(M.inspectChars("é")[0].group, "letra");
  const st = M.unicodeStats(txt);
  assert.equal(st.invisible, 4);
  assert.equal(st.spaces, 1);
  assert.equal(st.confusable, 7);
  const clean = M.cleanInvisible(txt);
  assert.equal(clean, "a bcраураl 👨‍👩‍👧 ❤️ “x” ");
  assert.equal(M.cleanInvisible(txt, { confusables: true }), "a bcpaypal 👨‍👩‍👧 ❤️ \"x\" ");
  assert.equal(M.inspectChars("abcdef", 3).length, 3);
});

console.log(`\n${n} grupos de pruebas OK`);
