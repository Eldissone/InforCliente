import { openFileViewer } from "../fileViewer.js";

/**
 * Visualização da fatura física (PDF ou fotografia) na Área Financeira,
 * no painel lateral partilhado com a Gestão de Arquivos (fileViewer.js).
 * Usado pelo ecrã «Registar Faturas» e pela «Faturação Prevista».
 */

export function invoiceHasDocument(invoice) {
  return Boolean(invoice?.documentPath || invoice?.hasDocument);
}

function isImageDocument(invoice) {
  const mime = String(invoice?.documentMimeType || "").toLowerCase();
  if (mime.startsWith("image/")) return true;
  if (mime.includes("pdf")) return false;
  return /\.(jpe?g|png|webp|gif|heic|heif)$/i.test(String(invoice?.documentPath || ""));
}

/**
 * Abre a fatura física no painel lateral (pré-visualização e download).
 * `context` permite mostrar a obra na linha de detalhes do painel.
 */
export function openInvoiceDocumentModal(invoice, { context = null } = {}) {
  if (!invoiceHasDocument(invoice) || !invoice?.documentPath) return false;

  const category = ["Fatura", invoice.docNumber ? `Nº ${invoice.docNumber}` : null, context?.projectName || null]
    .filter(Boolean)
    .join(" · ");

  return openFileViewer({
    url: invoice.documentPath,
    name: invoice.documentName || `Fatura${invoice.docNumber ? ` ${invoice.docNumber}` : ""}`,
    size: invoice.documentSize,
    date: invoice.documentUploadedAt || invoice.issueDate || undefined,
    category,
    mimeType: invoice.documentMimeType || (isImageDocument(invoice) ? "image/*" : ""),
  });
}
