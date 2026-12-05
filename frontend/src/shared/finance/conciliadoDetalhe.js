/**
 * T2 Conciliação › ver um movimento já conciliado (protótipo v728, `FXDRAW.concver`).
 *
 * Mostra o movimento e o(s) pedido(s) a que está ligado, com:
 *  - «Editar o Pedido N.º» (o formulário do pedido; ao gravar volta à conciliação);
 *  - «+ Anexar Fatura» por pedido;
 *  - a tabela «Faturas associadas» (Fatura · Data · Documento) e, em cada linha,
 *    «Substituir» (o ficheiro) e «Retirar» (do pedido). Fica no histórico do
 *    pedido; o valor do pedido não muda.
 *
 * Usa as rotas que já existem: `GET /purchase-orders/:id`,
 * `POST /purchase-orders/:id/doc/fatura` e `DELETE /purchase-orders/:id/attachments/:attId`.
 */

import { historicoHtml } from "./historicoConciliacao.js";
import { apiRequest, apiUpload } from "../../services/api.js";
import { openModal, toast } from "../ui.js";
import { escapeFinanceHtml as esc } from "../financePage.js";
import { can } from "../permissions.js";

const fmt = (n) => (Number(n) || 0).toLocaleString("pt-PT", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fmtD = (d) => (d ? String(d).slice(0, 10).split("-").reverse().join("/") : "");
const eFatura = (a) => /fatura/i.test(a?.fileName || "");
/** Ícone da fonte Material Symbols (em vez de emojis). */
const ic = (n) => `<span class="material-symbols-outlined fx-ic" aria-hidden="true">${n}</span>`;


/** Ids dos pedidos ligados ao movimento (um, ou vários numa repartição). */
function pedidosDe(m) {
  const ids = (m.reparticao?.pedidos || []).map((p) => p.id).filter(Boolean);
  if (!ids.length && m.purchaseOrderId) ids.push(m.purchaseOrderId);
  return [...new Set(ids)];
}

/** As faturas do pedido: anexos «fatura» com o n.º / tipo / data guardados em `typeData.faturas`. */
function faturasDe(o) {
  const meta = new Map((Array.isArray(o.typeData?.faturas) ? o.typeData.faturas : []).map((f) => [f.attId, f]));
  return (o.requisition?.attachments || [])
    .filter((a) => eFatura(a) || meta.has(a.id))
    .map((a) => ({ att: a, meta: meta.get(a.id) || null }));
}

const escolherFicheiro = () =>
  new Promise((resolve) => {
    const inp = document.createElement("input");
    inp.type = "file";
    inp.accept = "application/pdf,image/*";
    inp.onchange = () => resolve(inp.files?.[0] || null);
    inp.click();
  });

export function abrirConciliado(m, { returnTo = "/Financeiro/conciliacao", onChanged } = {}) {
  const ids = pedidosDe(m);
  if (!ids.length) return;
  const podeAnexar = can("pedidosExtras", "edit") || can("financeiro", "edit") || can("financeiro", "approve");
  let pedidos = null;
  let corpo = null;

  const carregar = async () => {
    try {
      pedidos = await Promise.all(ids.map((id) => apiRequest(`/purchase-orders/${encodeURIComponent(id)}`)));
    } catch (e) {
      corpo.innerHTML = `<p class="finance-empty">Não foi possível abrir o pedido: ${esc(e.message || "")}</p>`;
      return;
    }
    desenhar();
  };

  const desenhar = () => {
    const varios = pedidos.length > 1;
    const linhas = pedidos.flatMap((o) => faturasDe(o).map((f) => ({ o, ...f })));
    const tabela = linhas.length
      ? `<div class="fx2-tw"><table class="fx2-t"><thead><tr><th>Fatura</th><th>Data</th><th>Documento</th><th></th></tr></thead><tbody>${linhas
          .map(
            (x) => `<tr><td><b>${esc(`${x.meta?.tipo || "FT"} ${x.meta?.num || "s/ n.º"}`)}</b>${varios ? ` <span class="fx2-mut">${esc(x.o.number || "")}</span>` : ""}</td>
            <td>${esc(fmtD(x.meta?.data || x.att.createdAt))}</td>
            <td>${x.att.url ? `<a class="t3-lnk" href="${esc(x.att.url)}" target="_blank" rel="noopener">${esc(x.att.fileName || "documento")}</a>` : '<span class="t2-pill t2-warnp">sem ficheiro</span>'}</td>
            <td style="white-space:nowrap;text-align:right">${
              podeAnexar
                ? `<button type="button" class="finance-btn finance-btn--sm" data-cvsub="${esc(x.o.id)}|${esc(x.att.id)}">${ic("sync")} Substituir</button>
                   <button type="button" class="finance-btn finance-btn--sm" style="color:#b91c1c" data-cvdel="${esc(x.o.id)}|${esc(x.att.id)}" title="Retirar esta fatura do pedido">${ic("close")} Retirar</button>`
                : ""
            }</td></tr>`
          )
          .join("")}</tbody></table></div>`
      : '<p class="fx2-mut" style="margin:6px 0">Ainda não há faturas associadas.</p>';
    const botoes = pedidos
      .map(
        (o) =>
          `<a class="finance-btn finance-btn--sm finance-btn--primary" href="/Financeiro/novoPedido?id=${encodeURIComponent(o.id)}&returnTo=${encodeURIComponent(returnTo)}">${ic("edit")} Editar o Pedido ${esc(o.number || "")}</a>` +
          (podeAnexar ? ` <button type="button" class="finance-btn finance-btn--sm" data-cvadd="${esc(o.id)}">${ic("attach_file")} Anexar Fatura${varios ? ` (${esc(o.number || "")})` : ""}</button>` : "")
      )
      .join(" ");
    corpo.innerHTML = `
      <div class="fx2-blk" style="padding:10px 12px">
        ${pedidos
          .map((o) => {
            const ult = (o.history || []).filter((h) => /PAG|CONCIL/i.test(h.action || "")).slice(-1)[0];
            return `<p style="margin:2px 0"><b>${esc(o.number || "")}</b> · ${esc(o.supplierName || o.beneficiary || "—")} · ${esc(o.shortDescription || o.description || "")} · <b>${fmt(o.totalWithTax)} ${esc(o.currency || "AOA")}</b> <span class="fx2-mut">(${esc(o.derivedStatusLabel || o.status || "")})</span></p>${
              ult ? `<p class="fx2-mut t3-small" style="margin:0 0 4px">${esc(ult.notes || ult.action)} — ${esc(ult.userName || "")} ${esc(fmtD(ult.createdAt))}</p>` : ""
            }`;
          })
          .join("")}
        <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:8px">${botoes}</div>
      </div>
      <h3 class="f0-h3" style="margin-top:12px">Faturas associadas</h3>
      ${tabela}
      <p class="fcal-nota">Retirar ou substituir uma fatura fica no histórico do pedido; o valor do pedido não muda. Para o n.º e o valor da fatura use «Editar o Pedido».</p>
      ${historicoHtml(m)}`;
  };

  const anexar = async (orderId, { substituir = null } = {}) => {
    const f = await escolherFicheiro();
    if (!f) return;
    const o = pedidos.find((p) => p.id === orderId);
    const antiga = substituir ? faturasDe(o).find((x) => x.att.id === substituir) : null;
    let num = antiga?.meta?.num || "";
    if (!substituir) num = (window.prompt("N.º da fatura (pode deixar em branco e indicar depois no pedido):", "") || "").trim();
    const fd = new FormData();
    fd.append("file", f);
    fd.append("docType", antiga?.meta?.tipo || "FT");
    if (num) fd.append("docNumber", num);
    if (antiga?.meta?.data) fd.append("docDate", antiga.meta.data);
    else if (m.movementDate) fd.append("docDate", String(m.movementDate).slice(0, 10));
    try {
      toast("A guardar o documento…");
      await apiUpload(`/purchase-orders/${encodeURIComponent(orderId)}/doc/fatura`, fd);
      if (substituir) await apiRequest(`/purchase-orders/${encodeURIComponent(orderId)}/attachments/${encodeURIComponent(substituir)}`, { method: "DELETE" });
      toast(substituir ? "Fatura substituída." : "Fatura anexada.", { type: "success" });
      onChanged?.();
      await carregar();
    } catch (e) {
      toast(e.data?.message || e.message || "Não foi possível gravar.", { type: "error" });
    }
  };

  openModal({
    title: `<span class="rg-kick">CONCILIADO</span><br>Saída de ${fmt(Math.abs(Number(m.amount) || 0))} ${esc(m.currency || "AOA")}<div class="cs-sub">${esc(fmtD(m.movementDate))} · ${esc(m.description || "")}</div>`,
    width: 880,
    contentHtml: '<div data-cv><p class="finance-empty">A carregar…</p></div>',
    primaryLabel: null,
    secondaryLabel: "Fechar",
    onRender: ({ panel }) => {
      corpo = panel.querySelector("[data-cv]");
      corpo.addEventListener("click", async (e) => {
        const t = e.target;
        const add = t.closest("[data-cvadd]");
        if (add) return anexar(add.dataset.cvadd);
        const sub = t.closest("[data-cvsub]");
        if (sub) {
          const [oid, aid] = sub.dataset.cvsub.split("|");
          return anexar(oid, { substituir: aid });
        }
        const del = t.closest("[data-cvdel]");
        if (del) {
          const [oid, aid] = del.dataset.cvdel.split("|");
          const o = pedidos.find((p) => p.id === oid);
          const x = faturasDe(o).find((y) => y.att.id === aid);
          const nome = `${x?.meta?.tipo || "FT"} ${x?.meta?.num || ""}`.trim();
          if (!window.confirm(`Retirar a fatura ${nome} do pedido ${o.number}?\n\nO ficheiro deixa de estar associado ao pedido e à conciliação. O valor do pedido não muda.`)) return;
          try {
            await apiRequest(`/purchase-orders/${encodeURIComponent(oid)}/attachments/${encodeURIComponent(aid)}`, { method: "DELETE" });
            toast("Fatura retirada.", { type: "success" });
            onChanged?.();
            await carregar();
          } catch (er) {
            toast(er.data?.message || er.message || "Não foi possível gravar.", { type: "error" });
          }
        }
      });
      carregar();
    },
  });
}
