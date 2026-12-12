// Exportar e importar la configuración (ajustes, idioma, IA, Git, conversaciones…) como JSON.
// Las claves de API y los tokens solo se incluyen si el usuario lo marca expresamente.
import { call, isNative } from "./native.js";
import { t } from "./i18n.js";
import { dialog, sheet, toast } from "./ui.js";

const FORMAT = "aurelius-ide/config";
const VERSION = 1;

const SECTIONS = [
  { id: "settings", label: "Ajustes, tema e idioma", keys: ["aurelius.mobile.settings.v1", "aurelius.mobile.lang"], on: true },
  { id: "ai", label: "Proveedores y modelos de IA", keys: ["aurelius.mobile.ai.v1"], on: true },
  { id: "git", label: "Identidad de Git", keys: ["aurelius.mobile.git.v1"], on: true },
  { id: "snippets", label: "Mis snippets", keys: ["aurelius.mobile.snippets.v1"], on: true },
  { id: "orch", label: "Agentes del orquestador y voz", keys: ["aurelius.mobile.agents.v1", "aurelius.mobile.orch.v1", "aurelius.mobile.voice.v1"], on: true },
  { id: "chats", label: "Conversaciones y misiones de la IA", keys: ["aurelius.mobile.chats.v1", "aurelius.mobile.missions.v1"], on: false },
  { id: "extra", label: "Historial de la terminal y del cliente HTTP", keys: ["aurelius.mobile.termhist", "aurelius.mobile.http.v1", "aurelius.mobile.calc.v1"], on: true }
];

const read = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const parse = (v) => { try { return JSON.parse(v); } catch { return v; } };

function stripSecrets(key, value) {
  if (!value || typeof value !== "object") return value;
  const copy = JSON.parse(JSON.stringify(value));
  if (key === "aurelius.mobile.ai.v1") for (const p of Object.values(copy.providers || {})) delete p.apiKey;
  if (key === "aurelius.mobile.git.v1") delete copy.token;
  return copy;
}

/** Construye el JSON de exportación con las secciones elegidas. */
export function buildExport(sections, includeSecrets) {
  const data = {};
  for (const s of SECTIONS.filter((x) => sections[x.id])) {
    for (const k of s.keys) {
      const raw = read(k);
      if (raw === null) continue;
      const value = parse(raw);
      data[k] = includeSecrets ? value : stripSecrets(k, value);
    }
  }
  return {
    format: FORMAT,
    version: VERSION,
    exportedAt: new Date().toISOString(),
    secrets: Boolean(includeSecrets),
    sections: SECTIONS.filter((x) => sections[x.id]).map((x) => x.id),
    data
  };
}

export async function exportConfig() {
  const res = await dialog({
    title: t("Exportar configuración"),
    message: t("Elige qué incluir en el archivo."),
    fields: [
      ...SECTIONS.map((s) => ({ name: s.id, type: "checkbox", label: t(s.label), value: s.on })),
      { name: "secrets", type: "checkbox", label: t("Incluir claves de API y tokens"), value: false, help: t("Solo si guardarás el archivo en un lugar seguro: cualquiera con él podría usar tus claves.") }
    ],
    ok: t("Continuar")
  });
  if (!res) return;
  const payload = buildExport(res, res.secrets);
  if (!Object.keys(payload.data).length) return toast(t("No hay nada que exportar"));
  const text = JSON.stringify(payload, null, 2);
  const name = `aurelius-config-${new Date().toISOString().slice(0, 10)}.json`;
  const where = await sheet({
    title: t("Exportar configuración"),
    subtitle: `${(text.length / 1024).toFixed(1)} KB${payload.secrets ? ` · ${t("con claves")}` : ""}`,
    items: [
      { label: t("Guardar como archivo…"), icon: "download", value: "file" },
      { label: t("Compartir"), icon: "share", value: "share" },
      { label: t("Copiar al portapapeles"), icon: "copy", value: "copy" }
    ]
  });
  try {
    if (where === "file") {
      if (await call("export.text", { name, text, mime: "application/json" })) toast(t("Configuración exportada"));
    } else if (where === "share") {
      await call("app.share", { title: name, text, chooser: t("Compartir") });
    } else if (where === "copy") {
      await call("clipboard.set", { text });
      toast(t("Configuración copiada"));
    }
  } catch (err) {
    toast(err.message, { kind: "error" });
  }
}

/** Valida y describe un archivo de configuración. Lanza un error si no es válido. */
export function inspect(text) {
  let json;
  try { json = JSON.parse(text); } catch { throw new Error(t("El archivo no es un JSON válido")); }
  if (!json || json.format !== FORMAT || typeof json.data !== "object") throw new Error(t("No es una configuración de Aurelius IDE"));
  if (json.version > VERSION) throw new Error(t("La configuración es de una versión más nueva de la app"));
  const present = SECTIONS.filter((s) => s.keys.some((k) => k in json.data));
  return { json, present };
}

/** Aplica las secciones elegidas. Conserva las claves locales si el archivo no trae las suyas. */
export function apply(json, chosen) {
  let applied = 0;
  for (const s of SECTIONS.filter((x) => chosen[x.id])) {
    for (const k of s.keys) {
      if (!(k in json.data)) continue;
      let value = json.data[k];
      if (k === "aurelius.mobile.ai.v1" && value && typeof value === "object") {
        const local = parse(read(k)) || {};
        for (const [id, p] of Object.entries(value.providers || {})) {
          if (!p.apiKey && local.providers?.[id]?.apiKey) p.apiKey = local.providers[id].apiKey;
        }
      }
      if (k === "aurelius.mobile.git.v1" && value && typeof value === "object" && !value.token) {
        const local = parse(read(k)) || {};
        if (local.token) value.token = local.token;
      }
      try {
        localStorage.setItem(k, typeof value === "string" ? value : JSON.stringify(value));
        applied++;
      } catch { /* sin espacio */ }
    }
  }
  return applied;
}

async function pickFile() {
  if (isNative) return call("import.text");
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "application/json,.json";
    input.onchange = async () => {
      const f = input.files?.[0];
      resolve(f ? { name: f.name, text: await f.text() } : null);
    };
    input.click();
  });
}

export async function importConfig(fromText = null) {
  let picked = fromText ? { name: "config.json", text: fromText } : null;
  if (!picked) {
    const how = await sheet({
      title: t("Importar configuración"),
      items: [
        { label: t("Desde un archivo…"), icon: "upload", value: "file" },
        { label: t("Pegar desde el portapapeles"), icon: "paste", value: "paste" }
      ]
    });
    if (!how) return;
    try {
      picked = how === "file" ? await pickFile() : { name: "portapapeles", text: await call("clipboard.get") };
    } catch (err) {
      return toast(err.message, { kind: "error" });
    }
  }
  if (!picked?.text) return;
  let info;
  try { info = inspect(picked.text); } catch (err) { return toast(err.message, { kind: "error", ms: 4000 }); }
  const { json, present } = info;
  if (!present.length) return toast(t("El archivo no contiene ajustes"));
  const date = json.exportedAt ? new Date(json.exportedAt).toLocaleString() : "";
  const res = await dialog({
    title: t("Importar configuración"),
    message: `${picked.name}${date ? ` · ${date}` : ""}${json.secrets ? ` · ${t("incluye claves")}` : ""}`,
    fields: present.map((s) => ({ name: s.id, type: "checkbox", label: t(s.label), value: true })),
    ok: t("Importar y reiniciar")
  });
  if (!res) return;
  const n = apply(json, res);
  toast(t("Configuración importada ({0})", n));
  setTimeout(() => location.reload(), 700);
}
