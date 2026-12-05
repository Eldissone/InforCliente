/**
 * D1 Gestão Documental (X-Soft) e D4 Arquivo de Documentos — regras sem base de dados
 * (protótipo `xsList`, `xsPronto`, `docAll`, v339–v726).
 *
 * Os documentos vêm do que o sistema já guarda: anexos dos pedidos de pagamento
 * (proforma, fatura, comprovativo), faturas emitidas, notas de liquidação dos impostos,
 * fotos das despesas sem comprovante e o arquivo carregado à mão.
 * Para o X-Soft só seguem faturas, autofaturações, comprovativos de pagamento e faturas
 * emitidas (as proformas e as despesas sem comprovante não — v724).
 */

const XSOFT_KEY = "finance.xsoft_cfg";
// v750: toda a entrada de dinheiro (exceto transferências internas) segue como «Comprovativo de Recebimento».
const TIPOS_XSOFT = ["Fatura", "Autofaturação", "Comprovativo de Pagamento", "Comprovativo de Recebimento", "Fatura Emitida"];
const TIPOS_ARQUIVO = ["Contrato", "Certidão", "Licença / Alvará", "Seguro / Apólice", "Extrato bancário", "Garantia bancária", "Procuração", "Outro"];
const PAGOS = new Set(["EM_PAGAMENTO", "CONCLUIDO"]);

/** O tipo de um anexo de pedido, pelo nome do ficheiro (o servidor prefixa proforma- / fatura- / comprovativo-). */
function tipoDoAnexo(fileName, metaFatura) {
  const n = String(fileName || "").toLowerCase();
  if (metaFatura?.tipo === "AF" || /autofatura/.test(n)) return "Autofaturação";
  if (metaFatura || /fatura|invoice|^ft[\s_-]/.test(n)) return "Fatura";
  if (/comprovativo|recibo|transfer/.test(n)) return "Comprovativo de Pagamento";
  if (/proforma|pro-forma|cotac/.test(n)) return "Proforma";
  return "Outro documento do pedido";
}

/**
 * O pedido está fechado para seguir para o X-Soft («pronto»): pago e sem documentos
 * em falta (cada linha com fatura, ou marcada DSC / AF).
 */
function pedidoPronto(p) {
  return PAGOS.has(p.status) && !documentosEmFalta(p).length;
}

/** O que falta num pedido pago: fatura (se não é DSC/AF em todas as linhas) e comprovativo. */
function documentosEmFalta(p) {
  if (!PAGOS.has(p.status)) return [];
  const F = [];
  const linhas = p.items || [];
  const todasSemFatura = linhas.length > 0 && linhas.every((i) => i.docException);
  if (!todasSemFatura && !p.temFatura) F.push("fatura");
  if (!p.temComprovativo && !p.conciliado) F.push("comprovativo");
  return F;
}

/** Junta o estado de envio (D1) a cada documento: por enviar / enviado / não enviar. */
function comEstado(docs, entregas) {
  const M = new Map((entregas || []).map((e) => [e.key, e]));
  return docs.map((d) => {
    const e = M.get(d.key);
    return { ...d, xs: e ? { estado: e.status, motivo: e.reason || null, por: e.byName || null, em: e.at } : null };
  });
}

/** Filtros do D1: estado (pend / env / nao / todos / pronto), tipo, mês (AAAA-MM) e pesquisa. */
function filtrarXsoft(docs, { est = "pend", tipo = "", mes = "", q = "" } = {}) {
  const norm = (v) =>
    String(v || "")
      .normalize("NFD")
      .replace(/\p{M}/gu, "")
      .toLowerCase();
  const Q = norm(q).trim();
  return docs.filter((d) => {
    const ok =
      est === "pend" ? !d.xs : est === "env" ? d.xs?.estado === "ENVIADO" : est === "nao" ? d.xs?.estado === "NAO_ENVIAR" : est === "pronto" ? !d.xs && d.pronto : true;
    return ok && (!tipo || d.tipo === tipo) && (!mes || String(d.data || "").startsWith(mes)) && (!Q || norm([d.ref, d.terceiro, d.nome, d.tipo, d.valor].join(" ")).includes(Q));
  });
}

/** Documentos com validade nos próximos `dias` (ou já expirados). */
function aExpirar(docs, hoje, dias = 30) {
  const lim = new Date(`${hoje}T00:00:00Z`);
  lim.setUTCDate(lim.getUTCDate() + dias);
  const L = lim.toISOString().slice(0, 10);
  return docs.filter((d) => d.validade && d.validade <= L);
}

module.exports = { XSOFT_KEY, TIPOS_XSOFT, TIPOS_ARQUIVO, tipoDoAnexo, pedidoPronto, documentosEmFalta, comEstado, filtrarXsoft, aExpirar };
