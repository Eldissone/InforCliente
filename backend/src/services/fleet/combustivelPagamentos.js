/**
 * Plano v746 Frota fase 2 (protótipo «Requisição de Combustível» e «Abastecimentos por Conciliar»):
 * o abastecimento que o motorista regista liga-se ao pedido de pagamento de combustível da viatura.
 *
 *  - Provisório: ainda não conciliado (o Financeiro não validou o pagamento).
 *  - Pronto a conciliar: o pedido ligado (ou um candidato) já está pago e tem a fatura anexada.
 *  - Definitivo: a frota conferiu e conciliou com o pagamento.
 *
 * Um pedido é «de combustível» quando é de Frota e a natureza diz combustível, ou uma linha fala de
 * gasóleo / gasolina / combustível. Candidatos de um abastecimento: os pedidos de combustível da
 * mesma viatura, com valor ainda por conciliar, até 45 dias de diferença — primeiro os que chegam
 * para o valor, depois os mais próximos na data; o pedido ligado no registo vem sempre primeiro.
 */

const N = (v) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};
const r2 = (v) => Math.round(N(v) * 100) / 100;
const dia = (d) => (d ? new Date(d).toISOString().slice(0, 10) : "");
const norm = (s) =>
  String(s || "")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");
const FORA = ["RASCUNHO", "NAO_APROVADO", "CANCELADO"];
const RE_COMB = /gas[oó]leo|gasolina|combust[ií]vel/i;

/** É um pedido de combustível? `o` = { requestType, typeData, items:[{name}] } */
function eCombustivel(o) {
  if (!o || o.requestType !== "FROTA") return false;
  const td = o.typeData || {};
  if (RE_COMB.test(td.natureza || "")) return true;
  return (o.items || []).some((i) => RE_COMB.test(String(i.name || "")));
}

/** As matrículas do pedido (uma viatura ou várias repartidas), normalizadas. */
function viaturasDoPedido(o) {
  const td = o.typeData || {};
  const L = Array.isArray(td.viaturas) && td.viaturas.length ? td.viaturas.map((v) => v.viatura) : [td.viatura];
  return L.map(norm).filter(Boolean);
}

/**
 * Resumo de um pedido: { id, number, data, total, pago, validado, viaturas, fornecedor }.
 * `o.pagamentos` = [{ paidAt, amount }] já pagos; `o.temFatura` = fatura anexada.
 */
function resumoPedido(o) {
  const P = (o.pagamentos || []).filter((p) => p.paidAt);
  const pago = P.reduce((s, p) => s + N(p.amount), 0);
  const datas = P.map((p) => dia(p.paidAt)).sort();
  return {
    id: o.id,
    number: o.number,
    estado: o.status,
    data: datas[datas.length - 1] || dia(o.createdAt),
    total: r2(o.totalValue),
    pago: r2(pago),
    validado: pago > 0 && Boolean(o.temFatura),
    viaturas: viaturasDoPedido(o),
    fornecedor: o.supplierName || "",
    otId: (o.typeData || {}).otId || null,
  };
}

/** Quanto de cada pedido já está conciliado com abastecimentos. */
function usadoPorPedido(abastecimentos) {
  const M = new Map();
  for (const a of abastecimentos || []) {
    const c = a.conciliation;
    if (c && c.purchaseOrderId) M.set(c.purchaseOrderId, r2((M.get(c.purchaseOrderId) || 0) + N(c.valor ?? a.amount)));
  }
  return M;
}

/** Os pedidos candidatos de um abastecimento. `pedidos` = resumos; `matricula` da viatura do abastecimento. */
function candidatos(a, matricula, pedidos, usado) {
  const m = norm(matricula);
  const v = N(a.amount);
  const L = pedidos
    .filter((p) => p.viaturas.includes(m))
    .map((p) => {
      const livre = r2(p.total - (usado.get(p.id) || 0));
      const dd = a.date && p.data ? Math.abs((new Date(dia(a.date)) - new Date(p.data)) / 864e5) : 99;
      return { ...p, livre, dd, chega: livre >= v - 0.5 };
    })
    .filter((x) => (x.livre > 0.5 && x.dd <= 45) || x.id === a.purchaseOrderId)
    .sort((x, y) => Number(y.chega) - Number(x.chega) || x.dd - y.dd);
  const i = L.findIndex((x) => x.id === a.purchaseOrderId);
  if (i > 0) L.unshift(L.splice(i, 1)[0]);
  return L;
}

/** O estado do abastecimento: DEF · RDY (pronto a conciliar) · PROV. */
function estado(a, cands) {
  if (a.conciliation && a.conciliation.purchaseOrderId) return "DEF";
  if (a.purchaseOrderId) {
    const p = cands.find((x) => x.id === a.purchaseOrderId);
    return p && p.validado ? "RDY" : "PROV";
  }
  return cands.some((x) => x.validado) ? "RDY" : "PROV";
}

const ROTULO = { DEF: ["Definitivo", "good"], RDY: ["Pronto a conciliar", "bad"], PROV: ["Provisório — à espera do Financeiro", "warn"] };

/**
 * O quadro «Abastecimentos por Conciliar». `abastecimentos` (todos), `viaturas` [{id, plate}],
 * `pedidos` (pedidos de combustível, já resumidos). `desde` = data a partir da qual os pagamentos
 * sem registo contam.
 */
function quadro({ abastecimentos, viaturas, pedidos, desde = "2026-10-01" }) {
  const mat = new Map((viaturas || []).map((v) => [v.id, v.plate]));
  const usado = usadoPorPedido(abastecimentos);
  const pend = (abastecimentos || [])
    .filter((a) => !(a.conciliation && a.conciliation.purchaseOrderId))
    .map((a) => {
      const C = candidatos(a, mat.get(a.vehicleId), pedidos, usado);
      const e = estado(a, C);
      return { id: a.id, code: a.code, date: dia(a.date), vehicleId: a.vehicleId, matricula: mat.get(a.vehicleId) || "", driverId: a.driverId || null, odometer: N(a.odometer), liters: N(a.liters), amount: N(a.amount), purchaseOrderId: a.purchaseOrderId || null, estado: e, rotulo: ROTULO[e], candidatos: C };
    })
    .sort((x, y) => y.date.localeCompare(x.date));
  const porMat = new Map((viaturas || []).map((v) => [norm(v.plate), v.id]));
  const semRegisto = pedidos
    .filter((p) => p.pago > 0 && p.data >= desde && p.total - (usado.get(p.id) || 0) > 0.5)
    .map((p) => ({ ...p, porConciliar: r2(p.total - (usado.get(p.id) || 0)), vehicleIds: p.viaturas.map((m) => porMat.get(m)).filter(Boolean) }))
    .filter((p) => !pend.some((a) => a.purchaseOrderId === p.id))
    .sort((x, y) => y.data.localeCompare(x.data));
  const n = (k) => pend.filter((a) => a.estado === k).length;
  return { pendentes: pend, semRegisto, contagem: { prontos: n("RDY"), provisorios: n("PROV"), semRegisto: semRegisto.length } };
}

/** A conciliação a gravar no abastecimento. Recusa um pedido que não seja candidato. */
function conciliar(a, pedidoId, cands, por) {
  const p = cands.find((x) => x.id === pedidoId);
  if (!p) throw Object.assign(new Error("Este pedido não é um pagamento de combustível desta viatura por conciliar."), { status: 400 });
  return { purchaseOrderId: p.id, number: p.number, valor: r2(Math.min(Math.max(p.livre, 0), N(a.amount))), d: new Date().toISOString(), por: por || "", excede: N(a.amount) > p.livre + 0.5 };
}

module.exports = { eCombustivel, viaturasDoPedido, resumoPedido, usadoPorPedido, candidatos, estado, quadro, conciliar, norm, ROTULO };
