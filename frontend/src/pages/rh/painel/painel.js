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
import { el, esc, fmt, mesLbl } from "/shared/rh/page.js";

checkAuth();

const fmtD = (v) => (v ? String(v).slice(0, 10).split("-").reverse().join("/") : "—");
const COR = { good: "#16a34a", warn: "#d97706", bad: "#dc2626", neu: "#64748b" };

function kpi(titulo, valor, nota, tom = "neu", href = "") {
  const inner = `<span style="font-size:.75rem;color:var(--cm-muted)">${esc(titulo)}</span><b style="font-size:1.35rem">${valor}</b>${nota ? `<small style="color:var(--cm-muted)">${nota}</small>` : ""}`;
  const st = `display:flex;flex-direction:column;gap:.15rem;padding:.8rem 1rem;border:1px solid #e5e9ee;border-left:4px solid ${COR[tom]};border-radius:10px;background:#fff;min-width:190px;text-decoration:none;color:inherit`;
  return href ? `<a href="${href}" style="${st}">${inner}</a>` : `<div style="${st}">${inner}</div>`;
}

function render(d) {
  const f = d.funcionarios,
    p = d.pedidos;
  el("cmContent").innerHTML = `
    <div style="display:flex;flex-wrap:wrap;gap:.75rem;margin-bottom:1rem">
      ${kpi("Funcionários ativos", f.ativos, f.porDepartamento.slice(0, 3).map((x) => `${esc(x.nome)}: ${x.n}`).join(" · "), "neu", "/rh/funcionarios")}
      ${d.verSalarios ? kpi("Massa salarial (AOA)", fmt(f.massaSalarial), f.semSalario ? `${f.semSalario} sem nível salarial` : "todas as fichas com salário", f.semSalario ? "warn" : "good", "/rh/funcionarios") : ""}
      ${kpi("Pedidos do RH em aberto", p.abertos, p.valorAberto ? `por pagar ${fmt(p.valorAberto)}` : "", p.abertos ? "warn" : "good", "/rh/pedidos")}
      ${kpi("Por aprovar", p.porAprovar, "", p.porAprovar ? "warn" : "good", "/rh/pedidos")}
      ${kpi("Atrasados", p.atrasados, "", p.atrasados ? "bad" : "good", "/rh/pedidos")}
      ${kpi("Impostos do RH por pagar", d.impostos.porPagar, d.impostos.valor ? fmt(d.impostos.valor) : "IRT · INSS", d.impostos.porPagar ? "warn" : "good", "/rh/pedidos")}
      ${kpi("Pagos sem comprovativo", p.pagosSemComprovativo, "", p.pagosSemComprovativo ? "warn" : "good", "/rh/pedidos")}
    </div>

    <h4 class="cm-panel-title" style="font-size:.8125rem;margin:.5rem 0">Seguros Obrigatórios</h4>
    <div style="display:flex;flex-wrap:wrap;gap:.75rem;margin-bottom:.5rem">
      ${d.seguros.obrigatorios.map((o) => kpi(o.nome, o.fim ? `até ${fmtD(o.fim)}` : "Sem seguro", o.id ? `${esc(o.seguradora || "")} · ${esc(o.estado)}` : "registar a apólice", o.tom, "/rh/seguros")).join("")}
    </div>
    ${
      d.seguros.alertas.length
        ? `<div class="cm-note ${d.seguros.alertas.some((a) => a.grave) ? "is-bad" : "is-warn"}">${d.seguros.alertas.map((a) => `<div>• ${esc(a.texto)}</div>`).join("")}</div>`
        : ""
    }

    <h4 class="cm-panel-title" style="font-size:.8125rem;margin:1rem 0 .5rem">Próximos pagamentos do RH</h4>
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
