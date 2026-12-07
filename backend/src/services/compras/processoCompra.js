/**
 * Plano v746 Fase C (protótipo v669 «Compras»): o processo de compra.
 *
 * Decisão da direção (2026-12-06): o Pedido de Compra é a porta de entrada de **todas** as
 * compras — Obras, Frota / Oficina e Sede.
 *
 * Fases: Pedido → Em Cotação → Por Aprovar → Encomendado → Em Entrega → Entregue (ou Cancelado).
 * Configurações (CompanySetting «compras.config»): escalões de aprovação pelo valor sem IVA
 * (quem aprova e o mínimo de cotações), pesos do mapa comparativo (Normal / Urgente), custo
 * financeiro do crédito (% ao mês), IVA das notas de encomenda; com histórico.
 */

const FASES = [
  ["PEDIDO", "Pedido", "#7a8580"],
  ["EM_COTACAO", "Em Cotação", "#3a6ea5"],
  ["POR_APROVAR", "Por Aprovar", "#d98a00"],
  ["ENCOMENDADO", "Encomendado", "#1f7a42"],
  ["EM_ENTREGA", "Em Entrega", "#8a5cc2"],
  ["ENTREGUE", "Entregue", "#2b2f2d"],
  ["CANCELADO", "Cancelado", "#b8372b"],
];
const AREAS = [
  ["OBRA", "Obra"],
  ["FROTA", "Frota"],
  ["OFICINA", "Oficina"],
  ["SEDE", "Sede"],
];
const APROVADORES = {
  comp: "Responsável de Compras",
  val: "Validação do Mapa (Obras / Coordenação / Dir. Produção)",
  obr: "Responsável das Obras / área",
  dir: "Direção Financeira ou Diretor-Geral",
};
const CONFIG_KEY = "compras.config";
const CONFIG_PADRAO = {
  esc: [
    { ate: 500000, ap: ["comp"], min: 1 },
    { ate: 1500000, ap: ["comp", "obr"], min: 2 },
    { ate: 0, ap: ["comp", "obr", "dir"], min: 3 },
  ],
  pesos: { preco: 40, prazo: 25, cred: 20, qual: 15 },
  urg: { preco: 25, prazo: 50, cred: 10, qual: 15 },
  taxaMes: 2,
  iva: 14,
  hist: [],
};
const N = (v) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};
const erro = (m) => Object.assign(new Error(m), { status: 400 });

function config(valor) {
  const c = valor && typeof valor === "object" ? valor : {};
  return {
    esc: Array.isArray(c.esc) && c.esc.length ? c.esc : CONFIG_PADRAO.esc,
    pesos: { ...CONFIG_PADRAO.pesos, ...(c.pesos || {}) },
    urg: { ...CONFIG_PADRAO.urg, ...(c.urg || {}) },
    taxaMes: c.taxaMes != null ? N(c.taxaMes) : CONFIG_PADRAO.taxaMes,
    iva: c.iva != null ? N(c.iva) : CONFIG_PADRAO.iva,
    hist: Array.isArray(c.hist) ? c.hist : [],
  };
}

/** O escalão de um valor (sem IVA): o primeiro com «até» ≥ valor; o último (até 0 = sem limite) apanha o resto. */
function escalao(valorSemIva, cfg) {
  const E = config(cfg).esc;
  for (let i = 0; i < E.length; i++) {
    if (!N(E[i].ate) || N(valorSemIva) <= N(E[i].ate)) return { i, ...E[i] };
  }
  return { i: E.length - 1, ...E[E.length - 1] };
}

/** Valida e aplica uma alteração das configurações; devolve o valor novo com histórico. */
function alterarConfig(atual, mud, por) {
  const c = config(atual);
  const novo = { ...c };
  const t = [];
  if (mud.esc) {
    if (!Array.isArray(mud.esc) || !mud.esc.length) throw erro("Indique pelo menos um escalão.");
    const E = mud.esc.map((e, i) => {
      const ap = (Array.isArray(e.ap) ? e.ap : []).filter((k) => ["comp", "obr", "dir"].includes(k));
      if (!ap.length) throw erro(`Escalão ${i + 1}: escolha quem aprova.`);
      if (!(N(e.min) >= 1)) throw erro(`Escalão ${i + 1}: o mínimo de cotações é pelo menos 1.`);
      return { ate: i === mud.esc.length - 1 ? 0 : N(e.ate), ap, min: Math.round(N(e.min)) };
    });
    for (let i = 1; i < E.length - 1; i++) if (!(E[i].ate > E[i - 1].ate)) throw erro("Os limites dos escalões têm de ser crescentes.");
    if (E.length > 1 && !(E[0].ate > 0)) throw erro("Indique o limite do primeiro escalão.");
    if (JSON.stringify(E) !== JSON.stringify(c.esc)) t.push("Escalões de aprovação alterados");
    novo.esc = E;
  }
  for (const k of ["pesos", "urg"]) {
    if (!mud[k]) continue;
    const W = { preco: N(mud[k].preco), prazo: N(mud[k].prazo), cred: N(mud[k].cred), qual: N(mud[k].qual) };
    if (Object.values(W).some((v) => v < 0)) throw erro("Os pesos não podem ser negativos.");
    if (Math.abs(W.preco + W.prazo + W.cred + W.qual - 100) > 0.01) throw erro(`Os pesos ${k === "urg" ? "do modo Urgente" : "normais"} têm de somar 100.`);
    if (JSON.stringify(W) !== JSON.stringify(c[k])) t.push(`Pesos ${k === "urg" ? "(Urgente)" : "(Normal)"}: preço ${W.preco} · prazo ${W.prazo} · crédito ${W.cred} · qualidade ${W.qual}`);
    novo[k] = W;
  }
  if (mud.taxaMes != null) {
    if (N(mud.taxaMes) < 0 || N(mud.taxaMes) > 20) throw erro("O custo financeiro do crédito tem de estar entre 0 e 20 % ao mês.");
    if (N(mud.taxaMes) !== c.taxaMes) t.push(`Custo do crédito: ${N(mud.taxaMes)} % ao mês`);
    novo.taxaMes = N(mud.taxaMes);
  }
  if (mud.iva != null) {
    if (N(mud.iva) < 0 || N(mud.iva) > 100) throw erro("IVA inválido.");
    if (N(mud.iva) !== c.iva) t.push(`IVA das notas de encomenda: ${N(mud.iva)} %`);
    novo.iva = N(mud.iva);
  }
  if (t.length) novo.hist = [...c.hist, { d: new Date().toISOString(), por: por || "", t: t.join(" · ") }].slice(-300);
  return novo;
}

/** Próximo número CP-AAAA-NNNN a partir dos números do ano. */
function proximoNumero(numeros, ano) {
  const re = new RegExp(`^CP-${ano}-(\\d+)$`);
  const m = (numeros || []).reduce((acc, n) => {
    const k = re.exec(n || "");
    return k ? Math.max(acc, Number(k[1])) : acc;
  }, 0);
  return `CP-${ano}-${String(m + 1).padStart(4, "0")}`;
}

/** Valida o pedido (criar / alterar na fase Pedido). Devolve os campos limpos. */
function validarPedido(b) {
  const area = String(b?.area || "OBRA");
  if (!AREAS.some(([k]) => k === area)) throw erro("Escolha para onde é o pedido: obra, frota, oficina ou sede.");
  if (area === "OBRA" && !b.projectId) throw erro("Escolha a obra.");
  if ((area === "FROTA" || area === "OFICINA") && !String(b.vehicle || "").trim()) throw erro("Indique a viatura ou o equipamento.");
  const items = (Array.isArray(b.items) ? b.items : [])
    .map((i) => ({ desc: String(i.desc || "").trim(), un: String(i.un || "UN").trim() || "UN", q: N(i.q), obs: String(i.obs || "").trim() || null, productId: i.productId || null }))
    .filter((i) => i.desc);
  if (!items.length) throw erro("Indique pelo menos um artigo.");
  if (items.some((i) => !(i.q > 0))) throw erro("Indique a quantidade de cada artigo.");
  const neededBy = b.neededBy && /^\d{4}-\d{2}-\d{2}/.test(String(b.neededBy)) ? new Date(`${String(b.neededBy).slice(0, 10)}T12:00:00Z`) : null;
  return {
    title: String(b.title || "").trim() || items[0].desc,
    area,
    projectId: area === "OBRA" ? b.projectId : null,
    vehicle: area === "FROTA" || area === "OFICINA" ? String(b.vehicle).trim() : null,
    urgent: Boolean(b.urgent),
    neededBy,
    justification: String(b.justification || "").trim() || null,
    items,
  };
}

/** As mudanças de fase permitidas por ação (as que esta fase do sistema já faz). */
const TRANSICOES = {
  cotar: { de: ["PEDIDO"], para: "EM_COTACAO" },
  cancelar: { de: ["PEDIDO", "EM_COTACAO", "POR_APROVAR"], para: "CANCELADO" },
  entrega: { de: ["ENCOMENDADO"], para: "EM_ENTREGA" },
  entregue: { de: ["ENCOMENDADO", "EM_ENTREGA"], para: "ENTREGUE" },
};
function transicao(fase, acao) {
  const t = TRANSICOES[acao];
  if (!t) throw erro("Ação desconhecida.");
  if (!t.de.includes(fase)) throw erro(`Não se pode «${acao}» um pedido na fase ${FASES.find(([k]) => k === fase)?.[1] || fase}.`);
  return t.para;
}

const dia = (d) => (d ? new Date(d).toISOString().slice(0, 10) : "");
const ATIVAS = ["PEDIDO", "EM_COTACAO", "POR_APROVAR", "ENCOMENDADO", "EM_ENTREGA"];

/** A última mensagem é do requisitante e ainda não teve resposta das Compras? */
const mensagemPorResponder = (p) => {
  const c = Array.isArray(p.chat) ? p.chat : [];
  const u = c[c.length - 1];
  return Boolean(u && u.lado === "req" && p.phase !== "CANCELADO");
};

/**
 * Alertas do Painel de Compras. `pedidos` com { phase, neededBy, chat, updatedAt, respostas }.
 * Devolve as contagens e as listas de ids.
 */
function alertas(pedidos, hoje) {
  const A = (pedidos || []).filter((p) => ATIVAS.includes(p.phase));
  const ids = (f) => A.filter(f).map((p) => p.id);
  const parado = (p, dias) => (new Date(`${hoje}T12:00:00Z`) - new Date(p.updatedAt)) / 86400000 > dias;
  return {
    novos: ids((p) => p.phase === "PEDIDO"),
    mensagens: ids(mensagemPorResponder),
    respostas: ids((p) => p.phase === "EM_COTACAO" && N(p.respostas) > 0),
    semResposta: ids((p) => p.phase === "EM_COTACAO" && !N(p.respostas) && parado(p, 3)),
    aprovacaoParada: ids((p) => p.phase === "POR_APROVAR" && parado(p, 2)),
    encomendados: ids((p) => p.phase === "ENCOMENDADO" || p.phase === "EM_ENTREGA"),
    atrasados: ids((p) => p.neededBy && dia(p.neededBy) < hoje),
  };
}

module.exports = { FASES, AREAS, APROVADORES, CONFIG_KEY, CONFIG_PADRAO, ATIVAS, config, escalao, alterarConfig, proximoNumero, validarPedido, transicao, mensagemPorResponder, alertas };
