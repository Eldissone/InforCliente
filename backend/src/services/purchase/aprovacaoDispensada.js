/**
 * Protótipo v749 — o pagamento já feito dispensa a aprovação do pedido.
 *
 * 1. Na conciliação bancária, um pedido **por aprovar** (ou ainda em cotação) pode
 *    ser ligado a uma saída do banco: o banco confirma o pagamento, o pedido passa
 *    a aprovado e fica pago.
 * 2. Um pedido criado com o **comprovativo de pagamento** anexado fica logo pago,
 *    sem passar por aprovação (indica-se a conta de saída e a data).
 *
 * Em ambos os casos fica escrito quem o fez e porquê: uma aprovação «dispensada»
 * nas aprovações do pedido e uma linha no histórico.
 */

/** Estados em que o pedido ainda espera aprovação (ou cotação). */
const POR_APROVAR = ["PENDENTE_APROVACAO", "PENDENTE_REQUISICAO"];

const MOTIVOS = {
  banco: "Aprovação dispensada: o banco confirma o pagamento (conciliação bancária)",
  comprovativo: "Aprovação dispensada: criado com o comprovativo de pagamento (já pago)",
};

const porAprovar = (status) => POR_APROVAR.includes(String(status || ""));

/**
 * Dentro de uma transação: regista a aprovação dispensada e põe o pedido em
 * APROVADO (o pagamento que se segue passa-o a EM_PAGAMENTO / CONCLUIDO).
 * Não faz nada se o pedido já não estiver por aprovar. Devolve o estado novo.
 */
async function dispensarAprovacao(tx, order, { motivo, detalhe = "", user = null }) {
  if (!porAprovar(order.status)) return order.status;
  const nota = [MOTIVOS[motivo] || motivo, detalhe].filter(Boolean).join(" — ");
  await tx.purchaseApproval.create({
    data: {
      purchaseOrderId: order.id,
      approverId: user?.sub || "sistema",
      approverName: user?.name || user?.email || "Sistema",
      decision: "APROVADO",
      observations: nota,
    },
  });
  await tx.purchaseOrder.update({
    where: { id: order.id },
    data: {
      status: "APROVADO",
      history: {
        create: {
          action: "APROVACAO_DISPENSADA",
          fromStatus: order.status,
          toStatus: "APROVADO",
          userId: user?.sub || null,
          userName: user?.name || null,
          notes: nota,
        },
      },
    },
  });
  order.status = "APROVADO";
  return "APROVADO";
}

module.exports = { POR_APROVAR, MOTIVOS, porAprovar, dispensarAprovacao };
