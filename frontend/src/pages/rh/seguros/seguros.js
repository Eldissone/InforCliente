/**
 * RH › R5 Seguros Obrigatórios — protótipo `V.frseg`.
 *
 * Cartões dos seguros obrigatórios (Acidentes de Trabalho, Responsabilidade
 * Civil) com o estado da apólice em vigor; avisos (sem seguro, a terminar em
 * ≤30 dias, datas por confirmar); lista com pesquisa, tipo e estado; ficha
 * para criar/editar. Ver: `rh:view`. Criar/editar/apagar: `rh:edit`.
 */

import { checkAuth } from "/services/auth.js";
import { apiRequest, apiUpload, getAssetUrl } from "/services/api.js";
import "/shared/fileViewer.js";
import { guardPageAccess, initPermissionLayer, can } from "/shared/permissions.js";
import { wireLogout, wireUsersNav } from "/shared/session.js";
import { initMobileMenu, toast } from "/shared/ui.js";
import { el, esc, norm, fmt, pill } from "/shared/rh/page.js";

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
  el("cmHeadActions").innerHTML = S.podeEditar ? `<button type="button" class="finance-btn finance-btn--primary rh-acao" data-sgnew="">+ Nova Apólice</button>` : "";
  // Protótipo: um cartão por seguro obrigatório (clique: abre a apólice ou cria-a).
  const card = (o) => {
    const inner = `<span class="fx2-kt">${esc(o.nome)}</span><b class="fx2-kv">${o.fim ? `até ${fmtD(o.fim)}` : "Sem seguro"}</b><span class="fx2-kn">${
      o.id ? `${esc(o.seguradora || "")} · ${esc(o.estado)}` : "criar a apólice"
    }</span>`;
    const data = o.id ? `data-sgedit="${esc(o.id)}"` : S.podeEditar ? `data-sgnew="${o.tipo}"` : "";
    return data ? `<button type="button" class="fx2-k fx2-k--${o.tom}" ${data}>${inner}</button>` : `<div class="fx2-k fx2-k--${o.tom}">${inner}</div>`;
  };
  el("cmContent").innerHTML = `
    <div class="fx2-kpis">${S.d.obrigatorios.map(card).join("")}</div>
    ${
      S.d.alertas.length
        ? `<div class="cm-note ${S.d.alertas.some((a) => a.grave) ? "is-bad" : "is-warn"}">${S.d.alertas.map((a) => `<div>• ${esc(a.texto)}</div>`).join("")}</div>`
        : ""
    }
    <div class="rh-flt">
      <input id="sgQ" class="cell-list" type="search" placeholder="Pesquisar seguradora, apólice, pedido…" value="${esc(S.q)}">
      <select id="sgT" class="cell-list" style="width:200px"><option value="">Todos os seguros</option>${S.d.tipos
        .map((t) => `<option value="${t.id}"${S.t === t.id ? " selected" : ""}>${esc(t.nome)}</option>`)
        .join("")}</select>
      <select id="sgE" class="cell-list" style="width:190px">
        <option value="">Todos os estados</option>
        <option value="val"${S.e === "val" ? " selected" : ""}>Em vigor</option>
        <option value="exp"${S.e === "exp" ? " selected" : ""}>A vencer / por confirmar</option>
        <option value="bad"${S.e === "bad" ? " selected" : ""}>Vencidos</option>
      </select>
    </div>
    <section class="fx2-blk" style="padding:0">${
      L.length
        ? `<div class="fx2-tw" style="border:0"><table class="fx2-t" style="width:100%">
      <thead><tr><th>Seguro</th><th>Seguradora</th><th>Apólice</th><th class="c">Início</th><th class="c">Fim</th><th class="r">Prémio (Kz)</th><th>Pagamento</th><th class="c">Estado</th></tr></thead>
      <tbody>${L.map(
        (s) => `<tr data-sgedit="${esc(s.id)}" style="cursor:pointer" title="Abrir a apólice">
          <td><b>${esc(s.tipoNome)}</b></td><td>${esc(s.seguradora)}</td><td>${s.apolice ? esc(s.apolice) : '<span class="fx2-mut">—</span>'}</td>
          <td class="c">${fmtD(s.inicio)}</td><td class="c">${fmtD(s.fim)}</td>
          <td class="r">${s.premio == null ? "—" : fmt(s.premio)}</td>
          <td class="fx2-mut">${s.pedido ? `${esc(s.pedido)}${s.pagamento ? ` · ${esc(s.pagamento)}` : ""}` : esc(s.pagamento || "—")}</td>
          <td class="c">${pill(s.estado, s.tom)}</td></tr>`
      ).join("")}</tbody></table></div>`
        : `<p class="fx2-mut" style="padding:14px">${S.d.items.length ? "Nenhuma apólice com estes filtros." : "Ainda não há apólices. Crie a primeira em «+ Nova Apólice»."}</p>`
    }</section>
    <p class="rh-nota">O RH confirma as datas do período coberto e pede a renovação 30 dias antes do fim. A apólice em vigor de cada seguro obrigatório é a que termina mais tarde.</p>`;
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
        ${f("Início do período", "inicio", "date")}
        ${f("Fim do período", "fim", "date")}
        <label style="display:flex;gap:.4rem;align-items:center;font-size:.75rem;color:var(--cm-muted);margin-top:1.1rem"><input type="checkbox" data-sg="datasConfirmadas" ${e.datasConfirmadas !== false ? "checked" : ""} ${ro}> Datas confirmadas</label>
        ${f("Prémio do período (Kz)", "premio", "number", 'step="0.01" min="0"')}
        <label style="display:grid;gap:.25rem;font-size:.75rem;color:var(--cm-muted)"><span>Periodicidade</span><select class="cell-list" data-sg="pagamento" ${ro}>${["ANUAL", "SEMESTRAL", "TRIMESTRAL", "MENSAL", "ÚNICO"]
          .map((x) => `<option${e.pagamento === x ? " selected" : ""}>${x}</option>`)
          .join("")}</select></label>
        ${f("Pedido de pagamento (n.º)", "pedido", "text", 'placeholder="ex.: RP26-0312"')}
        <label style="display:grid;gap:.25rem;font-size:.75rem;color:var(--cm-muted);grid-column:span 3"><span>Observações</span><textarea class="cell-manual" rows="3" data-sg="notas" ${ro}>${esc(e.notas || "")}</textarea></label>
      </div>
      ${
        e.id
          ? `<section style="border-top:1px solid #e5e9ee;margin-top:.9rem;padding-top:.75rem">
          <h4 class="cm-panel-title" style="font-size:.8125rem;margin:0 0 .5rem">Documentos</h4>
          ${
            (e.documentos || []).length
              ? `<ul style="margin:0 0 .5rem;padding:0;list-style:none">${e.documentos
                  .map(
                    (a) => `<li style="display:flex;gap:.5rem;align-items:center;padding:.2rem 0">
                  <span class="fx2-mut" style="min-width:7rem">${esc(a.tipo || "Documento")}</span>
                  <a href="${esc(getAssetUrl(a.url))}" target="_blank" rel="noopener" data-file-view data-file-name="${esc(a.nome || "")}" data-file-category="${esc(a.tipo || "Seguro")}">📎 ${esc(a.nome || "documento")}</a>
                  ${S.podeEditar ? `<button type="button" class="finance-btn finance-btn--sm" data-sgdocdel="${esc(a.url)}" title="Retirar">×</button>` : ""}</li>`
                  )
                  .join("")}</ul>`
              : `<p class="fx2-mut" style="margin:0 0 .5rem">Sem documentos.</p>`
          }
          ${
            S.podeEditar
              ? `<div style="display:flex;gap:.5rem;align-items:center"><select class="cell-list" data-sgdoctipo style="width:auto;display:inline-block">
                  <option>Apólice</option><option>Fatura</option><option>Comprovativo</option></select>
                  <label class="finance-btn finance-btn--sm">Anexar<input type="file" hidden accept="application/pdf,image/*" data-sgdocup></label></div>`
              : ""
          }</section>`
          : ""
      }
      ${
        S.podeEditar
          ? `<div class="cm-head-actions" style="margin-top:1rem;justify-content:flex-end">
          <span id="sgMsg" class="cm-lead" style="margin:0 auto 0 0"></span>
          ${e.id ? `<button type="button" class="finance-btn" data-sgdel style="color:#a11d1d">Apagar</button>` : ""}
          <button type="button" class="finance-btn" data-sgclose>Cancelar</button>
          ${e.id && e.fim && can("pedidosExtras", "create") ? `<button type="button" class="finance-btn" data-sgrenov>Pedir Renovação</button>` : ""}
          <button type="button" class="finance-btn finance-btn--primary" data-sgsave>Gravar</button></div>`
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

// ── documentos e renovação ──
async function anexarDoc(file) {
  const tipo = el("cmDrawer").querySelector("[data-sgdoctipo]")?.value || "Documento";
  const fd = new FormData();
  fd.append("file", file);
  fd.append("tipo", tipo);
  try {
    const r = await apiUpload(`/rh/seguros/${encodeURIComponent(S.edit.id)}/documentos`, fd);
    toast(`${tipo} anexado.`, { type: "success" });
    S.edit.documentos = r.attachments || [];
    await carregar();
    abrir({ ...S.d.items.find((x) => x.id === S.edit.id), ...S.edit });
  } catch (err) {
    toast(err?.message || "Não foi possível anexar.", { type: "error" });
  }
}

async function retirarDoc(url) {
  if (!window.confirm("Retirar este documento da apólice?")) return;
  try {
    const r = await apiRequest(`/rh/seguros/${encodeURIComponent(S.edit.id)}/documentos?url=${encodeURIComponent(url)}`, { method: "DELETE" });
    S.edit.documentos = r.attachments || [];
    await carregar();
    abrir({ ...S.d.items.find((x) => x.id === S.edit.id), ...S.edit });
  } catch (err) {
    toast(err?.message || "Não foi possível retirar.", { type: "error" });
  }
}

/** Protótipo `srhRenov`: pedido de pagamento já preenchido com o próximo período. */
function pedirRenovacao() {
  const e = S.edit;
  const meses = { ANUAL: 12, SEMESTRAL: 6, TRIMESTRAL: 3, MENSAL: 1 }[e.pagamento] || 12;
  const ini = new Date(`${e.fim}T00:00:00Z`);
  ini.setUTCDate(ini.getUTCDate() + 1);
  const fim = new Date(ini);
  fim.setUTCMonth(fim.getUTCMonth() + meses);
  fim.setUTCDate(fim.getUTCDate() - 1);
  const d = (x) => x.toISOString().slice(0, 10);
  const tipoNome = (S.d.tipos.find((t) => t.id === e.tipo) || {}).nome || "Seguro";
  const qs = new URLSearchParams({
    type: "SEDE",
    linhaDesc: `Seguro de ${tipoNome}`,
    linhaObs: `Renovação${e.apolice ? ` da apólice ${e.apolice}` : ""} (${e.seguradora}) · ${fmtD(d(ini))} a ${fmtD(d(fim))}`,
    venc: e.fim,
    returnTo: "/rh/seguros",
  });
  if (Number(e.premio) > 0) qs.set("linhaValor", String(e.premio));
  window.location.href = `/Financeiro/novoPedido?${qs}`;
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
    if (t.dataset?.sgdocup !== undefined && t.files?.[0]) return anexarDoc(t.files[0]);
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
    if (t.closest("[data-sgrenov]")) return pedirRenovacao();
    const dd = t.closest("[data-sgdocdel]");
    if (dd) return retirarDoc(dd.dataset.sgdocdel);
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
