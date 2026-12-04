/**
 * RH › R6 Custos por Cargo e Departamento — protótipo `V.frhcc`.
 *
 * Num mês: por departamento (ou por cargo), n.º de pessoas, salário de ficha,
 * salários pagos e valor/hora médio, com o detalhe pelo outro eixo. Só leitura.
 */

import { apiRequest } from "/services/api.js";
import { el, esc, fmt, mesLbl, initRhSalarios, kpi, kpis } from "/shared/rh/page.js";

const S = { d: null, mes: "", por: "dep", abertos: new Set(), erro: null };

function render() {
  if (S.erro) return (el("cmContent").innerHTML = `<div class="cm-note is-bad">Não foi possível carregar: ${esc(S.erro)}</div>`);
  if (!S.d) return (el("cmContent").innerHTML = `<p class="cm-lead">A carregar…</p>`);
  const d = S.d;
  el("cmHeadActions").innerHTML = `
    <label class="rh-flt-lbl">Mês <select id="ccMes" class="cell-list">${[...new Set([d.mes, ...(d.meses || [])])]
      .filter(Boolean)
      .map((m) => `<option value="${m}"${m === d.mes ? " selected" : ""}>${esc(mesLbl(m))}</option>`)
      .join("")}</select></label>
    <button type="button" class="cm-chip${d.por === "dep" ? " is-on" : ""}" data-por="dep">Por departamento</button>
    <button type="button" class="cm-chip${d.por === "cargo" ? " is-on" : ""}" data-por="cargo">Por cargo</button>`;
  const max = Math.max(1, ...d.grupos.map((g) => g.pago));
  const linha = (g, sub) => `<tr${sub ? "" : ` data-abre="${esc(g.nome)}" style="cursor:pointer;font-weight:600;background:rgba(127,140,160,.08)"`}>
      <td${sub ? ' style="padding-left:22px"' : ""}>${sub ? "↳ " : S.abertos.has(g.nome) ? "▾ " : "▸ "}${esc(g.nome)}</td>
      <td style="text-align:center">${g.n}</td>
      <td style="text-align:right">${fmt(g.ficha)}</td>
      <td style="text-align:right">${g.pago ? fmt(g.pago) : "—"}</td>
      <td style="min-width:140px">${sub ? "" : `<div style="display:flex;align-items:center;gap:6px"><div style="height:8px;border-radius:4px;background:#1fa36a;width:${Math.round((g.pago / max) * 100)}%"></div><span style="font-size:.75rem;color:var(--cm-muted)">${g.pct ? `${String(g.pct).replace(".", ",")}%` : ""}</span></div>`}</td>
      <td style="text-align:right">${g.valorHoraMedio != null ? fmt(g.valorHoraMedio) : "—"}</td>
    </tr>`;
  el("cmContent").innerHTML = `
    ${kpis([
      kpi({ titulo: "Pessoas", valor: d.totais.n, nota: `${d.grupos.length} ${d.por === "cargo" ? "cargo(s)" : "departamento(s)"}`, tom: d.totais.n ? "blue" : "" }),
      kpi({ titulo: "Salário de ficha (AOA)", valor: fmt(d.totais.ficha), nota: "nível salarial das fichas" }),
      kpi({ titulo: `Salários de ${mesLbl(d.mes)}`, valor: fmt(d.totais.pago), nota: "nos pedidos de pagamento", tom: d.totais.pago ? "good" : "" }),
      kpi({
        titulo: "Diferença pedido × ficha",
        valor: fmt(d.totais.pago - d.totais.ficha),
        tom: d.totais.pago && Math.abs(d.totais.pago - d.totais.ficha) > 0.5 ? "warn" : "",
      }),
    ])}
    <div class="cm-table-wrap"><table class="cm-table">
      <thead><tr><th>${d.por === "cargo" ? "Cargo" : "Departamento"}</th><th style="text-align:center">Pessoas</th><th style="text-align:right">Salário (ficha)</th><th style="text-align:right">Pago no mês</th><th>Peso</th><th style="text-align:right">Valor/hora médio</th></tr></thead>
      <tbody>${
        d.grupos.length
          ? d.grupos.map((g) => linha(g) + (S.abertos.has(g.nome) ? g.sub.map((s) => linha(s, true)).join("") : "")).join("")
          : `<tr><td colspan="6" style="padding:1.25rem;color:var(--cm-muted)">Sem funcionários.</td></tr>`
      }</tbody>
      <tfoot><tr style="font-weight:700"><td>Total</td><td style="text-align:center">${d.totais.n}</td><td style="text-align:right">${fmt(d.totais.ficha)}</td><td style="text-align:right">${fmt(d.totais.pago)}</td><td></td><td></td></tr></tfoot>
    </table></div>
    <p class="cm-lead" style="margin-top:.75rem">«Salário (ficha)» é o nível salarial das fichas (em AOA). «Pago no mês» são os salários desse mês nos pedidos de pagamento, ligados à ficha. Clique numa linha para ver o detalhe por ${d.por === "cargo" ? "departamento" : "cargo"}.</p>`;
}

async function carregar() {
  try {
    const qs = new URLSearchParams({ por: S.por });
    if (S.mes) qs.set("mes", S.mes);
    S.d = await apiRequest(`/rh/custos?${qs}`);
    S.mes = S.d.mes;
    S.erro = null;
  } catch (e) {
    S.erro = e.message;
  }
  render();
}

initRhSalarios(async () => {
  document.addEventListener("change", (e) => {
    if (e.target.id !== "ccMes") return;
    S.mes = e.target.value;
    carregar();
  });
  document.addEventListener("click", (e) => {
    const p = e.target.closest("[data-por]");
    if (p) {
      S.por = p.dataset.por;
      S.abertos.clear();
      return carregar();
    }
    const a = e.target.closest("[data-abre]");
    if (a) {
      const k = a.dataset.abre;
      if (S.abertos.has(k)) S.abertos.delete(k);
      else S.abertos.add(k);
      render();
    }
  });
  render();
  await carregar();
});
