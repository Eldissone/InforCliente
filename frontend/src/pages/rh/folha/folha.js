/**
 * RH › R3 Folha de Salários — protótipo `V.frhs`.
 *
 * Por mês: o salário da ficha × o pedido de pagamento de cada pessoa,
 * adiantamentos descontados, pago e por pagar. Filtros rápidos: Por pagar,
 * Pagos, Sem pedido, Diferença ficha × pedido. Só leitura.
 */

import { apiRequest } from "/services/api.js";
import { el, esc, norm, fmt, mesLbl, initRhSalarios, kpi, kpis } from "/shared/rh/page.js";

const S = { d: null, mes: "", so: "", q: "", erro: null };

const filtros = {
  "": () => true,
  pp: (g) => g.falta > 0.5,
  pg: (g) => !g.semPedido && g.falta <= 0.5,
  sp: (g) => g.semPedido,
  dif: (g) => g.diferenca != null && Math.abs(g.diferenca) > 0.5,
};

function render() {
  if (S.erro) return (el("cmContent").innerHTML = `<div class="cm-note is-bad">Não foi possível carregar: ${esc(S.erro)}</div>`);
  if (!S.d) return (el("cmContent").innerHTML = `<p class="cm-lead">A carregar…</p>`);
  const q = norm(S.q).trim();
  const V0 = S.d.itens.filter((g) => !q || norm([g.nome, g.cargo, g.departamento].join(" ")).includes(q));
  const VL = V0.filter(filtros[S.so] || filtros[""]);
  const soma = (k) => VL.reduce((s, g) => s + (Number(g[k]) || 0), 0);
  const n = (k) => V0.filter(filtros[k]).length;

  el("cmHeadActions").innerHTML = `
    <label class="rh-flt-lbl">Mês <input id="fsMes" type="month" class="cell-manual" value="${esc(S.d.mes)}"></label>
    ${(S.d.meses || [])
      .slice(0, 4)
      .map((m) => `<button type="button" class="cm-chip${m === S.d.mes ? " is-on" : ""}" data-mes="${m}">${esc(mesLbl(m))}</button>`)
      .join("")}
    <input id="fsQ" class="cell-list" type="search" placeholder="Procurar funcionário…" value="${esc(S.q)}" style="min-width:200px">`;

  const chip = (k, l) =>
    `<button type="button" class="cm-chip${S.so === k ? " is-on" : ""}" data-so="${k}"${k && !n(k) ? " disabled" : ""}><span>${l}</span><b>${k ? n(k) : V0.length}</b></button>`;
  const pedidos = (g) =>
    g.semPedido
      ? `<span class="cm-pill is-warn">Sem pedido</span>`
      : g.pedidos
          .map((p) => `<a href="/Financeiro/novoPedido?id=${encodeURIComponent(p.id)}&returnTo=${encodeURIComponent("/rh/folha")}"><b>${esc(p.numero)}</b></a> <span class="fcal-pill">${esc(p.estado)}</span>`)
          .join(" ");

  el("cmContent").innerHTML = `
    ${kpis([
      kpi({ titulo: `Salários de ${mesLbl(S.d.mes)} (bruto)`, valor: fmt(soma("bruto")), nota: `${VL.filter((g) => g.bruto).length} funcionário(s) com pedido`, tom: soma("bruto") ? "blue" : "" }),
      kpi({ titulo: "Adiantamentos descontados", valor: fmt(soma("ad")), nota: `${VL.filter((g) => g.ad).length} funcionário(s)` }),
      kpi({ titulo: "Pago", valor: fmt(soma("pago")), tom: soma("pago") ? "good" : "" }),
      kpi({ titulo: "Por pagar", valor: fmt(soma("falta")), nota: `${n("pp")} funcionário(s)`, tom: soma("falta") > 0.5 ? "warn" : "" }),
      kpi({ titulo: "Salário de ficha", valor: fmt(soma("ficha")), nota: `${n("sp")} sem pedido · ${n("dif")} com diferença`, tom: n("dif") ? "bad" : "" }),
    ])}
    <div class="cm-chips">
      ${chip("", "Todos")}${chip("pp", "Por pagar")}${chip("pg", "Pagos")}${chip("sp", "Sem pedido")}${chip("dif", "Diferença ficha × pedido")}
    </div>
    <div class="cm-table-wrap"><table class="cm-table">
      <thead><tr><th>Funcionário</th><th>Cargo</th><th style="text-align:right">Salário (ficha)</th><th style="text-align:right">Bruto no pedido</th><th style="text-align:right">Diferença</th><th style="text-align:right">Adiant. descontado</th><th style="text-align:right">Líquido</th><th style="text-align:right">Pago</th><th style="text-align:right">Por pagar</th><th>Pedido(s)</th></tr></thead>
      <tbody>${
        VL.length
          ? VL.map(
              (g) => `<tr>
          <td><b>${esc(g.nome)}</b>${g.personId ? "" : ' <span class="cm-pill is-warn" title="Linha de pedido sem ficha de funcionário">sem ficha</span>'}</td>
          <td>${esc(g.cargo)}</td>
          <td style="text-align:right">${g.ficha ? fmt(g.ficha) : "—"}${g.moedaFicha && g.moedaFicha !== "AOA" ? ` <span title="A ficha está noutra moeda — não entra na comparação">(${esc(g.moedaFicha)})</span>` : ""}</td>
          <td style="text-align:right">${g.bruto ? fmt(g.bruto) : "—"}</td>
          <td style="text-align:right${g.diferenca != null && Math.abs(g.diferenca) > 0.5 ? ";color:#a11d1d;font-weight:600" : ""}">${g.diferenca == null ? "—" : fmt(g.diferenca)}</td>
          <td style="text-align:right">${g.ad ? fmt(g.ad) : "—"}</td>
          <td style="text-align:right">${g.liq ? fmt(g.liq) : "—"}</td>
          <td style="text-align:right">${g.pago ? fmt(g.pago) : "—"}</td>
          <td style="text-align:right${g.falta > 0.5 ? ";font-weight:600" : ""}">${g.falta > 0.5 ? fmt(g.falta) : "—"}</td>
          <td>${pedidos(g)}</td>
        </tr>`
            ).join("")
          : `<tr><td colspan="10" style="padding:1.25rem;color:var(--cm-muted)">Nada a mostrar com estes filtros.</td></tr>`
      }</tbody>
      <tfoot><tr style="font-weight:700"><td colspan="2">Total (${VL.length})</td><td style="text-align:right">${fmt(soma("ficha"))}</td><td style="text-align:right">${fmt(soma("bruto"))}</td><td></td><td style="text-align:right">${fmt(soma("ad"))}</td><td style="text-align:right">${fmt(soma("liq"))}</td><td style="text-align:right">${fmt(soma("pago"))}</td><td style="text-align:right">${fmt(soma("falta"))}</td><td></td></tr></tfoot>
    </table></div>
    <p class="cm-lead" style="margin-top:.75rem">Vem dos pedidos de pagamento de pessoal (salários) do mês. Cada linha liga-se à ficha pelo funcionário escolhido no pedido, ou pelo nome quando é único. «Pago» é a parte já paga de cada pedido.</p>`;
}

async function carregar(mes = "") {
  S.d = null;
  render();
  try {
    S.d = await apiRequest(`/rh/folha${mes ? `?mes=${encodeURIComponent(mes)}` : ""}`);
    S.erro = null;
  } catch (e) {
    S.erro = e.message;
  }
  render();
}

initRhSalarios(async () => {
  document.addEventListener("change", (e) => {
    if (e.target.id === "fsMes" && e.target.value) carregar(e.target.value);
  });
  document.addEventListener("click", (e) => {
    const m = e.target.closest("[data-mes]");
    if (m) return carregar(m.dataset.mes);
    const so = e.target.closest("[data-so]");
    if (so) {
      S.so = so.dataset.so;
      render();
    }
  });
  document.addEventListener("input", (e) => {
    if (e.target.id !== "fsQ") return;
    S.q = e.target.value;
    render();
    const n = el("fsQ");
    n.focus();
    n.setSelectionRange(n.value.length, n.value.length);
  });
  await carregar();
});
