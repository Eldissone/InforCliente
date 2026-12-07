/**
 * RH › R1 Funcionários — protótipo `V.frhf` + ficha `FXDRAW.rhf` (versão v622).
 *
 * Lista: pesquisa (nome, n.º, cargo, IBAN) e «mostrar também os inativos»; aviso
 * dos seguros obrigatórios com «Ver Seguros»; tabela N.º · Nome · Cargo ·
 * Departamento · Vínculo · Telefone · Nível Salarial · Custo/Hora · Centro de
 * Custo · Estado.
 *
 * Ficha: Identificação · Função · Remuneração (valor/hora = salário ÷ 176 h) ·
 * Contactos · Dados Bancários · Observações. Salário e conta só pela API do RH.
 */

import { checkAuth } from "/services/auth.js";
import { apiRequest } from "/services/api.js";
import { guardPageAccess, initPermissionLayer, can } from "/shared/permissions.js";
import { wireLogout, wireUsersNav } from "/shared/session.js";
import { initMobileMenu, toast } from "/shared/ui.js";
import { el, esc, norm, fmt, pill } from "/shared/rh/page.js";

checkAuth();

const HORAS_MES = 176;
const S = {
  items: [],
  sal: new Map(),
  q: "",
  todos: false,
  lists: { departamentos: [], vinculos: [], funcoes: [] },
  cambios: { AOA: { cambio: 1 } },
  alertasSeguros: [],
  edit: null,
  podeEditar: false,
  podeCriar: false,
  verSalarios: false,
  editarSalarios: false,
};

const nomeDe = (p) => [p.firstName, p.lastName].filter(Boolean).join(" ");
const toDateInput = (v) => (v ? String(v).slice(0, 10) : "");
// Protótipo v622: salário noutra moeda converte-se pelo câmbio próprio da ficha, senão pela
// tabela de câmbios da empresa (Comercial › Parâmetros).
const NIVEIS = ["Estagiário", "Júnior", "Pleno", "Sénior", "Especialista"];
const SUB_NIVEIS = ["Técnica", "Administrativa", "Cozinha", "Especialista"];
const eSubcontrato = (v) => /subcontrat/i.test(String(v || ""));
const cambioDe = (x) => {
  const m = String(x?.salaryCurrency || "AOA").toUpperCase();
  if (m === "AOA") return 1;
  return Number(x?.salaryExchangeRate) > 0 ? Number(x.salaryExchangeRate) : Number(S.cambios?.[m]?.cambio) || 0;
};
const salAOA = (x) => (Number(x?.salaryLevel) || 0) * cambioDe(x);
const valorHora = (x) => (Number(x?.hourlyCost) > 0 ? Number(x.hourlyCost) : salAOA(x) > 0 ? salAOA(x) / HORAS_MES : 0);

async function loadLists() {
  const r = await apiRequest("/rh/listas").catch(() => ({ lists: {} }));
  const l = r.lists || {};
  S.lists = { departamentos: l.departamentos || [], vinculos: l.vinculos || [], funcoes: l.funcoes || [] };
  S.cambios = r.cambios || S.cambios;
}

async function loadItems() {
  const all = [];
  for (let page = 1; page <= 50; page++) {
    const d = await apiRequest(`/personnel?pageSize=200&page=${page}&active=all`);
    all.push(...(d.items || []));
    if (all.length >= (d.total || 0) || !(d.items || []).length) break;
  }
  S.items = all
    .filter((p) => String(p.type || "INTERNO").toUpperCase() !== "SUBCONTRATADO" && !p.isUser)
    .sort((a, b) => nomeDe(a).localeCompare(nomeDe(b), "pt"));
}

async function loadSalarios() {
  if (!S.verSalarios) return;
  try {
    const d = await apiRequest("/personnel/rh/salarios");
    S.sal = new Map((d.items || []).map((x) => [x.id, x]));
  } catch {
    S.verSalarios = false;
    S.editarSalarios = false;
  }
}

async function loadAlertas() {
  try {
    S.alertasSeguros = (await apiRequest("/rh/seguros")).alertas || [];
  } catch {
    S.alertasSeguros = [];
  }
}

function render() {
  const q = norm(S.q).trim();
  const L = S.items.filter((p) => {
    if (!S.todos && p.active === false) return false;
    if (!q) return true;
    const x = S.sal.get(p.id) || {};
    return norm([p.employeeCode, nomeDe(p), p.role, x.salaryIban].join(" ")).includes(q);
  });
  el("cmHeadActions").innerHTML = S.podeCriar ? `<button type="button" class="finance-btn finance-btn--primary rh-acao" id="fqNew">+ Novo Funcionário</button>` : "";
  const A = S.alertasSeguros;
  el("cmContent").innerHTML = `
    ${
      A.length
        ? `<div class="cm-note ${A.some((a) => a.grave) ? "is-bad" : "is-warn"}" style="display:flex;gap:10px;align-items:center">
        <div style="flex:1">Seguros obrigatórios: ${A.map((a) => esc(a.texto)).join(" · ")}</div>
        <a class="finance-btn finance-btn--sm" href="/rh/seguros">Ver Seguros</a></div>`
        : ""
    }
    <div class="rh-flt">
      <input id="fqSearch" class="cell-list" type="search" placeholder="Procurar nome, n.º, cargo, IBAN…" value="${esc(S.q)}" aria-label="Procurar funcionários">
      <label class="rh-flt-t" style="display:inline-flex;gap:4px;align-items:center"><input id="fqTodos" type="checkbox"${S.todos ? " checked" : ""}> mostrar também os inativos</label>
    </div>
    <section class="fx2-blk" style="padding:0">
      ${
        L.length
          ? `<div class="fx2-tw" style="border:0"><table class="fx2-t" style="width:100%">
        <thead><tr><th>N.º</th><th>Nome</th><th>Cargo</th><th>Departamento</th><th>Vínculo</th><th>Telefone</th>${
          S.verSalarios ? `<th class="r">Nível Salarial</th><th class="r">Custo/Hora</th>` : ""
        }<th>Centro de Custo</th><th>Estado</th></tr></thead>
        <tbody>${L.map(rowHtml).join("")}</tbody></table></div>`
          : `<p class="fx2-mut" style="padding:14px">${
              S.items.length ? "Sem funcionários com esta pesquisa." : `Sem funcionários.${S.podeCriar ? " Use «+ Novo Funcionário»." : ""} Os utilizadores do sistema não entram nesta lista.`
            }</p>`
      }
    </section>`;
}

function rowHtml(p) {
  const x = S.sal.get(p.id) || {};
  const vh = valorHora(x);
  const moeda = x.salaryCurrency && x.salaryCurrency !== "AOA" ? ` ${esc(x.salaryCurrency)}` : "";
  const conv = moeda && Number(x.salaryLevel) ? `<div class="fx2-mut" style="font-size:.72rem">${cambioDe(x) ? `≈ ${fmt(salAOA(x))} AOA` : "sem câmbio"}</div>` : "";
  return `<tr data-open="${esc(p.id)}" title="Abrir a ficha">
    <td>${esc(p.employeeCode || "")}</td>
    <td><b>${esc(nomeDe(p))}</b></td>
    <td class="fx2-mut">${esc(p.role || "")}</td>
    <td class="fx2-mut">${esc(p.department || "")}</td>
    <td class="fx2-mut">${esc(p.contractType || "")}</td>
    <td class="fx2-mut">${esc(p.phone || "")}</td>
    ${
      S.verSalarios
        ? `<td class="r">${Number(x.salaryLevel) ? fmt(x.salaryLevel) + moeda + conv : '<span class="fx2-mut">—</span>'}</td><td class="r">${vh ? fmt(vh) : '<span class="fx2-mut">—</span>'}</td>`
        : ""
    }
    <td>${p.costCenter ? `<b>${esc(p.costCenter)}</b>` : '<span class="fx2-mut">Sede</span>'}</td>
    <td>${pill(p.active === false ? "Inativo" : "Ativo", p.active === false ? "neu" : "good")}</td>
  </tr>`;
}

function openFicha(p) {
  const x = (p && S.sal.get(p.id)) || {};
  S.edit = p
    ? { ...p, nome: nomeDe(p), ...x, _sal0: { ...x } }
    : {
        id: null, nome: "", role: "", type: "INTERNO", department: "", contractType: S.lists.vinculos[0] || "", employeeCode: "",
        phone: "", phone2: "", email: "", address: "", costCenter: "", admissionDate: null, idNumber: "", taxNumber: "",
        emergencyContact: "", emergencyPhone: "", notes: "", active: true, salaryLevel: null, salaryCurrency: "AOA",
        hourlyCost: null, salaryBankName: "", salaryIban: "", _sal0: {}, _nova: true,
      };
  drawFicha();
}

const podeGeral = () => (S.edit?._nova ? S.podeCriar : S.podeEditar);

function fld(label, key, { ty = "text", options = null, list = null, span = 1, help = "", ro = !podeGeral(), req = false } = {}) {
  const v = S.edit[key];
  const dis = ro ? "disabled" : "";
  let input;
  if (options) {
    input = `<select class="cell-list" data-f="${key}" ${dis}><option value="">— escolher —</option>${[...new Set([...options, ...(v ? [v] : [])])]
      .map((o) => `<option value="${esc(o)}"${String(v || "") === String(o) ? " selected" : ""}>${esc(o)}</option>`)
      .join("")}</select>`;
  } else if (ty === "date") {
    input = `<input class="cell-manual" type="date" data-f="${key}" value="${toDateInput(v)}" ${dis}>`;
  } else if (ty === "textarea") {
    input = `<textarea class="cell-manual" rows="2" data-f="${key}" ${dis}>${esc(v)}</textarea>`;
  } else {
    input = `<input class="cell-manual" type="${ty}" data-f="${key}" value="${esc(v ?? "")}" ${ty === "number" ? 'step="0.01" min="0"' : ""} ${list ? `list="${list}"` : ""} ${dis}>`;
  }
  return `<label style="display:grid;gap:.25rem;font-size:0.75rem;color:var(--cm-muted);grid-column:span ${span}">
    <span>${label}${req ? ' <b style="color:var(--cm-bad-fg)">*</b>' : ""}</span>${input}${help ? `<small style="color:var(--cm-muted)">${help}</small>` : ""}</label>`;
}

const sec = (t, corpo) => `<section style="border-top:1px solid #e5e9ee;padding-top:.75rem;margin-top:.75rem"><h4 class="cm-panel-title" style="font-size:0.8125rem;margin:0 0 .5rem">${t}</h4>${corpo}</section>`;
const grid = (h) => `<div style="display:grid;gap:.625rem;grid-template-columns:repeat(3,minmax(0,1fr))">${h}</div>`;

// Plano v746 RH — Condição Salarial (protótipo): Nacional com o 13.º repartido de julho a
// dezembro, ou Estrangeiro com os subsídios de férias e de Natal num mês escolhido.
const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
function secCondicao(p, ro) {
  const est = p.workerOrigin === "Estrangeiro";
  const dis = ro ? "disabled" : "";
  const selMes = (label, key, def) =>
    `<label style="display:grid;gap:.25rem;font-size:0.75rem;color:var(--cm-muted)"><span>${label}</span><select class="cell-list" data-f="${key}" ${dis}>${MESES.map((n, i) => `<option value="${i + 1}"${Number(p[key] || def) === i + 1 ? " selected" : ""}>${n}</option>`).join("")}</select></label>`;
  return sec(
    "Condição Salarial",
    `${grid(`<label style="display:grid;gap:.25rem;font-size:0.75rem;color:var(--cm-muted)"><span>Tipo de funcionário</span><select class="cell-list" data-f="workerOrigin" ${dis}>
        <option value="Nacional"${!est ? " selected" : ""}>Nacional</option><option value="Estrangeiro"${est ? " selected" : ""}>Estrangeiro (expatriado)</option></select></label>
      ${
        est
          ? selMes("Subsídio de férias pago em", "holidayPayMonth", 8) + selMes("Subsídio de Natal pago em", "christmasPayMonth", 12)
          : `<label style="grid-column:span 2;display:flex;gap:.5rem;align-items:center;font-size:0.8125rem;padding-top:1.1rem"><input type="checkbox" data-d13 ${p.split13th !== false ? "checked" : ""} ${dis}> 13.º mês repartido de julho a dezembro (+1/6 do salário em cada um desses meses)</label>`
      }`)}
    <p class="rh-nota">${est ? "Estrangeiro: recebe o subsídio de férias e o subsídio de Natal — mais um salário em cada um desses meses." : "Nacional: o 13.º (subsídio de férias) vai repartido na folha dos últimos 6 meses."} A Folha de Salários compara o que foi pago com este valor esperado.</p>`
  );
}

function drawFicha() {
  const p = S.edit;
  const roSal = !S.editarSalarios;
  const vh = valorHora(p);
  const m = String(p.salaryCurrency || "AOA").toUpperCase();
  const camTab = S.cambios?.[m];
  const camHtml =
    m === "AOA"
      ? ""
      : Number(p.salaryExchangeRate) > 0
        ? fld(`Câmbio próprio (AOA por 1 ${m})`, "salaryExchangeRate", { ty: "number", ro: roSal, help: "apague para usar o câmbio de referência da empresa" })
        : `<label style="display:grid;gap:.25rem;font-size:0.75rem;color:var(--cm-muted)"><span>Câmbio de referência</span>
            <div style="padding:.3rem 0;font-weight:600;color:var(--cm-ink)">${camTab?.cambio ? `${fmt(camTab.cambio)} AOA por 1 ${m}` : "—"}</div>
            <small>${camTab?.cambio ? `Tabela de câmbios da empresa${camTab.data ? `, de ${String(camTab.data).slice(0, 10).split("-").reverse().join("/")}` : ""}.` : "Ainda não há câmbio na tabela."} Atualiza-se em Comercial › Parâmetros.
            ${roSal ? "" : ` <button type="button" class="lnk" style="background:none;border:0;color:#1f5fd1;cursor:pointer;padding:0" data-camproprio>usar câmbio próprio</button>`}</small></label>`;
  const subc = eSubcontrato(p.contractType)
    ? `${fld("Nível da subcontratação", "subcontractLevel", { options: SUB_NIVEIS })}
       <label style="display:grid;gap:.25rem;font-size:0.75rem;color:var(--cm-muted)"><span>Forma de subcontratação</span>
         <select class="cell-list" data-f="subcontractVia" ${podeGeral() ? "" : "disabled"}>
           <option value="Direto"${p.subcontractVia !== "Empresa" ? " selected" : ""}>Direta (pagamos ao próprio)</option>
           <option value="Empresa"${p.subcontractVia === "Empresa" ? " selected" : ""}>Outsourcing (via empresa)</option></select></label>
       ${p.subcontractVia === "Empresa" ? fld("Empresa intermediária", "intermediaryCompany", { span: 2, help: "o colaborador pertence a esta empresa; a empresa paga-lhe o serviço" }) : ""}`
    : "";
  el("cmDrawer").innerHTML = `
    <div class="cm-panel rh-drawer" style="width:min(860px,calc(100% - 2rem))">
      <div class="rh-drawer-head"><div>
        <div class="cm-head-num">FICHA DE FUNCIONÁRIO</div>
        <h2 class="cm-panel-title">${esc(p.id ? p.nome : "Novo funcionário")}</h2>
        <p class="cm-lead" style="margin:.25rem 0 0">Dados reservados aos Recursos Humanos. Nas áreas Comercial e Obras só se vê o nome, cargo, departamento, vínculo, telefone e custo por hora.</p></div>
        <button class="rh-drawer-x" type="button" data-fclose="1" title="Fechar (Esc)" aria-label="Fechar">✕</button></div>
      ${sec("Identificação", grid(`${fld("N.º de funcionário", "employeeCode")}${fld("Nome completo", "nome", { span: 2, req: true })}
        <label style="display:grid;gap:.25rem;font-size:0.75rem;color:var(--cm-muted)"><span>Estado</span><select class="cell-list" data-f="active" ${podeGeral() ? "" : "disabled"}>
          <option value="true"${p.active !== false ? " selected" : ""}>Ativo</option><option value="false"${p.active === false ? " selected" : ""}>Inativo</option></select></label>
        ${fld("N.º do BI", "idNumber")}${fld("NIF", "taxNumber")}${fld("Data de admissão", "admissionDate", { ty: "date" })}${fld("Morada", "address", { span: 2 })}`))}
      ${sec("Função", grid(`${fld("Cargo", "role", { list: "dl-funcoes" })}${fld("Departamento", "department", { options: S.lists.departamentos })}
        ${fld("Vínculo", "contractType", { options: S.lists.vinculos.length ? S.lists.vinculos : ["Efetivo", "Contratado", "Prestador de serviços", "Estagiário", "Subcontratado"] })}
        ${subc}`))}
      ${
        S.verSalarios
          ? sec("Remuneração", `${grid(`${fld("Salário mensal (líquido)", "salaryLevel", { ty: "number", ro: roSal })}${fld("Moeda do salário", "salaryCurrency", { options: ["AOA", "USD", "EUR"], ro: roSal })}
              ${camHtml}
              ${fld("Nível profissional", "professionalLevel", { options: NIVEIS, help: "com o cargo, agrupa o custo da mão de obra" })}
              ${fld("Custo por hora (opcional)", "hourlyCost", { ty: "number", ro: roSal, help: "vazio = salário ÷ 176 h" })}`)}
              <p class="rh-nota" data-vh>${m !== "AOA" && Number(p.salaryLevel) ? (cambioDe(p) ? `≈ ${fmt(salAOA(p))} AOA por mês · ` : "Sem câmbio: não entra nos totais em AOA · ") : ""}${vh ? `Valor por hora: <b>${fmt(vh)}</b> AOA.` : ""} Os prémios entram nos pedidos de salário de cada mês.</p>`) + secCondicao(p, roSal)
          : ""
      }
      ${sec("Contactos", grid(`${fld("Telefone", "phone", { ty: "tel" })}${fld("Telefone 2", "phone2", { ty: "tel" })}${fld("E-mail", "email", { ty: "email" })}
        ${fld("Contacto de emergência", "emergencyContact")}${fld("Telefone de emergência", "emergencyPhone", { ty: "tel" })}`))}
      ${sec("Dados Bancários", `${grid(`${S.verSalarios ? fld("Banco", "salaryBankName", { ro: roSal }) : ""}${S.verSalarios ? fld("IBAN", "salaryIban", { span: 2, ro: roSal }) : ""}
        ${fld("Centro de custo habitual", "costCenter", { help: "Por defeito: Sede. Mude só se estiver alocado a uma obra por um período longo." })}`)}`)}
      ${sec("Observações", fld("", "notes", { ty: "textarea", span: 3 }))}
      <datalist id="dl-funcoes">${S.lists.funcoes.map((r) => `<option value="${esc(r)}"></option>`).join("")}</datalist>
      ${
        podeGeral() || S.editarSalarios
          ? `<div class="cm-head-actions" style="position:sticky;bottom:-1px;background:#fff;padding:.75rem 0 .25rem;margin-top:1rem;border-top:1px solid #e5e9ee;justify-content:flex-end">
               <span id="fMsg" class="cm-lead" style="margin:0 auto 0 0;color:#a86800"></span>
               <button class="finance-btn" type="button" data-fclose="1">Cancelar</button>
               <button class="finance-btn finance-btn--primary" type="button" id="fSave">Gravar</button></div>`
          : `<p class="cm-lead" style="margin-top:1rem">Só consulta: não tem permissão para alterar fichas.</p>`
      }
    </div>`;
  el("cmDrawer").querySelectorAll("[data-fclose]").forEach((b) => b.addEventListener("click", closeFicha));
  el("fSave")?.addEventListener("click", (e) => saveFicha(e.currentTarget));
}

function closeFicha() {
  S.edit = null;
  el("cmDrawer").innerHTML = "";
}

const numOuNull = (v) => (v === "" || v == null ? null : Number(String(v).replace(",", ".")));

async function saveFicha(btn) {
  const p = S.edit;
  const msg = el("fMsg");
  const partes = String(p.nome || "").trim().split(/\s+/).filter(Boolean);
  if (podeGeral()) {
    if (partes.join(" ").length < 2) return (msg.textContent = "Falta preencher: nome completo.");
    if (String(p.role || "").trim().length === 1) return (msg.textContent = "O cargo tem de ter pelo menos 2 letras.");
  }
  const sal = {
    salaryLevel: numOuNull(p.salaryLevel),
    salaryCurrency: p.salaryCurrency || "AOA",
    hourlyCost: numOuNull(p.hourlyCost),
    salaryExchangeRate: String(p.salaryCurrency || "AOA") === "AOA" ? null : numOuNull(p.salaryExchangeRate),
    salaryBankName: String(p.salaryBankName || "").trim() || null,
    salaryIban: String(p.salaryIban || "").replace(/\s+/g, "").toUpperCase() || null,
    workerOrigin: p.workerOrigin === "Estrangeiro" ? "Estrangeiro" : "Nacional",
    holidayPayMonth: Number(p.holidayPayMonth) || 8,
    christmasPayMonth: Number(p.christmasPayMonth) || 12,
    split13th: p.split13th !== false,
  };
  if ([sal.salaryLevel, sal.hourlyCost].some((v) => v != null && !(v >= 0))) return (msg.textContent = "Valores de salário inválidos.");
  if (sal.salaryIban && !/^[A-Z]{2}[0-9A-Z]{10,32}$/.test(sal.salaryIban)) return (msg.textContent = "IBAN inválido.");
  btn.disabled = true;
  msg.textContent = "A gravar…";
  try {
    let id = p.id;
    if (podeGeral()) {
      const body = {
        firstName: partes[0],
        lastName: partes.slice(1).join(" ") || null,
        role: String(p.role || "").trim(),
        type: p.type || "INTERNO",
        department: p.department || null,
        contractType: p.contractType || null,
        employeeCode: p.employeeCode || null,
        phone: p.phone || null,
        phone2: p.phone2 || null,
        email: p.email || null,
        address: p.address || null,
        costCenter: p.costCenter || null,
        admissionDate: p.admissionDate ? toDateInput(p.admissionDate) : null,
        idNumber: p.idNumber || null,
        taxNumber: p.taxNumber || null,
        emergencyContact: p.emergencyContact || null,
        emergencyPhone: p.emergencyPhone || null,
        notes: p.notes || null,
        professionalLevel: p.professionalLevel || null,
        subcontractLevel: eSubcontrato(p.contractType) ? p.subcontractLevel || null : null,
        subcontractVia: eSubcontrato(p.contractType) ? p.subcontractVia || "Direto" : null,
        intermediaryCompany: eSubcontrato(p.contractType) && p.subcontractVia === "Empresa" ? p.intermediaryCompany || null : null,
      };
      if (id) {
        body.active = p.active !== false;
        await apiRequest(`/personnel/${id}`, { method: "PATCH", body });
      } else {
        id = (await apiRequest("/personnel", { method: "POST", body })).id;
      }
    }
    const s0 = p._sal0 || {};
    const DEF = { salaryCurrency: "AOA", workerOrigin: "Nacional", holidayPayMonth: 8, christmasPayMonth: 12, split13th: true };
    const mudou = ["salaryLevel", "salaryCurrency", "salaryExchangeRate", "hourlyCost", "salaryBankName", "salaryIban", "workerOrigin", "holidayPayMonth", "christmasPayMonth", "split13th"].some(
      (k) => String(sal[k] ?? "") !== String(s0[k] ?? DEF[k] ?? "")
    );
    if (S.editarSalarios && id && mudou) await apiRequest(`/personnel/${id}/rh`, { method: "PATCH", body: sal });
    closeFicha();
    await Promise.all([loadItems(), loadSalarios()]);
    render();
    toast("Ficha gravada.", { type: "success" });
  } catch (err) {
    btn.disabled = false;
    const e = err?.data?.error;
    msg.textContent = (e && typeof e === "object" && e.formErrors?.[0]) || err?.message || "Não foi possível gravar a ficha.";
  }
}

function wire() {
  document.addEventListener("input", (e) => {
    const t = e.target;
    if (t.dataset?.f && S.edit) {
      S.edit[t.dataset.f] = t.value;
      if (["salaryLevel", "hourlyCost"].includes(t.dataset.f)) {
        const n = el("cmDrawer").querySelector("[data-vh]");
        const vh = valorHora(S.edit);
        if (n) n.innerHTML = `${vh ? `Valor por hora: <b>${fmt(vh)}</b> AOA.` : ""} Os prémios entram nos pedidos de salário de cada mês.`;
      }
      return;
    }
    if (t.id === "fqSearch") {
      S.q = t.value;
      render();
      const a = el("fqSearch");
      a.focus();
      a.setSelectionRange(a.value.length, a.value.length);
    }
  });
  document.addEventListener("change", (e) => {
    const t = e.target;
    if (t.dataset?.f && S.edit) {
      S.edit[t.dataset.f] = t.dataset.f === "active" ? t.value === "true" : t.value;
      // Campos que mudam a ficha (moeda, vínculo, forma de subcontratação): redesenhar.
      if (["salaryCurrency", "contractType", "subcontractVia", "workerOrigin"].includes(t.dataset.f)) drawFicha();
      return;
    }
    if (t.dataset?.d13 !== undefined && S.edit) {
      S.edit.split13th = t.checked;
      return;
    }
    if (t.id === "fqTodos") {
      S.todos = t.checked;
      render();
    }
  });
  document.addEventListener("click", (e) => {
    if (e.target.closest("#fqNew")) return openFicha(null);
    if (e.target.closest("[data-camproprio]") && S.edit) {
      S.edit.salaryExchangeRate = Number(S.cambios?.[String(S.edit.salaryCurrency || "").toUpperCase()]?.cambio) || 1;
      return drawFicha();
    }
    const row = e.target.closest("[data-open]");
    if (!row || e.target.closest("#cmDrawer")) return;
    const p = S.items.find((x) => x.id === row.dataset.open);
    if (p) openFicha(p);
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && S.edit) closeFicha();
  });
}

(async () => {
  const ok = await guardPageAccess("rh", "view");
  if (!ok) return;
  initMobileMenu();
  wireLogout();
  wireUsersNav();
  await initPermissionLayer();
  S.podeEditar = can("rh", "edit") && can("cadastros", "edit");
  S.podeCriar = can("rh", "edit") && can("cadastros", "create");
  S.verSalarios = can("rh", "ver_salarios");
  S.editarSalarios = S.verSalarios && can("rh", "edit");
  el("cmContent").innerHTML = `<p class="cm-lead">A carregar funcionários…</p>`;
  try {
    await loadLists();
    await Promise.all([loadItems(), loadSalarios(), loadAlertas()]);
    wire();
    render();
    if (new URLSearchParams(location.search).get("novo") === "1" && S.podeCriar) openFicha(null);
  } catch (err) {
    el("cmContent").innerHTML = `<div class="cm-note is-bad">Não foi possível carregar os funcionários: ${esc(err?.message || err)}</div>`;
  }
})();
