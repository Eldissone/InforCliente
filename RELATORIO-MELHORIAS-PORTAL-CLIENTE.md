# Relatório de melhorias — Portal do Cliente

**Data:** 7 de dezembro de 2026
**Âmbito:** página do cliente (portal), com início no separador **Resumo Executivo**
**Página:** `/Dashboard/clientDashboard`

---

## 1. Objetivo

Melhorar a experiência e a apresentação da página do cliente: mais clara, mais organizada, com hierarquia visual forte e totalmente responsiva (telemóvel, tablet e desktop). O trabalho começou pelo **Resumo Executivo**, que passou a ser o cartão de visita do portal, e estendeu-se ao cabeçalho, à navegação e aos separadores diretamente ligados à leitura da obra.

## 2. Commits

| Commit    | Mensagem                                                                        | Conteúdo                                                                                                                                  |
| --------- | ------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `9135fab` | `feat(portal-cliente): redesenha o Resumo Executivo e a navegação do portal`      | Novo cabeçalho da página, barra de separadores, hero da obra com anel de avanço, cartões KPI, resumo contratual responsivo e painel lateral |
| `58d3acb` | `feat(portal-cliente): unifica o visual dos separadores Obra, Documentação e Galeria` | Cartões com cabeçalho consistente, filtros e ações reorganizados em barras responsivas                                                 |
| _(este)_  | `docs: adiciona relatório de melhorias do portal do cliente`                     | Este relatório                                                                                                                            |

## 3. O que mudou

### 3.1 Cabeçalho da página

- Saudação com destaque de cor, subtítulo explicativo e breadcrumb “Portal do Cliente → Resumo Executivo”.
- Seletor de obra em cartão próprio, com ícone, etiqueta “Obra em análise” e área de toque maior.
- Em telemóvel o seletor ocupa a largura toda e o cabeçalho empilha sem quebras estranhas.

### 3.2 Navegação por separadores

- Substituídos os sublinhados por uma barra de “pills” com ícones, estado ativo em gradiente azul da marca e sombra suave.
- Em ecrãs até 640 px os separadores passam a grelha 3×2: todas as secções ficam visíveis, sem scroll horizontal e sem esconder opções.
- O estado ativo passou a ser controlado por uma classe (`is-active`) em vez de utilitários de borda, simplificando o comportamento.

### 3.3 Resumo Executivo

**Hero da obra** — cartão escuro com brilhos subtis que reúne, num só bloco:

- nome da obra, estado calculado (Em execução / Prazo excedido / Concluída);
- localização, referência e empreiteiro em etiquetas;
- anel de progresso com a percentagem de avanço físico;
- datas de início e conclusão prevista e prazo restante (“Faltam X dias”, “Excede há X dias” ou “Obra concluída”).

**Indicadores financeiros** — quatro cartões com ícone, cor de acento, valor principal, valor na moeda secundária, barra de progresso (pagamentos) e legenda de contexto. O cartão de progresso de pagamento mantém o fundo escuro para contraste.

**Resumo contratual** — cartão com cabeçalho próprio e botão “Ver detalhado”:

- tabela com cabeçalho fixo, barras de progresso por grupo e percentagem em destaque;
- em telemóvel cada linha transforma-se num cartão com rótulos (“Previsto”, “Executado”, “Progresso”) e o nome do grupo em primeiro plano;
- estados de carregamento e de “sem tarefas registadas” escritos no novo estilo.

**Segurança e equipa** — painel lateral com números grandes (dias sem acidentes, equipa atual e pico em obra), ícones, nota de contexto e marca de água discreta.

### 3.4 Outros separadores do portal

- **Obra:** “Resumo Contratual Detalhado” e “Diário de Execução” passam a usar o mesmo tipo de cartão; o filtro de separadores, a pesquisa, a data e os botões PDF/Excel foram reorganizados numa barra que fica numa linha em desktop e quebra em telemóvel.
- **Documentação:** cabeçalho editorial e tabela dentro de cartão com scroll próprio, sem empurrar a página.
- **Galeria da Obra / Galeria do Armazém:** cabeçalhos uniformizados e filtros de datas e material que passam a quebrar linha em ecrãs pequenos (antes podiam provocar overflow).

### 3.5 Responsividade

Testado em 390 px (telemóvel), 820 px (tablet) e 1440 px (desktop), sem scroll horizontal:

- KPIs: 4 colunas → 2 colunas → 1 coluna;
- hero: duas colunas com anel à direita → coluna única com anel ao lado da nota;
- resumo contratual: tabela → cartões empilhados;
- painel lateral: duas colunas no tablet → empilhado no telemóvel;
- cabeçalhos de cartão e barras de ações adaptam-se por breakpoint.

### 3.6 Detalhes de acessibilidade e conforto

- `aria-label` nos filtros, seletores de data, botões só com ícone e anel de progresso.
- Estados de foco visíveis nos campos e botões.
- Animações de entrada suaves com respeito por `prefers-reduced-motion`.
- Texto com contraste reforçado em fundos claros e escuros.

## 4. Ficheiros

| Ficheiro                                                 | Alteração                                                                    |
| -------------------------------------------------------- | ---------------------------------------------------------------------------- |
| `frontend/src/assets/styles/pages/client-exec.css`        | **Novo.** Sistema visual do portal (hero, KPIs, tabela, painel, responsivo)   |
| `frontend/src/pages/Dashboard/clientDashboard.html`       | Novo cabeçalho, separadores, Resumo Executivo e uniformização dos restantes    |
| `frontend/src/pages/Dashboard/clientDashboard.js`         | Hero alimentado pelos dados da obra, estado/prazos, tabela em cartões e abas   |

Total: **3 ficheiros, +1792 / −336 linhas** (sem contar com este relatório).

## 5. Verificação realizada

- `node --check` ao módulo `clientDashboard.js` — sem erros de sintaxe.
- Estrutura de tags do HTML validada (sem tags desequilibradas).
- Pré-visualização em navegador (Chrome headless) a 390, 820 e 1440 px: `scrollWidth` igual à largura do viewport nos três tamanhos e revisão visual das capturas de ecrã.
- Verificação das ações dos cartões (filtro + PDF/Excel + expansão numa só linha em desktop).

**Limitações:** não foi possível autenticar com uma conta de cliente real neste ambiente, pelo que o fluxo com dados da API (carregamento, filtro por obra e exportações) não foi exercitado de ponta a ponta; a validação visual usou o mesmo HTML/CSS com dados de exemplo. Os separadores **Armazém** e **Contactos** mantêm, por agora, a estrutura visual anterior.

## 6. Próximos passos sugeridos

1. Aplicar o mesmo sistema visual aos separadores Armazém e Contactos.
2. Adicionar estados de carregamento (skeleton) nos cartões do Resumo Executivo.
3. Validar o fluxo completo com uma conta de cliente e dados reais (incluindo exportação PDF/Excel).
