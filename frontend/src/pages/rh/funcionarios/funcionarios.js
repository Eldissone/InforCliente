/**
 * RH › R1 Funcionários — protótipo `V.frhf` + ficha `FXDRAW.rhf`.
 *
 * Assenta no registo de pessoal que já existe (`/personnel`); não há segunda
 * base de pessoas. A ficha tem as quatro secções do protótipo: Identificação,
 * Função, Contactos e Salário e Pagamento.
 *
 * Salário, custo/hora, banco e IBAN vêm de uma API à parte
 * (`/personnel/rh/salarios`, `PATCH /personnel/:id/rh`) que só responde a quem
 * tem `rh:ver_salarios`. Sem essa permissão, as colunas e a secção não aparecem.
 */

import { checkAuth } from "/services/auth.js";
import { apiRequest } from "/services/api.js";
import { guardPageAccess, initPermissionLayer, can } from "/shared/permissions.js";
import { wireLogout, wireUsersNav } from "/shared/session.js";
import { initMobileMenu, toast, escapeHtml } from "/shared/ui.js";
import { kpi, kpis } from "/shared/rh/page.js";

checkAuth();

const el = (id) => document.getElementById(id);
const esc = (v) => escapeHtml(String(v ?? ""));
const norm = (v) =>
  String(v ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();

const S = {
  items: [],
  sal: new Map(), // id -> { salaryLevel, salaryCurrency, hourlyCost, salaryBankName, salaryIban }
  q: "",
  department: "",
  estado: "ativos",
  lists: { departamentos: [], vinculos: [], funcoes: [] },
  edit: null,
  podeEditar: false,
  podeCriar: false,
  verSalarios: false,
  editarSalarios: false,
};

const fullName = (p) => [p.firstName, p.lastName].filter(Boolean).join(" ");
const toDateInput = (v) => (v ? String(v).slice(0, 10) : "");
const fmtMoney = (v) =>
  v == null || v === "" ? "—" : Number(v).toLocaleString("pt-PT", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

// ───────────────────────── carregamento ─────────────────────────

async function loadLists() {
  // Listas da ficha pela API do RH (o perfil RH não tem acesso aos Parâmetros do Comercial).
  const settings = await apiRequest("/rh/listas").catch(() => ({ lists: {} }));
  const l = settings.lists || {};
  S.lists = { departamentos: l.departamentos || [], vinculos: l.vinculos || [], funcoes: l.funcoes || [] };
}

/** Todas as pessoas (a API devolve no máximo 200 por página). */
async function loadItems() {
  const all = [];
  for (let page = 1; page <= 50; page++) {
    const d = await apiRequest(`/personnel?pageSize=200&page=${page}&active=all`);
    all.push(...(d.items || []));
    if (all.length >= (d.total || 0) || !(d.items || []).length) break;
  }
  // Só pessoas internas são funcionários (os subcontratados ficam no registo de pessoal).
  // Só funcionários: os subcontratados ficam no registo de pessoal e os utilizadores do
  // sistema (copiados para o pessoal, com o perfil de acesso no lugar do cargo) não são do RH.
  S.items = all
    .filter((p) => String(p.type || "INTERNO").toUpperCase() !== "SUBCONTRATADO" && !p.isUser)
    .sort((a, b) => fullName(a).localeCompare(fullName(b), "pt"));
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

// ───────────────────────── lista ─────────────────────────

function visiveis() {
  const q = norm(S.q).trim();
  return S.items.filter(
    (p) =>
      (S.estado === "todos" || (S.estado === "ativos" ? p.active !== false : p.active === false)) &&
      (!S.department || p.department === S.department) &&
      (!q ||
        norm([fullName(p), p.employeeCode, p.role, p.department, p.contractType, p.phone, p.phone2, p.costCenter, p.email].join(" ")).includes(q))
  );
}

function render() {
  const L = visiveis();
  const ativos = S.items.filter((p) => p.active !== false);
  const massa = S.verSalarios
    ? ativos.reduce((s, p) => {
        const x = S.sal.get(p.id);
        return s + (x && (x.salaryCurrency || "AOA") === "AOA" ? Number(x.salaryLevel) || 0 : 0);
      }, 0)
    : 0;
  const semSal = S.verSalarios ? ativos.filter((p) => !(Number(S.sal.get(p.id)?.salaryLevel) > 0)).length : 0;

  el("cmHeadActions").innerHTML = `
    <input id="fqSearch" class="cell-list" style="min-width:240px" type="search"
           placeholder="Procurar por nome, n.º, cargo, departamento, telefone…" value="${esc(S.q)}" aria-label="Procurar funcionários">
    <select id="fqDep" class="cell-list" style="min-width:12rem" aria-label="Departamento">
      <option value="">Todos os departamentos</option>
      ${S.lists.departamentos.map((d) => `<option value="${esc(d)}"${S.department === d ? " selected" : ""}>${esc(d)}</option>`).join("")}
    </select>
    <select id="fqEst" class="cell-list" aria-label="Estado">
      <option value="ativos"${S.estado === "ativos" ? " selected" : ""}>Ativos</option>
      <option value="inativos"${S.estado === "inativos" ? " selected" : ""}>Inativos</option>
      <option value="todos"${S.estado === "todos" ? " selected" : ""}>Todos</option>
    </select>
    ${S.podeCriar ? `<button class="cm-chip is-on rh-acao" type="button" id="fqNew">+ Novo funcionário</button>` : ""}`;

  const cols = S.verSalarios ? 10 : 8;
  el("cmContent").innerHTML = `
    ${kpis([
      kpi({ titulo: "Funcionários ativos", valor: ativos.length, nota: `${S.items.length - ativos.length} inativo(s)`, tom: ativos.length ? "blue" : "" }),
      kpi({ titulo: "Na lista", valor: L.length, nota: S.q || S.department || S.estado !== "ativos" ? "com os filtros escolhidos" : "ativos" }),
      S.verSalarios && kpi({ titulo: "Massa salarial (AOA)", valor: fmtMoney(massa), nota: "nível salarial dos ativos", tom: massa ? "good" : "" }),
      S.verSalarios &&
        kpi({ titulo: "Sem nível salarial", valor: semSal, nota: semSal ? "fichas ativas por completar" : ativos.length ? "todas completas" : "—", tom: semSal ? "warn" : ativos.length ? "good" : "" }),
    ])}
    <div class="cm-table-wrap">
      <table class="cm-table">
        <thead><tr>
          <th>N.º</th><th>Nome</th><th>Cargo</th><th>Departamento</th><th>Vínculo</th><th>Telefone</th>
          ${S.verSalarios ? `<th style="text-align:right">Nível Salarial</th><th style="text-align:right">Custo/Hora</th>` : ""}
          <th>Centro de Custo</th><th>Estado</th>
        </tr></thead>
        <tbody>
          ${
            L.length
              ? L.map(rowHtml).join("")
              : `<tr><td colspan="${cols}" style="padding:1.25rem;color:var(--cm-muted)">${
                  S.items.length
                    ? "Nenhum funcionário corresponde à pesquisa."
                    : `Ainda não há funcionários registados no RH.${S.podeCriar ? " Use «+ Novo funcionário»." : ""} Os utilizadores do sistema não entram nesta lista.`
                }</td></tr>`
          }
        </tbody>
      </table>
    </div>
    ${
      S.verSalarios
        ? ""
        : `<p class="cm-lead" style="margin-top:.75rem">O salário, o custo/hora e a conta de pagamento só aparecem a quem tem a permissão «RH › Ver salários e IBAN».</p>`
    }`;
}

function rowHtml(p) {
  const x = S.sal.get(p.id) || {};
  const moeda = x.salaryCurrency && x.salaryCurrency !== "AOA" ? ` ${esc(x.salaryCurrency)}` : "";
  return `<tr data-open="${esc(p.id)}" style="cursor:pointer${p.active === false ? ";opacity:.55" : ""}" title="Abrir a ficha">
    <td>${esc(p.employeeCode)}</td>
    <td><b>${esc(fullName(p))}</b></td>
    <td>${esc(p.role)}</td>
    <td>${esc(p.department)}</td>
    <td>${esc(p.contractType)}</td>
    <td>${esc(p.phone)}</td>
    ${S.verSalarios ? `<td style="text-align:right">${fmtMoney(x.salaryLevel)}${x.salaryLevel != null ? moeda : ""}</td><td style="text-align:right">${fmtMoney(x.hourlyCost)}</td>` : ""}
    <td>${esc(p.costCenter)}</td>
    <td>${p.active === false ? `<span class="cm-pill is-warn">Inativo</span>` : `<span class="cm-pill is-good">Ativo</span>`}</td>
  </tr>`;
}

// ───────────────────────── ficha ─────────────────────────

function openFicha(p) {
  const x = (p && S.sal.get(p.id)) || {};
  S.edit = p
    ? { ...p, ...x, _sal0: { ...x } }
    : {
        id: null,
        firstName: "",
        lastName: "",
        role: "",
        type: "INTERNO",
        department: "",
        contractType: S.lists.vinculos[0] || "",
        employeeCode: "",
        phone: "",
        phone2: "",
        email: "",
        address: "",
        costCenter: "",
        admissionDate: null,
        idNumber: "",
        taxNumber: "",
        emergencyContact: "",
        emergencyPhone: "",
        notes: "",
        active: true,
        salaryLevel: null,
        salaryCurrency: "AOA",
        hourlyCost: null,
        salaryBankName: "",
        salaryIban: "",
        _sal0: {},
        _nova: true, // ficha nova: quem pode criar preenche e grava a ficha geral
      };
  drawFicha();
}

function fld(label, key, { ty = "text", options = null, list = null, span = 1, help = "", ro = !podeGeral() } = {}) {
  const v = S.edit[key];
  const dis = ro ? "disabled" : "";
  let input;
  if (options) {
    input = `<select class="cell-list" data-f="${key}" ${dis}>
      <option value=""></option>
      ${options.map((o) => `<option value="${esc(o)}"${String(v || "") === String(o) ? " selected" : ""}>${esc(o)}</option>`).join("")}
    </select>`;
  } else if (ty === "date") {
    input = `<input class="cell-manual" type="date" data-f="${key}" value="${toDateInput(v)}" ${dis}>`;
  } else if (ty === "textarea") {
    input = `<textarea class="cell-manual" rows="3" data-f="${key}" ${dis}>${esc(v)}</textarea>`;
  } else {
    input = `<input class="cell-manual" type="${ty}" data-f="${key}" value="${esc(v ?? "")}" ${ty === "number" ? 'step="0.01" min="0"' : ""} ${list ? `list="${list}"` : ""} ${dis}>`;
  }
  return `<label style="display:grid;gap:.25rem;font-size:0.75rem;color:var(--cm-muted);grid-column:span ${span}">
    <span>${label}</span>${input}
    ${help ? `<small style="color:var(--cm-muted)">${help}</small>` : ""}
  </label>`;
}

const sec = (t) => `<h4 class="cm-panel-title" style="font-size:0.8125rem;margin:1rem 0 .5rem">${t}</h4>`;
const grid = (h) => `<div style="display:grid;gap:.625rem;grid-template-columns:repeat(3,minmax(0,1fr))">${h}</div>`;
const RQ = ' <b style="color:var(--cm-bad-fg)">*</b>';
/** Pode mexer na ficha geral desta pessoa? (editar uma existente, ou criar uma nova) */
const podeGeral = () => (S.edit?._nova ? S.podeCriar : S.podeEditar);

function drawFicha() {
  const p = S.edit;
  const isNew = !p.id;
  const roSal = !S.editarSalarios;
  el("cmDrawer").innerHTML = `
    <div class="cm-panel" style="position:fixed;right:1rem;top:5rem;width:min(820px,calc(100% - 2rem));max-height:calc(100vh - 7rem);overflow:auto;z-index:60;box-shadow:0 20px 50px rgba(0,0,0,.25)">
      <div class="cm-head" style="margin-bottom:.5rem">
        <div>
          <div class="cm-head-num">Ficha de funcionário</div>
          <h2 class="cm-panel-title">${esc(isNew ? "Novo funcionário" : fullName(p))}</h2>
        </div>
        <button class="cm-chip" type="button" data-fclose="1">Fechar</button>
      </div>

      ${sec("Identificação")}
      ${grid(`
        ${fld("N.º de funcionário", "employeeCode")}
        ${fld(`Nome${RQ}`, "firstName")}
        ${fld("Apelido", "lastName")}
        ${fld("N.º do BI", "idNumber")}
        ${fld("NIF", "taxNumber")}
        ${fld("Data de admissão", "admissionDate", { ty: "date" })}
        <label style="display:grid;gap:.25rem;font-size:0.75rem;color:var(--cm-muted)">
          <span>Estado</span>
          <select class="cell-list" data-f="active" ${podeGeral() ? "" : "disabled"}>
            <option value="true"${p.active !== false ? " selected" : ""}>Ativo</option>
            <option value="false"${p.active === false ? " selected" : ""}>Inativo</option>
          </select>
        </label>`)}

      ${sec("Função")}
      ${grid(`
        ${fld("Cargo", "role", { list: "dl-funcoes", help: "opcional" })}
        ${fld("Departamento", "department", { options: S.lists.departamentos })}
        ${fld("Vínculo", "contractType", { options: S.lists.vinculos })}
        ${fld("Centro de custo habitual", "costCenter", { help: "código da obra ou do centro geral" })}`)}

      ${sec("Contactos")}
      ${grid(`
        ${fld("Telefone", "phone", { ty: "tel" })}
        ${fld("Telefone 2", "phone2", { ty: "tel" })}
        ${fld("E-mail", "email", { ty: "email" })}
        ${fld("Morada", "address", { span: 3 })}
        ${fld("Contacto de emergência", "emergencyContact")}
        ${fld("Telefone de emergência", "emergencyPhone", { ty: "tel" })}`)}

      ${
        S.verSalarios
          ? `${sec("Salário e Pagamento")}
      ${grid(`
        ${fld("Nível salarial (líquido mensal)", "salaryLevel", { ty: "number", ro: roSal })}
        ${fld("Moeda", "salaryCurrency", { options: ["AOA", "USD", "EUR"], ro: roSal })}
        ${fld("Custo por hora (orçamentos e obras)", "hourlyCost", { ty: "number", ro: roSal })}
        ${fld("Banco", "salaryBankName", { ro: roSal })}
        ${fld("IBAN", "salaryIban", { span: 2, ro: roSal, help: "ex.: AO06 0040 0000 1234 5678 1012 3" })}`)}`
          : ""
      }

      <div style="margin-top:1rem">${fld("Observações", "notes", { ty: "textarea", span: 3 })}</div>

      <datalist id="dl-funcoes">${S.lists.funcoes.map((r) => `<option value="${esc(r)}"></option>`).join("")}</datalist>

      ${
        podeGeral() || S.editarSalarios
          ? `<div class="cm-head-actions" style="position:sticky;bottom:-1px;background:#fff;padding:.75rem 0 .25rem;margin-top:1rem;border-top:1px solid #e5e9ee">
               <button class="cm-chip is-on" type="button" id="fSave">Guardar ficha</button>
               <span id="fMsg" class="cm-lead" style="margin:0"></span>
             </div>`
          : `<p class="cm-lead" style="margin-top:1rem">Só consulta: não tem permissão para alterar fichas.</p>`
      }
    </div>`;

  el("cmDrawer").querySelector("[data-fclose]").addEventListener("click", closeFicha);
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
  if (podeGeral()) {
    if (String(p.firstName || "").trim().length < 2) return (msg.textContent = "Indique o nome (pelo menos 2 letras).");
  }
  const sal = {
    salaryLevel: numOuNull(p.salaryLevel),
    salaryCurrency: p.salaryCurrency || "AOA",
    hourlyCost: numOuNull(p.hourlyCost),
    salaryBankName: String(p.salaryBankName || "").trim() || null,
    salaryIban: String(p.salaryIban || "").replace(/\s+/g, "").toUpperCase() || null,
  };
  if ([sal.salaryLevel, sal.hourlyCost].some((v) => v != null && !(v >= 0))) return (msg.textContent = "Valores de salário inválidos.");
  if (sal.salaryIban && !/^[A-Z]{2}[0-9A-Z]{10,32}$/.test(sal.salaryIban)) return (msg.textContent = "IBAN inválido.");

  btn.disabled = true;
  msg.textContent = "A guardar…";
  try {
    let id = p.id;
    if (podeGeral()) {
      const body = {
        firstName: String(p.firstName).trim(),
        lastName: p.lastName || null,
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
      };
      if (id) {
        body.active = p.active !== false;
        await apiRequest(`/personnel/${id}`, { method: "PATCH", body });
      } else {
        const r = await apiRequest("/personnel", { method: "POST", body });
        id = r.id;
      }
    }
    // Salário: só se mudou e só para quem pode editar salários.
    const s0 = p._sal0 || {};
    const mudou = ["salaryLevel", "salaryCurrency", "hourlyCost", "salaryBankName", "salaryIban"].some(
      (k) => String(sal[k] ?? "") !== String(s0[k] ?? (k === "salaryCurrency" ? "AOA" : ""))
    );
    if (S.editarSalarios && id && mudou) await apiRequest(`/personnel/${id}/rh`, { method: "PATCH", body: sal });
    closeFicha();
    await Promise.all([loadItems(), loadSalarios()]);
    render();
    toast("Ficha guardada.", { type: "success" });
  } catch (err) {
    btn.disabled = false;
    const e = err?.data?.error;
    msg.textContent = (e && typeof e === "object" && e.formErrors?.[0]) || err?.message || "Não foi possível guardar a ficha.";
  }
}

// ───────────────────────── eventos ─────────────────────────

function wire() {
  document.addEventListener("input", (e) => {
    const t = e.target;
    if (t.dataset?.f && S.edit) {
      S.edit[t.dataset.f] = t.value;
      return;
    }
    if (t.id === "fqSearch") {
      S.q = t.value;
      clearTimeout(wire._t);
      wire._t = setTimeout(() => {
        render();
        const again = el("fqSearch");
        if (again) {
          again.focus();
          again.setSelectionRange(again.value.length, again.value.length);
        }
      }, 200);
    }
  });
  document.addEventListener("change", (e) => {
    const t = e.target;
    if (t.dataset?.f && S.edit) {
      S.edit[t.dataset.f] = t.dataset.f === "active" ? t.value === "true" : t.value;
      return;
    }
    if (t.id === "fqDep") S.department = t.value;
    else if (t.id === "fqEst") S.estado = t.value;
    else return;
    render();
  });
  document.addEventListener("click", (e) => {
    if (e.target.closest("#fqNew")) return openFicha(null);
    const row = e.target.closest("[data-open]");
    if (!row || e.target.closest("#cmDrawer")) return;
    const p = S.items.find((x) => x.id === row.dataset.open);
    if (p) openFicha(p);
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && S.edit) closeFicha();
  });
}

// ───────────────────────── arranque ─────────────────────────

(async () => {
  const ok = await guardPageAccess("rh", "view");
  if (!ok) return;
  initMobileMenu();
  wireLogout();
  wireUsersNav();
  await initPermissionLayer();
  // Ficha geral: gravar pede rh:edit e o registo de pessoal (cadastros:edit) do servidor.
  S.podeEditar = can("rh", "edit") && can("cadastros", "edit");
  S.podeCriar = can("rh", "edit") && can("cadastros", "create");
  S.verSalarios = can("rh", "ver_salarios");
  S.editarSalarios = S.verSalarios && can("rh", "edit");
  el("cmContent").innerHTML = `<p class="cm-lead">A carregar funcionários…</p>`;
  try {
    await loadLists();
    await Promise.all([loadItems(), loadSalarios()]);
    wire();
    render();
  } catch (err) {
    el("cmContent").innerHTML = `<div class="cm-note is-bad">Não foi possível carregar os funcionários: ${esc(err?.message || err)}${
      err?.status === 403 ? " — falta a permissão «Cadastros › Visualizar» (registo de pessoal)." : ""
    }</div>`;
  }
})();
