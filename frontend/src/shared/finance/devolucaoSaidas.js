/**
 * Protótipo v734 — devolução (entrada) ligada a uma ou várias saídas.
 *
 * Picam-se as saídas a que a devolução corresponde (pode ser mais de uma). O valor
 * reparte-se por elas, pela ordem das datas. Devolvido a mais: a diferença precisa de
 * justificação. Devolvido a menos: fica por devolver o resto.
 * Servidor: `GET / POST / DELETE /finance/bank-movements/:id/devolucao`.
 */

import { apiRequest } from "../../services/api.js";
import { toast } from "../ui.js";
import { esc, fmt, fmtData } from "./f2Ui.js";
import { abrirLateral } from "./janelaLateral.js";

const r2 = (v) => Math.round((Number(v) || 0) * 100) / 100;
const contaCod = (c) => (c ? [c.bank, c.label].filter(Boolean).join(" ") + (c.lastDigits ? ` •${c.lastDigits}` : "") : "—");
const NOTAS = ["Ficou no cartão de fundo de maneio", "Devolvido a mais pelo terceiro"];

/** A célula de uma entrada com devolução ligada, ou o botão para ligar (entradas de devolução). */
export function devolucaoCelula(m, ed) {
  if (m.direction !== "ENTRADA" || m.movementType === "TRANSFERENCIA_INTERNA") return "";
  const l = m.refundLink;
  if (l && Array.isArray(l.saidas)) {
    const t = `${l.saidas.length > 1 ? `${l.saidas.length} saídas` : "1 saída"}${l.excesso ? ` +${fmt(l.excesso)}` : ""}`;
    return `<button type="button" class="t2-mini t2-cpon" data-t2dev="${esc(m.id)}" title="${esc(`Devolução de ${t}${l.nota ? ` — ${l.nota}` : ""}`)}">↩ ${esc(t)}</button>`;
  }
  if (!ed || !["REEMBOLSO", "OUTRO"].includes(m.movementType)) return "";
  return `<button type="button" class="t2-mini" data-t2dev="${esc(m.id)}" title="Ligar esta devolução à(s) saída(s) a que corresponde">↩ Ligar às saídas</button>`;
}

/** Numa saída: quanto já foi devolvido e por que entradas. `todos` = todos os movimentos carregados. */
export function devolvidaPor(saida, todos) {
  const E = (todos || []).filter((e) => e.refundLink && (e.refundLink.saidas || []).some((x) => x.id === saida.id));
  const valor = r2(E.reduce((s, e) => s + e.refundLink.saidas.filter((x) => x.id === saida.id).reduce((a, x) => a + (Number(x.valor) || 0), 0), 0));
  return valor > 0.005 ? { valor, entradas: E } : null;
}

export function abrirDevolucao(m, { ed = false, onSaved } = {}) {
  const st = { d: null, sel: new Set(), nota: "", q: "" };
  abrirLateral({
    kicker: "Devolução / Anulação",
    titulo: `Entrada de ${fmt(m.amount)} · ${fmtData(m.movementDate)}`,
    subtitulo: m.description || "",
    largura: "min(980px, 70vw)",
    corpo: `<div data-dvbody><p class="fx2-mut">A carregar…</p></div>`,
    onRender: ({ panel, close }) => {
      const body = panel.querySelector("[data-dvbody]");
      const calc = () => {
        const C = (st.d?.candidatas || []).filter((s) => st.sel.has(s.id)).sort((a, b) => String(a.movementDate).localeCompare(String(b.movementDate)));
        let rem = r2(Math.abs(m.amount));
        const A = C.map((s) => {
          const v = r2(Math.min(s.resto, Math.max(0, rem)));
          rem = r2(rem - v);
          return { s, v };
        });
        const S = r2(A.reduce((t, x) => t + x.s.resto, 0));
        return { A, S, exc: r2(Math.abs(m.amount) - S) };
      };
      const desenhar = () => {
        if (!st.d) return;
        const c = calc();
        const q = st.q.trim().toLowerCase();
        const L = st.d.candidatas.filter((s) => st.sel.has(s.id) || !q || `${s.description} ${contaCod(s.card)} ${s.amount}`.toLowerCase().includes(q)).slice(0, 150);
        body.innerHTML = `
          <section class="dsr-sec"><p class="t3-small" style="margin:0 0 6px">Pique a(s) saída(s) a que esta devolução corresponde — pode escolher várias. Primeiro as do mesmo valor e da mesma conta.</p>
            <input type="search" class="finance-input" data-dvq placeholder="Procurar descrição, conta, valor…" value="${esc(st.q)}" style="min-width:260px;margin-bottom:6px">
            <div class="fx2-tw" style="max-height:320px;overflow:auto"><table class="fx2-t"><thead><tr><th></th><th>Data</th><th>Conta</th><th>Descrição</th><th class="r">Saída</th><th class="r">Por devolver</th></tr></thead><tbody>${L.map(
              (s) => `<tr${s.mesmoValor ? ' class="cs-prox"' : ""}><td><input type="checkbox" data-dvs="${esc(s.id)}"${st.sel.has(s.id) ? " checked" : ""}${ed ? "" : " disabled"}></td>
                <td>${fmtData(s.movementDate)}</td><td class="t3-small">${esc(contaCod(s.card))}</td><td class="t3-small">${esc(String(s.description || "").slice(0, 70))}</td>
                <td class="r">${fmt(Math.abs(s.amount))}</td><td class="r">${fmt(s.resto)}</td></tr>`
            ).join("") || '<tr><td colspan="6" class="fx2-mut">Sem saídas por devolver nos 180 dias anteriores.</td></tr>'}</tbody></table></div></section>
          ${
            c.A.length
              ? `<section class="dsr-sec" style="border-color:#1f5fd1;background:#f4f8ff"><h4 style="margin:0 0 6px">Saídas Escolhidas (${c.A.length})</h4>
              <div class="fx2-tw"><table class="fx2-t"><thead><tr><th>Data</th><th>Conta</th><th>Descrição</th><th class="r">Por devolver</th><th class="r">Fica devolvido</th></tr></thead><tbody>${c.A.map(
                (x) => `<tr><td>${fmtData(x.s.movementDate)}</td><td class="t3-small">${esc(contaCod(x.s.card))}</td><td class="t3-small">${esc(String(x.s.description || "").slice(0, 60))}</td><td class="r">${fmt(x.s.resto)}</td><td class="r">${fmt(x.v)}</td></tr>`
              ).join("")}</tbody></table></div>
              <p class="t3-small" style="margin:6px 0 0">Devolução recebida: <b>${fmt(Math.abs(m.amount))}</b> · Saídas: <b>${fmt(c.S)}</b> · ${
                c.exc > 0.5 ? `<b style="color:#b45309">Devolvido a mais: ${fmt(c.exc)}</b>` : c.exc < -0.5 ? `Fica por devolver: <b>${fmt(-c.exc)}</b>` : '<b style="color:#15803d">✓ valores iguais</b>'
              }</p>
              ${
                c.exc > 0.5
                  ? `<div style="margin-top:8px"><label class="t3-small"><b>Justificação da diferença de ${fmt(c.exc)}</b> *</label>
                  <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:4px"><input class="finance-input" data-dvnota style="flex:1;min-width:240px" value="${esc(st.nota)}" placeholder="ex.: ficou no cartão de fundo de maneio">
                  ${NOTAS.map((t) => `<button type="button" class="finance-btn finance-btn--sm" data-dvn="${esc(t)}">${esc(t)}</button>`).join("")}</div></div>`
                  : ""
              }</section>`
              : ""
          }
          <p class="dsr-err" data-dverr></p>
          <div class="dsr-foot">
            ${ed && st.d.link ? '<button type="button" class="finance-btn" data-dvun style="margin-right:auto">Desfazer a ligação</button>' : ""}
            <button type="button" class="finance-btn" data-jlx>Fechar</button>
            ${ed ? `<button type="button" class="finance-btn finance-btn--primary" data-dvok${c.A.length ? "" : " disabled"}>Gravar</button>` : ""}
          </div>`;
      };
      apiRequest(`/finance/bank-movements/${encodeURIComponent(m.id)}/devolucao`)
        .then((d) => {
          st.d = d;
          (d.link?.saidas || []).forEach((x) => st.sel.add(x.id));
          st.nota = d.link?.nota || "";
          desenhar();
        })
        .catch((e) => (body.innerHTML = `<p class="dsr-err">${esc(e.data?.message || e.message)}</p>`));
      body.addEventListener("change", (e) => {
        const t = e.target;
        if (t.dataset.dvs) {
          if (t.checked) st.sel.add(t.dataset.dvs);
          else st.sel.delete(t.dataset.dvs);
          desenhar();
        }
      });
      let tq = null;
      body.addEventListener("input", (e) => {
        const t = e.target;
        if (t.dataset.dvnota !== undefined) st.nota = t.value;
        if (t.dataset.dvq !== undefined) {
          st.q = t.value;
          clearTimeout(tq);
          tq = setTimeout(() => {
            desenhar();
            const n = body.querySelector("[data-dvq]");
            n?.focus();
            n?.setSelectionRange(st.q.length, st.q.length);
          }, 200);
        }
      });
      body.addEventListener("click", async (e) => {
        const t = e.target;
        const nb = t.closest("[data-dvn]");
        if (nb) {
          st.nota = nb.dataset.dvn;
          return desenhar();
        }
        const err = body.querySelector("[data-dverr]");
        if (t.closest("[data-dvok]")) {
          try {
            await apiRequest(`/finance/bank-movements/${encodeURIComponent(m.id)}/devolucao`, { method: "POST", body: { saidas: [...st.sel], nota: st.nota } });
            toast("Devolução ligada às saídas.", { type: "success" });
            close();
            onSaved?.();
          } catch (er) {
            if (err) err.textContent = er.data?.message || er.message || "Não foi possível gravar.";
          }
        } else if (t.closest("[data-dvun]")) {
          if (!window.confirm("Desfazer a ligação desta devolução às saídas?")) return;
          try {
            await apiRequest(`/finance/bank-movements/${encodeURIComponent(m.id)}/devolucao`, { method: "DELETE" });
            toast("Ligação desfeita.", { type: "success" });
            close();
            onSaved?.();
          } catch (er) {
            if (err) err.textContent = er.data?.message || er.message || "Não foi possível desfazer.";
          }
        }
      });
    },
  });
}
