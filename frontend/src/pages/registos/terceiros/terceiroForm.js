import { apiRequest, apiUpload } from "/services/api.js";
import { checkAuth } from "/services/auth.js";
import { can, guardPageAccess, initPermissionLayer } from "/shared/permissions.js";
import { wireLogout, wireUsersNav } from "/shared/session.js";
import { initMobileMenu, toast } from "/shared/ui.js";
import { bindNifLookup, normalizeNif } from "/shared/supplierNifLookup.js";
import { isEmbeddedView } from "/shared/embedMode.js";

// ── Formulário único de terceiros (protótipo `FXDRAW.terc`) ──
// Permissões por tipo: Cliente pede «Clientes › Criar» (editar: «Editar»); Fornecedor,
// Empresa do grupo e Sócio pedem «Fornecedores › Criar» ou «Gerir» (editar: «Editar» / «Gerir»).
const podeTipo = (k, editar = false) =>
  k === "CLIENTE"
    ? can("clientes", "create") || (editar && can("clientes", "edit"))
    : can("fornecedores", "create") || can("fornecedores", "manage") || (editar && can("fornecedores", "edit"));
const EMBED = isEmbeddedView();
const GENERICO = new RegExp(String.raw`^\s*(T\d+\s*-\s*)?GEN[EÉ]RICO\b`, "i");
/** Na janela por cima de outro ecrã (shared/terceiroModal.js): avisa a janela de origem. */
function avisarOrigem(msg) {
  try {
    if (window.parent && window.parent !== window) window.parent.postMessage(msg, window.location.origin);
  } catch {
    /* sem janela de origem */
  }
}

/**
 * RG3 Novo Terceiro — o FXDRAW.terc do protótipo, com o aspeto dos
 * formulários de registo da app. Uma só ficha para cliente, fornecedor,
 * empresa do grupo e sócio (pode ser vários ao mesmo tempo):
 *  - Identificação: código (ao gravar), nome*, NIF* (com consulta à AGT),
 *    tipo*, setor do cliente / do fornecedor, país*, região*, morada;
 *  - Condições fiscais / financeiras: como cliente (condição*, regime de IVA,
 *    seguros, moeda) e como fornecedor (limite de crédito, condição*, regime
 *    de IVA, retenção na fonte*, moeda); descontos;
 *  - Contas bancárias (IBAN e/ou n.º de conta, banco, descrição);
 *  - Contactos (nome, cargo, telefone, email).
 * Sendo cliente, cria também o registo de cliente (o acesso ao portal dá-se
 * em Clientes).
 */

const TIPOS = [
  ["CLIENTE", "Cliente"],
  ["FORNECEDOR", "Fornecedor"],
  ["GRUPO", "Empresa do grupo"],
  ["SOCIO", "Sócio"],
];
const SET_CLI = ["Empresa", "Entidade Pública", "ONG / Organização", "Cliente Particular", "Outro"];
const SET_FORN = ["Fornecedor", "Subempreiteiro", "Prestador de Serviços", "Transportador", "Outro"];
const PAISES = ["Angola", "Portugal", "Brasil", "Moçambique", "Namíbia", "África do Sul", "Zâmbia", "República Democrática do Congo", "República do Congo", "Cabo Verde", "São Tomé e Príncipe", "Espanha", "França", "Alemanha", "Itália", "Reino Unido", "Estados Unidos", "China", "Outro"];
const PROVINCIAS = ["Bengo", "Benguela", "Bié", "Cabinda", "Cuando", "Cubango", "Cuanza Norte", "Cuanza Sul", "Cunene", "Huambo", "Huíla", "Icolo e Bengo", "Luanda", "Lunda Norte", "Lunda Sul", "Malanje", "Moxico", "Moxico Leste", "Namibe", "Uíge", "Zaire", "Fora de Angola"];
const CONDS = ["Pronto pagamento", "30 dias", "60 dias", "90 dias"];
const IVAS = ["Regime geral (14%)", "Regime simplificado", "Regime de exclusão", "Não sujeito / isento"];
const MOEDAS = [["AOA", "Kz (AOA)"], ["USD", "USD"], ["EUR", "EUR"]];

const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const opts = (L, sel = "", ph = "— selecionar —") =>
  `${ph != null ? `<option value="">${esc(ph)}</option>` : ""}${L.map((x) => {
    const [v, l] = Array.isArray(x) ? x : [x, x];
    return `<option value="${esc(v)}"${String(sel) === String(v) ? " selected" : ""}>${esc(l)}</option>`;
  }).join("")}`;
const fld = (label, control, extra = "", req = false) => `<label class="forn-field ${extra}"><span>${label}${req ? ' <b class="tc-req">*</b>' : ""}</span>${control}</label>`;
const simNao = (name, ph = "— escolher —") => `<select name="${name}">${opts([["0", "Não"], ["1", "Sim"]], "", ph)}</select>`;

let BANCOS = [];

const contaRow = (c = {}) => `<div class="tc-row" data-conta>
  ${fld("IBAN", `<input data-c="iban" value="${esc(c.iban || "")}" placeholder="AO06 0000 0000 0000 0000 0000 0">`, "tc-w2")}
  ${fld("N.º de conta", `<input data-c="accountNumber" value="${esc(c.accountNumber || "")}" placeholder="ex.: 123456789 10 001">`)}
  ${fld("Banco", `<select data-c="bankName">${opts(BANCOS.map((b) => [b.code, `${b.code} — ${b.name}`]), c.bankName || "", "—")}</select>`)}
  ${fld("Descrição (opcional)", `<input data-c="description" value="${esc(c.description || "")}" placeholder="ex.: conta para pagamentos em USD · conta da obra X">`, "tc-w2")}
  <button type="button" class="tc-del" data-del>Retirar</button></div>`;
const contatoRow = (c = {}) => `<div class="tc-row" data-contato>
  ${fld("Nome", `<input data-k="nome" value="${esc(c.nome || "")}">`)}${fld("Cargo", `<input data-k="cargo" value="${esc(c.cargo || "")}">`)}${fld("Telefone", `<input data-k="telefone" inputmode="tel" value="${esc(c.telefone || "")}">`)}${fld("Email", `<input data-k="email" type="email" value="${esc(c.email || "")}">`)}
  <button type="button" class="tc-del" data-del>Retirar</button></div>`;

/**
 * Valores da ficha de um terceiro já registado (Editar). Os registados antes da
 * ficha única não têm `profile`: as condições como fornecedor vêm dos campos antigos.
 */
function valoresDe(t) {
  const p = t.profile && typeof t.profile === "object" ? t.profile : {};
  const f = p.fornecedor || {};
  const c = p.cliente || {};
  const sn = (b) => (b == null ? "" : b ? "1" : "0");
  const ret = f.retencao != null ? f.retencao : t.withholdingPercent != null ? Number(t.withholdingPercent) > 0 : null;
  return {
    code: t.code || "",
    name: t.name || "",
    nif: t.nif || "",
    country: t.country || "Angola",
    region: t.region || "",
    address: t.address || "",
    setorCliente: p.setorCliente || "",
    setorFornecedor: SET_FORN.includes(t.category) ? t.category : "",
    cliCond: c.cond || "",
    cliIva: c.regimeIva || "",
    cliSegC: sn(c.seguroConstrucao ?? false),
    cliSegG: sn(c.seguroGarantia ?? false),
    cliCat: sn(c.ivaCativo ?? false),
    cliSegCP: c.seguroConstrucaoPct ?? "",
    cliSegGP: c.seguroGarantiaPct ?? "",
    cliMoeda: c.moeda || "AOA",
    cliDesc: sn(c.desconto),
    fornLimite: f.limiteCredito ?? "",
    fornCond: f.cond || (CONDS.includes(t.paymentTerm) ? t.paymentTerm : ""),
    fornIva: f.regimeIva || (IVAS.includes(t.vatRegime) ? t.vatRegime : ""),
    fornRet: sn(ret),
    fornMoeda: f.moeda || "AOA",
    fornDesc: sn(f.desconto),
  };
}

/** Põe valores nos campos com esse `name` que existam no formulário. */
function preencher(form, valores) {
  Object.entries(valores).forEach(([k, v]) => {
    const el = form.querySelector(`[name="${k}"]`);
    if (el && v !== undefined && v !== null && v !== "") el.value = String(v);
  });
}

function secCondicoes(roles) {
  const cli = roles.has("CLIENTE");
  const forn = roles.has("FORNECEDOR");
  if (!cli && !forn) return "";
  return `<section class="forn-card"><h2>Condições fiscais / financeiras</h2>
    ${
      cli
        ? `<h3 class="tc-sub">Como cliente</h3><div class="forn-grid">
      ${fld("Cond. pagamento", `<select name="cliCond">${opts(CONDS)}</select>`, "", true)}
      ${fld("Regime de IVA", `<select name="cliIva">${opts(IVAS)}</select>`)}
      ${fld("IVA cativo", `<select name="cliCat">${opts([["0", "Não"], ["1", "Sim"]], "0", null)}</select>`)}
      ${fld("Seguro construção", `<select name="cliSegC">${opts([["0", "Não"], ["1", "Sim"]], "0", null)}</select>`)}
      ${fld("Seguro construção %", `<input name="cliSegCP" type="number" min="0" max="100" step="0.01" placeholder="ex.: 1">`)}
      ${fld("Seguro garantia", `<select name="cliSegG">${opts([["0", "Não"], ["1", "Sim"]], "0", null)}</select>`)}
      ${fld("Garantia %", `<input name="cliSegGP" type="number" min="0" max="100" step="0.01" placeholder="ex.: 5">`)}
      ${fld("Moeda", `<select name="cliMoeda">${opts(MOEDAS, "AOA", null)}</select>`)}</div>`
        : ""
    }
    ${
      forn
        ? `<h3 class="tc-sub">Como fornecedor</h3><div class="forn-grid">
      ${fld("Limite de crédito (AOA)", '<input name="fornLimite" type="number" min="0" step="0.01">')}
      ${fld("Cond. pagamento", `<select name="fornCond">${opts(CONDS)}</select>`, "", true)}
      ${fld("Regime de IVA", `<select name="fornIva">${opts(IVAS)}</select>`)}
      ${fld("Retenção na fonte", simNao("fornRet"), "", true)}
      ${fld("Moeda", `<select name="fornMoeda">${opts(MOEDAS, "AOA", null)}</select>`)}</div>`
        : ""
    }
    <h3 class="tc-sub">Descontos</h3><div class="forn-grid">
      ${forn ? fld("Fornecedor dá-nos desconto?", simNao("fornDesc")) : ""}
      ${cli ? fld("Cliente tem direito a desconto?", simNao("cliDesc")) : ""}
    </div></section>`;
}

async function render() {
  const root = document.getElementById("registryRoot");
  const Q = new URLSearchParams(window.location.search);
  // Editar: /registos/terceiros?id=… (o lápis da lista de Fornecedores) — a mesma ficha, preenchida.
  const editId = new URLSearchParams(window.location.search).get("id");
  // Editar cliente (lista de Clientes): /registos/terceiros?cliente=… — a ficha do cliente;
  // os clientes de antes da ficha única começam com o que o registo do cliente tem.
  const clienteId = Q.get("cliente");
  let T = null;
  let CLI = null;
  if (clienteId) {
    try {
      const r = await apiRequest(`/suppliers/terceiro/do-cliente/${encodeURIComponent(clienteId)}`);
      CLI = r.cliente;
      T = r.terceiro || null;
    } catch (err) {
      root.innerHTML = `<p class="forn-denied">Não foi possível abrir o cliente: ${esc(err.message || "")}</p>`;
      return;
    }
  } else if (editId) {
    try {
      T = await apiRequest(`/suppliers/${encodeURIComponent(editId)}`);
    } catch (err) {
      root.innerHTML = `<p class="forn-denied">Não foi possível abrir o terceiro: ${esc(err.message || "")}</p><p><a class="forn-top-btn" href="/fornecedores">Lista de Fornecedores</a></p>`;
      return;
    }
  }
  let code = "";
  if (!T) {
    try {
      code = (await apiRequest("/suppliers/terceiro/next-code")).code;
    } catch {
      /* fica «ao gravar» */
    }
  }
  try {
    BANCOS = ((await apiRequest("/banks")).items || []).filter((b) => b.active !== false);
  } catch {
    BANCOS = [];
  }
  // «Novo Fornecedor» (lista de Fornecedores) abre esta ficha com ?tipo=fornecedor já marcado.
  const pre = { fornecedor: "FORNECEDOR", cliente: "CLIENTE", grupo: "GRUPO", socio: "SOCIO" }[String(Q.get("tipo") || "").toLowerCase()];
  const EDITAR = Boolean(T || CLI);
  const roles = new Set(T ? (T.roles?.length ? T.roles : ["FORNECEDOR"]) : CLI ? ["CLIENTE"] : pre && podeTipo(pre) ? [pre] : []);
  if (T?.clientId || CLI) roles.add("CLIENTE");
  // Pode gravar? Novo: se puder criar algum tipo. Editar: se puder editar os tipos que a ficha tem.
  const tiposPermitidos = TIPOS.filter(([k]) => podeTipo(k, EDITAR)).map(([k]) => k);
  const canManage = EDITAR ? [...roles].every((k) => podeTipo(k, true)) && tiposPermitidos.length > 0 : tiposPermitidos.length > 0;
  const voltar = CLI ? "/Clientes/clienteLista" : "/registos/terceiros/lista";
  const V = T
    ? valoresDe(T)
    : CLI
      ? { name: CLI.name || "", region: PROVINCIAS.includes(CLI.region) ? CLI.region : "", setorCliente: SET_CLI.includes(CLI.industry) ? CLI.industry : "", country: "Angola" }
      : null;
  const contasIni = T ? (T.bankAccounts || []).map((b) => contaRow(b)).join("") || contaRow() : contaRow();
  // Os terceiros antigos têm só contacto / telefone / email soltos: passam a ser o primeiro contacto.
  const contatosT = T ? (Array.isArray(T.contacts) && T.contacts.length ? T.contacts : T.contact || T.phone || T.email ? [{ nome: T.contact, telefone: T.phone, email: T.email }] : []) : [];
  const contatosIni = contatosT.length ? contatosT.map((c) => contatoRow(c)).join("") : contatoRow();

  root.innerHTML = `
    <header class="forn-header">
      <div>
        <div class="tc-kick">${T?.code ? ` · ${esc(T.code)}` : ""}</div>
        <h1 class="forn-title">${CLI ? "Editar Cliente" : T ? "Editar Terceiro" : "Novo Terceiro"}</h1>
        <p class="forn-lead">${CLI ? `${esc(CLI.name)}${T ? "" : " — complete a ficha de terceiro (NIF e condições) para gravar."}` : T ? esc(T.name) : "Registo do cliente ou fornecedor — uma só ficha, mesmo que seja os dois."}</p>
      </div>
      ${EMBED ? "" : `<a href="/registos/terceiros/lista" class="forn-top-btn"><span class="material-symbols-outlined" aria-hidden="true">format_list_bulleted</span>Lista de Terceiros</a>`}
    </header>
    <form class="forn-form" id="tcForm" novalidate>
      <section class="forn-card">
        <h2>Identificação do Terceiro</h2>
        <div class="forn-grid">
          ${fld("Código terceiro", `<input name="code" placeholder="${esc(code || "T0001")} (ao gravar)">`)}
          ${fld("Nome do terceiro", '<input name="name" required placeholder="EX.: MITRELLI PROJECTS, LDA">', "span-2", true)}
          <div class="forn-field"><span>NIF <b class="tc-req">*</b></span>
            <div class="forn-nif-row"><input name="nif" inputmode="numeric" autocomplete="off" maxlength="14" placeholder="ex.: 5417XXXXXX"><button type="button" class="forn-nif-btn" data-lookup-nif>Consultar AGT</button></div>
            <p class="forn-nif-status hidden" data-nif-status></p></div>
          <div class="forn-field span-2"><span>Tipo de terceiro <b class="tc-req">*</b></span>
            <div class="tc-chips">${TIPOS.map(([k, l]) => {
              const ok = podeTipo(k, EDITAR);
              return `<label class="tc-chip"${ok ? "" : ' title="Sem permissão para este tipo de terceiro" style="opacity:.5"'}><input type="checkbox" data-role="${k}"${roles.has(k) ? " checked" : ""}${ok ? "" : " disabled"}> ${l}</label>`;
            }).join("")}</div></div>
          <div class="forn-field tc-setcli hidden"><span>Setor / categoria (cliente)</span><select name="setorCliente">${opts(SET_CLI)}</select></div>
          <div class="forn-field tc-setforn hidden"><span>Setor / categoria (fornecedor)</span><select name="setorFornecedor">${opts(SET_FORN)}</select></div>
          ${fld("País", `<select name="country">${opts(PAISES, "Angola")}</select>`, "", true)}
          ${fld("Região / província", `<select name="region">${opts(PROVINCIAS)}</select>`, "", true)}
          ${fld("Morada", '<input name="address" placeholder="RUA, N.º, CIDADE">', "span-2")}
        </div>
      </section>
      <div id="tcCond"></div>
      <section class="forn-card">
        <div class="forn-bank-head"><h2>Contas Bancárias <small class="tc-muted">(opcional — IBAN e/ou n.º de conta; pode acrescentar mais tarde)</small></h2></div>
        <div id="tcContas">${contasIni}</div>
        <button type="button" class="forn-add-bank" data-add="conta">+ Adicionar conta bancária</button>
      </section>
      <section class="forn-card">
        <h2>Contactos</h2>
        <div id="tcContatos">${contatosIni}</div>
        <button type="button" class="forn-add-bank" data-add="contato">+ Adicionar contacto</button>
      </section>
      ${
        CLI
          ? `<section class="forn-card">
        <h2>Cliente <small class="tc-muted">(${esc(CLI.code || "")} · o acesso ao portal gere-se em Utilizadores)</small></h2>
        <div class="forn-grid">
          ${fld("Estado", `<select name="cliStatus">${opts([["ACTIVE", "Ativo"], ["AT_RISK", "Em risco"], ["INACTIVE", "Inativo"]], CLI.status || "ACTIVE", null)}</select>`)}
          ${fld("Foto de perfil", '<input name="cliFoto" type="file" accept="image/*">', "span-2")}
        </div>
      </section>`
          : ""
      }
      <div class="forn-actions">
        ${CLI && can("clientes", "delete") ? `<button type="button" class="forn-top-btn" data-excluir style="margin-right:auto;color:#b91c1c;border-color:#fecaca">Excluir cliente</button>` : ""}
        ${EMBED ? `<button type="button" class="forn-top-btn" data-cancelar>Cancelar</button>` : `<a href="${voltar}" class="forn-top-btn">Cancelar</a>`}
        ${canManage ? `<button class="forn-submit" type="submit">${EDITAR ? "Guardar alterações" : "Guardar terceiro"}</button>` : '<p class="forn-denied">Sem permissão para guardar terceiros.</p>'}
      </div>
    </form>`;

  const form = root.querySelector("#tcForm");
  // Mudar o tipo não apaga o que já estava escrito nas condições (nem ao desmarcar e voltar a marcar).
  const memoria = {};
  const sincronizar = () => {
    root.querySelector(".tc-setcli").classList.toggle("hidden", !roles.has("CLIENTE"));
    root.querySelector(".tc-setforn").classList.toggle("hidden", !roles.has("FORNECEDOR"));
    const host = root.querySelector("#tcCond");
    host.querySelectorAll("[name]").forEach((i) => (memoria[i.name] = i.value));
    host.innerHTML = secCondicoes(roles);
    preencher(host, memoria);
  };
  if (roles.size) sincronizar();
  if (V) preencher(form, V);
  // Vindo de outro ecrã (pedido, cotação, orçamento): NIF e nome já preenchidos.
  if (!T) {
    if (Q.get("nif")) form.querySelector("[name=nif]").value = normalizeNif(Q.get("nif"));
    if (Q.get("nome")) form.querySelector("[name=name]").value = String(Q.get("nome")).toUpperCase();
  }
  form.querySelector("[data-cancelar]")?.addEventListener("click", () => avisarOrigem({ type: "terceiro:cancelado" }));
  form.querySelector("[data-excluir]")?.addEventListener("click", async (e) => {
    if (!window.confirm(`Excluir o cliente ${CLI.name}? Esta ação não pode ser desfeita.`)) return;
    e.currentTarget.disabled = true;
    try {
      await apiRequest(`/clients/${encodeURIComponent(CLI.id)}`, { method: "DELETE" });
      toast("Cliente excluído.", { type: "success" });
      if (EMBED) avisarOrigem({ type: "terceiro:excluido" });
      else window.location.href = voltar;
    } catch (err) {
      e.currentTarget.disabled = false;
      toast(err.message || "Não foi possível excluir.", { type: "error" });
    }
  });
  form.addEventListener("change", (e) => {
    const r = e.target.dataset?.role;
    if (r) {
      if (e.target.checked) roles.add(r);
      else roles.delete(r);
      sincronizar();
    }
    if (e.target.name === "country") {
      const reg = form.querySelector("[name=region]");
      if (e.target.value && e.target.value !== "Angola") reg.value = "Fora de Angola";
      else if (reg.value === "Fora de Angola") reg.value = "";
    }
  });
  form.addEventListener("click", (e) => {
    const add = e.target.closest("[data-add]");
    if (add) {
      const host = form.querySelector(add.dataset.add === "conta" ? "#tcContas" : "#tcContatos");
      host.insertAdjacentHTML("beforeend", add.dataset.add === "conta" ? contaRow() : contatoRow());
      return;
    }
    const del = e.target.closest("[data-del]");
    if (del) del.closest(".tc-row").remove();
  });
  // Ao escrever o IBAN, o banco reconhece-se pelos 4 algarismos depois de «AO06».
  form.addEventListener("input", (e) => {
    if (e.target.dataset?.c !== "iban") return;
    const m = /^AO\d{2}\s?(\d{4})/i.exec(e.target.value.replace(/\s+/g, ""));
    const sel = e.target.closest("[data-conta]").querySelector('[data-c="bankName"]');
    const b = m && BANCOS.find((x) => x.ibanCode === m[1]);
    if (b && !sel.value) sel.value = b.code;
  });

  bindNifLookup({
    nifInput: form.querySelector("[name=nif]"),
    button: form.querySelector("[data-lookup-nif]"),
    statusEl: form.querySelector("[data-nif-status]"),
    register: false,
    onResult: ({ ok, agt, result }) => {
      if (!ok) return;
      if (result?.existingSupplier && result.existingSupplier.id !== T?.id) toast(`Este NIF já está registado (${result.existingSupplier.name}).`, { type: "error" });
      const nome = form.querySelector("[name=name]");
      if (agt?.nome && !nome.value.trim()) nome.value = agt.nome;
      const ivaTxt = String(agt?.regimeIva || "").toLowerCase();
      const iva = /geral/.test(ivaTxt) ? IVAS[0] : /simplific/.test(ivaTxt) ? IVAS[1] : /exclus/.test(ivaTxt) ? IVAS[2] : "";
      if (iva) form.querySelectorAll("[name=cliIva],[name=fornIva]").forEach((s) => !s.value && (s.value = iva));
    },
  });

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!canManage) return toast("Sem permissão para guardar.", { type: "error" });
    const semPerm = [...roles].filter((k) => !podeTipo(k, EDITAR));
    if (semPerm.length) return toast(`Sem permissão para registar como ${semPerm.map((k) => (TIPOS.find((t) => t[0] === k) || [k, k])[1]).join(", ")}.`, { type: "error" });
    const v = (n) => form.querySelector(`[name=${n}]`)?.value?.trim() || "";
    const falta = [];
    if (v("name").length < 2) falta.push("o nome");
    if (normalizeNif(v("nif")).length < 5) falta.push("o NIF");
    if (!roles.size) falta.push("o tipo de terceiro");
    if (!v("country")) falta.push("o país");
    if (!v("region")) falta.push("a região / província");
    if (roles.has("CLIENTE") && !v("cliCond")) falta.push("a condição de pagamento como cliente");
    if (roles.has("FORNECEDOR") && !v("fornCond")) falta.push("a condição de pagamento como fornecedor");
    if (roles.has("FORNECEDOR") && !v("fornRet")) falta.push("a retenção na fonte");
    const contas = [...form.querySelectorAll("[data-conta]")]
      .map((r) => Object.fromEntries([...r.querySelectorAll("[data-c]")].map((i) => [i.dataset.c, i.value.trim() || null])))
      .filter((c) => c.iban || c.accountNumber);
    // v729: o terceiro «GENÉRICO» não guarda IBAN nem banco (indicam-se em cada pedido, com o beneficiário).
    if (GENERICO.test(v("name")) && contas.length) {
      contas.length = 0;
      form.querySelectorAll("[data-conta]").forEach((r) => r.querySelectorAll("[data-c]").forEach((i) => (i.value = "")));
      toast("O terceiro genérico não pode ter IBAN — indique o IBAN e o beneficiário em cada pedido.", { type: "error" });
    }
    const ibanMau = contas.find((c) => c.iban && !/^AO\d{2}\d{21}$/i.test(c.iban.replace(/\s+/g, "")) && v("country") === "Angola");
    if (ibanMau) falta.push(`um IBAN válido (AO06 + 21 algarismos): ${ibanMau.iban}`);
    if (falta.length) return toast(`Falta ${falta.join(", ")}.`, { type: "error" });
    const yn = (n) => (v(n) === "" ? null : v(n) === "1");
    const body = {
      code: v("code") || null,
      name: v("name").toUpperCase(),
      nif: normalizeNif(v("nif")),
      roles: [...roles],
      country: v("country"),
      region: v("region"),
      address: v("address") || null,
      setorCliente: roles.has("CLIENTE") ? v("setorCliente") || null : null,
      setorFornecedor: roles.has("FORNECEDOR") ? v("setorFornecedor") || null : null,
      cliente: roles.has("CLIENTE")
        ? {
            cond: v("cliCond"),
            regimeIva: v("cliIva") || null,
            ivaCativo: v("cliCat") === "1",
            seguroConstrucao: v("cliSegC") === "1",
            seguroConstrucaoPct: v("cliSegC") === "1" && v("cliSegCP") !== "" ? Number(v("cliSegCP")) : null,
            seguroGarantia: v("cliSegG") === "1",
            seguroGarantiaPct: v("cliSegG") === "1" && v("cliSegGP") !== "" ? Number(v("cliSegGP")) : null,
            moeda: v("cliMoeda") || "AOA",
            desconto: yn("cliDesc"),
          }
        : null,
      fornecedor: roles.has("FORNECEDOR")
        ? { limiteCredito: v("fornLimite") === "" ? null : Number(v("fornLimite")), cond: v("fornCond"), regimeIva: v("fornIva") || null, retencao: v("fornRet") === "1", moeda: v("fornMoeda") || "AOA", desconto: yn("fornDesc") }
        : null,
      contas,
      contatos: [...form.querySelectorAll("[data-contato]")]
        .map((r) => Object.fromEntries([...r.querySelectorAll("[data-k]")].map((i) => [i.dataset.k, i.value.trim() || null])))
        .filter((c) => c.nome || c.telefone || c.email),
      ...(CLI && !T ? { clientId: CLI.id } : {}),
    };
    const btn = form.querySelector("[type=submit]");
    btn.disabled = true;
    try {
      if (EDITAR) {
        const t = T
          ? await apiRequest(`/suppliers/terceiro/${encodeURIComponent(T.id)}`, { method: "PUT", body })
          : await apiRequest("/suppliers/terceiro", { method: "POST", body });
        if (CLI) {
          // Estado e foto ficam no registo do cliente.
          if (v("cliStatus") && v("cliStatus") !== CLI.status) await apiRequest(`/clients/${encodeURIComponent(CLI.id)}`, { method: "PATCH", body: { status: v("cliStatus") } });
          const foto = form.querySelector("[name=cliFoto]")?.files?.[0];
          if (foto) await apiUpload(`/clients/${encodeURIComponent(CLI.id)}/avatar`, { file: foto });
        }
        toast(`${CLI ? "Cliente" : "Terceiro"} ${t.code || ""} — ${t.name} atualizado.`, { type: "success" });
        if (EMBED) avisarOrigem({ type: "terceiro:guardado", terceiro: t });
        else window.location.href = voltar;
        return;
      }
      const t = await apiRequest("/suppliers/terceiro", { method: "POST", body });
      if (EMBED) {
        // Janela por cima de outro ecrã: devolve o terceiro e a janela fecha-se lá.
        avisarOrigem({ type: "terceiro:criado", terceiro: t });
        return;
      }
      toast(`Terceiro ${t.code} — ${t.name} guardado${roles.has("CLIENTE") ? " (e registado como cliente)" : ""}.`, { type: "success" });
      await render();
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (err) {
      btn.disabled = false;
      const d = err?.data;
      toast(d?.message || (typeof d?.error === "string" ? d.error : null) || err.message || "Não foi possível guardar.", { type: "error" });
    }
  });
}

async function boot() {
  if (!document.body?.dataset.terceiro) return;
  if (!checkAuth()) return;
  // Abre para quem vê fornecedores ou pode criar clientes (a ficha mostra só os tipos permitidos).
  const ok = await guardPageAccess("fornecedores:view|clientes:create|clientes:edit|fornecedores:create");
  if (!ok) return;
  await initPermissionLayer();
  wireUsersNav();
  wireLogout();
  initMobileMenu();
  await render();
}

boot();
