import { getSessionUser } from "../services/auth.js";
import { canAccessMenuEntry, canPermSpec, getCachedPermissionMap } from "./permissions.js";
// Plano v746 (secção 5): ordenar as tabelas ao clicar no cabeçalho, em todas as páginas
import "./tabelaOrdenar.js";

const LOGISTICS_SELECTOR = "[data-nav-logistics], [data-nav-logistica]";

export const FOOTER_GESTAO_ENTRY = {
  type: "link",
  label: "Gestão",
  icon: "settings",
  selector: "[data-nav-users]",
  href: "/Users",
  navPerm: "navlinks:nav_users",
  perm: "sistema:view|permissoes:view|permissoes:manage_permissions|configuracoes:view",
};

/** Ordem do menu principal. Cada grupo e item declara `navPerm` e/ou `perm` para montagem dinâmica conforme perfil/utilizador. */
export const APP_MENU = [
  {
    type: "link",
    label: "Dashboard",
    icon: "home",
    selector: "[data-nav-dashboard]",
    href: "/Dashboard",
    navPerm: "navlinks:nav_dashboard",
    perm: "dashboard:view",
  },
  {
    type: "group",
    label: "Registos",
    icon: "folder_open",
    navPerm: "navlinks:nav_registos",
    autoBadge: true,
    children: [
      { label: "Contactos", icon: "contacts", href: "/registos/contactos", perm: "cadastros:view" },
      { label: "Obras", icon: "apartment", href: "/registos/obras", perm: "obras:create" },
      {
        label: "Terceiros",
        icon: "groups",
        autoBadge: true,
        children: [
          { label: "Terceiros", icon: "groups", href: "/registos/terceiros/lista", perm: "fornecedores:view|clientes:view" },
          { label: "Novo Terceiro", icon: "person_add", href: "/registos/terceiros", perm: "fornecedores:view|clientes:create|fornecedores:create" },
          { label: "Setores", icon: "account_tree", href: "/registos/terceiros/setores", perm: "cadastros:view" },
          {
            label: "Clientes",
            icon: "business",
            selector: "[data-nav-clientes]",
            href: "/Clientes/clienteLista",
            navPerm: "navlinks:nav_clientes",
            perm: "clientes:view",
          },
        ],
      },
      // Abre o formulário Novo Produto / Serviço (a lista fica em Compras › Produtos e Serviços)
      { label: "Produtos e Serviços", icon: "inventory_2", href: "/registos/produtos", perm: "materiais:view" },
      { label: "Categorias de Produtos e Serviços", icon: "category", href: "/registos/categorias-produtos", perm: "materiais:view" },
      { label: "Equipamentos, Maquinarias e Viaturas", icon: "agriculture", href: "/registos/equipamentos", perm: "ferramentas:view" },
      { label: "Pessoal", icon: "badge", href: "/registos/pessoal", perm: "cadastros:view" },
      { label: "Folha de Ponto", icon: "schedule", href: "/registos/folha-ponto", perm: "cadastros:view" },
    ],
  },
  {
    type: "group",
    label: "Comercial",
    icon: "handshake",
    navPerm: "navlinks:nav_comercial",
    children: [
      {
        label: "Orçamentos",
        icon: "calculate",
        selector: "[data-nav-comercial]",
        href: "/comercial/orcamentos",
        perm: "comercial:tab_orcamentos",
      },
      { code: "18", label: "Folha de Despacho", icon: "fact_check", href: "/comercial/despacho", perm: "comercial:tab_despacho" },
      { code: "19", label: "Propostas", icon: "forward_to_inbox", href: "/comercial/propostas", perm: "comercial:tab_propostas" },
      { code: "C0", label: "Necessidades em orçamento", icon: "shopping_basket", href: "/comercial/necessidades", perm: "comercial:tab_orcamentos" },
      {
        label: "Base",
        icon: "dataset",
        children: [
          { code: "14", label: "Baremes", icon: "price_change", href: "/comercial/base/baremes", perm: "comercial:tab_baremes" },
          { code: "16", label: "Parâmetros", icon: "tune", href: "/comercial/base/parametros", perm: "comercial:tab_parametros" },
          { code: "F1", label: "Funcionários", icon: "engineering", href: "/comercial/base/funcionarios", perm: "comercial:tab_funcionarios" },
        ],
      },
    ],
  },
  {
    type: "group",
    label: "Obras",
    icon: "construction",
    navPerm: "navlinks:nav_obras",
    children: [
      { label: "Listagem", icon: "list", selector: "[data-nav-obras]", href: "/Projectos/ProjectGeral", perm: "obras:view" },
    ],
  },
  {
    type: "group",
    label: "Compras e Stock",
    icon: "shopping_cart",
    navPerm: "navlinks:nav_logistica|navlinks:nav_cotacao|navlinks:nav_centros_gerais",
    children: [
      {
        // Protótipo v669: Pedidos · Cotações e Mapas · Encomendas · Receções · Fornecedores · Produtos e Serviços · Base de Preços
        label: "Compras",
        icon: "shopping_cart",
        children: [
          // Plano v746 Fase C: o Pedido de Compra é a porta de entrada de todas as compras
          { label: "Painel de Compras", icon: "dashboard", href: "/compras/painel", perm: "stock:view|logistica:view|obras:view|financeiro:view|frota:view|rh:view" },
          { label: "Pedidos de Compra", icon: "move_to_inbox", href: "/compras/pedidos", perm: "stock:view|logistica:view|obras:view|financeiro:view|frota:view|rh:view" },
          {
            label: "Cotações",
            icon: "request_quote",
            selector: "[data-nav-cotacao]",
            code: "C1",
            href: "/Projectos/Cotacao",
            navPerm: "navlinks:nav_cotacao",
            perm: "obras:view|stock:view|logistica:view",
          },
          {
            label: "Mapas Comparativos",
            icon: "compare",
            code: "C2",
            href: "/compras/mapas-comparativos",
            navPerm: "navlinks:nav_logistica|navlinks:nav_cotacao",
            perm: "stock:view|logistica:view|financeiro:view",
          },
          {
            label: "Encomendas",
            icon: "receipt_long",
            code: "C5",
            href: "/compras/compromissos",
            navPerm: "navlinks:nav_logistica|navlinks:nav_cotacao",
            perm: "stock:view|logistica:view|financeiro:view",
          },
          // Plano v746 Fase D: Receções — as compras pagas que entram em stock
          { code: "S2", label: "Receções", icon: "local_shipping", href: "/compras/rececoes", perm: "stock:view|logistica:view|financeiro:view" },
          {
            label: "Fornecedores",
            icon: "storefront",
            code: "C4",
            href: "/fornecedores",
            navPerm: "navlinks:nav_logistica|navlinks:nav_cotacao|navlinks:nav_financeiro",
            perm: "fornecedores:view|stock:view|financeiro:view",
          },
          {
            label: "Produtos e Serviços",
            icon: "sell",
            href: "/produtos",
            navPerm: "navlinks:nav_logistica|navlinks:nav_cotacao",
            perm: "materiais:view",
          },
          {
            label: "Base de Preços",
            icon: "price_change",
            code: "C3",
            href: "/compras/base-precos",
            navPerm: "navlinks:nav_logistica|navlinks:nav_cotacao",
            perm: "stock:view|logistica:view|financeiro:view",
          },
          { label: "Configurações de Compras", icon: "tune", href: "/compras/configuracoes", perm: "stock:view|logistica:view|financeiro:view" },
        ],
      },
      {
        // Protótipo v669/v671: Stock por Armazém · Movimentos · Requisições Internas · Ferramentas e Equipamentos · Configurar Armazéns
        label: "Stock",
        icon: "warehouse",
        navPerm: "navlinks:nav_logistica",
        children: [
             {
            label: "Pedidos de Obra",
            icon: "inbox",
            selector: LOGISTICS_SELECTOR,
            href: "/Stock",
            navPerm: "navlinks:nav_logistica",
            perm: "stock:view|logistica:view|obras:tab_stock_requests",
          },
          // Protótipo v746: 🏬 Armazéns (cartões por armazém) primeiro
          { label: "Armazéns", icon: "warehouse", href: "/compras/armazens", perm: "stock:view" },
          { code: "S3", label: "Stock por Armazém", icon: "inventory", href: "/compras/stock-armazem", perm: "stock:view" },
          { code: "S4", label: "Movimentos", icon: "sync_alt", href: "/compras/movimentos-armazem", perm: "stock:view" },
          { code: "S1", label: "Requisições Internas", icon: "assignment_add", href: "/requisicoes", perm: "obras:view|stock:view" },
          { code: "S5", label: "Ferramentas e Equipamentos", icon: "handyman", href: "/compras/ferramentas", perm: "ferramentas:view|ferramentas:tab_tools|stock:view" },
          { code: "S6", label: "Configurar Armazéns", icon: "settings", href: "/registos/armazens", perm: "stock:tab_warehouses|stock:view" },
        ],
      },
      // Protótipo: «AU Autorizações» no fim do menu de todas as áreas
      { code: "AU", label: "Autorizações", icon: "approval", href: "/Financeiro/autorizacoes", perm: "financeiro:view|pedidosExtras:approve" },
    ],
  },
  {
    type: "group",
    label: "Financeiro",
    icon: "account_balance",
    navPerm: "navlinks:nav_financeiro|navlinks:nav_centros_gerais",
    children: [
      {
        label: "Painel",
        icon: "insights",
        navPerm: "navlinks:nav_financeiro",
        children: [
          { code: "F0", label: "Painel Financeiro", icon: "insights", href: "/Financeiro/overview", perm: "financeiro:view" },
          { code: "F1", label: "Calendário Financeiro", icon: "calendar_month", href: "/Financeiro/calendario?ver=tudo", perm: "financeiro:view" },
          { code: "F2", label: "Mapa de Fluxos", icon: "table_chart", href: "/Financeiro/mapa-fluxos", perm: "financeiro:view" },
          { code: "F3", label: "Previsto × Realizado", icon: "query_stats", href: "/Financeiro/controlo", perm: "financeiro:view" },
        ],
      },
      {
        label: "Contas a Pagar",
        icon: "north_east",
        children: [
          {
            label: "Centro de Pagamentos",
            icon: "account_balance",
            code: "P1",
            href: "/Financeiro/centro-pagamentos",
            navPerm: "navlinks:nav_financeiro|navlinks:nav_centros_gerais",
            perm: "financeiro:view|pedidosExtras:view",
          },
          // Protótipo v699: P1 Centro · P2 Plano de Pagamentos · P3 Conta Corrente · P3 Encontro de Contas · P4 Obrigações · P5 Calendário · P6 DSC
          { label: "Plano de Pagamentos", icon: "checklist", href: "/Financeiro/plano-pagamentos", navPerm: "navlinks:nav_financeiro", perm: "financeiro:view" },
          {
            label: "Conta Corrente de Fornecedores",
            icon: "account_box",
            href: "/compras/conta-corrente-fornecedores",
            navPerm: "navlinks:nav_financeiro|navlinks:nav_logistica",
            perm: "financeiro:view|fornecedores:view|stock:view",
          },
          { label: "Encontro de Contas", icon: "sync_alt", href: "/Financeiro/encontro-contas", navPerm: "navlinks:nav_financeiro", perm: "financeiro:view" },
          { label: "Mapa de Obrigações", icon: "table_chart", href: "/Financeiro/mapa-obrigacoes", navPerm: "navlinks:nav_financeiro", perm: "financeiro:view" },
          { code: "P2", label: "Calendário de Pagamentos", icon: "event", href: "/Financeiro/calendario?ver=pagar", navPerm: "navlinks:nav_financeiro", perm: "financeiro:view" },
          { code: "P3", label: "Despesas sem Comprovante", icon: "receipt", href: "/Financeiro/despesas-sem-comprovativo", navPerm: "navlinks:nav_financeiro", perm: "financeiro:view" },
          { label: "Pagamentos a Fornecedor", icon: "north_east", href: "/Financeiro/tesouraria/pagamentos", navPerm: "navlinks:nav_financeiro", perm: "financeiro:view" },
        ],
      },
      {
        label: "Contas a Receber",
        icon: "south_west",
        navPerm: "navlinks:nav_financeiro",
        children: [
          { code: "R1", label: "Centro de Recebimentos", icon: "post_add", href: "/Financeiro/faturacao/registar", perm: "financeiro:view" },
          { code: "R2", label: "Calendário de Recebimentos", icon: "event_available", href: "/Financeiro/calendario?ver=receber", perm: "financeiro:view" },
          { code: "R3", label: "Autos de Medição", icon: "straighten", href: "/Financeiro/autos-medicao", perm: "financeiro:view" },
          { code: "R4", label: "Conta Corrente de Clientes", icon: "account_box", href: "/Financeiro/conta-corrente", perm: "financeiro:view" },
        ],
      },
      {
        label: "Tesouraria",
        icon: "account_balance_wallet",
        navPerm: "navlinks:nav_financeiro",
        children: [
          // Protótipo v746: T1 Extratos · T2 Conciliação · T3 Contas e Cartões · T4 Fundo de Maneio · T5 Fluxo de Caixa.
          // Contas e Saldos e Alocação de Cartões passaram a separadores de Contas e Cartões;
          // Previsão de Tesouraria e Mapa de Fluxo de Caixa, a vistas do Fluxo de Caixa.
          { code: "T1", label: "Extratos Bancários", icon: "receipt_long", href: "/Financeiro/tesouraria/extratos", perm: "financeiro:view" },
          { code: "T2", label: "Conciliação Bancária", icon: "rule", href: "/Financeiro/conciliacao", perm: "financeiro:view" },
          {
            label: "Contas e Cartões",
            icon: "credit_card",
            code: "T3",
            href: "/Financeiro/contas-cartoes",
            alsoActive: ["/Financeiro/contas-saldos", "/Financeiro/alocacao-cartoes"],
            perm: "financeiro:view|fundoManeio:view",
          },
          { code: "T4", label: "Fundo de Maneio", icon: "savings", href: "/Financeiro/fundo-maneio", perm: "financeiro:view|fundoManeio:view" },
          {
            label: "Fluxo de Caixa",
            icon: "stacked_line_chart",
            code: "T5",
            href: "/Financeiro/fluxo-caixa",
            alsoActive: ["/Financeiro/previsao-tesouraria"],
            perm: "financeiro:view",
          },
        ],
      },
      {
        label: "Análise de Custos",
        icon: "payments",
        navPerm: "navlinks:nav_financeiro",
        children: [
          { code: "A1", label: "Custos da Empresa", icon: "task_alt", href: "/Financeiro/custos/realizados", perm: "financeiro:view" },
        ],
      },
      {
        // Protótipo v699: Armazéns · S1 Stock por Armazém · S2 Movimentos · S3 Ferramentas e Equipamentos · S4 Imobilizado
        label: "Armazéns e Património",
        icon: "warehouse",
        navPerm: "navlinks:nav_financeiro",
        children: [
          { label: "Armazéns", icon: "warehouse", href: "/compras/armazens", perm: "stock:view|financeiro:view" },
          { code: "S1", label: "Stock por Armazém", icon: "inventory", href: "/compras/stock-armazem", perm: "stock:view|financeiro:view" },
          { code: "S2", label: "Movimentos de Armazém", icon: "sync_alt", href: "/compras/movimentos-armazem", perm: "stock:view|financeiro:view" },
          { code: "S3", label: "Ferramentas e Equipamentos", icon: "handyman", href: "/compras/ferramentas", perm: "ferramentas:view|ferramentas:tab_tools|stock:view" },
          { code: "S4", label: "Imobilizado", icon: "domain", href: "/Financeiro/imobilizado", navPerm: "navlinks:nav_financeiro", perm: "financeiro:view" },
        ],
      },
      {
        label: "Controlo de Obras",
        icon: "engineering",
        navPerm: "navlinks:nav_financeiro",
        children: [
          { code: "O1", label: "Resumo das Obras", icon: "dashboard", href: "/Financeiro/obras-resumo", perm: "financeiro:view" },
          { code: "O2", label: "Custos por Obra", icon: "price_check", href: "/Financeiro/obras-custos", perm: "financeiro:view" },
          { code: "O3", label: "Tesouraria da Obra", icon: "savings", href: "/Financeiro/obra-tesouraria", perm: "financeiro:view" },
          { code: "O4", label: "Previsões por Obra", icon: "trending_up", href: "/Financeiro/obra-previsoes", perm: "financeiro:view" },
          { code: "O5", label: "Áreas de Negócio", icon: "donut_small", href: "/Financeiro/areas-negocio", perm: "financeiro:view" },
        ],
      },
      {
        label: "Impostos",
        icon: "gavel",
        navPerm: "navlinks:nav_financeiro",
        children: [
          { code: "G1", label: "Impostos", icon: "receipt_long", href: "/Financeiro/impostos", perm: "financeiro:view" },
          { code: "G2", label: "Planos de Pagamento (PPP)", icon: "event_repeat", href: "/Financeiro/impostos-planos", perm: "financeiro:view" },
          { code: "G3", label: "IVA e Retenções", icon: "percent", href: "/Financeiro/impostos-iva", perm: "financeiro:view" },
          { code: "G4", label: "Mapa Fiscal", icon: "calendar_view_month", href: "/Financeiro/mapa-fiscal", perm: "financeiro:view" },
        ],
      },
      {
        label: "Financiamentos",
        icon: "account_balance",
        navPerm: "navlinks:nav_financeiro",
        children: [
          { code: "E1", label: "Financiamentos Bancários", icon: "account_balance", href: "/Financeiro/financiamentos", perm: "financeiro:view" },
          { code: "E2", label: "Empréstimos Obtidos e Concedidos", icon: "swap_horiz", href: "/Financeiro/emprestimos", perm: "financeiro:view" },
          { code: "E3", label: "Garantias e Livranças", icon: "verified_user", href: "/Financeiro/garantias", perm: "financeiro:view" },
          { code: "E4", label: "Distribuição aos Sócios", icon: "groups", href: "/Financeiro/socios", perm: "financeiro:view" },
        ],
      },
      {
        // Protótipo: I1 Importações
        label: "Importações",
        icon: "flight_land",
        navPerm: "navlinks:nav_financeiro",
        children: [{ code: "I1", label: "Importações", icon: "local_shipping", href: "/Financeiro/importacoes", perm: "financeiro:view" }],
      },
      {
        // Protótipo v699: V1 Custos por Viatura
        label: "Frota",
        icon: "local_shipping",
        navPerm: "navlinks:nav_financeiro",
        children: [
          { code: "V1", label: "Custos por Viatura", icon: "price_check", href: "/frota/custos", perm: "frota:view" },
        ],
      },
      {
        // Protótipo: Documentação (D2 Transferências Internas, D3 Encargos Bancários — mensais)
        label: "Documentação",
        icon: "folder_copy",
        navPerm: "navlinks:nav_financeiro",
        children: [
          { code: "D1", label: "Gestão Documental (X-Soft)", icon: "outgoing_mail", href: "/Financeiro/gestao-documental", perm: "financeiro:view" },
          { code: "D2", label: "Transferências Internas", icon: "sync_alt", href: "/Financeiro/documentacao?ver=transferencias", perm: "financeiro:view" },
          { code: "D3", label: "Encargos Bancários", icon: "account_balance_wallet", href: "/Financeiro/documentacao?ver=encargos", perm: "financeiro:view" },
          { code: "D4", label: "Arquivo de Documentos", icon: "folder_open", href: "/Financeiro/arquivo-documentos", perm: "financeiro:view" },
        ],
      },
      {
        // Protótipo: AU1 Autorizações · AU2 Matriz de Aprovação
        label: "Autorizações",
        icon: "verified",
        navPerm: "navlinks:nav_financeiro",
        children: [
          { code: "AU1", label: "Autorizações", icon: "approval", href: "/Financeiro/autorizacoes", perm: "financeiro:view|pedidosExtras:approve" },
          { code: "AU2", label: "Matriz de Aprovação", icon: "account_tree", href: "/Financeiro/matriz-aprovacao", perm: "financeiro:view|pedidosExtras:approve" },
        ],
      },
      {
        label: "Registos",
        icon: "folder_open",
        navPerm: "navlinks:nav_financeiro|navlinks:nav_centros_gerais",
        autoBadge: true,
        children: [
          // Protótipo v699: RG1 Produtos · RG2 Categorias · RG3 Terceiros · RG4 Obras · RG5 Frota · RG6 Seguros · RG8 Centros de Custo · RG9 Bancos
          { code: "RG1", label: "Produtos e Serviços", icon: "inventory_2", href: "/produtos", navPerm: "navlinks:nav_financeiro", perm: "materiais:view" },
          { code: "RG3", label: "Terceiros", icon: "groups", href: "/registos/terceiros/lista", navPerm: "navlinks:nav_financeiro", perm: "fornecedores:view|clientes:view" },
          { code: "RG4", label: "Obras", icon: "apartment", href: "/registos/obras", navPerm: "navlinks:nav_financeiro", perm: "obras:create" },
          { code: "RG5", label: "Frota", icon: "local_shipping", href: "/frota/viaturas", navPerm: "navlinks:nav_financeiro", perm: "frota:view" },
          { code: "RG6", label: "Seguros", icon: "verified_user", href: "/frota/seguros", navPerm: "navlinks:nav_financeiro", perm: "frota:view" },
          { label: "Pneus", icon: "tire_repair", href: "/frota/pneus", navPerm: "navlinks:nav_financeiro", perm: "frota:view" },
          { label: "Peças e Stock", icon: "inventory_2", href: "/frota/pecas", navPerm: "navlinks:nav_financeiro", perm: "frota:view" },
          { label: "Histórico por Viatura", icon: "history", href: "/frota/historico", navPerm: "navlinks:nav_financeiro", perm: "frota:view" },
          { label: "Relatórios", icon: "analytics", href: "/frota/relatorios", navPerm: "navlinks:nav_financeiro", perm: "frota:view" },
          { code: "RG8", label: "Centros de Custo", icon: "account_tree", href: "/Financeiro/centros-custo", navPerm: "navlinks:nav_financeiro", perm: "financeiro:view" },
          { code: "RG9", label: "Bancos", icon: "account_balance", href: "/Financeiro/bancos", navPerm: "navlinks:nav_financeiro", perm: "financeiro:view" },
          { code: "RG10", label: "Registos Apagados", icon: "delete_history", href: "/Financeiro/registos-apagados", navPerm: "navlinks:nav_financeiro", perm: "financeiro:view" },
          { label: "Tipo de Custo (Produto ou Serviço)", icon: "category", href: "/registos/tipo-custo", perm: "financeiro:view|pedidosExtras:view" },
          { label: "Categorias de Custo", icon: "account_tree", href: "/registos/categorias-custo", perm: "financeiro:view|pedidosExtras:view" },
          { label: "Subcategorias de Custo", icon: "subdirectory_arrow_right", href: "/registos/subcategorias-custo", perm: "financeiro:view|pedidosExtras:view" },
          { label: "Movimentos Financeiros", icon: "payments", href: "/registos/movimentos", perm: "financeiro:view|fundoManeio:view" },
        ],
      },
    ],
  },
  {
    type: "group",
    label: "Frota",
    icon: "local_shipping",
    navPerm: "navlinks:nav_frota|navlinks:nav_oficina",
    children: [
      { code: "V3", label: "Frota", icon: "airport_shuttle", href: "/frota/viaturas", navPerm: "navlinks:nav_frota", perm: "frota:view" },
      { code: "V1", label: "Painel de Gestão", icon: "insights", href: "/frota/painel", navPerm: "navlinks:nav_frota", perm: "frota:view" },
      { label: "Configurações", icon: "settings", href: "/frota/configuracoes", navPerm: "navlinks:nav_frota", perm: "frota:view" },
      {
        // Protótipo v667: Oficina (Calendário · Ordens de Trabalho · Material · Indicadores)
        label: "Oficina",
        icon: "car_repair",
        navPerm: "navlinks:nav_oficina|navlinks:nav_frota",
        children: [
          { label: "Calendário", icon: "calendar_month", href: "/frota/oficina", perm: "oficina:view|frota:view" },
          { label: "Ordens de Trabalho", icon: "build", href: "/frota/ordens", perm: "oficina:view|frota:view" },
          { label: "Material", icon: "inventory_2", href: "/frota/material", perm: "oficina:view|frota:view" },
          { label: "Indicadores", icon: "monitoring", href: "/frota/indicadores", perm: "oficina:view|frota:view" },
        ],
      },
      { code: "AU", label: "Autorizações", icon: "approval", href: "/Financeiro/autorizacoes", perm: "financeiro:view|pedidosExtras:approve" },
    ],
  },
  {
    // Protótipo: área RH (R0 Painel · Registos · Pedidos de Pagamento · Salários).
    // RH-0: só aponta para ecrãs que já existem; os outros entram nas fases RH-1…RH-5.
    type: "group",
    label: "Recursos Humanos",
    icon: "badge",
    navPerm: "navlinks:nav_rh",
    children: [
      { code: "R0", label: "Painel de Recursos Humanos", icon: "insights", href: "/rh/painel", perm: "rh:view" },
      {
        label: "Registos",
        icon: "folder_shared",
        children: [
          { code: "R1", label: "Funcionários", icon: "badge", href: "/rh/funcionarios", perm: "rh:view&cadastros:view" },
          { code: "R5", label: "Seguros Obrigatórios", icon: "verified_user", href: "/rh/seguros", perm: "rh:view" },
        ],
      },
      {
        label: "Pedidos de Pagamento",
        icon: "payments",
        children: [
          { code: "R2", label: "Pedidos de Pagamento", icon: "request_quote", href: "/rh/pedidos", perm: "rh:view" },
          // O Centro de Pagamentos é do Financeiro: só aparece a quem também tem esse acesso.
          { code: "R2+", label: "Todos os Pedidos de Pagamento", icon: "list_alt", href: "/Financeiro/centro-pagamentos?area=rh", perm: "rh:view&financeiro:view" },
        ],
      },
      {
        // RH-3: R3 · R4 · R6 — mostram salários (rh:ver_salarios)
        label: "Salários",
        icon: "payments",
        children: [
          { code: "R3", label: "Folha de Salários", icon: "table_view", href: "/rh/folha", perm: "rh:view&rh:ver_salarios" },
          { code: "R4", label: "Salários por Funcionário", icon: "person_search", href: "/rh/salarios", perm: "rh:view&rh:ver_salarios" },
          { code: "R6", label: "Custos por Cargo e Departamento", icon: "donut_small", href: "/rh/custos", perm: "rh:view&rh:ver_salarios" },
        ],
      },
      { code: "AU", label: "Autorizações", icon: "approval", href: "/Financeiro/autorizacoes", perm: "financeiro:view|pedidosExtras:approve" },
    ],
  },
];

/**
 * Conta o total de links folha numa árvore de entradas já filtrada.
 */
function countLeafLinks(entries) {
  let total = 0;
  for (const entry of entries || []) {
    if (Array.isArray(entry.children)) {
      total += countLeafLinks(entry.children);
    } else {
      total += 1;
    }
  }
  return total;
}

/**
 * Filtra recursivamente a árvore `APP_MENU` com base no mapa de permissões do utilizador.
 * Remove links não autorizados, omite grupos/subgrupos sem filhos visíveis e calcula
 * dinamicamente os badges de contagem.
 */
export function filterMenuEntriesByPermissions(entries = APP_MENU, map = getCachedPermissionMap()) {
  const user = getSessionUser();
  const role = (user?.role || "").toLowerCase();
  if (!role || role === "cliente") return [];

  // Se não for admin e ainda não houver mapa carregado, não monta links não confirmados
  const hasMap = role === "admin" || (map && Object.keys(map).length > 0);
  if (!hasMap) return [];

  const out = [];
  for (const entry of entries || []) {
    if (!canAccessMenuEntry(entry, map)) continue;

    if (Array.isArray(entry.children)) {
      const children = filterMenuEntriesByPermissions(entry.children, map);
      if (!children.length) continue;
      const leafCount = countLeafLinks(children);
      const badge = entry.autoBadge || entry.badge ? String(leafCount) : "";
      out.push({ ...entry, children, badge });
    } else {
      out.push({ ...entry });
    }
  }
  return out;
}

function getUserInitials(user) {
  if (user?.name) {
    const parts = user.name.trim().split(/\s+/).filter(Boolean);
    if (parts.length >= 2) {
      return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
    }
    if (parts[0]?.length >= 2) {
      return parts[0].slice(0, 2).toUpperCase();
    }
    return parts[0]?.toUpperCase() || "IG";
  }
  if (user?.email) {
    return user.email.slice(0, 2).toUpperCase();
  }
  return "MC";
}

function getTopNav() {
  return document.querySelector("body > nav.app-top-nav, body > nav.fixed, body > nav[class*='fixed']");
}

function getDesktopNavLinksContainer() {
  const nav = getTopNav();
  if (!nav) return null;
  return [...nav.querySelectorAll(".hidden.lg\\:flex.items-center")].find((el) =>
    el.querySelector("[data-nav-dashboard], [data-nav-clientes], [data-nav-obras]")
  );
}

function getLink(source, definition) {
  return source?.querySelector(definition.selector) || document.querySelector(definition.selector);
}

function createMenuLink(definition, source, variant) {
  const origin = definition.selector ? getLink(source, definition) : null;
  const link = origin ? origin.cloneNode(false) : document.createElement("a");
  link.removeAttribute("id");
  if (!origin) link.href = definition.href || "#";
  else if (definition.href) link.href = definition.href;
  if (definition.selector) {
    const attr = definition.selector.match(/data-nav-[\w-]+/)?.[0];
    if (attr) link.setAttribute(attr, "");
  }
  if (variant === "sidebar") {
    link.className = "app-sidebar-link";
    link.title = definition.label;
  } else if (!origin) {
    link.className = "flex items-center gap-3 text-sm font-semibold text-slate-400 py-3 px-4 rounded-xl hover:bg-slate-800 transition-all";
  } else {
    link.className = "flex items-center gap-3 text-sm font-semibold text-slate-400 py-3 px-4 rounded-xl hover:bg-slate-800 transition-all";
  }
  if (definition.activePath) link.setAttribute("data-active-path", definition.activePath);
  if (definition.alsoActive?.length) link.setAttribute("data-also-active", definition.alsoActive.join(","));
  const combinedPerm = [definition.navPerm, definition.perm].filter(Boolean).join("&");
  if (combinedPerm) link.setAttribute("data-nav-perm", combinedPerm);
  if (definition.pending) {
    link.classList.add("is-pending");
    link.href = "#";
    link.title = "Módulo em preparação";
    link.addEventListener("click", (event) => event.preventDefault());
  }

  const badgeHtml = definition.badge ? `<span class="app-sidebar-badge">${definition.badge}</span>` : "";
  // Plano v746 (secção 5): o código do ecrã do protótipo (F0, P1, T2, V3, R2…)
  if (definition.code) link.setAttribute("data-scr", definition.code);
  const codeHtml = definition.code ? `<span class="app-scr-code">${definition.code}</span>` : "";

  if (variant === "sidebar") {
    link.innerHTML = `
      <span class="app-sidebar-icon-wrap" aria-hidden="true">
        <span class="material-symbols-outlined">${definition.icon || "article"}</span>
      </span>
      <span class="app-sidebar-label">${codeHtml}${definition.label}</span>
      ${badgeHtml}
    `;
  } else {
    link.innerHTML = `<span class="material-symbols-outlined" aria-hidden="true">${definition.icon || "article"}</span><span>${codeHtml}${definition.label}</span>`;
  }
  return link;
}

function buildMenuNodes(entries, source, variant, nested) {
  return (entries || []).map((entry) => {
    if (entry.children) {
      const nodes = buildMenuNodes(entry.children, source, variant, true);
      if (variant === "mobile") return createMobileGroup(entry.label, nodes);
      if (nested) return createSubgroup(entry.label, entry.icon || "folder", nodes, { badge: entry.badge });
      return createGroup(entry.label, entry.icon || "folder", nodes, { badge: entry.badge });
    }
    return createMenuLink(entry, source, variant);
  });
}

function currentPathMatches(href) {
  if (!href || href === "#") return false;
  try {
    const current = window.location.pathname.replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
    const target = new URL(href, window.location.href).pathname.replace(/\/+$/, "").toLowerCase();
    return current === target || current.endsWith(target);
  } catch {
    return false;
  }
}

function isBrandLink(nav, link) {
  const cluster = nav.querySelector(":scope > div > div");
  return Boolean(cluster && link.parentElement === cluster);
}

function pathsLooselyMatch(currentPath, targetPath) {
  const strip = (path) => path.replace(/\.html$/, "").replace(/\/index$/, "");
  return strip(currentPath) === strip(targetPath);
}

function locationMatchesHref(href) {
  if (!href || href === "#") return false;
  let target;
  try {
    target = new URL(href, window.location.href);
  } catch {
    return false;
  }
  const currentPath = window.location.pathname.replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
  const targetPath = target.pathname.replace(/\/+$/, "").toLowerCase();
  if (!pathsLooselyMatch(currentPath, targetPath)) return false;

  const currentParams = new URLSearchParams(window.location.search);
  const keys = [...target.searchParams.keys()];
  if (keys.length) return keys.every((key) => currentParams.get(key) === target.searchParams.get(key));
  if (currentParams.get("tab") && targetPath.includes("/stock")) return false;
  return true;
}

function isTopNavLinkActive(link) {
  if (link.matches("[data-nav-comercial]")) {
    const current = window.location.pathname.replace(/\\/g, "/").toLowerCase();
    if (current.startsWith("/comercial/")) return true;
  }
  return isSidebarLinkActive(link);
}

/** Marca o separador da página atual. O aspecto fica em assets/styles/top-nav.css (.is-active). */
export function markTopNavActive(nav = getTopNav()) {
  if (!nav) return;
  nav.querySelectorAll("a[href]").forEach((link) => {
    if (isBrandLink(nav, link)) return;
    link.classList.toggle("is-active", isTopNavLinkActive(link));
  });
}

function isSidebarLinkActive(link) {
  // Link com caminho de ativação próprio (ex.: Registos › Produtos e Serviços só no formulário)
  const activePath = link.getAttribute("data-active-path");
  if (activePath) return locationMatchesHref(activePath);
  if (locationMatchesHref(link.getAttribute("href"))) return true;
  // Páginas que deixaram de ter entrada própria e acendem esta (ex.: Alocação de Cartões › Contas e Cartões)
  const also = link.getAttribute("data-also-active");
  if (also && also.split(",").some((p) => locationMatchesHref(p))) return true;

  const current = window.location.pathname.replace(/\\/g, "/").toLowerCase();
  const href = (link.getAttribute("href") || "").replace(/\/+$/, "").toLowerCase();
  // Frota: os registos (abastecimentos, documentos…) abrem-se a partir do Painel de Gestão
  // Frota: a página de uma viatura acende «Frota»
  if (href === "/frota/viaturas") return ["/frota/viaturas", "/frota/viatura"].includes(current.replace(/\/+$/, ""));
  if (href === "/frota/painel") {
    const registos = ["painel", "alertas", "abastecimentos", "manutencoes", "planos", "ocorrencias", "documentos", "seguros", "motoristas", "custos"];
    return registos.some((r) => current.replace(/\/+$/, "") === `/frota/${r}`);
  }
  if (link.matches("[data-nav-obras]")) {
    return current.includes("/projectos/")
      && !current.includes("/projectos/centrocustos")
      && !current.includes("/projectos/cotacao")
      && !current.includes("/projectos/tecnicoplanos");
  }
  if (link.matches("[data-nav-clientes]")) return current.includes("/clientes/") || current.includes("/clientedetalhe/");
  if (link.matches("[data-nav-cotacao]")) return current.includes("/cotacao");
  if (link.matches("[data-nav-comercial]")) return current.includes("/comercial/orcamento");
  if (link.matches("[data-nav-users]")) return current.includes("/users/");
  if (link.matches("[data-nav-dashboard]")) return /\/dashboard(\/index)?\/?$/.test(current);
  return false;
}

const SIDEBAR_SCROLL_KEY = "app_sidebar_scroll_top";

function ensureActiveLinkVisible(sidebar = document.getElementById("appPrimarySidebar"), { preferSaved = false } = {}) {
  if (!sidebar) return;
  const scrollArea = sidebar.querySelector(".app-sidebar-scroll");
  if (!scrollArea) return;
  const active = scrollArea.querySelector(".app-sidebar-link.is-active");

  if (preferSaved) {
    try {
      const saved = sessionStorage.getItem(SIDEBAR_SCROLL_KEY);
      if (saved !== null) {
        sessionStorage.removeItem(SIDEBAR_SCROLL_KEY);
        scrollArea.scrollTop = Number(saved) || 0;
      }
    } catch {}
  }

  if (!active || active.offsetParent === null) return;
  const areaRect = scrollArea.getBoundingClientRect();
  const linkRect = active.getBoundingClientRect();
  if (areaRect.height <= 0) return;

  const topPad = 12;
  const bottomPad = 16;
  if (linkRect.top < areaRect.top + topPad) {
    scrollArea.scrollTop += linkRect.top - (areaRect.top + topPad);
  } else if (linkRect.bottom > areaRect.bottom - bottomPad) {
    scrollArea.scrollTop += linkRect.bottom - (areaRect.bottom - bottomPad);
  }
}

/*
 * Algumas páginas estão em mais de uma área do menu (ex.: /frota/custos está em
 * Financeiro › Frota e abre-se também do Painel de Gestão da Frota; Seguros e
 * Frota estão também em Financeiro › Registos). Só uma área fica marcada: a do
 * último clique no menu; senão, a que tem o link exato desta página.
 */
const AREA_KEY = "appNav.area";

/** O grupo de topo (área) de um link do menu. */
function areaDoLink(link) {
  const lateral = link.closest(".app-sidebar-group");
  if (lateral) return lateral;
  let g = link.closest(".app-nav-mobile-group");
  while (g?.parentElement?.closest(".app-nav-mobile-group")) g = g.parentElement.closest(".app-nav-mobile-group");
  return g;
}
const nomeDaArea = (g) => (g?.querySelector(":scope > summary")?.textContent || "").replace(/expand_more/g, "").replace(/\s+/g, " ").trim();

function lerArea() {
  try {
    return sessionStorage.getItem(AREA_KEY) || "";
  } catch {
    return "";
  }
}

document.addEventListener(
  "click",
  (e) => {
    const a = e.target.closest?.("#appPrimarySidebar a.app-sidebar-link, #navMenu a");
    if (!a) return;
    const nome = nomeDaArea(areaDoLink(a));
    try {
      if (nome) sessionStorage.setItem(AREA_KEY, nome);
    } catch {
      /* sem sessionStorage: fica a regra do link exato */
    }
  },
  true
);

function umaSoArea(root) {
  const ativos = [...root.querySelectorAll("a.is-active")];
  const areas = [...new Set(ativos.map(areaDoLink).filter(Boolean))];
  if (areas.length < 2) return;
  const exato = (a) => {
    const ap = a.getAttribute("data-active-path");
    return ap ? locationMatchesHref(ap) : locationMatchesHref(a.getAttribute("href"));
  };
  const ultima = lerArea();
  let fica = areas.filter((g) => ultima && nomeDaArea(g) === ultima);
  if (fica.length !== 1) {
    const comExato = areas.filter((g) => ativos.some((a) => areaDoLink(a) === g && exato(a)));
    fica = comExato.length ? comExato : areas;
  }
  const escolhida = fica[fica.length - 1];
  ativos.forEach((a) => {
    if (areaDoLink(a) !== escolhida) a.classList.remove("is-active");
  });
}

function setActiveState(sidebar = document.getElementById("appPrimarySidebar"), opts = {}) {
  const links = [
    ...(sidebar ? sidebar.querySelectorAll(".app-sidebar-link") : []),
    ...document.querySelectorAll("#navMenu a"),
  ];
  links.forEach((link) => {
    link.classList.toggle("is-active", isSidebarLinkActive(link));
  });
  [sidebar, document.getElementById("navMenu")].filter(Boolean).forEach(umaSoArea);
  document.querySelectorAll(".app-sidebar-group, .app-sidebar-subgroup, .app-nav-mobile-group").forEach((group) => {
    const active = Boolean(group.querySelector("a.is-active"));
    group.classList.toggle("has-active-link", active);
    if (active) group.open = true;
  });
  ensureActiveLinkVisible(sidebar, opts);
  marcarCodigoDoEcra(sidebar);
}

/**
 * Plano v746 (secção 5): o título da página mostra o código do ecrã do link ativo (como o
 * «num» do protótipo). Vai num atributo e o CSS desenha-o, para não se perder quando a página
 * reescreve o texto do título.
 */
// Ecrãs do protótipo que não têm entrada própria no menu (abrem-se de outro ecrã).
const CODIGOS_SEM_MENU = {
  "/frota/alertas": "V2",
  "/frota/viatura": "V3",
  "/frota/historico": "V3B",
  "/frota/motoristas": "V4",
  "/frota/abastecimentos": "V5",
  "/frota/manutencoes": "V6",
  "/frota/planos": "V7",
  "/frota/ocorrencias": "V8",
  "/frota/documentos": "V9",
  "/frota/pneus": "V11",
  "/frota/pecas": "V12",
  "/frota/relatorios": "V14",
};

function marcarCodigoDoEcra(sidebar) {
  const h1 = document.querySelector("main h1, h1.finance-title, h1.cm-title");
  if (!h1) return;
  // só o link desta página (não o que acende por ser da mesma família, ex.: Painel de Gestão da Frota)
  const exato = (a) => {
    const ap = a.getAttribute("data-active-path");
    if (ap ? locationMatchesHref(ap) : locationMatchesHref(a.getAttribute("href"))) return true;
    const also = a.getAttribute("data-also-active");
    return Boolean(also && also.split(",").some((p) => locationMatchesHref(p)));
  };
  const ativo = [...(sidebar || document).querySelectorAll("a.app-sidebar-link.is-active[data-scr]"), ...document.querySelectorAll("#navMenu a.is-active[data-scr]")].find(exato);
  const caminho = window.location.pathname.replace(/\/+$/, "");
  const code = ativo?.getAttribute("data-scr") || CODIGOS_SEM_MENU[caminho] || "";
  if (code) h1.setAttribute("data-scr", code);
  else h1.removeAttribute("data-scr");
}

function syncGroupVisibility(sidebar = document.getElementById("appPrimarySidebar")) {
  const roots = [sidebar, document.getElementById("navMenu")].filter(Boolean);
  roots.forEach((root) => {
    root.querySelectorAll(".app-sidebar-group, .app-sidebar-subgroup, .app-sidebar-section, .app-nav-mobile-group").forEach((section) => {
      const links = [...section.querySelectorAll("a")];
      const visibleLinks = links.filter((link) => !link.classList.contains("hidden"));
      if (links.length) section.classList.toggle("hidden", visibleLinks.length === 0);
      const badgeEl = section.querySelector(":scope > summary .app-sidebar-badge");
      if (badgeEl) {
        badgeEl.textContent = String(visibleLinks.length);
      }
    });
  });
}

function createGroup(label, icon, links, { open = false, badge = "" } = {}) {
  const group = document.createElement("details");
  group.className = "app-sidebar-group";
  group.open = open;
  const summary = document.createElement("summary");
  summary.title = label;
  const badgeHtml = badge ? `<span class="app-sidebar-badge">${badge}</span>` : "";
  summary.innerHTML = `
    <span class="app-sidebar-group-label">
      <span class="app-sidebar-icon-wrap" aria-hidden="true">
        <span class="material-symbols-outlined">${icon}</span>
      </span>
      <span class="app-sidebar-label-with-arrow">
        <span class="app-sidebar-label">${label}</span>
        <span class="material-symbols-outlined app-sidebar-chevron" aria-hidden="true">expand_more</span>
      </span>
    </span>
    ${badgeHtml ? `<span class="app-sidebar-group-right">${badgeHtml}</span>` : ""}
  `;
  const children = document.createElement("div");
  children.className = "app-sidebar-children";
  links.filter(Boolean).forEach((link) => children.appendChild(link));
  group.append(summary, children);
  return group;
}

function createSubgroup(label, icon, nodes, { badge = "" } = {}) {
  const group = document.createElement("details");
  group.className = "app-sidebar-subgroup";
  const summary = document.createElement("summary");
  summary.title = label;
  const badgeHtml = badge ? `<span class="app-sidebar-badge">${badge}</span>` : "";
  const iconHtml = icon
    ? `<span class="app-sidebar-subgroup-icon material-symbols-outlined" aria-hidden="true">${icon}</span>`
    : "";
  summary.innerHTML = `
    <span class="app-sidebar-subgroup-label-wrap">
      ${iconHtml}
      <span class="app-sidebar-label-with-arrow">
        <span class="app-sidebar-subgroup-label">${label}</span>
        <span class="material-symbols-outlined app-sidebar-chevron" aria-hidden="true">expand_more</span>
      </span>
    </span>
    ${badgeHtml ? `<span class="app-sidebar-group-right">${badgeHtml}</span>` : ""}
  `;
  const children = document.createElement("div");
  children.className = "app-sidebar-subgroup-links";
  nodes.filter(Boolean).forEach((node) => children.appendChild(node));
  group.append(summary, children);
  return group;
}

function createMobileGroup(label, links) {
  const group = document.createElement("details");
  group.className = "app-nav-mobile-group";
  const summary = document.createElement("summary");
  summary.innerHTML = `<span>${label}</span><span class="material-symbols-outlined" aria-hidden="true">expand_more</span>`;
  const children = document.createElement("div");
  links.forEach((link) => children.appendChild(link));
  group.append(summary, children);
  return group;
}

function appendMenu(parent, source, variant, map = getCachedPermissionMap()) {
  const filtered = filterMenuEntriesByPermissions(APP_MENU, map);
  buildMenuNodes(filtered, source, variant, false).forEach((node) => parent.appendChild(node));
}

function rebuildMobileMenu(nav, source, map = getCachedPermissionMap()) {
  const menu = nav.querySelector("#navMenu");
  if (!menu) return;
  const logout = menu.querySelector("[data-logout]");
  [...menu.children].forEach((child) => {
    if (child !== logout) child.remove();
  });
  const fragment = document.createDocumentFragment();
  appendMenu(fragment, source, "mobile", map);
  if (canAccessMenuEntry(FOOTER_GESTAO_ENTRY, map)) {
    fragment.appendChild(createMenuLink(FOOTER_GESTAO_ENTRY, source, "mobile"));
  }
  if (logout) menu.insertBefore(fragment, logout);
  else menu.appendChild(fragment);
}

function populateSidebarMenuNodes(sidebar, source, map = getCachedPermissionMap()) {
  const scrollArea = sidebar?.querySelector(".app-sidebar-scroll");
  if (!scrollArea) return;

  // Preservar quais grupos estavam abertos pelo utilizador
  const openGroups = new Set(
    [...scrollArea.querySelectorAll("details[open] > summary .app-sidebar-label, details[open] > summary .app-sidebar-subgroup-label")]
      .map((el) => el.textContent?.trim())
      .filter(Boolean)
  );

  scrollArea.innerHTML = "";
  const primary = document.createElement("div");
  primary.className = "app-sidebar-links";
  scrollArea.appendChild(primary);

  const filtered = filterMenuEntriesByPermissions(APP_MENU, map);
  buildMenuNodes(filtered, source, "sidebar", false).forEach((node) => {
    if (node.classList.contains("app-sidebar-link")) primary.appendChild(node);
    else scrollArea.appendChild(node);
  });

  if (openGroups.size > 0) {
    scrollArea.querySelectorAll("details").forEach((details) => {
      const lbl = details.querySelector(":scope > summary .app-sidebar-label, :scope > summary .app-sidebar-subgroup-label")?.textContent?.trim();
      if (lbl && openGroups.has(lbl)) details.open = true;
    });
  }

  // Atualizar rodapé (botão Gestão)
  const footer = sidebar.querySelector(".app-sidebar-footer");
  if (footer) {
    const existingUsers = footer.querySelector("[data-nav-users]");
    const canGestao = canAccessMenuEntry(FOOTER_GESTAO_ENTRY, map);
    if (canGestao && !existingUsers) {
      const users = createMenuLink(FOOTER_GESTAO_ENTRY, source, "sidebar");
      footer.insertBefore(users, footer.firstChild);
    } else if (!canGestao && existingUsers) {
      existingUsers.remove();
    } else if (canGestao && existingUsers) {
      existingUsers.classList.remove("hidden");
    }
  }
}

/**
 * Reconstrói dinamicamente o menu lateral, o menu mobile e a barra superior
 * de acordo com o mapa de permissões efetivas do utilizador.
 */
export function refreshNavigationForPermissions(map = getCachedPermissionMap()) {
  if (document.documentElement.classList.contains("is-embed") || document.body?.classList.contains("is-embed")) return;
  const nav = getTopNav();
  const source = getDesktopNavLinksContainer();
  if (!nav || document.body.dataset.appNav === "off") return;

  // 1. Atualizar links da barra superior (source)
  const topSpecs = [
    { sel: "[data-nav-dashboard]", spec: "navlinks:nav_dashboard&dashboard:view" },
    { sel: "[data-nav-clientes]", spec: "navlinks:nav_clientes&clientes:view" },
    { sel: "[data-nav-obras]", spec: "navlinks:nav_obras&obras:view" },
    { sel: "[data-nav-logistica], [data-nav-logistics]", spec: "navlinks:nav_logistica&(stock:view|logistica:view|obras:tab_stock_requests)" },
    { sel: "[data-nav-planeamento]", spec: "navlinks:nav_planeamento&obras:view" },
    { sel: "[data-nav-cotacao]", spec: "navlinks:nav_cotacao&(obras:view|stock:view|logistica:view)" },
    { sel: "[data-nav-comercial]", spec: "navlinks:nav_comercial&(comercial:tab_orcamentos|comercial:view)" },
    { sel: "[data-nav-financeiro]", spec: "navlinks:nav_financeiro&financeiro:view" },
    { sel: "[data-nav-centros]", spec: "navlinks:nav_centros_gerais&(pedidosExtras:view|financeiro:view)" },
    { sel: "[data-nav-users]", spec: "navlinks:nav_users&(sistema:view|permissoes:view|permissoes:manage_permissions|configuracoes:view)" },
  ];

  const role = (getSessionUser()?.role || "").toLowerCase();
  topSpecs.forEach(({ sel, spec }) => {
    const allowed = role === "admin" ? true : role === "cliente" ? false : canPermSpec(map, spec);
    nav.querySelectorAll(sel).forEach((el) => {
      if (isBrandLink(nav, el)) return;
      el.classList.toggle("hidden", !allowed);
    });
  });

  // 2. Reconstruir menu mobile apenas com itens permitidos
  rebuildMobileMenu(nav, source, map);

  // 3. Reconstruir sidebar principal apenas com itens/grupos permitidos
  const sidebar = document.getElementById("appPrimarySidebar");
  if (sidebar) {
    populateSidebarMenuNodes(sidebar, source, map);
  }

  setActiveState(sidebar);
  syncGroupVisibility(sidebar);
  refreshPaymentRequestAlert();
}

/*
 * Alerta no menu: requisições de pagamento por aprovar ou por pagar no Centro de Pagamentos.
 * Mostra o número no link e um ponto/numero nos grupos que o contêm
 * (Financeiro › Contas a Pagar). Guarda-se 60 s na sessão para não pedir à API
 * em cada página; a página do Centro força a atualização depois de aprovar.
 */
const PAY_ALERT_HREF = "/Financeiro/centro-pagamentos";
const PAY_ALERT_KEY = "appNav.payAlert.v2";
const PAY_ALERT_TTL = 60_000;
let payAlertTimer = null;
let payAlertInflight = null;

function readPayAlertCache() {
  try {
    const c = JSON.parse(sessionStorage.getItem(PAY_ALERT_KEY) || "null");
    if (c && Date.now() - c.t < PAY_ALERT_TTL) return c.n;
  } catch {}
  return null;
}

function canSeePayAlert() {
  const role = (getSessionUser()?.role || "").toLowerCase();
  if (role === "admin") return true;
  if (!role || role === "cliente") return false;
  return canPermSpec(getCachedPermissionMap(), "financeiro:view");
}

function applyPaymentAlert(info) {
  const n = Number(info?.total) || 0;
  document.querySelectorAll(".app-nav-alert").forEach((el) => el.remove());
  document.querySelectorAll("[data-nav-alert-wrap]").forEach((el) => el.remove());
  document.querySelectorAll(".has-nav-alert").forEach((el) => el.classList.remove("has-nav-alert"));
  if (!n || n <= 0) return;

  const txt = n > 99 ? "99+" : String(n);
  const partes = [];
  if (info.porAprovar) partes.push(`${info.porAprovar} por aprovar`);
  if (info.porPagar) partes.push(`${info.porPagar} por pagar${info.atrasados ? ` (${info.atrasados} em atraso)` : ""}`);
  const title = `Requisições de pagamento: ${partes.join(" · ")}`;
  const mk = () => {
    const s = document.createElement("span");
    s.className = "app-nav-alert";
    s.textContent = txt;
    s.title = title;
    return s;
  };

  const links = document.querySelectorAll(`#appPrimarySidebar a[href="${PAY_ALERT_HREF}"], #navMenu a[href="${PAY_ALERT_HREF}"]`);
  const groups = new Set();
  links.forEach((a) => {
    a.appendChild(mk());
    let d = a.parentElement?.closest("details");
    while (d) {
      groups.add(d);
      d = d.parentElement?.closest("details");
    }
  });
  groups.forEach((d) => {
    d.classList.add("has-nav-alert");
    const summary = d.querySelector(":scope > summary");
    if (!summary) return;
    let right = summary.querySelector(":scope > .app-sidebar-group-right");
    if (!right && d.classList.contains("app-nav-mobile-group")) {
      summary.firstElementChild?.after(mk());
      return;
    }
    if (!right) {
      right = document.createElement("span");
      right.className = "app-sidebar-group-right";
      right.setAttribute("data-nav-alert-wrap", "");
      summary.appendChild(right);
    }
    right.appendChild(mk());
  });
}

/** Atualiza o contador de requisições de pagamento por aprovar no menu. */
export async function refreshPaymentRequestAlert({ force = false } = {}) {
  if (!canSeePayAlert()) return applyPaymentAlert(null);
  let n = force ? null : readPayAlertCache();
  if (n === null) {
    payAlertInflight ||= (async () => {
      const { apiRequest } = await import("../services/api.js");
      const d = await apiRequest("/finance/payment-center/badge");
      const v = {
        total: Number(d?.total) || 0,
        porAprovar: Number(d?.porAprovar) || 0,
        porPagar: Number(d?.porPagar) || 0,
        atrasados: Number(d?.atrasados) || 0,
      };
      try {
        sessionStorage.setItem(PAY_ALERT_KEY, JSON.stringify({ n: v, t: Date.now() }));
      } catch {}
      return v;
    })().finally(() => {
      payAlertInflight = null;
    });
    try {
      n = await payAlertInflight;
    } catch {
      return; // sem permissão ou offline: fica sem alerta
    }
  }
  applyPaymentAlert(n);
  if (!payAlertTimer) {
    payAlertTimer = window.setInterval(() => {
      if (document.visibilityState === "visible") refreshPaymentRequestAlert({ force: true });
    }, 120_000);
  }
}

function wireSidebarInteractions(sidebar) {
  const pinBtn = sidebar.querySelector("#btnTogglePinSidebar");
  if (pinBtn) {
    pinBtn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      const isPinned = sidebar.classList.toggle("is-pinned");
      document.body.classList.toggle("app-sidebar-pinned", isPinned);
      try {
        localStorage.setItem("app_sidebar_pinned", isPinned ? "true" : "false");
      } catch {}
    });
  }

  // Animação suave tipo accordion ao expandir/recolher grupos e subgrupos
  sidebar.addEventListener("click", (e) => {
    const summary = e.target.closest("summary");
    if (!summary) return;
    const details = summary.parentElement;
    if (!details || (!details.classList.contains("app-sidebar-group") && !details.classList.contains("app-sidebar-subgroup"))) return;

    const content = details.querySelector(".app-sidebar-children, .app-sidebar-subgroup-links");
    if (!content) return;

    e.preventDefault();

    // Clique durante uma animação: inverte já o estado em vez de ignorar o clique
    if (content._navAnim && content._navAnim.playState === "running") {
      const wasClosing = details.classList.contains("is-closing");
      content._navAnim.onfinish = null;
      content._navAnim.cancel();
      content._navAnim = null;
      details.classList.remove("is-closing");
      content.style.height = "";
      content.style.opacity = "";
      content.style.overflow = "";
      details.open = wasClosing;
      return;
    }

    if (details.open) {
      details.classList.add("is-closing");
      const startHeight = content.offsetHeight;
      content.style.overflow = "hidden";
      const anim = content._navAnim = content.animate(
        [
          { height: `${startHeight}px`, opacity: 1 },
          { height: "0px", opacity: 0 }
        ],
        { duration: 180, easing: "cubic-bezier(0.16, 1, 0.3, 1)" }
      );
      anim.onfinish = () => {
        details.open = false;
        details.classList.remove("is-closing");
        content.style.height = "";
        content.style.opacity = "";
        content.style.overflow = "";
      };
    } else {
      details.classList.remove("is-closing");
      details.open = true;
      content.style.overflow = "hidden";
      const targetHeight = content.scrollHeight;
      const anim = content._navAnim = content.animate(
        [
          { height: "0px", opacity: 0 },
          { height: `${targetHeight}px`, opacity: 1 }
        ],
        { duration: 220, easing: "cubic-bezier(0.16, 1, 0.3, 1)" }
      );
      anim.onfinish = () => {
        content.style.height = "";
        content.style.opacity = "";
        content.style.overflow = "";
      };
    }
  });

  const scrollArea = sidebar.querySelector(".app-sidebar-scroll");
  if (scrollArea) {
    sidebar.addEventListener("click", (e) => {
      const link = e.target.closest("a.app-sidebar-link[href]");
      if (!link || link.getAttribute("href") === "#") return;
      try {
        sessionStorage.setItem(SIDEBAR_SCROLL_KEY, String(scrollArea.scrollTop));
      } catch {}
    });
  }
  // Não fazer scroll ao entrar com o rato nem no foco por clique: o item saía de baixo do cursor
  // entre o mousedown e o mouseup e o clique perdia-se. Só para navegação por teclado.
  sidebar.addEventListener("focusin", (e) => {
    if (e.target?.matches?.(":focus-visible") && !e.target.closest(".app-sidebar-scroll")) ensureActiveLinkVisible(sidebar);
  });

  const searchInput = sidebar.querySelector("#sidebarSearchInput");
  if (searchInput) {
    searchInput.addEventListener("input", () => {
      const q = searchInput.value.trim().toLowerCase();
      const links = sidebar.querySelectorAll(".app-sidebar-scroll .app-sidebar-link");
      const groups = sidebar.querySelectorAll(".app-sidebar-group, .app-sidebar-subgroup");

      if (!q) {
        links.forEach((l) => l.classList.remove("is-search-hidden", "is-search-match"));
        groups.forEach((g) => {
          g.classList.remove("is-search-hidden");
          if (!g.classList.contains("has-active-link")) g.open = false;
        });
        return;
      }

      links.forEach((link) => {
        const text = (link.textContent || "").toLowerCase();
        const match = text.includes(q);
        link.classList.toggle("is-search-hidden", !match);
        link.classList.toggle("is-search-match", match);
      });

      groups.forEach((group) => {
        const hasMatch = Boolean(group.querySelector(".app-sidebar-link.is-search-match"));
        group.classList.toggle("is-search-hidden", !hasMatch);
        if (hasMatch) group.open = true;
      });
    });
  }

  document.addEventListener("keydown", (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
      e.preventDefault();
      if (searchInput) {
        searchInput.focus();
        searchInput.select();
      }
    }
  });
}

/** Builds the shared desktop sidebar and the mobile menu from APP_MENU. */
export function transformDesktopNavToDropdowns() {
  if (document.documentElement.classList.contains("is-embed") || document.body?.classList.contains("is-embed")) return;
  const source = getDesktopNavLinksContainer();
  const nav = getTopNav();
  if (document.body.dataset.appSidebar === "off" || document.body.dataset.appNav === "off" || !nav) return;

  rebuildMobileMenu(nav, source);

  // Screens that already have a task-specific desktop sidebar (admin, project selector)
  if (!source || document.getElementById("appPrimarySidebar") || document.querySelector(".admin-sidebar, #sidebar")) {
    setActiveState();
    syncGroupVisibility();
    refreshPaymentRequestAlert();
    return;
  }

  const sidebar = document.createElement("aside");
  sidebar.id = "appPrimarySidebar";
  sidebar.className = "app-primary-sidebar";
  sidebar.setAttribute("aria-label", "Menu principal");

  // Retrieve user session info
  const user = getSessionUser();
  const map = getCachedPermissionMap();

  // 1. Top Header: Navigation title/icon + Pin Button
  const header = document.createElement("div");
  header.className = "app-sidebar-header";
  header.innerHTML = `
    <div class="app-sidebar-header-left">
      <span class="material-symbols-outlined app-sidebar-menu-icon" aria-hidden="true">dashboard_customize</span>
      <span class="app-sidebar-menu-title">Navegação</span>
    </div>
    <button type="button" id="btnTogglePinSidebar" class="app-sidebar-pin-btn" title="Fixar / Desafixar menu" aria-label="Fixar menu">
      <span class="material-symbols-outlined" aria-hidden="true">dock_to_left</span>
    </button>
  `;
  sidebar.appendChild(header);

  // 2. Search Bar (inspired by ideia.mp4)
  const searchBox = document.createElement("div");
  searchBox.className = "app-sidebar-search";
  searchBox.innerHTML = `
    <span class="material-symbols-outlined app-sidebar-search-icon" aria-hidden="true">search</span>
    <input type="text" id="sidebarSearchInput" class="app-sidebar-search-input" placeholder="Buscar no menu..." autocomplete="off" spellcheck="false" />
    
  `;
  sidebar.appendChild(searchBox);

  // 3. Scroll Area for links & groups
  const scrollArea = document.createElement("div");
  scrollArea.className = "app-sidebar-scroll";
  sidebar.appendChild(scrollArea);

  // 4. Footer: Gestão & Sair (com o mesmo estilo e alinhamento)
  const footer = document.createElement("div");
  footer.className = "app-sidebar-footer";

  if (canAccessMenuEntry(FOOTER_GESTAO_ENTRY, map) || (user?.role || "").toLowerCase() === "admin") {
    const users = createMenuLink(FOOTER_GESTAO_ENTRY, source, "sidebar");
    footer.appendChild(users);
  }

  const logoutBtn = document.createElement("button");
  logoutBtn.type = "button";
  logoutBtn.setAttribute("data-logout", "");
  logoutBtn.className = "app-sidebar-link app-sidebar-logout-btn";
  logoutBtn.title = "Terminar sessão";
  logoutBtn.setAttribute("aria-label", "Terminar sessão");
  logoutBtn.innerHTML = `
    <span class="app-sidebar-icon-wrap" aria-hidden="true">
      <span class="material-symbols-outlined">logout</span>
    </span>
    <span class="app-sidebar-label">Sair</span>
  `;
  footer.appendChild(logoutBtn);
  sidebar.appendChild(footer);

  populateSidebarMenuNodes(sidebar, source, map);

  document.body.appendChild(sidebar);
  document.body.classList.add("app-sidebar-layout", "app-sidebar-collapsed");

  if (localStorage.getItem("app_sidebar_pinned") === "true") {
    sidebar.classList.add("is-pinned");
    document.body.classList.add("app-sidebar-pinned");
  }

  source.classList.add("app-nav-desktop-source");
  setActiveState(sidebar, { preferSaved: true });
  syncGroupVisibility(sidebar);
  wireSidebarInteractions(sidebar);
  refreshPaymentRequestAlert();
  requestAnimationFrame(() => ensureActiveLinkVisible(sidebar));
}

export function markActiveDropdownTriggers() {
  setActiveState();
}

/** Keeps sections hidden when permissions hide all of their child links. */
export function syncNavDropdownGroups() {
  syncGroupVisibility();
  setActiveState();
}

let sidebarListenersBound = false;

export function initAppNavDropdowns() {
  markTopNavActive();
  if (sidebarListenersBound) return;
  sidebarListenersBound = true;
  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    document.querySelectorAll(".app-sidebar-group[open], .app-sidebar-subgroup[open], .app-nav-mobile-group[open]").forEach((group) => {
      if (!group.classList.contains("has-active-link")) group.open = false;
    });
    const searchInput = document.getElementById("sidebarSearchInput");
    if (searchInput && document.activeElement === searchInput) {
      searchInput.value = "";
      searchInput.dispatchEvent(new Event("input"));
      searchInput.blur();
    }
  });
}
