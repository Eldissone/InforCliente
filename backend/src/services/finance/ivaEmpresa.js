/**
 * Protótipo v748 — o IVA das faturas emitidas e as condições de cada fatura.
 *
 * - **Dados da Empresa** (registo do IVA): o regime do IVA da MBT Energia e a taxa
 *   que ela liquida nas suas faturas. O IVA das faturas emitidas vem daqui, não do
 *   cliente: com Regime Geral é a taxa escolhida; nos outros regimes não se liquida
 *   IVA (0 %). Guarda-se em CompanySetting «finance.iva_empresa», com histórico.
 * - **Condições da fatura**: o seguro de construção, a garantia e o IVA cativo só
 *   aparecem se o cliente os tiver na ficha (ou se a obra já os tiver gravados).
 *   A Venda de Produtos leva só IVA: sem retenção na fonte, seguro nem garantia.
 */

const KEY = "finance.iva_empresa";
const REGIMES = ["Regime Geral", "Regime Simplificado", "Regime de Exclusão"];
const TAXAS = [14, 7, 5];
const PADRAO = { regime: "Regime Geral", iva: 14 };

const N = (v) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

/** Os Dados da Empresa gravados (ou os de omissão: Regime Geral · 14 %). */
function dadosEmpresa(valor) {
  const v = valor && typeof valor === "object" ? valor : {};
  return {
    regime: REGIMES.includes(v.regime) ? v.regime : PADRAO.regime,
    iva: TAXAS.includes(N(v.iva)) ? N(v.iva) : PADRAO.iva,
    hist: Array.isArray(v.hist) ? v.hist : [],
  };
}

/** O IVA que a empresa liquida nas faturas emitidas: só no Regime Geral. */
function ivaDasFaturas(valor) {
  const e = dadosEmpresa(valor);
  return /geral/i.test(e.regime) ? e.iva : 0;
}

/**
 * Valida e aplica uma alteração dos Dados da Empresa. Devolve o valor novo (com uma
 * linha no histórico) ou lança um erro com `message`.
 */
function alterarDadosEmpresa(atual, { regime, iva }, por) {
  if (!REGIMES.includes(regime)) throw Object.assign(new Error(`Regime do IVA inválido: ${regime || "—"}.`), { status: 400 });
  if (!TAXAS.includes(N(iva))) throw Object.assign(new Error(`Taxa de IVA inválida: ${iva}.`), { status: 400 });
  const old = dadosEmpresa(atual);
  const linha = { d: new Date().toISOString(), por: por || "", t: `Dados da Empresa: ${old.regime} · ${old.iva} % → ${regime} · ${N(iva)} %` };
  return { regime, iva: N(iva), hist: [...old.hist, linha].slice(-300) };
}

/**
 * As condições que a fatura nova pode ter, pela área de negócio, pela ficha do
 * cliente e pelo que a obra já tem gravado.
 *  area: PROJ | MANUT | VENDA | OUT
 *  cliente: { ivaCativo, seguroConstrucao, seguroConstrucaoPct, seguroGarantia, seguroGarantiaPct } (profile.cliente do terceiro)
 *  obra: { billingVatCativo, billingCarPercent, billingGuaranteePercent, billingWithholdingPercent }
 */
function condicoesFatura({ area = "", cliente = null, obra = null } = {}) {
  const c = cliente || {};
  const o = obra || {};
  const venda = area === "VENDA";
  const seguroPct = N(o.billingCarPercent) > 0 ? N(o.billingCarPercent) : N(c.seguroConstrucaoPct);
  const garantiaPct = N(o.billingGuaranteePercent) > 0 ? N(o.billingGuaranteePercent) : N(c.seguroGarantiaPct);
  const temSeguro = !venda && (Boolean(c.seguroConstrucao) || N(o.billingCarPercent) > 0);
  const temGarantia = !venda && (Boolean(c.seguroGarantia) || N(o.billingGuaranteePercent) > 0);
  return {
    retencao: !venda,
    ivaCativo: Boolean(c.ivaCativo) || Boolean(o.billingVatCativo),
    seguro: temSeguro,
    seguroPct: temSeguro ? seguroPct : 0,
    garantia: temGarantia,
    garantiaPct: temGarantia ? garantiaPct : 0,
  };
}

module.exports = { KEY, REGIMES, TAXAS, PADRAO, dadosEmpresa, ivaDasFaturas, alterarDadosEmpresa, condicoesFatura };
