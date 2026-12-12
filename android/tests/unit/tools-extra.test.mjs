// Pruebas de la lógica pura de las herramientas (cURL, semver, chmod, zonas horarias, datos de prueba…).
// Uso: node android/tests/unit/tools-extra.test.mjs
import assert from "node:assert/strict";
import * as X from "../../web/src/tools-extra.js";

let n = 0;
const t = (name, fn) => { fn(); n++; console.log("ok -", name); };

const CURL = `curl -X POST 'https://api.example.com/v1/users?x=1' \\
  -H 'Content-Type: application/json' \\
  -H "X-Api-Key: abc123" \\
  --data-raw '{"name":"Ana","age":30,"tags":["a","b"],"ok":true,"none":null}' \\
  -u user:pass -sSL --compressed`;

t("tokenizer", () => {
  assert.deepEqual(X.shellSplit(`a 'b c' "d \\"e\\"" f\\ g $'h\\ni' \\\n j`), ["a", "b c", 'd "e"', "f g", "h\ni", "j"]);
});

t("parseCurl", () => {
  const r = X.parseCurl(CURL);
  assert.equal(r.method, "POST");
  assert.equal(r.url, "https://api.example.com/v1/users?x=1");
  assert.deepEqual(r.headers, [["Content-Type", "application/json"], ["X-Api-Key", "abc123"]]);
  assert.deepEqual(r.json, { name: "Ana", age: 30, tags: ["a", "b"], ok: true, none: null });
  assert.deepEqual(r.auth, { user: "user", pass: "pass" });
});

t("curl → fetch", () => {
  const c = X.curlToCode(CURL, "fetch");
  assert.match(c, /fetch\("https:\/\/api\.example\.com\/v1\/users\?x=1", \{/);
  assert.match(c, /method: "POST"/);
  assert.match(c, /"Content-Type": "application\/json"/);
  assert.match(c, /"X-Api-Key": "abc123"/);
  assert.match(c, /Authorization: "Basic " \+ btoa\("user:pass"\)/);
  assert.match(c, /body: JSON\.stringify\(\{\n\s+name: "Ana",/);
  assert.match(c, /res\.json\(\)/);
  // el código generado es JavaScript válido
  new Function("fileInput", c);
  console.log(c);
});

t("curl → node", () => {
  const c = X.curlToCode(CURL, "node");
  assert.match(c, /Buffer\.from\("user:pass"\)\.toString\("base64"\)/);
  assert.match(c, /const res = await fetch/);
  new (Object.getPrototypeOf(async function () {}).constructor)(c);
});

t("curl → python", () => {
  const c = X.curlToCode(CURL, "python");
  assert.match(c, /^import requests/);
  assert.match(c, /url = "https:\/\/api\.example\.com\/v1\/users\?x=1"/);
  assert.doesNotMatch(c, /Content-Type/); // json= ya lo pone
  assert.match(c, /"X-Api-Key": "abc123"/);
  assert.match(c, /"ok": True/);
  assert.match(c, /"none": None/);
  assert.match(c, /requests\.post\(url, headers=headers, json=payload, auth=\("user", "pass"\), timeout=30\)/);
  console.log(c);
});

t("curl → axios / httpie", () => {
  const a = X.curlToCode(CURL, "axios");
  assert.match(a, /auth: \{ username: "user", password: "pass" \}/);
  const h = X.curlToCode(CURL, "httpie");
  assert.match(h, /^http -a user:pass POST 'https:\/\/api\.example\.com\/v1\/users\?x=1'/);
  assert.match(h, /name=Ana/);
  assert.match(h, / age:=30 /);
  assert.match(h, / X-Api-Key:abc123 /);
  // -H Authorization tiene prioridad sobre -u (como curl)
  const both = X.parseCurl(`curl -u a:b -H 'Authorization: Bearer t' https://x.io`);
  assert.equal(both.auth, null);
  console.log(h);
});

t("curl variants", () => {
  let r = X.parseCurl(`curl example.com/api -d a=1 -d b=2 -G`);
  assert.equal(r.method, "GET");
  assert.equal(r.url, "http://example.com/api?a=1&b=2");
  assert.equal(r.body, null);
  r = X.parseCurl(`curl https://x.io -d a=1 -d "b=hola mundo"`);
  assert.equal(r.method, "POST");
  assert.equal(r.body, "a=1&b=hola mundo");
  assert.match(X.curlToCode(r, "python"), /data = \{\n {4}"a": "1",\n {4}"b": "hola mundo",\n\}/);
  r = X.parseCurl(`curl --json '{"a":1}' https://x.io`);
  assert.equal(r.method, "POST");
  assert.ok(r.headers.some(([k, v]) => k === "Accept" && v === "application/json"));
  r = X.parseCurl(`curl -F name=Ana -F foto=@/tmp/a.png https://x.io/up`);
  assert.equal(r.form.length, 2);
  assert.equal(r.form[1].file, "/tmp/a.png");
  assert.match(X.curlToCode(r, "python"), /files = \{\n {4}"foto": open\("\/tmp\/a.png", "rb"\)/);
  r = X.parseCurl(`curl -XPUT --url=https://x.io -A agente -e https://ref -b 'a=1; b=2' --data-urlencode 'q=a b&c'`);
  assert.equal(r.method, "PUT");
  assert.equal(r.body, "q=a%20b%26c");
  assert.ok(r.headers.some(([k]) => k === "User-Agent"));
  assert.ok(r.headers.some(([k, v]) => k === "Cookie" && v === "a=1; b=2"));
  assert.throws(() => X.parseCurl("wget x"));
});

t("semver compare", () => {
  assert.equal(X.semverCompare("1.2.3-beta.1", "1.2.3"), -1);
  assert.equal(X.semverCompare("1.2.3-alpha", "1.2.3-alpha.1"), -1);
  assert.equal(X.semverCompare("1.2.3-alpha.1", "1.2.3-alpha.beta"), -1);
  assert.equal(X.semverCompare("1.2.3-beta.2", "1.2.3-beta.11"), -1);
  assert.equal(X.semverCompare("1.2.3-rc.1", "1.2.3-beta.11"), 1);
  assert.equal(X.semverCompare("v1.2.3+build", "1.2.3"), 0);
  assert.equal(X.semverCompare("2.0.0", "10.0.0"), -1);
  assert.equal(X.semverDiff("1.2.3", "2.0.0"), "major");
});

t("semver satisfies", () => {
  const S = X.semverSatisfies;
  assert.equal(S("1.2.3", "^1.0.0"), true);
  assert.equal(S("2.0.0", "^1.0.0"), false);
  assert.equal(S("1.3.0", "~1.2.0"), false);
  assert.equal(S("1.2.9", "~1.2.0"), true);
  assert.equal(S("1.5.0", ">=1.0.0 <2.0.0 || 3.x"), true);
  assert.equal(S("3.4.5", ">=1.0.0 <2.0.0 || 3.x"), true);
  assert.equal(S("2.5.0", ">=1.0.0 <2.0.0 || 3.x"), false);
  assert.equal(S("1.2.3-beta.1", "^1.2.3"), false);
  assert.equal(S("1.2.3-beta.2", "^1.2.3-beta.1"), true);
  assert.equal(S("1.2.4-beta.2", "^1.2.3-beta.1"), false);
  assert.equal(S("0.2.5", "^0.2.3"), true);
  assert.equal(S("0.3.0", "^0.2.3"), false);
  assert.equal(S("0.0.4", "^0.0.3"), false);
  assert.equal(S("2.3.4", "1.2.3 - 2.3.4"), true);
  assert.equal(S("2.3.5", "1.2.3 - 2.3.4"), false);
  assert.equal(S("2.3.9", "1.2.3 - 2.3"), true);
  assert.equal(S("2.4.0", "1.2.3 - 2.3"), false);
  assert.equal(S("5.0.0", "*"), true);
  assert.equal(S("1.9.9", "<=1"), true);
  assert.equal(S("2.0.0", "<=1"), false);
  assert.equal(S("1.3.0", ">1.2"), true);
  assert.equal(S("1.2.9", ">1.2"), false);
  assert.equal(S("1.2.3", "= 1.2.3"), true);
  assert.equal(S("1.2.3", ">= 1.2.0 < 1.3"), true);
  assert.equal(X.semverRangeText("^1.2.3"), ">=1.2.3 <2.0.0-0");
  assert.throws(() => X.semverRange("^abc"));
});

t("semver inc", () => {
  const I = X.semverInc;
  assert.equal(I("1.2.3", "major"), "2.0.0");
  assert.equal(I("1.2.3", "minor"), "1.3.0");
  assert.equal(I("1.2.3", "patch"), "1.2.4");
  assert.equal(I("1.2.3", "premajor", "beta"), "2.0.0-beta.0");
  assert.equal(I("1.2.3", "preminor"), "1.3.0-0");
  assert.equal(I("1.2.3", "prepatch", "rc"), "1.2.4-rc.0");
  assert.equal(I("1.2.3", "prerelease", "alpha"), "1.2.4-alpha.0");
  assert.equal(I("1.2.4-alpha.0", "prerelease", "alpha"), "1.2.4-alpha.1");
  assert.equal(I("1.2.4-alpha.3", "prerelease", "beta"), "1.2.4-beta.0");
  assert.equal(I("1.2.4-alpha.3", "patch"), "1.2.4");
  assert.equal(I("2.0.0-rc.1", "major"), "2.0.0");
  assert.equal(I("1.3.0-rc.1", "minor"), "1.3.0");
});

t("mock", () => {
  const rows = X.mockRecords(X.MOCK_TEMPLATE, 50);
  assert.equal(rows.length, 50);
  for (const r of rows) {
    assert.ok(Number.isInteger(r.edad) && r.edad >= 18 && r.edad <= 65, `edad ${r.edad}`);
    assert.match(r.id, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    assert.match(r.email, /^[a-z]+\.[a-z]+\d+@/);
    assert.equal(typeof r.activo, "boolean");
    assert.match(r.creado, /^\d{4}-\d{2}-\d{2}$/);
  }
  const s = X.mockRecords({ n: "seq", t: "pick:a|b", f: "float:1.5-2.5", neg: "int:-5-5", lit: 7, nest: { x: "word" }, arr: ["int:1-3", 2] }, 5);
  assert.deepEqual(s.map((r) => r.n), [1, 2, 3, 4, 5]);
  for (const r of s) {
    assert.ok(["a", "b"].includes(r.t));
    assert.ok(r.f >= 1.5 && r.f <= 2.5);
    assert.ok(r.neg >= -5 && r.neg <= 5);
    assert.equal(r.lit, 7);
    assert.equal(r.arr.length, 2);
  }
  assert.equal(X.mockRecords(X.MOCK_TEMPLATE, 1).length, 1);
  const sql = X.toSqlInsert([{ a: 1, b: "O'Hara", c: true, d: null }, { a: 2, b: "x" }], "mi tabla");
  assert.equal(sql, `INSERT INTO "mi tabla" (a, b, c, d) VALUES\n  (1, 'O''Hara', TRUE, NULL),\n  (2, 'x', NULL, NULL);`);
});

t("chmod", () => {
  const m = X.modeFromOctal("4755");
  assert.equal(m, 0o4755);
  assert.equal(X.modeToSymbolic(m), "rwsr-xr-x");
  assert.equal(X.modeFromSymbolic("rwsr-xr-x"), 0o4755);
  assert.equal(X.modeToOctal(X.modeFromSymbolic("-rw-r--r--")), "644");
  assert.equal(X.modeToSymbolic(0o1777), "rwxrwxrwt");
  assert.equal(X.modeToSymbolic(0o2644), "rw-r-Sr--");
  assert.equal(X.modeFromSymbolic("rw-r-Sr--"), 0o2644);
  assert.equal(X.modeToChmodSymbolic(0o755), "u=rwx,g=rx,o=rx");
  assert.equal(X.modeFromOctal("abc"), null);
});

t("tz", () => {
  // 2026-03-29 02:30 no existe en Madrid (salto 02:00 → 03:00)
  const r = X.zonedToInstant({ y: 2026, mo: 3, d: 29, h: 2, mi: 30 }, "Europe/Madrid");
  assert.ok(Number.isFinite(r.ms));
  assert.equal(r.gap, true);
  assert.equal(new Date(r.ms).toISOString(), "2026-03-29T01:30:00.000Z"); // = 03:30 CEST
  const ny = X.zonedToInstant({ y: 2026, mo: 3, d: 8, h: 2, mi: 15 }, "America/New_York");
  assert.equal(ny.gap, true);
  assert.equal(new Date(ny.ms).toISOString(), "2026-03-08T07:15:00.000Z"); // = 03:15 EDT
  const lh = X.zonedToInstant({ y: 2026, mo: 4, d: 5, h: 1, mi: 45 }, "Australia/Lord_Howe"); // desfase de 30 min
  assert.ok(Number.isFinite(lh.ms));
  // hora normal
  const a = X.zonedToInstant({ y: 2026, mo: 3, d: 29, h: 12, mi: 0 }, "Europe/Madrid");
  assert.equal(new Date(a.ms).toISOString(), "2026-03-29T10:00:00.000Z");
  assert.equal(a.gap, false);
  const b = X.zonedToInstant({ y: 2026, mo: 1, d: 15, h: 9, mi: 30 }, "America/Argentina/Buenos_Aires");
  assert.equal(new Date(b.ms).toISOString(), "2026-01-15T12:30:00.000Z");
  // hora ambigua (25 oct 2026, 02:30 ocurre dos veces): primera ocurrencia (CEST, UTC+2)
  const c = X.zonedToInstant({ y: 2026, mo: 10, d: 25, h: 2, mi: 30 }, "Europe/Madrid");
  assert.equal(new Date(c.ms).toISOString(), "2026-10-25T00:30:00.000Z");
  assert.equal(X.tzOffset(Date.UTC(2026, 0, 1), "Asia/Kolkata"), 330);
  assert.equal(X.formatOffset(-180), "UTC−03:00");
  const w = X.wallIn(a.ms, "Asia/Tokyo");
  assert.equal(X.dayDiff({ y: 2026, mo: 3, d: 29 }, w), 0);
  assert.equal(X.dayDiff({ y: 2026, mo: 3, d: 29 }, X.wallIn(Date.UTC(2026, 2, 29, 20), "Asia/Tokyo")), 1);
  assert.equal(X.isValidZone("Europe/Paris"), true);
  assert.equal(X.isValidZone("Mars/Olympus"), false);
});

t("gitignore / docker", () => {
  const g = X.gitignoreFor(["node", "builds", "python", "macos"]);
  assert.match(g, /^# Node\n/);
  const ls = g.split("\n").filter((l) => l && !l.startsWith("#"));
  assert.equal(ls.length, new Set(ls).size);
  for (const stack of X.DOCKER_STACKS.map((s) => s.id)) {
    for (const multiStage of [true, false]) for (const nonRoot of [true, false]) for (const healthcheck of [true, false]) {
      const f = X.dockerFiles({ stack, port: 4000, multiStage, nonRoot, healthcheck, compose: true, postgres: true, redis: true });
      assert.match(f.dockerfile, /^# syntax=docker\/dockerfile:1\nFROM|^# syntax=docker\/dockerfile:1\n\n/);
      assert.match(f.compose, /services:\n  app:/);
      assert.ok(f.dockerignore.includes(".git"));
    }
  }
  const f = X.dockerFiles({ stack: "go", multiStage: true, healthcheck: false, nonRoot: true, compose: false });
  assert.match(f.dockerfile, /distroless\/static-debian12:nonroot/);
  assert.equal(f.compose, "");
});

console.log(`\n${n} grupos de pruebas OK`);
