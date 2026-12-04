/**
 * RH › R0 Painel de Recursos Humanos — protótipo `V.frhdash`.
 *
 * Indicadores da área (clicáveis para o ecrã certo): funcionários ativos,
 * massa salarial (só com «Ver salários»), pedidos do RH em aberto / por
 * aprovar / atrasados, impostos do RH por pagar, pagos sem comprovativo,
 * seguros obrigatórios e os próximos pagamentos. Só leitura.
 */

import { checkAuth } from "/services/auth.js";
import { apiRequest } from "/services/api.js";
import { guardPageAccess, initPermissionLayer } from "/shared/permissions.js";
import { wireLogout, wireUsersNav } from "/shared/session.js";
import { initMobileMenu } from "/shared/ui.js";
import { el, esc, fmt, mesLbl, kpi, kpis } from "/shared/rh/page.js";

checkAuth();

const fmtD = (v) => (v ? String(v).slice(0, 10).split("-").reverse().join("/") : "—");
function render(d) {
  const f = d.funcionarios,
    p = d.pedidos;
  const semFunc = !f.ativos;
  const emDia = (n, txt) => (n ? txt : "em dia");
  el("cmContent").innerHTML = `
    <div class="rh-sec">Funcionários</div>
    ${kpis([
      kpi({
        titulo: "Funcionários ativos",
        valor: f.ativos,
        nota: semFunc ? "registar em RH › Funcionários" : f.porDepartamento.slice(0, 3).map((x) => `${esc(x.nome)}: ${x.n}`).join(" · "),
        tom: semFunc ? "warn" : "blue",
        href: "/rh/funcionarios",
      }),
      d.verSalarios &&
        kpi({
          titulo: "Massa salarial (AOA)",
          valor: fmt(f.massaSalarial),
          nota: semFunc ? "sem funcionários" : f.semSalario ? `${f.semSalario} ficha(s) sem nível salarial` : "todas as fichas com salário",
          tom: semFunc ? "" : f.semSalario ? "warn" : "good",
          href: "/rh/folha",
        }),
    ])}
    <div class="rh-sec">Pedidos de pagamento do RH</div>
    ${kpis([
      kpi({ titulo: "Em aberto", valor: p.abertos, nota: p.valorAberto ? `por pagar ${fmt(p.valorAberto)}` : emDia(p.abertos, ""), tom: p.abertos ? "warn" : "good", href: "/rh/pedidos" }),
      kpi({ titulo: "Por aprovar", valor: p.porAprovar, nota: emDia(p.porAprovar, "no Centro de Pagamentos"), tom: p.porAprovar ? "warn" : "good", href: "/rh/pedidos" }),
      kpi({ titulo: "Atrasados", valor: p.atrasados, nota: emDia(p.atrasados, "passaram a data limite"), tom: p.atrasados ? "bad" : "good", href: "/rh/pedidos" }),
      kpi({ titulo: "Impostos do RH por pagar", valor: d.impostos.porPagar, nota: d.impostos.valor ? `${fmt(d.impostos.valor)} · IRT / INSS` : "IRT · INSS em dia", tom: d.impostos.porPagar ? "warn" : "good", href: "/rh/pedidos" }),
      kpi({ titulo: "Pagos sem comprovativo", valor: p.pagosSemComprovativo, nota: emDia(p.pagosSemComprovativo, "anexar o comprovativo"), tom: p.pagosSemComprovativo ? "bad" : "good", href: "/rh/pedidos" }),
    ])}
    <div class="rh-sec">Seguros obrigatórios</div>
    ${kpis(
      d.seguros.obrigatorios.map((o) =>
        kpi({ titulo: o.nome, valor: o.fim ? `até ${fmtD(o.fim)}` : "Sem seguro", nota: o.id ? `${esc(o.seguradora || "")} · ${esc(o.estado)}` : "registar a apólice", tom: o.tom, href: "/rh/seguros" })
      )
    )}
    ${
      d.seguros.alertas.length
        ? `<div class="cm-note ${d.seguros.alertas.some((a) => a.grave) ? "is-bad" : "is-warn"}">${d.seguros.alertas.map((a) => `<div>• ${esc(a.texto)}</div>`).join("")}</div>`
        : ""
    }

    <div class="rh-sec">Próximos pagamentos do RH</div>
    <div class="cm-table-wrap"><table class="cm-table">
      <thead><tr><th>Pedido</th><th>Tipo</th><th>Mês</th><th>Data Limite</th><th>Estado</th><th style="text-align:right">Por pagar</th></tr></thead>
      <tbody>${
        d.proximos.length
          ? d.proximos
              .map(
                (x) => `<tr><td><a href="/Financeiro/novoPedido?id=${encodeURIComponent(x.id)}&returnTo=${encodeURIComponent("/rh/painel")}"><b>${esc(x.number)}</b></a></td><td>${esc(x.tipo)}</td><td>${esc(mesLbl(x.mes))}</td>
            <td${x.estadoCodigo === "ATRASADO" ? ' style="color:#a11d1d;font-weight:600"' : ""}>${fmtD(x.dataLimite)}</td><td><span class="fcal-pill">${esc(x.estado)}</span></td>
            <td style="text-align:right">${x.falta == null ? '<span style="color:var(--cm-muted)">•••</span>' : fmt(x.falta)}</td></tr>`
              )
              .join("")
          : `<tr><td colspan="6" style="padding:1.25rem;color:var(--cm-muted)">Não há pedidos do RH por pagar.</td></tr>`
      }</tbody>
    </table></div>`;
}

(async () => {
  const ok = await guardPageAccess("rh", "view");
  if (!ok) return;
  initMobileMenu();
  wireLogout();
  wireUsersNav();
  await initPermissionLayer();
  el("cmContent").innerHTML = `<p class="cm-lead">A carregar…</p>`;
  try {
    render(await apiRequest("/rh/painel"));
  } catch (e) {
    el("cmContent").innerHTML = `<div class="cm-note is-bad">Não foi possível carregar o painel: ${esc(e.message)}</div>`;
  }
})();
