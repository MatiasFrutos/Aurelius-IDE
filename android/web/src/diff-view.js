// Visor de diferencias a pantalla completa (vista unificada, ideal para el móvil).
// Se usa para revisar lo que cambia la IA, el formateador o el historial antes de aplicarlo.
import { EditorView } from "@codemirror/view";
import { EditorState } from "@codemirror/state";
import { unifiedMergeView, getChunks, goToNextChunk, goToPreviousChunk } from "@codemirror/merge";
import * as editor from "./editor.js";
import { icon } from "./icons.js";
import { $, esc, pushLayer } from "./ui.js";

/**
 * Muestra `original` → `modified`. Resuelve true si el usuario acepta.
 * Si no hay diferencias, resuelve null sin mostrar nada.
 */
export async function showDiff({ title, subtitle = "", path = "", original, modified, accept = "Aplicar", reject = "Cancelar", readOnly = false }) {
  if (original === modified) return null;
  const lang = path ? await editor.languageSupport(path) : [];
  return new Promise((resolve) => {
    const root = document.createElement("div");
    root.className = "overlay diff-overlay";
    root.innerHTML = `
      <div class="diff-panel">
        <div class="diff-head">
          <button class="icon-btn" data-act="close" aria-label="Cerrar">${icon("x", 20)}</button>
          <div class="diff-title"><b>${esc(title)}</b><small>${esc(subtitle)}</small></div>
          <span class="diff-stats"></span>
          <button class="icon-btn" data-act="prev" aria-label="Cambio anterior">${icon("up", 19)}</button>
          <button class="icon-btn" data-act="next" aria-label="Cambio siguiente">${icon("down", 19)}</button>
        </div>
        <div class="diff-body"></div>
        ${readOnly ? "" : `<div class="diff-foot">
          <button class="btn ghost" data-act="reject">${esc(reject)}</button>
          <button class="btn primary" data-act="accept">${icon("check", 17)} ${esc(accept)}</button>
        </div>`}
      </div>`;
    document.body.appendChild(root);
    requestAnimationFrame(() => root.classList.add("open"));

    const view = new EditorView({
      parent: $(".diff-body", root),
      state: EditorState.create({
        doc: modified,
        extensions: [
          editor.viewerExtensions(),
          lang,
          unifiedMergeView({ original, mergeControls: false, gutter: true, highlightChanges: true, syntaxHighlightDeletions: true, collapseUnchanged: { margin: 3, minSize: 6 } })
        ]
      })
    });

    const chunks = getChunks(view.state)?.chunks || [];
    let added = 0, removed = 0;
    const origDoc = EditorState.create({ doc: original }).doc;
    for (const c of chunks) {
      if (c.toB > c.fromB) added += view.state.doc.lineAt(c.endB).number - view.state.doc.lineAt(c.fromB).number + 1;
      if (c.toA > c.fromA) removed += origDoc.lineAt(c.endA).number - origDoc.lineAt(c.fromA).number + 1;
    }
    $(".diff-stats", root).innerHTML = `<span class="add">+${added}</span><span class="del">−${removed}</span>`;
    requestAnimationFrame(() => goToNextChunk(view));

    let done = false;
    const finish = (value) => {
      if (done) return;
      done = true;
      unlayer();
      root.classList.remove("open");
      setTimeout(() => { view.destroy(); root.remove(); }, 220);
      resolve(value);
    };
    const unlayer = pushLayer(() => finish(false));
    root.addEventListener("click", (e) => {
      const act = e.target.closest("[data-act]")?.dataset.act;
      if (act === "close" || act === "reject") finish(false);
      else if (act === "accept") finish(true);
      else if (act === "next") goToNextChunk(view);
      else if (act === "prev") goToPreviousChunk(view);
    });
  });
}
