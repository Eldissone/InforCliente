/**
 * RH › R6 Custos por Cargo e Departamento — protótipo `V.frhcc`.
 *
 * «Agrupar:» Por Departamento / Por Cargo e o mês; 3 indicadores (Colaboradores ·
 * Salários de Base (Fichas) · Salários Pagos no Mês); tabela Departamento › Cargo
 * (ou Cargo › Departamento) · Colaboradores · Salário de Base · Pago no Mês ·
 * Média por Pessoa · Valor/Hora Médio · % do Pago, com as sub-linhas. Só leitura.
 */

import { apiRequest } from "/services/api.js";
import { el, esc, fmt, mesLbl, initRhSalarios, fxk, chip } from "/shared/rh/page.js";

const S = { d: null, mes: "", por: "dep", erro: null };
const pct = (v) => `${Number(v || 0).toLocaleString("pt-PT", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;

function render() {
  if (S.erro) return (el("cmContent").innerHTML = `<div class="cm-note is-bad">Não foi possível carregar: ${esc(S.erro)}</div>`);
  if (!S.d) return (el("cmContent").innerHTML = `<p class="cm-lead">A carregar…</p>`);
  const d = S.d;
  el("cmHeadActions").innerHTML = "";
  const row = (g, sub) => `<tr${sub ? "" : ' style="font-weight:600;background:rgba(127,140,160,.08)"'}>
      <td${sub ? ' style="padding-left:22px"' : ""}>${sub ? "› " : ""}${esc(g.nome)}</td>
      <td class="c">${g.n}</td>
      <td class="r">${g.ficha ? fmt(g.ficha) : "—"}</td>
      <td class="r">${g.pago ? fmt(g.pago) : "—"}</td>
      <td class="r">${g.pago ? fmt(g.mediaPorPessoa) : "—"}</td>
      <td class="r">${g.valorHoraMedio != null ? fmt(g.valorHoraMedio) : "—"}</td>
      <td class="r">${g.pago ? pct(g.pct) : "—"}</td></tr>`;
  el("cmContent").innerHTML = `
    <div class="rh-flt">
      <span class="rh-flt-t">Agrupar:</span>
      ${chip(d.por === "dep", "Por Departamento", null, 'data-por="dep"')}
      ${chip(d.por === "cargo", "Por Cargo", null, 'data-por="cargo"')}
      <span class="rh-flt-t" style="margin-left:12px">Mês:</span>
      <select id="ccMes" class="cell-list" style="width:auto">${[...new Set([d.mes, ...(d.meses || [])])]
        .filter(Boolean)
        .map((m) => `<option value="${m}"${m === d.mes ? " selected" : ""}>${esc(mesLbl(m))}</option>`)
        .join("")}</select>
    </div>
    <div class="fx2-kpis">
      ${fxk("neu", "Colaboradores", d.totais.n)}
      ${fxk("neu", "Salários de Base (Fichas)", fmt(d.totais.ficha), `${d.totais.comSalario || 0} de ${d.totais.n} fichas com salário`)}
      ${fxk("good", "Salários Pagos no Mês", fmt(d.totais.pago), esc(mesLbl(d.mes)))}
    </div>
    <section class="fx2-blk" style="padding:0"><div class="fx2-tw" style="border:0"><table class="fx2-t" style="width:100%">
      <thead><tr><th>${d.por === "cargo" ? "Cargo › Departamento" : "Departamento › Cargo"}</th><th class="c">Colaboradores</th><th class="r">Salário de Base (Fichas)</th><th class="r">Pago no Mês</th><th class="r">Média por Pessoa</th><th class="r">Valor/Hora Médio</th><th class="r">% do Pago</th></tr></thead>
      <tbody>${d.grupos.map((g) => row(g) + g.sub.map((x) => row(x, true)).join("")).join("") || '<tr><td colspan="7" class="fx2-mut">Sem colaboradores.</td></tr>'}</tbody>
    </table></div></section>
    <p class="rh-nota">Para os valores de base ficarem certos, preencha o salário em cada ficha (RH › Funcionários). O departamento e o cargo também se escolhem na ficha. O valor/hora é o custo por hora da ficha ou, sem ele, o salário ÷ 176 h.</p>`;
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
    if (!p) return;
    S.por = p.dataset.por;
    carregar();
  });
  render();
  await carregar();
});
