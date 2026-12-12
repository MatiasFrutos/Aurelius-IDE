// Lógica pura de las herramientas extra (cURL, .gitignore, Docker, chmod, códigos HTTP, datos de
// prueba, zonas horarias y semver). Sin dependencias del navegador: se prueba también con Node.

/* ------------------------------------------------------------------ */
/* cURL → código                                                       */
/* ------------------------------------------------------------------ */

/** Divide una línea de comandos como lo haría un shell POSIX (comillas, escapes, continuaciones). */
export function shellSplit(src) {
  const s = String(src).replace(/\\\r?\n/g, " ").replace(/\^\r?\n/g, " ");
  const out = [];
  let cur = "", has = false, i = 0;
  const ESC = { n: "\n", t: "\t", r: "\r", "\\": "\\", "'": "'", '"': '"', a: "\x07", b: "\b", e: "\x1b", f: "\f", v: "\v", 0: "\0" };
  while (i < s.length) {
    const c = s[i];
    if (/\s/.test(c)) {
      if (has) { out.push(cur); cur = ""; has = false; }
      i++;
    } else if (c === "$" && s[i + 1] === "'") {
      has = true; i += 2;
      while (i < s.length && s[i] !== "'") {
        if (s[i] === "\\" && i + 1 < s.length) {
          const n = s[i + 1];
          if (n === "x" && /^[0-9a-f]{1,2}/i.test(s.slice(i + 2))) {
            const hex = s.slice(i + 2).match(/^[0-9a-f]{1,2}/i)[0];
            cur += String.fromCharCode(parseInt(hex, 16)); i += 2 + hex.length;
          } else if (n === "u" && /^[0-9a-f]{4}/i.test(s.slice(i + 2))) {
            cur += String.fromCharCode(parseInt(s.slice(i + 2, i + 6), 16)); i += 6;
          } else { cur += ESC[n] ?? "\\" + n; i += 2; }
        } else cur += s[i++];
      }
      i++;
    } else if (c === "'") {
      has = true; i++;
      while (i < s.length && s[i] !== "'") cur += s[i++];
      i++;
    } else if (c === '"') {
      has = true; i++;
      while (i < s.length && s[i] !== '"') {
        if (s[i] === "\\" && /["\\$`]/.test(s[i + 1] || "")) { cur += s[i + 1]; i += 2; }
        else cur += s[i++];
      }
      i++;
    } else if (c === "\\" && i + 1 < s.length) {
      has = true; cur += s[i + 1]; i += 2;
    } else {
      has = true; cur += c; i++;
    }
  }
  if (has) out.push(cur);
  return out;
}

// Opciones de curl que llevan valor (las que no usamos se ignoran, pero hay que saltar su argumento).
const CURL_VALUE_SHORT = new Set(["X", "H", "d", "u", "F", "b", "A", "e", "o", "m", "x", "w", "T", "E", "r", "c", "D", "K", "Y", "y", "z", "C", "P", "U", "t", "Q"]);
const CURL_VALUE_LONG = new Set([
  "request", "header", "data", "data-raw", "data-binary", "data-ascii", "data-urlencode", "json", "user", "form", "form-string",
  "cookie", "user-agent", "referer", "url", "output", "max-time", "connect-timeout", "proxy", "write-out", "upload-file", "cert",
  "cacert", "key", "range", "cookie-jar", "dump-header", "config", "retry", "retry-delay", "retry-max-time", "limit-rate", "resolve",
  "interface", "oauth2-bearer", "proxy-user", "max-redirs", "connect-to", "local-port", "speed-limit", "speed-time", "time-cond",
  "unix-socket", "abstract-unix-socket", "url-query", "variable", "expand-url", "aws-sigv4", "max-filesize", "capath", "pass", "key-type", "cert-type"
]);

/** Analiza un comando curl. Devuelve método, URL, cabeceras, cuerpo, formulario y autenticación. */
export function parseCurl(cmd) {
  let toks = shellSplit(String(cmd).trim().replace(/^\$\s+/, ""));
  if (toks[0] && /(^|\/)curl(\.exe)?$/i.test(toks[0])) toks = toks.slice(1);
  else if (toks.length) throw new Error("El comando debe empezar por curl");
  const r = { method: null, url: "", headers: [], data: [], dataMode: null, form: [], auth: null, get: false, head: false, upload: null, query: [] };
  const opts = [];
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i];
    if (t === "--") { opts.push(["url", toks[++i]]); continue; }
    if (t.startsWith("--")) {
      const eq = t.indexOf("=");
      const name = (eq > 0 ? t.slice(2, eq) : t.slice(2)).toLowerCase();
      if (CURL_VALUE_LONG.has(name)) {
        const v = eq > 0 ? t.slice(eq + 1) : toks[++i];
        if (v === undefined) throw new Error(`Falta el valor de --${name}`);
        opts.push([name, v]);
      } else opts.push([name, true]);
    } else if (t.startsWith("-") && t.length > 1) {
      for (let j = 1; j < t.length; j++) {
        const f = t[j];
        if (CURL_VALUE_SHORT.has(f)) {
          const v = j + 1 < t.length ? t.slice(j + 1) : toks[++i];
          if (v === undefined) throw new Error(`Falta el valor de -${f}`);
          opts.push([f, v]);
          break;
        }
        opts.push([f, true]);
      }
    } else opts.push(["url", t]);
  }
  const header = (k, v) => r.headers.push([k, v]);
  for (const [k, v] of opts) {
    switch (k) {
      case "url": if (!r.url) r.url = v; break;
      case "X": case "request": r.method = String(v).toUpperCase(); break;
      case "H": case "header": {
        const idx = v.indexOf(":");
        if (idx > 0) {
          const name = v.slice(0, idx).trim(), val = v.slice(idx + 1).trim();
          if (val) header(name, val);
        } else if (v.endsWith(";")) header(v.slice(0, -1).trim(), "");
        break;
      }
      case "d": case "data": case "data-ascii": case "data-binary": case "data-raw":
        r.data.push(v);
        r.dataMode ||= "raw";
        break;
      case "data-urlencode": {
        const eq = v.indexOf("=");
        if (eq > 0) r.data.push(`${v.slice(0, eq)}=${encodeURIComponent(v.slice(eq + 1))}`);
        else if (eq === 0) r.data.push(encodeURIComponent(v.slice(1)));
        else r.data.push(encodeURIComponent(v));
        r.dataMode ||= "raw";
        break;
      }
      case "json":
        r.data.push(v);
        r.dataMode = "json";
        break;
      case "F": case "form": case "form-string": {
        const eq = v.indexOf("=");
        const name = eq >= 0 ? v.slice(0, eq) : v;
        let val = eq >= 0 ? v.slice(eq + 1) : "";
        let file = null;
        if (k !== "form-string" && (val.startsWith("@") || val.startsWith("<"))) { file = val.slice(1).split(";")[0]; val = ""; }
        else if (k !== "form-string") val = val.replace(/;type=[^;]*$/, "");
        r.form.push({ name, value: val, file });
        break;
      }
      case "u": case "user": {
        const idx = v.indexOf(":");
        r.auth = idx >= 0 ? { user: v.slice(0, idx), pass: v.slice(idx + 1) } : { user: v, pass: "" };
        break;
      }
      case "oauth2-bearer": header("Authorization", `Bearer ${v}`); break;
      case "b": case "cookie": if (v.includes("=")) header("Cookie", v); break;
      case "A": case "user-agent": header("User-Agent", v); break;
      case "e": case "referer": header("Referer", v.replace(/;auto$/, "")); break;
      case "G": case "get": r.get = true; break;
      case "I": case "head": r.head = true; break;
      case "T": case "upload-file": r.upload = v; break;
      case "url-query": r.query.push(v); break;
      default: break; // -L, -k, -s, -S, -i, -v, --compressed… no afectan al código
    }
  }
  if (!r.url) throw new Error("No se encontró la URL en el comando");
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(r.url)) r.url = `http://${r.url}`;
  let body = r.data.length ? r.data.join(r.dataMode === "json" ? "" : "&") : null;
  if (r.get && body !== null) {
    r.url += (r.url.includes("?") ? "&" : "?") + body;
    body = null;
  }
  if (r.query.length) r.url += (r.url.includes("?") ? "&" : "?") + r.query.join("&");
  const has = (name) => r.headers.some(([k]) => k.toLowerCase() === name.toLowerCase());
  if (has("Authorization")) r.auth = null; // como curl: la cabecera explícita manda sobre -u
  if (r.dataMode === "json" && body !== null) {
    if (!has("Content-Type")) header("Content-Type", "application/json");
    if (!has("Accept")) header("Accept", "application/json");
  } else if (body !== null && !has("Content-Type")) header("Content-Type", "application/x-www-form-urlencoded");
  let method = r.method || (r.head ? "HEAD" : r.get ? "GET" : body !== null || r.form.length ? "POST" : r.upload ? "PUT" : "GET");
  let json;
  if (body !== null) {
    try {
      const v = JSON.parse(body);
      if (v !== null && typeof v === "object") json = v;
    } catch { /* no es JSON */ }
  }
  const contentType = (r.headers.find(([k]) => k.toLowerCase() === "content-type") || [])[1] || "";
  return { method, url: r.url, headers: r.headers, body, json, form: r.form, auth: r.auth, upload: r.upload, contentType };
}

const IDENT = /^[A-Za-z_$][\w$]*$/;
const jsKey = (k) => (IDENT.test(k) ? k : JSON.stringify(k));
const indent = (text, pad) => text.split("\n").map((l, i) => (i ? pad + l : l)).join("\n");

/** JSON → literal de JavaScript legible (claves sin comillas cuando se puede). */
function jsLiteral(v) {
  return JSON.stringify(v, null, 2).replace(/^(\s*)"([A-Za-z_$][\w$]*)":/gm, "$1$2:");
}

/** JSON → literal de Python (True/False/None). */
function pyLiteral(v, pad = "") {
  if (v === null) return "None";
  if (v === true) return "True";
  if (v === false) return "False";
  if (typeof v === "number") return String(v);
  if (typeof v === "string") return JSON.stringify(v);
  const inner = pad + "    ";
  if (Array.isArray(v)) {
    if (!v.length) return "[]";
    return `[\n${v.map((x) => inner + pyLiteral(x, inner)).join(",\n")},\n${pad}]`;
  }
  const keys = Object.keys(v);
  if (!keys.length) return "{}";
  return `{\n${keys.map((k) => `${inner}${JSON.stringify(k)}: ${pyLiteral(v[k], inner)}`).join(",\n")},\n${pad}}`;
}

const shq = (s) => (/^[\w@%+=:,./-]+$/.test(s) ? s : `'${String(s).replace(/'/g, "'\\''")}'`);

function parseUrlEncoded(body) {
  if (!body || !/^[^=&\s]+=[^&]*(&[^=&\s]+=[^&]*)*$/.test(body)) return null;
  try {
    return body.split("&").map((p) => {
      const i = p.indexOf("=");
      return [decodeURIComponent(p.slice(0, i).replace(/\+/g, " ")), decodeURIComponent(p.slice(i + 1).replace(/\+/g, " "))];
    });
  } catch { return null; }
}

function headerObj(req, { dropJsonCt = false } = {}) {
  return req.headers.filter(([k, v]) => !(dropJsonCt && k.toLowerCase() === "content-type" && /json/i.test(v)));
}

function jsHeaders(list, pad) {
  if (!list.length) return null;
  return `{\n${list.map(([k, v]) => `${pad}  ${jsKey(k)}: ${typeof v === "string" ? JSON.stringify(v) : v},`).join("\n")}\n${pad}}`;
}

function wantsJson(req) {
  return Boolean(req.json) || req.headers.some(([k, v]) => /^accept$/i.test(k) && /json/i.test(v));
}

function genFetch(req, node) {
  const L = [];
  const headers = req.headers.map(([k, v]) => [k, JSON.stringify(v)]);
  if (req.auth) {
    const pair = JSON.stringify(`${req.auth.user}:${req.auth.pass}`);
    headers.push(["Authorization", node ? `"Basic " + Buffer.from(${pair}).toString("base64")` : `"Basic " + btoa(${pair})`]);
  }
  if (node && req.form.some((f) => f.file)) L.push(`import { readFile } from "node:fs/promises";`, "");
  let bodyExpr = null;
  if (req.form.length) {
    // FormData pone el Content-Type con el boundary: no hay que enviarlo a mano.
    for (let i = headers.length - 1; i >= 0; i--) if (/^content-type$/i.test(headers[i][0])) headers.splice(i, 1);
    L.push("const form = new FormData();");
    for (const f of req.form) {
      if (f.file) {
        const fname = f.file.split(/[\\/]/).pop();
        L.push(node
          ? `form.append(${JSON.stringify(f.name)}, new Blob([await readFile(${JSON.stringify(f.file)})]), ${JSON.stringify(fname)});`
          : `form.append(${JSON.stringify(f.name)}, fileInput.files[0]); // ${fname}`);
      } else L.push(`form.append(${JSON.stringify(f.name)}, ${JSON.stringify(f.value)});`);
    }
    L.push("");
    bodyExpr = "form";
  } else if (req.json) bodyExpr = `JSON.stringify(${indent(jsLiteral(req.json), "  ")})`;
  else if (req.body !== null) bodyExpr = JSON.stringify(req.body);
  const opts = [];
  if (req.method !== "GET") opts.push(`  method: ${JSON.stringify(req.method)},`);
  if (headers.length) opts.push(`  headers: {\n${headers.map(([k, v]) => `    ${jsKey(k)}: ${v},`).join("\n")}\n  },`);
  if (bodyExpr) opts.push(`  body: ${bodyExpr},`);
  const optsText = opts.length ? `, {\n${opts.join("\n")}\n}` : "";
  const parse = req.method === "HEAD" ? null : wantsJson(req) ? "json" : "text";
  if (node) {
    L.push(`const res = await fetch(${JSON.stringify(req.url)}${optsText});`);
    L.push(`if (!res.ok) throw new Error(\`HTTP \${res.status} \${res.statusText}\`);`);
    if (parse) L.push(`const data = await res.${parse}();`, "console.log(data);");
    else L.push("console.log(res.status, Object.fromEntries(res.headers));");
  } else {
    L.push(`fetch(${JSON.stringify(req.url)}${optsText})`);
    L.push("  .then((res) => {");
    L.push("    if (!res.ok) throw new Error(`HTTP ${res.status}`);");
    L.push(parse ? `    return res.${parse}();` : "    return res.status;");
    L.push("  })");
    L.push("  .then((data) => console.log(data))");
    L.push("  .catch((err) => console.error(err));");
  }
  return L.join("\n");
}

function genAxios(req) {
  const L = [`import axios from "axios";`];
  const form = req.form.length;
  if (form && req.form.some((f) => f.file)) L.push(`import { readFile } from "node:fs/promises";`);
  L.push("");
  let data = null;
  if (form) {
    L.push("const form = new FormData();");
    for (const f of req.form) {
      if (f.file) L.push(`form.append(${JSON.stringify(f.name)}, new Blob([await readFile(${JSON.stringify(f.file)})]), ${JSON.stringify(f.file.split(/[\\/]/).pop())});`);
      else L.push(`form.append(${JSON.stringify(f.name)}, ${JSON.stringify(f.value)});`);
    }
    L.push("");
    data = "form";
  } else if (req.json) data = indent(jsLiteral(req.json), "  ");
  else if (req.body !== null) data = JSON.stringify(req.body);
  const hs = form ? req.headers.filter(([k]) => !/^content-type$/i.test(k)) : req.headers;
  const cfg = [`  method: ${JSON.stringify(req.method.toLowerCase())},`, `  url: ${JSON.stringify(req.url)},`];
  const h = jsHeaders(hs, "  ");
  if (h) cfg.push(`  headers: ${h},`);
  if (req.auth) cfg.push(`  auth: { username: ${JSON.stringify(req.auth.user)}, password: ${JSON.stringify(req.auth.pass)} },`);
  if (data) cfg.push(`  data: ${data},`);
  L.push(`const { data, status } = await axios({\n${cfg.join("\n")}\n});`);
  L.push("console.log(status, data);");
  return L.join("\n");
}

function genPython(req) {
  const L = ["import requests", ""];
  L.push(`url = ${JSON.stringify(req.url)}`);
  const useJson = Boolean(req.json) && /json|^$/i.test(req.contentType);
  const formEnc = !useJson && !req.form.length && /x-www-form-urlencoded/i.test(req.contentType) ? parseUrlEncoded(req.body) : null;
  let hs = headerObj(req, { dropJsonCt: useJson });
  if (formEnc || req.form.length) hs = hs.filter(([k]) => !/^content-type$/i.test(k));
  const args = ["url"];
  if (hs.length) {
    L.push(`headers = {\n${hs.map(([k, v]) => `    ${JSON.stringify(k)}: ${JSON.stringify(v)},`).join("\n")}\n}`);
    args.push("headers=headers");
  }
  if (useJson) { L.push(`payload = ${pyLiteral(req.json)}`); args.push("json=payload"); }
  else if (req.form.length) {
    const fields = req.form.filter((f) => !f.file), files = req.form.filter((f) => f.file);
    if (fields.length) { L.push(`data = {\n${fields.map((f) => `    ${JSON.stringify(f.name)}: ${JSON.stringify(f.value)},`).join("\n")}\n}`); args.push("data=data"); }
    if (files.length) { L.push(`files = {\n${files.map((f) => `    ${JSON.stringify(f.name)}: open(${JSON.stringify(f.file)}, "rb"),`).join("\n")}\n}`); args.push("files=files"); }
  } else if (formEnc) {
    L.push(`data = {\n${formEnc.map(([k, v]) => `    ${JSON.stringify(k)}: ${JSON.stringify(v)},`).join("\n")}\n}`);
    args.push("data=data");
  } else if (req.json) { L.push(`data = json.dumps(${pyLiteral(req.json)})`); L[0] = "import json\n\nimport requests"; args.push("data=data"); }
  else if (req.body !== null) { L.push(`data = ${JSON.stringify(req.body)}`); args.push("data=data"); }
  if (req.auth) args.push(`auth=(${JSON.stringify(req.auth.user)}, ${JSON.stringify(req.auth.pass)})`);
  args.push("timeout=30");
  const m = req.method.toLowerCase();
  const fn = ["get", "post", "put", "patch", "delete", "head", "options"].includes(m) ? `requests.${m}(` : `requests.request(${JSON.stringify(req.method)}, `;
  L.push("", `response = ${fn}${args.join(", ")})`, "response.raise_for_status()");
  if (req.method !== "HEAD") L.push(wantsJson(req) ? "print(response.json())" : "print(response.text)");
  else L.push("print(response.status_code, response.headers)");
  return L.join("\n");
}

function genHttpie(req) {
  const parts = ["http"];
  const useJson = Boolean(req.json) && !Array.isArray(req.json) && /json/i.test(req.contentType || "json");
  const formEnc = !req.json && !req.form.length && /x-www-form-urlencoded/i.test(req.contentType) ? parseUrlEncoded(req.body) : null;
  if (req.form.length) parts.push("--multipart");
  else if (formEnc) parts.push("--form");
  if (req.auth) parts.push("-a", shq(`${req.auth.user}:${req.auth.pass}`));
  parts.push(req.method, shq(req.url));
  const items = [];
  for (const [k, v] of req.headers) {
    if (/^content-type$/i.test(k) && ((useJson && /json/i.test(v)) || formEnc || req.form.length)) continue;
    if (/^accept$/i.test(k) && useJson && /^application\/json/i.test(v)) continue;
    items.push(shq(`${k}:${v}`));
  }
  let raw = null;
  if (req.form.length) for (const f of req.form) items.push(f.file ? shq(`${f.name}@${f.file}`) : shq(`${f.name}=${f.value}`));
  else if (formEnc) for (const [k, v] of formEnc) items.push(shq(`${k}=${v}`));
  else if (useJson) for (const [k, v] of Object.entries(req.json)) items.push(typeof v === "string" ? shq(`${k}=${v}`) : shq(`${k}:=${JSON.stringify(v)}`));
  else if (req.json) raw = JSON.stringify(req.json);
  else if (req.body !== null) raw = req.body;
  if (raw !== null) items.push("--raw", shq(raw));
  const all = [parts.join(" "), ...items];
  return all.join(" \\\n  ");
}

export const CURL_TARGETS = [["fetch", "fetch"], ["axios", "axios"], ["python", "Python"], ["node", "Node"], ["httpie", "HTTPie"]];

/** Convierte un comando curl a código: fetch, axios, python, node o httpie. */
export function curlToCode(cmd, target = "fetch") {
  const req = typeof cmd === "string" ? parseCurl(cmd) : cmd;
  switch (target) {
    case "fetch": return genFetch(req, false);
    case "node": return genFetch(req, true);
    case "axios": return genAxios(req);
    case "python": return genPython(req);
    case "httpie": return genHttpie(req);
    default: throw new Error(`Destino desconocido: ${target}`);
  }
}

/* ------------------------------------------------------------------ */
/* .gitignore                                                          */
/* ------------------------------------------------------------------ */

export const GITIGNORE = [
  { id: "node", name: "Node", lines: ["node_modules/", "npm-debug.log*", "yarn-debug.log*", "yarn-error.log*", "pnpm-debug.log*", ".pnpm-store/", ".npm/", ".yarn/*", "!.yarn/releases", "!.yarn/plugins", ".eslintcache", ".cache/", "coverage/", "*.tsbuildinfo"] },
  { id: "builds", name: "Vite/Next/Nuxt", lines: ["dist/", "dist-ssr/", "build/", ".vite/", ".next/", "out/", ".nuxt/", ".output/", ".svelte-kit/", ".astro/", ".vercel/", ".netlify/", ".turbo/", "*.local"] },
  { id: "python", name: "Python", lines: ["__pycache__/", "*.py[cod]", "*$py.class", ".venv/", "venv/", "env/", ".Python", "*.egg-info/", ".eggs/", "build/", "dist/", "wheels/", ".pytest_cache/", ".mypy_cache/", ".ruff_cache/", ".tox/", ".coverage", "htmlcov/", ".ipynb_checkpoints/"] },
  { id: "rust", name: "Rust", lines: ["target/", "**/*.rs.bk", "*.pdb"] },
  { id: "go", name: "Go", lines: ["bin/", "*.exe", "*.exe~", "*.dll", "*.so", "*.dylib", "*.test", "*.out", "go.work", "go.work.sum"] },
  { id: "java", name: "Java/Gradle", lines: [".gradle/", "build/", "!gradle/wrapper/gradle-wrapper.jar", "out/", "target/", "*.class", "*.jar", "*.war", "*.ear", "hs_err_pid*", "replay_pid*"] },
  { id: "android", name: "Android", lines: [".gradle/", "build/", "local.properties", "captures/", ".externalNativeBuild/", ".cxx/", "*.apk", "*.aab", "*.ap_", "*.dex", "*.jks", "*.keystore", "google-services.json", "/app/release/", "/app/debug/"] },
  { id: "tauri", name: "Tauri", lines: ["src-tauri/target/", "src-tauri/gen/schemas/", "src-tauri/WixTools/"] },
  { id: "docker", name: "Docker", lines: [".docker/", "docker-compose.override.yml", "*.tar"] },
  { id: "env", name: ".env (secretos)", lines: [".env", ".env.*", "!.env.example", "!.env.sample", "*.pem", "*.key", "secrets.json"] },
  { id: "logs", name: "Logs", lines: ["logs/", "*.log", "*.pid", "*.seed", "*.pid.lock", "tmp/", "temp/"] },
  { id: "macos", name: "macOS", lines: [".DS_Store", ".AppleDouble", ".LSOverride", "._*", ".Spotlight-V100", ".Trashes", ".fseventsd"] },
  { id: "windows", name: "Windows", lines: ["Thumbs.db", "Thumbs.db:encryptable", "ehthumbs.db", "Desktop.ini", "$RECYCLE.BIN/", "*.lnk"] },
  { id: "linux", name: "Linux", lines: ["*~", ".fuse_hidden*", ".directory", ".Trash-*", ".nfs*"] },
  { id: "vscode", name: "VS Code", lines: [".vscode/*", "!.vscode/settings.json", "!.vscode/tasks.json", "!.vscode/launch.json", "!.vscode/extensions.json", "*.code-workspace", ".history/"] },
  { id: "jetbrains", name: "JetBrains", lines: [".idea/", "*.iml", "*.ipr", "*.iws", ".fleet/"] }
];

/** .gitignore combinado de las secciones elegidas, sin reglas repetidas. */
export function gitignoreFor(ids) {
  const seen = new Set();
  const blocks = [];
  for (const sec of GITIGNORE) {
    if (!ids.includes(sec.id)) continue;
    const ls = sec.lines.filter((l) => !seen.has(l));
    ls.forEach((l) => seen.add(l));
    if (ls.length) blocks.push(`# ${sec.name}\n${ls.join("\n")}`);
  }
  return blocks.length ? blocks.join("\n\n") + "\n" : "";
}

/* ------------------------------------------------------------------ */
/* Docker                                                              */
/* ------------------------------------------------------------------ */

export const DOCKER_STACKS = [
  { id: "node", name: "Node.js", port: 3000 },
  { id: "python", name: "Python", port: 8000 },
  { id: "rust", name: "Rust", port: 8080 },
  { id: "go", name: "Go", port: 8080 },
  { id: "static", name: "Sitio estático (nginx)", port: 8080 },
  { id: "bun", name: "Bun", port: 3000 }
];

function hc(cmd) {
  return `HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \\\n  CMD ${cmd}`;
}

/** Genera Dockerfile, docker-compose.yml y .dockerignore. */
export function dockerFiles(o) {
  const opt = { stack: "node", port: 3000, multiStage: true, nonRoot: true, compose: true, postgres: false, redis: false, healthcheck: true, ...o };
  const port = Math.max(1, Math.min(65535, Number(opt.port) || 3000));
  const ms = opt.multiStage, nr = opt.nonRoot, health = opt.healthcheck;
  const D = ["# syntax=docker/dockerfile:1"];
  let inner = port;
  let env = {};
  const url = (p) => `http://127.0.0.1:${p}/`;
  switch (opt.stack) {
    case "node":
      env = { NODE_ENV: "production", PORT: String(port) };
      if (ms) D.push(
        "", "# 1) Dependencias", "FROM node:22-alpine AS deps", "WORKDIR /app", "COPY package*.json ./", "RUN npm ci",
        "", "# 2) Compilación", "FROM node:22-alpine AS build", "WORKDIR /app", "COPY --from=deps /app/node_modules ./node_modules", "COPY . .",
        "RUN npm run build --if-present && npm prune --omit=dev",
        "", "# 3) Imagen final", "FROM node:22-alpine", "WORKDIR /app", `ENV NODE_ENV=production PORT=${port}`,
        `COPY --from=build${nr ? " --chown=node:node" : ""} /app ./`);
      else D.push("", "FROM node:22-alpine", "WORKDIR /app", `ENV NODE_ENV=production PORT=${port}`, "COPY package*.json ./", "RUN npm ci --omit=dev", `COPY${nr ? " --chown=node:node" : ""} . .`);
      if (nr) D.push("USER node");
      D.push(`EXPOSE ${port}`);
      if (health) D.push(hc(`wget -qO- ${url(port)} > /dev/null || exit 1`));
      D.push(`CMD ["npm", "start"]`);
      break;
    case "bun":
      env = { NODE_ENV: "production", PORT: String(port) };
      if (ms) D.push(
        "", "FROM oven/bun:1-alpine AS deps", "WORKDIR /app", "COPY package.json bun.lock* bun.lockb* ./", "RUN bun install --frozen-lockfile --production",
        "", "FROM oven/bun:1-alpine", "WORKDIR /app", `ENV NODE_ENV=production PORT=${port}`,
        `COPY --from=deps${nr ? " --chown=bun:bun" : ""} /app/node_modules ./node_modules`, `COPY${nr ? " --chown=bun:bun" : ""} . .`);
      else D.push("", "FROM oven/bun:1-alpine", "WORKDIR /app", `ENV NODE_ENV=production PORT=${port}`, "COPY package.json bun.lock* bun.lockb* ./", "RUN bun install --frozen-lockfile --production", `COPY${nr ? " --chown=bun:bun" : ""} . .`);
      if (nr) D.push("USER bun");
      D.push(`EXPOSE ${port}`);
      if (health) D.push(hc(`wget -qO- ${url(port)} > /dev/null || exit 1`));
      D.push(`CMD ["bun", "run", "start"]`);
      break;
    case "python":
      env = { PYTHONUNBUFFERED: "1", PORT: String(port) };
      if (ms) D.push(
        "", "FROM python:3.13-slim AS build", "ENV PIP_NO_CACHE_DIR=1 PIP_DISABLE_PIP_VERSION_CHECK=1", "RUN python -m venv /opt/venv",
        "ENV PATH=\"/opt/venv/bin:$PATH\"", "COPY requirements.txt .", "RUN pip install -r requirements.txt",
        "", "FROM python:3.13-slim", "ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PATH=\"/opt/venv/bin:$PATH\"", "WORKDIR /app",
        ...(nr ? ["RUN useradd --create-home --uid 10001 app"] : []),
        "COPY --from=build /opt/venv /opt/venv", `COPY${nr ? " --chown=app:app" : ""} . .`);
      else D.push(
        "", "FROM python:3.13-slim", "ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PIP_NO_CACHE_DIR=1 PIP_DISABLE_PIP_VERSION_CHECK=1", "WORKDIR /app",
        ...(nr ? ["RUN useradd --create-home --uid 10001 app"] : []),
        "COPY requirements.txt .", "RUN pip install -r requirements.txt", `COPY${nr ? " --chown=app:app" : ""} . .`);
      if (nr) D.push("USER app");
      D.push(`EXPOSE ${port}`);
      if (health) D.push(hc(`python -c "import urllib.request; urllib.request.urlopen('${url(port)}', timeout=4)" || exit 1`));
      D.push(`CMD ["python", "main.py"]`);
      break;
    case "rust":
      env = { RUST_LOG: "info", PORT: String(port) };
      D.push("", "ARG APP=app");
      if (ms) {
        D.push(
          "", "FROM rust:1-slim AS build", "ARG APP", "WORKDIR /app",
          "# Capa de dependencias en caché: compila un main vacío con el Cargo.toml real",
          "COPY Cargo.toml Cargo.lock* ./", "RUN mkdir src && echo \"fn main() {}\" > src/main.rs && cargo build --release && rm -rf src",
          "COPY . .", "RUN touch src/main.rs && cargo build --release && cp target/release/$APP /usr/local/bin/app",
          "", "FROM debian:bookworm-slim",
          `RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates${health ? " curl" : ""} \\\n  && rm -rf /var/lib/apt/lists/*`,
          ...(nr ? ["RUN useradd --uid 10001 --no-create-home app"] : []),
          "COPY --from=build /usr/local/bin/app /usr/local/bin/app");
      } else {
        D.push("", "FROM rust:1-slim", "ARG APP", "WORKDIR /app", "COPY . .", "RUN cargo build --release && cp target/release/$APP /usr/local/bin/app",
          ...(health ? ["RUN apt-get update && apt-get install -y --no-install-recommends curl && rm -rf /var/lib/apt/lists/*"] : []),
          ...(nr ? ["RUN useradd --uid 10001 --no-create-home app"] : []));
      }
      if (nr) D.push("USER app");
      D.push(`EXPOSE ${port}`);
      if (health) D.push(hc(`curl -fsS ${url(port)} > /dev/null || exit 1`));
      D.push(`CMD ["/usr/local/bin/app"]`);
      break;
    case "go": {
      env = { PORT: String(port) };
      // distroless no tiene shell: para HEALTHCHECK usamos alpine (con wget).
      const distroless = ms && !health;
      if (ms) {
        D.push(
          "", "FROM golang:1.24-alpine AS build", "WORKDIR /src", "COPY go.mod go.sum* ./", "RUN go mod download", "COPY . .",
          "RUN CGO_ENABLED=0 go build -trimpath -ldflags=\"-s -w\" -o /out/app .", "");
        if (distroless) D.push(`FROM gcr.io/distroless/static-debian12${nr ? ":nonroot" : ""}`, "COPY --from=build /out/app /app");
        else D.push("FROM alpine:3.21", "RUN apk add --no-cache ca-certificates tzdata", ...(nr ? ["RUN adduser -D -u 10001 app"] : []), "COPY --from=build /out/app /app");
      } else {
        D.push("", "FROM golang:1.24-alpine", "WORKDIR /src", "COPY go.mod go.sum* ./", "RUN go mod download", "COPY . .",
          "RUN CGO_ENABLED=0 go build -trimpath -ldflags=\"-s -w\" -o /app .", ...(nr ? ["RUN adduser -D -u 10001 app"] : []));
      }
      if (nr) D.push(distroless ? "USER nonroot:nonroot" : "USER app");
      D.push(`EXPOSE ${port}`);
      if (health) D.push(hc(`wget -qO- ${url(port)} > /dev/null || exit 1`));
      D.push(`ENTRYPOINT ["/app"]`);
      break;
    }
    case "static": {
      inner = nr ? 8080 : 80;
      const img = nr ? "nginxinc/nginx-unprivileged:alpine" : "nginx:alpine";
      if (ms) D.push(
        "", "FROM node:22-alpine AS build", "WORKDIR /app", "COPY package*.json ./", "RUN npm ci", "COPY . .", "RUN npm run build",
        "", `FROM ${img}`, "COPY --from=build /app/dist /usr/share/nginx/html");
      else D.push("", `FROM ${img}`, "COPY . /usr/share/nginx/html");
      D.push(`EXPOSE ${inner}`);
      if (health) D.push(hc(`wget -qO- ${url(inner)} > /dev/null || exit 1`));
      break;
    }
    default: throw new Error("Tecnología desconocida");
  }
  const dockerfile = D.join("\n") + "\n";

  // docker-compose.yml (sin la clave «version», obsoleta)
  let compose = "";
  if (opt.compose || opt.postgres || opt.redis) {
    const C = ["services:", "  app:", "    build: .", "    ports:", `      - "${port}:${inner}"`];
    const e = { ...env };
    if (opt.postgres) e.DATABASE_URL = "postgres://app:app@db:5432/app";
    if (opt.redis) e.REDIS_URL = "redis://cache:6379";
    if (Object.keys(e).length) C.push("    environment:", ...Object.entries(e).map(([k, v]) => `      ${k}: ${/^\d+$/.test(v) ? `"${v}"` : v}`));
    if (opt.postgres || opt.redis) {
      C.push("    depends_on:");
      if (opt.postgres) C.push("      db:", "        condition: service_healthy");
      if (opt.redis) C.push("      cache:", "        condition: service_healthy");
    }
    if (opt.stack === "node" || opt.stack === "bun") C.push("    init: true");
    C.push("    restart: unless-stopped");
    if (opt.postgres) C.push(
      "", "  db:", "    image: postgres:17-alpine", "    environment:", "      POSTGRES_USER: app", "      POSTGRES_PASSWORD: app", "      POSTGRES_DB: app",
      "    volumes:", "      - db-data:/var/lib/postgresql/data", "    healthcheck:", "      test: [\"CMD-SHELL\", \"pg_isready -U app -d app\"]",
      "      interval: 5s", "      timeout: 5s", "      retries: 10", "    restart: unless-stopped");
    if (opt.redis) C.push(
      "", "  cache:", "    image: redis:7-alpine", "    command: [\"redis-server\", \"--appendonly\", \"yes\"]", "    volumes:", "      - redis-data:/data",
      "    healthcheck:", "      test: [\"CMD\", \"redis-cli\", \"ping\"]", "      interval: 5s", "      timeout: 3s", "      retries: 10", "    restart: unless-stopped");
    const vols = [opt.postgres && "db-data", opt.redis && "redis-data"].filter(Boolean);
    if (vols.length) C.push("", "volumes:", ...vols.map((v) => `  ${v}:`));
    compose = C.join("\n") + "\n";
  }

  const I = [".git", ".gitignore", ".dockerignore", "Dockerfile*", "docker-compose*.yml", "compose*.yml", ".env", ".env.*", "!.env.example", "*.log", ".DS_Store", ".vscode", ".idea", "README.md"];
  const per = {
    node: ["node_modules", "npm-debug.log*", "coverage", ".next", ".nuxt", "dist", "build"],
    bun: ["node_modules", "coverage", "dist"],
    static: ["node_modules", "coverage", "dist", "build"],
    python: ["__pycache__", "*.py[cod]", ".venv", "venv", ".pytest_cache", ".mypy_cache", ".ruff_cache", ".coverage", "htmlcov", "*.egg-info"],
    rust: ["target", "**/*.rs.bk"],
    go: ["bin", "*.test", "*.out", "coverage.*"]
  }[opt.stack] || [];
  if (!ms && opt.stack === "static") per.splice(per.indexOf("dist"), 1);
  const dockerignore = [...I, "", ...per].join("\n") + "\n";
  return { dockerfile, compose, dockerignore };
}

/* ------------------------------------------------------------------ */
/* chmod                                                               */
/* ------------------------------------------------------------------ */

/** "755", "0755", "4755" → número (0…0o7777) o null. */
export function modeFromOctal(s) {
  const t = String(s).trim().replace(/^0o/i, "");
  if (!/^[0-7]{3,4}$/.test(t) && !/^0[0-7]{4}$/.test(t)) return null;
  return parseInt(t, 8) & 0o7777;
}

export function modeToOctal(m) {
  const sp = (m >> 9) & 7;
  const base = (m & 0o777).toString(8).padStart(3, "0");
  return sp ? `${sp}${base}` : base;
}

export function modeToSymbolic(m) {
  const tri = (v, special, ch) => {
    const x = v & 1;
    const xc = special ? (x ? ch : ch.toUpperCase()) : x ? "x" : "-";
    return `${v & 4 ? "r" : "-"}${v & 2 ? "w" : "-"}${xc}`;
  };
  return tri((m >> 6) & 7, m & 0o4000, "s") + tri((m >> 3) & 7, m & 0o2000, "s") + tri(m & 7, m & 0o1000, "t");
}

/** "rwsr-xr-x" (con o sin tipo de archivo delante, p. ej. "-rw-r--r--") → número o null. */
export function modeFromSymbolic(s) {
  let t = String(s).trim();
  if (t.length === 10) t = t.slice(1);
  if (!/^[r-][w-][xsS-][r-][w-][xsS-][r-][w-][xtT-]$/.test(t)) return null;
  let m = 0;
  const bits = [0o400, 0o200, 0o100, 0o040, 0o020, 0o010, 0o004, 0o002, 0o001];
  for (let i = 0; i < 9; i++) {
    const c = t[i];
    if (c === "-") continue;
    if (c === "S" || c === "T") { /* bit especial sin x */ } else m |= bits[i];
    if (i === 2 && (c === "s" || c === "S")) m |= 0o4000;
    if (i === 5 && (c === "s" || c === "S")) m |= 0o2000;
    if (i === 8 && (c === "t" || c === "T")) m |= 0o1000;
  }
  return m;
}

/** Notación simbólica para el comando: u=rwx,g=rx,o=rx (+ s/t). */
export function modeToChmodSymbolic(m) {
  const who = [["u", 6, 0o4000, "s"], ["g", 3, 0o2000, "s"], ["o", 0, 0o1000, "t"]];
  return who.map(([w, sh, sb, ch]) => {
    const v = (m >> sh) & 7;
    return `${w}=${v & 4 ? "r" : ""}${v & 2 ? "w" : ""}${v & 1 ? "x" : ""}${m & sb ? ch : ""}`;
  }).join(",");
}

/* ------------------------------------------------------------------ */
/* Códigos HTTP                                                        */
/* ------------------------------------------------------------------ */

export const HTTP_CLASSES = {
  1: "Informativas", 2: "Éxito", 3: "Redirecciones", 4: "Errores del cliente", 5: "Errores del servidor"
};

// [código, frase oficial, nombre en español, descripción]
export const HTTP_CODES = [
  [100, "Continue", "Continuar", "El servidor recibió las cabeceras; el cliente puede enviar el cuerpo."],
  [101, "Switching Protocols", "Cambio de protocolo", "El servidor acepta cambiar de protocolo, p. ej. a WebSocket."],
  [102, "Processing", "Procesando", "WebDAV: la petición se está procesando, aún no hay respuesta."],
  [103, "Early Hints", "Pistas anticipadas", "Cabeceras Link adelantadas para precargar recursos."],
  [200, "OK", "Correcto", "La petición se completó con éxito."],
  [201, "Created", "Creado", "Se creó un recurso nuevo; suele incluir la cabecera Location."],
  [202, "Accepted", "Aceptado", "La petición se aceptó, pero se procesará más tarde."],
  [203, "Non-Authoritative Information", "Información no autoritativa", "La respuesta viene modificada por un proxy."],
  [204, "No Content", "Sin contenido", "Éxito sin cuerpo de respuesta."],
  [205, "Reset Content", "Restablecer contenido", "Éxito; el cliente debe limpiar el formulario o la vista."],
  [206, "Partial Content", "Contenido parcial", "Se devuelve solo el rango pedido con Range."],
  [207, "Multi-Status", "Multiestado", "WebDAV: varios códigos de estado en un mismo cuerpo."],
  [208, "Already Reported", "Ya informado", "WebDAV: miembros ya enumerados en una respuesta anterior."],
  [226, "IM Used", "IM usado", "Respuesta resultado de aplicar manipulaciones de instancia (delta)."],
  [300, "Multiple Choices", "Varias opciones", "Hay varias representaciones posibles del recurso."],
  [301, "Moved Permanently", "Movido permanentemente", "El recurso tiene una URL nueva definitiva."],
  [302, "Found", "Encontrado", "Redirección temporal a otra URL."],
  [303, "See Other", "Ver otro", "Consulta otra URL con GET, típico tras un POST."],
  [304, "Not Modified", "No modificado", "La copia en caché sigue siendo válida."],
  [305, "Use Proxy", "Usar proxy", "Obsoleto: el recurso debe pedirse a través de un proxy."],
  [307, "Temporary Redirect", "Redirección temporal", "Como 302, pero conserva el método y el cuerpo."],
  [308, "Permanent Redirect", "Redirección permanente", "Como 301, pero conserva el método y el cuerpo."],
  [400, "Bad Request", "Petición incorrecta", "La petición está mal formada o es inválida."],
  [401, "Unauthorized", "No autenticado", "Falta autenticación o las credenciales no son válidas."],
  [402, "Payment Required", "Pago requerido", "Reservado para pagos; algunas APIs lo usan para cuotas."],
  [403, "Forbidden", "Prohibido", "Autenticado, pero sin permiso para este recurso."],
  [404, "Not Found", "No encontrado", "El recurso no existe en esta URL."],
  [405, "Method Not Allowed", "Método no permitido", "El recurso no admite este método HTTP."],
  [406, "Not Acceptable", "No aceptable", "No hay representación compatible con las cabeceras Accept."],
  [407, "Proxy Authentication Required", "Autenticación de proxy requerida", "Hay que autenticarse en el proxy."],
  [408, "Request Timeout", "Tiempo de espera agotado", "El servidor se cansó de esperar la petición."],
  [409, "Conflict", "Conflicto", "Choca con el estado actual del recurso (p. ej. duplicado)."],
  [410, "Gone", "Ya no existe", "El recurso se eliminó para siempre."],
  [411, "Length Required", "Longitud requerida", "Falta la cabecera Content-Length."],
  [412, "Precondition Failed", "Precondición fallida", "No se cumple una condición como If-Match."],
  [413, "Content Too Large", "Contenido demasiado grande", "El cuerpo supera el tamaño permitido."],
  [414, "URI Too Long", "URI demasiado larga", "La URL es más larga de lo que el servidor acepta."],
  [415, "Unsupported Media Type", "Tipo de medio no admitido", "El Content-Type del cuerpo no está soportado."],
  [416, "Range Not Satisfiable", "Rango no satisfacible", "El rango pedido está fuera del recurso."],
  [417, "Expectation Failed", "Expectativa fallida", "No se puede cumplir la cabecera Expect."],
  [418, "I'm a teapot", "Soy una tetera", "Broma del RFC 2324: la tetera se niega a hacer café."],
  [421, "Misdirected Request", "Petición mal dirigida", "El servidor no puede responder para este host."],
  [422, "Unprocessable Content", "Contenido no procesable", "Sintaxis correcta, pero los datos no son válidos."],
  [423, "Locked", "Bloqueado", "WebDAV: el recurso está bloqueado."],
  [424, "Failed Dependency", "Dependencia fallida", "WebDAV: falló una petición de la que dependía esta."],
  [425, "Too Early", "Demasiado pronto", "No se procesa una petición que podría repetirse (TLS 0-RTT)."],
  [426, "Upgrade Required", "Actualización requerida", "El cliente debe cambiar de protocolo, p. ej. a TLS."],
  [428, "Precondition Required", "Precondición requerida", "El servidor exige peticiones condicionales."],
  [429, "Too Many Requests", "Demasiadas peticiones", "Límite de frecuencia superado; mira Retry-After."],
  [431, "Request Header Fields Too Large", "Cabeceras demasiado grandes", "Las cabeceras de la petición son excesivas."],
  [451, "Unavailable For Legal Reasons", "No disponible por motivos legales", "Bloqueado por una exigencia legal."],
  [500, "Internal Server Error", "Error interno del servidor", "Error inesperado en el servidor."],
  [501, "Not Implemented", "No implementado", "El servidor no admite la funcionalidad pedida."],
  [502, "Bad Gateway", "Puerta de enlace incorrecta", "El proxy recibió una respuesta inválida del servidor de origen."],
  [503, "Service Unavailable", "Servicio no disponible", "Sobrecarga o mantenimiento; reintenta más tarde."],
  [504, "Gateway Timeout", "Tiempo de espera de la puerta de enlace", "El servidor de origen no respondió a tiempo al proxy."],
  [505, "HTTP Version Not Supported", "Versión HTTP no admitida", "El servidor no admite esa versión de HTTP."],
  [506, "Variant Also Negotiates", "La variante también negocia", "Error de configuración en la negociación de contenido."],
  [507, "Insufficient Storage", "Almacenamiento insuficiente", "WebDAV: no hay espacio para guardar el recurso."],
  [508, "Loop Detected", "Bucle detectado", "WebDAV: se detectó un bucle infinito."],
  [510, "Not Extended", "No extendido", "Faltan extensiones necesarias en la petición."],
  [511, "Network Authentication Required", "Autenticación de red requerida", "Hay que autenticarse en la red (portal cautivo)."]
];

/* ------------------------------------------------------------------ */
/* Datos de prueba                                                     */
/* ------------------------------------------------------------------ */

const rand = () => {
  const a = new Uint32Array(2);
  globalThis.crypto.getRandomValues(a);
  return (a[0] * 2 ** 21 + (a[1] >>> 11)) / 2 ** 53;
};
const randInt = (min, max) => min + Math.floor(rand() * (max - min + 1));
const pick = (arr) => arr[Math.floor(rand() * arr.length)];
const uuid = () => {
  const b = new Uint8Array(16);
  globalThis.crypto.getRandomValues(b);
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
};

const FIRST = ["Sofía", "Mateo", "Valentina", "Santiago", "Isabella", "Sebastián", "Camila", "Matías", "Valeria", "Benjamín", "Lucía", "Nicolás", "Martina", "Diego", "Emilia", "Tomás", "Renata", "Joaquín", "Paula", "Gabriel", "Daniela", "Lucas", "Mariana", "Alejandro", "Florencia", "Andrés", "Agustina", "Emiliano", "Antonella", "Facundo", "Ximena", "Bruno", "Josefina", "Pablo", "Carolina", "Julián"];
const LAST = ["García", "Rodríguez", "González", "Fernández", "López", "Martínez", "Sánchez", "Pérez", "Gómez", "Díaz", "Romero", "Álvarez", "Torres", "Ruiz", "Ramírez", "Flores", "Herrera", "Medina", "Castro", "Vargas", "Rojas", "Morales", "Ortiz", "Silva", "Núñez", "Mendoza", "Gutiérrez", "Navarro", "Ríos", "Acosta"];
const CITIES = ["Buenos Aires", "Ciudad de México", "Bogotá", "Lima", "Santiago", "Madrid", "Barcelona", "Montevideo", "Quito", "Caracas", "Guadalajara", "Medellín", "Córdoba", "Rosario", "Valparaíso", "Sevilla", "Valencia", "Asunción", "La Paz", "San José", "Panamá", "Monterrey", "Cali", "Mendoza", "Arequipa"];
const COUNTRIES = ["Argentina", "México", "Colombia", "Perú", "Chile", "España", "Uruguay", "Ecuador", "Venezuela", "Paraguay", "Bolivia", "Costa Rica", "Panamá", "Guatemala", "República Dominicana", "Cuba", "Honduras", "El Salvador", "Nicaragua", "Puerto Rico"];
const COMPANY_A = ["Andes", "Pampa", "Sol", "Cóndor", "Austral", "Nova", "Delta", "Atlas", "Quetzal", "Jaguar", "Brisa", "Faro", "Cumbre", "Río", "Volcán"];
const COMPANY_B = ["Tech", "Labs", "Digital", "Soluciones", "Sistemas", "Software", "Data", "Consultores", "Studio", "Cloud", "Logística", "Group"];
const WORDS = "casa mesa libro árbol río ciudad nube camino puerto luz tiempo mundo idea valor punto sistema código dato equipo proyecto proceso modelo cliente servicio pedido producto usuario mensaje archivo carpeta servidor red clave tarea plan meta viaje mapa".split(" ");
const DOMAINS = ["ejemplo.com", "correo.com", "mail.com", "empresa.io", "test.dev", "demo.org"];
const strip = (s) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "");
const sentence = () => {
  const n = randInt(6, 14);
  const ws = Array.from({ length: n }, () => pick(WORDS));
  return ws.join(" ").replace(/^./, (c) => c.toUpperCase()) + ".";
};
const pad2 = (n) => String(n).padStart(2, "0");

export const MOCK_TYPES = ["uuid", "name", "firstName", "lastName", "email", "phone", "city", "country", "company", "word", "sentence", "paragraph", "url", "ip", "color", "int:1-100", "float:0-1", "bool", "date", "datetime", "pick:a|b|c", "seq"];

export const MOCK_TEMPLATE = `{
  "id": "uuid",
  "nombre": "name",
  "email": "email",
  "edad": "int:18-65",
  "activo": "bool",
  "ciudad": "city",
  "creado": "date"
}`;

function mockValue(spec, ctx) {
  if (typeof spec !== "string") return spec;
  const [type, ...restParts] = spec.split(":");
  const arg = restParts.join(":");
  const range = (def) => {
    const m = /^\s*(-?\d+(?:\.\d+)?)\s*-\s*(-?\d+(?:\.\d+)?)\s*$/.exec(arg);
    if (!m) return def;
    const a = Number(m[1]), b = Number(m[2]);
    return a <= b ? [a, b] : [b, a];
  };
  switch (type) {
    case "uuid": return uuid();
    case "name": case "fullName": return `${ctx.first()} ${ctx.last()}`;
    case "firstName": return ctx.first();
    case "lastName": return ctx.last();
    case "email": return `${strip(ctx.first())}.${strip(ctx.last())}${randInt(1, 99)}@${pick(DOMAINS)}`;
    case "phone": return `+${pick(["54 9 11", "52 55", "57 3", "56 9", "34 6", "51 9"])} ${randInt(1000, 9999)} ${randInt(1000, 9999)}`;
    case "city": return pick(CITIES);
    case "country": return pick(COUNTRIES);
    case "company": return `${pick(COMPANY_A)} ${pick(COMPANY_B)}`;
    case "word": return pick(WORDS);
    case "sentence": return sentence();
    case "paragraph": return Array.from({ length: randInt(3, 5) }, sentence).join(" ");
    case "url": return `https://${pick(DOMAINS)}/${pick(WORDS)}/${randInt(1, 999)}`;
    case "ip": return `${randInt(1, 223)}.${randInt(0, 255)}.${randInt(0, 255)}.${randInt(1, 254)}`;
    case "color": return `#${randInt(0, 0xffffff).toString(16).padStart(6, "0")}`;
    case "int": { const [a, b] = range([0, 1000]); return randInt(Math.ceil(a), Math.floor(b)); }
    case "float": {
      const [a, b] = range([0, 1]);
      const dec = Math.max(2, ...(arg.match(/\.(\d+)/g) || []).map((x) => x.length - 1));
      return Number((a + rand() * (b - a)).toFixed(Math.min(dec, 6)));
    }
    case "bool": case "boolean": return rand() < 0.5;
    case "date": case "datetime": {
      const now = Date.now();
      const d = new Date(now - Math.floor(rand() * 3 * 365 * 86400000));
      if (type === "date") return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`;
      d.setUTCMilliseconds(0);
      return d.toISOString().replace(".000Z", "Z");
    }
    case "pick": { const opts = arg.split("|").map((s) => s.trim()).filter(Boolean); return opts.length ? pick(opts) : null; }
    case "seq": return ctx.seq();
    default: return spec; // literal
  }
}

/** Genera registros a partir de una plantilla {campo: "tipo"}. Admite objetos anidados y ["tipo", n]. */
export function mockRecords(template, count = 10) {
  const tpl = typeof template === "string" ? JSON.parse(template) : template;
  if (!tpl || typeof tpl !== "object" || Array.isArray(tpl)) throw new Error("La plantilla debe ser un objeto JSON");
  const n = Math.max(1, Math.min(10000, Math.floor(Number(count) || 1)));
  const seqs = new Map();
  const build = (node, path, rowCtx) => {
    if (Array.isArray(node)) {
      const [spec, len] = node;
      const k = typeof len === "number" ? len : randInt(1, 3);
      return Array.from({ length: k }, (_, i) => build(spec, `${path}[${i}]`, rowCtx));
    }
    if (node && typeof node === "object") return Object.fromEntries(Object.entries(node).map(([k, v]) => [k, build(v, `${path}.${k}`, rowCtx)]));
    return mockValue(node, { ...rowCtx, seq: () => { const v = (seqs.get(path) || 0) + 1; seqs.set(path, v); return v; } });
  };
  return Array.from({ length: n }, () => {
    // Nombre y apellido coherentes dentro del mismo registro (name ↔ email).
    const f = pick(FIRST), l = pick(LAST);
    return build(tpl, "$", { first: () => f, last: () => l });
  });
}

const sqlIdent = (s) => (/^[A-Za-z_][A-Za-z0-9_]*$/.test(s) ? s : `"${String(s).replace(/"/g, '""')}"`);
const sqlValue = (v) => {
  if (v === null || v === undefined) return "NULL";
  if (typeof v === "number") return Number.isFinite(v) ? String(v) : "NULL";
  if (typeof v === "boolean") return v ? "TRUE" : "FALSE";
  const s = typeof v === "object" ? JSON.stringify(v) : String(v);
  return `'${s.replace(/'/g, "''")}'`;
};

/** INSERT de varias filas. */
export function toSqlInsert(rows, table = "tabla") {
  const arr = Array.isArray(rows) ? rows : [rows];
  if (!arr.length) return "";
  const cols = [...new Set(arr.flatMap((r) => (r && typeof r === "object" ? Object.keys(r) : [])))];
  return `INSERT INTO ${sqlIdent(table || "tabla")} (${cols.map(sqlIdent).join(", ")}) VALUES\n${arr.map((r) => `  (${cols.map((c) => sqlValue(r?.[c])).join(", ")})`).join(",\n")};`;
}

/* ------------------------------------------------------------------ */
/* Zonas horarias                                                      */
/* ------------------------------------------------------------------ */

export const TZ_DEFAULT = ["UTC", "America/Argentina/Buenos_Aires", "America/Mexico_City", "America/Bogota", "America/Santiago", "America/Sao_Paulo", "America/New_York", "America/Los_Angeles", "Europe/Madrid", "Europe/London", "Europe/Berlin", "Asia/Tokyo", "Asia/Shanghai", "Asia/Kolkata", "Australia/Sydney"];

const dtfCache = new Map();
function partsFmt(zone) {
  let f = dtfCache.get(zone);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", { timeZone: zone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" });
    dtfCache.set(zone, f);
  }
  return f;
}

export function isValidZone(zone) {
  if (!zone || typeof zone !== "string") return false;
  try { new Intl.DateTimeFormat("en-US", { timeZone: zone }); return true; } catch { return false; }
}

/** Fecha y hora de pared de un instante en una zona. */
export function wallIn(ms, zone) {
  const p = Object.fromEntries(partsFmt(zone).formatToParts(new Date(ms)).filter((x) => x.type !== "literal").map((x) => [x.type, Number(x.value)]));
  return { y: p.year, mo: p.month, d: p.day, h: p.hour % 24, mi: p.minute, s: p.second };
}

/** Desfase de la zona en minutos para un instante (UTC+2 → 120). */
export function tzOffset(ms, zone) {
  const w = wallIn(ms, zone);
  const asUtc = Date.UTC(w.y, w.mo - 1, w.d, w.h, w.mi, w.s);
  return Math.round((asUtc - Math.floor(ms / 1000) * 1000) / 60000);
}

/**
 * Hora de pared en una zona → instante (ms). Corrige el desfase de forma iterativa; si la hora no
 * existe (salto de horario de verano) devuelve el instante equivalente desplazado y gap = true.
 */
export function zonedToInstant(wall, zone) {
  const guess = Date.UTC(wall.y, wall.mo - 1, wall.d, wall.h, wall.mi, wall.s || 0);
  const DAY = 86400000;
  const before = tzOffset(guess - DAY, zone), after = tzOffset(guess + DAY, zone);
  // Candidatos: los desfases de alrededor; vale el que reproduce la misma hora de pared.
  const valid = [...new Set([before, tzOffset(guess, zone), after])]
    .map((o) => guess - o * 60000)
    .filter((t) => tzOffset(t, zone) * 60000 === guess - t)
    .sort((a, b) => a - b);
  // Hora ambigua (atrasar el reloj): la primera ocurrencia. Hora inexistente (adelantar):
  // se aplica el desfase anterior al cambio, como hace Temporal ("compatible"): 02:30 → 03:30.
  if (valid.length) return { ms: valid[0], gap: false };
  return { ms: guess - before * 60000, gap: true };
}

export function formatOffset(min) {
  const sign = min < 0 ? "−" : "+";
  const a = Math.abs(min);
  return `UTC${sign}${pad2(Math.floor(a / 60))}:${pad2(a % 60)}`;
}

/** Diferencia de días de calendario entre dos fechas de pared. */
export function dayDiff(a, b) {
  return Math.round((Date.UTC(b.y, b.mo - 1, b.d) - Date.UTC(a.y, a.mo - 1, a.d)) / 86400000);
}

/* ------------------------------------------------------------------ */
/* Semver                                                              */
/* ------------------------------------------------------------------ */

const SEMVER_RE = /^\s*[v=]*\s*(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-((?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*)(?:\.(?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*))*))?(?:\+([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?\s*$/;

export function semverParse(v) {
  if (v && typeof v === "object") return v;
  const m = SEMVER_RE.exec(String(v ?? ""));
  if (!m) return null;
  return {
    major: Number(m[1]), minor: Number(m[2]), patch: Number(m[3]),
    pre: m[4] ? m[4].split(".").map((x) => (/^\d+$/.test(x) ? Number(x) : x)) : [],
    build: m[5] ? m[5].split(".") : []
  };
}

export function semverFormat(p) {
  return `${p.major}.${p.minor}.${p.patch}${p.pre.length ? `-${p.pre.join(".")}` : ""}`;
}

function cmpIdent(a, b) {
  const an = typeof a === "number", bn = typeof b === "number";
  if (an && bn) return a === b ? 0 : a < b ? -1 : 1;
  if (an) return -1;
  if (bn) return 1;
  return a === b ? 0 : a < b ? -1 : 1;
}

/** -1, 0 o 1 según la precedencia semver (el build se ignora). */
export function semverCompare(a, b) {
  const x = semverParse(a), y = semverParse(b);
  if (!x || !y) throw new Error("Versión no válida");
  for (const k of ["major", "minor", "patch"]) if (x[k] !== y[k]) return x[k] < y[k] ? -1 : 1;
  if (!x.pre.length && !y.pre.length) return 0;
  if (!x.pre.length) return 1;
  if (!y.pre.length) return -1;
  for (let i = 0; i < Math.max(x.pre.length, y.pre.length); i++) {
    if (x.pre[i] === undefined) return -1;
    if (y.pre[i] === undefined) return 1;
    const c = cmpIdent(x.pre[i], y.pre[i]);
    if (c) return c;
  }
  return 0;
}

/** Tipo de diferencia entre dos versiones: major, minor, patch, prerelease o null. */
export function semverDiff(a, b) {
  const x = semverParse(a), y = semverParse(b);
  if (!x || !y) return null;
  if (semverCompare(x, y) === 0) return null;
  const pre = x.pre.length || y.pre.length ? "pre" : "";
  if (x.major !== y.major) return `${pre}major`;
  if (x.minor !== y.minor) return `${pre}minor`;
  if (x.patch !== y.patch) return `${pre}patch`;
  return "prerelease";
}

const isX = (s) => s === undefined || s === "" || s === "*" || s === "x" || s === "X";
const v3 = (M, m, p, pre = []) => ({ major: M, minor: m, patch: p, pre, build: [] });
const C = (op, ver) => ({ op, ver });

function desugar(tok) {
  if (tok === "" || tok === "*" || tok === "x" || tok === "X") return [C(">=", v3(0, 0, 0))];
  const m = /^(<=|>=|<|>|=|\^|~>?|)v?(\*|x|X|\d+)(?:\.(\*|x|X|\d+))?(?:\.(\*|x|X|\d+))?(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/.exec(tok);
  if (!m) throw new Error(`Rango no válido: «${tok}»`);
  let [, op, Ms, ms, ps, preS] = m;
  const pre = preS ? preS.split(".").map((x) => (/^\d+$/.test(x) ? Number(x) : x)) : [];
  const xM = isX(Ms), xm = xM || isX(ms), xp = xm || isX(ps);
  const M = xM ? 0 : Number(Ms), mi = xm ? 0 : Number(ms), p = xp ? 0 : Number(ps);
  const z = [0];
  if (op === "~" || op === "~>") {
    if (xM) return [C(">=", v3(0, 0, 0))];
    if (xm) return [C(">=", v3(M, 0, 0)), C("<", v3(M + 1, 0, 0, z))];
    return [C(">=", v3(M, mi, p, pre)), C("<", v3(M, mi + 1, 0, z))];
  }
  if (op === "^") {
    if (xM) return [C(">=", v3(0, 0, 0))];
    if (xm) return [C(">=", v3(M, 0, 0)), C("<", v3(M + 1, 0, 0, z))];
    if (xp) return M === 0 ? [C(">=", v3(0, mi, 0)), C("<", v3(0, mi + 1, 0, z))] : [C(">=", v3(M, mi, 0)), C("<", v3(M + 1, 0, 0, z))];
    if (M !== 0) return [C(">=", v3(M, mi, p, pre)), C("<", v3(M + 1, 0, 0, z))];
    if (mi !== 0) return [C(">=", v3(0, mi, p, pre)), C("<", v3(0, mi + 1, 0, z))];
    return [C(">=", v3(0, 0, p, pre)), C("<", v3(0, 0, p + 1, z))];
  }
  if (op === "" || op === "=") {
    if (xM) return [C(">=", v3(0, 0, 0))];
    if (xm) return [C(">=", v3(M, 0, 0)), C("<", v3(M + 1, 0, 0, z))];
    if (xp) return [C(">=", v3(M, mi, 0)), C("<", v3(M, mi + 1, 0, z))];
    return [C("=", v3(M, mi, p, pre))];
  }
  // Comparadores con versiones parciales
  if (xM) return op === ">=" || op === "<=" ? [C(">=", v3(0, 0, 0))] : [C("<", v3(0, 0, 0, z))];
  if (!xp) return [C(op, v3(M, mi, p, pre))];
  if (op === ">") return xm ? [C(">=", v3(M + 1, 0, 0))] : [C(">=", v3(M, mi + 1, 0))];
  if (op === ">=") return [C(">=", v3(M, mi, 0))];
  if (op === "<") return [C("<", v3(M, mi, 0, z))];
  /* <= */ return xm ? [C("<", v3(M + 1, 0, 0, z))] : [C("<", v3(M, mi + 1, 0, z))];
}

function hyphenBounds(lo, hi) {
  const low = desugar(lo.replace(/^[v=]+/, ""));
  const loC = low[0].op === "=" ? [C(">=", low[0].ver)] : low.filter((c) => c.op === ">=");
  const hm = /^v?(\*|x|X|\d+)(?:\.(\*|x|X|\d+))?(?:\.(\*|x|X|\d+))?(?:-([0-9A-Za-z.-]+))?/.exec(hi);
  if (!hm) throw new Error(`Rango no válido: «${hi}»`);
  const [, Ms, ms, ps] = hm;
  let hiC;
  if (isX(Ms)) hiC = [];
  else if (isX(ms)) hiC = [C("<", v3(Number(Ms) + 1, 0, 0, [0]))];
  else if (isX(ps)) hiC = [C("<", v3(Number(Ms), Number(ms) + 1, 0, [0]))];
  else hiC = [C("<=", semverParse(hi))];
  return [...loC, ...hiC];
}

/** Rango → lista (OR) de conjuntos (AND) de comparadores. */
export function semverRange(range) {
  return String(range).split("||").map((part) => {
    const s = part.trim();
    const hy = /^(\S+)\s+-\s+(\S+)$/.exec(s);
    if (hy) return hyphenBounds(hy[1], hy[2]);
    const toks = s.replace(/(<=|>=|<|>|=|\^|~>?)\s+/g, "$1").split(/\s+/).filter(Boolean);
    if (!toks.length) return [C(">=", v3(0, 0, 0))];
    return toks.flatMap(desugar);
  });
}

export function semverRangeText(range) {
  return semverRange(range).map((set) => set.map((c) => `${c.op === "=" ? "" : c.op}${semverFormat(c.ver)}`).join(" ")).join(" || ");
}

function testComp(v, c) {
  const r = semverCompare(v, c.ver);
  switch (c.op) {
    case "=": return r === 0;
    case ">": return r > 0;
    case ">=": return r >= 0;
    case "<": return r < 0;
    case "<=": return r <= 0;
    default: return false;
  }
}

/** ¿La versión cumple el rango? Igual que node-semver: una prerelease solo cumple si algún comparador del mismo conjunto apunta a su misma versión base con prerelease. */
export function semverSatisfies(version, range) {
  const v = semverParse(version);
  if (!v) throw new Error("Versión no válida");
  return semverRange(range).some((set) => {
    if (!set.every((c) => testComp(v, c))) return false;
    if (!v.pre.length) return true;
    return set.some((c) => c.ver.pre.length && !(c.ver.pre.length === 1 && c.ver.pre[0] === 0 && c.op === "<")
      && c.ver.major === v.major && c.ver.minor === v.minor && c.ver.patch === v.patch);
  });
}

/** Incrementa una versión: major, minor, patch, premajor, preminor, prepatch o prerelease. */
export function semverInc(version, release, id = "") {
  const p = semverParse(version);
  if (!p) throw new Error("Versión no válida");
  const v = { ...p, pre: [...p.pre], build: [] };
  const preId = () => (id ? [id, 0] : [0]);
  switch (release) {
    case "major":
      if (!(v.minor === 0 && v.patch === 0 && v.pre.length)) v.major++;
      v.minor = 0; v.patch = 0; v.pre = [];
      break;
    case "minor":
      if (!(v.patch === 0 && v.pre.length)) v.minor++;
      v.patch = 0; v.pre = [];
      break;
    case "patch":
      if (!v.pre.length) v.patch++;
      v.pre = [];
      break;
    case "premajor": v.major++; v.minor = 0; v.patch = 0; v.pre = preId(); break;
    case "preminor": v.minor++; v.patch = 0; v.pre = preId(); break;
    case "prepatch": v.patch++; v.pre = preId(); break;
    case "prerelease":
      if (!v.pre.length) { v.patch++; v.pre = preId(); break; }
      if (id && v.pre[0] !== id) { v.pre = [id, 0]; break; }
      {
        let i = v.pre.length - 1;
        while (i >= 0 && typeof v.pre[i] !== "number") i--;
        if (i >= 0) v.pre[i]++;
        else v.pre.push(0);
      }
      break;
    default: throw new Error(`Incremento desconocido: ${release}`);
  }
  return semverFormat(v);
}
