# Relatório de melhorias — Portal do Cliente

**Data:** 7 de dezembro de 2026
**Âmbito:** todas as páginas do portal do cliente — Resumo Executivo, Documentação, Obra, Armazém, Galeria e Contactos
**Página:** `/Dashboard/clientDashboard`

---

## 1. Objetivo

Melhorar a experiência e a apresentação de **todas as seis páginas** do portal do cliente: mais claro, mais organizado, com hierarquia visual forte e totalmente responsivo (telemóvel, tablet e desktop).

Nesta fase o trabalho foi além do Resumo Executivo: Armazém, Galeria e Contactos foram redesenhados de raiz e o sistema visual foi uniformizado e suavizado em todas as páginas.

## 2. Como testar

| URL                                        | O que mostra                                                      |
| ------------------------------------------ | ----------------------------------------------------------------- |
| `/Dashboard/clientDashboard`               | Dados reais da conta de cliente                                   |
| `/Dashboard/clientDashboard?demo=1`        | Dados de exemplo (3 obras completas, ficheiros, diário, armazém e galeria) |
| `/Dashboard/clientDashboard?demo=1&slow=1` | O mesmo, com atraso artificial para observar os skeletons         |

O modo demonstração continua disponível por URL, mas **sem qualquer faixa ou aviso visível** — a página apresenta-se como o portal real. Nada é gravado na base de dados.

## 3. Commits

| Commit    | Mensagem                                                                              | Conteúdo                                                                                         |
| --------- | ------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| `9135fab` | `feat(portal-cliente): redesenha o Resumo Executivo e a navegação do portal`            | Cabeçalho, separadores e Resumo Executivo                                                         |
| `58d3acb` | `feat(portal-cliente): unifica o visual dos separadores Obra, Documentação e Galeria`   | Cartões e barras de ações/filtros consistentes                                                    |
| `1e6dbe2` | `feat(portal-cliente): modo demonstração com dados de exemplo`                         | Dados falsos realistas para testar tudo sem tocar na base de dados                               |
| `c0af8e0` | `feat(portal-cliente): redesenha Documentação e Obra com skeletons`                    | Lista de ficheiros, ficha da obra, tabelas móveis, diário em cartões e skeletons                  |
| `e5e89e3` | `docs: atualiza relatório com Documentação, Obra e modo demo`                          | Relatório da fase anterior                                                                        |
| `c1e67d8` | `feat(portal-cliente): redesenha as seis páginas do portal`                            | Armazém, Galeria, Contactos, paleta suavizada, modal de obra, separadores móveis e fotografias demo |
| `8985ec3` | `fix(cabecalho): evita sobreposição no telemóvel`                                      | Barra compacta em ecrãs pequenos, botão “Sair” só com ícone e marca reduzida abaixo dos 380 px   |

## 4. O que mudou

### 4.1 Linguagem visual (todas as páginas)

- **Azul forte removido dos nomes e títulos.** O nome no cabeçalho e os títulos usam agora tinta escura; o azul ficou reservado para pequenos realces.
- Paleta mais sóbria: azul-aço `#2b4a72`, tinta `#101a29`, cinzas frios e verde suave para valores positivos.
- **Separadores** com indicador branco sobre barra cinza-clara (em vez de azul sólido).
- Cabeçalho, botões, chips e ícones com menos contraste agressivo.
- **No telemóvel os separadores passam a uma linha deslizante** com ícone + nome, em vez da grelha de duas linhas.
- **Seletor de obra** deixa de ser um `<select>` nativo: abre um **modal próprio** (folha inferior no telemóvel) com cartões por obra, localização, referência, percentagem de avanço e marcação da obra ativa.
- **Faixa “Modo demonstração” removida** por completo (HTML, CSS e arranque).
- **Cabeçalho global compactado no telemóvel:** o sino de notificações já não se sobrepõe ao nome “Cliente”; “Sair” fica só com ícone e, abaixo dos 380 px, a marca encolhe. A 320 px o atalho de perfil é ocultado.

### 4.2 Resumo Executivo

- Hero com estado da obra, anel de avanço, prazos e equipa.
- Quatro KPI financeiros e resumo contratual (cartões em telemóvel).
- Painel de segurança e equipa.

### 4.3 Documentação

- Lista de pastas/ficheiros com ícones por tipo, tamanho, data, contagens e migalhas.
- Navegação por pasta com teclado e pré-visualização de PDF/imagem.
- Estados vazio, erro e carregamento.

### 4.4 Obra

- Ficha “Dados da obra” com localização, referência, empreiteiro, datas e direção.
- Grupos ordenados pela ordem do orçamento (WBS).
- Tabela compacta em telemóvel (Item + % com “Previsto · Executado” sob cada linha).
- Diário de execução em cartões no telemóvel.

### 4.5 Armazém (novo)

- Cabeçalho editorial com resumo (“8 artigos · 6 entradas registadas”).
- **Três indicadores**: artigos, total recebido e saldo (cartão escuro).
- Alternador **Inventário / Diário de armazém** em segmento.
- **Inventário** em lista com imagem, referência, armazém, unidade, previsto, entradas e saldo; em telemóvel as colunas secundárias passam para baixo do nome.
- **Diário** com data, técnico, material, quantidade, motorista/viatura e estado; em telemóvel cada entrada vira um cartão.
- Pesquisa por material, motorista ou viatura.
- Skeletons nos indicadores e nas duas listas; estados vazios próprios.
- O portal do cliente é apenas de leitura: foram removidos os botões de gestão de materiais/novas operações.

### 4.6 Galeria (novo)

- Cabeçalho com contagem de fotografias e filtros de data/material.
- **Grelha de fotografias** (4 colunas em desktop, 3 em tablet, 2 em telemóvel), agrupada por “Hoje / Ontem / Última semana / Anteriormente”.
- Cada fotografia abre em lightbox; cartões com zoom no hover e foco por teclado.
- Skeletons em grelha e estado vazio.

### 4.7 Contactos (novo)

- Cartão de destaque da **direção de obra** (escuro, com iniciais, telefone e email acionáveis por `tel:`/`mailto:`).
- **Equipa de acompanhamento** em cartões com iniciais, função, telefone e email.
- Contagem de contactos e estado vazio.
- A equipa aparece apenas quando está associada à obra (é o caso dos dados de exemplo).

### 4.8 Skeletons

Skeletons em todas as páginas: hero e KPIs do Resumo, lista de Documentação, ficha/tabelas/diário da Obra, indicadores e listas do Armazém, grelha da Galeria e cartões de Contactos.

## 5. Ficheiros

| Ficheiro                                             | Alteração                                                                                     |
| ---------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| `frontend/src/assets/styles/pages/client-exec.css`    | Sistema visual de todas as páginas, paleta suavizada, armazém, galeria, contactos, modal e responsivo |
| `frontend/src/pages/Dashboard/clientDashboard.html`   | Cabeçalho, seis secções, skeletons e novo seletor de obra                                      |
| `frontend/src/pages/Dashboard/clientDashboard.js`     | Dados e render de todas as secções, modal de obra, skeletons e estados                        |
| `frontend/src/shared/portalDemo.js`                   | Dados de exemplo (obras, ficheiros, diário, armazém e fotografias)                            |
| `frontend/src/assets/images/demo/*.jpg`               | Quatro fotografias de obra usadas na demonstração da galeria                                  |

## 6. Verificação realizada

- **Sessão real** com a conta de cliente (login → seleção de obra → portal), três obras.
- **Seis separadores** percorridos em modo demo: Resumo, Documentação, Obra, Armazém (diário e inventário), Galeria e Contactos.
- **Modal de obra** validado em telemóvel: abre, lista as três obras, seleciona outra obra e fecha; o cabeçalho, o nome da obra e os dados passam a refletir a escolha.
- **Responsividade:** 1440, 820, 390 e 360 px em todas as páginas, sem scroll horizontal (`scrollWidth === innerWidth`). O cabeçalho foi verificado a 390, 360 e 320 px sem elementos sobrepostos.
- **Skeletons** observados com `?demo=1&slow=1` nas três páginas novas.
- **Modo real** (sem demo) também validado: Armazém sem movimentos, Galeria sem fotografias e Contactos com direção, com estados vazios corretos e sem erros de JavaScript.
- Interpretação de sintaxe (`node --check`) sem erros nos módulos alterados.

**Limitações / notas:**

- O backend devolve **500** em `/notifications?unreadOnly=true` e **403** em `/daily-plans` para o perfil cliente; são comportamentos anteriores e não afetam o layout.
- As fotografias da demonstração são imagens locais de exemplo (`assets/images/demo`); noutro ambiente continuam a funcionar porque são servidas pelo frontend.
- Os separadores **Galeria do Armazém** continuam disponíveis na estrutura, mas não têm entrada própria na navegação do cliente.

## 7. Próximos passos sugeridos

1. Corrigir o 500 de notificações e o 403 de `daily-plans` no backend.
2. Criar uma conta de demonstração permanente com dados de seed, em vez do parâmetro `?demo=1`.
3. Adicionar um teste automático de regressão visual das seis páginas nas três larguras principais.
