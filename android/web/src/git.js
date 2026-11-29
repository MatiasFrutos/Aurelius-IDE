// Git integrado (isomorphic-git): clonar, ver cambios, commit, push, pull, ramas e historial.
// Los archivos y la red pasan por el puente nativo: sin CORS y funciona con GitHub, GitLab, Gitea…
import { Buffer } from "buffer";
import { fs as nfs, httpStream, bytesToB64, b64ToBytes } from "./native.js";
import { session } from "./store.js";
import * as editor from "./editor.js";
import { showDiff } from "./diff.js";
import { icon } from "./icons.js";
import { t } from "./i18n.js";
import { $, esc, toast, sheet, dialog, prompt, confirm, timeAgo, basename } from "./ui.js";

globalThis.Buffer = globalThis.Buffer || Buffer;

let gitLib = null;
async function lib() {
  if (!gitLib) gitLib = (await import("isomorphic-git")).default;
  return gitLib;
}

const CONF_KEY = "aurelius.mobile.git.v1";
const loadConf = () => { try { return JSON.parse(localStorage.getItem(CONF_KEY)) || {}; } catch { return {}; } };
const saveConf = (c) => { try { localStorage.setItem(CONF_KEY, JSON.stringify(c)); } catch { /* sin espacio */ } };

/* ------------------------------------------------------------------ */
/* Adaptador de sistema de archivos (API fs.promises sobre el puente)  */
/* ------------------------------------------------------------------ */

/** Ruta relativa al workspace, normalizada ("/demo/./src/../a" → "demo/a"). */
function rel(p) {
  const out = [];
  for (const seg of String(p).split("/")) {
    if (!seg || seg === ".") continue;
    if (seg === "..") out.pop();
    else out.push(seg);
  }
  return out.join("/");
}
const fsError = (code, path) => Object.assign(new Error(`${code}: ${path}`), { code });

function statObject(st) {
  const isDir = Boolean(st.dir);
  const mtime = Number(st.mtime) || 0;
  return {
    type: isDir ? "dir" : "file",
    mode: isDir ? 0o40000 : 0o100644,
    size: Number(st.size) || 0,
    ino: 0, uid: 1, gid: 1, dev: 1,
    mtimeMs: mtime, ctimeMs: mtime,
    mtime: new Date(mtime), ctime: new Date(mtime),
    isFile: () => !isDir,
    isDirectory: () => isDir,
    isSymbolicLink: () => false
  };
}

export const gitFs = {
  promises: {
    async readFile(path, opts) {
      const enc = typeof opts === "string" ? opts : opts?.encoding;
      let res;
      try { res = await nfs.readB64(rel(path)); } catch { throw fsError("ENOENT", path); }
      const bytes = b64ToBytes(res.b64);
      return enc === "utf8" || enc === "utf-8" ? new TextDecoder().decode(bytes) : bytes;
    },
    async writeFile(path, data) {
      if (typeof data === "string") await nfs.write(rel(path), data);
      else await nfs.writeB64(rel(path), bytesToB64(data instanceof Uint8Array ? data : new Uint8Array(data)));
    },
    async unlink(path) {
      const st = await nfs.stat(rel(path));
      if (!st.exists) throw fsError("ENOENT", path);
      await nfs.remove(rel(path));
    },
    async readdir(path) {
      const st = await nfs.stat(rel(path));
      if (!st.exists) throw fsError("ENOENT", path);
      if (!st.dir) throw fsError("ENOTDIR", path);
      return (await nfs.list(rel(path))).map((e) => e.name).filter((n) => !n.endsWith(".aurtmp"));
    },
    async mkdir(path) {
      const st = await nfs.stat(rel(path));
      if (st.exists) throw fsError("EEXIST", path);
      await nfs.mkdir(rel(path));
    },
    async rmdir(path) {
      const st = await nfs.stat(rel(path));
      if (!st.exists) throw fsError("ENOENT", path);
      if ((await nfs.list(rel(path))).length) throw fsError("ENOTEMPTY", path);
      await nfs.remove(rel(path));
    },
    async stat(path) {
      const st = await nfs.stat(rel(path));
      if (!st.exists) throw fsError("ENOENT", path);
      return statObject(st);
    },
    async lstat(path) {
      return gitFs.promises.stat(path);
    },
    async readlink(path) { throw fsError("ENOENT", path); },
    async symlink() { throw fsError("ENOTSUP", "symlink"); },
    async chmod() { /* sin permisos POSIX */ }
  }
};

/* ------------------------------------------------------------------ */
/* Cliente HTTP para isomorphic-git (binario y en streaming)           */
/* ------------------------------------------------------------------ */

export const gitHttp = {
  async request({ url, method = "GET", headers = {}, body }) {
    let bodyB64 = null;
    if (body) {
      const parts = [];
      let len = 0;
      for await (const chunk of body) { parts.push(chunk); len += chunk.length; }
      const all = new Uint8Array(len);
      let off = 0;
      for (const p of parts) { all.set(p, off); off += p.length; }
      bodyB64 = bytesToB64(all);
    }
    return new Promise((resolve, reject) => {
      const queue = [];
      let waiting = null, finished = false, failure = null, started = false;
      const iterator = {
        [Symbol.asyncIterator]() {
          return {
            next() {
              if (queue.length) return Promise.resolve({ value: queue.shift(), done: false });
              if (failure) return Promise.reject(failure);
              if (finished) return Promise.resolve({ value: undefined, done: true });
              return new Promise((res, rej) => { waiting = { res, rej }; });
            }
          };
        }
      };
      const h = httpStream({
        url, method, headers, bodyB64, binary: true,
        onStatus: (statusCode, hdrs) => {
          started = true;
          resolve({ url, method, statusCode, statusMessage: statusCode >= 400 ? "Error" : "OK", headers: hdrs, body: iterator });
        },
        onData: (chunk) => {
          if (waiting) { const w = waiting; waiting = null; w.res({ value: chunk, done: false }); }
          else queue.push(chunk);
        }
      });
      h.done.then(() => {
        finished = true;
        if (waiting) { const w = waiting; waiting = null; w.res({ value: undefined, done: true }); }
      }).catch((err) => {
        finished = true;
        failure = err;
        if (waiting) { const w = waiting; waiting = null; w.rej(err); }
        if (!started) reject(err);
      });
    });
  }
};

/* ------------------------------------------------------------------ */
/* Operaciones                                                         */
/* ------------------------------------------------------------------ */

const dirOf = (project) => `/${project}`;

function author() {
  const c = loadConf();
  return { name: c.name || "Aurelius", email: c.email || "aurelius@localhost" };
}

function onAuth() {
  const c = loadConf();
  if (!c.token) return { cancel: true };
  return { username: c.username || "x-access-token", password: c.token };
}

export async function isRepo(project = session.project) {
  if (!project) return false;
  const st = await nfs.stat(`${project}/.git/HEAD`).catch(() => ({ exists: false }));
  return Boolean(st.exists);
}

export async function status(project = session.project) {
  const git = await lib();
  const matrix = await git.statusMatrix({ fs: gitFs, dir: dirOf(project) });
  return matrix
    .filter(([, head, work, stage]) => !(head === 1 && work === 1 && stage === 1))
    .map(([path, head, work, stage]) => ({
      path,
      head, work, stage,
      kind: head === 0 ? "A" : work === 0 ? "D" : "M",
      staged: (head === 0 && stage === 2) || (work === 0 && stage === 0) || (head === 1 && work === 2 && stage === 2)
    }));
}

async function commitAll(project, message) {
  const git = await lib();
  const dir = dirOf(project);
  const changes = await status(project);
  if (!changes.length) throw new Error("No hay cambios para confirmar");
  for (const c of changes) {
    if (c.work === 0) await git.remove({ fs: gitFs, dir, filepath: c.path });
    else await git.add({ fs: gitFs, dir, filepath: c.path });
  }
  const sha = await git.commit({ fs: gitFs, dir, message, author: author() });
  return { sha, count: changes.length };
}

/* ------------------------------------------------------------------ */
/* Interfaz                                                            */
/* ------------------------------------------------------------------ */

let root;
let busy = false;
let lastChanges = [];

export function init(el) {
  root = el;
  root.addEventListener("click", onClick);
}

function progressHost() {
  return $(".git-progress", root);
}

function setProgress(text, ratio = null) {
  const el = progressHost();
  if (!el) return;
  el.classList.toggle("show", Boolean(text));
  el.querySelector("span").textContent = text || "";
  el.querySelector("i").style.width = ratio == null ? "35%" : `${Math.round(ratio * 100)}%`;
  el.classList.toggle("indeterminate", ratio == null);
}

const PHASES = { "Counting objects": "Contando objetos", "Compressing objects": "Comprimiendo", "Receiving objects": "Recibiendo objetos", "Resolving deltas": "Resolviendo deltas", "Analyzing workdir": "Analizando", "Updating workdir": "Actualizando archivos" };
const onProgress = ({ phase, loaded, total }) => setProgress(`${PHASES[phase] || phase}${total ? ` ${loaded}/${total}` : "…"}`, total ? loaded / total : null);

async function run(label, fn) {
  if (busy) return toast("Espera a que termine la operación en curso");
  busy = true;
  setProgress(label);
  try {
    return await fn();
  } catch (err) {
    console.error(err);
    const msg = friendlyError(err);
    toast(msg, { kind: "error", ms: 5000 });
    return null;
  } finally {
    busy = false;
    setProgress("");
  }
}

function friendlyError(err) {
  const m = String(err?.message || err);
  if (err?.code === "HttpError" || /HTTP Error: 401|403/.test(m)) return "Acceso denegado: revisa el token en Ajustes de Git";
  if (/HTTP Error: 404/.test(m)) return "Repositorio no encontrado (¿URL correcta o privado sin token?)";
  if (err?.code === "UserCanceledError") return "Necesitas un token de acceso: configúralo en Ajustes de Git";
  if (err?.code === "PushRejectedError") return "Push rechazado: primero haz Pull para traer los cambios remotos";
  if (err?.code === "MergeNotSupportedError" || err?.code === "MergeConflictError") return "Hay conflictos que no se pueden fusionar automáticamente";
  if (err?.code === "CheckoutConflictError") return "Tienes cambios sin confirmar que se sobrescribirían: haz commit primero";
  if (/Sin conexión|Unable to resolve|connect/i.test(m)) return "Sin conexión con el servidor Git";
  return m.length > 160 ? `${m.slice(0, 160)}…` : m;
}

export async function render() {
  if (!root) return;
  const project = session.project;
  if (!project) {
    root.innerHTML = `<div class="git"><div class="git-empty">${icon("folder-open", 30)}<p>Abre un proyecto para usar Git.</p><button class="btn primary" data-git="clone">${icon("download", 17)} Clonar repositorio</button></div></div>`;
    return;
  }
  const repo = await isRepo(project);
  if (!repo) {
    root.innerHTML = `
      <div class="git">
        <div class="git-hero">
          <span class="git-logo">${icon("branch", 26)}</span>
          <h3>«${esc(project)}» no usa Git</h3>
          <p>Inicializa un repositorio para versionar tus cambios, o clona uno de GitHub, GitLab o cualquier servidor.</p>
          <div class="git-hero-actions">
            <button class="btn primary" data-git="init">${icon("plus", 17)} Inicializar repositorio</button>
            <button class="btn" data-git="clone">${icon("download", 17)} Clonar repositorio</button>
          </div>
        </div>
        ${credentialsCard()}
        ${progressHtml()}
      </div>`;
    return;
  }
  const git = await lib();
  const dir = dirOf(project);
  root.innerHTML = `<div class="git">${progressHtml()}<div class="git-loading">${icon("refresh", 18)} Leyendo el repositorio…</div></div>`;
  let branch = "", remotes = [], changes = [], commits = [];
  try {
    [branch, remotes] = await Promise.all([
      git.currentBranch({ fs: gitFs, dir, fullname: false }).catch(() => ""),
      git.listRemotes({ fs: gitFs, dir }).catch(() => [])
    ]);
    changes = await status(project);
    commits = await git.log({ fs: gitFs, dir, depth: 30 }).catch(() => []);
  } catch (err) {
    root.innerHTML = `<div class="git"><div class="git-empty"><p>No se pudo leer el repositorio: ${esc(friendlyError(err))}</p><button class="btn" data-git="refresh">Reintentar</button></div></div>`;
    return;
  }
  lastChanges = changes;
  const origin = remotes.find((r) => r.remote === "origin") || remotes[0];
  root.innerHTML = `
    <div class="git">
      ${progressHtml()}
      <div class="git-bar">
        <button class="git-branch" data-git="branches">${icon("branch", 16)}<b>${esc(branch || "(detached)")}</b>${icon("updown", 13)}</button>
        <span class="git-remote">${origin ? esc(origin.url.replace(/^https?:\/\//, "").replace(/\.git$/, "")) : "sin remoto"}</span>
        <button class="icon-btn" data-git="refresh" aria-label="Actualizar">${icon("refresh", 18)}</button>
        <button class="icon-btn" data-git="menu" aria-label="Más">${icon("more", 18)}</button>
      </div>
      <div class="git-sync">
        <button class="btn" data-git="pull" ${origin ? "" : "disabled"}>${icon("download", 17)} Pull</button>
        <button class="btn" data-git="push" ${origin ? "" : "disabled"}>${icon("upload", 17)} Push</button>
      </div>

      <section class="git-sec">
        <div class="sec-head"><h3>Cambios ${changes.length ? `<span class="count">${changes.length}</span>` : ""}</h3></div>
        ${changes.length ? `<div class="git-changes">${changes.map((c, i) => `
          <div class="git-file" data-i="${i}">
            <span class="git-kind k-${c.kind}">${c.kind}</span>
            <button class="git-file-main" data-git="diff" data-i="${i}"><b>${esc(basename(c.path))}</b><small>${esc(c.path.includes("/") ? c.path.slice(0, c.path.lastIndexOf("/")) : "")}</small></button>
            <button class="icon-btn" data-git="discard" data-i="${i}" aria-label="Descartar">${icon("undo", 16)}</button>
          </div>`).join("")}</div>
          <div class="git-commit">
            <textarea class="git-msg" rows="2" placeholder="Mensaje del commit" spellcheck="true"></textarea>
            <div class="git-commit-actions">
              <button class="chip" data-git="ai-msg">${icon("sparkles", 14)} Generar con IA</button>
              <button class="btn primary" data-git="commit">${icon("check", 17)} Commit (${changes.length})</button>
            </div>
          </div>` : `<p class="git-clean">${icon("check", 16)} Todo confirmado. No hay cambios.</p>`}
      </section>

      <section class="git-sec">
        <div class="sec-head"><h3>Historial</h3></div>
        <div class="git-log">${commits.length ? commits.map((c) => `
          <div class="git-commit-row">
            <span class="git-dot"></span>
            <div><b>${esc(c.commit.message.split("\n")[0])}</b><small>${esc(c.commit.author.name)} · ${timeAgo(c.commit.author.timestamp * 1000)} · <code>${c.oid.slice(0, 7)}</code></small></div>
          </div>`).join("") : `<p class="muted">Aún no hay commits.</p>`}</div>
      </section>
      ${credentialsCard()}
    </div>`;
}

function progressHtml() {
  return `<div class="git-progress"><span></span><div class="bar"><i></i></div></div>`;
}

function credentialsCard() {
  const c = loadConf();
  return `<button class="ai-card git-cred" data-git="settings">
    <span class="ai-card-ic">${icon("lock", 20)}</span>
    <span><b>Identidad y acceso</b><small>${esc(c.name || "Sin nombre")} · ${c.token ? "token configurado" : "sin token (solo repos públicos)"}</small></span>
    ${icon("chevron-right", 18)}
  </button>`;
}

async function onClick(e) {
  const btn = e.target.closest("[data-git]");
  if (!btn) return;
  const act = btn.dataset.git;
  const project = session.project;
  const dir = dirOf(project);
  const git = await lib();
  switch (act) {
    case "refresh": return render();
    case "settings": return settingsDialog();
    case "clone": return cloneRepo();
    case "init":
      await run("Inicializando…", async () => {
        await git.init({ fs: gitFs, dir, defaultBranch: "main" });
        const ignore = await nfs.stat(`${project}/.gitignore`);
        if (!ignore.exists) await nfs.write(`${project}/.gitignore`, "node_modules/\n.env\ndist/\n");
        toast("Repositorio inicializado");
      });
      return render();
    case "diff": return diffFile(lastChanges[Number(btn.dataset.i)]);
    case "discard": return discard(lastChanges[Number(btn.dataset.i)]);
    case "commit": {
      const msg = $(".git-msg", root)?.value.trim();
      if (!msg) { $(".git-msg", root)?.focus(); return toast("Escribe un mensaje para el commit"); }
      await editor.saveAll();
      const res = await run("Confirmando…", () => commitAll(project, msg));
      if (res) document.dispatchEvent(new CustomEvent("aurelius:haptic"));
      if (res) toast(res.count === 1 ? t("Commit {0} · 1 archivo", res.sha.slice(0, 7)) : t("Commit {0} · {1} archivos", res.sha.slice(0, 7), res.count));
      return render();
    }
    case "ai-msg": return aiMessage();
    case "push": {
      const branch = await git.currentBranch({ fs: gitFs, dir });
      const res = await run("Enviando…", () => git.push({ fs: gitFs, http: gitHttp, dir, remote: "origin", ref: branch, onAuth, onProgress }));
      if (res?.ok) { toast("Push completado ✓"); document.dispatchEvent(new CustomEvent("aurelius:haptic")); }
      else if (res && !res.ok) toast(`Push con errores: ${res.error || ""}`, { kind: "error" });
      return render();
    }
    case "pull": {
      await editor.saveAll();
      const branch = await git.currentBranch({ fs: gitFs, dir });
      const res = await run("Trayendo cambios…", async () => {
        await git.pull({ fs: gitFs, http: gitHttp, dir, ref: branch, singleBranch: true, author: author(), onAuth, onProgress });
        return true;
      });
      if (res) {
        for (const p of editor.openPaths()) if (p.startsWith(`${project}/`)) await editor.reloadFromDisk(p);
        document.dispatchEvent(new CustomEvent("aurelius:file-created"));
        toast("Pull completado ✓");
      }
      return render();
    }
    case "branches": return branches();
    case "menu": return repoMenu();
    default: return null;
  }
}

async function diffFile(c) {
  if (!c) return;
  const git = await lib();
  const dir = dirOf(session.project);
  let before = "";
  if (c.head === 1) {
    try {
      const oid = await git.resolveRef({ fs: gitFs, dir, ref: "HEAD" });
      const { blob } = await git.readBlob({ fs: gitFs, dir, oid, filepath: c.path });
      before = new TextDecoder().decode(blob);
    } catch { before = ""; }
  }
  let after = "";
  if (c.work !== 0) {
    const full = `${session.project}/${c.path}`;
    after = editor.textOf(full) ?? (await nfs.read(full).catch(() => ({ text: "" }))).text ?? "";
  }
  const res = await showDiff({ title: c.path, subtitle: c.kind === "A" ? "Archivo nuevo" : c.kind === "D" ? "Archivo eliminado" : "Cambios respecto al último commit", path: c.path, original: before, modified: after, readOnly: true });
  if (res === null) toast("Sin diferencias de contenido");
}

async function discard(c) {
  if (!c) return;
  if (!await confirm("Descartar cambios", c.kind === "A" ? `«${c.path}» es nuevo: se eliminará.` : `Se restaurará «${c.path}» como en el último commit.`, { ok: "Descartar", danger: true })) return;
  const git = await lib();
  const dir = dirOf(session.project);
  const full = `${session.project}/${c.path}`;
  await run("Descartando…", async () => {
    if (c.kind === "A") {
      await git.remove({ fs: gitFs, dir, filepath: c.path }).catch(() => {});
      await nfs.remove(full);
      editor.removed(full);
    } else {
      await git.checkout({ fs: gitFs, dir, filepaths: [c.path], force: true });
      await editor.reloadFromDisk(full);
    }
  });
  document.dispatchEvent(new CustomEvent("aurelius:file-created"));
  render();
}

async function aiMessage() {
  const changes = lastChanges.slice(0, 40);
  if (!changes.length) return;
  const { generate } = await import("./ai.js");
  const git = await lib();
  const dir = dirOf(session.project);
  let headOid = null;
  try { headOid = await git.resolveRef({ fs: gitFs, dir, ref: "HEAD" }); } catch { /* sin commits */ }
  let summary = "";
  for (const c of changes.slice(0, 12)) {
    let before = "";
    if (headOid && c.head === 1) {
      try { before = new TextDecoder().decode((await git.readBlob({ fs: gitFs, dir, oid: headOid, filepath: c.path })).blob); } catch { /* binario */ }
    }
    const after = c.work === 0 ? "" : (await nfs.read(`${session.project}/${c.path}`).catch(() => ({ text: "" }))).text || "";
    summary += `\n### ${c.kind} ${c.path}\n${lineDiff(before, after).slice(0, 2500)}\n`;
    if (summary.length > 12000) break;
  }
  const box = $(".git-msg", root);
  setProgress("La IA está escribiendo el mensaje…");
  try {
    const text = await generate(`${t("Escribe un mensaje de commit en formato Conventional Commits (tipo(ámbito): resumen en imperativo de máximo 72 caracteres; línea en blanco; 1-4 viñetas breves con el porqué si aporta). Devuelve solo el mensaje, sin comillas ni bloques de código.")}\n\n${t("Cambios")}:${summary}`);
    if (box) { box.value = text.trim().replace(/^```\w*\n?|```$/g, "").trim(); box.style.height = "auto"; box.style.height = `${Math.min(box.scrollHeight, 200)}px`; }
  } catch (err) {
    toast(err.message, { kind: "error" });
  } finally {
    setProgress("");
  }
}

/** Diff de líneas compacto (para el contexto de la IA). */
function lineDiff(a, b) {
  const A = a.split("\n"), B = b.split("\n");
  if (A.length * B.length > 4_000_000) return `(${A.length} → ${B.length} líneas)`;
  const n = A.length, m = B.length;
  const dp = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) dp[i][j] = A[i] === B[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const out = [];
  let i = 0, j = 0;
  while (i < n || j < m) {
    if (i < n && j < m && A[i] === B[j]) { i++; j++; }
    else if (j < m && (i === n || dp[i][j + 1] >= dp[i + 1][j])) out.push(`+ ${B[j++]}`);
    else out.push(`- ${A[i++]}`);
  }
  return out.join("\n");
}

async function branches() {
  const git = await lib();
  const dir = dirOf(session.project);
  const [list, current] = await Promise.all([git.listBranches({ fs: gitFs, dir }), git.currentBranch({ fs: gitFs, dir })]);
  const choice = await sheet({
    title: "Ramas",
    items: [
      ...list.map((b) => ({ label: b, raw: true, value: { switch: b }, icon: "branch", active: b === current })),
      "-",
      { label: "Nueva rama…", value: { create: true }, icon: "plus" }
    ]
  });
  if (!choice) return;
  if (choice.create) {
    const name = await prompt("Nueva rama", "", { placeholder: "feature/mi-cambio" });
    if (!name) return;
    await run("Creando rama…", () => git.branch({ fs: gitFs, dir, ref: name.replace(/\s+/g, "-"), checkout: true }));
    toast(`Ahora estás en «${name}»`);
  } else if (choice.switch !== current) {
    if (lastChanges.length && !await confirm("Cambiar de rama", "Tienes cambios sin confirmar; podrían perderse. ¿Continuar?", { ok: "Cambiar", danger: true })) return;
    await editor.saveAll();
    const ok = await run("Cambiando de rama…", async () => { await git.checkout({ fs: gitFs, dir, ref: choice.switch, onProgress }); return true; });
    if (ok) {
      for (const p of editor.openPaths()) if (p.startsWith(`${session.project}/`)) await editor.reloadFromDisk(p);
      document.dispatchEvent(new CustomEvent("aurelius:file-created"));
      toast(`Rama «${choice.switch}»`);
    }
  }
  render();
}

async function repoMenu() {
  const git = await lib();
  const dir = dirOf(session.project);
  const remotes = await git.listRemotes({ fs: gitFs, dir }).catch(() => []);
  const act = await sheet({
    title: "Repositorio",
    subtitle: session.project,
    items: [
      { label: remotes.length ? "Cambiar URL del remoto" : "Conectar remoto (origin)…", icon: "link", value: "remote", hint: remotes[0]?.url || "Ej.: https://github.com/usuario/repo.git" },
      { label: "Identidad y token", icon: "lock", value: "settings" },
      { label: "Clonar otro repositorio", icon: "download", value: "clone" }
    ]
  });
  if (act === "settings") return settingsDialog();
  if (act === "clone") return cloneRepo();
  if (act === "remote") {
    const url = await prompt("URL del remoto", remotes[0]?.url || "", { placeholder: "https://github.com/usuario/repo.git" });
    if (!url) return;
    await run("Guardando remoto…", async () => {
      if (remotes.some((r) => r.remote === "origin")) await git.deleteRemote({ fs: gitFs, dir, remote: "origin" });
      await git.addRemote({ fs: gitFs, dir, remote: "origin", url });
    });
    toast("Remoto configurado");
    render();
  }
}

async function settingsDialog() {
  const c = loadConf();
  const res = await dialog({
    title: "Identidad y acceso Git",
    fields: [
      { name: "name", label: "Nombre (autor de los commits)", value: c.name || "" },
      { name: "email", label: "Email", value: c.email || "", type: "email" },
      { name: "token", label: "Token de acceso", value: c.token || "", type: "password", placeholder: "ghp_… / glpat-…", help: "GitHub: Settings → Developer settings → Personal access tokens (permiso «Contents»). Se guarda solo en este dispositivo." },
      { name: "username", label: "Usuario (opcional)", value: c.username || "", placeholder: "Para GitLab/Gitea si lo piden" }
    ],
    ok: "Guardar"
  });
  if (!res) return;
  saveConf({ ...c, ...res });
  toast("Datos de Git guardados");
  render();
}

export async function cloneRepo() {
  const res = await dialog({
    title: "Clonar repositorio",
    fields: [
      { name: "url", label: "URL HTTPS", placeholder: "https://github.com/usuario/repo.git" },
      { name: "name", label: "Nombre del proyecto (opcional)", placeholder: "se toma de la URL" }
    ],
    ok: "Clonar"
  });
  if (!res || !res.url.trim()) return;
  let url = res.url.trim();
  if (/^[\w.-]+\/[\w.-]+$/.test(url)) url = `https://github.com/${url}`;
  if (!/^https?:\/\//.test(url)) return toast("Usa una URL https:// (SSH no está disponible)", { kind: "warn" });
  const name = (res.name.trim() || basename(url).replace(/\.git$/, "") || "repo").replace(/[\\/:*?"<>|]/g, "-");
  const exists = await nfs.stat(name);
  if (exists.exists) return toast(`Ya existe un proyecto «${name}»`, { kind: "warn" });
  const git = await lib();
  const t0 = performance.now();
  const ok = await run("Conectando…", async () => {
    await git.clone({ fs: gitFs, http: gitHttp, dir: dirOf(name), url, singleBranch: true, depth: 50, noTags: true, onAuth, onProgress });
    return true;
  });
  if (!ok) {
    await nfs.remove(name).catch(() => {});
    return;
  }
  toast(`Clonado «${name}» en ${((performance.now() - t0) / 1000).toFixed(1)} s`);
  document.dispatchEvent(new CustomEvent("aurelius:project", { detail: { name } }));
}

/** Estado breve para el Inicio y el explorador. */
export async function summary(project = session.project) {
  if (!await isRepo(project)) return null;
  const git = await lib();
  const branch = await git.currentBranch({ fs: gitFs, dir: dirOf(project) }).catch(() => "");
  return { branch };
}

