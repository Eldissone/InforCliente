/**
 * RH › R5 Seguros Obrigatórios — protótipo `V.frseg`.
 *
 * Cartões dos seguros obrigatórios (Acidentes de Trabalho, Responsabilidade
 * Civil) com o estado da apólice em vigor; avisos (sem seguro, a terminar em
 * ≤30 dias, datas por confirmar); lista com pesquisa, tipo e estado; ficha
 * para criar/editar. Ver: `rh:view`. Criar/editar/apagar: `rh:edit`.
 */

import { checkAuth } from "/services/auth.js";
import { apiRequest } from "/services/api.js";
import { guardPageAccess, initPermissionLayer, can } from "/shared/permissions.js";
import { wireLogout, wireUsersNav } from "/shared/session.js";
import { initMobileMenu, toast } from "/shared/ui.js";
import { el, esc, norm, fmt, kpi, kpis } from "/shared/rh/page.js";

checkAuth();

const S = { d: null, q: "", t: "", e: "", edit: null, podeEditar: false, erro: null };
const fmtD = (v) => (v ? String(v).slice(0, 10).split("-").reverse().join("/") : "—");
const TOM = { good: "is-good", warn: "is-warn", bad: "is-bad" };

function render() {
  if (S.erro) return (el("cmContent").innerHTML = `<div class="cm-note is-bad">Não foi possível carregar: ${esc(S.erro)}</div>`);
  if (!S.d) return (el("cmContent").innerHTML = `<p class="cm-lead">A carregar…</p>`);
  const q = norm(S.q).trim();
  const L = S.d.items.filter(
    (s) =>
      (!S.t || s.tipo === S.t) &&
      (!S.e || (S.e === "val" ? s.tom === "good" : S.e === "exp" ? s.tom === "warn" : s.tom === "bad")) &&
      (!q || norm([s.tipoNome, s.seguradora, s.apolice, s.pedido, s.notas, s.codigo].join(" ")).includes(q))
  );
  el("cmHeadActions").innerHTML = `
    <input id="sgQ" class="cell-list" type="search" placeholder="Pesquisar seguradora, apólice, pedido…" value="${esc(S.q)}" style="min-width:220px">
    <select id="sgT" class="cell-list"><option value="">Todos os seguros</option>${S.d.tipos
      .map((t) => `<option value="${t.id}"${S.t === t.id ? " selected" : ""}>${esc(t.nome)}</option>`)
      .join("")}</select>
    <select id="sgE" class="cell-list">
      <option value="">Todos os estados</option>
      <option value="val"${S.e === "val" ? " selected" : ""}>Válidos</option>
      <option value="exp"${S.e === "exp" ? " selected" : ""}>A expirar / por confirmar</option>
      <option value="bad"${S.e === "bad" ? " selected" : ""}>Expirados</option>
    </select>
    ${S.podeEditar ? `<button type="button" class="cm-chip is-on rh-acao" data-sgnew="">+ Nova Apólice</button>` : ""}`;

  el("cmContent").innerHTML = `
    ${kpis([
      ...S.d.obrigatorios.map((o) =>
        kpi({
          titulo: o.nome,
          valor: o.fim ? `até ${fmtD(o.fim)}` : "Sem seguro",
          nota: o.id ? `${esc(o.seguradora || "")} · ${esc(o.estado)}` : S.podeEditar ? "clique para registar a apólice" : "",
          tom: o.tom,
          data: o.id ? `data-sgedit="${esc(o.id)}"` : S.podeEditar ? `data-sgnew="${o.tipo}"` : "",
        })
      ),
      kpi({ titulo: "Apólices registadas", valor: S.d.items.length, tom: S.d.items.length ? "blue" : "" }),
      kpi({ titulo: "A expirar / por confirmar", valor: S.d.items.filter((x) => x.tom === "warn").length, tom: S.d.items.some((x) => x.tom === "warn") ? "warn" : "" }),
      kpi({ titulo: "Expiradas", valor: S.d.items.filter((x) => x.tom === "bad").length, tom: S.d.items.some((x) => x.tom === "bad") ? "bad" : "" }),
    ])}
    ${
      S.d.alertas.length
        ? `<div class="cm-note ${S.d.alertas.some((a) => a.grave) ? "is-bad" : "is-warn"}">${S.d.alertas.map((a) => `<div>• ${esc(a.texto)}</div>`).join("")}</div>`
        : ""
    }
    <div class="cm-table-wrap"><table class="cm-table">
      <thead><tr><th>Seguro</th><th>Seguradora</th><th>Apólice</th><th>Início</th><th>Fim</th><th style="text-align:right">Prémio (Kz)</th><th>Pagamento</th><th>Estado</th></tr></thead>
      <tbody>${
        L.length
          ? L.map(
              (s) => `<tr data-sgedit="${esc(s.id)}" style="cursor:pointer" title="Abrir a apólice">
          <td><b>${esc(s.tipoNome)}</b> <span style="color:var(--cm-muted);font-size:.75rem">${esc(s.codigo)}</span></td>
          <td>${esc(s.seguradora)}</td><td>${esc(s.apolice || "—")}</td>
          <td>${fmtD(s.inicio)}</td><td>${fmtD(s.fim)}</td>
          <td style="text-align:right">${s.premio == null ? "—" : fmt(s.premio)}</td>
          <td>${esc(s.pagamento || "—")}${s.pedido ? ` <span style="color:var(--cm-muted)">· ${esc(s.pedido)}</span>` : ""}</td>
          <td><span class="cm-pill ${TOM[s.tom] || ""}">${esc(s.estado)}</span></td>
        </tr>`
            ).join("")
          : `<tr><td colspan="8" style="padding:1.25rem;color:var(--cm-muted)">${S.d.items.length ? "Nada a mostrar com estes filtros." : "Ainda não há apólices registadas."}</td></tr>`
      }</tbody>
    </table></div>`;
}

// ── ficha ──
function abrir(s, tipo = "") {
  S.edit = s ? { ...s } : { id: null, tipo: tipo || "AT", seguradora: "", apolice: "", inicio: "", fim: "", datasConfirmadas: true, premio: "", pagamento: "ANUAL", pedido: "", notas: "" };
  const e = S.edit,
    ro = S.podeEditar ? "" : "disabled";
  const f = (lbl, k, ty = "text", extra = "") =>
    `<label style="display:grid;gap:.25rem;font-size:.75rem;color:var(--cm-muted)"><span>${lbl}</span><input class="cell-manual" type="${ty}" data-sg="${k}" value="${esc(e[k] ?? "")}" ${extra} ${ro}></label>`;
  el("cmDrawer").innerHTML = `
    <div class="cm-panel" style="position:fixed;right:1rem;top:5rem;width:min(720px,calc(100% - 2rem));max-height:calc(100vh - 7rem);overflow:auto;z-index:60;box-shadow:0 20px 50px rgba(0,0,0,.25)">
      <div class="cm-head" style="margin-bottom:.5rem"><div><div class="cm-head-num">${e.id ? esc(e.codigo) : "Nova apólice"}</div><h2 class="cm-panel-title">Seguro Obrigatório</h2></div>
        <button class="cm-chip" type="button" data-sgclose>Fechar</button></div>
      <div style="display:grid;gap:.625rem;grid-template-columns:repeat(3,minmax(0,1fr))">
        <label style="display:grid;gap:.25rem;font-size:.75rem;color:var(--cm-muted)"><span>Seguro *</span><select class="cell-list" data-sg="tipo" ${ro}>${S.d.tipos
          .map((t) => `<option value="${t.id}"${e.tipo === t.id ? " selected" : ""}>${esc(t.nome)}</option>`)
          .join("")}</select></label>
        ${f("Seguradora *", "seguradora")}
        ${f("N.º da apólice", "apolice")}
        ${f("Início", "inicio", "date")}
        ${f("Fim", "fim", "date")}
        <label style="display:flex;gap:.4rem;align-items:center;font-size:.75rem;color:var(--cm-muted);margin-top:1.1rem"><input type="checkbox" data-sg="datasConfirmadas" ${e.datasConfirmadas !== false ? "checked" : ""} ${ro}> Datas confirmadas</label>
        ${f("Prémio (Kz)", "premio", "number", 'step="0.01" min="0"')}
        <label style="display:grid;gap:.25rem;font-size:.75rem;color:var(--cm-muted)"><span>Pagamento</span><select class="cell-list" data-sg="pagamento" ${ro}>${["ANUAL", "SEMESTRAL", "TRIMESTRAL", "MENSAL", "ÚNICO"]
          .map((x) => `<option${e.pagamento === x ? " selected" : ""}>${x}</option>`)
          .join("")}</select></label>
        ${f("Pedido de pagamento (n.º)", "pedido", "text", 'placeholder="ex.: RP26-0312"')}
        <label style="display:grid;gap:.25rem;font-size:.75rem;color:var(--cm-muted);grid-column:span 3"><span>Observações</span><textarea class="cell-manual" rows="3" data-sg="notas" ${ro}>${esc(e.notas || "")}</textarea></label>
      </div>
      ${
        S.podeEditar
          ? `<div class="cm-head-actions" style="margin-top:1rem">
          ${e.id ? `<button type="button" class="cm-chip" data-sgdel style="color:#a11d1d">Apagar</button>` : ""}
          <button type="button" class="cm-chip is-on" data-sgsave>Gravar</button><span id="sgMsg" class="cm-lead" style="margin:0"></span></div>`
          : `<p class="cm-lead" style="margin-top:1rem">Só consulta.</p>`
      }
    </div>`;
}
const fechar = () => {
  S.edit = null;
  el("cmDrawer").innerHTML = "";
};

async function gravar(btn) {
  const e = S.edit,
    msg = el("sgMsg");
  if (String(e.seguradora || "").trim().length < 2) return (msg.textContent = "Indique a seguradora.");
  if (e.inicio && e.fim && e.fim < e.inicio) return (msg.textContent = "O fim não pode ser antes do início.");
  const body = {
    tipo: e.tipo,
    seguradora: String(e.seguradora).trim(),
    apolice: e.apolice || null,
    inicio: e.inicio || null,
    fim: e.fim || null,
    datasConfirmadas: e.datasConfirmadas !== false,
    premio: e.premio === "" || e.premio == null ? null : Number(e.premio),
    pagamento: e.pagamento || null,
    pedido: e.pedido || null,
    notas: e.notas || null,
  };
  btn.disabled = true;
  msg.textContent = "A gravar…";
  try {
    if (e.id) await apiRequest(`/rh/seguros/${encodeURIComponent(e.id)}`, { method: "PATCH", body });
    else await apiRequest("/rh/seguros", { method: "POST", body });
    fechar();
    toast("Apólice gravada.", { type: "success" });
    await carregar();
  } catch (err) {
    btn.disabled = false;
    msg.textContent = err?.message || "Não foi possível gravar.";
  }
}

async function apagar() {
  if (!S.edit?.id || !window.confirm("Apagar esta apólice? Não se pode desfazer.")) return;
  try {
    await apiRequest(`/rh/seguros/${encodeURIComponent(S.edit.id)}`, { method: "DELETE" });
    fechar();
    toast("Apólice apagada.", { type: "success" });
    await carregar();
  } catch (err) {
    toast(err?.message || "Não foi possível apagar.", { type: "error" });
  }
}

async function carregar() {
  try {
    S.d = await apiRequest("/rh/seguros");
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
  S.podeEditar = can("rh", "edit");
  document.addEventListener("input", (e) => {
    const t = e.target;
    if (t.dataset?.sg && S.edit) S.edit[t.dataset.sg] = t.type === "checkbox" ? t.checked : t.value;
    if (t.id === "sgQ") {
      S.q = t.value;
      render();
      const n = el("sgQ");
      n.focus();
      n.setSelectionRange(n.value.length, n.value.length);
    }
  });
  document.addEventListener("change", (e) => {
    const t = e.target;
    if (t.dataset?.sg && S.edit) S.edit[t.dataset.sg] = t.type === "checkbox" ? t.checked : t.value;
    if (t.id === "sgT") S.t = t.value;
    else if (t.id === "sgE") S.e = t.value;
    else return;
    render();
  });
  document.addEventListener("click", (e) => {
    const t = e.target;
    if (t.closest("[data-sgclose]")) return fechar();
    if (t.closest("[data-sgsave]")) return gravar(t.closest("[data-sgsave]"));
    if (t.closest("[data-sgdel]")) return apagar();
    const n = t.closest("[data-sgnew]");
    if (n) return abrir(null, n.dataset.sgnew);
    const ed = t.closest("[data-sgedit]");
    if (ed && !t.closest("#cmDrawer")) {
      const s = S.d.items.find((x) => x.id === ed.dataset.sgedit);
      if (s) abrir(s);
    }
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && S.edit) fechar();
  });
  render();
  await carregar();
})();
