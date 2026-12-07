/**
 * RH › R2 Pedidos de Pagamento — protótipo `V.frhp` (v604 + pesquisa v13 +
 * coluna «Comprovativo» v702/v712).
 *
 * Pedidos de pessoal (salários, adiantamentos, subcontratados) e impostos do
 * pessoal (INSS, IRT) — incluindo os registados em Impostos ainda sem pedido.
 * Pesquisa, linha «Tipo» e linha «Situação» com contagens; aviso dos
 * adiantamentos por descontar. Só leitura: aprovar e pagar faz-se no Centro de
 * Pagamentos. Os valores de salários só com «RH › Ver salários e IBAN».
 */

import { checkAuth } from "/services/auth.js";
import { apiRequest, getAssetUrl } from "/services/api.js";
import { guardPageAccess, initPermissionLayer, can } from "/shared/permissions.js";
import { wireLogout, wireUsersNav } from "/shared/session.js";
import { initMobileMenu } from "/shared/ui.js";
import { el, esc, norm, fmt, mesLbl, fmtD, chip, pillPedido } from "/shared/rh/page.js";
import "/shared/fileViewer.js";

checkAuth();

const TIPOS = ["Salário", "Adiantamento", "Subcontratado", "INSS", "IRT"];
const SITUACOES = ["Por aprovar", "Por pagar", "Atrasado", "Pago", "Rejeitado"];
// Plano v746 RH (protótipo `pagHtml`): «Pedido por» (na área RH, por omissão todos) e «Obra».
const S = { d: null, t: "", e: "", q: "", u: "", ob: "", erro: null };
const voltar = encodeURIComponent("/rh/pedidos");

function celComprovativo(p) {
  const L = p.comprovativos || [];
  if (!L.length) {
    const t = p.obrigacao ? "Ainda sem pedido de pagamento" : p.estadoCodigo === "PAGO" ? "Pago, mas o comprovativo ainda não foi anexado" : "Ainda não pago";
    return `<span class="fx2-mut" title="${esc(t)}">—</span>`;
  }
  const a = L[0];
  return `<a href="${esc(getAssetUrl(a.url))}" target="_blank" rel="noopener" data-file-view data-file-name="${esc(a.nome || "Comprovativo")}" data-file-category="Comprovativo de pagamento"><span class="material-symbols-outlined fx-ic" aria-hidden="true">attach_file</span>Comprovativo</a>${
    L.length > 1 ? ` <span class="fx2-mut" title="${L.length} comprovativos — abra o pedido para ver todos">+${L.length - 1}</span>` : ""
  }`;
}

function render() {
  if (S.erro) return (el("cmContent").innerHTML = `<div class="cm-note is-bad">Não foi possível carregar: ${esc(S.erro)}</div>`);
  if (!S.d) return (el("cmContent").innerHTML = `<p class="cm-lead">A carregar…</p>`);
  const q = norm(S.q).trim();
  const eu = S.d.eu || {};
  const porU = (p) => !S.u || (S.u === "__me" ? p.pedidoPorId === eu.id || (eu.nome && p.pedidoPor === eu.nome) : p.pedidoPor === S.u);
  const porOb = (p) => !S.ob || (S.ob === "__sede" ? !p.obra : p.obra?.id === S.ob);
  const A = (S.d.items || []).filter(
    (p) => porU(p) && porOb(p) && (!q || norm([p.number, p.tipo, p.estado, mesLbl(p.mes), p.valor, p.pedidoPor, p.obra?.code, ...(p.linhas || []).map((l) => l.nome)].join(" ")).includes(q))
  );
  const U = [...new Set((S.d.items || []).map((p) => p.pedidoPor).filter(Boolean))].sort((a, b) => a.localeCompare(b, "pt"));
  const OB = [...new Map((S.d.items || []).filter((p) => p.obra).map((p) => [p.obra.id, p.obra])).values()].sort((a, b) => String(a.code).localeCompare(String(b.code)));
  // valor de cada situação: o pago nos pagos, o que falta nos outros (só com os valores visíveis)
  const valSit = (L, sit) => {
    const v = L.reduce((t, x) => t + (sit === "Pago" ? Number(x.pago) || 0 : Number(x.falta ?? x.valor) || 0), 0);
    return L.some((x) => x.valor != null) ? ` · ${fmt(v)}` : "";
  };
  const L1 = A.filter((x) => !S.e || x.situacao === S.e); // para contar os tipos
  const L2 = A.filter((x) => !S.t || x.tipo === S.t); // para contar as situações
  const L = L1.filter((x) => !S.t || x.tipo === S.t);
  const AD = S.d.adiantamentos || [];

  el("cmHeadActions").innerHTML = can("pedidosExtras", "create")
    ? `<a class="finance-btn finance-btn--primary rh-acao" href="/Financeiro/novoPedido?type=PESSOAL&returnTo=${voltar}">+ Pedido de Pessoal</a>
       <a class="finance-btn finance-btn--primary" href="/Financeiro/novoPedido?type=IMPOSTOS&returnTo=${voltar}">+ Pedido de Impostos (INSS / IRT)</a>`
    : "";

  el("cmContent").innerHTML = `
    ${
      AD.length
        ? `<div class="cm-note is-bad" style="border-left:4px solid #c2352b">⚠ <b>${AD.length}</b> pessoa(s) com adiantamento por descontar: ${AD.map(
            (a) => `${esc(a.nome)} −${fmt(a.pendente)} (${a.pedidos.map((x) => `<a href="/Financeiro/novoPedido?id=${encodeURIComponent(x.id)}&returnTo=${voltar}">${esc(x.numero)}</a>`).join(", ")})`
          ).join(" · ")} — desconte-o no próximo pedido de salário (linha com valor negativo).</div>`
        : ""
    }
    <div class="rh-flt"><input id="rpQ" class="cell-list" type="search" placeholder="Pesquisar pedido, funcionário, mês, valor…" value="${esc(S.q)}">
      <label class="rh-flt-t">Pedido por <select class="cell-list" data-rpsel="u"><option value="">Todos os utilizadores</option><option value="__me"${S.u === "__me" ? " selected" : ""}>Os meus pedidos</option>${U.map((x) => `<option${S.u === x ? " selected" : ""}>${esc(x)}</option>`).join("")}</select></label>
      <label class="rh-flt-t">Obra <select class="cell-list" data-rpsel="ob"><option value="">Todas as obras</option><option value="__sede"${S.ob === "__sede" ? " selected" : ""}>Sede (sem obra)</option>${OB.map((o) => `<option value="${esc(o.id)}"${S.ob === o.id ? " selected" : ""}>${esc(`${o.code || ""} · ${o.name || ""}`)}</option>`).join("")}</select></label>
      <span class="fx2-mut">${L.length} pedido(s)</span></div>
    <div class="rh-flt"><span class="rh-flt-t">Tipo:</span>
      ${chip(!S.t, "Todos", L1.length, 'data-rpf="t|"')}
      ${TIPOS.map((t) => chip(S.t === t, t, L1.filter((x) => x.tipo === t).length, `data-rpf="t|${t}"`, !L1.some((x) => x.tipo === t))).join("")}
    </div>
    <div class="rh-flt"><span class="rh-flt-t">Situação:</span>
      ${chip(!S.e, "Todas", L2.length, 'data-rpf="e|"')}
      ${SITUACOES.map((s) => {
        const X = L2.filter((x) => x.situacao === s);
        return chip(S.e === s, `${s}${X.length ? valSit(X, s) : ""}`, X.length, `data-rpf="e|${s}"`, !X.length);
      }).join("")}
    </div>
    <section class="fx2-blk" style="padding:0">${
      L.length
        ? `<div class="fx2-tw" style="border:0"><table class="fx2-t" style="width:100%">
      <thead><tr><th>Pedido</th><th>Data</th><th>Pedido por</th><th>Tipo</th><th>Mês</th><th>Obra</th><th class="r">Colaboradores</th><th class="r">Valor</th><th class="r">Pago</th><th>Vence</th><th>Estado</th><th>Comprovativo</th></tr></thead>
      <tbody>${L.map(
        (p) => `<tr${p.obrigacao ? "" : ` data-href="/Financeiro/novoPedido?id=${encodeURIComponent(p.id)}&returnTo=${voltar}"`}>
          <td><b>${esc(p.number || "—")}</b></td>
          <td>${p.data ? fmtD(p.data) : "—"}</td>
          <td class="fx2-mut">${esc(p.pedidoPor || "—")}</td>
          <td>${esc(p.tipo)}</td>
          <td>${p.mes ? esc(mesLbl(p.mes)) : "—"}</td>
          <td class="fx2-mut" title="${esc(p.obra?.name || "Sede")}">${esc(p.obra?.code || "Sede")}</td>
          <td class="r">${p.colaboradores == null ? '<span class="fx2-mut">—</span>' : `${p.colaboradores}${
            p.colaboradores && p.ligados < p.colaboradores ? ` <span class="fx2-mut" title="Colaboradores ligados à ficha do funcionário">(${p.ligados} com ficha)</span>` : ""
          }`}</td>
          <td class="r"><b>${p.valor == null ? '<span class="fx2-mut" title="Só com «RH › Ver salários e IBAN»">•••</span>' : fmt(p.valor)}</b></td>
          <td class="r">${p.pago == null ? '<span class="fx2-mut">•••</span>' : p.pago ? fmt(p.pago) : "—"}</td>
          <td${p.situacao === "Atrasado" ? ' style="color:#c2352b;font-weight:600"' : ""}>${p.situacao === "Pago" ? "—" : fmtD(p.dataLimite)}</td>
          <td>${pillPedido(p.estadoCodigo, p.estado)}</td>
          <td style="white-space:nowrap">${celComprovativo(p)}</td></tr>`
      ).join("")}</tbody></table></div>`
        : `<p class="fx2-mut" style="padding:14px">${(S.d.items || []).length ? "Sem pedidos com estes filtros." : "Ainda não há pedidos de pessoal."}</p>`
    }</section>`;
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
  document.addEventListener("input", (e) => {
    if (e.target.id !== "rpQ") return;
    S.q = e.target.value;
    render();
    const n = el("rpQ");
    n.focus();
    n.setSelectionRange(n.value.length, n.value.length);
  });
  document.addEventListener("change", (e) => {
    const k = e.target.dataset?.rpsel;
    if (!k) return;
    S[k] = e.target.value;
    render();
  });
  document.addEventListener("click", (e) => {
    const b = e.target.closest("[data-rpf]");
    if (b) {
      const [k, v] = b.dataset.rpf.split("|");
      S[k] = v;
      return render();
    }
    const tr = e.target.closest("tr[data-href]");
    if (tr && !e.target.closest("a,button")) window.location.href = tr.dataset.href;
  });
  render();
  await carregar();
})();
