/**
 * Regista um pagamento num pedido de pagamento (dentro de uma transação).
 *
 * É o núcleo do `POST /purchase-orders/:id/pay` (Centro de Pagamentos), posto
 * à parte para o P3 Encontro de Contas liquidar pedidos da mesma maneira —
 * prestações, estado do pedido e histórico iguais —, só que sem conta bancária.
 *
 * @param tx      cliente Prisma da transação
 * @param order   pedido com `paymentPlan.installments` (e `items`, para o total)
 * @param opts    { paidAmount, now: Date, cardId, cardLabel, reference, user, extra, totalOrder, historyNote }
 *                `extra` junta-se à entrada em `typeData.pagamentos` (ex.: { compensacao: true, ecNum }).
 * @returns {{ fullyPaid: boolean, nextOrderStatus: string, payEntry: object }}
 */
const PT = require("./purchaseTotals");

async function registarPagamentoPedido(tx, order, { paidAmount, now, cardId = null, cardLabel = null, reference = null, user = null, extra = null, totalOrder, historyNote }) {
  const prevTd = order.typeData && typeof order.typeData === "object" ? { ...order.typeData } : {};
  delete prevTd.emTransito;
  const prevPags = Array.isArray(prevTd.pagamentos) ? [...prevTd.pagamentos] : [];
  const payEntry = {
    id: `pg_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`,
    data: now.toISOString().slice(0, 10),
    valor: paidAmount,
    contaId: cardId,
    contaNome: cardLabel,
    ref: reference,
    por: user?.name || user?.email || null,
    em: new Date().toISOString(),
    ...(extra || {}),
  };
  prevPags.push(payEntry);
  prevTd.pagamentos = prevPags;

  const total = totalOrder > 0 ? totalOrder : paidAmount;
  const prevPaid = PT.paidAmount(order);
  const fullyPaid = prevPaid + paidAmount >= total - 0.5;
  const nextOrderStatus = fullyPaid ? "CONCLUIDO" : "EM_PAGAMENTO";
  const nota = [cardLabel, reference].filter(Boolean).join(" · ");

  if (order.paymentPlan && fullyPaid) {
    await tx.purchasePaymentInstallment.updateMany({
      where: { paymentPlanId: order.paymentPlan.id, status: { not: "PAGO" } },
      data: { status: "PAGO", paidAt: now, ...(nota ? { notes: nota } : {}) },
    });
    await tx.purchasePaymentPlan.update({ where: { id: order.paymentPlan.id }, data: { status: "PAGO" } });
  } else if (order.paymentPlan && !fullyPaid) {
    let rem = paidAmount;
    const openInst = [...(order.paymentPlan.installments || [])].filter((i) => i.status !== "PAGO").sort((a, b) => a.number - b.number);
    for (const inst of openInst) {
      if (rem <= 0.005) break;
      const v = Number(inst.amount) || 0;
      if (rem >= v - 0.5) {
        await tx.purchasePaymentInstallment.update({
          where: { id: inst.id },
          data: { status: "PAGO", paidAt: now, ...(nota ? { notes: nota } : {}) },
        });
        rem -= v;
      } else {
        const maxNum = Math.max(0, ...(order.paymentPlan.installments || []).map((i) => i.number));
        await tx.purchasePaymentInstallment.update({
          where: { id: inst.id },
          data: { amount: rem, status: "PAGO", paidAt: now, notes: nota || inst.notes },
        });
        await tx.purchasePaymentInstallment.create({
          data: {
            paymentPlanId: order.paymentPlan.id,
            number: maxNum + 1,
            amount: Math.round((v - rem) * 100) / 100,
            currency: order.currency || "AOA",
            dueDate: inst.dueDate,
            status: "PENDENTE",
          },
        });
        rem = 0;
      }
    }
  } else {
    const insts = [
      { number: 1, amount: paidAmount, currency: order.currency || "AOA", dueDate: now, paidAt: now, status: "PAGO", notes: nota || null },
    ];
    if (!fullyPaid && total - paidAmount > 0.5) {
      insts.push({
        number: 2,
        amount: Math.round((total - paidAmount) * 100) / 100,
        currency: order.currency || "AOA",
        dueDate: order.dueDate || now,
        status: "PENDENTE",
      });
    }
    await tx.purchasePaymentPlan.create({
      data: {
        purchaseOrderId: order.id,
        totalValue: total,
        currency: order.currency || "AOA",
        status: fullyPaid ? "PAGO" : "PENDENTE",
        notes: "Liquidação no Centro de Pagamentos",
        installments: { create: insts },
      },
    });
  }

  await tx.purchaseOrder.update({
    where: { id: order.id },
    data: {
      status: nextOrderStatus,
      typeData: prevTd,
      ...(order.totalValue == null ? { totalValue: total } : {}),
      history: {
        create: {
          action: nextOrderStatus === "CONCLUIDO" ? "CONCLUIDO" : "PAGAMENTO_PARCIAL",
          fromStatus: order.status,
          toStatus: nextOrderStatus,
          userId: user?.sub || null,
          userName: user?.name || null,
          notes: historyNote || `Pagamento registado (${paidAmount}${cardLabel ? ` · ${cardLabel}` : ""}${reference ? ` · ref. ${reference}` : ""})`,
        },
      },
    },
  });

  return { fullyPaid, nextOrderStatus, payEntry };
}

module.exports = { registarPagamentoPedido };
