import { apiRequest, apiUpload, getAssetUrl } from "/services/api.js";
import { existingListHtml } from "/shared/existingRecords.js";
import { checkAuth } from "/services/auth.js";
import { can, guardPageAccess, initPermissionLayer } from "/shared/permissions.js";
import { wireLogout, wireUsersNav } from "/shared/session.js";
import { bindNifLookup, normalizeNif, setNifLookupStatus } from "/shared/supplierNifLookup.js";
import { initMobileMenu, openModal, toast } from "/shared/ui.js";

const CONTACTS_KEY = "InfoCliente.registo.contactos";
const SETORES_KEY = "InfoCliente.registo.setores";
const PESSOAL_KEY = "InfoCliente.registo.pessoal";
const PONTO_KEY = "InfoCliente.registo.folhaPonto";

export const TIPOS_OBRA = [
  "Eletrificação Rural",
  "Eletrificação Urbana",
  "Expansão da Rede",
  "Reabilitação da Rede",
  "Melhoria / Reforço da Rede",
  "Nova Infraestrutura Elétrica",
  "Ligação de Cliente / Empreendimento",
  "Iluminação Pública",
  "Instalação Elétrica",
  "Energia Solar / Sistema Isolado",
  "Outro",
];

export const SERVICOS = [
  "Rede de Média Tensão (MT)",
  "Postos de Transformação (PT)",
  "Rede de Baixa Tensão (BT)",
  "Ramal",
  "Ligação Domiciliária",
  "Iluminação Pública",
  "Subestação Elétrica",
];

const FUNCOES = [
  "Director de Obra",
  "Supervisor de Obra",
  "Coordenador Financeiro",
  "Encarregado",
  "Técnico de Obra",
  "Responsável de Segurança",
];

const CATEGORIAS = [
  "Combustível",
  "EPI e Uniformes",
  "Equipamentos",
  "Ferramentas e Utensílios",
  "Viaturas e Maquinarias",
  "Materiais Diversos",
  "Materiais de Obra",
  "Materiais de Escritório",
  "Comunicação",
  "Materiais Informáticos",
  "Materiais de Limpeza e Higiene",
  "Peças e Acessórios",
  "Deslocação e Estadia",
  "Produtos Alimentares",
  "Despesas de Representação",
  "Empréstimos",
  "Impostos",
  "Pessoal",
  "Seguros",
  "Serviços de Maquinaria",
  "Serviços Diversos",
  "Serviços Internos",
  "Serviços de Manutenção de Frota",
  "Serviços de Transporte e Logística",
];

const SUBCATEGORIAS = [
  "Gasolina",
  "Gasóleo",
  "EPIs",
  "Uniformes",
  "Eletrodomésticos",
  "Mobiliário",
  "Equipamentos Informáticos",
  "Ferramentas e Utensílios de Obra",
  "Consumíveis de Ferramentas",
  "Maquinaria",
  "Material Elétrico",
  "Inertes",
  "Material de Construção",
  "Ferragens",
  "Consumíveis de Obra",
  "Material de Limpeza e Higiene",
  "Consumíveis de Limpeza e Higiene",
  "Lubrificantes e Óleos",
  "Peças de Viaturas",
  "Filtros",
  "Transporte",
  "Pneus",
  "Baterias",
  "Alimentação",
  "Alojamento",
  "Ferramentas e Utensílios de Cozinha",
  "Empréstimos",
  "Impostos Gerais",
  "Impostos com Pessoal",
  "Impostos de Viaturas",
  "Salários",
  "Horas Extras",
  "Aluguer de Máquinas",
  "Operação de Máquinas",
  "Subcontratação",
  "Seguros de Viaturas e Maquinarias",
  "Outros Seguros",
  "Frete / Transporte",
  "Estafeta",
  "Viaturas",
];

const UNIDADES = ["UN", "KG", "M", "L", "CX", "PAR", "MT2", "MT3"];

const STATUS_MAP = {
  "Por Iniciar": "NOT_STARTED",
  "Em Execução": "ACTIVE",
  "Em Pausa": "ON_HOLD",
  "Concluído": "COMPLETED",
};

function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  }[char]));
}

function readStore(key) {
  try {
    const parsed = JSON.parse(localStorage.getItem(key) || "[]");
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeStore(key, items) {
  localStorage.setItem(key, JSON.stringify(items));
}

function newId() {
  if (globalThis.crypto?.randomUUID) return crypto.randomUUID();
  return `id-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function invalid(message) {
  const error = new Error(message);
  error.validation = true;
  throw error;
}

function parseMoney(raw) {
  const text = String(raw || "").trim().replace(/\s/g, "");
  if (!text) return null;
  const normalized = text.includes(",")
    ? text.replace(/\./g, "").replace(",", ".")
    : /^\d{1,3}(\.\d{3})+$/.test(text)
      ? text.replace(/\./g, "")
      : text;
  const value = Number(normalized);
  return Number.isFinite(value) ? value : null;
}

function toIsoDate(value) {
  if (!value) return null;
  const date = new Date(`${value}T00:00:00`);
  if (Number.isNaN(date.getTime())) return null;
  return date.toISOString();
}

function apiMessage(error) {
  return error?.data?.message || error?.data?.error || error?.message || "Não foi possível guardar.";
}

export function readObraRegisto(project) {
  const raw = project?.maoDeObraIndireta;
  if (raw && typeof raw === "object" && !Array.isArray(raw) && raw.registo && typeof raw.registo === "object") {
    return raw.registo;
  }
  return {};
}

export function mergeObraRegisto(project, registo) {
  const raw = project?.maoDeObraIndireta;
  const base = raw && typeof raw === "object" && !Array.isArray(raw) ? { ...raw } : {};
  if (raw != null && (Array.isArray(raw) || typeof raw !== "object")) base.legado = raw;
  base.registo = { ...(base.registo || {}), ...registo };
  return base;
}

export const OBRA_STATUS_OPTIONS = [
  { value: "NOT_STARTED", label: "Por Iniciar" },
  { value: "ACTIVE", label: "Em Execução" },
  { value: "ON_HOLD", label: "Em Pausa" },
  { value: "COMPLETED", label: "Concluído" },
];

export function obraStatusVisual(status) {
  const key = String(status || "").toUpperCase();
  if (key === "NOT_STARTED") {
    return {
      label: "Por Iniciar",
      pill: "bg-slate-50 text-slate-700 border-slate-200",
      dot: "bg-slate-400",
      bar: "bg-slate-400",
      chip: "bg-slate-100 text-slate-700 border border-slate-200",
      list: "bg-slate-400",
    };
  }
  if (key === "ON_HOLD") {
    return {
      label: "Em Pausa",
      pill: "bg-orange-50 text-orange-700 border-orange-100",
      dot: "bg-orange-500",
      bar: "bg-orange-500",
      chip: "bg-orange-50 text-orange-700 border border-orange-100",
      list: "bg-amber-400",
    };
  }
  if (key === "COMPLETED") {
    return {
      label: "Concluído",
      pill: "bg-blue-50 text-blue-700 border-blue-100",
      dot: "bg-blue-500",
      bar: "bg-blue-500",
      chip: "bg-blue-50 text-blue-700 border border-blue-100",
      list: "bg-blue-500",
    };
  }
  return {
    label: "Em Execução",
    pill: "bg-emerald-50 text-emerald-700 border-emerald-100",
    dot: "bg-emerald-500",
    bar: "bg-emerald-500",
    chip: "bg-emerald-50 text-emerald-700 border border-emerald-100",
    list: "bg-emerald-500",
  };
}

export function obraEstadoLabel(project) {
  if (project?.estado) return project.estado;
  if (project?.lifecycle?.estado) return project.lifecycle.estado;
  const estado = readObraRegisto(project).estado;
  if (estado) return estado;
  if (["Por Iniciar", "Em Execução", "Em Pausa", "Concluído"].includes(project?.phaseLabel)) return project.phaseLabel;
  if (project?.status === "NOT_STARTED") return "Por Iniciar";
  if (project?.status === "ON_HOLD") return "Em Pausa";
  if (project?.status === "COMPLETED") return "Concluído";
  return "Em Execução";
}

export function obraTiposLabel(project) {
  const tipos = readObraRegisto(project).tipos;
  if (Array.isArray(tipos) && tipos.length) return tipos.join(" · ");
  return project?.projectType || "";
}

function field(label, control, extra = "") {
  return `<label class="registry-field ${extra}"><span>${label}</span>${control}</label>`;
}

function textInput(name, options = {}) {
  const type = options.type || "text";
  return `<input name="${name}" type="${type}" ${options.required ? "required" : ""} ${options.placeholder ? `placeholder="${esc(options.placeholder)}"` : ""} ${options.list ? `list="${options.list}"` : ""} ${options.accept ? `accept="${options.accept}"` : ""} ${options.step ? `step="${options.step}"` : ""} ${options.min != null ? `min="${esc(options.min)}"` : ""} ${options.max != null ? `max="${esc(options.max)}"` : ""} ${options.value != null ? `value="${esc(options.value)}"` : ""}>`;
}

function selectInput(name, options, placeholder) {
  const items = options.map((option) => {
    const value = typeof option === "string" ? option : option.value;
    const label = typeof option === "string" ? option : option.label;
    return `<option value="${esc(value)}">${esc(label)}</option>`;
  }).join("");
  return `<select name="${name}" required><option value="">${esc(placeholder || "Seleccionar")}</option>${items}</select>`;
}

function checkGrid(name, options, selected = []) {
  const selectedSet = new Set(selected);
  return `<div class="registry-checks">${options.map((option) => {
    const value = typeof option === "string" ? option : option.value;
    const label = typeof option === "string" ? option : option.label;
    const photo = typeof option === "string" ? "" : option.photo;
    const checked = selectedSet.has(value) ? " checked" : "";
    return `<label class="registry-check"><input type="checkbox" name="${esc(name)}" value="${esc(value)}"${checked}>${photo ? `<img src="${esc(photo)}" alt="">` : ""}<span>${label}</span></label>`;
  }).join("")}</div>`;
}

function checkedValues(form, name) {
  return [...form.querySelectorAll(`input[name="${name}"]:checked`)].map((input) => input.value);
}

function formShell(lead, body, submitLabel = "Registar") {
  return `<form class="registry-form" novalidate>
    <p class="registry-lead">${lead}</p>
    ${body}
    <div class="registry-actions"><button class="registry-submit" type="submit">${submitLabel}</button></div>
  </form>`;
}

function rfField(label, control, extra = "") {
  return `<label class="rf-field ${extra}"><span>${label}</span>${control}</label>`;
}

function rfFicha({ title, lead, cards, submitLabel = "Guardar", canSave = true, denied = "Sem permissão para guardar.", topLink = null }) {
  const headHtml = topLink
    ? `<header class="rf-catalog-head">
        <div>
          <h1 class="rf-title">${title}</h1>
          <p class="rf-lead">${lead}</p>
        </div>
        <div class="rf-catalog-actions">
          <a href="${topLink.href}" class="rf-top-btn">
            ${topLink.icon ? `<span class="material-symbols-outlined" aria-hidden="true">${topLink.icon}</span>` : ""}
            ${topLink.label}
          </a>
        </div>
      </header>`
    : `<h1 class="rf-title">${title}</h1>
       <p class="rf-lead">${lead}</p>`;

  return `
    ${headHtml}
    <form class="rf-form" novalidate>
      ${cards}
      <div class="rf-actions">
        ${canSave
          ? `<button class="rf-submit" type="submit">${submitLabel}</button>`
          : `<p class="rf-denied">${denied}</p>`}
      </div>
    </form>
  `;
}

function rfCard(title, inner) {
  return `<section class="rf-card"><h2>${title}</h2>${inner}</section>`;
}

function estadoFields(selected = "") {
  const options = ["Por Iniciar", "Em Execução", "Em Pausa", "Concluído"].map((estado) => (
    `<option value="${estado}" ${estado === selected ? "selected" : ""}>${estado}</option>`
  )).join("");
  return `<div class="registry-section" data-estado-box>
    ${field("Estado da Obra", `<select name="estado" required><option value="">Seleccionar</option>${options}</select>`)}
    <div class="registry-pausas" data-pausas hidden>
      <p class="registry-note">Uma obra pode ter várias pausas. Indique o início e o fim de cada uma.</p>
      <div data-pausa-list></div>
      <div class="registry-inline-actions"><button class="registry-ghost" type="button" data-add-pausa>Adicionar pausa</button></div>
    </div>
    <div data-efetiva hidden>
      ${field("Data Conclusão Obra (Efetiva)", textInput("conclusaoEfetiva", { type: "date" }))}
    </div>
  </div>`;
}

function addPausaRow(list, index, values = {}) {
  const row = document.createElement("div");
  row.className = "registry-grid";
  row.innerHTML = `
    ${field(`Data Início — Pausa ${index}`, `<input type="date" data-pausa-inicio value="${esc(values.inicio || "")}">`)}
    ${field(`Data Fim — Pausa ${index}`, `<input type="date" data-pausa-fim value="${esc(values.fim || "")}">`)}
  `;
  list.appendChild(row);
}

function bindEstado(scope, pausas = []) {
  const select = scope.querySelector("[name=estado]");
  const pausaBox = scope.querySelector("[data-pausas]");
  const efetiva = scope.querySelector("[data-efetiva]");
  const list = scope.querySelector("[data-pausa-list]");
  if (!select || !pausaBox || !list) return;

  const sync = () => {
    pausaBox.hidden = select.value !== "Em Pausa";
    if (efetiva) efetiva.hidden = select.value !== "Concluído";
    if (select.value === "Em Pausa" && !list.children.length) addPausaRow(list, 1);
  };

  scope.querySelector("[data-add-pausa]")?.addEventListener("click", () => {
    addPausaRow(list, list.children.length + 1);
  });
  select.addEventListener("change", sync);
  pausas.forEach((pausa, index) => addPausaRow(list, index + 1, pausa));
  sync();
}

function collectEstado(scope) {
  const estado = scope.querySelector("[name=estado]")?.value || "";
  if (!estado) invalid("Seleccione o estado da obra.");
  const pausas = [...scope.querySelectorAll("[data-pausa-list] .registry-grid")].map((row) => ({
    inicio: row.querySelector("[data-pausa-inicio]")?.value || "",
    fim: row.querySelector("[data-pausa-fim]")?.value || "",
  })).filter((pausa) => pausa.inicio || pausa.fim);

  if (estado === "Em Pausa" && (!pausas.length || pausas.some((pausa) => !pausa.inicio || !pausa.fim))) {
    invalid("Indique a data de início e de fim de cada pausa.");
  }
  const conclusaoEfetiva = scope.querySelector("[name=conclusaoEfetiva]")?.value || "";
  if (estado === "Concluído" && !conclusaoEfetiva) invalid("Indique a data de conclusão efetiva.");
  return {
    estado,
    pausas: estado === "Em Pausa" ? pausas : [],
    conclusaoEfetiva: estado === "Concluído" ? conclusaoEfetiva : "",
  };
}

export function obraFormSectionsHtml({ clients = [], contacts = [], values = {} } = {}) {
  const clientOptions = clients.map((client) => ({ value: client.id, label: client.name }));
  const contactOptions = contacts.map((contact) => ({
    value: contact.id,
    label: `${esc(contact.name || contact.nome)} — ${esc(contact.role || contact.funcao || "Sem função")}`,
    photo: getAssetUrl(contact.photoUrl) || contact.foto || "",
  }));
  const tipos = Array.isArray(values.tipos) ? values.tipos : [];
  const servicos = Array.isArray(values.servicos) ? values.servicos : [];
  const contactIds = Array.isArray(values.contactos) ? values.contactos : [];
  const clientSelect = clients.length
    ? selectInput("clientId", clientOptions, "Seleccione cliente")
    : `<select name="clientId" disabled><option value="">Registe um cliente primeiro</option></select>`;
  return `
    <section class="obra-card"><h3>Informação Geral da Obra</h3><div class="registry-grid obra-general">
      ${field("Descrição da Obra", textInput("descricao", { required: true, placeholder: "Ex: Electrificação Rural Município da Quibala" }))}
      ${field("Tipo de Obra", `<details class="obra-multiselect"><summary>Seleccione múltiplos</summary>${checkGrid("tipos", TIPOS_OBRA, tipos)}</details>`)}
      ${field("Composição de Serviços", `<details class="obra-multiselect"><summary>Seleccione múltiplos</summary>${checkGrid("servicos", SERVICOS, servicos)}</details>`)}
      ${field("Sigla", textInput("sigla", { required: true, placeholder: "Ex: MTR-QUIB" }))}
      ${field("Cliente", clientSelect)}
      ${field("Local", textInput("local", { required: true, placeholder: "Ex: Kwanza Sul" }))}
      ${field("Empreiteiro", textInput("empreiteiro", { placeholder: "MBT Energia" }))}
      ${field("Sub-Empreiteiro", textInput("subempreiteiro", { placeholder: "Opcional" }))}
      ${field("Valor Venda S/IVA", textInput("valor", { required: true, placeholder: "0.00" }))}
      ${field("Progresso (%)", textInput("progresso", { type: "number", min: "0", max: "100", step: "0.01", value: "0" }))}
    </div></section>
    <section class="obra-card"><h3>Datas</h3><div class="registry-grid">
      ${field("Data Início Operacional", textInput("inicioOperacional", { type: "date" }))}
      ${field("Data Arranque Obra", textInput("arranque", { type: "date" }))}
      ${field("Data Conclusão Obra Previsional", textInput("conclusaoPrevisional", { type: "date" }))}
    </div></section>
    <section class="obra-card"><h3>Estado da Obra</h3><div class="registry-grid obra-status">${estadoFields(values.estado || "")}</div></section>
    <section class="obra-card"><h3>Segurança e Pessoal (HSE)</h3><div class="registry-grid">
      ${field("N.º Funcionários Ativos", textInput("staffCount", { type: "number", min: "0", step: "1", value: "0" }))}
      ${field("Último Acidente", textInput("lastAccident", { type: "date" }))}
    </div></section>
    <section class="obra-card obra-contacts"><div class="obra-card-title"><h3>Contactos da Obra</h3><a class="registry-ghost" href="/registos/contactos">Adicionar Contacto</a></div>
      ${contacts.length ? `<div class="obra-contact-options">${checkGrid("contactos", contactOptions, contactIds)}</div>` : `<p class="registry-note"><a href="/registos/contactos">Registe contactos</a> antes de os associar à obra.</p>`}
    </section>
  `;
}

export function bindObraForm(form) {
  if (!form) return;
  bindEstado(form);
  form.querySelectorAll(".obra-multiselect").forEach((select) => {
    const summary = select.querySelector("summary");
    const refresh = () => {
      const count = select.querySelectorAll("input:checked").length;
      summary.textContent = count ? `${count} seleccionado${count === 1 ? "" : "s"}` : "Seleccione múltiplos";
    };
    select.addEventListener("toggle", () => {
      if (!select.open) return;
      form.querySelectorAll(".obra-multiselect[open]").forEach((other) => {
        if (other !== select) other.open = false;
      });
    });
    select.addEventListener("change", refresh);
    refresh();
  });
}

export function obraFormCreatePayload(form, contacts = []) {
  const data = new FormData(form);
  const descricao = String(data.get("descricao") || "").trim();
  const sigla = String(data.get("sigla") || "").trim();
  const local = String(data.get("local") || "").trim();
  const valor = parseMoney(data.get("valor"));
  const tipos = checkedValues(form, "tipos");
  const servicos = checkedValues(form, "servicos");
  if (descricao.length < 2) invalid("Indique a descrição da obra.");
  if (sigla.length < 3) invalid("A sigla deve ter pelo menos 3 caracteres.");
  if (!local) invalid("Indique o local.");
  if (valor == null || valor < 0) invalid("Indique o valor de venda.");
  if (!tipos.length) invalid("Seleccione pelo menos um tipo de obra.");
  if (!servicos.length) invalid("Seleccione pelo menos um serviço.");
  const progressoRaw = data.get("progresso");
  const progresso = progressoRaw === "" || progressoRaw == null ? 0 : Number(progressoRaw);
  if (!Number.isFinite(progresso) || progresso < 0 || progresso > 100) invalid("O progresso deve estar entre 0 e 100.");
  const staffRaw = data.get("staffCount");
  const staffCount = staffRaw === "" || staffRaw == null ? 0 : Number(staffRaw);
  if (!Number.isFinite(staffCount) || staffCount < 0) invalid("Indique o n.º de funcionários ativos.");
  const estado = collectEstado(form);
  const selected = contacts.filter((contact) => checkedValues(form, "contactos").includes(contact.id));
  const director = selected.find((contact) => /director/i.test(contact.role || contact.funcao || "")) || selected[0] || null;
  const inicio = toIsoDate(data.get("inicioOperacional"));
  const previsional = toIsoDate(data.get("conclusaoPrevisional"));
  const efetiva = toIsoDate(estado.conclusaoEfetiva);
  const arranque = toIsoDate(data.get("arranque"));

  return {
    code: sigla,
    referencia: sigla,
    name: descricao,
    clientId: String(data.get("clientId") || "") || null,
    location: local,
    region: local,
    empreiteiro: String(data.get("empreiteiro") || "").trim() || null,
    subempreiteiro: String(data.get("subempreiteiro") || "").trim() || null,
    budgetTotal: valor,
    currency: "AOA",
    physicalProgressPct: progresso,
    activeStaffCount: Math.round(staffCount),
    lastAccidentDate: toIsoDate(data.get("lastAccident")),
    status: STATUS_MAP[estado.estado] || "ACTIVE",
    phaseLabel: estado.estado,
    startDate: inicio,
    dueDate: previsional,
    launchDate: arranque,
    actualEndDate: efetiva,
    pauses: estado.pausas.map((pausa) => ({ inicio: pausa.inicio, fim: pausa.fim })),
    contactIds: selected.map((contact) => contact.id),
    contact: selected.map((contact) => contact.name || contact.nome).join(", ") || null,
    directorObra: director?.name || director?.nome || null,
    directorPhone: director?.phone || director?.telefone || null,
    directorEmail: director?.email || null,
    projectType: tipos[0] || null,
    technicians: selected.map((contact) => ({
      id: contact.id,
      name: contact.name || contact.nome,
      role: contact.role || contact.funcao,
      phone: contact.phone || contact.telefone,
      email: contact.email,
    })),
    maoDeObraIndireta: {
      registo: {
        tipos,
        servicos,
        sigla,
        inicioOperacional: data.get("inicioOperacional") || "",
        arranque: data.get("arranque") || "",
        conclusaoPrevisional: data.get("conclusaoPrevisional") || "",
        conclusaoEfetiva: efetiva ? estado.conclusaoEfetiva : "",
        estado: estado.estado,
        pausas: estado.pausas,
        contactos: selected.map((contact) => ({
          id: contact.id,
          nome: contact.name || contact.nome,
          funcao: contact.role || contact.funcao,
          telefone: contact.phone || contact.telefone,
          email: contact.email,
        })),
      },
    },
  };
}

function readPhoto(file) {
  return new Promise((resolve, reject) => {
    if (!file) {
      resolve("");
      return;
    }
    if (!file.type.startsWith("image/")) {
      reject(new Error("A foto tem de ser uma imagem."));
      return;
    }
    if (file.size > 350 * 1024) {
      reject(new Error("A foto deve ter no máximo 350 KB."));
      return;
    }
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error("Não foi possível ler a foto."));
    reader.readAsDataURL(file);
  });
}

function checkMigration(kind) {
  const map = {
    contactos: { key: CONTACTS_KEY, endpoint: "/contacts/import" },
    setores: { key: SETORES_KEY, endpoint: "/sectors/import" },
    pessoal: { key: PESSOAL_KEY, endpoint: "/personnel/import" },
  };
  return map[kind];
}

async function handleMigration(mig, root) {
  const items = readStore(mig.key);
  if (!items.length) return false;

  const banner = document.createElement("div");
  banner.className = "registry-migration-banner";
  banner.style.cssText = "background: #fff3cd; color: #856404; padding: 1rem; border-radius: 4px; margin-bottom: 1rem; border: 1px solid #ffeeba;";
  banner.innerHTML = `
    <strong>Dados deste dispositivo ainda não importados!</strong>
    <p>Foram encontrados ${items.length} registos locais de ${mig.key.split('.').pop()} que precisam de ser migrados para a base de dados central.</p>
    <div style="margin-top: 0.5rem; display: flex; gap: 0.5rem;">
      <button type="button" id="btn-migrar" style="padding: 0.5rem 1rem; background: #0056b3; color: white; border: none; border-radius: 4px; cursor: pointer;">Importar para Servidor</button>
      <button type="button" id="btn-remover" style="padding: 0.5rem 1rem; background: #dc3545; color: white; border: none; border-radius: 4px; cursor: pointer;" hidden>Remover Cópia Local</button>
    </div>
    <div id="mig-status" style="margin-top: 0.5rem; font-size: 0.9em;"></div>
  `;
  root.insertBefore(banner, root.firstChild);

  let currentBatchId = null;

  banner.querySelector("#btn-migrar").addEventListener("click", async (e) => {
    e.target.disabled = true;
    const status = banner.querySelector("#mig-status");
    status.innerText = "A importar...";
    try {
      const res = await apiRequest(mig.endpoint, {
        method: "POST",
        body: { sourceKey: mig.key, items },
      });
      status.innerHTML = `<span style="color: green">Sucesso! ${res.created} criados, ${res.skipped} ignorados.</span>`;
      if (res.failed === 0 && (res.created + res.skipped === res.requested)) {
        currentBatchId = res.batchId;
        banner.querySelector("#btn-remover").hidden = false;
        e.target.hidden = true;
      } else {
        status.innerHTML += ` <span style="color: red">Atenção: ${res.failed} falharam. Não é seguro apagar a cópia local.</span>`;
      }
    } catch (err) {
      status.innerText = "Erro: " + apiMessage(err);
      e.target.disabled = false;
    }
  });

  banner.querySelector("#btn-remover").addEventListener("click", () => {
    if (confirm("Tem a certeza que deseja remover a cópia local deste dispositivo?")) {
      localStorage.setItem(mig.key + ".backup", JSON.stringify({ batchId: currentBatchId, items }));
      localStorage.removeItem(mig.key);
      banner.remove();
      toast("Cópia local removida com sucesso.", { type: "success" });
    }
  });

  return true;
}

const SUPPLIER_TYPES = { MATERIAL: "Material", SERVICO: "Serviço", TRANSPORTADOR: "Transportador" };
const CLIENT_STATUS = { ACTIVE: "Activo", AT_RISK: "Em risco", INACTIVE: "Inactivo" };
const CARD_TYPES = { PREPAGO: "Pré-pago", DEBITO: "Débito", CREDITO: "Crédito" };
const MOVEMENT_TYPES = { CREDITO: "Crédito", AJUSTE: "Ajuste", DEBITO: "Débito" };
const EQUIPMENT_KINDS = ["Equipamento", "Maquinaria", "Viatura", "Ferramenta"];

let registryListGen = 0;

function moneyLabel(value) {
  const amount = Number(value);
  if (!Number.isFinite(amount)) return "";
  return amount.toLocaleString("pt-PT", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function dateLabel(value) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value).slice(0, 10);
  return date.toLocaleDateString("pt-PT");
}

function equipmentKind(item) {
  const head = String(item?.description || "").split(" · ")[0];
  if (EQUIPMENT_KINDS.includes(head)) return head;
  return item?.category === "TOOL" ? "Ferramenta" : "Equipamento";
}

async function loadItems(path) {
  const data = await apiRequest(path);
  return data?.items || [];
}

async function loadPaged(path, pageSize) {
  const items = [];
  let page = 1;
  let total = Infinity;
  while (items.length < total && page <= 30) {
    const joiner = path.includes("?") ? "&" : "?";
    const data = await apiRequest(`${path}${joiner}page=${page}&pageSize=${pageSize}`);
    const batch = data?.items || [];
    total = Number.isFinite(Number(data?.total)) ? Number(data.total) : items.length + batch.length;
    items.push(...batch);
    if (!batch.length || items.length >= total) break;
    page += 1;
  }
  return items;
}

function paintExistingList(spec) {
  const root = document.getElementById("registryRoot");
  if (!root) return;
  root.querySelector("[data-existing-list]")?.remove();
  root.insertAdjacentHTML("beforeend", existingListHtml(spec));
}

function showRegistered({ title, columns, empty, load }) {
  const gen = registryListGen;
  paintExistingList({ title, columns, rows: [], empty: "A carregar...", loading: true });
  Promise.resolve()
    .then(load)
    .then((result) => {
      if (gen !== registryListGen) return;
      const rows = Array.isArray(result) ? result : result.rows;
      paintExistingList({ title, columns, rows, empty, actions: Array.isArray(result) ? null : result.actions });
    })
    .catch((error) => {
      if (gen !== registryListGen) return;
      paintExistingList({ title, columns, rows: [], empty, error: apiMessage(error) });
    });
}

function mount(kind, html, onSubmit) {
  const root = document.getElementById("registryRoot");
  if (!root) return;
  registryListGen += 1;
  root.innerHTML = html;

  const mig = checkMigration(kind);
  if (mig) handleMigration(mig, root);

  const form = root.querySelector("form");
  form?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const button = form.querySelector("[type=submit]");
    if (button) button.disabled = true;
    try {
      await onSubmit(form);
      toast("Registo guardado.", { type: "success" });
      renderKind(kind);
    } catch (error) {
      toast(apiMessage(error), { type: "error" });
      if (button) button.disabled = false;
    }
  });
  return form;
}

async function renderContactos() {
  await initPermissionLayer();
  const canSave = can("cadastros", "create") || can("cadastros", "manage");
  const funcoes = FUNCOES.map((funcao) => `<option value="${esc(funcao)}"></option>`).join("");
  mount("contactos", rfFicha({
    title: "Criar Contacto",
    lead: "Registe as pessoas que podem ser associadas a uma obra, incluindo a área financeira.",
    submitLabel: "Guardar contacto",
    canSave,
    denied: "Sem permissão para guardar contactos.",
    cards: rfCard("Identificação", `<div class="rf-grid">
      ${rfField("Nome *", textInput("nome", { required: true, placeholder: "Euclides Cabenda" }), "span-2")}
      ${rfField("Função *", `${textInput("funcao", { required: true, placeholder: "Director de Obra", list: "funcoes-list" })}<datalist id="funcoes-list">${funcoes}</datalist>`)}
      ${rfField("Telefone *", textInput("telefone", { required: true, placeholder: "+244" }))}
      ${rfField("Email", textInput("email", { type: "email", placeholder: "nome@empresa.com" }))}
      ${rfField("Foto", `${textInput("foto", { type: "file", accept: "image/*" })}<span class="rf-hint">Opcional. Imagem do contacto.</span>`)}
    </div>`),
  }), async (form) => {
    if (!can("cadastros", "create") && !can("cadastros", "manage")) {
      invalid("Sem permissão para guardar contactos.");
    }
    const data = new FormData(form);
    const nome = String(data.get("nome") || "").trim();
    const funcao = String(data.get("funcao") || "").trim();
    if (nome.length < 2 || funcao.length < 2) invalid("Indique o nome e a função.");

    const res = await apiRequest("/contacts", {
      method: "POST",
      body: {
        name: nome,
        role: funcao,
        phone: String(data.get("telefone") || "").trim() || null,
        email: String(data.get("email") || "").trim() || null,
      }
    });

    const file = data.get("foto");
    if (file instanceof File && file.size) {
      const fd = new FormData();
      fd.append("photo", file);
      await apiUpload(`/contacts/${res.id}/photo`, fd);
    }
  });
  const canEdit = can("cadastros", "edit") || can("cadastros", "manage");
  const canDelete = can("cadastros", "delete") || can("cadastros", "manage");
  let contactItems = [];
  const reloadContacts = () => showRegistered({
    title: "Contactos registados",
    columns: ["Nome", "Função", "Telefone", "Email"],
    empty: "Ainda não há contactos registados.",
    load: async () => {
      contactItems = await loadPaged("/contacts", 200);
      return {
        rows: contactItems.map((item) => [item.isUser ? `${item.name} (utilizador)` : item.name, item.role, item.phone, item.email]),
        // contactos de utilizadores são geridos em Gestão → sem acções
        actions: contactItems.map((item) => item.isUser ? "" : [
          canEdit ? `<button type="button" class="reg-row-action" data-contact-edit="${esc(item.id)}" title="Editar" aria-label="Editar"><span class="material-symbols-outlined">edit</span></button>` : "",
          canDelete ? `<button type="button" class="reg-row-action" data-contact-delete="${esc(item.id)}" title="Eliminar" aria-label="Eliminar"><span class="material-symbols-outlined">delete</span></button>` : "",
        ].join("")),
      };
    },
  });
  reloadContacts();

  const root = document.getElementById("registryRoot");
  root?.addEventListener("click", async (event) => {
    const editBtn = event.target.closest("[data-contact-edit]");
    const delBtn = event.target.closest("[data-contact-delete]");
    if (!editBtn && !delBtn) return;
    const id = (editBtn || delBtn).getAttribute(editBtn ? "data-contact-edit" : "data-contact-delete");
    const item = contactItems.find((c) => c.id === id);
    if (!item || item.isUser) return;

    if (delBtn) {
      if (!confirm(`Eliminar o contacto "${item.name}"? Deixa de aparecer na lista e nas novas obras.`)) return;
      try {
        await apiRequest(`/contacts/${id}`, { method: "DELETE" });
        toast("Contacto eliminado.", { type: "success" });
        reloadContacts();
      } catch (error) {
        toast(apiMessage(error), { type: "error" });
      }
      return;
    }

    openModal({
      title: "Editar contacto",
      primaryLabel: "Guardar",
      contentHtml: `<form class="rf-grid" onsubmit="return false">
        ${rfField("Nome *", textInput("nome", { required: true, value: item.name }), "span-2")}
        ${rfField("Função *", textInput("funcao", { required: true, value: item.role }))}
        ${rfField("Telefone", textInput("telefone", { value: item.phone || "" }))}
        ${rfField("Email", textInput("email", { type: "email", value: item.email || "" }), "span-2")}
        ${rfField("Nova foto", `${textInput("foto", { type: "file", accept: "image/*" })}<span class="rf-hint">Deixe vazio para manter a foto actual.</span>`, "span-2")}
      </form>`,
      onPrimary: async ({ btn, close, body }) => {
        const val = (name) => String(body.querySelector(`[name="${name}"]`)?.value || "").trim();
        if (val("nome").length < 2 || val("funcao").length < 2) {
          toast("Indique o nome e a função.", { type: "error" });
          return;
        }
        btn.disabled = true;
        try {
          await apiRequest(`/contacts/${id}`, {
            method: "PATCH",
            body: { name: val("nome"), role: val("funcao"), phone: val("telefone") || null, email: val("email") || null },
          });
          const file = body.querySelector('[name="foto"]')?.files?.[0];
          if (file) {
            const fd = new FormData();
            fd.append("photo", file);
            await apiUpload(`/contacts/${id}/photo`, fd);
          }
          toast("Contacto actualizado.", { type: "success" });
          close();
          reloadContacts();
        } catch (error) {
          toast(apiMessage(error), { type: "error" });
          btn.disabled = false;
        }
      },
    });
  });
}

const PESSOAL_PAGE_SIZE = 12;
const PESSOAL_TIPOS = [
  { value: "INTERNO", label: "Interno" },
  { value: "SUBCONTRATADO", label: "Subcontratado" },
];

function pessoalTipoLabel(type) {
  const raw = String(type || "").trim();
  const found = PESSOAL_TIPOS.find((tipo) => tipo.value === raw || tipo.label === raw);
  return found?.label || raw;
}

function mapPessoalTipo(type) {
  const raw = String(type || "").trim();
  const found = PESSOAL_TIPOS.find((tipo) => tipo.value === raw || tipo.label === raw);
  if (found) return found.value;
  const upper = raw.toUpperCase();
  return PESSOAL_TIPOS.some((tipo) => tipo.value === upper) ? upper : "INTERNO";
}

function pessoalView() {
  if (!renderPessoal.view) {
    renderPessoal.view = { q: "", tipo: "", page: 1, mode: "list", editId: null, obras: null };
  }
  return renderPessoal.view;
}

function pessoalObrasLabel(item) {
  const names = (item.projects || [])
    .map((obra) => obra.name || obra.code)
    .filter(Boolean);
  if (names.length) return names.join(", ");
  return item.project?.name || item.obraNome || "";
}

/** Célula da tabela: com mais de uma obra mostra só "N obras" (lista completa no tooltip). */
function pessoalObrasCellHtml(item) {
  const names = (item.projects || []).map((obra) => obra.name || obra.code).filter(Boolean);
  if (names.length > 1) {
    return `<span title="${esc(names.join("\n"))}">${names.length} obras</span>`;
  }
  return esc(pessoalObrasLabel(item));
}

function personnelProjectIdsFromItem(item) {
  if (!item) return [];
  if (Array.isArray(item.projectIds) && item.projectIds.length) {
    return [...new Set(item.projectIds.map((id) => String(id || "").trim()).filter(Boolean))];
  }
  if (Array.isArray(item.projects) && item.projects.length) {
    return [...new Set(item.projects.map((obra) => String(obra.id || "").trim()).filter(Boolean))];
  }
  const one = item.projectId || item.obraId;
  return one ? [String(one)] : [];
}

function pessoalBlob(item) {
  return [item.nome, item.apelido, item.email, item.telefone, item.funcao, item.idFuncionario, item.obraNome, pessoalObrasLabel(item), item.categoria]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
}

function renderPessoal() {
  const root = document.getElementById("registryRoot");
  if (!root) return;
  const view = pessoalView();

  const draw = () => {
    if (view.mode === "form") drawForm();
    else drawList();
  };

  const drawList = async () => {
    let items = [];
    try {
      const res = await apiRequest("/personnel?pageSize=200");
      items = res.items || [];
    } catch (error) {
      root.innerHTML = `<p class="registry-note">Não foi possível carregar o pessoal. ${esc(apiMessage(error))}</p>`;
      return;
    }
    view.loadedItems = items;
    const q = view.q.trim().toLowerCase();
    const filtered = items.filter((item) => {
      if (view.tipo && (item.type || item.tipo) !== view.tipo) return false;
      if (!q) return true;
      return pessoalBlob(item).includes(q);
    });
    const pages = Math.max(1, Math.ceil(filtered.length / PESSOAL_PAGE_SIZE));
    if (view.page > pages) view.page = pages;
    const start = (view.page - 1) * PESSOAL_PAGE_SIZE;
      const rows = filtered.slice(start, start + PESSOAL_PAGE_SIZE);
      const body = rows.length
        ? rows.map((item, index) => `<tr>
            <td>${String(start + index + 1).padStart(2, "0")}</td>
            <td>${esc(item.firstName || item.nome || "")}${item.isUser ? ` <small class="pessoal-user-tag">(utilizador)</small>` : ""}</td>
            <td>${esc(item.lastName || item.apelido || "")}</td>
            <td>${esc(pessoalTipoLabel(item.type || item.tipo || ""))}</td>
            <td>${esc(item.employeeCode || item.idFuncionario || "")}</td>
            <td>${esc(item.phone || item.telefone || "")}</td>
            <td>${esc(item.role || item.funcao || "")}</td>
            <td class="pessoal-obras-cell">${pessoalObrasCellHtml(item)}</td>
            <td><button type="button" class="pessoal-more" data-open="${esc(item.id)}">${item.isUser ? "Ver" : "Ver mais"}</button></td>
          </tr>`).join("")
      : `<tr><td class="pessoal-empty" colspan="9">Ainda não há funcionários registados.</td></tr>`;
    const pageButtons = Array.from({ length: pages }, (_, index) => {
      const page = index + 1;
      return `<button type="button" data-page="${page}" ${page === view.page ? 'aria-current="page"' : ""}>${page}</button>`;
    }).join("");

    root.innerHTML = `
      <header class="pessoal-head">
        <div>
          <h1 class="text-3xl md:text-4xl font-bold text-slate-900 tracking-tight leading-none mb-3">Todo o Pessoal</h1>
          <p class="text-slate-500 font-medium max-w-3xl text-sm">Pesquisar e registar novo funcionário</p>
        </div>
      </header>
      <section class="pessoal-toolbar">
        <label class="pessoal-field">Pesquisar funcionário
          <input id="pessoalSearch" type="search" value="${esc(view.q)}" placeholder="Introduzir termo de pesquisa" />
        </label>
        <p class="pessoal-count"><strong>${items.length}</strong><span>Total de funcionários</span></p>
        <label class="pessoal-field">Filtrar pessoal
          <select id="pessoalTipo">
            <option value="">Todo o pessoal</option>
            ${PESSOAL_TIPOS.map((tipo) => `<option value="${esc(tipo.value)}" ${view.tipo === tipo.value ? "selected" : ""}>${esc(tipo.label)}</option>`).join("")}
          </select>
        </label>
        <button type="button" class="pessoal-register" id="pessoalCreate">Registar Funcionário</button>
      </section>
      <section class="pessoal-table-card">
        <div class="pessoal-table-head">
          <h2>Todo o Pessoal</h2>
          <p class="pessoal-page-size">A mostrar <b>${PESSOAL_PAGE_SIZE}</b> por página</p>
        </div>
        <div class="pessoal-table-wrap">
          <table class="pessoal-table">
            <thead>
              <tr>
                <th>N.º</th><th>Nome</th><th>Apelido</th><th>Tipo</th><th>ID Func.</th><th>Telefone</th><th>Função</th><th>Obra Alocada</th><th>Ação</th>
              </tr>
            </thead>
            <tbody>${body}</tbody>
          </table>
        </div>
        <nav class="pessoal-pages" aria-label="Páginas">${pageButtons}</nav>
      </section>`;

    const mig = checkMigration("pessoal");
    if (mig) handleMigration(mig, root);

    root.querySelector("#pessoalSearch")?.addEventListener("input", (event) => {
      view.q = event.target.value;
      view.page = 1;
      drawList();
      root.querySelector("#pessoalSearch")?.focus();
    });
    root.querySelector("#pessoalTipo")?.addEventListener("change", (event) => {
      view.tipo = event.target.value;
      view.page = 1;
      drawList();
    });
    root.querySelector("#pessoalCreate")?.addEventListener("click", () => {
      view.mode = "form";
      view.editId = null;
      draw();
    });
    root.querySelectorAll("[data-open]").forEach((button) => {
      button.addEventListener("click", () => {
        view.mode = "form";
        view.editId = button.getAttribute("data-open");
        draw();
      });
    });
    root.querySelectorAll("[data-page]").forEach((button) => {
      button.addEventListener("click", () => {
        view.page = Number(button.getAttribute("data-page")) || 1;
        drawList();
      });
    });
  };

  const drawForm = async () => {
    if (!view.obras) {
      try {
        const data = await apiRequest("/projects?pageSize=200");
        view.obras = Array.isArray(data?.items) ? data.items : [];
      } catch {
        view.obras = [];
      }
    }
    let current = view.editId
      ? view.loadedItems?.find((item) => item.id === view.editId) || null
      : null;
    if (view.editId) {
      try {
        current = await apiRequest(`/personnel/${view.editId}`);
      } catch {
        /* mantém o item da listagem se o GET falhar */
      }
    }
    view.formProjectIds = personnelProjectIdsFromItem(current);
    const selectedTipo = mapPessoalTipo(current?.type || current?.tipo || "INTERNO");
    const funcoes = FUNCOES.map((funcao) => `<option value="${esc(funcao)}" ${current?.role === funcao || current?.funcao === funcao ? "selected" : ""}></option>`).join("");
    const foto = current?.photoUrl || current?.foto
      ? `<img src="${esc(getAssetUrl(current.photoUrl) || current.foto)}" alt="">`
      : `<span class="material-symbols-outlined" aria-hidden="true">photo_camera</span>`;

    const obraOptions = (selectedId = "", excludeIds = []) => view.obras
      .filter((obra) => !excludeIds.includes(obra.id) || obra.id === selectedId)
      .map((obra) => `<option value="${esc(obra.id)}" ${selectedId === obra.id ? "selected" : ""}>${esc(obra.name || obra.code || "Obra")}</option>`)
      .join("");

    const isInternoTipo = (tipo) => mapPessoalTipo(tipo || "INTERNO") !== "SUBCONTRATADO";

    const obrasFieldHtml = () => {
      const tipo = root.querySelector('[name="tipo"]')?.value || selectedTipo;
      if (!isInternoTipo(tipo)) {
        const selected = view.formProjectIds[0] || "";
        return `<label class="pessoal-obra-single">Obra Alocada
            <select name="obraId">
              <option value="">Seleccionar obra</option>
              ${obraOptions(selected)}
            </select>
          </label>`;
      }
      const assigned = view.formProjectIds
        .map((id) => (view.obras || []).find((obra) => obra.id === id))
        .filter(Boolean);
      const exclude = view.formProjectIds;
      const chips = assigned.length
        ? assigned.map((obra) => `<li>
              <span>${esc(obra.name || obra.code || "Obra")}</span>
              <button type="button" class="pessoal-obra-remove" data-remove-obra="${esc(obra.id)}">Remover</button>
            </li>`).join("")
        : `<li class="pessoal-obra-empty">Nenhuma obra alocada</li>`;
      return `<div class="pessoal-obras">
            <span class="pessoal-obras-label">Obras alocadas</span>
            <ul class="pessoal-obra-list">${chips}</ul>
            <div class="pessoal-obra-add">
              <select id="pessoalObraPick">
                <option value="">Seleccionar obra</option>
                ${obraOptions("", exclude)}
              </select>
              <button type="button" class="pessoal-obra-add-btn" id="pessoalObraAdd">Adicionar obra</button>
            </div>
          </div>`;
    };

    const bindObrasField = () => {
      const wrap = root.querySelector("#pessoalObrasField");
      if (!wrap) return;
      wrap.querySelector("#pessoalObraAdd")?.addEventListener("click", () => {
        const pick = wrap.querySelector("#pessoalObraPick");
        const id = String(pick?.value || "");
        if (!id) {
          toast("Seleccione uma obra para adicionar.", { type: "error" });
          return;
        }
        if (!view.formProjectIds.includes(id)) view.formProjectIds.push(id);
        paintObrasField();
      });
      wrap.querySelectorAll("[data-remove-obra]").forEach((button) => {
        button.addEventListener("click", () => {
          const id = button.getAttribute("data-remove-obra");
          view.formProjectIds = view.formProjectIds.filter((item) => item !== id);
          paintObrasField();
        });
      });
      wrap.querySelector('[name="obraId"]')?.addEventListener("change", (event) => {
        const id = String(event.target.value || "");
        view.formProjectIds = id ? [id] : [];
      });
    };

    const paintObrasField = () => {
      const wrap = root.querySelector("#pessoalObrasField");
      if (!wrap) return;
      wrap.innerHTML = obrasFieldHtml();
      bindObrasField();
    };

    root.innerHTML = `
      <header class="pessoal-head">
        <span class="material-symbols-outlined" aria-hidden="true">groups</span>
        <div>
          <h1>${current ? "Editar Funcionário" : "Novo Funcionário"}</h1>
          <p>${current ? "Actualizar ficha do funcionário" : "Registar ficha de novo funcionário"}</p>
        </div>
        <button type="button" class="pessoal-back" id="pessoalBack"><span class="material-symbols-outlined" aria-hidden="true">chevron_left</span> Voltar</button>
      </header>
      <form class="pessoal-form-card" id="pessoalForm" novalidate>
        <h2>${current ? "Editar Funcionário" : "Registar Novo Funcionário"}</h2>
        <label class="pessoal-photo">
          ${foto}
          <span>Carregar foto</span>
          <small>JPG, JPEG e PNG<br>Máximo 2MB</small>
          <input name="foto" type="file" accept="image/jpeg,image/png" />
        </label>
        <div class="pessoal-grid">
          <label>Nome <input name="nome" required value="${esc(current?.firstName || current?.nome || "")}" placeholder="Introduzir nome" /></label>
          <label>Apelido <input name="apelido" value="${esc(current?.lastName || current?.apelido || "")}" placeholder="Introduzir apelido" /></label>
          <label>Email <input name="email" type="email" value="${esc(current?.email || "")}" placeholder="Introduzir email" /></label>
          <label>Telefone <input name="telefone" value="${esc(current?.phone || current?.telefone || "")}" placeholder="Introduzir telefone" /></label>
          <label>Tipo de Funcionário
            <select name="tipo">
              <option value="">Seleccionar tipo</option>
              ${PESSOAL_TIPOS.map((tipo) => `<option value="${esc(tipo.value)}" ${selectedTipo === tipo.value ? "selected" : ""}>${esc(tipo.label)}</option>`).join("")}
            </select>
          </label>
          <label>Função
            <input name="funcao" required list="funcoes-pessoal" value="${esc(current?.role || current?.funcao || "")}" placeholder="Seleccionar função" />
            <datalist id="funcoes-pessoal">${funcoes}</datalist>
          </label>
          <div id="pessoalObrasField"></div>
          <label>ID Funcionário <input name="idFuncionario" value="${esc(current?.employeeCode || current?.idFuncionario || "")}" placeholder="ID Funcionário" /></label>
          <label>Categoria Profissional <input name="categoria" value="${esc(current?.category || current?.categoria || "")}" placeholder="Introduzir categoria" /></label>
          <button class="pessoal-submit" type="submit">${current ? "Guardar" : "Registar Funcionário"}</button>
        </div>
      </form>`;

    paintObrasField();

    // Pessoal que vem de um utilizador: só leitura (gere-se em Gestão de utilizadores).
    if (current?.isUser) {
      const form = root.querySelector("#pessoalForm");
      form?.querySelectorAll("input, select, button").forEach((el) => { el.disabled = true; });
      form?.querySelector(".pessoal-submit")?.remove();
      form?.insertAdjacentHTML("afterbegin", `<p class="registry-note">Este funcionário é um utilizador do sistema. Os dados e as obras são geridos em <a href="/Users">Gestão de utilizadores</a>.</p>`);
    }

    root.querySelector("#pessoalBack")?.addEventListener("click", () => {
      view.mode = "list";
      view.editId = null;
      draw();
    });
    root.querySelector('[name="tipo"]')?.addEventListener("change", (event) => {
      if (!isInternoTipo(event.target.value) && view.formProjectIds.length > 1) {
        view.formProjectIds = view.formProjectIds.slice(0, 1);
      }
      paintObrasField();
    });
    const photoInput = root.querySelector('input[name="foto"]');
    photoInput?.addEventListener("change", () => {
      const file = photoInput.files?.[0];
      if (!file) return;
      const preview = root.querySelector(".pessoal-photo img, .pessoal-photo .material-symbols-outlined");
      const url = URL.createObjectURL(file);
      const img = document.createElement("img");
      img.src = url;
      img.alt = "";
      preview?.replaceWith(img);
    });
    root.querySelector("#pessoalForm")?.addEventListener("submit", async (event) => {
      event.preventDefault();
      const form = event.currentTarget;
      const button = form.querySelector("[type=submit]");
      if (button) button.disabled = true;
      try {
        const data = new FormData(form);
        const nome = String(data.get("nome") || "").trim();
        const funcao = String(data.get("funcao") || "").trim();
        if (nome.length < 2 || funcao.length < 2) invalid("Indique o nome e a função.");
        const file = data.get("foto");
        if (file instanceof File && file.size > 2 * 1024 * 1024) invalid("A foto deve ter no máximo 2MB.");
        const tipo = mapPessoalTipo(data.get("tipo") || "INTERNO");
        const projectIds = tipo === "SUBCONTRATADO"
          ? [String(data.get("obraId") || "")].filter(Boolean)
          : [...(view.formProjectIds || [])];
        const res = await apiRequest(current?.id ? `/personnel/${current.id}` : "/personnel", {
          method: current?.id ? "PATCH" : "POST",
          body: {
            firstName: nome,
            lastName: String(data.get("apelido") || "").trim() || null,
            email: String(data.get("email") || "").trim() || null,
            phone: String(data.get("telefone") || "").trim() || null,
            type: tipo,
            role: funcao,
            projectId: projectIds[0] || null,
            projectIds,
            employeeCode: String(data.get("idFuncionario") || "").trim() || null,
            category: String(data.get("categoria") || "").trim() || null,
          }
        });

        if (file instanceof File && file.size) {
          const fd = new FormData();
          fd.append("photo", file);
          await apiUpload(`/personnel/${res.id}/photo`, fd);
        }

        toast(current ? "Funcionário actualizado." : "Registo guardado.", { type: "success" });
        view.mode = "list";
        view.editId = null;
        draw();
      } catch (error) {
        toast(apiMessage(error), { type: "error" });
        if (button) button.disabled = false;
      }
    });
  };

  draw();
}

const PONTO_PAGE_SIZE = 16;
const PONTO_TIPOS_HORA = ["Horas Normais", "Horas Extra"];

function pontoView() {
  if (!renderFolhaPonto.view) {
    renderFolhaPonto.view = { q: "", obraId: "", page: 1, mode: "list", editId: null, pessoas: null, obras: null, lines: null };
  }
  return renderFolhaPonto.view;
}

function formatMoney(value) {
  if (value == null || !Number.isFinite(Number(value))) return "—";
  return Number(value).toLocaleString("pt-PT", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function formatPtDate(value) {
  if (!value) return "—";
  const date = new Date(`${String(value).slice(0, 10)}T00:00:00`);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleDateString("pt-PT");
}

function employeeLabel(item) {
  return [item.firstName || item.nome, item.lastName || item.apelido].filter(Boolean).join(" ").trim() || "Funcionário";
}

function emptyPontoLine(projectId = "") {
  return {
    tipoHora: "Horas Normais",
    descricao: "Normal",
    qtd: "1",
    valorHora: "",
    periodo: "",
    dataInicio: "",
    dataFim: "",
    projectId,
  };
}

function lineTotal(line) {
  const qtd = parseMoney(line.qtd);
  const rate = parseMoney(line.valorHora);
  if (qtd == null || rate == null) return null;
  return qtd * rate;
}

function renderFolhaPonto() {
  const root = document.getElementById("registryRoot");
  if (!root) return;
  const view = pontoView();

  const draw = () => {
    if (view.mode === "form") drawForm();
    else drawList();
  };

  const drawList = async () => {
    if (!view.pessoas) {
      try {
        const res = await apiRequest("/personnel?pageSize=200");
        view.pessoas = res.items || [];
      } catch {
        view.pessoas = [];
      }
    }
    if (!view.obras) {
      try {
        const data = await apiRequest("/projects?pageSize=200");
        view.obras = Array.isArray(data?.items) ? data.items : [];
      } catch {
        view.obras = [];
      }
    }
    const items = readStore(PONTO_KEY);
    const q = view.q.trim().toLowerCase();
    const filtered = items.filter((item) => {
      if (view.obraId && item.projectId !== view.obraId) return false;
      if (!q) return true;
      return [item.employeeName, item.projectName, item.tipoCusto, item.date]
        .filter(Boolean)
        .join(" ")
        .toLowerCase()
        .includes(q);
    });
    const pages = Math.max(1, Math.ceil(filtered.length / PONTO_PAGE_SIZE));
    if (view.page > pages) view.page = pages;
    const start = (view.page - 1) * PONTO_PAGE_SIZE;
    const rows = filtered.slice(start, start + PONTO_PAGE_SIZE);
    const body = rows.length
      ? rows.map((item, index) => `<tr>
          <td>${String(start + index + 1).padStart(2, "0")}</td>
          <td>${esc(item.employeeName || "")}${item.tipoCusto ? ` — ${esc(item.tipoCusto)}` : ""}</td>
          <td>${esc(formatPtDate(item.date))}</td>
          <td>${esc(item.projectName || "")}</td>
          <td>${esc(item.tipoCusto || "")}</td>
          <td><button type="button" class="pessoal-more" data-open="${esc(item.id)}">Ver mais</button></td>
        </tr>`).join("")
      : `<tr><td class="pessoal-empty" colspan="6">Ainda não há registos de ponto.</td></tr>`;
    const pageButtons = Array.from({ length: pages }, (_, index) => {
      const page = index + 1;
      return `<button type="button" data-page="${page}" ${page === view.page ? 'aria-current="page"' : ""}>${page}</button>`;
    }).join("");
    const obras = (view.obras || []).map((obra) =>
      `<option value="${esc(obra.id)}" ${view.obraId === obra.id ? "selected" : ""}>${esc(obra.name || obra.code || "Obra")}</option>`
    ).join("");

    root.innerHTML = `
      <header class="pessoal-head">
        
        <div>
          <h1 class="text-3xl md:text-4xl font-bold text-slate-900 tracking-tight leading-none mb-3">Todos os Registos de Ponto</h1>
          <p class="text-slate-500 font-medium max-w-3xl text-sm">Consultar e registar horas de pessoal</p>
        </div>
      </header>
      <section class="pessoal-toolbar">
        <p class="pessoal-count"><strong>${items.length}</strong><span>Total de registos</span></p>
        <label class="pessoal-field">Filtrar por obra
          <select id="pontoObra">
            <option value="">Todas as obras</option>
            ${obras}
          </select>
        </label>
        <label class="pessoal-field">Pesquisar
          <input id="pontoSearch" type="search" value="${esc(view.q)}" placeholder="Funcionário ou tipo" />
        </label>
        <button type="button" class="pessoal-register" id="pontoCreate">Registar Horas</button>
      </section>
      <section class="pessoal-table-card">
        <div class="pessoal-table-head">
          <h2>Todos os Registos de Ponto</h2>
          <p class="pessoal-page-size">A mostrar <b>${PONTO_PAGE_SIZE}</b> por página</p>
        </div>
        <div class="pessoal-table-wrap">
          <table class="pessoal-table">
            <thead>
              <tr>
                <th>N.º</th><th>Funcionário</th><th>Data</th><th>Obra</th><th>Tipo Custo</th><th>Ação</th>
              </tr>
            </thead>
            <tbody>${body}</tbody>
          </table>
        </div>
        <nav class="pessoal-pages" aria-label="Páginas">${pageButtons}</nav>
      </section>`;

    root.querySelector("#pontoSearch")?.addEventListener("input", (event) => {
      view.q = event.target.value;
      view.page = 1;
      drawList();
      root.querySelector("#pontoSearch")?.focus();
    });
    root.querySelector("#pontoObra")?.addEventListener("change", (event) => {
      view.obraId = event.target.value;
      view.page = 1;
      drawList();
    });
    root.querySelector("#pontoCreate")?.addEventListener("click", () => {
      view.mode = "form";
      view.editId = null;
      view.personnelId = "";
      view.lines = [emptyPontoLine()];
      draw();
    });
    root.querySelectorAll("[data-open]").forEach((button) => {
      button.addEventListener("click", () => {
        view.mode = "form";
        view.editId = button.getAttribute("data-open");
        view.personnelId = "";
        view.lines = null;
        draw();
      });
    });
    root.querySelectorAll("[data-page]").forEach((button) => {
      button.addEventListener("click", () => {
        view.page = Number(button.getAttribute("data-page")) || 1;
        drawList();
      });
    });
  };

  const collectLines = (form) => [...form.querySelectorAll("[data-ponto-line]")].map((row) => ({
    tipoHora: String(row.querySelector('[name="tipoHora"]')?.value || ""),
    descricao: String(row.querySelector('[name="descricao"]')?.value || "").trim(),
    qtd: String(row.querySelector('[name="qtd"]')?.value || "").trim(),
    valorHora: String(row.querySelector('[name="valorHora"]')?.value || "").trim(),
    periodo: String(row.querySelector('[name="periodo"]')?.value || "").trim(),
    dataInicio: String(row.querySelector('[name="dataInicio"]')?.value || ""),
    dataFim: String(row.querySelector('[name="dataFim"]')?.value || ""),
    projectId: String(row.querySelector('[name="lineObra"]')?.value || ""),
  }));

  const drawForm = async () => {
    if (!view.pessoas) {
      try {
        const res = await apiRequest("/personnel?pageSize=200");
        view.pessoas = res.items || [];
      } catch {
        view.pessoas = [];
      }
    }
    if (!view.obras) {
      try {
        const data = await apiRequest("/projects?pageSize=200");
        view.obras = Array.isArray(data?.items) ? data.items : [];
      } catch {
        view.obras = [];
      }
    }
    const current = view.editId
      ? readStore(PONTO_KEY).find((item) => item.id === view.editId) || null
      : null;
    if (!view.lines) {
      view.lines = current?.lines?.length
        ? current.lines.map((line) => ({ ...emptyPontoLine(), ...line }))
        : [emptyPontoLine(current?.projectId || "")];
    }
    const selectedPersonnelId = view.personnelId || current?.personnelId || "";
    const pessoas = (view.pessoas || []).map((pessoa) => {
      const selected = selectedPersonnelId === pessoa.id;
      return `<option value="${esc(pessoa.id)}" ${selected ? "selected" : ""}>${esc(employeeLabel(pessoa))}</option>`;
    }).join("");
    const obraOptions = (selectedId) => (view.obras || []).map((obra) =>
      `<option value="${esc(obra.id)}" ${selectedId === obra.id ? "selected" : ""}>${esc(obra.name || obra.code || "Obra")}</option>`
    ).join("");
    const selectedPerson = (view.pessoas || []).find((pessoa) => pessoa.id === selectedPersonnelId) || null;
    const lineRows = view.lines.map((line, index) => {
      const total = lineTotal(line);
      return `<tr data-ponto-line>
        <td class="ponto-num">${String(index + 1).padStart(2, "0")}</td>
        <td><select name="tipoHora">${PONTO_TIPOS_HORA.map((tipo) =>
          `<option value="${esc(tipo)}" ${line.tipoHora === tipo ? "selected" : ""}>${esc(tipo)}</option>`).join("")}</select></td>
        <td><input name="descricao" value="${esc(line.descricao || "")}" placeholder="Normal" /></td>
        <td><input name="qtd" inputmode="decimal" value="${esc(line.qtd || "")}" /></td>
        <td><input name="valorHora" inputmode="decimal" value="${esc(line.valorHora || "")}" placeholder="0,00" /></td>
        <td>${esc(formatMoney(total))}</td>
        <td><input name="periodo" value="${esc(line.periodo || "")}" placeholder="—" /></td>
        <td><input name="dataInicio" type="date" value="${esc(line.dataInicio || "")}" /></td>
        <td><input name="dataFim" type="date" value="${esc(line.dataFim || "")}" /></td>
        <td><select name="lineObra"><option value="">Obra</option>${obraOptions(line.projectId)}</select></td>
        <td>${esc(formatMoney(total))}</td>
        <td>${esc(formatMoney(total))}</td>
      </tr>`;
    }).join("");
    const grand = view.lines.reduce((sum, line) => sum + (lineTotal(line) || 0), 0);

    root.innerHTML = `
      <header class="pessoal-head">
        <span class="material-symbols-outlined" aria-hidden="true">schedule</span>
        <div>
          <h1>Folha de Ponto</h1>
          <p>${current ? "Actualizar registo de horas" : "Registar horas do funcionário"}</p>
        </div>
      </header>
      <button type="button" class="pessoal-back" id="pontoBack"><span class="material-symbols-outlined" aria-hidden="true">chevron_left</span> Voltar</button>
      <form class="ponto-form-card" id="pontoForm" novalidate>
        <h2>Folha de Ponto</h2>
        <div class="ponto-employee">
          <label>Funcionário
            <select name="personnelId" required>
              <option value="">Seleccionar funcionário</option>
              ${pessoas}
            </select>
          </label>
        </div>
        <div class="ponto-lines-wrap">
          <table class="ponto-lines">
            <thead>
              <tr>
                <th>N.º</th><th>Tipo Hora</th><th>Descrição</th><th>QTD</th><th>Valor/Hora</th>
                <th>Total </th><th>Período</th><th>Data Início</th><th>Data Fim</th>
                <th>Obra</th><th>Custo Total</th><th>Valor Líquido</th>
              </tr>
            </thead>
            <tbody>${lineRows}</tbody>
          </table>
        </div>
        <button type="button" class="ponto-add-line" id="pontoAddLine">
          <span class="material-symbols-outlined" aria-hidden="true">add</span>
          Adicionar linha
        </button>
        <p class="ponto-extenso">Valor total por extenso:<span>${esc(formatMoney(grand))}</span></p>
        <div class="ponto-meta">
          <h3>Dados do Funcionário</h3>
          <label>Função <input readonly value="${esc(selectedPerson?.role || selectedPerson?.funcao || current?.role || "")}" /></label>
          <label>Tipo <input readonly value="${esc(selectedPerson?.type || selectedPerson?.tipo || current?.type || "")}" /></label>
          <label>Categoria <input readonly value="${esc(selectedPerson?.category || selectedPerson?.categoria || current?.category || "")}" /></label>
        </div>
        <div class="ponto-actions">
          <button class="pessoal-submit" type="submit">${current ? "Guardar" : "Registar Horas"}</button>
        </div>
      </form>`;

    const syncLines = () => {
      const form = root.querySelector("#pontoForm");
      if (form) view.lines = collectLines(form);
    };

    root.querySelector("#pontoBack")?.addEventListener("click", () => {
      view.mode = "list";
      view.editId = null;
      view.personnelId = "";
      view.lines = null;
      draw();
    });
    root.querySelector("#pontoAddLine")?.addEventListener("click", () => {
      syncLines();
      const person = (view.pessoas || []).find((item) => item.id === root.querySelector('[name="personnelId"]')?.value);
      view.lines.push(emptyPontoLine(person?.projectId || view.lines[0]?.projectId || ""));
      drawForm();
    });
    root.querySelector('[name="personnelId"]')?.addEventListener("change", (event) => {
      view.personnelId = event.target.value;
      const person = (view.pessoas || []).find((item) => item.id === view.personnelId);
      if (person?.projectId) {
        syncLines();
        view.lines = view.lines.map((line) => ({ ...line, projectId: line.projectId || person.projectId }));
      }
      drawForm();
    });
    root.querySelector("#pontoForm")?.addEventListener("input", (event) => {
      const row = event.target.closest("[data-ponto-line]");
      if (!row || !["qtd", "valorHora"].includes(event.target.name)) return;
      const total = formatMoney(lineTotal({
        qtd: row.querySelector('[name="qtd"]')?.value,
        valorHora: row.querySelector('[name="valorHora"]')?.value,
      }));
      const cells = row.querySelectorAll("td");
      if (cells[5]) cells[5].textContent = total;
      if (cells[10]) cells[10].textContent = total;
      if (cells[11]) cells[11].textContent = total;
    });
    root.querySelector("#pontoForm")?.addEventListener("submit", (event) => {
      event.preventDefault();
      const form = event.currentTarget;
      const button = form.querySelector("[type=submit]");
      if (button) button.disabled = true;
      try {
        const personnelId = String(new FormData(form).get("personnelId") || "");
        const person = (view.pessoas || []).find((item) => item.id === personnelId);
        if (!person) invalid("Seleccione o funcionário.");
        const lines = collectLines(form).map((line) => ({
          ...line,
          projectName: (view.obras || []).find((obra) => obra.id === line.projectId)?.name
            || (view.obras || []).find((obra) => obra.id === line.projectId)?.code
            || "",
        }));
        if (!lines.length || lines.every((line) => !parseMoney(line.qtd))) invalid("Adicione pelo menos uma linha de horas.");
        const first = lines[0];
        const obra = (view.obras || []).find((item) => item.id === first.projectId);
        const items = readStore(PONTO_KEY);
        const record = {
          id: current?.id || newId(),
          personnelId,
          employeeName: employeeLabel(person),
          date: first.dataInicio || first.dataFim || new Date().toISOString().slice(0, 10),
          projectId: first.projectId || person.projectId || "",
          projectName: obra?.name || obra?.code || person.project?.name || "",
          tipoCusto: first.tipoHora,
          role: person.role || person.funcao || "",
          type: person.type || person.tipo || "",
          category: person.category || person.categoria || "",
          lines,
        };
        const next = current
          ? items.map((item) => item.id === current.id ? record : item)
          : [record, ...items];
        writeStore(PONTO_KEY, next);
        toast(current ? "Registo de ponto actualizado." : "Horas registadas.", { type: "success" });
        view.mode = "list";
        view.editId = null;
        view.lines = null;
        draw();
      } catch (error) {
        toast(apiMessage(error), { type: "error" });
        if (button) button.disabled = false;
      }
    });
  };

  draw();
}

async function renderSetores() {
  await initPermissionLayer();
  const canSave = can("cadastros", "create") || can("cadastros", "manage");
  mount("setores", rfFicha({
    title: "Criar Setor",
    lead: "Registo de setores gerido pelo servidor.",
    submitLabel: "Guardar setor",
    canSave,
    denied: "Sem permissão para guardar setores.",
    cards: rfCard("Setor", `<div class="rf-grid">
      ${rfField("Nome do setor *", textInput("nome", { required: true, placeholder: "Financeiro" }), "span-2")}
    </div>`),
  }), async (form) => {
    if (!can("cadastros", "create") && !can("cadastros", "manage")) {
      invalid("Sem permissão para guardar setores.");
    }
    const nome = String(new FormData(form).get("nome") || "").trim();
    if (nome.length < 2) invalid("Indique o nome do setor.");
    await apiRequest("/sectors", {
      method: "POST",
      body: { name: nome }
    });
  });
  showRegistered({
    title: "Setores registados",
    columns: ["Nome"],
    empty: "Ainda não há setores registados.",
    load: async () => {
      const items = await loadPaged("/sectors", 200);
      return items.map((item) => [item.name]);
    },
  });
}

function fornField(label, control, extra = "") {
  return `<label class="forn-field ${extra}"><span>${label}</span>${control}</label>`;
}

function cliField(label, control, extra = "") {
  return `<label class="cli-field ${extra}"><span>${label}</span>${control}</label>`;
}

function supplierBankRowHtml(account = {}) {
  return `<div class="forn-bank-row" data-bank-row>
    <input type="text" data-bank-name placeholder="Banco (ex: BAI)" value="${esc(account.bankName || "")}">
    <input type="text" data-bank-iban placeholder="AO06..." value="${esc(account.iban || "")}">
    <button type="button" class="forn-remove-bank" data-remove-bank title="Remover conta" aria-label="Remover conta">×</button>
  </div>`;
}

function collectSupplierBanks(form) {
  return [...form.querySelectorAll("[data-bank-row]")].map((row) => ({
    bankName: row.querySelector("[data-bank-name]")?.value.trim() || "",
    iban: row.querySelector("[data-bank-iban]")?.value.trim() || "",
  }))
    .filter((item) => item.bankName || item.iban)
    .map((item) => ({ bankName: item.bankName || "Banco", iban: item.iban }))
    .filter((item) => item.iban);
}

function applyAgtToSupplierForm(form, agt, existing) {
  const nifEl = form.querySelector("[name=nif]");
  const nameEl = form.querySelector("[name=name]");
  const agtEl = form.querySelector("[name=agtStatusDisplay]");
  if (nameEl) nameEl.value = existing?.name || agt?.nome || nameEl.value;
  if (nifEl) {
    nifEl.dataset.validatedNif = normalizeNif(nifEl.value);
    nifEl.dataset.vatRegime = agt?.regimeIva || existing?.vatRegime || "";
    nifEl.dataset.agtStatus = agt?.estado || existing?.agtStatus || "";
    nifEl.dataset.agtType = agt?.tipo || existing?.agtType || "";
    nifEl.dataset.vatPercent = agt?.vatPercent != null ? String(agt.vatPercent) : "";
  }
  if (agtEl) agtEl.value = [agt?.estado || existing?.agtStatus, agt?.regimeIva || existing?.vatRegime]
    .filter(Boolean)
    .join(" · ");

  if (!existing) {
    delete form.dataset.existingId;
    return;
  }

  form.dataset.existingId = existing.id || "";
  if (nameEl) nameEl.value = existing.name || agt?.nome || "";
  const set = (name, value) => {
    const el = form.querySelector(`[name="${name}"]`);
    if (el && value) el.value = value;
  };
  set("phone", existing.phone);
  set("email", existing.email);
  set("contact", existing.contact);
  set("address", existing.address);
  set("category", existing.category);
  set("type", existing.type);
  set("paymentTerm", existing.paymentTerm);
  const list = form.querySelector("[data-bank-list]");
  if (list) {
    const accounts = existing.bankAccounts?.length
      ? existing.bankAccounts
      : existing.iban
        ? [{ bankName: "Principal", iban: existing.iban }]
        : [];
    list.innerHTML = (accounts.length ? accounts : [{}]).map(supplierBankRowHtml).join("");
  }
}

function bindSupplierBankList(form) {
  const list = form.querySelector("[data-bank-list]");
  form.querySelector("[data-add-bank]")?.addEventListener("click", () => {
    list?.insertAdjacentHTML("beforeend", supplierBankRowHtml());
  });
  list?.addEventListener("click", (event) => {
    const btn = event.target.closest("[data-remove-bank]");
    if (!btn) return;
    const rows = list.querySelectorAll("[data-bank-row]");
    const row = btn.closest("[data-bank-row]");
    if (rows.length <= 1) {
      row.querySelector("[data-bank-name]").value = "";
      row.querySelector("[data-bank-iban]").value = "";
      return;
    }
    row.remove();
  });
}

async function renderFornecedores() {
  await initPermissionLayer();
  const canManage = can("fornecedores", "manage") || can("fornecedores", "create");
  const form = mount("fornecedores", `
    <header class="forn-header">
      <div>
        <h1 class="forn-title">Criar Fornecedor</h1>
        <p class="forn-lead">Consulte o NIF no Portal da AGT para preencher automaticamente os dados fiscais.</p>
      </div>
      <a href="/fornecedores" class="forn-top-btn">
        <span class="material-symbols-outlined" aria-hidden="true">format_list_bulleted</span>
        Lista de Fornecedores
      </a>
    </header>
    <form class="forn-form" novalidate>
      <section class="forn-card">
        <h2>Identificação fiscal</h2>
        <div class="forn-grid">
          <div class="forn-field span-2">
            <span>NIF *</span>
            <div class="forn-nif-row">
              <input name="nif" type="text" inputmode="numeric" autocomplete="off" maxlength="14" placeholder="Introduza o NIF e consulte a AGT">
              <button type="button" class="forn-nif-btn" data-lookup-nif>Consultar NIF</button>
            </div>
            <p class="forn-nif-status hidden" data-nif-status></p>
          </div>
          ${fornField("Nome *", `<input name="name" type="text" required placeholder="Preenchido após consulta do NIF">`, "span-2")}
          ${fornField("Estado AGT", `<input name="agtStatusDisplay" type="text" readonly placeholder="Disponível após consulta">`)}
          ${fornField("Tipo", `<select name="type">
            <option value="MATERIAL">Material</option>
            <option value="SERVICO">Serviço</option>
            <option value="TRANSPORTADOR">Transportador</option>
          </select>`)}
          ${fornField("Categoria", `<input name="category" type="text" placeholder="Materiais, transporte...">`)}
          ${fornField("Modalidade de pagamento", `<select name="paymentTerm">
            <option value="">Seleccionar...</option>
            <option value="PRONTO_PAGAMENTO">PP — Pronto pagamento</option>
            <option value="CREDITO">C — Crédito</option>
          </select>`)}
        </div>
      </section>
      <section class="forn-card">
        <h2>Contacto</h2>
        <div class="forn-grid">
          ${fornField("Pessoa de contacto", `<input name="contact" type="text" placeholder="Nome do contacto">`)}
          ${fornField("Telefone", `<input name="phone" type="text" placeholder="9XX XXX XXX">`)}
          ${fornField("Email", `<input name="email" type="email" placeholder="email@fornecedor.ao">`)}
          ${fornField("Morada", `<input name="address" type="text" placeholder="Morada completa">`)}
        </div>
      </section>
      <section class="forn-card">
        <div class="forn-bank-head">
          <h2>Contas bancárias (IBAN)</h2>
          <button type="button" class="forn-add-bank" data-add-bank>+ Adicionar</button>
        </div>
        <div class="forn-bank-list" data-bank-list>${supplierBankRowHtml()}</div>
        <p class="forn-hint">Opcional. Registe um ou mais IBANs identificados pelo banco.</p>
      </section>
      <div class="forn-actions">
        ${canManage
          ? `<button class="forn-submit" type="submit">Guardar fornecedor</button>`
          : `<p class="forn-denied">Sem permissão para guardar fornecedores.</p>`}
      </div>
    </form>
  `, async (formEl) => {
    if (!can("fornecedores", "manage") && !can("fornecedores", "create")) {
      invalid("Sem permissão para guardar fornecedores.");
    }
    const data = new FormData(formEl);
    const nifEl = formEl.querySelector("[name=nif]");
    const nif = normalizeNif(data.get("nif"));
    const validated = nifEl?.dataset?.validatedNif || "";
    const name = String(data.get("name") || "").trim();
    if (!nif || nif.length < 9) invalid("Indique um NIF válido e consulte o Portal da AGT.");
    if (validated !== nif) invalid("Consulte o NIF no Portal da AGT antes de guardar.");
    if (formEl.dataset.existingId) invalid("Já existe um fornecedor cadastrado com este NIF.");
    if (!name) invalid("O nome do fornecedor é obrigatório. Consulte o NIF para o preencher.");
    const vatRaw = nifEl?.dataset?.vatPercent;
    const vatPercent = vatRaw === "" || vatRaw == null ? null : Number(vatRaw);
    await apiRequest("/suppliers", {
      method: "POST",
      body: {
        name,
        nif,
        type: String(data.get("type") || "MATERIAL"),
        category: String(data.get("category") || "").trim() || null,
        contact: String(data.get("contact") || "").trim() || null,
        phone: String(data.get("phone") || "").trim() || null,
        email: String(data.get("email") || "").trim() || null,
        address: String(data.get("address") || "").trim() || null,
        paymentTerm: String(data.get("paymentTerm") || "").trim() || null,
        vatRegime: nifEl?.dataset?.vatRegime || null,
        agtStatus: nifEl?.dataset?.agtStatus || null,
        agtType: nifEl?.dataset?.agtType || null,
        vatPercent: Number.isFinite(vatPercent) ? vatPercent : null,
        bankAccounts: collectSupplierBanks(formEl),
      },
    });
  });

  if (!form) return;
  bindSupplierBankList(form);
  bindNifLookup({
    nifInput: form.querySelector("[name=nif]"),
    button: form.querySelector("[data-lookup-nif]"),
    statusEl: form.querySelector("[data-nif-status]"),
    register: false,
    onResult: ({ ok, agt, result }) => {
      if (!ok) {
        delete form.dataset.existingId;
        return;
      }
      const existing = result?.existingSupplier || null;
      applyAgtToSupplierForm(form, agt, existing);
      if (existing) {
        toast("Este NIF já está cadastrado. Não será criado um fornecedor duplicado.", { type: "error" });
      }
    },
  });
  form.querySelector("[name=nif]")?.addEventListener("input", (event) => {
    const el = event.currentTarget;
    if (el.dataset.validatedNif && el.dataset.validatedNif !== normalizeNif(el.value)) {
      delete el.dataset.validatedNif;
      delete form.dataset.existingId;
      const agtEl = form.querySelector("[name=agtStatusDisplay]");
      if (agtEl) agtEl.value = "";
      setNifLookupStatus(form.querySelector("[data-nif-status]"), "");
    }
  });
}

async function renderClientes() {
  await initPermissionLayer();
  const canCreate = can("clientes", "create");

  let sectors = [];
  try {
    const res = await apiRequest("/sectors?pageSize=200");
    sectors = res.items || [];
  } catch {
    sectors = readStore(SETORES_KEY);
  }

  const sectorOptions = sectors
    .map((sector) => ({
      value: sector.name || sector.nome,
      label: sector.name || sector.nome,
    }))
    .filter((sector) => sector.value);

  const industryControl = sectorOptions.length
    ? `<select name="industry">
        <option value="">Seleccione o setor</option>
        ${sectorOptions.map((sector) => `<option value="${esc(sector.value)}">${esc(sector.label)}</option>`).join("")}
      </select>`
    : `<input name="industry" type="text" placeholder="Registe um setor primeiro...">
       <span class="cli-hint">Ainda não há setores. Pode escrever o nome ou criar um setor em Registos.</span>`;

  mount("clientes", `
    <header class="cli-header">
      <div>
        <h1 class="cli-title">Criar Cliente</h1>
        <p class="cli-lead">Preencha a identificação e defina o email e a palavra-passe de acesso ao portal.</p>
      </div>
      <a href="/Clientes/clienteLista" class="cli-top-btn">
        <span class="material-symbols-outlined" aria-hidden="true">format_list_bulleted</span>
        Lista de Clientes
      </a>
    </header>
    <form class="cli-form" novalidate>
      <section class="cli-card">
        <h2>Identificação</h2>
        <div class="cli-grid">
          ${cliField("Código *", `<input name="code" type="text" required placeholder="CLI-001">`)}
          ${cliField("Nome *", `<input name="name" type="text" required placeholder="Nome da empresa">`)}
          ${cliField("Setor / actividade", industryControl)}
          ${cliField("Região", `<input name="region" type="text" placeholder="Kwanza Sul">`)}
        </div>
      </section>
      <section class="cli-card">
        <h2>Acesso</h2>
        <div class="cli-grid">
          ${cliField("Email de acesso *", `<input name="email" type="email" required autocomplete="off" placeholder="cliente@empresa.ao">`)}
          ${cliField("Palavra-passe *", `<input name="password" type="password" required autocomplete="new-password" placeholder="Mínimo 6 caracteres">
            <span class="cli-hint">Cria o login do cliente. A palavra-passe deve ter pelo menos 6 caracteres.</span>`)}
        </div>
      </section>
      <div class="cli-actions">
        ${canCreate
          ? `<button class="cli-submit" type="submit">Guardar cliente</button>`
          : `<p class="cli-denied">Sem permissão para guardar clientes.</p>`}
      </div>
    </form>
  `, async (formEl) => {
    if (!can("clientes", "create")) {
      invalid("Sem permissão para guardar clientes.");
    }
    const data = new FormData(formEl);
    const code = String(data.get("code") || "").trim();
    const name = String(data.get("name") || "").trim();
    const email = String(data.get("email") || "").trim();
    const password = String(data.get("password") || "");
    if (code.length < 2) invalid("Indique um código com pelo menos 2 caracteres.");
    if (name.length < 2) invalid("Indique o nome do cliente.");
    if (!email) invalid("Indique o email de acesso.");
    if (password.length < 6) invalid("A palavra-passe deve ter pelo menos 6 caracteres.");
    await apiRequest("/clients", {
      method: "POST",
      body: {
        code,
        name,
        industry: String(data.get("industry") || "").trim() || null,
        region: String(data.get("region") || "").trim() || null,
        email,
        password,
      },
    });
  });
}

async function renderObras() {
  let clients = [];
  try {
    const data = await apiRequest("/clients?page=1&pageSize=100&sort=updatedAt_desc");
    clients = data.items || [];
  } catch {
    clients = [];
  }
  let contacts = [];
  try {
    const res = await apiRequest("/contacts?pageSize=200");
    contacts = res.items || [];
  } catch (error) {
    contacts = [];
    toast(apiMessage(error), { type: "error" });
  }

  const form = mount("obras", `<form class="registry-form obra-form" novalidate>
    <header class="obra-form-heading">
      <div>
        <h1>Criar Obra</h1>
        <p>Preencha os dados da nova obra para iniciar o processo de criação.</p>
      </div>
      <a href="/Projectos/ProjectGeral.html" class="obra-top-list-btn">
        <span class="material-symbols-outlined" aria-hidden="true">format_list_bulleted</span>
        Listagem de Obras
      </a>
    </header>
    ${obraFormSectionsHtml({ clients, contacts })}
    <div class="registry-actions"><a class="registry-ghost" href="/Projectos/ProjectGeral.html">Cancelar</a><button class="registry-submit" type="submit">Guardar Obra</button></div>
  </form>`, async (form) => {
    await apiRequest("/projects", {
      method: "POST",
      body: obraFormCreatePayload(form, contacts),
    });
  });
  bindObraForm(form);
}

async function renderProdutos() {
  const { renderProdutosForm } = await import("/registos/produtos/index.js");
  await renderProdutosForm();
}

async function renderEquipamentos() {
  await initPermissionLayer();
  mount("equipamentos", rfFicha({
    title: "Criar Equipamento, Maquinaria ou Viatura",
    lead: "Registo de equipamento, maquinaria, viatura ou ferramenta.",
    submitLabel: "Guardar equipamento",
    topLink: {
      href: "/equipamentos",
      label: "Lista de Equipamentos",
      icon: "format_list_bulleted",
    },
    cards: rfCard("Identificação", `<div class="rf-grid">
      ${rfField("Nome *", textInput("name", { required: true, placeholder: "Nome do equipamento" }), "span-2")}
      ${rfField("Tipo *", selectInput("kind", ["Equipamento", "Maquinaria", "Viatura", "Ferramenta"]))}
      ${rfField("Matrícula / série", textInput("sku", { placeholder: "Opcional" }))}
      ${rfField("Unidade", selectInput("unit", UNIDADES))}
      ${rfField("Descrição", `<textarea name="description" placeholder="Notas ou características"></textarea>`, "span-2")}
      ${rfField("Foto", `${textInput("photo", { type: "file", accept: "image/*" })}<span class="rf-hint">Opcional.</span>`)}
    </div>`),
  }), async (form) => {
    const data = new FormData(form);
    const name = String(data.get("name") || "").trim();
    const kind = String(data.get("kind") || "");
    if (name.length < 2) invalid("Indique o nome.");
    if (!kind) invalid("Seleccione o tipo.");
    const serie = String(data.get("sku") || "").trim();
    const description = [kind, serie ? `Série/matrícula: ${serie}` : "", String(data.get("description") || "").trim()]
      .filter(Boolean)
      .join(" · ");
    const created = await apiRequest("/products", {
      method: "POST",
      body: {
        name,
        sku: serie || null,
        description,
        category: kind === "Ferramenta" ? "TOOL" : "EQUIPMENT",
        unit: String(data.get("unit") || "UN"),
        minStock: 0,
      },
    });
    const photo = data.get("photo");
    if (photo && photo.size && created?.id) {
      await apiUpload(`/products/${created.id}/photo`, { file: photo, fieldName: "photo" });
    }
  });
}

function renderTipoCusto() {
  mount("tipo-custo", formShell(
    "Classifique o tipo de custo como produto ou serviço.",
    `<div class="registry-grid">
      ${field("Tipo", selectInput("tipo", ["Produto", "Serviço"]))}
      ${field("Designação", textInput("nome", { required: true, placeholder: "Nome do tipo de custo" }), "span-2")}
    </div>`
  ), async (form) => {
    const data = new FormData(form);
    const tipo = String(data.get("tipo") || "").trim();
    const nome = String(data.get("nome") || "").trim();
    if (!tipo || nome.length < 2) invalid("Indique o tipo e a designação.");
    await apiRequest("/cost-categories", {
      method: "POST",
      body: {
        domain: "GERAL",
        sheetLevel: "TIPO1",
        name: `${tipo} — ${nome}`,
      },
    });
  });
}

function renderCategorias() {
  mount("categorias", formShell(
    "Registe uma categoria de custo.",
    field("Categoria", selectInput("nome", CATEGORIAS, "Seleccionar categoria"))
  ), async (form) => {
    const nome = String(new FormData(form).get("nome") || "").trim();
    if (!nome) invalid("Seleccione a categoria.");
    await apiRequest("/cost-categories", {
      method: "POST",
      body: {
        domain: "OBRA",
        sheetLevel: "TIPO2",
        name: nome,
      },
    });
  });
}

async function renderSubcategorias() {
  let parents = [];
  try {
    const data = await apiRequest("/cost-categories?all=true&domain=OBRA");
    parents = (data.items || []).filter((item) => item.parentId == null);
  } catch {
    parents = [];
  }
  mount("subcategorias", formShell(
    "Registe uma subcategoria dentro de uma categoria de custo já criada.",
    `<div class="registry-grid">
      ${field("Categoria", parents.length
        ? selectInput("parentId", parents.map((item) => ({ value: String(item.id), label: item.name })))
        : `<select disabled><option>Registe primeiro uma categoria</option></select>`)}
      ${field("Subcategoria", selectInput("nome", SUBCATEGORIAS, "Seleccionar subcategoria"))}
    </div>`
  ), async (form) => {
    const data = new FormData(form);
    const parentId = Number(data.get("parentId"));
    const nome = String(data.get("nome") || "").trim();
    if (!parentId || !nome) invalid("Seleccione a categoria e a subcategoria.");
    await apiRequest("/cost-categories", {
      method: "POST",
      body: {
        domain: "OBRA",
        sheetLevel: "SUBCUSTO",
        parentId,
        name: nome,
      },
    });
  });
}

async function renderCartoes() {
  await initPermissionLayer();
  const { BANCOS_REG, IBAN_BANK_MAP, bancoSig } = await import("../../shared/finance/contasCartoes.js");
  let todasContas = [];
  try {
    const res = await apiRequest("/finance/cards");
    todasContas = res.items || [];
  } catch {
    try {
      const res = await apiRequest("/petty-cash/cards");
      todasContas = res.items || [];
    } catch {
      todasContas = [];
    }
  }
  const cPs = todasContas.filter((c) => c.active !== false && c.type === "DEBITO");
  const canSave = can("financeiro", "edit") || can("fundoManeio", "create") || can("fundoManeio", "edit");

  const form = mount("cartoes", rfFicha({
    title: "Nova conta ou cartão",
    lead: "Com data do saldo inicial, só os movimentos posteriores a essa data contam para o saldo. Os cartões de Fundo de Maneio aparecem nos pedidos pagos por fundo de maneio e na alocação de cartões; os da Conta Principal não.",
    submitLabel: "Gravar",
    canSave,
    denied: "Sem permissão para criar contas ou cartões.",
    topLink: {
      href: "/Financeiro/contas-cartoes",
      label: "Contas Bancárias / Cartões",
      icon: "credit_card",
    },
    cards: `${rfCard("Nova conta ou cartão", `<div class="rf-grid">
      ${rfField("Tipo *", selectInput("type", [
        { value: "DEBITO", label: "Conta Principal" },
        { value: "PREPAGO", label: "Fundo de Maneio" },
        { value: "CREDITO", label: "Cartão de Crédito" },
      ], "— escolher —"))}
      ${rfField("Código / designação *", textInput("label", { required: true, placeholder: "ex.: BCGA C3 - MBT" }))}
      ${rfField("Banco *", selectInput("bank", BANCOS_REG.map((b) => ({ value: b.s, label: `${b.s} — ${b.n}` })), "— escolher banco —"))}
      ${rfField("N.º de conta", textInput("accountNumber", { placeholder: "os espaços são retirados ao gravar" }))}
      ${rfField("IBAN", textInput("iban", { placeholder: "AO06 0000 0000 0000 0000 0000 0" }), "span-2")}
      ${rfField("Validade do cartão", `${textInput("validade", { type: "month" })}<span class="rf-hint">se tiver cartão associado</span>`)}
      ${rfField("Últimos 4 dígitos do cartão", textInput("lastDigits", { placeholder: "ex.: 4821", max: 4 }))}
      ${rfField("Moeda", `<select name="currency"><option value="AOA" selected>AOA</option><option value="USD">USD</option><option value="EUR">EUR</option></select>`)}
      ${rfField("Saldo inicial", textInput("initialBalance", { type: "number", step: "any", value: "0" }))}
      ${rfField("Data do saldo inicial", `${textInput("initialBalanceDate", { type: "date" })}<span class="rf-hint">Deixe em branco se vai importar os movimentos desde o início (com a linha de saldo inicial).</span>`)}
      ${rfField("Estado", `<select name="active"><option value="1" selected>Ativa</option><option value="0">Inativa</option></select>`)}
    </div>`)}
    <div data-cc-card style="display:none">
      ${rfCard("Cartão de Crédito", `<div class="rf-grid">
        ${rfField("Limite de crédito (se houver)", textInput("limitAmount", { type: "number", step: "any", placeholder: "0 = sem limite fixo" }))}
        ${rfField("Conta de onde se paga / carrega", `<select name="paymentCardId"><option value="">— escolher —</option>${cPs.map((x) => `<option value="${esc(x.id)}">${esc(x.label)} (${esc(bancoSig(x.bank))})</option>`).join("")}</select>`)}
        ${rfField("Dia de fecho do extrato (se houver)", textInput("closingDay", { type: "number", min: 1, max: 31, placeholder: "ex.: 25" }))}
        ${rfField("Dia de pagamento (se houver)", textInput("paymentDay", { type: "number", min: 1, max: 31, placeholder: "ex.: 10" }))}
      </div>
      <p class="rf-hint" style="margin-top:8px">As compras entram pelo extrato do cartão e concilia-se cada uma com o seu pedido. Os carregamentos e os pagamentos são transferências da conta indicada para o cartão. Saldo positivo = dinheiro disponível no cartão; saldo negativo = dívida ao banco.</p>`)}
    </div>`,
  }), async (formEl) => {
    const data = new FormData(formEl);
    const type = String(data.get("type") || "").trim();
    const bank = bancoSig(String(data.get("bank") || "").trim());
    const label = String(data.get("label") || "").trim().toUpperCase();
    if (!type) invalid("Indique o tipo: Conta Principal, Fundo de Maneio ou Cartão de Crédito.");
    if (!bank) invalid("Escolha o banco.");
    if (!label) invalid("Indique o código / designação (ex.: BCGA C3 - MBT).");
    if (todasContas.some((x) => String(x.label || "").toLowerCase() === label.toLowerCase())) {
      invalid(`Já existe uma conta com o código ${label}.`);
    }
    const isCC = type === "CREDITO";
    const payload = {
      type,
      label,
      bank,
      accountNumber: String(data.get("accountNumber") || "").replace(/\s+/g, ""),
      iban: String(data.get("iban") || "").replace(/\s+/g, "").toUpperCase(),
      validade: String(data.get("validade") || "").trim(),
      lastDigits: String(data.get("lastDigits") || "").replace(/\s+/g, "").slice(-4),
      currency: String(data.get("currency") || "AOA"),
      initialBalance: Number(data.get("initialBalance")) || 0,
      initialBalanceDate: String(data.get("initialBalanceDate") || ""),
      active: String(data.get("active") || "1") !== "0",
      limitAmount: isCC ? Number(data.get("limitAmount")) || 0 : 0,
      paymentCardId: isCC ? String(data.get("paymentCardId") || "") : "",
      closingDay: isCC ? Number(data.get("closingDay")) || null : null,
      paymentDay: isCC ? Number(data.get("paymentDay")) || null : null,
    };
    try {
      await apiRequest("/finance/cards", { method: "POST", body: payload });
    } catch (err) {
      if (err?.status === 403) {
        await apiRequest("/petty-cash/cards", { method: "POST", body: payload });
      } else {
        throw err;
      }
    }
    todasContas.push({ label, bank, type, active: payload.active });
  });

  if (form) {
    const typeSelect = form.querySelector('[name="type"]');
    const ccBox = form.querySelector("[data-cc-card]");
    const ibanInput = form.querySelector('[name="iban"]');
    const bankSelect = form.querySelector('[name="bank"]');
    typeSelect?.addEventListener("change", () => {
      if (ccBox) ccBox.style.display = typeSelect.value === "CREDITO" ? "block" : "none";
    });
    ibanInput?.addEventListener("input", () => {
      const clean = String(ibanInput.value || "").replace(/\s+/g, "").toUpperCase();
      const m = clean.match(/^AO\d{2}(\d{4})/);
      if (m && IBAN_BANK_MAP[m[1]] && bankSelect && !bankSelect.value) {
        bankSelect.value = IBAN_BANK_MAP[m[1]];
      }
    });
  }
}

async function renderMovimentos() {
  await initPermissionLayer();
  let cards = [];
  try {
    const data = await apiRequest("/petty-cash/cards");
    cards = data.items || [];
  } catch {
    cards = [];
  }
  mount("movimentos", rfFicha({
    title: "Registar Movimento Financeiro",
    lead: "Registe um crédito ou um ajuste num cartão bancário.",
    submitLabel: "Guardar movimento",
    topLink: {
      href: "/Financeiro/tesouraria/extratos",
      label: "Extratos Bancários",
      icon: "receipt_long",
    },
    cards: rfCard("Movimento", `<div class="rf-grid">
      ${rfField("Cartão *", cards.length
        ? selectInput("cardId", cards.map((card) => ({
          value: card.id,
          label: [card.label, card.bank, card.lastDigits ? `•••• ${card.lastDigits}` : ""].filter(Boolean).join(" · "),
        })))
        : `<select disabled><option>Registe primeiro um cartão</option></select>`, "span-2")}
      ${rfField("Movimento", selectInput("type", [
        { value: "CREDITO", label: "Crédito" },
        { value: "AJUSTE", label: "Ajuste" },
      ]))}
      ${rfField("Valor *", textInput("amount", { required: true, placeholder: "0" }))}
      ${rfField("Descrição *", `<textarea name="description" required placeholder="Motivo do movimento"></textarea>`, "span-2")}
    </div>`),
  }), async (form) => {
    const data = new FormData(form);
    const cardId = String(data.get("cardId") || "");
    const description = String(data.get("description") || "").trim();
    const amount = parseMoney(data.get("amount"));
    if (!cardId) invalid("Seleccione o cartão.");
    if (description.length < 2) invalid("Indique a descrição do movimento.");
    if (amount == null) invalid("Indique o valor.");
    await apiRequest(`/petty-cash/cards/${encodeURIComponent(cardId)}/movements`, {
      method: "POST",
      body: {
        type: String(data.get("type") || "CREDITO"),
        amount,
        description,
      },
    });
  });
}

const RENDERERS = {
  contactos: renderContactos,
  obras: renderObras,
  setores: renderSetores,
  fornecedores: renderFornecedores,
  clientes: renderClientes,
  produtos: renderProdutos,
  equipamentos: renderEquipamentos,
  pessoal: renderPessoal,
  "folha-ponto": renderFolhaPonto,
  "tipo-custo": renderTipoCusto,
  categorias: renderCategorias,
  subcategorias: renderSubcategorias,
  cartoes: renderCartoes,
  movimentos: renderMovimentos,
};

function renderKind(kind) {
  const render = RENDERERS[kind];
  if (render) render();
}

export function openObraEstadoDialog(project, onSaved) {
  const registo = readObraRegisto(project);
  openModal({
    title: "Estado da obra",
    primaryLabel: "Atualizar",
    contentHtml: estadoFields(registo.estado || obraEstadoLabel(project)),
    onRender: ({ panel }) => {
      const body = panel.querySelector("[data-body]");
      const efetiva = project?.lifecycle?.actualEndDate || project?.actualEndDate || registo.conclusaoEfetiva;
      if (efetiva) {
        const input = body.querySelector("[name=conclusaoEfetiva]");
        if (input) input.value = String(efetiva).slice(0, 10);
      }
      const pausas = Array.isArray(project?.pauses) && project.pauses.length
        ? project.pauses
        : (Array.isArray(registo.pausas) ? registo.pausas : []);
      bindEstado(body, pausas);
    },
    onPrimary: async ({ close, panel }) => {
      const body = panel.querySelector("[data-body]");
      try {
        const estado = collectEstado(body);
        await apiRequest(`/projects/${encodeURIComponent(project.id)}`, {
          method: "PATCH",
          body: {
            status: STATUS_MAP[estado.estado] || "ACTIVE",
            phaseLabel: estado.estado,
            actualEndDate: toIsoDate(estado.conclusaoEfetiva),
            pauses: estado.pausas.map((pausa) => ({ inicio: pausa.inicio, fim: pausa.fim })),
            maoDeObraIndireta: mergeObraRegisto(project, {
              estado: estado.estado,
              pausas: estado.pausas,
              conclusaoEfetiva: estado.conclusaoEfetiva,
            }),
          },
        });
        toast("Estado da obra actualizado.", { type: "success" });
        close();
        if (onSaved) await onSaved();
      } catch (error) {
        toast(apiMessage(error), { type: "error" });
      }
    },
  });
}

const REGISTRY_GUARD_SPECS = {
  contactos: "cadastros:view",
  obras: "obras:create",
  setores: "cadastros:view",
  fornecedores: "fornecedores:view|stock:view|financeiro:view",
  clientes: "clientes:view",
  produtos: "materiais:view",
  equipamentos: "ferramentas:view",
  pessoal: "cadastros:view",
  "folha-ponto": "cadastros:view",
  "tipo-custo": "pedidosExtras:view|financeiro:view",
  categorias: "pedidosExtras:view|financeiro:view",
  subcategorias: "pedidosExtras:view|financeiro:view",
  cartoes: "fundoManeio:view|financeiro:view",
  movimentos: "fundoManeio:view|financeiro:view",
};

const kind = document.body?.dataset.registry;
if (kind && RENDERERS[kind]) {
  (async () => {
    checkAuth();
    const guardSpec = REGISTRY_GUARD_SPECS[kind] || "cadastros:view";
    const ok = await guardPageAccess(guardSpec);
    if (!ok) return;
    await initPermissionLayer();
    wireUsersNav();
    wireLogout();
    initMobileMenu();
    renderKind(kind);
  })();
}
