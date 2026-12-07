/**
 * Protótipo v747 — a obra das faturas emitidas depende da área de negócio.
 *
 * - «Projeto de Eletrificação» (PROJ): a obra é obrigatória (autos de medição, % da obra).
 * - Manutenção (MANUT), Venda de Produtos (VENDA) e Outros (OUT): **sem obra** e
 *   sempre **Fatura Única**; o cliente escolhe-se diretamente.
 * - Sem área (pedidos antigos / outros ecrãs): como antes, a obra é obrigatória.
 */

const INVOICE_AREAS = ["PROJ", "MANUT", "VENDA", "OUT"];

/** Devolve null se estiver bem, ou o corpo do erro 400. `b` = { businessArea, projectId, clientId, invoiceType, measurementId } */
function regraObraDaFatura(b) {
  const area = b.businessArea || null;
  if (!area || area === "PROJ") {
    if (!b.projectId) return { error: "OBRA_OBRIGATORIA", message: "Escolha a obra: as faturas de Projeto de Eletrificação são sempre de uma obra." };
    return null;
  }
  if (b.projectId) return { error: "SEM_OBRA", message: "Só as faturas de Projeto de Eletrificação têm obra. Manutenção, Venda de Produtos e Outros ficam sem obra." };
  if (!b.clientId) return { error: "CLIENTE_OBRIGATORIO", message: "Escolha o cliente da fatura." };
  if (b.measurementId || (b.invoiceType && b.invoiceType !== "FU")) return { error: "SO_FATURA_UNICA", message: "Uma fatura sem obra é sempre Fatura Única (sem autos de medição)." };
  return null;
}

module.exports = { INVOICE_AREAS, regraObraDaFatura };
