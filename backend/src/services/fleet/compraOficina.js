/**
 * Plano v746 Frota fase 2 (protótipo v663 «Diagnóstico, Orçamento e Compra» e o separador
 * «A conciliar» das Ordens de Trabalho). Decisão do utilizador (2026-12-07): como no protótipo,
 * dentro da própria OT.
 *
 *   1. Diagnóstico da oficina — avaria, causa, peças, técnicos × horas × custo/hora, dias.
 *   2. Cotação das Compras — a frota pede; as Compras põem fornecedor e preço (c/ IVA) por linha.
 *   3. Validação — primeiro o gestor da frota, depois o responsável da oficina (a frota pode
 *      devolver a cotação às Compras enquanto a oficina não validou).
 *   4. Requisição de compra ao Financeiro — o pedido de pagamento (Frota) liga-se à OT.
 *   5. Conciliação — quando o pedido está pago e tem fatura, a frota concilia: o valor pago é o
 *      custo final das peças.
 *
 * Tudo fica no `workOrder` da intervenção: diag, cot, val, comp, conc.
 */

const N = (v) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};
const r2 = (v) => Math.round(N(v) * 100) / 100;
const txt = (v, max = 300) => String(v ?? "").trim().slice(0, max);
const erro = (status, message) => Object.assign(new Error(message), { status, publicMessage: message });
const fmt = (v) => N(v).toLocaleString("pt-PT", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const dgTot = (g) => r2(N(g?.tec) * N(g?.hT) * N(g?.ch));
const cotTot = (c) => r2((c?.lin || []).reduce((s, l) => s + N(l.q) * N(l.pu), 0));

const linhasPec = (L) =>
  (Array.isArray(L) ? L : [])
    .slice(0, 80)
    .map((l) => ({ desc: txt(l?.desc), ref: txt(l?.ref, 80), q: txt(l?.q, 20), un: txt(l?.un, 12) || "UN" }))
    .filter((l) => l.desc);
const linhasCot = (L) =>
  (Array.isArray(L) ? L : [])
    .slice(0, 80)
    .map((l) => ({ desc: txt(l?.desc), q: txt(l?.q, 20), un: txt(l?.un, 12) || "UN", forn: txt(l?.forn, 160), pu: txt(l?.pu, 30) }))
    .filter((l) => l.desc);

/**
 * A fase da compra (o `cpFase` do protótipo): [rótulo, tom] ou null quando não há diagnóstico.
 * `pedido` = o pedido de pagamento ligado, resumido ({ validado }), ou null.
 */
function fase(wo, pedido) {
  const t = wo || {};
  const g = t.diag;
  if (!g) return null;
  if (t.conc) return ["Conciliado", "good"];
  if (t.comp && t.comp.rpId) return pedido && pedido.validado ? ["Pronto a conciliar", "warn"] : ["Requisição de compra feita", "neu"];
  if (t.val && t.val.fr && t.val.of) return ["Validado — gerar requisição", "warn"];
  if (t.val && t.val.fr) return ["À espera da validação da oficina", "warn"];
  if (t.cot && t.cot.resp) return ["Cotação recebida — validar", "warn"];
  if (t.cot && t.cot.pedida) return ["Cotação pedida às compras", "neu"];
  if (g.env) return ["Diagnóstico enviado — pedir cotação", "warn"];
  return ["Diagnóstico em curso", "neu"];
}

/** Está no separador «A conciliar»? */
const aConciliar = (wo, pedido) => (fase(wo, pedido) || [""])[0] === "Pronto a conciliar";

/**
 * Aplica uma ação ao bloco da OT. Devolve { wo, log, custos? } — `log` é a linha da conversa;
 * `custos` (só ao conciliar) = { partsCost, laborCost? } para a intervenção.
 *
 * `papel` = { oficina, frota, compras } (o administrador tem todos); `pedido` = o pedido ligado
 * (para conciliar: { id, number, pago, validado }).
 */
function aplicar(woIn, acao, dados = {}, { por = "", porId = null, agora = new Date().toISOString(), papel = {}, pedido = null } = {}) {
  const wo = JSON.parse(JSON.stringify(woIn || {}));
  const quem = { d: agora, por, porId };
  const precisa = (k, nome) => {
    if (!papel[k]) throw erro(403, `Só ${nome} pode fazer este passo.`);
  };
  wo.diag = wo.diag || { av: "", causa: "", pec: [], tec: "", hT: "", dias: "", ch: "" };
  const g = wo.diag;
  const t = wo;
  let log = "";
  let custos = null;

  switch (acao) {
    case "diag":
    case "envDiag": {
      precisa("oficina", "a oficina");
      if (g.env) throw erro(400, "O diagnóstico já foi enviado. Use «Corrigir Diagnóstico».");
      ["av", "causa"].forEach((k) => k in dados && (g[k] = txt(dados[k], k === "av" ? 1000 : 300)));
      ["tec", "hT", "dias", "ch"].forEach((k) => k in dados && (g[k] = txt(dados[k], 20)));
      if ("pec" in dados) g.pec = linhasPec(dados.pec);
      if (acao === "diag") break;
      if (!g.av) throw erro(400, "Descreva a avaria.");
      if (!N(g.tec) || !N(g.hT)) throw erro(400, "Indique o n.º de técnicos e as horas.");
      g.env = quem;
      log = `Diagnóstico enviado: ${g.av.slice(0, 80)} · ${g.pec.length} peça(s) · ${fmt(dgTot(g))} de mão de obra`;
      break;
    }
    case "reabrir":
      precisa("oficina", "a oficina");
      if (!g.env) throw erro(400, "O diagnóstico ainda não foi enviado.");
      if (t.cot && t.cot.pedida) throw erro(400, "A cotação já foi pedida: o diagnóstico já não se corrige.");
      delete g.env;
      log = "Diagnóstico reaberto para correção";
      break;
    case "pedeCot":
      precisa("frota", "o gestor da frota");
      if (!g.env) throw erro(400, "Falta o diagnóstico da oficina.");
      if (t.cot && t.cot.pedida) throw erro(400, "A cotação já foi pedida.");
      if (!g.pec.length) throw erro(400, "O diagnóstico não tem peças.");
      t.cot = { pedida: quem, lin: g.pec.map((l) => ({ desc: `${l.desc}${l.ref ? ` — ${l.ref}` : ""}`, q: l.q, un: l.un, forn: "", pu: "" })) };
      log = "Cotação pedida às compras";
      break;
    case "cot":
    case "envCot": {
      precisa("compras", "as Compras");
      if (!t.cot || !t.cot.pedida) throw erro(400, "A cotação ainda não foi pedida.");
      if (t.cot.resp) throw erro(400, "Os preços já foram enviados à frota.");
      if ("lin" in dados) t.cot.lin = linhasCot(dados.lin);
      if (dados.mapa && dados.mapa.url) t.cot.mapa = { nome: txt(dados.mapa.nome, 200), url: txt(dados.mapa.url, 500), d: agora, por };
      if (acao === "cot") break;
      if (!t.cot.lin.length) throw erro(400, "A cotação não tem linhas.");
      if (t.cot.lin.some((l) => !N(l.pu) || !l.forn)) throw erro(400, "Indique o fornecedor e o preço de cada linha.");
      t.cot.resp = quem;
      log = `Preços enviados pelas compras: ${fmt(cotTot(t.cot))}`;
      break;
    }
    case "devCot": {
      precisa("frota", "o gestor da frota");
      if (!t.cot || !t.cot.resp) throw erro(400, "Não há preços para devolver.");
      if (t.val && t.val.of) throw erro(400, "A oficina já validou: já não se devolve.");
      const m = txt(dados.motivo, 500);
      if (!m) throw erro(400, "Diga o que as compras devem rever.");
      delete t.cot.resp;
      t.val = {};
      log = `Cotação devolvida às compras: ${m}`;
      break;
    }
    case "valFr":
      precisa("frota", "o gestor da frota");
      if (!t.cot || !t.cot.resp) throw erro(400, "Ainda não há preços das compras.");
      if (t.val && t.val.fr) throw erro(400, "Já validado pelo gestor da frota.");
      t.val = { ...(t.val || {}), fr: quem };
      log = "Validado pelo gestor da frota";
      break;
    case "valOf":
      precisa("oficina", "o responsável da oficina");
      if (!t.val || !t.val.fr) throw erro(400, "Primeiro valida o gestor da frota.");
      if (t.val.of) throw erro(400, "Já validado pela oficina.");
      t.val = { ...t.val, of: quem };
      log = "Validado pelo responsável da oficina";
      break;
    case "ligar": {
      precisa("frota", "o gestor da frota");
      if (!t.val || !t.val.fr || !t.val.of) throw erro(400, "Falta a validação da frota e da oficina.");
      if (t.conc) throw erro(400, "Já conciliado.");
      const id = txt(dados.purchaseOrderId, 60);
      if (!id) throw erro(400, "Escolha o pedido de pagamento.");
      t.comp = { rpId: id, rpNum: txt(dados.number, 40), d: agora, por };
      log = `Requisição de compra ${t.comp.rpNum || ""} ligada`.replace("  ", " ");
      break;
    }
    case "desligar":
      precisa("frota", "o gestor da frota");
      if (t.conc) throw erro(400, "Desfaça primeiro a conciliação.");
      if (!t.comp) throw erro(400, "Não há requisição ligada.");
      log = `Requisição de compra ${t.comp.rpNum || ""} desligada`.replace("  ", " ");
      delete t.comp;
      break;
    case "conc": {
      precisa("frota", "o gestor da frota");
      if (t.conc) throw erro(400, "Já conciliado.");
      if (!t.comp || !t.comp.rpId || !pedido || pedido.id !== t.comp.rpId) throw erro(400, "Não há requisição de compra ligada.");
      if (!pedido.validado) throw erro(400, "O pedido ainda não está pago com a fatura anexada.");
      const previsto = cotTot(t.cot);
      t.conc = { d: agora, por, valor: r2(pedido.pago), previsto, number: pedido.number || t.comp.rpNum || "" };
      log = `Conciliado com o pagamento ${t.conc.number}: ${fmt(t.conc.valor)} (previsto ${fmt(previsto)})`;
      custos = { partsCost: t.conc.valor, ...(dgTot(g) ? { laborCost: dgTot(g) } : {}) };
      break;
    }
    case "desconc":
      precisa("frota", "o gestor da frota");
      if (!t.conc) throw erro(400, "Não está conciliado.");
      delete t.conc;
      log = "Conciliação desfeita";
      break;
    default:
      throw erro(400, `Ação desconhecida: ${acao}`);
  }
  if (log) wo.chat = (Array.isArray(wo.chat) ? wo.chat : []).concat([{ d: agora, por, t: log }]);
  return { wo, log, custos };
}

/**
 * As linhas do pedido de pagamento a gerar a partir da cotação (preços com IVA, como no
 * protótipo: o IVA fica a 0 e confirma-se no pedido).
 */
function linhasRequisicao(wo) {
  return (wo?.cot?.lin || []).map((l) => ({ name: String(l.desc || "").toUpperCase(), quantity: N(l.q) || 1, unitPrice: N(l.pu), unit: l.un || "UN", vatPercent: 0, lineSupplierName: l.forn || "" }));
}

module.exports = { dgTot, cotTot, fase, aConciliar, aplicar, linhasRequisicao };
