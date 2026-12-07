/**
 * Operações de armazém (protótipo S3 / S4): «＋ Entrada / Inventário Inicial», «⇄ Transferência»,
 * «↘ Saída / Consumo», «↩ Devolução» e «Inventário (contagem)».
 *
 * Regras (as do servidor, `services/stock/operacoes.js`): a entrada vai ao custo de compra e
 * atualiza o custo médio; a transferência não é custo; a saída sai ao custo médio do armazém —
 * é aí que nasce o custo (na obra, na viatura ou na sede); o inventário grava só a diferença.
 * Servidor: `GET /compras-stock/operacoes/opcoes`, `POST /compras-stock/operacoes`.
 */

import { apiRequest } from "../../services/api.js";
import { toast } from "../ui.js";
import { esc, fmt, fmtQ, norm } from "./ui.js";
import { abrirLateral } from "../finance/janelaLateral.js";

export const OPERACOES = [
  ["ENTRADA", "＋ Entrada / Inventário Inicial"],
  ["TRANSFERENCIA", "⇄ Transferência"],
  ["SAIDA", "↘ Saída / Consumo"],
  ["DEVOLUCAO", "↩ Devolução"],
  ["INVENTARIO", "Inventário (contagem)"],
];

/** Os botões das operações (para o topo dos ecrãs de stock). */
export const botoesOperacoes = (soAlgumas = null) =>
  OPERACOES.filter(([k]) => !soAlgumas || soAlgumas.includes(k))
    .map(([k, l]) => `<button type="button" class="finance-btn finance-btn--sm${k === "ENTRADA" ? " finance-btn--primary" : ""}" data-oparm="${k}">${esc(l)}</button>`)
    .join(" ");

export function abrirOperacao({ tipo = "ENTRADA", armazemId = "", onSaved } = {}) {
  const st = { tipo, armazemId, destinoId: "", destino: "OBRA", obraId: "", viatura: "", inicial: false, notas: "", referencia: "", linhas: [], q: "", op: null, stock: new Map() };
  abrirLateral({
    kicker: "Stock — Operação de Armazém",
    titulo: OPERACOES.find(([k]) => k === tipo)?.[1] || "Movimento",
    largura: "min(900px, 70vw)",
    corpo: `<div data-opbody><p class="fx2-mut">A carregar…</p></div>`,
    onRender: ({ panel, close }) => {
      const body = panel.querySelector("[data-opbody]");
      const carregarStock = async () => {
        if (!st.armazemId) return (st.stock = new Map());
        try {
          const r = await apiRequest(`/compras-stock/operacoes/opcoes?armazem=${encodeURIComponent(st.armazemId)}`);
          st.stock = new Map(r.stock.map((x) => [x.produtoId, x]));
        } catch {
          st.stock = new Map();
        }
      };
      const prod = (id) => st.op?.produtos.find((p) => p.id === id);
      const arm = (a) => `${a.name}${a.project?.code ? ` · ${a.project.code}` : ""}`;
      const desenhar = () => {
        const o = st.op;
        if (!o) return;
        const T = st.tipo;
        const sel = (k, val, ops, ph) => `<select class="finance-input" data-opk="${k}"><option value="">${esc(ph)}</option>${ops.map(([v, l]) => `<option value="${esc(v)}"${val === v ? " selected" : ""}>${esc(l)}</option>`).join("")}</select>`;
        const armOps = o.armazens.map((a) => [a.id, arm(a)]);
        const q = norm(st.q).trim();
        const cand = q ? o.produtos.filter((p) => norm(`${p.sku || ""} ${p.name}`).includes(q) && !st.linhas.some((l) => l.produtoId === p.id)).slice(0, 12) : [];
        body.innerHTML = `
          <section class="dsr-sec">
            <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:8px">${OPERACOES.map(([k, l]) => `<button type="button" class="finance-btn finance-btn--sm${T === k ? " finance-btn--primary" : ""}" data-optipo="${k}">${esc(l)}</button>`).join("")}</div>
            <div class="dsr-g" style="display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px">
              <label><span>${T === "TRANSFERENCIA" ? "De (armazém)" : T === "DEVOLUCAO" ? "Volta para (armazém)" : "Armazém"} *</span>${sel("armazemId", st.armazemId, armOps, "— escolher —")}</label>
              ${T === "TRANSFERENCIA" ? `<label><span>Para (armazém) *</span>${sel("destinoId", st.destinoId, armOps.filter(([v]) => v !== st.armazemId), "— escolher —")}</label>` : ""}
              ${T === "SAIDA" ? `<label><span>Consumo em *</span>${sel("destino", st.destino, [["OBRA", "Obra"], ["VIATURA", "Viatura"], ["SEDE", "Sede"]], "— escolher —")}</label>` : ""}
              ${(T === "SAIDA" && st.destino === "OBRA") || T === "DEVOLUCAO" ? `<label><span>Obra${T === "SAIDA" ? " *" : ""}</span>${sel("obraId", st.obraId, o.obras.map((x) => [x.id, `${x.code} · ${x.name}`]), "— escolher —")}</label>` : ""}
              ${T === "SAIDA" && st.destino === "VIATURA" ? `<label><span>Viatura *</span><input class="finance-input" data-opk="viatura" value="${esc(st.viatura)}" placeholder="matrícula"></label>` : ""}
              ${T === "ENTRADA" ? `<label style="align-self:end"><span><input type="checkbox" data-opinicial${st.inicial ? " checked" : ""}> Inventário inicial</span></label>` : ""}
              <label><span>Referência</span><input class="finance-input" data-opk="referencia" value="${esc(st.referencia)}" placeholder="${T === "ENTRADA" ? "n.º da fatura / guia" : "documento"}"></label>
            </div>
            <p class="fx2-mut t3-small" style="margin:6px 0 0">${
              T === "ENTRADA"
                ? "Entra ao custo de compra e atualiza o custo médio do armazém. Material comprado para armazém não é custo."
                : T === "TRANSFERENCIA"
                  ? "Sai da origem ao custo médio e entra no destino a esse custo. As transferências não são custo."
                  : T === "SAIDA"
                    ? "Sai ao custo médio do armazém — é aqui que nasce o custo (na obra, na viatura ou na sede)."
                    : T === "DEVOLUCAO"
                      ? "O material não consumido volta ao armazém, ao custo médio."
                      : "Escreva o que contou: o sistema grava só a diferença, como «Acerto de inventário»."
            }</p>
          </section>
          <section class="dsr-sec">
            <div style="position:relative"><input type="search" class="finance-input" data-opq placeholder="Procurar produto por nome ou código…" value="${esc(st.q)}" style="width:100%">
              ${cand.length ? `<div style="position:absolute;z-index:5;left:0;right:0;background:#fff;border:1px solid #cbd5e1;border-radius:6px;max-height:220px;overflow:auto">${cand.map((p) => `<button type="button" data-opadd="${esc(p.id)}" style="display:block;width:100%;text-align:left;border:0;background:none;padding:5px 8px;cursor:pointer">${esc(p.sku ? `${p.sku} · ` : "")}<b>${esc(p.name)}</b> <span class="fx2-mut">${esc(p.unit || "")}</span>${st.stock.get(p.id) ? ` <span class="fx2-mut">· em stock ${fmtQ(st.stock.get(p.id).quantidade)}</span>` : ""}</button>`).join("")}</div>` : ""}</div>
            <div class="fx2-tw" style="margin-top:8px"><table class="fx2-t"><thead><tr><th>Produto</th><th class="r">Em stock</th><th class="r">${T === "INVENTARIO" ? "Contado" : "Quantidade"}</th>${T === "ENTRADA" ? '<th class="r">Custo unitário</th>' : '<th class="r">Custo médio</th>'}${T === "INVENTARIO" ? '<th class="r">Diferença</th>' : ""}<th></th></tr></thead><tbody>${
              st.linhas
                .map((l, i) => {
                  const p = prod(l.produtoId) || {};
                  const s = st.stock.get(l.produtoId);
                  const dif = T === "INVENTARIO" && l.contado !== "" ? Number(l.contado) - (s?.quantidade || 0) : null;
                  return `<tr><td>${esc(p.sku ? `${p.sku} · ` : "")}<b>${esc(p.name || "")}</b> <span class="fx2-mut">${esc(p.unit || "")}</span></td><td class="r">${fmtQ(s?.quantidade || 0)}</td>
                    <td class="r"><input class="finance-input" type="number" min="0" step="any" data-opl="${i}|${T === "INVENTARIO" ? "contado" : "quantidade"}" value="${esc(T === "INVENTARIO" ? l.contado : l.quantidade)}" style="width:100px;text-align:right"></td>
                    ${T === "ENTRADA" ? `<td class="r"><input class="finance-input" type="number" min="0" step="any" data-opl="${i}|custo" value="${esc(l.custo)}" style="width:120px;text-align:right"></td>` : `<td class="r">${s?.custoMedio ? fmt(s.custoMedio) : '<span class="fx2-mut">—</span>'}</td>`}
                    ${T === "INVENTARIO" ? `<td class="r"${dif ? ` style="color:${dif < 0 ? "#b91c1c" : "#15803d"}"` : ""}>${dif === null ? "—" : fmtQ(dif)}</td>` : ""}
                    <td><button type="button" class="t2-mini" data-opdel="${i}">×</button></td></tr>`;
                })
                .join("") || '<tr><td colspan="6" class="fx2-mut">Procure e acrescente os produtos.</td></tr>'
            }</tbody></table></div>
            <label style="display:block;margin-top:8px"><span class="t3-small">Observações</span><input class="finance-input" data-opk="notas" value="${esc(st.notas)}" style="width:100%"></label>
          </section>
          <p class="dsr-err" data-operr></p>
          <div class="dsr-foot"><button type="button" class="finance-btn" data-jlx>Fechar</button><button type="button" class="finance-btn finance-btn--primary" data-opok>Gravar</button></div>`;
        const qi = body.querySelector("[data-opq]");
        if (st._foco && qi) {
          qi.focus();
          qi.setSelectionRange(st.q.length, st.q.length);
        }
      };
      apiRequest(`/compras-stock/operacoes/opcoes${st.armazemId ? `?armazem=${encodeURIComponent(st.armazemId)}` : ""}`)
        .then((o) => {
          st.op = o;
          st.stock = new Map(o.stock.map((x) => [x.produtoId, x]));
          desenhar();
        })
        .catch((e) => (body.innerHTML = `<p class="dsr-err">${esc(e.data?.message || e.message)}</p>`));
      body.addEventListener("input", (e) => {
        const t = e.target;
        if (t.dataset.opq !== undefined) {
          st.q = t.value;
          st._foco = true;
          return desenhar();
        }
        if (t.dataset.opl) {
          const [i, k] = t.dataset.opl.split("|");
          st.linhas[+i][k] = t.value;
          if (k === "contado") {
            st._foco = false;
            const cell = t.closest("tr")?.children[4];
            if (cell) {
              const d = t.value === "" ? null : Number(t.value) - (st.stock.get(st.linhas[+i].produtoId)?.quantidade || 0);
              cell.textContent = d === null ? "—" : fmtQ(d);
            }
          }
          return;
        }
        if (t.dataset.opk === "viatura" || t.dataset.opk === "referencia" || t.dataset.opk === "notas") st[t.dataset.opk] = t.value;
      });
      body.addEventListener("change", async (e) => {
        const t = e.target;
        if (t.dataset.opinicial !== undefined) return (st.inicial = t.checked);
        const k = t.dataset.opk;
        if (!k || ["viatura", "referencia", "notas"].includes(k)) return;
        st[k] = t.value;
        st._foco = false;
        if (k === "armazemId") await carregarStock();
        desenhar();
      });
      body.addEventListener("click", async (e) => {
        const t = e.target;
        const tp = t.closest("[data-optipo]");
        if (tp) {
          st.tipo = tp.dataset.optipo;
          st._foco = false;
          panel.querySelector("[data-jltit]").textContent = OPERACOES.find(([k]) => k === st.tipo)?.[1] || "";
          return desenhar();
        }
        const ad = t.closest("[data-opadd]");
        if (ad) {
          const s = st.stock.get(ad.dataset.opadd);
          st.linhas.push({ produtoId: ad.dataset.opadd, quantidade: "", custo: s?.custoMedio || "", contado: "" });
          st.q = "";
          st._foco = true;
          return desenhar();
        }
        const dl = t.closest("[data-opdel]");
        if (dl) {
          st.linhas.splice(+dl.dataset.opdel, 1);
          st._foco = false;
          return desenhar();
        }
        if (t.closest("[data-opok]")) {
          const err = body.querySelector("[data-operr]");
          const b = t.closest("[data-opok]");
          b.disabled = true;
          try {
            const r = await apiRequest("/compras-stock/operacoes", {
              method: "POST",
              body: {
                tipo: st.tipo,
                armazemId: st.armazemId,
                destinoId: st.destinoId,
                destino: st.destino,
                obraId: st.obraId,
                viatura: st.viatura,
                inicial: st.inicial,
                referencia: st.referencia,
                notas: st.notas,
                linhas: st.linhas,
              },
            });
            (r.avisos || []).forEach((a) => toast(a, { type: "info", timeoutMs: 7000 }));
            toast(r.movimentos ? `${r.movimentos} movimento(s) gravado(s).` : "Nada a gravar.", { type: "success" });
            close();
            onSaved?.();
          } catch (er) {
            if (err) err.textContent = er.data?.message || er.message || "Não foi possível gravar.";
            b.disabled = false;
          }
        }
      });
    },
  });
}
