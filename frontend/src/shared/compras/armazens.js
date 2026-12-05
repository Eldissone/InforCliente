/**
 * Stock › Armazéns — o `V.sarmg` do protótipo.
 *
 * Um cartão por armazém: valor em stock, artigos com quantidade e movimentos do
 * mês. Filtro Ativos / Inativos / Todos e o valor total dos ativos. Clicar num
 * cartão abre o Stock por Armazém desse armazém. As entradas, transferências e
 * saídas registam-se nos Movimentos (o registo direto a partir daqui é da Fase B).
 */

import { apiRequest } from "../../services/api.js";
import { esc, fmt, vazio, erro, root, chip, ligar } from "./ui.js";
import { botoesOperacoes, abrirOperacao } from "./operacaoArmazem.js";
import { can } from "../permissions.js";
const podeOperar = () => can("stock", "manage") || can("logistica", "edit");


const S = { dados: null, erro: null, e: "A" };

const ICO = { CENTRAL: "warehouse", SITE: "construction", CLIENT: "handshake" };
const TIPO = { CENTRAL: "Armazém Central", SITE: "Armazém da Obra", CLIENT: "Armazém do Cliente" };

function cartao(c, i) {
  return `<a class="sarm-card${c.ativo ? "" : " is-off"}" href="/compras/stock-armazem?armazem=${encodeURIComponent(c.id)}" title="Ver o stock deste armazém">
    <div class="sarm-top">
      <span class="fx2-mut">Armazém ${i + 1}</span>
      <span class="fcal-pill ${c.ativo ? "fcal-pill--good" : "fcal-pill--slate"}">${c.ativo ? "ativo" : "inativo"}</span>
    </div>
    <div class="sarm-nome"><span class="material-symbols-outlined" aria-hidden="true">${ICO[c.tipo] || "warehouse"}</span><b title="${esc(c.nome)}">${esc(c.nome)}</b></div>
    <div class="fx2-mut sarm-sub" title="${esc(c.obra || "")}">${esc(c.obra || TIPO[c.tipo] || "")}</div>
    <dl class="sarm-num">
      <div><dt>Valor em stock</dt><dd>${fmt(c.valor)}</dd></div>
      <div><dt>Artigos</dt><dd>${c.artigos}</dd></div>
      <div><dt>Mov. no mês</dt><dd>${c.movMes}</dd></div>
    </dl>
    <div class="fx2-mut sarm-foot">${c.movHoje ? `${c.movHoje} movimento(s) hoje` : c.movMes ? "sem movimentos hoje" : "Sem movimentos"}</div>
  </a>`;
}

function desenhar() {
  const el = root();
  if (S.erro) return (el.innerHTML = erro(S.erro));
  if (!S.dados) return (el.innerHTML = vazio("A carregar…"));
  const { cards, ativos, inativos, totalAtivos, movHoje } = S.dados;
  const L = cards.filter((c) => (S.e === "A" ? c.ativo : S.e === "I" ? !c.ativo : true));
  el.innerHTML = `
    <div class="fcal-filtros" style="align-items:center">
      ${chip("e", "A", S.e, "Ativos", ativos)}
      ${chip("e", "I", S.e, "Inativos", inativos)}
      ${chip("e", "T", S.e, "Todos", cards.length)}
      <span class="fx2-mut" style="margin-left:auto"> ${movHoje ? `${movHoje} movimento(s) hoje` : "Sem movimentos hoje"}</span>
      <a class="fcal-todos" href="/compras/movimentos-armazem">Movimentos →</a>
    </div>
    ${podeOperar() ? `<div style="display:flex;gap:4px;flex-wrap:wrap;margin:0 0 10px">${botoesOperacoes(["ENTRADA", "TRANSFERENCIA", "SAIDA"])}</div>` : ""}
    <p style="margin:0 0 10px">Valor total em stock (ativos): <b>${fmt(totalAtivos)}</b></p>
    ${L.length ? `<div class="sarm-grid">${L.map(cartao).join("")}</div>` : vazio("Nenhum armazém com este filtro.")}
    <p class="fcal-nota">Os armazéns criam-se e configuram-se em <a href="/registos/armazens">Configurar Armazéns</a>.
      O material em stock não é custo: o custo nasce na saída, ao custo médio de cada armazém.</p>`;
}

async function recarregar() {
  try {
    S.dados = await apiRequest("/compras-stock/armazens");
  } catch (e) {
    S.erro = e.message;
  }
  desenhar();
}

export async function render() {
  ligar(S, desenhar);
  root().addEventListener("click", (e) => {
    const b = e.target.closest("[data-oparm]");
    if (b) abrirOperacao({ tipo: b.dataset.oparm, onSaved: recarregar });
  });
  desenhar();
  try {
    S.dados = await apiRequest("/compras-stock/armazens");
  } catch (e) {
    S.erro = e.message;
  }
  desenhar();
}
