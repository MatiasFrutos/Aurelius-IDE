// Explorador: proyectos (carpetas de primer nivel del workspace) y árbol de archivos.
import { fs, call, isNative } from "./native.js";
import { session, saveSession } from "./store.js";
import * as editor from "./editor.js";
import { icon, fileBadge } from "./icons.js";
import { $, esc, sheet, prompt, confirm, toast, onLongPress, pullToRefresh, basename, dirname, joinPath } from "./ui.js";
import { TEMPLATES } from "./templates.js";
import { t } from "./i18n.js";
import { trash } from "./trash.js";
import { haptic } from "./native.js";

export const events = new EventTarget();
const emit = (type, detail) => events.dispatchEvent(new CustomEvent(type, { detail }));

let root; // contenedor del panel
let treeEl;
const cache = new Map(); // dir -> entries
const expanded = new Set(session.expanded || []);
let projects = [];

export function project() {
  return session.project;
}

export function init(el) {
  root = el;
  root.innerHTML = `
    <div class="ex-head">
      <button class="ex-project" data-act="projects">
        <span class="ex-project-icon">${icon("layers", 17)}</span>
        <span class="ex-project-name"></span>
        ${icon("updown", 15)}
      </button>
      <button class="icon-btn" data-act="new-file" title="Nuevo archivo">${icon("file-plus")}</button>
      <button class="icon-btn" data-act="new-folder" title="Nueva carpeta">${icon("folder-plus")}</button>
      <button class="icon-btn" data-act="project-menu" title="Más">${icon("more")}</button>
    </div>
    <div class="ex-tree" role="tree"></div>
    <div class="ex-foot">
      <button class="chip" data-act="quick-open">${icon("search", 15)} Ir a archivo…</button>
      <button class="chip" data-act="refresh">${icon("refresh", 15)}</button>
    </div>`;
  treeEl = $(".ex-tree", root);

  root.addEventListener("click", (e) => {
    const act = e.target.closest("[data-act]")?.dataset.act;
    if (act) return action(act);
    const more = e.target.closest(".ex-more");
    if (more) return itemMenu(more.closest(".ex-row"));
    const row = e.target.closest(".ex-row");
    if (row) return rowTap(row);
  });
  onLongPress(treeEl, ".ex-row", (row) => itemMenu(row));
  pullToRefresh(treeEl, () => refresh());
}

async function action(act) {
  switch (act) {
    case "projects": return projectPicker();
    case "new-file": return newFile(session.project);
    case "new-folder": return newFolder(session.project);
    case "project-menu": return projectMenu();
    case "refresh": return refresh();
    case "quick-open": return emit("quick-open");
    default: return null;
  }
}

/* ------------------------------------------------------------------ */
/* Proyectos                                                           */
/* ------------------------------------------------------------------ */

export async function loadProjects() {
  const entries = await fs.list("").catch(() => []);
  projects = entries.filter((e) => e.dir && !e.name.startsWith(".")).map((e) => e.name);
  return projects;
}

export async function setProject(name) {
  session.project = name;
  saveSession();
  cache.clear();
  $(".ex-project-name", root).textContent = name || "Sin proyecto";
  await render();
  emit("project", { name });
}

async function projectPicker() {
  await loadProjects();
  const items = [
    ...projects.map((p) => ({ label: p, raw: true, value: { open: p }, icon: "folder", active: p === session.project })),
    "-",
    { label: "Nuevo proyecto", icon: "plus", value: { act: "new" } },
    { label: "Importar carpeta del dispositivo", icon: "sync", value: { act: "import-folder" }, hint: "Copia la carpeta y la mantiene vinculada" },
    { label: "Importar proyecto .zip", icon: "package", value: { act: "import-zip" } }
  ];
  const choice = await sheet({ title: "Proyectos", items });
  if (!choice) return;
  if (choice.open) return setProject(choice.open);
  if (choice.act === "new") return newProject();
  if (choice.act === "import-folder") return importFolder();
  if (choice.act === "import-zip") return importZip();
}

export async function newProject() {
  const tplId = await sheet({
    title: "Nuevo proyecto",
    subtitle: "Elige una plantilla",
    items: TEMPLATES.map((t) => ({ label: t.name, hint: t.desc, icon: t.icon, value: t.id }))
  });
  if (!tplId) return;
  const tpl = TEMPLATES.find((t) => t.id === tplId);
  const name = await prompt("Nombre del proyecto", tpl.id === "empty" ? "" : `mi-${tpl.id}`, { placeholder: "mi-proyecto" });
  if (!name) return;
  const clean = name.replace(/[\\/:*?"<>|]/g, "-");
  const st = await fs.stat(clean);
  if (st.exists) return toast("Ya existe un proyecto con ese nombre", { kind: "warn" });
  await fs.mkdir(clean);
  for (const [rel, text] of Object.entries(tpl.files)) await fs.write(joinPath(clean, rel), text);
  for (const rel of Object.keys(tpl.files)) {
    const d = dirname(joinPath(clean, rel));
    if (d !== clean) expanded.add(d);
  }
  session.expanded = [...expanded];
  await setProject(clean);
  toast(`Proyecto «${clean}» creado`);
  if (tpl.open) emit("open", { path: joinPath(clean, tpl.open) });
}

export async function importFolder() {
  if (!isNative) return toast("Disponible en Android");
  try {
    const res = await call("import.folder");
    if (!res) return;
    toast(`Importados ${res.files} archivos`);
    await setProject(res.project);
  } catch (err) {
    toast(err.message, { kind: "error" });
  }
}

export async function importZip() {
  if (!isNative) return toast("Disponible en Android");
  try {
    const name = await call("import.zip");
    if (!name) return;
    toast("Proyecto importado");
    await setProject(name);
  } catch (err) {
    toast(err.message, { kind: "error" });
  }
}

async function projectMenu() {
  const p = session.project;
  if (!p) return projectPicker();
  const link = isNative ? await call("sync.info", { project: p }).catch(() => ({ linked: false })) : { linked: false };
  const items = [
    { label: "Git", icon: "branch", value: "git", hint: "Cambios, commit, push y pull" },
    { label: "Importar archivos aquí", icon: "download", value: "import-files" },
    { label: "Exportar como .zip", icon: "package", value: "export-zip" },
    link.linked
      ? { label: `Guardar en «${link.folder}»`, icon: "upload", value: "push", hint: "Copia los cambios a la carpeta vinculada" }
      : { label: "Guardar en carpeta del dispositivo…", icon: "upload", value: "export-folder" },
    ...(link.linked ? [{ label: `Actualizar desde «${link.folder}»`, icon: "sync", value: "pull" }] : []),
    "-",
    { label: "Renombrar proyecto", icon: "pencil", value: "rename" },
    { label: "Eliminar proyecto", icon: "trash", value: "delete", danger: true }
  ];
  const act = await sheet({ title: p, subtitle: t("Proyecto"), items, rawTitle: true });
  try {
    if (act === "git") return emit("git");
    if (act === "import-files") {
      const files = await call("import.files", { dest: p });
      if (files?.length) { toast(`Importados ${files.length} archivos`); refresh(); }
    } else if (act === "export-zip") {
      if (await call("export.zip", { path: p, name: p })) toast("Proyecto exportado");
    } else if (act === "export-folder") {
      await editor.saveAll();
      const res = await call("export.folder", { project: p });
      if (res) toast(`Guardados ${res.files} archivos en «${res.folder}»`);
    } else if (act === "push") {
      await editor.saveAll();
      const res = await call("sync.push", { project: p });
      toast(`Guardados ${res.files} archivos en «${res.folder}»`);
    } else if (act === "pull") {
      if (editor.hasDirty() && !await confirm("Actualizar desde la carpeta", "Hay cambios sin guardar que podrían sobrescribirse.")) return;
      const res = await call("sync.pull", { project: p });
      toast(`Actualizados ${res.files} archivos`);
      for (const path of editor.openPaths()) await editor.reloadFromDisk(path);
      refresh();
    } else if (act === "rename") {
      const name = await prompt("Renombrar proyecto", p);
      if (!name || name === p) return;
      await fs.rename(p, name);
      editor.renamed(p, name);
      await setProject(name);
    } else if (act === "delete") {
      if (!await confirm("Eliminar proyecto", `«${p}» se moverá a la papelera (se vacía a los 7 días).`, { ok: "Eliminar", danger: true })) return;
      editor.removed(p);
      const restore = await trash(p);
      haptic();
      const rest = await loadProjects();
      await setProject(rest[0] || "");
      toast(t("Proyecto eliminado"), { action: { label: t("Deshacer"), run: async () => { await restore(); await setProject(p); toast(t("Restaurado")); } } });
    }
  } catch (err) {
    toast(err.message, { kind: "error" });
  }
}

/* ------------------------------------------------------------------ */
/* Árbol                                                               */
/* ------------------------------------------------------------------ */

async function listDir(dir, force = false) {
  if (!force && cache.has(dir)) return cache.get(dir);
  const entries = await fs.list(dir).catch(() => []);
  const visible = entries.filter((e) => !e.name.endsWith(".aurtmp"));
  cache.set(dir, visible);
  return visible;
}

export async function refresh() {
  cache.clear();
  await render();
}

export async function render() {
  if (!treeEl) return;
  $(".ex-project-name", root).textContent = session.project || "Sin proyecto";
  if (!session.project) {
    treeEl.innerHTML = `<div class="ex-empty">${icon("folder-open", 30)}<p>No hay ningún proyecto abierto.</p><button class="btn primary" data-act="projects">Elegir o crear proyecto</button></div>`;
    return;
  }
  const html = await renderDir(session.project, 0);
  treeEl.innerHTML = html || `<div class="ex-empty"><p>Proyecto vacío.</p><button class="btn primary" data-act="new-file">Crear archivo</button></div>`;
  markActive();
}

async function renderDir(dir, depth) {
  const entries = await listDir(dir);
  // Las subcarpetas abiertas se leen en paralelo (el puente es asíncrono).
  const subs = new Map(await Promise.all(entries.filter((e) => e.dir && expanded.has(e.path)).map(async (e) => [e.path, await renderDir(e.path, depth + 1)])));
  let html = "";
  for (const e of entries) {
    const open = e.dir && expanded.has(e.path);
    html += `<div class="ex-row ${e.dir ? "dir" : "file"}" role="treeitem" data-path="${esc(e.path)}" data-dir="${e.dir ? 1 : 0}" style="--depth:${depth}">
      <span class="ex-twisty">${e.dir ? icon(open ? "chevron-down" : "chevron-right", 15) : ""}</span>
      ${e.dir ? `<span class="ex-folder">${icon(open ? "folder-open" : "folder", 17)}</span>` : fileBadge(e.name)}
      <span class="ex-name">${esc(e.name)}</span>
      ${!e.dir && isFavorite(e.path) ? `<span class="ex-fav">${icon("star", 13)}</span>` : ""}
      <span class="ex-dirty"></span>
      <button class="ex-more" aria-label="Opciones">${icon("more", 16)}</button>
    </div>`;
    if (open) html += subs.get(e.path) || "";
  }
  return html;
}

export function markActive() {
  if (!treeEl) return;
  const active = editor.active();
  for (const row of treeEl.querySelectorAll(".ex-row")) {
    row.classList.toggle("active", row.dataset.path === active);
    row.classList.toggle("dirty", editor.isDirty(row.dataset.path));
  }
}

async function rowTap(row) {
  const path = row.dataset.path;
  if (row.dataset.dir === "1") {
    if (expanded.has(path)) expanded.delete(path);
    else expanded.add(path);
    session.expanded = [...expanded];
    saveSession();
    await render();
  } else {
    emit("open", { path });
  }
}

/** Expande las carpetas que contienen un archivo (al abrirlo desde la búsqueda, etc.). */
export async function reveal(path) {
  const parts = path.split("/");
  let changed = false;
  for (let i = 1; i < parts.length; i++) {
    const d = parts.slice(0, i).join("/");
    if (d !== session.project && !expanded.has(d) && d.startsWith(session.project)) { expanded.add(d); changed = true; }
  }
  if (changed) {
    session.expanded = [...expanded];
    saveSession();
    await render();
  } else markActive();
}

async function itemMenu(row) {
  const path = row.dataset.path;
  const isDir = row.dataset.dir === "1";
  const items = isDir
    ? [
        { label: "Nuevo archivo aquí", icon: "file-plus", value: "new-file" },
        { label: "Nueva carpeta aquí", icon: "folder-plus", value: "new-folder" },
        { label: "Importar archivos aquí", icon: "download", value: "import" },
        "-",
        { label: "Renombrar / mover", icon: "pencil", value: "rename" },
        { label: "Duplicar", icon: "copy", value: "duplicate" },
        { label: "Copiar ruta", icon: "link", value: "copy-path" },
        { label: "Exportar como .zip", icon: "package", value: "zip" },
        { label: "Eliminar carpeta", icon: "trash", value: "delete", danger: true }
      ]
    : [
        { label: "Abrir", icon: "code", value: "open" },
        { label: isFavorite(path) ? "Quitar de favoritos" : "Añadir a favoritos", icon: "star", value: "fav" },
        { label: "Renombrar / mover", icon: "pencil", value: "rename" },
        { label: "Duplicar", icon: "copy", value: "duplicate" },
        { label: "Copiar ruta", icon: "link", value: "copy-path" },
        { label: "Compartir contenido", icon: "share", value: "share" },
        { label: "Guardar copia en el dispositivo…", icon: "upload", value: "export" },
        { label: "Eliminar", icon: "trash", value: "delete", danger: true }
      ];
  const act = await sheet({ title: basename(path), subtitle: dirname(path), items, rawTitle: true });
  if (!act) return;
  try {
    switch (act) {
      case "open": return emit("open", { path });
      case "new-file": return newFile(path);
      case "new-folder": return newFolder(path);
      case "import": {
        const files = await call("import.files", { dest: path });
        if (files?.length) { expanded.add(path); toast(`Importados ${files.length} archivos`); refresh(); }
        return;
      }
      case "rename": return renamePath(path);
      case "duplicate": {
        const base = basename(path);
        const dot = base.lastIndexOf(".");
        const copy = !isDir && dot > 0 ? `${base.slice(0, dot)} copia${base.slice(dot)}` : `${base} copia`;
        await fs.copy(path, joinPath(dirname(path), copy));
        return refresh();
      }
      case "copy-path": await call("clipboard.set", { text: path }); return toast("Ruta copiada");
      case "share": {
        const text = editor.textOf(path) ?? (await fs.read(path)).text;
        return call("app.share", { title: basename(path), text, chooser: t("Compartir") });
      }
      case "export": await editor.save(path, { quiet: true }); if (await call("export.file", { path, name: basename(path) })) toast("Archivo guardado"); return;
      case "zip": if (await call("export.zip", { path, name: basename(path) })) toast("Carpeta exportada"); return;
      case "delete": {
        if (isDir && !await confirm("Eliminar", `¿Eliminar «${basename(path)}» y todo su contenido?`, { ok: "Eliminar", danger: true })) return;
        editor.removed(path);
        const restore = await trash(path);
        haptic();
        toggleFavorite(path, false);
        toast(t("«{0}» eliminado", basename(path)), { action: { label: t("Deshacer"), run: async () => { await restore(); await refresh(); toast(t("Restaurado")); } } });
        return refresh();
      }
      case "fav": toggleFavorite(path); return markActive();
      default: return null;
    }
  } catch (err) {
    toast(err.message, { kind: "error" });
  }
}

/* ------------------------------------------------------------------ */
/* Favoritos                                                           */
/* ------------------------------------------------------------------ */

export function isFavorite(path) {
  return (session.favorites || []).includes(path);
}

export function toggleFavorite(path, on = !isFavorite(path)) {
  const list = (session.favorites || []).filter((p) => p !== path);
  if (on) list.unshift(path);
  session.favorites = list.slice(0, 24);
  saveSession();
  if (on) toast(t("Añadido a favoritos"), { ms: 1200 });
  emit("favorites");
}

export function favoritesRenamed(from, to) {
  session.favorites = (session.favorites || []).map((p) => (p === from || p.startsWith(from + "/") ? to + p.slice(from.length) : p));
  saveSession();
}

export async function newFile(dir) {
  if (!session.project) return projectPicker();
  const name = await prompt("Nuevo archivo", "", { placeholder: "index.html, src/app.js…", help: "Puedes incluir subcarpetas." });
  if (!name) return;
  const path = joinPath(dir || session.project, name);
  const st = await fs.stat(path);
  if (st.exists) return toast("Ya existe", { kind: "warn" });
  await fs.write(path, "");
  const parent = dirname(path);
  if (parent && parent !== session.project) expanded.add(parent);
  if (dir && dir !== session.project) expanded.add(dir);
  session.expanded = [...expanded];
  await refresh();
  emit("open", { path, focus: true });
}

export async function newFolder(dir) {
  if (!session.project) return projectPicker();
  const name = await prompt("Nueva carpeta", "", { placeholder: "src" });
  if (!name) return;
  const path = joinPath(dir || session.project, name);
  await fs.mkdir(path);
  expanded.add(path);
  if (dir && dir !== session.project) expanded.add(dir);
  session.expanded = [...expanded];
  saveSession();
  await refresh();
}

async function renamePath(path) {
  const rel = path.slice(session.project.length + 1);
  const name = await prompt("Renombrar o mover", rel, { help: `Ruta dentro de «${session.project}».` });
  if (!name || name === rel) return;
  const to = joinPath(session.project, name);
  await editor.saveAll();
  await fs.rename(path, to);
  editor.renamed(path, to);
  favoritesRenamed(path, to);
  if (expanded.has(path)) { expanded.delete(path); expanded.add(to); }
  session.expanded = [...expanded];
  saveSession();
  await refresh();
  toast("Renombrado");
}

/** Lista plana de archivos del proyecto (para abrir rápido). */
export async function allFiles() {
  if (!session.project) return [];
  return fs.tree(session.project, 20000).catch(() => []);
}
