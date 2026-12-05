/**
 * Protótipo v740 — desconciliar desfaz tudo.
 *
 * Desconciliar um movimento desfaz o que a própria conciliação fez, em **todos** os
 * pedidos ligados a ele (o principal e os da repartição):
 *  - os pagamentos registados pela conciliação (prestações marcadas «Movimento bancário
 *    <id>») voltam a ficar por pagar; um pagamento que já estava registado antes (no
 *    Centro de Pagamentos) e só foi ligado ao banco fica — só perde a ligação;
 *  - a aprovação dispensada pelo banco (v749) é retirada e o pedido volta a «por aprovar»;
 *  - o pedido criado a partir do movimento («Registar o Pagamento e Conciliar», «Despesa sem
 *    Comprovante e Conciliar») é apagado (fica nos Registos Apagados, com o motivo);
 *  - os comprovativos que a conciliação juntou ao movimento saem dele (ficam no pedido).
 *
 * Proteção (ponto 1 da v740): uma gravação com dados desatualizados nunca troca a
 * conciliação — o servidor recusa ligar um movimento já ligado a outro pedido e só
 * desliga se o movimento ainda estiver ligado a este pedido.
 */

const nota = (movId) => `Movimento bancário ${movId}`;
const dia = (d) => (d ? new Date(d).toISOString().slice(0, 10) : "");
const N = (v) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

/** A prestação foi ligada a este movimento? */
const ligadaAo = (inst, movId) => String(inst.notes || "").includes(nota(movId));

/**
 * Esta prestação paga já estava registada antes da conciliação (só foi ligada ao banco)?
 * Sim quando a nota tem mais do que a ligação («… · Movimento bancário X») ou quando há um
 * pagamento do Centro de Pagamentos com o mesmo valor e a mesma data.
 */
function jaEstavaPaga(inst, movId, pagamentos = []) {
  const n = String(inst.notes || "").trim();
  if (n !== nota(movId)) return true;
  return (pagamentos || []).some((p) => Math.abs(N(p.valor) - N(inst.amount)) <= 0.5 && p.data && p.data === dia(inst.paidAt));
}

/**
 * O que desconciliar faz num pedido. `order` = { id, status, typeData, paymentPlan: { installments }, approvals? },
 * `mov` = { id, movementDate, amount }. Devolve { apagarPedido, reabrir: [instId], desligar: [{ id, notes }], retirarAprovacao: approvalId|null, resumo: [texto] }.
 */
function planoDesfazer(order, mov) {
  const td = order.typeData && typeof order.typeData === "object" ? order.typeData : {};
  const R = { apagarPedido: false, reabrir: [], desligar: [], retirarAprovacao: null, resumo: [] };
  if (td.movimentoId === mov.id) {
    R.apagarPedido = true;
    R.resumo.push(`O pedido ${order.number || ""} foi criado a partir deste movimento: é apagado (fica nos Registos Apagados).`);
    return R;
  }
  const insts = order.paymentPlan?.installments || [];
  const pags = Array.isArray(td.pagamentos) ? td.pagamentos : [];
  let reaberto = 0;
  insts
    .filter((i) => i.status === "PAGO" && ligadaAo(i, mov.id))
    .forEach((i) => {
      if (jaEstavaPaga(i, mov.id, pags)) {
        const resto = String(i.notes || "")
          .split(" · ")
          .filter((p) => p.trim() && !p.includes(nota(mov.id)))
          .join(" · ");
        R.desligar.push({ id: i.id, notes: resto || null });
      } else {
        R.reabrir.push(i.id);
        reaberto += N(i.amount);
      }
    });
  if (reaberto > 0.005) R.resumo.push(`${order.number || "Pedido"}: o pagamento de ${reaberto.toFixed(2)} registado pela conciliação é anulado (volta a ficar por pagar).`);
  if (R.desligar.length) R.resumo.push(`${order.number || "Pedido"}: o pagamento que já estava registado fica; só perde a ligação ao banco.`);
  const marca = `movimento de ${dia(mov.movementDate)}`;
  const ap = (order.approvals || []).find((a) => a.decision === "APROVADO" && String(a.observations || "").includes("banco confirma o pagamento") && String(a.observations || "").includes(marca));
  if (ap) {
    R.retirarAprovacao = ap.id;
    R.resumo.push(`${order.number || "Pedido"}: a aprovação dispensada pela conciliação é retirada — volta a «por aprovar».`);
  }
  return R;
}

/** O estado do pedido depois de desfazer: pelo que fica pago e pela aprovação. */
function estadoDepois({ total, pagoDepois, retirouAprovacao, estadoAntes }) {
  if (pagoDepois >= total - 0.5 && total > 0) return "CONCLUIDO";
  if (pagoDepois > 0.005) return "EM_PAGAMENTO";
  if (retirouAprovacao) return "PENDENTE_APROVACAO";
  return ["EM_PAGAMENTO", "CONCLUIDO"].includes(estadoAntes) ? "APROVADO" : estadoAntes;
}

module.exports = { nota, ligadaAo, jaEstavaPaga, planoDesfazer, estadoDepois };
