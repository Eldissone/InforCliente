import { initFinancePage, renderFinancePlaceholder } from "./financePage.js";

/**
 * Páginas da área Compras e Stock (o `NAV_COMP` do protótipo) que a app ainda
 * não tinha. Usam a mesma casca das páginas do Financeiro (cabeçalho com o
 * código do ecrã, `#financeRoot`), com a guarda de Stock / Logística — e o
 * Financeiro também entra, porque C5 e C6 são dele tanto quanto das Compras.
 */
const GUARDS = [
  ["stock", "view"],
  ["logistica", "view"],
  ["financeiro", "view"],
];

const PAGES = {
  painel: {
    code: "C0",
    kicker: "Compras",
    title: "Painel de Compras",
    subtitle: "Ponto de situação dos pedidos: o que chegou, o que está em cotação, à espera de aprovação ou encomendado — e as mensagens.",
    module: "pedidosCompra.js",
    vista: "painel",
    guards: [["stock", "view"], ["logistica", "view"], ["obras", "view"], ["financeiro", "view"], ["frota", "view"], ["rh", "view"]],
  },
  pedidos: {
    code: "C1",
    kicker: "Compras",
    title: "Pedidos de Compra",
    subtitle: "A porta de entrada de todas as compras — obras, frota, oficina e sede. Cada pedido com as fases, a conversa e o histórico.",
    module: "pedidosCompra.js",
    vista: "lista",
    guards: [["stock", "view"], ["logistica", "view"], ["obras", "view"], ["financeiro", "view"], ["frota", "view"], ["rh", "view"]],
  },
  configuracoes: {
    code: "C9",
    kicker: "Compras",
    title: "Configurações de Compras",
    subtitle: "Escalões de aprovação, pesos do mapa comparativo, custo do crédito e IVA das notas de encomenda.",
    module: "configuracoesCompras.js",
  },
  "mapas-comparativos": {
    code: "C2",
    kicker: "Compras",
    title: "Mapas Comparativos",
    subtitle: "Para cada necessidade com cotações, as propostas dos fornecedores lado a lado: a mais barata e a escolhida.",
    module: "mapasComparativos.js",
  },
  "base-precos": {
    code: "C3",
    kicker: "Compras",
    title: "Base de Preços",
    subtitle: "Preços de compra da empresa: tabelas dos fornecedores e preços das cotações adjudicadas.",
    module: "basePrecos.js",
  },
  compromissos: {
    code: "C5",
    kicker: "Compras · Encomendas",
    title: "Compromissos Pendentes",
    subtitle: "Compras já assumidas que ainda não são uma dívida documentada. Contam para a tesouraria futura.",
    module: "compromissos.js",
  },
  "conta-corrente-fornecedores": {
    code: "P5",
    kicker: "Financeiro · Contas a Pagar",
    title: "Conta Corrente de Fornecedores",
    subtitle: "Quanto devemos a cada fornecedor e há quanto tempo (antiguidade pelo vencimento).",
    module: "contaCorrenteFornecedores.js",
  },
  armazens: {
    code: "S0",
    kicker: "Stock",
    title: "Armazéns",
    subtitle: "Cada armazém com o valor em stock, os artigos e os movimentos do mês.",
    module: "armazens.js",
  },
  "stock-armazem": {
    code: "S3",
    kicker: "Stock",
    title: "Stock por Armazém",
    subtitle: "O que está em cada armazém, ao custo médio. O stock não é custo: o custo nasce na saída.",
    module: "stockArmazem.js",
  },
  ferramentas: {
    code: "S5",
    kicker: "Stock",
    title: "Ferramentas e Equipamentos",
    subtitle: "Cada unidade: onde está, quem a tem, transferências, avarias e baixas com o motivo.",
    module: "ferramentas.js",
    guards: [["ferramentas", "view"], ["stock", "view"], ["logistica", "view"]],
  },
  rececoes: {
    code: "S2",
    kicker: "Stock",
    title: "Receções — Entradas por Confirmar",
    subtitle: "Compras pagas de produtos que entram em stock: confirme o que chegou e o armazém.",
    module: "rececoes.js",
  },
  "movimentos-armazem": {
    code: "S4",
    kicker: "Stock",
    title: "Movimentos de Armazém",
    subtitle: "Entradas, saídas, transferências e acertos de todos os armazéns.",
    module: "movimentosArmazem.js",
  },
};

(async () => {
  const key = document.body.dataset.comprasPage;
  const meta = PAGES[key];
  if (!meta) {
    console.warn("Página de Compras e Stock desconhecida:", key);
    return;
  }
  const ok = await initFinancePage({ ...meta, guards: meta.guards || GUARDS });
  if (!ok) return;
  try {
    const mod = await import(`./compras/${meta.module}`);
    await mod.render?.(meta);
  } catch (err) {
    console.error("Falha ao carregar o módulo de Compras e Stock:", err);
    renderFinancePlaceholder("financeRoot", meta.title, []);
  }
})();
