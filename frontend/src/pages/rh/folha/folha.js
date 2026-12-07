/**
 * RH › S1 Folha de Salários — protótipo `V.frhs`.
 *
 * Mês (+ atalhos dos últimos meses) e pesquisa; 5 indicadores (Salários do Mês ·
 * Adiantamentos Descontados · Líquido a Pagar · Pago · Por Pagar); «Mostrar:»
 * Todos / Por Pagar / Pagos / Sem Pedido / Diferente da Ficha; tabela
 * Funcionário · Salário na Ficha · Salário do Mês (diferença por baixo) ·
 * Adiantamentos (clique: todos os adiantamentos) · Líquido · Pago · Por Pagar ·
 * Pedido / Estado; nota explicativa. Só leitura.
 */

import { apiRequest } from "/services/api.js";
import { el, esc, norm, fmt, mesLbl, initRhSalarios, fxk, chip, pill, pillPedido } from "/shared/rh/page.js";

const S = { d: null, so: "", q: "", erro: null };
const voltar = encodeURIComponent("/rh/folha");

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
  const V0 = S.d.itens.filter((g) => !q || norm(g.nome).includes(q));
  const VL = V0.filter(filtros[S.so] || filtros[""]);
  const soma = (k) => VL.reduce((s, g) => s + (Number(g[k]) || 0), 0);
  const n = (k) => V0.filter(filtros[k]).length;
  el("cmHeadActions").innerHTML = "";

  const est = (g) =>
    g.semPedido
      ? pill("Sem pedido")
      : g.pedidos.map((p) => `<a href="/Financeiro/novoPedido?id=${encodeURIComponent(p.id)}&returnTo=${voltar}"><b>${esc(p.numero)}</b></a> ${pillPedido(p.estadoCodigo, p.estado)}`).join(" ");

  el("cmContent").innerHTML = `
    <div class="rh-flt">
      <label class="rh-flt-t" style="display:inline-flex;gap:.4rem;align-items:center">Mês <input id="fsMes" type="month" class="cell-manual" value="${esc(S.d.mes)}" style="width:auto"></label>
      ${(S.d.meses || []).length ? `<span class="rh-flt-t">${S.d.meses.slice(0, 8).map((m) => `<button type="button" class="lnk${m === S.d.mes ? " b" : ""}" data-mes="${m}">${esc(mesLbl(m))}</button>`).join(" · ")}</span>` : ""}
      <input id="fsQ" class="cell-list" type="search" placeholder="Procurar funcionário…" value="${esc(S.q)}">
    </div>
    <div class="fx2-kpis">
      ${fxk("neu", "Salários do Mês", fmt(soma("bruto")), `${VL.filter((g) => g.bruto).length} funcionário(s) com pedido`)}
      ${fxk("neu", "Adiantamentos Descontados", fmt(soma("ad")), `${VL.filter((g) => g.ad).length} funcionário(s)`)}
      ${fxk("neu", "Líquido a Pagar", fmt(soma("liq")), "salário − adiantamentos")}
      ${fxk("good", "Pago", fmt(soma("pago")), "pelo Centro de Pagamentos")}
      ${fxk(soma("falta") > 0.5 ? "bad" : "good", "Por Pagar", fmt(soma("falta")), `${n("pp")} funcionário(s)`)}
    </div>
    <div class="rh-flt"><span class="rh-flt-t">Mostrar:</span>
      ${chip(!S.so, "Todos", V0.length, 'data-so=""')}
      ${chip(S.so === "pp", "Por Pagar", n("pp"), 'data-so="pp"', !n("pp"))}
      ${chip(S.so === "pg", "Pagos", n("pg"), 'data-so="pg"', !n("pg"))}
      ${chip(S.so === "sp", "Sem Pedido", n("sp"), 'data-so="sp"', !n("sp"))}
      ${chip(S.so === "dif", "Diferente da Ficha", n("dif"), 'data-so="dif"', !n("dif"))}
    </div>
    <section class="fx2-blk" style="padding:0">${
      VL.length
        ? `<div class="fx2-tw" style="border:0"><table class="fx2-t" style="width:100%">
      <thead><tr><th>Funcionário</th><th class="r">Salário na Ficha</th><th class="r">Salário do Mês</th><th class="r">Adiantamentos</th><th class="r">Líquido a Pagar</th><th class="r">Pago</th><th class="r">Por Pagar</th><th>Pedido / Estado</th></tr></thead>
      <tbody>${VL.map((g) => {
        const nAd = (g.adiantamentos || []).length;
        return `<tr>
          <td><b>${esc(g.nome)}</b>${g.personId ? "" : ' <span class="fx2-mut">(sem ficha)</span>'}</td>
          <td class="r">${
            g.moedaFicha && g.moedaFicha !== "AOA" && g.fichaOriginal
              ? `${fmt(g.fichaOriginal)} ${esc(g.moedaFicha)}<div class="fx2-mut" style="font-size:.72rem">${g.semCambio ? "sem câmbio" : `≈ ${fmt(g.ficha)} AOA`}</div>`
              : g.ficha
                ? fmt(g.ficha)
                : '<span class="fx2-mut">—</span>'
          }${g.esperado && Math.abs(g.esperado - g.ficha) > 0.5 ? `<div class="fx2-mut" style="font-size:.72rem" title="${g.origem === "Estrangeiro" ? "Estrangeiro: subsídio de férias / de Natal neste mês" : "Nacional: 13.º repartido de julho a dezembro"}">esperado ${fmt(g.esperado)}</div>` : ""}${g.origem === "Estrangeiro" ? '<div class="fx2-mut" style="font-size:.72rem">expatriado</div>' : ""}</td>
          <td class="r">${g.bruto ? fmt(g.bruto) : '<span class="fx2-mut">—</span>'}${
            g.diferenca != null && Math.abs(g.diferenca) > 0.5 ? `<div style="color:#c2352b;font-size:.72rem" title="Diferença para o salário esperado do mês (${fmt(g.esperado)}, pela Condição Salarial)">${g.diferenca > 0 ? "+" : ""}${fmt(g.diferenca)}</div>` : ""
          }</td>
          <td class="r">${
            nAd
              ? `<button type="button" class="lnk" style="background:none;border:0;cursor:pointer;color:inherit;font:inherit" data-ad="${esc(g.chave)}" title="Ver todos os adiantamentos">${g.ad ? `−${fmt(g.ad)}` : "—"}${
                  g.adPendente ? `<div style="color:#a86800;font-size:.72rem">${fmt(g.adPendente)} por descontar</div>` : ""
                }</button>`
              : g.ad
                ? `−${fmt(g.ad)}`
                : "—"
          }</td>
          <td class="r"><b>${g.liq ? fmt(g.liq) : "—"}</b></td>
          <td class="r">${g.pago > 0.005 ? `<span style="color:#1d8a55">${fmt(g.pago)}</span>` : "—"}</td>
          <td class="r"${g.falta > 0.5 ? ' style="color:#c2352b"' : ""}>${g.falta > 0.5 ? fmt(g.falta) : "—"}</td>
          <td>${est(g)}</td></tr>`;
      }).join("")}</tbody>
      <tfoot><tr><td><b>Total</b></td><td class="r"><b>${fmt(soma("ficha"))}</b></td><td class="r"><b>${fmt(soma("bruto"))}</b></td><td class="r"><b>${soma("ad") ? `−${fmt(soma("ad"))}` : "—"}</b></td><td class="r"><b>${fmt(soma("liq"))}</b></td><td class="r"><b>${fmt(soma("pago"))}</b></td><td class="r"><b>${fmt(soma("falta"))}</b></td><td></td></tr></tfoot>
      </table></div>`
        : `<p class="fx2-mut" style="padding:14px">Sem funcionários com estes filtros em ${esc(mesLbl(S.d.mes))}.</p>`
    }</section>
    <p class="rh-nota"><b>Salário na Ficha</b> = o salário definido na ficha do funcionário (RH › Funcionários); por baixo, o <b>esperado</b> do mês pela Condição Salarial (nacional: +1/6 de julho a dezembro; estrangeiro: +1 salário nos meses do subsídio de férias e de Natal). «Diferente da Ficha» compara o salário do mês com este esperado. <b>Salário do Mês</b> = o salário que o RH pôs no pedido deste mês. <b>Adiantamentos</b> = os adiantamentos descontados neste salário (clique para ver todos). <b>Líquido a Pagar</b> = salário do mês − adiantamentos. <b>Pago</b> = o que já foi pago no Centro de Pagamentos. <b>Por Pagar</b> = líquido − pago.</p>`;
}

function verAdiantamentos(chave) {
  const g = S.d.itens.find((x) => x.chave === chave);
  if (!g) return;
  const L = g.adiantamentos || [];
  window.alert(
    `${g.nome} — adiantamentos\n\n${L.map((x) => `• ${x.pedido} · ${mesLbl(x.mes)} · ${fmt(x.valor)} · ${x.estado}`).join("\n") || "Sem adiantamentos."}\n\nTotal: ${fmt(
      L.reduce((s, x) => s + x.valor, 0)
    )} · por descontar: ${fmt(g.adPendente || 0)}`
  );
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
    const a = e.target.closest("[data-ad]");
    if (a) return verAdiantamentos(a.dataset.ad);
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
