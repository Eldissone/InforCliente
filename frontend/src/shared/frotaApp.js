import { initFinancePage, renderFinancePlaceholder } from "./financePage.js";

/**
 * Páginas da área Frota (o `NAV_FROTA` do protótipo). Mesma casca das páginas
 * de Compras e do Financeiro (`#financePageHeader`, `#financeRoot`), com a
 * guarda `frota:view`. Cada página é uma vista do módulo `frota/frota.js`.
 */
const PAGES = {
  painel: { code: "", title: "Painel de Gestão da Frota", subtitle: "Quanto custa a frota, mês a mês, e o volume da operação — para a gestão, sem mexer no dia a dia." },
  alertas: { code: "V2", title: "Alertas da Frota", subtitle: "Tudo o que precisa de atenção: seguros, documentos, manutenção, cartas de condução, ocorrências e abastecimentos anómalos." },
  viatura: { code: "", title: "Viatura", subtitle: "Tudo o que diz respeito a esta viatura: painel, novos registos, histórico e ficha." },
  viaturas: { code: "", title: "Viaturas e Equipamentos", subtitle: "Clique numa viatura para ver tudo o que lhe diz respeito: painel, abastecimentos, manutenções, ocorrências, documentos, custos, fotografias e motoristas." },
  motoristas: { code: "V4", title: "Motoristas", subtitle: "Condutores e operadores, com fotografia. A carta fica a laranja 60 dias antes de caducar." },
  abastecimentos: { code: "V5", title: "Abastecimentos", subtitle: "Combustível por viatura, com o percurso, o consumo e as anomalias (km abaixo do anterior, consumo fora da referência)." },
  manutencoes: { code: "V6", title: "Manutenções e Reparações", subtitle: "Intervenções nas viaturas: preventivas, correctivas e reparações, com o custo." },
  planos: { code: "V7", title: "Planos Preventivos", subtitle: "Os planos de manutenção de cada viatura, por km / horas ou por meses, e quando vence o próximo." },
  ocorrencias: { code: "V8", title: "Ocorrências e Acidentes", subtitle: "Avarias, acidentes, multas e outras ocorrências, do registo ao fecho." },
  documentos: { code: "V9", title: "Documentos", subtitle: "Livrete, inspecção, taxa de circulação e outros documentos de cada viatura, com a validade." },
  historico: { code: "V3B", title: "Histórico por Viatura", subtitle: "Todo o percurso de cada viatura na empresa num só ecrã: gastos, abastecimentos e consumos, manutenções, componentes substituídos, ocorrências e avarias, pneus, documentos e seguros." },
  relatorios: { code: "V14", title: "Relatórios da Frota", subtitle: "Custos do período comparados com o período anterior de igual duração, acumulado do ano e custo por km; combustível por motorista e ocorrências por tipo." },
  pecas: { code: "V12", title: "Peças e Stock", subtitle: "As peças e os materiais do Armazém da Frota. As peças usadas nas manutenções saem do stock ao custo médio; se a manutenção deixar de as usar, voltam ao armazém." },
  pneus: { code: "V11", title: "Pneus", subtitle: "Instalação e desgaste de cada pneu, e a posição no esquema dos eixos da viatura. Montar um pneu numa posição ocupada tira o que lá estava (ou troca as posições, numa rotação)." },
  seguros: { code: "V10", title: "Seguros", subtitle: "Apólices de seguro da frota. As que expiram nos próximos 30 dias ficam a laranja; as expiradas a vermelho." },
  configuracoes: { code: "", title: "Configurações da Frota", subtitle: "Tudo o que é preciso criar e registar para a frota funcionar: motoristas, seguros, planos preventivos, tipologias, documentos, oficinas e responsáveis." },
  "conciliar-combustivel": { code: "", title: "Abastecimentos por Conciliar", subtitle: "À esquerda o que o motorista registou (litros, valor, km); à direita o pagamento de combustível feito pelo Financeiro. Conciliar passa o abastecimento de provisório a definitivo. O Financeiro não é alterado.", module: "./frota/conciliarCombustivel.js" },
  baremes: { code: "", title: "Baremes da Frota", subtitle: "O custo de cada viatura por dia (ou por hora), calculado pelos custos reais, ao lado do barem em vigor. Revisão a cada 6 meses; alerta quando varia mais de 10 %.", module: "./frota/baremes.js" },
  custos: { code: "V13", title: "Custos por Viatura", subtitle: "Quanto custa cada viatura: combustível, manutenção, ocorrências e documentos." },
  // Oficina (protótipo v667): ordens de trabalho
  oficina: { oficina: true, title: "Oficina", subtitle: "Calendário da oficina: pedidos da frota por aceitar, trabalhos marcados e viaturas na oficina. Arraste um cartão para reagendar." },
  ordens: { oficina: true, title: "Ordens de Trabalho", subtitle: "Todas as ordens da oficina, com o ponto de situação." },
  material: { oficina: true, title: "Material da Oficina", subtitle: "Material entregue pela empresa para cada ordem de trabalho: o que já chegou, o que foi aplicado e o que falta." },
  indicadores: { oficina: true, title: "Indicadores da Oficina", subtitle: "Horas por técnico, tempo de reparação e trabalhos no prazo." },
};

(async () => {
  const vista = document.body.dataset.frotaPage;
  const meta = PAGES[vista];
  if (!meta) {
    console.warn("Página da Frota desconhecida:", vista);
    return;
  }
  // A Oficina abre com `oficina:view` (perfil da oficina) ou `frota:view` (quem gere a frota).
  const guards = meta.oficina ? [["oficina", "view"], ["frota", "view"]] : [["frota", "view"]];
  const ok = await initFinancePage({ ...meta, kicker: "Frota", guards });
  if (!ok) return;
  try {
    const mod = await import(meta.module || (meta.oficina ? "./frota/oficina.js" : "./frota/frota.js"));
    await mod.render({ ...meta, vista });
  } catch (err) {
    console.error("Falha ao carregar o módulo da Frota:", err);
    renderFinancePlaceholder("financeRoot", meta.title, []);
  }
})();
