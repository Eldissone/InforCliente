/**
 * S4 / RG7 Imobilizado — regras sem base de dados (protótipo v451: imComps, imAmort, imPlano).
 *
 * Amortização por quotas constantes, mês a mês, a partir da entrada em funcionamento
 * (ou da aquisição). O mês de início conta como primeiro mês. As melhorias somam-se ao
 * valor e amortizam-se no tempo de vida que resta ao bem. Vendido ou abatido, a
 * amortização pára na data de saída.
 */

const CFG_KEY = "finance.imobilizado_cfg";
/** Valores sugeridos pelo protótipo — a confirmar com o contabilista. */
const CFG_DEF = {
  minimo: 100000,
  classes: [
    { nome: "EDIFÍCIOS E OUTRAS CONSTRUÇÕES", g: "C", anos: 20 },
    { nome: "INSTALAÇÕES E EQUIPAMENTO ELÉTRICO", g: "C", anos: 10 },
    { nome: "MÁQUINAS E EQUIPAMENTO", g: "C", anos: 8 },
    { nome: "VIATURAS LIGEIRAS", g: "C", anos: 4 },
    { nome: "VIATURAS PESADAS E CAMIÕES", g: "C", anos: 5 },
    { nome: "FERRAMENTAS E UTENSÍLIOS", g: "C", anos: 4 },
    { nome: "EQUIPAMENTO INFORMÁTICO", g: "C", anos: 3 },
    { nome: "MOBILIÁRIO E EQUIPAMENTO DE ESCRITÓRIO", g: "C", anos: 8 },
    { nome: "SOFTWARE E LICENÇAS", g: "I", anos: 3 },
    { nome: "PROJETOS E OUTROS INCORPÓREOS", g: "I", anos: 3 },
  ],
};

const N = (x) => Number(x) || 0;
const R2 = (x) => Math.round(N(x) * 100) / 100;
const dia = (d) => (d ? (d instanceof Date ? d.toISOString() : String(d)).slice(0, 10) : "");
const hoje = () => new Date().toISOString().slice(0, 10);

/** Meses inteiros entre duas datas (só ano e mês contam). */
function meses(a, b) {
  const [ya, ma] = dia(a).split("-").map(Number);
  const [yb, mb] = dia(b).split("-").map(Number);
  return (yb - ya) * 12 + (mb - ma);
}

function maisMeses(d, n) {
  const [y, m] = dia(d).split("-").map(Number);
  const t = y * 12 + (m - 1) + n;
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, "0")}`;
}

/** Componentes amortizáveis: o bem e cada melhoria (no tempo de vida que resta). */
function componentes(b) {
  const ini = dia(b.inServiceDate) || dia(b.acquisitionDate) || hoje();
  const M = Math.max(1, Math.round(N(b.usefulLifeYears) * 12) || 1);
  const C = [{ v: N(b.value), d: ini, m: M }];
  for (const a of Array.isArray(b.additions) ? b.additions : []) {
    if (!N(a.valor)) continue;
    const d = dia(a.d) || ini;
    C.push({ v: N(a.valor), d, m: Math.max(1, M - Math.max(0, meses(ini, d))) });
  }
  return C;
}

/** Estado da amortização numa data: valor total, acumulada, valor líquido, quota do mês, fim. */
function amortizacao(b, ate = hoje()) {
  let fimData = dia(ate);
  const saiu = b.status && b.status !== "EM_USO" && dia(b.exitDate);
  if (saiu && dia(b.exitDate) < fimData) fimData = dia(b.exitDate);
  let tot = 0;
  let ac = 0;
  let mensal = 0;
  let fim = "";
  for (const c of componentes(b)) {
    tot += c.v;
    const k = meses(c.d, fimData);
    const n = Math.max(0, Math.min(c.m, k + 1));
    ac += (c.v * n) / c.m;
    if (k >= 0 && k < c.m) mensal += c.v / c.m;
    const f = maisMeses(c.d, c.m - 1);
    if (f > fim) fim = f;
  }
  if (b.status && b.status !== "EM_USO") mensal = 0;
  return { valor: R2(tot), acum: R2(Math.min(tot, ac)), vlc: R2(Math.max(0, tot - ac)), mensal: R2(mensal), fim };
}

/** Plano por ano: amortização do ano, acumulada e valor no fim do ano. */
function plano(b) {
  const Y = {};
  const C = componentes(b);
  for (const c of C) for (let k = 0; k < c.m; k++) {
    const y = maisMeses(c.d, k).slice(0, 4);
    Y[y] = (Y[y] || 0) + c.v / c.m;
  }
  const tot = C.reduce((s, c) => s + c.v, 0);
  let ac = 0;
  return Object.keys(Y)
    .sort()
    .map((ano) => {
      ac += Y[ano];
      return { ano, amort: R2(Y[ano]), acum: R2(ac), vlc: R2(Math.max(0, tot - ac)) };
    });
}

/** Amortização de um bem entre duas datas (inclusive): acumulada no fim − acumulada antes do início. */
function amortizacaoEntre(b, de, ate) {
  const antes = (() => {
    const [y, m, d] = dia(de).split("-").map(Number);
    const x = new Date(Date.UTC(y, m - 1, d - 1));
    return x.toISOString().slice(0, 10);
  })();
  const ini = dia(b.inServiceDate) || dia(b.acquisitionDate);
  const a0 = ini > antes ? 0 : amortizacao(b, antes).acum;
  return R2(Math.max(0, amortizacao(b, ate).acum - a0));
}

/** Mapa de amortizações de um ano, por classe (o «Mapa de Amortizações» do protótipo). */
function mapaAnual(bens, ano) {
  const fim = `${ano}-12-31`;
  const L = (bens || [])
    .map((b) => {
      const a1 = amortizacao(b, fim);
      return { b, ano: amortizacaoEntre(b, `${ano}-01-01`, fim), acum: a1.acum, vlc: a1.vlc, valor: a1.valor };
    })
    .filter((x) => x.ano > 0.005 || x.vlc > 0.005);
  const porClasse = {};
  for (const x of L) {
    const g = (porClasse[x.b.assetClass || "—"] ||= { classe: x.b.assetClass || "—", valor: 0, ano: 0, acum: 0, vlc: 0 });
    g.valor += x.valor;
    g.ano += x.ano;
    g.acum += x.acum;
    g.vlc += x.vlc;
  }
  const linhas = Object.values(porClasse).map((g) => ({ ...g, valor: R2(g.valor), ano: R2(g.ano), acum: R2(g.acum), vlc: R2(g.vlc) }));
  const soma = (k) => R2(linhas.reduce((s, g) => s + g[k], 0));
  return { ano: String(ano), linhas, total: { valor: soma("valor"), ano: soma("ano"), acum: soma("acum"), vlc: soma("vlc") } };
}

/** Venda: mais (ou menos) valia = valor de venda − valor líquido à data. Abate: o líquido é perda. */
function saida(b) {
  if (!b.status || b.status === "EM_USO") return null;
  const a = amortizacao(b, dia(b.exitDate) || hoje());
  if (b.status === "VENDIDO") return { tipo: "venda", vlc: a.vlc, resultado: R2(N(b.saleValue) - a.vlc) };
  return { tipo: "abate", vlc: a.vlc, resultado: R2(-a.vlc) };
}

function proximoCodigo(codigos) {
  const m = (codigos || []).reduce((a, c) => Math.max(a, parseInt(String(c || "").replace(/\D/g, ""), 10) || 0), 0);
  return `IM-${String(m + 1).padStart(4, "0")}`;
}

function limparCfg(o) {
  const classes = (Array.isArray(o?.classes) ? o.classes : [])
    .filter((k) => String(k?.nome || "").trim())
    .map((k) => ({ nome: String(k.nome).trim().toUpperCase(), g: k.g === "I" ? "I" : "C", anos: N(k.anos) > 0 ? N(k.anos) : 1 }));
  return { minimo: Math.max(0, N(o?.minimo)), classes: classes.length ? classes : CFG_DEF.classes };
}

module.exports = { CFG_KEY, CFG_DEF, meses, componentes, amortizacao, amortizacaoEntre, plano, mapaAnual, saida, proximoCodigo, limparCfg };
