/**
 * P6 Registo de Despesas sem Comprovante (protótipo v689 `FX.dsc`) — regras sem base de dados.
 *
 * Uma despesa tem linhas (produto do catálogo, quantidade, valor unitário real) e cada
 * linha diz a que linha de um pedido de pagamento corresponde, ou que «não houve
 * pedido» (imprevisto: o pedido cria-se depois a partir da despesa).
 * Estado (como no protótipo):
 *   ok    — todas as linhas ligadas a uma linha de pedido;
 *   novo  — há linhas «sem pedido» por criar;
 *   falta — há linhas por ligar.
 */

const R2 = (x) => Math.round((Number(x) || 0) * 100) / 100;
const N = (x) => Number(x) || 0;

const totalLinha = (l) => R2(N(l.qty || 1) * N(l.unitPrice));
const totalDespesa = (lines) => R2((lines || []).reduce((s, l) => s + totalLinha(l), 0));

function estadoLinha(l) {
  if (l.link === "novo") return l.purchaseOrderItemId ? "ok" : "novo";
  return l.purchaseOrderItemId ? "ok" : "falta";
}

function estadoDespesa(d) {
  const E = (d.lines || []).map(estadoLinha);
  if (!E.length || E.includes("falta")) return "falta";
  if (E.includes("novo")) return "novo";
  return "ok";
}

/** Próximo número DSC-AAAA-NNNN do ano da despesa. */
function proximoNumero(numeros, data) {
  const ano = String(data || new Date().toISOString()).slice(0, 4);
  const max = (numeros || []).reduce((m, n) => {
    const r = new RegExp(`^DSC-${ano}-(\\d+)$`).exec(String(n || ""));
    return r ? Math.max(m, Number(r[1])) : m;
  }, 0);
  return `DSC-${ano}-${String(max + 1).padStart(4, "0")}`;
}

/** Limpa as linhas que chegam do ecrã e diz o que falta (mensagens do protótipo). */
function validar(body) {
  const lines = (Array.isArray(body?.lines) ? body.lines : [])
    .map((l) => ({
      productId: l.productId || null,
      code: l.code ? String(l.code).trim() : null,
      description: String(l.description || "").trim(),
      unit: l.unit ? String(l.unit).trim() : "UN",
      qty: N(l.qty) > 0 ? N(l.qty) : 1,
      unitPrice: R2(l.unitPrice),
      obs: l.obs ? String(l.obs).trim() : null,
      link: l.link === "novo" ? "novo" : "pedido",
      purchaseOrderId: l.link === "novo" && !l.purchaseOrderItemId ? null : l.purchaseOrderId || null,
      purchaseOrderItemId: l.link === "novo" && !l.purchaseOrderItemId ? null : l.purchaseOrderItemId || null,
    }))
    .filter((l) => l.description || l.unitPrice);
  const E = [];
  if (!body?.date || !/^\d{4}-\d{2}-\d{2}/.test(String(body.date))) E.push("a data");
  if (!String(body?.responsible || "").trim()) E.push("quem fez a despesa");
  if (!lines.length) E.push("pelo menos um produto");
  lines.forEach((l, i) => {
    if (!l.description) E.push(`linha ${i + 1}: o produto`);
    if (!(totalLinha(l) > 0)) E.push(`linha ${i + 1}: o valor`);
    if (l.link !== "novo" && !l.purchaseOrderItemId) E.push(`linha ${i + 1}: a que pedido corresponde (ou «não houve pedido»)`);
  });
  const ids = lines.map((l) => l.purchaseOrderItemId).filter(Boolean);
  if (new Set(ids).size !== ids.length) E.push("a mesma linha de pedido está em duas linhas da despesa");
  return { lines, erros: E };
}

/**
 * O que muda nas linhas dos pedidos ao gravar: as que deixam de estar ligadas
 * (soltar) e as que passam a estar, com o custo real (ligar).
 */
function diferencas(antes, depois) {
  const chave = (l) => l.purchaseOrderItemId;
  const A = new Map((antes || []).filter(chave).map((l) => [chave(l), l]));
  const D = new Map((depois || []).filter(chave).map((l) => [chave(l), l]));
  const soltar = [...A.keys()].filter((k) => !D.has(k));
  const ligar = [...D.values()].filter((l) => {
    const a = A.get(chave(l));
    return !a || totalLinha(a) !== totalLinha(l) || N(a.qty) !== N(l.qty);
  });
  return { soltar, ligar };
}

/**
 * v705: a conciliação da despesa — os pedidos a que está ligada já têm a saída do banco
 * (ou do cartão) conciliada? `conciliados` = ids dos pedidos com movimento ligado.
 *   na (sem pedidos) · ok (todos) · parc (alguns) · por (nenhum)
 */
function estadoConciliacao(lines, conciliados) {
  const P = [...new Set((lines || []).map((l) => l.purchaseOrderId).filter(Boolean))];
  if (!P.length) return { k: "na", n: 0, de: 0 };
  const n = P.filter((id) => conciliados.has(id)).length;
  return { k: n === P.length ? "ok" : n ? "parc" : "por", n, de: P.length };
}

module.exports = { R2, totalLinha, totalDespesa, estadoLinha, estadoDespesa, estadoConciliacao, proximoNumero, validar, diferencas };
