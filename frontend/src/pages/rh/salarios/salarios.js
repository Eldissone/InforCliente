/**
 * RH › S2 Salários por Funcionário — protótipo `V.fsalf`.
 *
 * Pesquisa e escolha da pessoa; indicadores Nível Salarial · Adiantamentos ·
 * Salários Pagos · Subcontratado; «Por Mês de Salário» (nível, adiantamentos,
 * salário pago, total e diferença: ✓ / falta / a mais); «Pedidos de Pagamento»
 * com o mês de salário a que cada adiantamento fica alocado (escolhe-se aqui).
 */

import { apiRequest } from "/services/api.js";
import { toast } from "/shared/ui.js";
import { can } from "/shared/permissions.js";
import { el, esc, norm, fmt, mesLbl, fmtD, initRhSalarios, fxk, pillPedido } from "/shared/rh/page.js";

const S = { d: null, chave: "", q: "", erro: null };
const TIPO = { SAL: "Salário", AD: "Adiantamento", SUB: "Subcontratado" };
const voltar = encodeURIComponent("/rh/salarios");

/** Meses para alocar um adiantamento: 6 para trás e 3 para a frente (e o atual). */
function opcoesMes(cur) {
  const S0 = new Set(cur ? [cur] : []);
  const d = new Date();
  for (let i = -6; i <= 3; i++) {
    const x = new Date(Date.UTC(d.getFullYear(), d.getMonth() + i, 1));
    S0.add(x.toISOString().slice(0, 7));
  }
  return [...S0].sort().reverse().map((m) => `<option value="${m}"${m === cur ? " selected" : ""}>${esc(mesLbl(m))}</option>`).join("");
}

function render() {
  if (S.erro) return (el("cmContent").innerHTML = `<div class="cm-note is-bad">Não foi possível carregar: ${esc(S.erro)}</div>`);
  if (!S.d) return (el("cmContent").innerHTML = `<p class="cm-lead">A carregar…</p>`);
  const d = S.d,
    f = d.ficha;
  const q = norm(S.q).trim();
  const lista = d.pessoas.filter((p) => !q || norm(p.nome).includes(q) || p.chave === d.chave);
  const podeAlocar = can("rh", "edit");
  el("cmHeadActions").innerHTML = "";

  const sal = f && f.moeda === "AOA" ? Number(f.salario) || 0 : 0;
  const L = d.linhas;
  const nAd = L.filter((x) => x.tipo === "AD").length,
    nSl = L.filter((x) => x.tipo === "SAL" && x.valor > 0).length,
    nAuto = L.filter((x) => x.tipo === "AD" && x.auto).length;

  el("cmContent").innerHTML = `
    <div class="rh-flt">
      <input id="sfQ" class="cell-list" type="search" placeholder="Procurar funcionário…" value="${esc(S.q)}">
      <select id="sfPessoa" class="cell-list" style="min-width:260px;width:auto">${
        lista.length
          ? lista.map((p) => `<option value="${esc(p.chave)}"${p.chave === d.chave ? " selected" : ""}>${esc(p.nome)}${p.ficha ? "" : " (sem ficha)"}</option>`).join("")
          : `<option value="">— sem funcionários —</option>`
      }</select>
    </div>
    ${
      !d.chave
        ? `<section class="fx2-blk"><p class="fx2-mut">Sem funcionários.</p></section>`
        : `
    ${!f ? `<div class="cm-note is-warn">Esta pessoa aparece nos pedidos de pagamento mas não tem ficha de funcionário.</div>` : ""}
    <div class="fx2-kpis">
      ${fxk("neu", "Nível Salarial", f && f.salario != null ? `${fmt(f.salario)}${f.moeda !== "AOA" ? ` ${esc(f.moeda)}` : ""}` : "—", esc((f && f.cargo) || ""))}
      ${fxk("neu", "Adiantamentos", fmt(d.totais.adiantamentos), `${nAd} pedido(s)${nAuto ? ` · ${nAuto} sem mês indicado` : ""}`)}
      ${fxk("good", "Salários Pagos", fmt(d.totais.salarios), `${nSl} pagamento(s)`)}
      ${d.totais.subcontratados ? fxk("neu", "Subcontratado", fmt(d.totais.subcontratados)) : ""}
    </div>
    <section class="fx2-blk"><h3>Por Mês de Salário</h3>${
      d.meses.length
        ? `<div class="fx2-tw"><table class="fx2-t" style="width:100%"><thead><tr><th>Mês</th><th class="r">Nível Salarial</th><th class="r">Adiantamentos</th><th class="r">Salário Pago</th><th class="r">Total</th><th class="r">Diferença</th></tr></thead>
      <tbody>${d.meses
        .map((m) => {
          const t = m.adiantamentos + m.salarios,
            dif = sal ? sal - t : null;
          const cor = dif != null && Math.abs(dif) > 0.5 ? ` style="color:${dif > 0 ? "#a86800" : "#c2352b"};font-weight:600"` : "";
          return `<tr><td><b>${esc(mesLbl(m.mes))}</b></td><td class="r">${sal ? fmt(sal) : "—"}</td><td class="r">${m.adiantamentos ? fmt(m.adiantamentos) : "—"}</td>
            <td class="r">${m.salarios ? fmt(m.salarios) : "—"}</td><td class="r"><b>${fmt(t)}</b></td>
            <td class="r"${cor}>${dif == null ? "—" : Math.abs(dif) <= 0.5 ? "✓" : `${dif > 0 ? "falta " : "a mais "}${fmt(Math.abs(dif))}`}</td></tr>`;
        })
        .join("")}</tbody></table></div>`
        : `<p class="fx2-mut">Sem pagamentos registados.</p>`
    }</section>
    <section class="fx2-blk"><h3>Pedidos de Pagamento</h3>${
      L.length
        ? `<div class="fx2-tw"><table class="fx2-t" style="width:100%"><thead><tr><th>Data</th><th>Pedido</th><th>Tipo</th><th>Mês de Salário Alocado</th><th class="r">Valor</th><th>Estado</th></tr></thead>
      <tbody>${L.map(
        (x) => `<tr><td>${fmtD(x.data)}</td>
          <td><a href="/Financeiro/novoPedido?id=${encodeURIComponent(x.pedidoId)}&returnTo=${voltar}"><b>${esc(x.pedido || "—")}</b></a></td>
          <td>${esc(x.valor < 0 && x.tipo === "SAL" ? "Desconto de adiantamento" : TIPO[x.tipo] || x.tipo)}</td>
          <td>${
            x.tipo === "AD" && podeAlocar
              ? `<select class="cell-list" style="width:auto;display:inline-block" data-salmes="${esc(x.pedidoId)}|${x.i}">${opcoesMes(x.mes)}</select>${
                  x.auto ? ' <span class="fx2-mut" title="O pedido não indicava o mês: foi alocado ao mês da data do pedido">(automático)</span>' : ""
                }`
              : esc(mesLbl(x.mes))
          }</td>
          <td class="r">${fmt(x.valor)}</td><td>${pillPedido(x.estadoCodigo, x.estado)}</td></tr>`
      ).join("")}</tbody></table></div>`
        : `<p class="fx2-mut">Sem pedidos de pagamento para este funcionário.</p>`
    }</section>`
    }`;
}

async function carregar() {
  try {
    const qs = new URLSearchParams();
    if (S.chave) qs.set("chave", S.chave);
    S.d = await apiRequest(`/rh/salarios-funcionario?${qs}`);
    S.chave = S.d.chave;
    S.erro = null;
  } catch (e) {
    S.erro = e.message;
  }
  render();
}

async function alocar(sel) {
  const [id, i] = sel.dataset.salmes.split("|");
  sel.disabled = true;
  try {
    await apiRequest(`/rh/pedidos/${encodeURIComponent(id)}/linhas/${encodeURIComponent(i)}/mes`, { method: "PATCH", body: { mes: sel.value } });
    toast(`Adiantamento alocado ao salário de ${mesLbl(sel.value)}.`, { type: "success" });
    await carregar();
  } catch (err) {
    sel.disabled = false;
    toast(err?.message || "Não foi possível alocar.", { type: "error" });
  }
}

initRhSalarios(async () => {
  S.chave = new URLSearchParams(location.search).get("chave") || "";
  document.addEventListener("change", (e) => {
    if (e.target.dataset?.salmes) return alocar(e.target);
    if (e.target.id !== "sfPessoa") return;
    S.chave = e.target.value;
    const u = new URL(location.href);
    u.searchParams.set("chave", S.chave);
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
