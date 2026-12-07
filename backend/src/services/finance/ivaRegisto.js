/**
 * Protótipo v736 — IVA: Taxas e Regimes (registo único, editável pela parte fiscal).
 *
 * - **Taxas de IVA**: a lista que os produtos e os pedidos usam (14 %, 7 %, 5 %, isento).
 *   Uma taxa em uso não se apaga: desativa-se. Não pode haver duas taxas ativas iguais.
 * - **Regimes do fornecedor**: se o regime **não liquida IVA**, as linhas dos pedidos
 *   desse fornecedor ficam com IVA 0 %, seja qual for o produto (o fornecedor prevalece
 *   sobre o produto). Por omissão só o Regime Geral liquida.
 * - **IVA dedutível por subcategoria** de custo: Sim · Não (o IVA entra no custo:
 *   alojamento, alimentação, bebidas, receções, tabaco) · A confirmar.
 *
 * Guarda-se em CompanySetting «finance.iva_cfg» = { taxas, regimes, dedSub, hist }.
 */

const KEY = "finance.iva_cfg";
const TAXAS_PADRAO = [
  { id: "t14", pct: 14, desc: "Taxa normal", ativo: true },
  { id: "t7", pct: 7, desc: "Taxa reduzida", ativo: true },
  { id: "t5", pct: 5, desc: "Taxa reduzida", ativo: true },
  { id: "tis", pct: 0, isento: true, desc: "Isento / sem IVA", motivo: "", ativo: true },
];
const DED = ["S", "N", "C"];

const N = (v) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

function registo(valor) {
  const v = valor && typeof valor === "object" ? valor : {};
  return {
    taxas: Array.isArray(v.taxas) && v.taxas.length ? v.taxas : TAXAS_PADRAO,
    regimes: v.regimes && typeof v.regimes === "object" ? v.regimes : {},
    dedSub: v.dedSub && typeof v.dedSub === "object" ? v.dedSub : {},
    hist: Array.isArray(v.hist) ? v.hist : [],
  };
}

/** O regime liquida IVA? Sem regime: sim (usa a taxa do produto). Sem decisão gravada: só o Regime Geral. */
function regimeLiquida(valor, nome) {
  if (!nome) return true;
  const m = registo(valor).regimes[nome];
  if (m != null) return m !== false;
  return /geral|14/i.test(nome);
}

/** A sugestão do protótipo para o IVA dedutível de uma subcategoria: «N» nas despesas de representação. */
const KWN = /ALOJAMENTO|ESTADIA|HOTEL|ALIMENTA|REFEI|BEBIDA|TABACO|CONVIDAD|RECEP[CÇ]|ALMO[CÇ]O|JANTAR|CATERING|COFFEE|LANCHE|ALIMENTOS|AGUA POTAVEL|ÁGUA POTÁVEL/;
function sugestaoDedutivel(cat, sub) {
  const t = `${sub || ""} ${cat || ""}`.toUpperCase();
  if (/ARRENDAMENTO|ESCRIT/.test(t) && !/ALOJAMENTO|ESTADIA/.test(t)) return "";
  return KWN.test(t) ? "N" : "";
}

/** IVA dedutível de uma subcategoria (por id): S (por omissão) · N · C. */
function dedutivel(valor, subId) {
  const v = registo(valor).dedSub[String(subId)];
  return DED.includes(v) ? v : "S";
}

const erro = (message) => Object.assign(new Error(message), { status: 400 });

/** Valida as taxas novas. Devolve a lista limpa ou lança um erro. */
function validarTaxas(lista) {
  if (!Array.isArray(lista) || !lista.length) throw erro("Indique pelo menos uma taxa.");
  const T = lista.map((x, i) => {
    const isento = Boolean(x.isento);
    const pct = isento ? 0 : N(x.pct);
    if (!isento && !(pct > 0 && pct <= 100)) throw erro("Indique a percentagem de cada taxa (ou marque Isento).");
    return {
      id: String(x.id || `t${Date.now().toString(36)}${i}`),
      pct,
      isento,
      desc: String(x.desc || "").trim() || (isento ? "Isento" : `${pct}%`),
      motivo: isento ? String(x.motivo || "").trim() : "",
      ativo: x.ativo !== false,
    };
  });
  const ativos = T.filter((x) => !x.isento && x.ativo).map((x) => x.pct);
  const dup = ativos.find((v, k) => ativos.indexOf(v) !== k);
  if (dup != null) throw erro(`Há duas taxas ativas com ${dup}%.`);
  return T;
}

/**
 * Aplica uma alteração ao registo. `mud` = { taxas?, regimes?, dedSub? }. `usadas` = percentagens
 * em uso nos produtos (uma taxa em uso não se apaga). Devolve o valor novo com histórico.
 */
function alterar(atual, mud, por, usadas = []) {
  const r = registo(atual);
  const novo = { ...r };
  const t = [];
  if (mud.taxas) {
    const T = validarTaxas(mud.taxas);
    const apagadas = r.taxas.filter((y) => !T.some((x) => x.id === y.id));
    const emUso = apagadas.find((y) => usadas.includes(N(y.pct)));
    if (emUso) throw erro(`A taxa «${emUso.desc}» está em uso nos produtos: desative-a em vez de a apagar.`);
    const dif = T.map((x) => {
      const y = r.taxas.find((z) => z.id === x.id);
      if (!y) return `nova «${x.desc}» ${x.isento ? "isento" : `${x.pct}%`}`;
      return JSON.stringify([y.desc, N(y.pct), Boolean(y.isento), y.motivo || "", y.ativo !== false]) !== JSON.stringify([x.desc, x.pct, x.isento, x.motivo, x.ativo]) ? `«${x.desc}» alterada` : "";
    })
      .filter(Boolean)
      .concat(apagadas.map((y) => `«${y.desc}» apagada`));
    novo.taxas = T;
    if (dif.length) t.push(`Taxas de IVA: ${dif.join("; ")}`);
  }
  if (mud.regimes) {
    const R = { ...r.regimes };
    Object.entries(mud.regimes).forEach(([nome, liq]) => {
      if (!nome) return;
      if (regimeLiquida(atual, nome) !== Boolean(liq)) t.push(`Regime «${nome}»: ${liq ? "liquida IVA" : "não liquida IVA (0 %)"}`);
      R[nome] = Boolean(liq);
    });
    novo.regimes = R;
  }
  if (mud.dedSub) {
    const D = { ...r.dedSub };
    let n = 0;
    Object.entries(mud.dedSub).forEach(([id, v]) => {
      if (!DED.includes(v)) throw erro(`IVA dedutível inválido: ${v}.`);
      if (dedutivel(atual, id) !== v) n++;
      D[String(id)] = v;
    });
    novo.dedSub = D;
    if (n) t.push(`IVA dedutível: ${n} subcategoria(s) alterada(s)`);
  }
  if (t.length) novo.hist = [...r.hist, { d: new Date().toISOString(), por: por || "", t: t.join(" · ") }].slice(-300);
  return novo;
}

module.exports = { KEY, TAXAS_PADRAO, registo, regimeLiquida, sugestaoDedutivel, dedutivel, validarTaxas, alterar };
