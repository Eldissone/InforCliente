# Relatório de melhorias — Portal do Cliente

**Data:** 7 de dezembro de 2026
**Âmbito:** páginas do cliente (portal) — Resumo Executivo, Documentação e Obra
**Página:** `/Dashboard/clientDashboard`

---

## 1. Objetivo

Melhorar a experiência e a apresentação do portal do cliente: mais claro, mais organizado, com hierarquia visual forte e totalmente responsivo (telemóvel, tablet e desktop). O trabalho começou pelo **Resumo Executivo** e avançou para **Documentação (Arquivos)** e **Obra**, com estados de carregamento (skeletons) nas três páginas.

Como os dados reais da conta de cliente têm valores financeiros a zero, sem ficheiros e sem histórico, foi criado um **modo demonstração** com dados falsos para validar tudo visualmente — sem escrever nada na base de dados.

## 2. Como testar

| URL                                         | O que mostra                                                     |
| ------------------------------------------- | ---------------------------------------------------------------- |
| `/Dashboard/clientDashboard`                | Dados reais da conta de cliente                                  |
| `/Dashboard/clientDashboard?demo=1`         | Dados de exemplo (3 obras completas, ficheiros, diário, histórico) |
| `/Dashboard/clientDashboard?demo=1&slow=1`  | O mesmo, com atraso artificial para observar os skeletons        |
| `/Dashboard/clientDashboard?demo=0`         | Força os dados reais (sai do modo demonstração)                  |

O modo demonstração é identificado por uma faixa no topo (“Modo demonstração — nada é gravado na sua conta”) com o botão **Sair do modo demo**. A flag não fica guardada: desaparece ao remover `?demo=1` do URL.

## 3. Commits

| Commit    | Mensagem                                                                              | Conteúdo                                                                                     |
| --------- | ------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| `9135fab` | `feat(portal-cliente): redesenha o Resumo Executivo e a navegação do portal`            | Cabeçalho, separadores e Resumo Executivo (hero, KPIs, resumo contratual, segurança/equipa)   |
| `58d3acb` | `feat(portal-cliente): unifica o visual dos separadores Obra, Documentação e Galeria`   | Cartões e barras de filtros/ações consistentes                                                |
| `1e6dbe2` | `feat(portal-cliente): modo demonstração com dados de exemplo`                         | `portalDemo.js`: dados falsos realistas apenas com `?demo=1`, sem tocar na base de dados      |
| `c0af8e0` | `feat(portal-cliente): redesenha Documentação e Obra com skeletons`                    | Lista de ficheiros, ficha da obra, tabelas móveis, diário em cartões e skeletons nas 3 páginas |
| _(este)_  | `docs: atualiza relatório de melhorias do portal do cliente`                           | Este relatório                                                                                |

## 4. O que mudou

### 4.1 Resumo Executivo (fase 1)

- **Hero da obra** com nome, estado calculado (Em execução / Prazo excedido / Concluída), localização, referência, empreiteiro, anel de avanço físico e datas com prazo restante.
- **Quatro KPI financeiros** com ícone, cor de acento, valor em Kz + moeda secundária e barra de progresso de pagamento.
- **Resumo contratual** em tabela com barras por grupo; em telemóvel cada linha vira um cartão com rótulos.
- **Segurança e equipa** em painel lateral com números grandes e notas de contexto.

### 4.2 Documentação (Arquivos)

- Cabeçalho editorial com contagem de **pastas** e **ficheiros** da pasta atual.
- Lista substituída por linhas tipo ficha: ícone por tipo (PDF, imagem, folha de cálculo, desenho CAD, documento), nome, categoria, tamanho e data.
- Migalhas de pão em pílulas (Geral → pasta), com navegação e teclado (Enter/Espaço).
- Estado vazio próprio e erro de carregamento com ícone.
- Skeleton com 5 linhas enquanto os ficheiros carregam.

### 4.3 Obra

- Nova ficha **Dados da obra**: localização, referência, empreiteiro, início, conclusão prevista e direção de obra.
- Tabela do **Resumo Contratual Detalhado** com grupos ordenados pela ordem do orçamento (WBS), não por ordem alfabética.
- Em telemóvel a tabela esconde as colunas de valores e mostra “Previsto · Executado” sob cada tarefa, ficando apenas com **Item + % Total**.
- **Diário de Execução** transformado em cartões no telemóvel (data, tarefa, executado no dia, total acumulado e responsável), sem scroll horizontal.
- Datas passam a “12 fev 2026” (mais legível) e a localização evita repetir a região quando já está incluída (“Talatona, Luanda · Luanda” → “Talatona, Luanda”).
- Skeletons nas duas tabelas durante o carregamento.

### 4.4 Skeletons (três páginas)

- Componente visual `cd-skeleton` com brilho suave e variações para linhas, ícones, títulos e blocos escuros.
- Resumo Executivo: hero, KPIs e resumo contratual.
- Documentação: lista de ficheiros.
- Obra: ficha, resumo detalhado e diário.
- Respeita `prefers-reduced-motion` (sem animação quando o utilizador pede menos movimento).

### 4.5 Correções de UX encontradas nos testes

- Migalhas e botões mostravam só o ícone no telemóvel por uma regra global (`btn-text-long`) — corrigido apenas no portal.
- Tabela detalhada e diário deixavam colunas fora do ecrã — resolvido com vista compacta/cartões.
- Unidade de medida no diário separava-se do valor (“+240 … m2”) — agrupada.
- Botão “Ver detalhado” voltou a mostrar o texto em mobile.

## 5. Ficheiros

| Ficheiro                                            | Alteração                                                                        |
| --------------------------------------------------- | --------------------------------------------------------------------------------- |
| `frontend/src/assets/styles/pages/client-exec.css`   | Sistema visual do portal: hero, KPIs, tabelas, ficheiros, ficha, skeletons, responsivo |
| `frontend/src/pages/Dashboard/clientDashboard.html`  | Novo cabeçalho, separadores, Resumo Executivo, Documentação, Obra, skeletons      |
| `frontend/src/pages/Dashboard/clientDashboard.js`    | Dados do hero/ficha, listas de ficheiros, tabelas móveis, estados e skeletons     |
| `frontend/src/shared/portalDemo.js`                  | **Novo.** Modo demonstração com dados falsos (`?demo=1`)                          |

## 6. Verificação realizada

- **Sessão real** com a conta de cliente fornecida (login → seleção de obra → portal), três obras visíveis.
- **Modo demonstração** validado de ponta a ponta: KPIs, hero, 4 grupos contratuais, 13 linhas detalhadas, 6 registos de diário, 3 pastas + 7 ficheiros, navegação para dentro de pasta e pré-visualização de PDF (painel abre com o documento).
- **Skeletons** capturados com `?demo=1&slow=1`.
- **Responsividade:** 390 px, 820 px e 1440 px nas três páginas, com `scrollWidth` igual à largura do viewport (sem scroll horizontal).
- `node --check` aos módulos alterados — sem erros de sintaxe.
- Modo real (sem demo) também validado: ficha da obra, tabela detalhada e estados vazios de ficheiros/diário.

**Limitações / notas:**

- O backend devolve **500** em `/notifications?unreadOnly=true` e **403** em `/daily-plans` para o perfil cliente; são comportamentos anteriores a este trabalho e não afetam o layout (ficam registados na consola). No modo demo, `/daily-plans` com obras fictícias já não é chamado.
- A pré-visualização em modo demo usa ficheiros PDF/imagem existentes no servidor local; noutro ambiente esses exemplos podem não existir.
- Os separadores **Armazém** e **Contactos** mantêm, por agora, a estrutura visual anterior.

## 7. Próximos passos sugeridos

1. Aplicar o mesmo sistema visual aos separadores Armazém e Contactos.
2. Corrigir o 500 de notificações e o 403 de `daily-plans` no backend.
3. Substituir o modo demonstração por dados de seed definitivos, se se quiser uma conta de demonstração permanente.
