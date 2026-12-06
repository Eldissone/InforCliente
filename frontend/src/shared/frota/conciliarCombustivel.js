/**
 * Plano v746 Frota fase 2 (protótipo V5C «Abastecimentos por Conciliar»): à esquerda o que o
 * motorista registou (litros, valor, km); à direita o pagamento de combustível feito pelo Financeiro.
 * Conciliar passa o abastecimento de provisório a definitivo. O Financeiro não é alterado.
 */

import { apiRequest } from "../../services/api.js";
import { toast } from "../ui.js";
import { can } from "../permissions.js";
import { esc, fmt, fmt0, fmtData, kpis, vazio, erro } from "../finance/f2Ui.js";
import { norm } from "../compras/ui.js";

const S = { d: null, f: "", q: "" };
const root = () => document.getElementById("financeRoot");
const pill = (t, tom) => `<span class="fcal-pill fcal-pill--${tom === "neu" ? "slate" : tom}">${esc(t)}</span>`;
const podeEditar = () => can("frota", "edit");

async function carregar() {
  try {
    S.d = await apiRequest("/fleet/combustivel");
  } catch (e) {
    S.d = null;
    root().innerHTML = erro(e.data?.message || e.message || "erro");
    return;
  }
  desenhar();
}

function desenhar() {
  const el = root();
  if (!S.d) {
    el.innerHTML = vazio("A carregar…");
    return;
  }
  const n = S.d.contagem;
  const q = norm(S.q);
  const P = S.d.pendentes.filter((a) => (!S.f || a.estado === S.f) && (!q || norm(`${a.matricula} ${a.code}`).includes(q)));
  const ed = podeEditar();
  const linha = (a) => {
    const C = a.candidatos;
    return `<tr>
      <td>${fmtData(a.date)}</td>
      <td><a href="/frota/viatura?id=${esc(a.vehicleId)}"><b>${esc(a.matricula)}</b></a><div class="fx2-mut">${esc(a.code || "")}</div></td>
      <td class="r">${a.odometer ? fmt0(a.odometer) : "—"}</td>
      <td class="r">${fmt(a.liters)}</td>
      <td class="r"><b>${fmt(a.amount)}</b></td>
      <td>${pill(a.rotulo[0], a.rotulo[1])}</td>
      <td>${
        C.length
          ? `<select class="finance-input" data-ccsel="${esc(a.id)}" style="max-width:340px">${C.map((x) => `<option value="${esc(x.id)}">${esc(x.number)} · ${fmtData(x.data)} · ${fmt(x.livre)} livre${x.chega ? "" : " (insuficiente)"}${x.validado ? "" : " · por validar"}</option>`).join("")}</select>`
          : `<span class="fx2-mut">Sem pagamento de combustível desta viatura nos 45 dias.</span>`
      }</td>
      <td class="r" style="white-space:nowrap">${C.length && ed ? `<button type="button" class="finance-btn finance-btn--primary" data-ccok="${esc(a.id)}">Conciliar</button>` : ""}</td>
    </tr>`;
  };
  const F = [["", "Todos"], ["RDY", "Prontos a conciliar"], ["PROV", "Provisórios"]];
  el.innerHTML = `
    ${kpis([
      { tom: "bad", titulo: "Prontos a conciliar", valor: n.prontos, nota: "o Financeiro já pagou e anexou a fatura" },
      { tom: "warn", titulo: "Provisórios", valor: n.provisorios, nota: "à espera do Financeiro" },
      { tom: "neu", titulo: "Pagamentos sem registo", valor: n.semRegisto, nota: "o motorista ainda não registou" },
    ])}
    <section class="fx2-blk">
      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:10px">
        <span class="finance-seg">${F.map(([k, l]) => `<button type="button" class="${S.f === k ? "active" : ""}" data-ccf="${k}">${esc(l)}</button>`).join("")}</span>
        <input type="search" class="finance-input" data-q placeholder="Pesquisar matrícula ou n.º" value="${esc(S.q)}" style="max-width:260px">
      </div>
      ${
        P.length
          ? `<div class="fx2-tw"><table class="fx2-t"><thead><tr><th>Data</th><th>Viatura</th><th class="r">Km</th><th class="r">Litros</th><th class="r">Valor (motorista)</th><th>Estado</th><th>Pagamento do Financeiro</th><th></th></tr></thead><tbody>${P.map(linha).join("")}</tbody></table></div>`
          : vazio(S.d.pendentes.length ? "Nenhum abastecimento neste filtro." : "Não há abastecimentos por conciliar. ✓")
      }
    </section>
    ${
      S.d.semRegisto.length
        ? `<section class="fx2-blk"><h3>Pagamentos de Combustível sem Registo do Motorista</h3>
          <p class="fx2-mut" style="margin:0 0 8px">O Financeiro pagou, mas o motorista ainda não registou o abastecimento (litros e km). Registe-o na viatura para ficar conciliado.</p>
          <div class="fx2-tw"><table class="fx2-t"><thead><tr><th>Pedido</th><th>Data</th><th>Viatura(s)</th><th>Fornecedor</th><th class="r">Valor</th><th class="r">Por conciliar</th><th></th></tr></thead><tbody>${S.d.semRegisto
            .map(
              (p) => `<tr><td><b>${esc(p.number)}</b></td><td>${fmtData(p.data)}</td><td>${esc(p.viaturas.join(", "))}</td><td class="fx2-mut">${esc(p.fornecedor || "")}</td><td class="r">${fmt(p.total)}</td><td class="r">${fmt(p.porConciliar)}</td><td class="r">${p.vehicleIds.length ? `<a class="finance-btn" href="/frota/viatura?id=${esc(p.vehicleIds[0])}">Registar abastecimento</a>` : ""}</td></tr>`
            )
            .join("")}</tbody></table></div></section>`
        : ""
    }`;
}

async function conciliar(id) {
  const sel = root().querySelector(`[data-ccsel="${CSS.escape(id)}"]`);
  if (!sel?.value) return;
  const ir = async (confirmar) => apiRequest(`/fleet/combustivel/${encodeURIComponent(id)}/conciliar`, { method: "POST", body: { purchaseOrderId: sel.value, confirmar } });
  try {
    let r;
    try {
      r = await ir(false);
    } catch (e) {
      if (e.status !== 409 && e.data?.error !== "EXCEDE") throw e;
      if (!confirm(`${e.data?.message || "O pedido não chega para o abastecimento."} Conciliar mesmo assim?`)) return;
      r = await ir(true);
    }
    toast(`Abastecimento conciliado com ${r.conciliacao.number} — definitivo.`, { type: "success" });
    await carregar();
  } catch (e) {
    toast(e.data?.message || e.message || "Não foi possível conciliar.", { type: "error" });
  }
}

export async function render() {
  const el = root();
  el.addEventListener("input", (e) => {
    if (e.target.dataset.q === undefined) return;
    S.q = e.target.value;
    const pos = e.target.selectionStart;
    desenhar();
    const i = root().querySelector("[data-q]");
    i?.focus();
    i?.setSelectionRange(pos, pos);
  });
  el.addEventListener("click", (e) => {
    const f = e.target.closest("[data-ccf]");
    if (f) {
      S.f = f.dataset.ccf;
      return desenhar();
    }
    const ok = e.target.closest("[data-ccok]");
    if (ok) conciliar(ok.dataset.ccok);
  });
  desenhar();
  await carregar();
}
