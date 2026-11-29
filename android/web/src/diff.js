// Carga perezosa del visor de diferencias (@codemirror/merge) para no pesar en el arranque.
export async function showDiff(opts) {
  const mod = await import("./diff-view.js");
  return mod.showDiff(opts);
}
