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
import { toast } from "../ui.js";
const podeOperar = () => can("stock", "manage") || can("logistica", "edit");


const S = { dados: null, erro: null, e: "A", cfg: null, mud: {}, desde: null };
const podeConfig = () => can("stock", "manage") || can("logistica", "edit");

/** S6: que categorias entram em stock — tipo de compra e armazém por defeito — e a data de arranque. */
function secCategorias() {
  const c = S.cfg;
  if (!c) return "";
  if (c.erro) return `<p class="fx2-mut">Categorias: ${esc(c.erro)}</p>`;
  const ed = podeConfig();
  const v = (k) => ({ tipo: k.tipo, armazemId: k.armazemId, ...(S.mud[k.id] || {}) });
  const armOps = (sel) => `<option value="">— armazém —</option>${c.armazens.map((a) => `<option value="${esc(a.id)}"${sel === a.id ? " selected" : ""}>${esc(a.name)}${a.project?.code ? ` · ${esc(a.project.code)}` : ""}</option>`).join("")}`;
  const n = Object.keys(S.mud).length + (S.desde && S.desde !== c.desde ? 1 : 0);
  return `<section class="fx2-blk" style="margin-top:14px"><h3 class="f0-h3">Categorias que Entram em Stock</h3>
    <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin:0 0 8px"><span class="fx2-mut">Controlo de stock a partir de</span>
      ${ed ? `<input type="date" class="finance-input" data-cfgdesde value="${esc(S.desde || c.desde)}" style="width:auto">` : `<b>${esc(c.desde)}</b>`}
      <span class="fx2-mut t3-small">(compras pagas antes desta data não pedem entrada)</span>
      ${ed && n ? `<button type="button" class="finance-btn finance-btn--sm finance-btn--primary" data-cfgsave style="margin-left:auto">Gravar (${n})</button>` : ""}</div>
    <p class="fx2-mut t3-small" style="margin:0 0 8px">O <b>tipo de compra</b> define o tratamento: Mercadoria vai para o Armazém Geral; Material de Obra vai direto para o armazém da obra do pedido;
      Ferramentas e Equipamentos para o Armazém de Ferramentas (os equipamentos registam-se também no Imobilizado); Consumíveis para o Auxiliar; Informática para o seu armazém.
      «Não entra em stock» é custo direto na compra. Ao escolher o tipo, o armazém por defeito é proposto.</p>
    <div class="fx2-tw"><table class="fx2-t"><thead><tr><th>Categoria</th><th class="r">Produtos</th><th>Tipo de Compra</th><th>Armazém por Defeito</th></tr></thead><tbody>${c.categorias
      .map((k) => {
        const x = v(k);
        const semArm = !x.tipo || x.tipo === "NAO_ENTRA";
        return `<tr><td><b>${esc(k.nome)}</b></td><td class="r">${k.produtos || "—"}</td>
          <td>${ed ? `<select class="finance-input" data-cfgtipo="${esc(k.id)}"><option value="">— por definir —</option>${c.tipos.map((t) => `<option value="${t.k}"${x.tipo === t.k ? " selected" : ""}>${esc(t.l)}</option>`).join("")}</select>` : esc(c.tipos.find((t) => t.k === x.tipo)?.l || "—")}</td>
          <td>${semArm ? '<span class="fx2-mut">—</span>' : x.tipo === "MATERIAL_OBRA" ? `${ed ? `<select class="finance-input" data-cfgarm="${esc(k.id)}">${armOps(x.armazemId).replace("— armazém —", "o armazém da obra do pedido")}</select>` : '<span class="fx2-mut">o armazém da obra do pedido</span>'}` : ed ? `<select class="finance-input" data-cfgarm="${esc(k.id)}">${armOps(x.armazemId)}</select>` : esc(c.armazens.find((a) => a.id === x.armazemId)?.name || "—")}</td></tr>`;
      })
      .join("") || '<tr><td colspan="4" class="fx2-mut">Não há categorias de produtos no catálogo.</td></tr>'}</tbody></table></div>
    ${c.categoriasDoCatalogo ? "" : '<p class="fx2-mut t3-small" style="margin:6px 0 0">O catálogo ainda não tem categorias (RG2 Categorias de Produtos e Serviços): usam-se as categorias de base dos produtos. Quando houver categorias no catálogo, passam a ser essas.</p>'}
    ${c.hist?.length ? `<details class="t3-small" style="margin-top:6px"><summary>Histórico (${c.hist.length})</summary><ul style="margin:4px 0 0 16px">${c.hist.map((h) => `<li>${esc(String(h.d).slice(0, 10).split("-").reverse().join("/"))} · ${esc(h.por || "")} — ${esc(h.t)}</li>`).join("")}</ul></details>` : ""}
  </section>`;
}

async function lerCfg() {
  try {
    S.cfg = await apiRequest("/compras-stock/config");
    S.mud = {};
    S.desde = null;
  } catch (e) {
    S.cfg = { erro: e.data?.message || e.message };
  }
  desenhar();
}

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
    ${c.local || c.responsavel ? `<div class="fx2-mut sarm-sub" title="${esc([c.local, c.responsavel].filter(Boolean).join(" · "))}">${c.local ? `📍 ${esc(c.local)}` : ""}${c.local && c.responsavel ? " · " : ""}${c.responsavel ? `👤 ${esc(c.responsavel)}` : ""}</div>` : ""}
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
    ${secCategorias()}
    <p class="fcal-nota">Os armazéns criam-se e configuram-se (local, responsável) em <a href="/registos/armazens">Configurar Armazéns</a>.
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
  root().addEventListener("click", async (e) => {
    const b = e.target.closest("[data-oparm]");
    if (b) abrirOperacao({ tipo: b.dataset.oparm, onSaved: recarregar });
    if (e.target.closest("[data-cfgsave]")) {
      try {
        await apiRequest("/compras-stock/config", { method: "PUT", body: { cats: S.mud, ...(S.desde ? { desde: S.desde } : {}) } });
        toast("Categorias gravadas.", { type: "success" });
        await lerCfg();
      } catch (er) {
        toast(er.data?.message || er.message || "Não foi possível gravar.", { type: "error" });
      }
    }
  });
  root().addEventListener("change", (e) => {
    const t = e.target;
    const cat = (id) => S.cfg.categorias.find((k) => k.id === id);
    if (t.dataset.cfgdesde !== undefined) {
      S.desde = t.value;
      return desenhar();
    }
    if (t.dataset.cfgtipo) {
      const id = t.dataset.cfgtipo;
      const atual = { tipo: cat(id).tipo, armazemId: cat(id).armazemId, ...(S.mud[id] || {}) };
      S.mud[id] = { tipo: t.value, armazemId: atual.armazemId || S.cfg.sugestoes[t.value] || "" };
      return desenhar();
    }
    if (t.dataset.cfgarm) {
      const id = t.dataset.cfgarm;
      S.mud[id] = { tipo: cat(id).tipo, ...(S.mud[id] || {}), armazemId: t.value };
      return desenhar();
    }
  });
  lerCfg();
  desenhar();
  try {
    S.dados = await apiRequest("/compras-stock/armazens");
  } catch (e) {
    S.erro = e.message;
  }
  desenhar();
}
