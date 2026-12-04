/**
 * RG10 Registos Apagados (protótipo `V.fapag`) — tudo o que foi apagado, por
 * pessoas e pelo sistema. Só leitura, sobre o que já se guarda:
 *  - os pedidos de pagamento eliminados (`PurchaseOrder.deletedAt`, com o motivo e
 *    quem eliminou, no histórico do pedido);
 *  - o registo de auditoria (`SystemLog`, ação DELETE com sucesso): por pessoas
 *    quando tem utilizador, automáticos do sistema quando não tem.
 * O corpo do pedido HTTP (que pode ter dados) nunca sai daqui: só o caminho.
 */

/** O que foi apagado, a partir do caminho da rota (`/purchase-orders/abc/attachments/x`). */
const NOMES = [
  [/^\/purchase-orders\/[^/]+\/attachments\//, "Anexo de pedido de pagamento"],
  [/^\/purchase-orders\/[^/]+\/bank-link\//, "Conciliação bancária (desfeita)"],
  [/^\/purchase-orders\//, "Pedido de pagamento"],
  [/^\/suppliers\/[^/]+\/products\//, "Produto de fornecedor"],
  [/^\/suppliers\//, "Terceiro"],
  [/^\/clients\//, "Cliente"],
  [/^\/finance\/bank-movements\//, "Movimento bancário"],
  [/^\/finance\/bank-statements\//, "Extrato bancário"],
  [/^\/finance\/invoices\//, "Fatura emitida"],
  [/^\/finance\/credit-notes\//, "Nota de crédito"],
  [/^\/finance\/card-allocations\//, "Alocação de cartão"],
  [/^\/finance\/cost-centers\//, "Centro de custo"],
  [/^\/finance\//, "Registo financeiro"],
  [/^\/stock\//, "Registo de stock"],
  [/^\/fleet\//, "Registo da frota"],
  [/^\/rh\//, "Registo do RH"],
  [/^\/projects\//, "Obra"],
  [/^\/budgets\//, "Orçamento"],
  [/^\/users\//, "Utilizador"],
];

function descreverCaminho(path) {
  const p = String(path || "").split("?")[0].replace(/^\/api/, "");
  const hit = NOMES.find(([re]) => re.test(p));
  const ref = p.split("/").filter(Boolean).slice(1).join(" / ");
  return { tipo: hit ? hit[1] : "Registo", ref };
}

/** Junta pedidos eliminados e entradas DELETE do registo, do mais recente para o mais antigo. */
function juntarApagados({ pedidos = [], logs = [] }) {
  const L = [];
  for (const o of pedidos) {
    const h = (o.history || []).find((x) => x.action === "ELIMINADO") || {};
    L.push({
      id: `PO:${o.id}`,
      quando: o.deletedAt,
      tipo: "Pedido de pagamento",
      ref: o.number || o.id,
      terceiro: o.supplierName || null,
      valor: o.totalValue != null ? Number(o.totalValue) : null,
      moeda: o.currency || "AOA",
      pessoa: h.userName || null,
      motivo: o.deletedReason || h.notes || null,
      origem: h.userName || h.userId ? "pessoa" : "sistema",
    });
  }
  for (const g of logs) {
    const path = g.details?.path || "";
    // O pedido eliminado já está acima, com o motivo.
    if (/^\/(api\/)?purchase-orders\/[^/]+\/?(\?|$)/.test(path)) continue;
    const d = descreverCaminho(path);
    L.push({
      id: `LOG:${g.id}`,
      quando: g.createdAt,
      tipo: d.tipo,
      ref: d.ref,
      terceiro: null,
      valor: null,
      moeda: null,
      pessoa: g.userName || g.user?.name || null,
      motivo: null,
      origem: g.userId || g.userName ? "pessoa" : "sistema",
    });
  }
  return L.sort((a, b) => new Date(b.quando) - new Date(a.quando));
}

module.exports = { descreverCaminho, juntarApagados };
