/**
 * I1 Importações — regras sem base de dados (protótipo `impTot`, v451 + v467).
 *
 * Pago        = pagamentos manuais + o que já foi pago nos pedidos ligados.
 * Documentado = documentos manuais válidos + os pedidos ligados que já têm fatura.
 * Por regularizar = pago − documentado (positivo: pago a mais do que documentado).
 * Pendências  = documentos manuais em falta ou não válidos.
 */

const N = (x) => Number(x) || 0;
const R2 = (x) => Math.round(N(x) * 100) / 100;
const ESTADOS = ["EM_CURSO", "DESALFANDEGADO", "REGULARIZADO"];
const DOC_EST = ["OK", "FALTA", "INV"];
/** Tipos de custo de uma importação (sugestões do protótipo). */
const CUSTOS = [
  "Mercadoria",
  "Frete",
  "Seguro",
  "Imposto sobre a Importação",
  "Taxa de Serviços Aduaneiros",
  "IVA na Importação",
  "Emolumentos",
  "Despachante",
  "Licenciamento",
  "Transitário / Serviços Logísticos",
  "Serviços Aeroportuários",
  "Porto / Terminal",
  "Transporte",
  "Legalização do BL",
  "Armazenagem",
  "Inspeção",
  "Serviços Diversos",
  "Outros",
];

/**
 * @param proc     processo com `lines`
 * @param pedidos  os pedidos ligados: [{ total, pago, temFatura }]
 */
function totais(proc, pedidos = []) {
  const L = Array.isArray(proc?.lines) ? proc.lines : [];
  const pagM = L.filter((l) => l.k === "PAG").reduce((s, l) => s + N(l.valor), 0);
  const D = L.filter((l) => l.k === "DOC");
  const docM = D.filter((l) => (l.est || "OK") === "OK").reduce((s, l) => s + N(l.valor), 0);
  const pend = D.filter((l) => (l.est || "OK") !== "OK");
  const pagR = pedidos.reduce((s, p) => s + N(p.pago), 0);
  const docR = pedidos.filter((p) => p.temFatura).reduce((s, p) => s + N(p.total), 0);
  const porPagar = pedidos.reduce((s, p) => s + Math.max(0, N(p.total) - N(p.pago)), 0);
  const pag = R2(pagM + pagR);
  const doc = R2(docM + docR);
  return { pag, doc, porPagar: R2(porPagar), saldo: R2(pag - doc), nPend: pend.length, pendV: R2(pend.reduce((s, l) => s + N(l.valor), 0)) };
}

/** Limpa os registos manuais que chegam do ecrã. */
function limparLinhas(lines) {
  return (Array.isArray(lines) ? lines : [])
    .map((l) => ({
      data: /^\d{4}-\d{2}-\d{2}$/.test(String(l?.data || "")) ? String(l.data) : null,
      k: l?.k === "PAG" ? "PAG" : "DOC",
      ent: l?.ent ? String(l.ent).trim() : null,
      desc: l?.desc ? String(l.desc).trim() : null,
      valor: R2(l?.valor),
      ref: l?.ref ? String(l.ref).trim() : null,
      pp: l?.k === "PAG" ? (l?.pp === "MBT" ? "MBT" : "DESP") : null,
      est: l?.k === "PAG" ? null : DOC_EST.includes(l?.est) ? l.est : "OK",
      anexo: l?.anexo?.url ? { url: String(l.anexo.url), nome: String(l.anexo.nome || "documento") } : null,
    }))
    .filter((l) => l.valor > 0 || l.desc || l.ent || l.anexo);
}

module.exports = { ESTADOS, DOC_EST, CUSTOS, totais, limparLinhas };
