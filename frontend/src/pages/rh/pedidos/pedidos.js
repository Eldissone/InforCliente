/**
 * RH › R2 Pedidos de Pagamento — protótipo `V.frhp` com a coluna «Comprovativo»
 * (v702 / v712).
 *
 * Lista os pedidos de pessoal (salários, adiantamentos, subcontratados) e os
 * impostos do RH (IRT, IRT-B, INSS): Pedido · Tipo · Mês · Colaboradores ·
 * Valor · Data Limite · Estado · Comprovativo. Só leitura — aprovar e pagar
 * continua no Centro de Pagamentos. Os valores dos pedidos de pessoal só
 * aparecem com «RH › Ver salários e IBAN».
 */

import { checkAuth } from "/services/auth.js";
import { apiRequest, getAssetUrl } from "/services/api.js";
import { guardPageAccess, initPermissionLayer, can } from "/shared/permissions.js";
import { wireLogout, wireUsersNav } from "/shared/session.js";
import { initMobileMenu, escapeHtml } from "/shared/ui.js";
import { kpi, kpis } from "/shared/rh/page.js";
import "/shared/fileViewer.js";

checkAuth();

const el = (id) => document.getElementById(id);
const esc = (v) => escapeHtml(String(v ?? ""));
const norm = (v) =>
  String(v ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();
const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const mesLbl = (m) => (m ? `${MESES[Number(m.slice(5, 7)) - 1] || ""} ${m.slice(0, 4)}` : "—");
const fmt = (v) => (v == null ? "—" : Number(v).toLocaleString("pt-PT", { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
const fmtD = (v) => (v ? String(v).slice(0, 10).split("-").reverse().join("/") : "—");

const S = { d: null, mes: "", tipo: "", so: "", q: "", erro: null };

function linhas() {
  const q = norm(S.q).trim();
  return (S.d?.items || []).filter(
    (p) =>
      (!S.mes || p.mes === S.mes) &&
      (!S.tipo || p.tipo === S.tipo) &&
      (!S.so || (S.so === "semcp" ? !p.comprovativos.length && p.estadoCodigo === "PAGO" : S.so === "aberto" ? p.estadoCodigo !== "PAGO" : p.estadoCodigo === "PAGO")) &&
      (!q || norm([p.number, p.tipo, p.estado, ...(p.linhas || []).map((l) => l.nome)].join(" ")).includes(q))
  );
}

function celComprovativo(p) {
  const L = p.comprovativos || [];
  if (!L.length) {
    const t = p.estadoCodigo === "PAGO" ? "Pago, mas o comprovativo ainda não foi anexado" : "Ainda não pago";
    return `<span style="color:var(--cm-muted)" title="${esc(t)}">—</span>`;
  }
  const a = L[0];
  return `<a href="${esc(getAssetUrl(a.url))}" target="_blank" rel="noopener" data-file-view data-file-name="${esc(a.nome || "Comprovativo")}" data-file-category="Comprovativo de pagamento" title="${esc(a.nome || "Comprovativo")}">📎 Comprovativo</a>${
    L.length > 1 ? ` <span style="color:var(--cm-muted);font-size:.75rem" title="${L.length} comprovativos — abra o pedido para ver todos">+${L.length - 1}</span>` : ""
  }`;
}

function render() {
  if (S.erro) return (el("cmContent").innerHTML = `<div class="cm-note is-bad">Não foi possível carregar: ${esc(S.erro)}</div>`);
  if (!S.d) return (el("cmContent").innerHTML = `<p class="cm-lead">A carregar…</p>`);
  const L = linhas();
  const tipos = [...new Set((S.d.items || []).map((p) => p.tipo))].sort();
  const verSal = S.d.verSalarios;
  const tot = L.reduce((s, p) => s + (Number(p.valor) || 0), 0);

  el("cmHeadActions").innerHTML = `
    <select id="rpMes" class="cell-list" aria-label="Mês"><option value="">Todos os meses</option>${(S.d.meses || [])
      .map((m) => `<option value="${m}"${S.mes === m ? " selected" : ""}>${esc(mesLbl(m))}</option>`)
      .join("")}</select>
    <select id="rpTipo" class="cell-list" aria-label="Tipo"><option value="">Todos os tipos</option>${tipos
      .map((t) => `<option${S.tipo === t ? " selected" : ""}>${esc(t)}</option>`)
      .join("")}</select>
    <input id="rpQ" class="cell-list" type="search" placeholder="Procurar pedido ou colaborador…" value="${esc(S.q)}" style="min-width:220px">
    ${can("pedidosExtras", "create") ? `<a class="cm-chip is-on rh-acao" href="/Financeiro/novoPedido?type=PESSOAL&returnTo=${encodeURIComponent("/rh/pedidos")}">+ Pedido de pessoal</a>` : ""}`;

  const base = S.d.items || [];
  const soma = (L) => L.reduce((s, p) => s + (Number(p.falta) || 0), 0);
  const nAb = base.filter((p) => p.estadoCodigo !== "PAGO"),
    nPg = base.filter((p) => p.estadoCodigo === "PAGO");
  const f = (k, titulo, L, nota, tom) =>
    kpi({ titulo, valor: L.length, nota, tom: L.length ? tom : "", data: `data-so="${k}"`, on: S.so === k, disabled: k !== "" && !L.length });
  el("cmContent").innerHTML = `
    ${kpis([
      f("", "Todos os pedidos", base, verSal ? `total ${fmt(base.reduce((s, p) => s + (Number(p.valor) || 0), 0))}` : "", "blue"),
      f("aberto", "Por pagar", nAb, verSal && nAb.length ? `falta ${fmt(soma(nAb))}` : "", "warn"),
      f("pago", "Pagos", nPg, "", "good"),
      f("semcp", "Pagos sem comprovativo", base.filter((p) => p.estadoCodigo === "PAGO" && !p.comprovativos.length), "anexar no Centro de Pagamentos", "bad"),
    ])}
    ${L.length !== base.length ? `<p class="cm-lead" style="margin:-.25rem 0 .5rem">${L.length} de ${base.length} pedido(s) com os filtros${verSal ? ` · total ${fmt(tot)}` : ""}.</p>` : ""}
    <div class="cm-table-wrap">
      <table class="cm-table">
        <thead><tr><th>Pedido</th><th>Tipo</th><th>Mês</th><th style="text-align:right">Colaboradores</th><th style="text-align:right">Valor</th><th>Data Limite</th><th>Estado</th><th>Comprovativo</th></tr></thead>
        <tbody>${
          L.length
            ? L.map(
                (p) => `<tr>
            <td><a href="/Financeiro/novoPedido?id=${encodeURIComponent(p.id)}&returnTo=${encodeURIComponent("/rh/pedidos")}"><b>${esc(p.number)}</b></a></td>
            <td>${esc(p.tipo)}</td>
            <td>${esc(mesLbl(p.mes))}</td>
            <td style="text-align:right">${p.colaboradores == null ? "—" : `${p.colaboradores}${
              p.colaboradores && p.ligados < p.colaboradores
                ? ` <span style="color:var(--cm-muted);font-size:.75rem" title="Colaboradores ligados à ficha do funcionário">(${p.ligados} com ficha)</span>`
                : ""
            }`}</td>
            <td style="text-align:right">${p.valor == null ? `<span style="color:var(--cm-muted)" title="Só com «RH › Ver salários e IBAN»">•••</span>` : fmt(p.valor)}</td>
            <td>${fmtD(p.dataLimite)}</td>
            <td><span class="fcal-pill">${esc(p.estado)}</span></td>
            <td style="white-space:nowrap">${celComprovativo(p)}</td>
          </tr>`
              ).join("")
            : `<tr><td colspan="8" style="padding:1.25rem;color:var(--cm-muted)">Não há pedidos do RH com estes filtros.</td></tr>`
        }</tbody>
      </table>
    </div>`;
}

async function carregar() {
  try {
    S.d = await apiRequest("/rh/pedidos");
    S.erro = null;
  } catch (e) {
    S.erro = e.message;
  }
  render();
}

(async () => {
  const ok = await guardPageAccess("rh", "view");
  if (!ok) return;
  initMobileMenu();
  wireLogout();
  wireUsersNav();
  await initPermissionLayer();
  // Os filtros funcionam sobre a lista já carregada (o mês filtra aqui, sem pedir de novo).
  document.addEventListener("change", (e) => {
    if (e.target.id === "rpMes") S.mes = e.target.value;
    else if (e.target.id === "rpTipo") S.tipo = e.target.value;
    else return;
    render();
  });
  document.addEventListener("input", (e) => {
    if (e.target.id !== "rpQ") return;
    S.q = e.target.value;
    render();
    const n = el("rpQ");
    n.focus();
    n.setSelectionRange(n.value.length, n.value.length);
  });
  document.addEventListener("click", (e) => {
    const b = e.target.closest("[data-so]");
    if (!b) return;
    S.so = b.dataset.so;
    render();
  });
  render();
  await carregar();
})();
