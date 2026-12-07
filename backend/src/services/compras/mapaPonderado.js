/**
 * Plano v746 Fase C · parte 2 (protótipo v669): mapa comparativo com pesos, escolha e aprovação
 * por escalões, notas de encomenda.
 *
 * Decisão da direção (2026-12-06): **duas aprovações** — a aprovação da compra (escalões, aqui) e a
 * do pagamento (Matriz de Aprovação, na requisição de pagamento) ficam separadas.
 *
 * Pontuação de cada proposta, por artigo (0–1, ponderada pelos pesos Normal ou Urgente):
 *   preço     = menor preço / este preço;
 *   prazo     = (menor prazo + 1) / (este prazo + 1)  (sem prazo indicado: 0,5);
 *   crédito   = dias de crédito / maior n.º de dias (sem crédito em nenhuma: 1);
 *   qualidade = 0,9 (o sistema ainda não avalia a qualidade do fornecedor).
 * Preço efetivo = preço ÷ (1 + taxa ao mês)^(dias de crédito / 30).
 *
 * Aprovação: as Compras submetem o mapa (conta como a aprovação delas); segue-se sempre a
 * validação do mapa (Obras / Coordenação / Dir. Produção); a Direção só entra nos escalões em
 * que está marcada.
 */

const PC = require("./processoCompra");

const N = (v) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};
const r2 = (v) => Math.round(N(v) * 100) / 100;
const CANAIS = ["email", "telefone", "presencial", "whatsapp", "portal"];
const erro = (m) => Object.assign(new Error(m), { status: 400 });

/**
 * O mapa. `needs` = [{ id, description, unit, quantity, quotes: [{ id, supplierId, supplierName,
 * unitPrice, creditDays, deliveryDays, channel, written }] }]. Devolve { linhas, fornecedores, pesos }.
 */
function mapa(needs, cfgValor, urgente) {
  const cfg = PC.config(cfgValor);
  const W = urgente ? cfg.urg : cfg.pesos;
  const soma = W.preco + W.prazo + W.cred + W.qual || 100;
  const tm = cfg.taxaMes / 100;
  const linhas = (needs || []).map((n) => {
    const Q = (n.quotes || []).filter((q) => N(q.unitPrice) > 0);
    const qtd = N(n.quantity) || 1;
    if (!Q.length) return { need: n, propostas: [], recomendada: null };
    const minP = Math.min(...Q.map((q) => N(q.unitPrice)));
    const prazos = Q.map((q) => q.deliveryDays).filter((v) => v != null && v !== "");
    const minZ = prazos.length ? Math.min(...prazos.map(N)) : null;
    const maxD = Math.max(0, ...Q.map((q) => N(q.creditDays)));
    const propostas = Q.map((q) => {
      const sP = minP / N(q.unitPrice);
      const sZ = q.deliveryDays == null || q.deliveryDays === "" ? 0.5 : (N(minZ) + 1) / (N(q.deliveryDays) + 1);
      const sC = maxD ? N(q.creditDays) / maxD : 1;
      const sQ = 0.9;
      const t = (W.preco * sP + W.prazo * sZ + W.cred * sC + W.qual * sQ) / soma;
      return { ...q, total: r2(N(q.unitPrice) * qtd), efetivo: r2(N(q.unitPrice) / Math.pow(1 + tm, N(q.creditDays) / 30)), sP, sZ, sC, sQ, pontos: Math.round(t * 100) };
    });
    const recomendada = propostas.reduce((a, b) => (b.pontos > a.pontos || (b.pontos === a.pontos && b.total < a.total) ? b : a), propostas[0]);
    return { need: n, propostas, recomendada: recomendada.id };
  });
  const forn = new Map();
  linhas.forEach((l) => l.propostas.forEach((p) => forn.set(p.supplierId, { id: p.supplierId, nome: p.supplierName || "Fornecedor" })));
  return { linhas, fornecedores: [...forn.values()], pesos: W, urgente: Boolean(urgente), taxaMes: cfg.taxaMes };
}

/** Os passos de aprovação de um valor (sem IVA): Compras, validação do mapa e, se o escalão pedir, a Direção. */
function passos(total, cfgValor) {
  const E = PC.escalao(total, cfgValor);
  return ["comp", "val", ...(E.ap.includes("dir") ? ["dir"] : [])];
}

/** O próximo passo por aprovar (ou null quando está tudo aprovado). */
function proximo(total, aprovacoes, cfgValor) {
  const A = aprovacoes || {};
  return passos(total, cfgValor).find((k) => !A[k]) || null;
}

/**
 * Valida a escolha das Compras e monta-a: { grupos (um por fornecedor), total, escalao, justMin, just }.
 * `adj` = { needId: quoteId }, `just` = { needId: texto } (quando não é a recomendada), `justMin` (abaixo do mínimo de cotações).
 */
function escolher(M, { adj = {}, just = {}, justMin = "" } = {}, cfgValor) {
  const G = new Map();
  const justificacoes = [];
  let algum = false;
  for (const l of M.linhas) {
    const qid = adj[l.need.id];
    if (!qid) continue;
    const p = l.propostas.find((x) => x.id === qid);
    if (!p) throw erro(`«${l.need.description}»: a proposta escolhida não existe.`);
    algum = true;
    if (l.recomendada && l.recomendada !== qid) {
      const j = String(just[l.need.id] || "").trim();
      if (!j) throw erro(`«${l.need.description}»: o fornecedor escolhido não é o recomendado — escreva a justificação.`);
      justificacoes.push({ needId: l.need.id, desc: l.need.description, t: j });
    }
    const g = G.get(p.supplierId) || { supplierId: p.supplierId, forn: p.supplierName || "Fornecedor", creditDays: 0, deliveryDays: null, linhas: [], total: 0 };
    g.linhas.push({ needId: l.need.id, quoteId: p.id, desc: l.need.description, un: l.need.unit || "UN", q: N(l.need.quantity) || 1, pu: N(p.unitPrice), total: p.total });
    g.total = r2(g.total + p.total);
    g.creditDays = Math.max(g.creditDays, N(p.creditDays));
    if (p.deliveryDays != null && p.deliveryDays !== "") g.deliveryDays = Math.max(N(g.deliveryDays), N(p.deliveryDays));
    G.set(p.supplierId, g);
  }
  if (!algum) throw erro("Escolha o fornecedor de pelo menos um artigo.");
  const grupos = [...G.values()];
  const total = r2(grupos.reduce((s, g) => s + g.total, 0));
  const E = PC.escalao(total, cfgValor);
  const nForn = M.fornecedores.length;
  if (nForn < N(E.min) && !String(justMin || "").trim()) throw erro(`Para ${total.toFixed(2)} são precisas ${E.min} cotações e há ${nForn}: escreva a justificação para avançar assim.`);
  const cfg = PC.config(cfgValor);
  const limite1 = N(cfg.esc[0]?.ate);
  const semEscrito = grupos.filter((g) => g.linhas.some((x) => {
    const p = M.linhas.find((l) => l.need.id === x.needId)?.propostas.find((q) => q.id === x.quoteId);
    return p && p.channel === "telefone" && !p.written;
  }));
  if (semEscrito.length && total > limite1) throw erro(`Há preços dados por telefone sem confirmação escrita (${semEscrito.map((g) => g.forn).join(", ")}): registe a confirmação antes de pedir a aprovação.`);
  return { grupos, total, escalao: E.i + 1, minCotacoes: N(E.min), cotacoes: nForn, justMin: nForn < N(E.min) ? String(justMin).trim() : null, just: justificacoes };
}

/** Próximo número NE-AAAA-NNNN, a partir das notas de encomenda já emitidas. */
function proximaNE(existentes, ano, n = 1) {
  const re = new RegExp(`^NE-${ano}-(\\d+)$`);
  const m = (existentes || []).reduce((acc, x) => {
    const k = re.exec(x || "");
    return k ? Math.max(acc, Number(k[1])) : acc;
  }, 0);
  return Array.from({ length: n }, (_, i) => `NE-${ano}-${String(m + 1 + i).padStart(4, "0")}`);
}

module.exports = { CANAIS, mapa, passos, proximo, escolher, proximaNE };
