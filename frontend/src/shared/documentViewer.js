import { openFileViewer, closeFileViewer } from "./fileViewer.js";

/**
 * Compatibilidade: abre documentos (comprovativos, proformas, faturas…) no
 * mesmo painel lateral da Gestão de Arquivos da obra (ver fileViewer.js).
 * `title` passa a ser a categoria; o nome vem do ficheiro.
 */
export function openDocumentViewer(url, title = "Documento", extra = {}) {
  if (!url) return;
  openFileViewer({ url, category: title, ...extra });
}

export function closeDocumentViewer() {
  closeFileViewer();
}

if (typeof window !== "undefined") {
  window.openDocumentViewer = openDocumentViewer;
  window.closeDocumentViewer = closeDocumentViewer;
}
