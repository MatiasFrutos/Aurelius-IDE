// Tauri simulado para ver la interfaz de escritorio en un navegador (capturas y revisión visual).
// Se inyecta antes de cargar la app: responde a los comandos con un proyecto de ejemplo en memoria.
(() => {
  const P = "/home/dev/aurelius-demo";
  const files = {
    [`${P}/README.md`]: "# Aurelius demo\n\nProyecto de ejemplo para revisar la interfaz.\n\n- Editor\n- Terminal\n- IA\n",
    [`${P}/package.json`]: '{\n  "name": "aurelius-demo",\n  "version": "1.0.0",\n  "type": "module",\n  "scripts": { "dev": "vite", "build": "vite build" }\n}\n',
    [`${P}/src/main.js`]: 'import { createServer } from "./server.js";\nimport { formatPrice } from "./utils/format.js";\n\nconst PORT = Number(process.env.PORT ?? 3000);\n\n/** Arranca el servidor y muestra la URL. */\nasync function main() {\n  const app = await createServer({ logger: true });\n  app.get("/health", () => ({ ok: true, at: new Date().toISOString() }));\n  app.get("/price/:n", (req) => ({ price: formatPrice(Number(req.params.n)) }));\n  await app.listen({ port: PORT });\n  console.log(`Listo en http://localhost:${PORT}`);\n}\n\nmain().catch((error) => {\n  console.error(error);\n  process.exit(1);\n});\n',
    [`${P}/src/server.js`]: "export async function createServer() {\n  return { get() {}, listen: async () => {} };\n}\n",
    [`${P}/src/utils/format.js`]: 'export const formatPrice = (n) => new Intl.NumberFormat("es-AR", { style: "currency", currency: "ARS" }).format(n);\n',
    [`${P}/src/styles.css`]: ":root { --accent: #d97757; }\nbody { margin: 0; font-family: system-ui; }\n",
    [`${P}/src-tauri/Cargo.toml`]: '[package]\nname = "demo"\nversion = "0.1.0"\nedition = "2021"\n',
    [`${P}/.gitignore`]: "node_modules\ndist\n",
    [`${P}/node_modules/left-pad/index.js`]: "module.exports = (s) => s;\n",
    [`${P}/node_modules/left-pad/package.json`]: '{ "name": "left-pad" }\n'
  };
  // Igual que Rust: las carpetas pesadas llegan "perezosas" y se cargan al expandirlas.
  const LAZY = new Set(["node_modules", ".git", "target"]);
  function tree(dir, shallow = false) {
    const kids = new Map();
    for (const f of Object.keys(files)) {
      if (!f.startsWith(dir + "/")) continue;
      const rest = f.slice(dir.length + 1);
      const name = rest.split("/")[0];
      const path = `${dir}/${name}`;
      const isDir = rest.includes("/");
      const lazy = isDir && (shallow || LAZY.has(name));
      if (!kids.has(name)) kids.set(name, { name, path, is_dir: isDir, lazy, children: isDir && !lazy ? tree(path) : [] });
    }
    return [...kids.values()].sort((a, b) => (b.is_dir - a.is_dir) || a.name.localeCompare(b.name));
  }
  const settings = { theme: "dark", language: "es", ui_scale: 1, sidebar_width: 286, editor_font_size: 14, editor_font_family: "JetBrains Mono", ai_provider: "ollama", ai_base_url: "http://localhost:11434", ai_api_key: "", ai_model: "llama3.2" };
  const session = window.__AUR_SESSION__ || {
    activity_panel: "explorer", topbar_visible: true, sidebar_visible: true, right_panel_visible: true, bottom_panel_visible: true,
    sidebar_width: 280, right_panel_width: 380, bottom_panel_height: 220, active_right_panel: "ai", active_bottom_panel: "terminal",
    project_path: P, active_file_path: `${P}/src/main.js`,
    open_tabs: [{ path: `${P}/src/main.js`, cursor_line: 8, cursor_column: 3, is_dirty: false }, { path: `${P}/README.md`, cursor_line: 1, cursor_column: 1, is_dirty: false }, { path: `${P}/package.json`, cursor_line: 1, cursor_column: 1, is_dirty: false }],
    expanded_folders: [`${P}/src`, `${P}/src/utils`]
  };
  let cb = 1;
  const handlers = {
    read_settings: () => settings,
    write_settings: () => null,
    read_ui_session: () => session,
    write_ui_session: () => null,
    read_recent_projects: () => [{ name: "aurelius-demo", path: P, opened_at: Date.now() / 1000 }, { name: "wirtz-api", path: "/home/dev/wirtz-api", opened_at: Date.now() / 1000 - 9000 }],
    add_recent_project: () => null,
    read_project_tree: () => tree(P),
    read_dir_children: (a) => tree(a.dirPath, true),
    project_stats: () => ({ files: Object.keys(files).length, text_files: Object.keys(files).length, dirs: 4, bytes: 2048, lines: 42, todos: 1, languages: [{ ext: "js", files: 4, lines: 30, bytes: 1500 }, { ext: "md", files: 1, lines: 7, bytes: 200 }], largest: [{ path: `${P}/src/main.js`, lines: 18, bytes: 600 }], todo_hits: [{ path: `${P}/src/main.js`, line: 3, kind: "TODO", text: "// TODO: demo" }], elapsed_ms: 3 }),
    read_file: (a) => { const k = a.filePath || a.file_path || a.path; if (files[k] == null) throw `No existe: ${k}`; return files[k]; },
    write_file: (a) => { files[a.filePath || a.path] = a.content; return null; },
    search_project: () => [],
    git_status_project: () => ({ ok: true, is_repo: true, root: P, branch: "main", upstream: "origin/main", ahead: 1, behind: 0, files: [{ path: "src/main.js", status: "M", staged: false }, { path: "src/utils/format.js", status: "A", staged: true }], commits: [{ hash: "a1b2c3d", short_hash: "a1b2c3d", subject: "feat: servidor con health check", author: "Matías", date: "hace 2 h" }], message: "" }),
    git_refresh_project: () => null,
    terminal_spawn: () => "term-1",
    terminal_write: () => null,
    terminal_resize: () => null,
    terminal_kill: () => null,
    read_monitor_snapshot: () => ({ cpu: 12, memory_used: 6.1e9, memory_total: 16e9 }),
    read_system_details_snapshot: () => ({}),
    read_project_tasks: () => [],
    probe_tool_versions: () => [],
    read_toolchain_doctor: () => ({}),
    live_server_status: () => ({ running: false }),
    voice_tools: () => ({}),
    open_project_dialog: () => null
  };
  window.__TAURI_INTERNALS__ = {
    metadata: { currentWindow: { label: "main" }, currentWebview: { windowLabel: "main", label: "main" } },
    transformCallback: (fn) => { const id = cb++; window[`_${id}`] = fn; return id; },
    unregisterCallback: () => {},
    convertFileSrc: (p) => p,
    invoke: async (cmd, args = {}) => {
      if (cmd.startsWith("plugin:")) return cmd.endsWith("|listen") ? cb++ : null;
      const h = handlers[cmd];
      if (!h) return null;
      return h(args);
    }
  };
  window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener: () => {} };
})();
