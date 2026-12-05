/**
 * Protótipo v742/v746 — «Gerir Cartão».
 *
 * Numa janela lateral: o cartão atual (número e validade) com «Editar», o
 * registo do novo cartão (quando foi pedido ou a conta está sem cartão), as
 * ações (pedir novo cartão · anular só o cartão · anular cartão e conta ·
 * reativar a conta) com «O que aconteceu ao cartão?», e o histórico dos cartões.
 *
 *   abrirGerirCartao(conta, { onSaved })
 *
 * `conta` é um item de GET /finance/cards (traz `estado` e `historico`).
 */

import { apiRequest } from "../../services/api.js";
import { toast } from "../ui.js";
import { esc, fmtData } from "./f2Ui.js";
import { abrirLateral } from "./janelaLateral.js";

const MOTIVOS = ["Estragado", "Perdido / Roubado", "Bloqueado", "Outro"];
const fmtMes = (v) => (v ? String(v).slice(0, 7).split("-").reverse().join("/") : "—");
const COR = { ok: "good", breve: "warn", semval: "warn", caducado: "bad", pedido: "blue", anulado: "bad", semcartao: "slate", inativa: "slate" };

export function pillEstado(e) {
  if (!e) return "";
  return `<span class="fcal-pill fcal-pill--${COR[e.k] || "slate"}"${e.bloq ? ` title="Não se pode alocar: ${esc(e.bloq)}"` : ""}>${esc(e.t)}</span>`;
}

const campo = (id, label, attrs = "") =>
  `<label class="finance-field" style="margin:0"><span class="finance-label">${label}</span><input class="finance-input" id="${id}" ${attrs}></label>`;

export function abrirGerirCartao(c, { onSaved } = {}) {
  const e = c.estado || { k: "ok", t: "Válido" };
  const ativa = c.active !== false;
  const semCartao = !c.hasCard || c.cardStatus === "ANULADO";
  const pedido = c.cardStatus === "PEDIDO";
  const alocado = c.allocation?.responsible || null;
  const H = c.historico || [];

  const registar = (titulo, texto, botao) => `
    <section class="fx2-blk"><h3>${titulo}</h3>
      <p class="fx2-mut" style="margin:0 0 8px">${texto}</p>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px 12px">
        ${campo("gcU", "Últimos 4 Dígitos *", 'maxlength="4" inputmode="numeric" placeholder="ex.: 7310"')}
        ${campo("gcV", "Validade *", 'type="month"')}
      </div>
      <div style="display:flex;gap:6px;margin-top:10px">
        <button type="button" class="finance-btn finance-btn--primary" data-gc="recebido">${botao}</button>
        ${pedido ? `<button type="button" class="finance-btn" data-gc="cancelarPedido">Cancelar o Pedido</button>` : ""}
      </div>
    </section>`;

  const opc = (v, b, t) => `<label style="display:flex;gap:6px;align-items:flex-start;margin:4px 0"><input type="radio" name="gcA" value="${v}"><span><b>${b}</b> — ${t}</span></label>`;

  const corpo = `
    <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin:0 0 6px">
      ${pillEstado(e)}
      <span class="fx2-mut">Conta ${ativa ? "ativa" : "inativa"}${alocado ? ` · alocado a <b>${esc(alocado)}</b>` : ""}</span>
    </div>
    ${
      e.bloq
        ? `<p style="margin:0 0 8px;color:var(--pt-bad)">Não se pode alocar: ${esc(e.bloq)}.</p>`
        : e.k === "semval"
          ? `<p style="margin:0 0 8px;color:var(--pt-warn)">Este cartão não tem a data de validade. Indique-a em «Editar».</p>`
          : ""
    }
    ${
      semCartao && ativa
        ? registar("Registar Cartão", `A conta ${esc(c.label)} está ativa, sem cartão em uso. Se o cartão já chegou, registe-o aqui; se ainda não, use «Pedir Novo Cartão».`, "Registar Cartão")
        : `<section class="fx2-blk"><h3>${pedido ? "Cartão Anterior" : "Cartão Atual"}</h3>
            <div style="display:flex;gap:18px;align-items:center;flex-wrap:wrap">
              <span>Número <b>${c.lastDigits ? `•••• ${esc(c.lastDigits)}` : "—"}</b></span>
              <span>Validade <b${e.k === "caducado" ? ' style="color:var(--pt-bad)"' : ""}>${c.validade ? fmtMes(c.validade) : '<span style="color:var(--pt-warn)">sem data</span>'}</b></span>
              <button type="button" class="finance-btn finance-btn--sm" data-gc="abrirEditar" style="margin-left:auto">Editar</button>
            </div>
            <div id="gcEd" style="display:none;margin-top:8px">
              <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px 12px">
                ${campo("gcEu", "Últimos 4 Dígitos", `maxlength="4" inputmode="numeric" value="${esc(c.lastDigits || "")}"`)}
                ${campo("gcEv", "Validade", `type="month" value="${esc(String(c.validade || "").slice(0, 7))}"`)}
              </div>
              <button type="button" class="finance-btn finance-btn--primary finance-btn--sm" data-gc="editar" style="margin-top:8px">Gravar</button>
            </div>
          </section>
          ${pedido ? registar("Registar o Novo Cartão Recebido", `Pedido em ${esc(fmtData(c.cardRequest?.em))} por ${esc(c.cardRequest?.por || "—")} · motivo: ${esc(c.cardRequest?.motivo || "—")}. A conta mantém a designação ${esc(c.label)}.`, "Registar Cartão Recebido") : ""}`
    }
    <section class="fx2-blk"><h3>Ações</h3>
      ${!pedido && ativa ? opc("pedir", "Pedir Novo Cartão", `a conta mantém a designação ${esc(c.label)}; muda só o cartão`) : ""}
      ${ativa && !semCartao ? opc("anular", "Anular Só o Cartão", "a conta continua ativa, fica sem cartão") : ""}
      ${ativa ? opc("anularConta", "Anular Cartão e Conta", "ficam os dois inativos (os movimentos e o histórico mantêm-se)") : opc("reativar", "Reativar a Conta", "volta a poder ser usada")}
      ${
        ativa
          ? `<label style="display:flex;gap:6px;align-items:center;margin-top:6px">O que aconteceu ao cartão?
              <select class="finance-input" id="gcM" style="width:auto"><option value="">${e.k === "caducado" ? "Caducado (automático)" : "— nada a assinalar —"}</option>${MOTIVOS.map((m) => `<option>${m}</option>`).join("")}</select></label>`
          : ""
      }
      <button type="button" class="finance-btn finance-btn--primary" data-gc="acao" style="margin-top:8px">Confirmar</button>
    </section>
    ${
      H.length
        ? `<details class="fx2-blk"><summary><b>Histórico dos Cartões (${H.length})</b></summary>
            <table class="fx2-t t746" style="margin-top:6px"><tbody>${H.map((x) => `<tr><td style="width:90px">${esc(fmtData(x.d))}</td><td style="white-space:normal">${esc(x.t)}</td><td class="fx2-mut">${esc(x.por || "")}</td></tr>`).join("")}</tbody></table>
          </details>`
        : ""
    }`;

  abrirLateral({
    kicker: "Gerir Cartão",
    titulo: c.label,
    subtitulo: [c.bankLabel || c.bank, c.iban].filter(Boolean).join(" · "),
    corpo,
    largura: "min(640px, 96vw)",
    onRender: ({ panel, close }) => {
      const val = (id) => panel.querySelector(`#${id}`)?.value?.trim() || "";
      const enviar = async (acao, dados = {}, pergunta = "") => {
        if (pergunta && !window.confirm(pergunta)) return;
        try {
          const r = await apiRequest(`/finance/cards/${encodeURIComponent(c.id)}/gerir`, { method: "POST", body: { acao, ...dados } });
          toast(r?.message || "Feito.", { type: "success" });
          close();
          onSaved?.();
        } catch (err) {
          toast(err?.message || "Não foi possível gravar.", { type: "error" });
        }
      };
      panel.addEventListener("click", (ev) => {
        const b = ev.target.closest("[data-gc]");
        if (!b) return;
        const a = b.dataset.gc;
        if (a === "abrirEditar") {
          const d = panel.querySelector("#gcEd");
          d.style.display = d.style.display === "none" ? "" : "none";
          return;
        }
        if (a === "editar") return enviar("editar", { ult4: val("gcEu"), validade: val("gcEv") });
        if (a === "recebido") return enviar("recebido", { ult4: val("gcU"), validade: val("gcV") });
        if (a === "cancelarPedido") return enviar("cancelarPedido");
        if (a === "acao") {
          const r = panel.querySelector('input[name="gcA"]:checked');
          if (!r) return toast("Escolha a ação.");
          const motivo = val("gcM");
          const p = {
            pedir: `Pedir um novo cartão para a conta ${c.label}? Enquanto não chegar, o cartão não pode ser alocado.`,
            anular: `Anular o cartão de ${c.label}? A conta continua ativa, sem cartão.`,
            anularConta: `Anular o cartão e a conta ${c.label}?${Math.abs(Number(c.balance) || 0) > 0.005 ? ` Atenção: a conta ainda tem saldo.` : ""} A conta passa a inativa (os movimentos e o histórico mantêm-se).`,
            reativar: "",
          }[r.value];
          return enviar(r.value, { motivo }, p);
        }
      });
    },
  });
}
