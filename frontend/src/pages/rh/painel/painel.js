/**
 * RH › R0 Painel de Recursos Humanos — igual ao `V.frhdash` do protótipo.
 *
 *  · cabeçalho: «+ Funcionário» e «+ Pedido de Pessoal»;
 *  · aviso dos adiantamentos por descontar;
 *  · 6 indicadores: Funcionários ativos · Massa salarial mensal (base) ·
 *    Impostos do pessoal (IRT + INSS) · Seguros obrigatórios · Pedidos do RH em
 *    aberto · Adiantamentos por descontar (cada um abre o ecrã respetivo);
 *  · duas colunas: Próximos Pagamentos do RH | Seguros Obrigatórios e Impostos
 *    do Pessoal (últimos 3 meses).
 * Os valores de salários só aparecem com «RH › Ver salários e IBAN».
 */

import { checkAuth } from "/services/auth.js";
import { apiRequest } from "/services/api.js";
import { guardPageAccess, initPermissionLayer, can } from "/shared/permissions.js";
import { wireLogout, wireUsersNav } from "/shared/session.js";
import { initMobileMenu } from "/shared/ui.js";
import { el, esc, fmt, mesLbl } from "/shared/rh/page.js";

checkAuth();

const fmtD = (v) => (v ? String(v).slice(0, 10).split("-").reverse().join("/") : "—");
const TOM_PILL = { good: "good", warn: "warn", bad: "bad", neu: "slate" };
const pill = (txt, tom = "neu") => `<span class="fcal-pill fcal-pill--${TOM_PILL[tom] || "slate"}">${esc(txt)}</span>`;
const pillEstado = (codigo, txt) =>
  pill(txt, codigo === "PAGO" ? "good" : codigo === "ATRASADO" || codigo === "REJEITADO" ? "bad" : codigo === "POR_APROVAR" || codigo === "PAGO_PARCIAL" ? "warn" : "neu");

/** Cartão de indicador do protótipo (`fxk`) — o mesmo do Financeiro (`fx2-k`). */
const k = (tom, titulo, valor, nota, href) => {
  const inner = `<span class="fx2-kt">${esc(titulo)}</span><b class="fx2-kv">${valor}</b><span class="fx2-kn">${nota || "&nbsp;"}</span>`;
  return href ? `<a class="fx2-k fx2-k--${tom}" href="${href}">${inner}</a>` : `<div class="fx2-k fx2-k--${tom}">${inner}</div>`;
};

function render(d) {
  const f = d.funcionarios,
    p = d.pedidos,
    sg = d.seguros,
    im = d.impostos;
  const mAnt = mesLbl(d.mesAnterior);

  el("cmHeadActions").innerHTML = `
    ${can("rh", "edit") && can("cadastros", "create") ? `<a class="cm-chip rh-acao" href="/rh/funcionarios?novo=1">+ Funcionário</a>` : ""}
    ${can("pedidosExtras", "create") ? `<a class="cm-chip is-on${can("rh", "edit") && can("cadastros", "create") ? "" : " rh-acao"}" href="/Financeiro/novoPedido?type=PESSOAL&returnTo=${encodeURIComponent("/rh/painel")}">+ Pedido de Pessoal</a>` : ""}`;

  const AD = d.adiantamentos || [];
  const deps = f.porDepartamento.length;
  const segTom = sg.expirados || sg.alertas.some((a) => a.grave) ? "bad" : sg.aExpirar ? "warn" : "good";

  el("cmContent").innerHTML = `
    ${
      AD.length
        ? `<div class="cm-note is-bad" style="border-left:4px solid #c2352b">⚠ <b>Adiantamentos por descontar:</b> ${AD.map(
            (a) => `${a.pedidos.map((x) => `<a href="/Financeiro/novoPedido?id=${encodeURIComponent(x.id)}&returnTo=${encodeURIComponent("/rh/painel")}"><b>${esc(x.numero)}</b></a>`).join(", ")} (${esc(a.nome)} −${fmt(a.pendente)})`
          ).join(" · ")}</div>`
        : ""
    }

    <div class="fx2-kpis">
      ${k("neu", "Funcionários ativos", f.ativos, f.ativos ? `${deps} departamento(s)${f.porDepartamento[0] ? ` · ${esc(f.porDepartamento[0].nome)}: ${f.porDepartamento[0].n}` : ""}` : "registar em Funcionários", "/rh/funcionarios")}
      ${d.verSalarios ? k("neu", "Massa salarial mensal (base)", fmt(f.massaSalarial), `pedidos de salário de ${esc(mAnt)}: ${fmt(f.salariosMesAnterior)}`, "/rh/salarios") : ""}
      ${k(im.porPagar ? "warn" : "good", "Impostos do pessoal (IRT + INSS)", fmt(im.mesAnterior), `${esc(mAnt)} · ${im.porPagar} por pagar`, "/rh/pedidos")}
      ${k(segTom, "Seguros obrigatórios", sg.total, `${sg.expirados} expirado(s) · ${sg.aExpirar} a expirar`, "/rh/seguros")}
      ${k(p.atrasados ? "bad" : p.abertos ? "warn" : "good", "Pedidos do RH em aberto", p.abertos, `${p.valorAberto ? `${fmt(p.valorAberto)} · ` : ""}${p.porAprovar} por aprovar`, "/rh/pedidos")}
      ${d.verSalarios ? k(AD.length ? "bad" : "good", "Adiantamentos por descontar", AD.length, AD.length ? fmt(AD.reduce((s, a) => s + a.pendente, 0)) : "", "/rh/pedidos") : ""}
    </div>

    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(380px,1fr));gap:14px;align-items:start">
      <section class="fx2-blk" style="padding:0">
        <h3 style="margin:10px 12px">Próximos Pagamentos do RH</h3>
        ${
          d.proximos.length
            ? `<div class="fx2-tw" style="border:0"><table class="fx2-t" style="width:100%">
          <thead><tr><th>Pedido</th><th>Tipo</th><th>Mês</th><th class="r">Valor</th><th class="c">Limite</th><th>Estado</th></tr></thead>
          <tbody>${d.proximos
            .map(
              (x) => `<tr style="cursor:pointer" data-href="/Financeiro/novoPedido?id=${encodeURIComponent(x.id)}&returnTo=${encodeURIComponent("/rh/painel")}">
              <td><b>${esc(x.number)}</b></td><td class="fx2-mut">${esc(x.tipo)}</td><td class="fx2-mut">${esc(mesLbl(x.mes))}</td>
              <td class="r">${x.valor == null ? '<span class="fx2-mut" title="Só com «RH › Ver salários e IBAN»">•••</span>' : fmt(x.valor)}</td>
              <td class="c">${fmtD(x.dataLimite)}</td><td>${pillEstado(x.estadoCodigo, x.estado)}</td></tr>`
            )
            .join("")}</tbody></table></div>`
            : `<p class="fx2-mut" style="padding:12px">Sem pedidos em aberto.</p>`
        }
      </section>

      <section class="fx2-blk" style="padding:0">
        <h3 style="margin:10px 12px">Seguros Obrigatórios</h3>
        ${
          sg.lista.length
            ? `<div class="fx2-tw" style="border:0"><table class="fx2-t" style="width:100%">
          <thead><tr><th>Seguro</th><th>Seguradora</th><th class="c">Fim</th><th>Estado</th></tr></thead>
          <tbody>${sg.lista
            .map(
              (s) => `<tr style="cursor:pointer" data-href="/rh/seguros"><td>${esc(s.tipoNome)}</td><td class="fx2-mut">${esc(s.seguradora || "")}</td><td class="c">${fmtD(s.fim)}</td><td>${pill(s.estado, s.tom)}</td></tr>`
            )
            .join("")}</tbody></table></div>`
            : `<p class="fx2-mut" style="padding:12px">Sem seguros registados.</p>`
        }
        <h3 style="margin:14px 12px 6px">Impostos do Pessoal</h3>
        <div class="fx2-tw" style="border:0"><table class="fx2-t" style="width:100%">
          <thead><tr><th>Mês</th><th class="r">IRT</th><th class="r">INSS</th><th>Situação</th></tr></thead>
          <tbody>${im.meses
            .map(
              (m) => `<tr><td>${esc(mesLbl(m.mes))}</td><td class="r">${m.irt ? fmt(m.irt) : "—"}</td><td class="r">${m.inss ? fmt(m.inss) : "—"}</td>
              <td>${!m.registos ? pill("Sem registo") : m.porPagar ? pill(`${m.porPagar} por pagar`, "warn") : pill("Pago", "good")}</td></tr>`
            )
            .join("")}</tbody>
        </table></div>
      </section>
    </div>`;
}

(async () => {
  const ok = await guardPageAccess("rh", "view");
  if (!ok) return;
  initMobileMenu();
  wireLogout();
  wireUsersNav();
  await initPermissionLayer();
  el("cmContent").innerHTML = `<p class="cm-lead">A carregar…</p>`;
  document.addEventListener("click", (e) => {
    const tr = e.target.closest("tr[data-href]");
    if (tr && !e.target.closest("a,button")) window.location.href = tr.dataset.href;
  });
  try {
    render(await apiRequest("/rh/painel"));
  } catch (e) {
    el("cmContent").innerHTML = `<div class="cm-note is-bad">Não foi possível carregar o painel: ${esc(e.message)}</div>`;
  }
})();
