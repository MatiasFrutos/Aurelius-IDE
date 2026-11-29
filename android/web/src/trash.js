// Papelera: borrar mueve a .aurelius-trash/<id>/<ruta> y se puede deshacer desde el aviso.
// Lo que lleva más de 7 días en la papelera se elimina al arrancar.
import { fs } from "./native.js";
import { dirname } from "./ui.js";

const ROOT = ".aurelius-trash";
const MAX_AGE = 7 * 86_400_000;

/** Mueve a la papelera y devuelve una función para restaurar. */
export async function trash(path) {
  const id = Date.now().toString(36);
  const dest = `${ROOT}/${id}/${path}`;
  await fs.mkdir(dirname(dest));
  await fs.rename(path, dest);
  return async function restore() {
    const st = await fs.stat(path);
    if (st.exists) throw new Error("Ya existe: {0}".replace("{0}", path));
    await fs.rename(dest, path);
    await fs.remove(`${ROOT}/${id}`).catch(() => {});
  };
}

export async function purge() {
  const entries = await fs.list(ROOT).catch(() => []);
  const now = Date.now();
  for (const e of entries) {
    const ts = parseInt(e.name, 36);
    if (e.dir && Number.isFinite(ts) && now - ts > MAX_AGE) await fs.remove(e.path).catch(() => {});
  }
}
