/**
 * RH › R4 Salários por Funcionário — protótipo `V.fsalf`.
 *
 * Escolhe-se a pessoa (fichas e nomes que aparecem nos pedidos) e o ano: mês a
 * mês, salários, adiantamentos e subcontratados, e a lista dos pedidos. Só leitura.
 */

import { apiRequest } from "/services/api.js";
import { el, esc, norm, fmt, mesLbl, initRhSalarios, kpi, kpis } from "/shared/rh/page.js";

const S = { d: null, chave: "", ano: "", q: "", erro: null };
const TIPO = { SAL: "Salários", AD: "Adiantamento", SUB: "Subcontratados" };

function render() {
  if (S.erro) return (el("cmContent").innerHTML = `<div class="cm-note is-bad">Não foi possível carregar: ${esc(S.erro)}</div>`);
  if (!S.d) return (el("cmContent").innerHTML = `<p class="cm-lead">A carregar…</p>`);
  const d = S.d;
  const q = norm(S.q).trim();
  const lista = d.pessoas.filter((p) => !q || norm(p.nome).includes(q) || p.chave === d.chave);
  el("cmHeadActions").innerHTML = `
    <input id="sfQ" class="cell-list" type="search" placeholder="Procurar pessoa…" value="${esc(S.q)}" style="min-width:180px">
    <select id="sfPessoa" class="cell-list" style="min-width:16rem">${
      lista.length
        ? lista.map((p) => `<option value="${esc(p.chave)}"${p.chave === d.chave ? " selected" : ""}>${esc(p.nome)}${p.ficha ? "" : " (sem ficha)"}</option>`).join("")
        : `<option value="">— sem funcionários nem pedidos de pessoal —</option>`
    }</select>
    <select id="sfAno" class="cell-list"><option value=""${d.ano ? "" : " selected"}>Todos os anos</option>${[...new Set([...(d.ano ? [d.ano] : []), ...d.anos])]
      .sort()
      .reverse()
      .map((a) => `<option${a === d.ano ? " selected" : ""}>${a}</option>`)
      .join("")}</select>`;
  const f = d.ficha;
  const tot = d.totais.salarios + d.totais.adiantamentos + d.totais.subcontratados;
  el("cmContent").innerHTML = `
    ${
      !d.chave
        ? `<div class="cm-note is-warn">Ainda não há funcionários registados nem pedidos de pagamento de pessoal. Crie as fichas em RH › Funcionários.</div>`
        : !f
          ? `<div class="cm-note is-warn">Esta pessoa aparece nos pedidos de pagamento mas não tem ficha de funcionário (ligue as linhas no pedido, ou crie a ficha em RH › Funcionários).</div>`
          : ""
    }
    ${kpis([
      f && kpi({ titulo: f.nome, valor: esc([f.cargo, f.departamento].filter(Boolean).join(" · ") || "—"), nota: f.custoHora != null ? `custo/hora ${fmt(f.custoHora)}` : "" }),
      f && kpi({ titulo: "Salário (ficha)", valor: f.salario != null ? fmt(f.salario) : "—", nota: f.salario != null ? esc(f.moeda) : "por preencher na ficha", tom: f.salario != null ? "blue" : "warn" }),
      kpi({ titulo: `Salários${d.ano ? ` ${esc(d.ano)}` : ""}`, valor: fmt(d.totais.salarios), tom: d.totais.salarios ? "good" : "" }),
      kpi({ titulo: "Adiantamentos", valor: fmt(d.totais.adiantamentos), tom: d.totais.adiantamentos ? "warn" : "" }),
      kpi({ titulo: "Subcontratados", valor: fmt(d.totais.subcontratados) }),
      kpi({ titulo: "Total pedido", valor: fmt(tot), nota: `${d.meses.length} mês(es)` }),
    ])}
    <div class="cm-table-wrap"><table class="cm-table">
      <thead><tr><th>Mês</th><th style="text-align:right">Salários</th><th style="text-align:right">Adiantamentos</th><th style="text-align:right">Subcontratados</th><th style="text-align:right">Total</th></tr></thead>
      <tbody>${
        d.meses.length
          ? d.meses
              .map(
                (m) => `<tr><td>${esc(mesLbl(m.mes))}</td><td style="text-align:right">${m.salarios ? fmt(m.salarios) : "—"}</td><td style="text-align:right">${m.adiantamentos ? fmt(m.adiantamentos) : "—"}</td><td style="text-align:right">${m.subcontratados ? fmt(m.subcontratados) : "—"}</td><td style="text-align:right"><b>${fmt(m.salarios + m.adiantamentos + m.subcontratados)}</b></td></tr>`
              )
              .join("")
          : `<tr><td colspan="5" style="padding:1.25rem;color:var(--cm-muted)">Sem pedidos de pagamento para esta pessoa${d.ano ? ` em ${esc(d.ano)}` : ""}.</td></tr>`
      }</tbody>
    </table></div>
    ${
      d.linhas.length
        ? `<h4 class="cm-panel-title" style="font-size:.8125rem;margin:1rem 0 .5rem">Pedidos de pagamento</h4>
    <div class="cm-table-wrap"><table class="cm-table">
      <thead><tr><th>Mês</th><th>Pedido</th><th>Tipo</th><th>Estado</th><th style="text-align:right">Valor</th></tr></thead>
      <tbody>${d.linhas
        .map(
          (l) => `<tr><td>${esc(mesLbl(l.mes))}</td><td><a href="/Financeiro/novoPedido?id=${encodeURIComponent(l.pedidoId)}&returnTo=${encodeURIComponent("/rh/salarios")}"><b>${esc(l.pedido)}</b></a></td><td>${esc(
            l.valor < 0 && l.tipo === "SAL" ? "Desconto de adiantamento" : TIPO[l.tipo] || l.tipo
          )}</td><td><span class="fcal-pill">${esc(l.estado)}</span></td><td style="text-align:right">${fmt(l.valor)}</td></tr>`
        )
        .join("")}</tbody>
    </table></div>`
        : ""
    }`;
}

async function carregar() {
  try {
    const qs = new URLSearchParams();
    if (S.chave) qs.set("chave", S.chave);
    if (S.ano) qs.set("ano", S.ano);
    S.d = await apiRequest(`/rh/salarios-funcionario?${qs}`);
    S.chave = S.d.chave;
    S.erro = null;
  } catch (e) {
    S.erro = e.message;
  }
  render();
}

initRhSalarios(async () => {
  const pq = new URLSearchParams(location.search);
  S.chave = pq.get("chave") || "";
  S.ano = /^\d{4}$/.test(pq.get("ano") || "") ? pq.get("ano") : String(new Date().getFullYear());
  document.addEventListener("change", (e) => {
    if (e.target.id === "sfPessoa") S.chave = e.target.value;
    else if (e.target.id === "sfAno") S.ano = e.target.value;
    else return;
    const u = new URL(location.href);
    u.searchParams.set("chave", S.chave);
    if (S.ano) u.searchParams.set("ano", S.ano);
    else u.searchParams.delete("ano");
    history.replaceState(null, "", u);
    carregar();
  });
  document.addEventListener("input", (e) => {
    if (e.target.id !== "sfQ") return;
    S.q = e.target.value;
    render();
    const n = el("sfQ");
    n.focus();
    n.setSelectionRange(n.value.length, n.value.length);
  });
  render();
  await carregar();
});
