/**
 * Receções / Entradas por Confirmar (protótipo S2; plano v746 Fase D).
 *
 * As compras já pagas de produtos que entram em stock pedem a entrada no armazém. Confirma-se a
 * quantidade que chegou e o armazém (o sugerido vem da categoria do produto; Material de Obra →
 * armazém da obra). Só dá entrada com a fatura anexada ao pedido. «Não entra» tira a linha, com o
 * motivo. Servidor: `GET /compras-stock/rececoes`, `POST …/:itemId/entrada`, `POST …/:itemId/nao-entra`.
 */

import { apiRequest } from "../../services/api.js";
import { toast } from "../ui.js";
import { can } from "../permissions.js";
import { esc, fmt, fmtData, fmtQ, vazio, erro, root, chip, norm, pesquisa, ligar } from "./ui.js";
import { abrirLateral } from "../finance/janelaLateral.js";

const S = { d: null, erro: null, g: "prod", q: "" };
const pode = () => can("stock", "manage") || can("logistica", "edit");
const armNome = (a) => `${a.name}${a.project ? ` · ${a.project.referencia || a.project.code}` : ""}`;

function desenhar() {
  const el = root();
  if (S.erro) return (el.innerHTML = erro(S.erro));
  if (!S.d) return (el.innerHTML = vazio("A carregar…"));
  const { linhas, contagem, desde, armazens } = S.d;
  const q = norm(S.q).trim();
  const L = linhas.filter((l) => (S.g === "prod" ? l.produtoId : S.g === "ligar" ? !l.produtoId : l.precisaFatura) && (!q || norm([l.pedido, l.fornecedor, l.descricao, l.produto].join(" ")).includes(q)));
  const ed = pode();
  el.innerHTML = `
    <div class="fcal-filtros" style="align-items:center">
      ${chip("g", "prod", S.g, "Por receber", contagem.comProduto)}
      ${chip("g", "ligar", S.g, "Por ligar ao catálogo", contagem.porLigar)}
      ${chip("g", "fatura", S.g, "Sem fatura", contagem.semFatura)}
      ${pesquisa(S, "pedido, fornecedor, produto…")}
      <span class="fx2-mut t3-small" style="margin-left:auto">Controlo de stock a partir de <b>${fmtData(desde)}</b> — <a href="/compras/armazens">mudar</a></span>
    </div>
    ${
      L.length
        ? `<div class="fx2-tw"><table class="fx2-t"><thead><tr><th>Pago em</th><th>Pedido</th><th>Fornecedor</th><th>Produto</th><th class="r">Pedida</th><th class="r">Por receber</th><th class="r">Custo unit.</th><th>Armazém sugerido</th><th></th></tr></thead><tbody>${L.map(
            (l) => `<tr><td>${fmtData(l.pagoEm)}</td><td><a class="t3-lnk" href="/Financeiro/novoPedido?id=${encodeURIComponent(l.pedidoId)}" target="_blank" rel="noopener"><b>${esc(l.pedido)}</b></a></td>
              <td class="t3-small">${esc(l.fornecedor)}</td>
              <td>${esc(l.descricao)}${l.produto && norm(l.produto) !== norm(l.descricao) ? `<div class="t3-small fx2-mut">catálogo: ${esc(l.produto)}</div>` : ""}${!l.produtoId ? '<div class="t3-small" style="color:#b45309">sem produto do catálogo</div>' : ""}${l.semCategoria ? '<div class="t3-small fx2-mut">categoria por configurar</div>' : ""}</td>
              <td class="r">${fmtQ(l.pedida)} ${esc(l.un)}</td><td class="r"><b>${fmtQ(l.falta)}</b></td><td class="r">${fmt(l.custo)}</td>
              <td class="t3-small">${esc(armazens.find((a) => a.id === l.armazemSugerido) ? armNome(armazens.find((a) => a.id === l.armazemSugerido)) : "—")}</td>
              <td style="white-space:nowrap">${
                ed
                  ? `${l.precisaFatura ? '<span class="fcal-pill fcal-pill--warn" title="Anexe a fatura ao pedido no Centro de Pagamentos">falta a fatura</span>' : `<button type="button" class="finance-btn finance-btn--sm finance-btn--primary" data-rcok="${esc(l.itemId)}">Dar entrada</button>`}
                     <button type="button" class="t2-mini" data-rcnao="${esc(l.itemId)}" title="Não entra em stock (ex.: consumido logo)">não entra</button>`
                  : ""
              }</td></tr>`
          ).join("")}</tbody></table></div>`
        : vazio(linhas.length ? "Nada com este filtro." : "Não há compras pagas por receber.")
    }
    <p class="fcal-nota">Compras já pagas (Sede, Obra, Frota) de produtos das categorias que entram em stock. Confirme a quantidade que chegou e o armazém:
      só depois fica em stock, ao custo da compra (sem IVA). O custo na obra nasce na saída. Só dá entrada com a fatura anexada ao pedido
      (as linhas sem comprovativo dispensam). As categorias configuram-se em <a href="/compras/armazens">Armazéns › Categorias que Entram em Stock</a>.</p>`;
}

function abrirEntrada(l) {
  const o = { quantidade: l.falta, armazemId: l.armazemSugerido || "", produtoId: l.produtoId || "", data: new Date().toISOString().slice(0, 10), guia: "", qp: "" };
  abrirLateral({
    kicker: "Entrada em stock",
    titulo: l.descricao,
    subtitulo: `${l.pedido} · ${l.fornecedor} · pedida ${fmtQ(l.pedida)} ${l.un} · já recebida ${fmtQ(l.recebida)}`,
    largura: "min(640px, 60vw)",
    corpo: `<div data-rcb></div>`,
    onRender: ({ panel, close }) => {
      const b = panel.querySelector("[data-rcb]");
      const desenharE = () => {
        const qp = norm(o.qp).trim();
        const cand = !l.produtoId && qp ? S.d.produtos.filter((p) => norm(`${p.sku || ""} ${p.name}`).includes(qp)).slice(0, 10) : [];
        b.innerHTML = `<section class="dsr-sec"><div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
          ${
            l.produtoId
              ? ""
              : `<label style="grid-column:1/-1"><span>Produto do catálogo *</span><input class="finance-input" data-rcq value="${esc(o.qp)}" placeholder="procurar por nome ou código">
                 ${o.produtoId ? `<div class="t3-small">Escolhido: <b>${esc(S.d.produtos.find((p) => p.id === o.produtoId)?.name || "")}</b></div>` : ""}
                 ${cand.map((p) => `<button type="button" data-rcp="${esc(p.id)}" style="display:block;border:0;background:none;padding:2px 0;cursor:pointer;text-align:left">${esc(p.sku ? `${p.sku} · ` : "")}${esc(p.name)}</button>`).join("")}</label>`
          }
          <label><span>Quantidade recebida *</span><input class="finance-input" type="number" min="0" step="any" data-rck="quantidade" value="${esc(o.quantidade)}"></label>
          <label><span>Data de entrada</span><input class="finance-input" type="date" data-rck="data" value="${esc(o.data)}"></label>
          <label style="grid-column:1/-1"><span>Armazém *</span><select class="finance-input" data-rck="armazemId"><option value="">— escolher —</option>${S.d.armazens.map((a) => `<option value="${esc(a.id)}"${o.armazemId === a.id ? " selected" : ""}>${esc(armNome(a))}</option>`).join("")}</select></label>
          <label style="grid-column:1/-1"><span>Guia de remessa n.º</span><input class="finance-input" data-rck="guia" value="${esc(o.guia)}"></label>
        </div><p class="t3-small fx2-mut" style="margin:6px 0 0">Entra ao custo da compra: ${fmt(l.custo)} por ${esc(l.un)} (sem IVA). Pode receber em parte: o resto fica por receber.</p></section>
        <p class="dsr-err" data-rcerr></p><div class="dsr-foot"><button type="button" class="finance-btn" data-jlx>Fechar</button><button type="button" class="finance-btn finance-btn--primary" data-rcgo>Dar entrada</button></div>`;
        const qi = b.querySelector("[data-rcq]");
        if (qi && o._foco) {
          qi.focus();
          qi.setSelectionRange(o.qp.length, o.qp.length);
        }
      };
      desenharE();
      b.addEventListener("input", (e) => {
        if (e.target.dataset.rcq !== undefined) {
          o.qp = e.target.value;
          o._foco = true;
          return desenharE();
        }
        if (e.target.dataset.rck) o[e.target.dataset.rck] = e.target.value;
      });
      b.addEventListener("change", (e) => {
        if (e.target.dataset.rck) o[e.target.dataset.rck] = e.target.value;
      });
      b.addEventListener("click", async (e) => {
        const pp = e.target.closest("[data-rcp]");
        if (pp) {
          o.produtoId = pp.dataset.rcp;
          o.qp = "";
          o._foco = false;
          return desenharE();
        }
        if (!e.target.closest("[data-rcgo]")) return;
        try {
          const r = await apiRequest(`/compras-stock/rececoes/${encodeURIComponent(l.itemId)}/entrada`, { method: "POST", body: o });
          if (r.aviso) toast(r.aviso, { type: "info" });
          toast("Entrada registada em stock.", { type: "success" });
          close();
          await carregar();
        } catch (er) {
          b.querySelector("[data-rcerr]").textContent = er.data?.message || er.message || "Não foi possível gravar.";
        }
      });
    },
  });
}

async function carregar() {
  try {
    S.d = await apiRequest("/compras-stock/rececoes");
    S.erro = null;
  } catch (e) {
    S.erro = e.data?.message || e.message;
  }
  desenhar();
}

export async function render() {
  ligar(S, desenhar);
  root().addEventListener("click", async (e) => {
    const ok = e.target.closest("[data-rcok]");
    if (ok) return abrirEntrada(S.d.linhas.find((l) => l.itemId === ok.dataset.rcok));
    const no = e.target.closest("[data-rcnao]");
    if (no) {
      const motivo = window.prompt("Porque não entra em stock? (ex.: consumido logo, devolvido ao fornecedor)", "") || "";
      if (!motivo.trim()) return;
      try {
        await apiRequest(`/compras-stock/rececoes/${encodeURIComponent(no.dataset.rcnao)}/nao-entra`, { method: "POST", body: { motivo } });
        toast("Retirada da lista.", { type: "success" });
        await carregar();
      } catch (er) {
        toast(er.data?.message || er.message, { type: "error" });
      }
    }
  });
  desenhar();
  await carregar();
}
