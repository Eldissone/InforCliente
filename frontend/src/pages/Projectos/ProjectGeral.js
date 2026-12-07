import { apiRequest, apiUpload, getApiBaseUrl, getAssetUrl } from "../../services/api.js";
import { checkAuth } from "../../services/auth.js";
import { openModal, toast, setButtonLoading, renderLoadingRow, initMobileMenu } from "../../shared/ui.js";
import { guardPageAccess, initPermissionLayer } from "../../shared/permissions.js";

checkAuth(); // apenas verifica sessão válida
import { formatCurrency, formatPercent } from "../../shared/format.js";
import { wireLogout, wireUsersNav } from "../../shared/session.js";
import { OBRA_STATUS_OPTIONS, obraEstadoLabel, obraStatusVisual, obraFormSectionsHtml, bindObraForm, obraFormCreatePayload, TIPOS_OBRA } from "../registos/registryForms.js";

function el(id) {
  return document.getElementById(id);
}

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function toIsoDate(value) {
  if (!value) return null;
  return new Date(`${value}T00:00:00.000Z`).toISOString();
}

async function loadClients() {
  const data = await apiRequest("/clients?page=1&pageSize=100&sort=updatedAt_desc");
  return data.items || [];
}

async function loadContacts() {
  try {
    const data = await apiRequest("/contacts?pageSize=200");
    return data.items || [];
  } catch {
    return [];
  }
}

let state = {
  page: 1,
  pageSize: 12,
  total: 0,
  search: "",
  status: "",
  region: "",
  dateFrom: "",
  view: localStorage.getItem("ProjectGeral.view") || "list",
};

function renderPagination() {
  const effectivePageSize = state.view === "grid" ? 12 : state.pageSize;
  const totalPages = Math.ceil(state.total / effectivePageSize);

  // Remove existing pagination
  const existing = document.getElementById("projectsPagination");
  if (existing) existing.remove();

  if (totalPages <= 1) return;

  const container = document.createElement("div");
  container.id = "projectsPagination";
  container.className = "flex items-center justify-center gap-2 mb-12";

  const buildBtn = (label, page, disabled, isActive = false) => {
    const btn = document.createElement("button");
    btn.innerHTML = label;
    btn.disabled = disabled;
    if (isActive) {
      btn.className = "w-10 h-10 rounded-xl bg-slate-900 text-[#2afc8d] font-black text-sm shadow-lg flex items-center justify-center";
    } else if (disabled) {
      btn.className = "w-10 h-10 rounded-xl bg-white border border-slate-100 text-slate-300 font-bold text-sm flex items-center justify-center cursor-not-allowed";
    } else {
      btn.className = "w-10 h-10 rounded-xl bg-white border border-slate-100 text-slate-600 font-bold text-sm hover:bg-slate-50 hover:border-slate-200 transition-all flex items-center justify-center shadow-sm";
    }
    if (!disabled && !isActive) {
      btn.addEventListener("click", () => {
        state.page = page;
        load().catch((err) => toast(err.message || "Erro", { type: "error" }));
        window.scrollTo({ top: 0, behavior: "smooth" });
      });
    }
    return btn;
  };

  // Prev button
  const prevBtn = document.createElement("button");
  prevBtn.disabled = state.page === 1;
  prevBtn.className = state.page === 1
    ? "h-10 px-4 rounded-xl bg-white border border-slate-100 text-slate-300 font-bold text-xs flex items-center gap-1 cursor-not-allowed"
    : "h-10 px-4 rounded-xl bg-white border border-slate-100 text-slate-600 font-bold text-xs hover:bg-slate-50 transition-all flex items-center gap-1 shadow-sm";
  prevBtn.innerHTML = `<span class="material-symbols-outlined text-sm">chevron_left</span> Anterior`;
  if (state.page > 1) {
    prevBtn.addEventListener("click", () => {
      state.page--;
      load().catch((err) => toast(err.message || "Erro", { type: "error" }));
      window.scrollTo({ top: 0, behavior: "smooth" });
    });
  }
  container.appendChild(prevBtn);

  // Page number buttons (show max 5)
  const delta = 2;
  const range = [];
  for (let i = Math.max(1, state.page - delta); i <= Math.min(totalPages, state.page + delta); i++) {
    range.push(i);
  }
  if (range[0] > 1) {
    container.appendChild(buildBtn("1", 1, false, false));
    if (range[0] > 2) {
      const dots = document.createElement("span");
      dots.textContent = "...";
      dots.className = "text-slate-400 font-bold text-sm px-1";
      container.appendChild(dots);
    }
  }
  range.forEach(p => container.appendChild(buildBtn(String(p), p, false, p === state.page)));
  if (range[range.length - 1] < totalPages) {
    if (range[range.length - 1] < totalPages - 1) {
      const dots = document.createElement("span");
      dots.textContent = "...";
      dots.className = "text-slate-400 font-bold text-sm px-1";
      container.appendChild(dots);
    }
    container.appendChild(buildBtn(String(totalPages), totalPages, false, false));
  }

  // Next button
  const nextBtn = document.createElement("button");
  nextBtn.disabled = state.page === totalPages;
  nextBtn.className = state.page === totalPages
    ? "h-10 px-4 rounded-xl bg-white border border-slate-100 text-slate-300 font-bold text-xs flex items-center gap-1 cursor-not-allowed"
    : "h-10 px-4 rounded-xl bg-white border border-slate-100 text-slate-600 font-bold text-xs hover:bg-slate-50 transition-all flex items-center gap-1 shadow-sm";
  nextBtn.innerHTML = `Próximo <span class="material-symbols-outlined text-sm">chevron_right</span>`;
  if (state.page < totalPages) {
    nextBtn.addEventListener("click", () => {
      state.page++;
      load().catch((err) => toast(err.message || "Erro", { type: "error" }));
      window.scrollTo({ top: 0, behavior: "smooth" });
    });
  }
  container.appendChild(nextBtn);

  // Info label
  const info = document.createElement("span");
  info.className = "text-xs font-bold text-slate-400 ml-2 hidden md:inline";
  const from = (state.page - 1) * effectivePageSize + 1;
  const to = Math.min(state.page * effectivePageSize, state.total);
  info.textContent = `${from}–${to} de ${state.total}`;
  container.appendChild(info);

  // Insert after the table section or grid
  const tableContainer = document.getElementById("projectsTableContainer");
  const grid = document.getElementById("projectsGrid");
  const anchor = state.view === "grid" ? grid : tableContainer;
  anchor.parentNode.insertBefore(container, anchor.nextSibling);
}

// ───────────── Colunas visíveis na tabela (escolha guardada neste navegador) ─────────────

const COLUMNS = [
  ["obra", "Obra", true], // fixa: é por onde se abre a obra
  ["cliente", "Cliente"],
  ["contacto", "Contacto"],
  ["morada", "Morada"],
  ["orcamento", "Orçamento"],
  ["progresso", "Progresso"],
  ["estado", "Estado"],
];
const COLUMNS_KEY = "ProjectGeral.hiddenColumns";

function hiddenColumns() {
  try {
    const v = JSON.parse(localStorage.getItem(COLUMNS_KEY) || "[]");
    return new Set(Array.isArray(v) ? v : []);
  } catch {
    return new Set();
  }
}

function saveHiddenColumns(set) {
  try {
    localStorage.setItem(COLUMNS_KEY, JSON.stringify([...set]));
  } catch {
    /* sem armazenamento: a escolha vale só nesta visita */
  }
}

/** Esconde, no cabeçalho e nas linhas, as colunas que o utilizador desmarcou. */
function applyColumnVisibility() {
  const hidden = hiddenColumns();
  document.querySelectorAll("#projectsTableContainer [data-col]").forEach((cell) => {
    cell.hidden = hidden.has(cell.dataset.col);
  });
}

function renderColumnsMenu() {
  const menu = el("columnsMenu");
  if (!menu) return;
  const hidden = hiddenColumns();
  menu.innerHTML =
    COLUMNS.map(
      ([key, label, fixed]) => `<label class="${fixed ? "is-fixed" : ""}">
        <input type="checkbox" data-col-toggle="${key}" ${hidden.has(key) ? "" : "checked"} ${fixed ? "disabled" : ""}> ${escapeHtml(label)}
      </label>`
    ).join("") +
    `<div class="pg-cols-f"><button type="button" data-cols-all>Mostrar todas</button><button type="button" data-cols-close>Fechar</button></div>`;
}

function initColumnPicker() {
  const btn = el("btnColumns");
  const menu = el("columnsMenu");
  if (!btn || !menu) return;
  const setOpen = (open) => {
    menu.hidden = !open;
    btn.setAttribute("aria-expanded", String(open));
    if (open) renderColumnsMenu();
  };
  btn.addEventListener("click", (e) => {
    e.stopPropagation();
    setOpen(menu.hidden);
  });
  menu.addEventListener("click", (e) => e.stopPropagation());
  menu.addEventListener("change", (e) => {
    const key = e.target?.dataset?.colToggle;
    if (!key) return;
    const hidden = hiddenColumns();
    if (e.target.checked) hidden.delete(key);
    else hidden.add(key);
    saveHiddenColumns(hidden);
    applyColumnVisibility();
  });
  menu.addEventListener("click", (e) => {
    if (e.target.closest("[data-cols-all]")) {
      saveHiddenColumns(new Set());
      applyColumnVisibility();
      renderColumnsMenu();
    } else if (e.target.closest("[data-cols-close]")) {
      setOpen(false);
    }
  });
  document.addEventListener("click", () => setOpen(false));
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") setOpen(false);
  });
  applyColumnVisibility();
}

function renderStatusPill(projectOrStatus) {
  const status = typeof projectOrStatus === "string" ? projectOrStatus : projectOrStatus?.status;
  const visual = obraStatusVisual(status);
  const label = typeof projectOrStatus === "object" && projectOrStatus
    ? obraEstadoLabel(projectOrStatus)
    : visual.label;
  const pulse = status === "ACTIVE" ? "animate-pulse" : "";
  return `<span class="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider border ${visual.pill}">
      <span class="w-1.5 h-1.5 rounded-full ${visual.dot} ${pulse}"></span> ${escapeHtml(label)}
    </span>`;
}

function statusBarColor(status) {
  return obraStatusVisual(status).bar;
}

function dateInputValue(value) {
  if (!value) return "";
  return String(value).slice(0, 10);
}

function firstPauseDates(project) {
  const pause = Array.isArray(project?.pauses) && project.pauses.length ? project.pauses[0] : null;
  return {
    start: dateInputValue(pause?.inicio || pause?.startDate),
    end: dateInputValue(pause?.fim || pause?.endDate),
  };
}

function statusSelectHtml(selected) {
  return OBRA_STATUS_OPTIONS.map((option) => (
    `<option value="${option.value}" ${selected === option.value ? "selected" : ""}>${option.label}</option>`
  )).join("");
}

function lifecycleFieldsHtml(project = {}, { includeStatus = true } = {}) {
  const pause = firstPauseDates(project);
  const status = project.status || "NOT_STARTED";
  return `
        ${includeStatus ? `<div><label class="block text-xs font-black uppercase tracking-widest text-slate-500 mb-2">Estado</label><select id="p_status" class="w-full rounded-lg border-slate-300">${statusSelectHtml(status)}</select></div>` : ""}
        <div><label class="block text-xs font-black uppercase tracking-widest text-slate-500 mb-2">Arranque</label><input id="p_launch" type="date" class="w-full rounded-lg border-slate-300" value="${dateInputValue(project.launchDate || project.lifecycle?.launchDate)}" /></div>
        <div><label class="block text-xs font-black uppercase tracking-widest text-slate-500 mb-2">Conclusão efetiva</label><input id="p_actual_end" type="date" class="w-full rounded-lg border-slate-300" value="${dateInputValue(project.actualEndDate || project.lifecycle?.actualEndDate)}" /></div>
        <div id="p_pause_wrap" class="col-span-1 md:col-span-2 grid grid-cols-1 md:grid-cols-2 gap-4 ${status === "ON_HOLD" ? "" : "hidden"}">
          <div><label class="block text-xs font-black uppercase tracking-widest text-slate-500 mb-2">Início da pausa</label><input id="p_pause_start" type="date" class="w-full rounded-lg border-slate-300" value="${pause.start}" /></div>
          <div><label class="block text-xs font-black uppercase tracking-widest text-slate-500 mb-2">Fim da pausa</label><input id="p_pause_end" type="date" class="w-full rounded-lg border-slate-300" value="${pause.end}" /></div>
        </div>`;
}

function bindLifecycleFields(panel) {
  const status = panel.querySelector("#p_status");
  const wrap = panel.querySelector("#p_pause_wrap");
  const sync = () => {
    wrap?.classList.toggle("hidden", status?.value !== "ON_HOLD");
  };
  status?.addEventListener("change", sync);
  sync();
}

function lifecyclePayload(v) {
  const status = v("p_status");
  const payload = {
    status,
    launchDate: toIsoDate(v("p_launch")),
    actualEndDate: toIsoDate(v("p_actual_end")),
  };
  if (status === "ON_HOLD") {
    payload.pauses = [{ inicio: v("p_pause_start"), fim: v("p_pause_end") }];
  }
  return payload;
}


function iconFor(name) {
  const n = String(name || "").toLowerCase();
  if (n.includes("condom")) return "apartment";
  if (n.includes("industrial")) return "precision_manufacturing";
  if (n.includes("ponte") || n.includes("road")) return "road";
  return "engineering";
}

function displayReferencia(p) {
  const ref = String(p?.referencia || "").trim();
  return ref || "—";
}

function renderRow(p, idx = 1) {
  const progress = Math.max(0, Math.min(100, Number(p.physicalProgressPct || 0)));
  const barColor = statusBarColor(p.status);
  const numStr = String(idx).padStart(2, '0');

  const vazio = `<span class="fx2-mut">—</span>`;
  const visual = obraStatusVisual(p.status);
  return `
    <tr data-view-project="${p.id}" title="Abrir a obra">
      <td data-col="obra" style="white-space:normal">
        <div class="pg-obra group">
          <div style="width:40px;height:40px;min-width:40px" class="relative shrink-0 rounded-xl bg-slate-900 flex items-center justify-center shadow-lg shadow-black/5 group-hover:bg-[#2afc8d] transition-colors duration-300">
            <span class="material-symbols-outlined text-[#2afc8d] group-hover:text-slate-900 text-lg">${iconFor(p.name)}</span>
            <span class="absolute -top-1.5 -left-1.5 w-5 h-5 rounded-full bg-blue-600 text-white flex items-center justify-center text-[9px] font-black shadow-sm border-2 border-white">${numStr}</span>
          </div>
          <div class="min-w-0"><b style="text-transform:uppercase">${escapeHtml(p.name)}</b><div class="pg-ref">${escapeHtml(displayReferencia(p))}</div></div>
        </div>
      </td>
      <td data-col="cliente" style="white-space:normal">${p.client?.name ? escapeHtml(p.client.name) : vazio}</td>
      <td data-col="contacto" style="white-space:nowrap">${p.contact ? escapeHtml(p.contact) : vazio}</td>
      <td data-col="morada" style="white-space:normal">${p.location ? escapeHtml(p.location) : vazio}</td>
      <td data-col="orcamento" class="r"><b>${formatCurrency(p.budgetTotal || 0, p.currency)}</b></td>
      <td data-col="progresso"><div class="pg-bar"><div><div class="${barColor}" style="width:${progress}%"></div></div><span>${progress}%</span></div></td>
      <td data-col="estado"><span class="pg-pill ${visual.pill}"><i class="${visual.dot}"></i>${escapeHtml(obraEstadoLabel(p))}</span></td>
      <td class="r" style="white-space:nowrap">
        <button type="button" data-edit-project="${p.id}" class="pl-ico" title="Editar obra"><span class="material-symbols-outlined">edit</span></button>
        <button type="button" data-delete-project="${p.id}" data-name="${escapeHtml(p.name)}" class="pl-ico is-danger" title="Eliminar obra"><span class="material-symbols-outlined">delete</span></button>
      </td>
    </tr>
  `;
}

function renderGridItem(p, idx = 1) {
  const progress = Math.max(0, Math.min(100, Number(p.physicalProgressPct || 0)));
  const barColor = statusBarColor(p.status);
  const numStr = String(idx).padStart(2, '0');

  return `
    <div class="bg-white rounded-[2rem] border border-slate-100 p-8 hover:shadow-2xl hover:-translate-y-1 transition-all duration-300 group cursor-pointer relative overflow-hidden flex flex-col h-full" data-view-project="${p.id}">
      <div class="flex justify-between items-start mb-8">
        <div class="relative w-14 h-14 rounded-2xl bg-slate-900 flex items-center justify-center shadow-lg group-hover:bg-[#2afc8d] transition-colors duration-500">
          <span class="material-symbols-outlined text-[#2afc8d] group-hover:text-slate-900 text-2xl">${iconFor(p.name)}</span>
          <span class="absolute -top-2 -left-2 w-6 h-6 rounded-full bg-blue-600 text-white flex items-center justify-center text-[10px] font-black shadow-md border-2 border-white">
            ${numStr}
          </span>
        </div>
        <div class="flex flex-col items-end gap-2">
            ${renderStatusPill(p)}
            <span class="text-[10px] font-bold text-slate-400">${escapeHtml(displayReferencia(p))}</span>
        </div>
      </div>
      
      <div class="mb-8">
        <h3 class="text-lg font-bold uppercase text-slate-900 tracking-tight leading-tight group-hover:text-[#0d3fd1] transition-colors truncate" title="${escapeHtml(p.name)}">${escapeHtml(p.name)}</h3>
      </div>

      <div class="space-y-5 mb-auto">
        <div class="flex items-center gap-4">
          <div class="w-10 h-10 rounded-xl bg-slate-50 flex items-center justify-center text-slate-400 group-hover:bg-blue-50 group-hover:text-blue-600 transition-colors">
            <span class="material-symbols-outlined text-lg">person</span>
          </div>
          <div class="flex-1 min-w-0">
            <p class="text-[9px] font-black text-slate-400 uppercase tracking-widest leading-none mb-1">Cliente Responsável</p>
            <p class="text-sm font-bold text-slate-700 truncate" title="${escapeHtml(p.client?.name || "-")}">${escapeHtml(p.client?.name || "-")}</p>
          </div>
        </div>
        <div class="flex items-center gap-4">
          <div class="w-10 h-10 rounded-xl bg-slate-50 flex items-center justify-center text-slate-400 group-hover:bg-emerald-50 group-hover:text-emerald-600 transition-colors">
            <span class="material-symbols-outlined text-lg">location_on</span>
          </div>
          <div class="flex-1 min-w-0">
            <p class="text-[9px] font-black text-slate-400 uppercase tracking-widest leading-none mb-1">Localização Técnica</p>
            <p class="text-sm font-bold text-slate-700 truncate">${p.location || "-"}</p>
          </div>
        </div>
      </div>

      <div class="mt-8 pt-8 border-t border-slate-50">
        <div class="flex justify-between items-end mb-3">
          <div class="flex flex-col">
            <span class="text-[9px] font-black text-slate-400 uppercase tracking-widest mb-1">Orçamento</span>
            <span class="text-sm font-black text-slate-900">${formatCurrency(p.budgetTotal || 0, p.currency)}</span>
          </div>
          <div class="text-right">
             <span class="text-[10px] font-black text-slate-900 bg-slate-100 px-2 py-1 rounded-lg">${progress}%</span>
          </div>
        </div>
        <div class="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden">
          <div class="h-full ${barColor} transition-all duration-1000 shadow-[0_0_8px_rgba(0,0,0,0.1)]" style="width: ${progress}%"></div>
        </div>
      </div>

      <!-- Quick Actions -->
      <div class="absolute top-4 right-4 flex gap-1 opacity-0 group-hover:opacity-100 transition-all translate-x-4 group-hover:translate-x-0">
          <a href="./projectView.html?id=${p.id}&tab=orcamento_custo" onclick="event.stopPropagation()" title="Orçamento e Planeamento"
            class="h-9 w-9 bg-white shadow-xl rounded-xl flex items-center justify-center text-slate-400 hover:text-emerald-600 hover:scale-110 transition-all">
            <span class="material-symbols-outlined text-lg">account_balance</span>
          </a>
          <button data-edit-project="${p.id}" class="h-9 w-9 bg-white shadow-xl rounded-xl flex items-center justify-center text-slate-400 hover:text-blue-600 hover:scale-110 transition-all">
            <span class="material-symbols-outlined text-lg">edit</span>
          </button>
      </div>
    </div>
  `;
}

async function load() {
  const tbody = el("projectsTbody");
  const grid = el("projectsGrid");
  const tableContainer = el("projectsTableContainer");
  if (!tbody || !grid || !tableContainer) return;

  // Update UI Toggle State
  const isGrid = state.view === "grid";
  if (isGrid) {
    grid.classList.remove("hidden");
    tableContainer.classList.add("hidden");
    grid.innerHTML = `<div class="col-span-full p-20 text-center text-slate-400 font-bold animate-pulse">A carregar obras...</div>`;
    el("btnViewGrid").className = "w-10 h-full rounded-xl bg-slate-900 text-[#2afc8d] flex items-center justify-center shadow-lg";
    el("btnViewList").className = "w-10 h-full rounded-xl text-slate-400 flex items-center justify-center hover:text-slate-900 transition-colors";
  } else {
    grid.classList.add("hidden");
    tableContainer.classList.remove("hidden");
    tbody.innerHTML = renderLoadingRow(8);
    el("btnViewList").className = "w-10 h-full rounded-xl bg-slate-900 text-[#2afc8d] flex items-center justify-center shadow-lg";
    el("btnViewGrid").className = "w-10 h-full rounded-xl text-slate-400 flex items-center justify-center hover:text-slate-900 transition-colors";
  }

  const qs = new URLSearchParams({
    search: state.search,
    status: state.status,
    region: state.region,
    ...(state.dateFrom ? { dateFrom: new Date(state.dateFrom).toISOString() } : {}),
    page: String(state.page),
    pageSize: String(state.pageSize),
    sort: "created_asc"
  });

  const data = await apiRequest(`/projects?${qs.toString()}`);
  state.total = data.total || 0;
  const countEl = el("projectsCount");
  if (countEl) countEl.textContent = `${state.total} obra${state.total === 1 ? "" : "s"}`;

  if (!data.items?.length) {
    const emptyMsg = `Nenhuma obra encontrada.`;
    if (isGrid) grid.innerHTML = `<div class="col-span-full p-20 text-center text-slate-400 font-bold">${emptyMsg}</div>`;
    else tbody.innerHTML = `<tr><td colspan="8"><div class="finance-empty">${emptyMsg}</div></td></tr>`;
    return;
  }

  // preencher regiões a partir dos itens
  const regions = Array.from(new Set(data.items.map((p) => p.region).filter(Boolean))).sort();
  const sel = el("projectsRegion");
  if (sel && sel.options.length <= 1) {
    const cur = state.region;
    sel.innerHTML = `<option value="">Todas as regiões</option>` + regions.map((r) => `<option value="${r}">${r}</option>`).join("");
    sel.value = cur;
  }

  if (isGrid) {
    grid.innerHTML = data.items.map((p, i) => renderGridItem(p, (state.page - 1) * state.pageSize + i + 1)).join("");
  } else {
    tbody.innerHTML = data.items.map((p, i) => renderRow(p, (state.page - 1) * state.pageSize + i + 1)).join("");
    applyColumnVisibility();
  }

  renderPagination();

  // --- Recycle Bin ---
  const recycleContainerId = "projectsRecycleBin";
  let recycleContainer = el(recycleContainerId);
  if (!recycleContainer) {
    recycleContainer = document.createElement("div");
    recycleContainer.id = recycleContainerId;
    tableContainer.parentNode.insertBefore(recycleContainer, tableContainer.nextSibling);
  }

  try {
    const deletedData = await apiRequest(`/projects?includeDeleted=true&page=1&pageSize=100`);
    const deletedProjects = deletedData.items ? deletedData.items.filter(p => !p.active) : [];

    if (deletedProjects.length > 0) {
      recycleContainer.innerHTML = `
        <div class="mt-12 p-10 bg-slate-50 rounded-[2.5rem] border border-slate-100 border-dashed">
            <div class="flex items-center gap-4 mb-8">
                <div class="w-10 h-10 bg-slate-200 text-slate-500 rounded-xl flex items-center justify-center">
                    <span class="material-symbols-outlined text-xl">delete_sweep</span>
                </div>
                <div>
                    <h3 class="text-lg font-black text-slate-900 uppercase tracking-tighter">Reciclagem de Obras</h3>
                    <p class="text-[10px] font-black text-slate-400 uppercase tracking-widest">Obras eliminadas que podem ser restauradas</p>
                </div>
            </div>
            <div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
                ${deletedProjects.map(p => `
                <div class="bg-white p-5 rounded-2xl border border-slate-200 flex justify-between items-center opacity-70 hover:opacity-100 transition-opacity">
                    <div class="truncate mr-2">
                        <p class="font-bold text-slate-900 text-sm truncate" title="${escapeHtml(p.name)}">${escapeHtml(p.name)}</p>
                        <p class="text-[9px] font-bold text-slate-400 truncate">${escapeHtml(displayReferencia(p))}</p>
                    </div>
                    <div class="flex items-center gap-1 shrink-0">
                        <button onclick="window.restoreProject('${p.id}')" class="h-8 px-3 bg-emerald-50 text-emerald-600 rounded-lg text-[9px] font-black uppercase tracking-widest hover:bg-emerald-600 hover:text-white transition-all flex items-center gap-1">
                            <span class="material-symbols-outlined text-xs">restore</span> Restaurar
                        </button>
                        <button onclick="window.permanentDeleteProject('${p.id}', '${escapeHtml(p.name)}')" class="h-8 w-8 bg-red-50 text-red-500 rounded-lg flex items-center justify-center hover:bg-red-500 hover:text-white transition-all">
                            <span class="material-symbols-outlined text-xs">delete_forever</span>
                        </button>
                    </div>
                </div>
                `).join('')}
            </div>
        </div>
      `;
    } else {
      recycleContainer.innerHTML = "";
    }
  } catch (e) {
    console.error("Failed to load deleted projects", e);
  }
}

window.restoreProject = async (id) => {
  if (!confirm("Deseja restaurar esta obra?")) return;
  try {
    await apiRequest(`/projects/${encodeURIComponent(id)}/restore`, { method: "POST" });
    toast("Obra restaurada com sucesso", { type: "success" });
    load();
  } catch (error) {
    toast(error.message || "Erro ao restaurar", { type: "error" });
  }
};

window.permanentDeleteProject = async (id, name) => {
  if (!confirm(`ATENÇÃO: Deseja eliminar DEFINITIVAMENTE a obra "${name}"?\n\nEsta ação não pode ser desfeita. Serão apagados permanentemente: orçamento, planeamento, pagamentos, stock, armazéns, fundos de maneio e pedidos extra associados.`)) return;
  try {
    await apiRequest(`/projects/${encodeURIComponent(id)}/permanent`, { method: "DELETE" });
    toast("Obra eliminada permanentemente", { type: "info" });
    load();
  } catch (error) {
    toast(error.message || "Erro ao eliminar", { type: "error" });
  }
};

function wireFilters() {
  let t = null;
  el("projectsSearch")?.addEventListener("input", (e) => {
    state.search = e.target.value.trim();
    state.page = 1;
    if (t) window.clearTimeout(t);
    t = window.setTimeout(() => load().catch((err) => toast(err.message || "Erro ao carregar Gestão de Obras", { type: "error" })), 250);
  });
  el("projectsStatus")?.addEventListener("change", (e) => {
    state.status = e.target.value;
    state.page = 1;
    load().catch((err) => toast(err.message || "Erro ao carregar Gestão de Obras", { type: "error" }));
  });
  el("projectsRegion")?.addEventListener("change", (e) => {
    state.region = e.target.value;
    state.page = 1;
    load().catch((err) => toast(err.message || "Erro ao carregar Gestão de Obras", { type: "error" }));
  });
  el("projectsDateFrom")?.addEventListener("change", (e) => {
    state.dateFrom = e.target.value.trim();
    state.page = 1;
    load().catch((err) => toast(err.message || "Erro ao carregar Gestão de Obras", { type: "error" }));
  });

  // View Toggles
  el("btnViewGrid")?.addEventListener("click", () => {
    state.view = "grid";
    localStorage.setItem("ProjectGeral.view", "grid");
    load();
  });
  el("btnViewList")?.addEventListener("click", () => {
    state.view = "list";
    localStorage.setItem("ProjectGeral.view", "list");
    load();
  });

  // Escolha das colunas da tabela
  initColumnPicker();
}

function wireActions() {
  document.addEventListener("click", (e) => {
    // 1. Edit?
    const editId = e.target?.closest?.("[data-edit-project]")?.getAttribute?.("data-edit-project");
    if (editId) {
      openEdit(editId);
      return;
    }

    // 2. Delete?
    const deleteBtn = e.target?.closest?.("[data-delete-project]");
    if (deleteBtn) {
      const id = deleteBtn.getAttribute("data-delete-project");
      const name = deleteBtn.getAttribute("data-name");
      if (confirm(`Deseja enviar a obra "${name}" para a reciclagem?\n\nCentros de custo, armazéns, fundos de maneio e pedidos extra pendentes desta obra também serão reciclados ou cancelados.`)) {
        setButtonLoading(deleteBtn, true);
        apiRequest(`/projects/${encodeURIComponent(id)}`, { method: "DELETE" })
          .then(() => {
            toast("Obra movida para a reciclagem");
            load();
          })
          .catch((err) => {
            setButtonLoading(deleteBtn, false);
            toast("Erro ao eliminar obra", { type: "error" });
          });
      }
      return;
    }

    // 3. View? (Row Click)
    const viewId = e.target?.closest?.("[data-view-project]")?.getAttribute?.("data-view-project");
    if (viewId) {
      window.location.href = `./projectView.html?id=${encodeURIComponent(viewId)}`;
      return;
    }
  });

  el("addProjectBtn")?.addEventListener("click", () => openCreate());
}

async function openEdit(id) {
  const [data, clients] = await Promise.all([
    apiRequest(`/projects/${encodeURIComponent(id)}`),
    loadClients(),
  ]);
  const p = data.project;
  let currentTechnicians = Array.isArray(p.technicians) ? p.technicians : [];

  const clientOptions = [
    `<option value="">Sem cliente vinculado</option>`,
    ...clients.map(c => `<option value="${c.id}" ${p.clientId === c.id ? 'selected' : ''}>${escapeHtml(c.name)}</option>`)
  ].join("");

  const typeOptions = [
    ...TIPOS_OBRA,
    ...(p.projectType && !TIPOS_OBRA.includes(p.projectType) ? [p.projectType] : []),
  ];
  const projectTypesOptions = typeOptions
    .map((t) => `<option value="${escapeHtml(t)}" ${p.projectType === t ? "selected" : ""}>${escapeHtml(t)}</option>`)
    .join("");

  openModal({
    title: `Editar Obra: ${p.referencia || p.name}`,
    primaryLabel: "Salvar Alterações",
    dangerLabel: "Excluir Obra",
    onDanger: async ({ close }) => {
      if (!confirm(`Tem certeza que deseja enviar a obra "${p.name}" para a reciclagem?\n\nCentros de custo, armazéns, fundos de maneio e pedidos extra pendentes desta obra também serão reciclados ou cancelados.`)) return;
      await apiRequest(`/projects/${encodeURIComponent(id)}`, { method: "DELETE" });
      toast("Obra movida para a reciclagem", { type: "info" });
      close();
      await load();
    },
    contentHtml: `
      <div class="grid grid-cols-1 md:grid-cols-2 gap-4 max-h-[60vh] overflow-y-auto pr-2">
        <div><label class="block text-xs font-black uppercase tracking-widest text-slate-500 mb-2">Nome da obra</label><input id="p_name" class="w-full rounded-lg border-slate-300" value="${escapeHtml(p.name)}" /></div>
        <div><label class="block text-xs font-black uppercase tracking-widest text-slate-500 mb-2">Referência</label><input id="p_referencia" class="w-full rounded-lg border-slate-300" placeholder="Ex: NM/ADM/PROREDES/003/2025" value="${escapeHtml(p.referencia)}" /></div>
        <div><label class="block text-xs font-black uppercase tracking-widest text-slate-500 mb-2">Tipo de Obra</label><select id="p_type" class="w-full rounded-lg border-slate-300"><option value="">Selecione...</option>${projectTypesOptions}</select></div>
        <div><label class="block text-xs font-black uppercase tracking-widest text-slate-500 mb-2">Cliente</label><select id="p_client" class="w-full rounded-lg border-slate-300">${clientOptions}</select></div>
        <div><label class="block text-xs font-black uppercase tracking-widest text-slate-500 mb-2">Contacto</label><input id="p_contact" class="w-full rounded-lg border-slate-300" value="${escapeHtml(p.contact)}" /></div>
        
        <div class="col-span-1 md:col-span-2 mt-2"><h3 class="text-xs font-bold text-primary uppercase tracking-widest border-b border-outline-variant/20 pb-2 mb-2">Contratos e Direcção</h3></div>
        <div><label class="block text-xs font-black uppercase tracking-widest text-slate-500 mb-2">Empreiteiro</label><input id="p_empreiteiro" class="w-full rounded-lg border-slate-300" value="${escapeHtml(p.empreiteiro)}" /></div>
        <div><label class="block text-xs font-black uppercase tracking-widest text-slate-500 mb-2">Sub-Empreiteiro</label><input id="p_subempreiteiro" class="w-full rounded-lg border-slate-300" value="${escapeHtml(p.subempreiteiro)}" /></div>
        <div><label class="block text-xs font-black uppercase tracking-widest text-slate-500 mb-2">Director de Obra</label><input id="p_director" class="w-full rounded-lg border-slate-300" value="${escapeHtml(p.directorObra)}" /></div>
        <div><label class="block text-xs font-black uppercase tracking-widest text-slate-500 mb-2">Telefone do Dir.</label><input id="p_dir_phone" class="w-full rounded-lg border-slate-300" value="${escapeHtml(p.directorPhone)}" /></div>
        <div><label class="block text-xs font-black uppercase tracking-widest text-slate-500 mb-2">Email do Dir.</label><input id="p_dir_email" class="w-full rounded-lg border-slate-300" value="${escapeHtml(p.directorEmail)}" /></div>
        
        <div>
          <label class="block text-xs font-black uppercase tracking-widest text-slate-500 mb-2">Foto do Director</label>
          <div class="flex items-center gap-4 p-3 bg-slate-50 rounded-xl border border-dashed border-slate-300">
             <div class="w-12 h-12 rounded-full overflow-hidden bg-slate-200 border-2 border-white shadow-sm flex-shrink-0">
                <img id="p_dir_photo_preview" src="${p.directorPhoto ? getApiBaseUrl() + '/' + p.directorPhoto : '/assets/images/placeholder-user.png'}" class="w-full h-full object-cover"/>
             </div>
             <div class="flex-1">
                <input type="file" id="p_dir_photo_file" class="hidden" accept="image/*" />
                <button type="button" id="p_dir_photo_btn" class="px-3 py-1.5 bg-white border border-slate-200 rounded-lg text-[10px] font-black uppercase tracking-widest text-slate-600 hover:bg-slate-50 transition-colors">${p.directorPhoto ? 'Alterar Foto' : 'Selecionar Foto'}</button>
                <div id="p_dir_photo_status" class="text-[9px] font-bold text-slate-400 mt-1">PNG ou JPG (Max 5MB)</div>
                <input type="hidden" id="p_dir_photo_path" value="${escapeHtml(p.directorPhoto)}" />
             </div>
          </div>
        </div>
        <div class="col-span-1 md:col-span-2 mt-2">
          <div class="flex justify-between items-center border-b border-outline-variant/20 pb-2 mb-2">
            <h3 class="text-xs font-bold text-primary uppercase tracking-widest">Equipa Técnica Adicional</h3>
            <button type="button" id="add_technician_btn" class="px-3 py-1 bg-slate-100 hover:bg-slate-200 transition-colors rounded text-[10px] font-bold text-slate-600">+ Adicionar Técnico</button>
          </div>
          <div id="technicians_list" class="grid grid-cols-1 md:grid-cols-2 gap-4"></div>
        </div>

        <div class="col-span-1 md:col-span-2 mt-2"><h3 class="text-xs font-bold text-primary uppercase tracking-widest border-b border-outline-variant/20 pb-2 mb-2">Localização e Orçamento</h3></div>
        <div><label class="block text-xs font-black uppercase tracking-widest text-slate-500 mb-2">Local da obra / Região</label><input id="p_region" class="w-full rounded-lg border-slate-300" value="${escapeHtml(p.region)}" /></div>
        <div class="md:col-span-1"><label class="block text-xs font-black uppercase tracking-widest text-slate-500 mb-2">Morada</label><input id="p_location" class="w-full rounded-lg border-slate-300" value="${escapeHtml(p.location)}" /></div>
        <div><label class="block text-xs font-black uppercase tracking-widest text-slate-500 mb-2">Moeda</label><select id="p_currency" class="w-full rounded-lg border-slate-300"><option value="AOA" ${p.currency !== 'USD' ? 'selected' : ''}>Kz (Kwanza)</option><option value="USD" ${p.currency === 'USD' ? 'selected' : ''}>USD (Dólar)</option></select></div>
        <div><label class="block text-xs font-black uppercase tracking-widest text-slate-500 mb-2">Orçamento Total</label><input id="p_total" type="number" step="0.01" class="w-full rounded-lg border-slate-300" value="${p.budgetTotal}" /></div>
        <div><label class="block text-xs font-black uppercase tracking-widest text-slate-500 mb-2">Progresso (%)</label><input id="p_prog" type="number" min="0" max="100" class="w-full rounded-lg border-slate-300" value="${p.physicalProgressPct}" /></div>
        ${lifecycleFieldsHtml(p)}
        <div><label class="block text-xs font-black uppercase tracking-widest text-slate-500 mb-2">Início operacional</label><input id="p_start" type="date" class="w-full rounded-lg border-slate-300" value="${p.startDate ? p.startDate.split('T')[0] : ''}" /></div>
        <div><label class="block text-xs font-black uppercase tracking-widest text-slate-500 mb-2">Previsão Fim</label><input id="p_due" type="date" class="w-full rounded-lg border-slate-300" value="${p.dueDate ? p.dueDate.split('T')[0] : ''}" /></div>

        <div class="col-span-1 md:col-span-2 mt-2"><h3 class="text-xs font-bold text-primary uppercase tracking-widest border-b border-outline-variant/20 pb-2 mb-2">Segurança e Pessoal (HSE)</h3></div>
        <div><label class="block text-xs font-black uppercase tracking-widest text-slate-500 mb-2">Nº Funcionários Ativos</label><input id="p_staff" type="number" class="w-full rounded-lg border-slate-300" value="${p.activeStaffCount || 0}" /></div>
        <div><label class="block text-xs font-black uppercase tracking-widest text-slate-500 mb-2">Último Acidente</label><input id="p_last_accident" type="date" class="w-full rounded-lg border-slate-300" value="${p.lastAccidentDate ? p.lastAccidentDate.split('T')[0] : ''}" /></div>
      </div>
    `,
    onPrimary: async ({ close, panel }) => {
      const v = (id) => panel.querySelector(`#${id}`)?.value?.trim?.();
      const btn = panel.querySelector("[data-primary]");
      try {
        setButtonLoading(btn, true);
        await apiRequest(`/projects/${encodeURIComponent(id)}`, {
          method: "PATCH",
          body: {
            name: v("p_name"),
            clientId: v("p_client") || null,
            contact: v("p_contact") || null,
            region: v("p_region") || null,
            location: v("p_location") || null,
            currency: v("p_currency") || "AOA",
            budgetTotal: Number(v("p_total") || 0),
            physicalProgressPct: Number(v("p_prog") || 0),
            ...lifecyclePayload(v),
            startDate: toIsoDate(v("p_start")),
            dueDate: toIsoDate(v("p_due")),
            projectType: v("p_type") || null,
            empreiteiro: v("p_empreiteiro") || null,
            subempreiteiro: v("p_subempreiteiro") || null,
            directorObra: v("p_director") || null,
            directorPhone: v("p_dir_phone") || null,
            directorEmail: v("p_dir_email") || null,
            directorPhoto: v("p_dir_photo_path") || null,
            referencia: v("p_referencia") || null,
            technicians: currentTechnicians,
            activeStaffCount: Number(v("p_staff") || 0),
            lastAccidentDate: toIsoDate(v("p_last_accident")),
          },
        });
        toast("Obra atualizada com sucesso", { type: "success" });
        close();
        await load();
      } catch (err) {
        setButtonLoading(btn, false);
        toast(err.message || "Erro ao atualizar obra", { type: "error" });
      }
    },
    // Listen for file changes
    onRender: ({ panel }) => {
      bindLifecycleFields(panel);
      const fileInput = panel.querySelector("#p_dir_photo_file");
      const btn = panel.querySelector("#p_dir_photo_btn");
      const preview = panel.querySelector("#p_dir_photo_preview");
      const status = panel.querySelector("#p_dir_photo_status");
      const pathInput = panel.querySelector("#p_dir_photo_path");

      btn?.addEventListener("click", () => fileInput?.click());

      fileInput?.addEventListener("change", async () => {
        if (!fileInput.files.length) return;
        const file = fileInput.files[0];

        try {
          status.textContent = "A carregar...";
          status.className = "text-[9px] font-black text-blue-600 mt-1 animate-pulse";

          const result = await apiUpload(`/projects/${encodeURIComponent(id)}/director-photo`, {
            file,
            fieldName: "photo"
          });

          pathInput.value = result.photo;
          preview.src = `${getAssetUrl(result.photo)}?t=${Date.now()}`;
          status.textContent = "Foto atualizada!";
          status.className = "text-[9px] font-black text-emerald-600 mt-1";
          toast("Foto do director atualizada", { type: "success" });
        } catch (err) {
          status.textContent = "Erro no upload";
          status.className = "text-[9px] font-black text-red-600 mt-1";
          toast("Erro ao carregar foto", { type: "error" });
        }
      });

      // Render Technicians
      const list = panel.querySelector("#technicians_list");
      const renderTechnicians = () => {
        list.innerHTML = currentTechnicians.map((t, i) => `
          <div class="p-3 bg-slate-50 border border-slate-200 rounded-xl relative group">
            <button type="button" data-remove-tech="${i}" class="absolute top-2 right-2 text-red-400 hover:text-red-600 opacity-0 group-hover:opacity-100 transition-opacity material-symbols-outlined text-sm">delete</button>
            <div class="flex items-start gap-3">
              <div class="flex-shrink-0 flex flex-col items-center gap-2">
                <div class="w-10 h-10 rounded-full bg-slate-200 border border-white shadow-sm overflow-hidden flex-shrink-0">
                  <img src="${t.photo ? getApiBaseUrl() + '/' + t.photo : '/assets/images/placeholder-user.png'}" class="w-full h-full object-cover">
                </div>
                <input type="file" class="hidden" data-tech-photo-file="${i}" accept="image/*">
                <button type="button" data-tech-photo-btn="${i}" class="text-[9px] bg-white border border-slate-200 px-2 py-0.5 rounded text-slate-500 hover:bg-slate-100">Foto</button>
              </div>
              <div class="flex-1 space-y-2">
                <div><input type="text" data-tech-field="name" data-tech-idx="${i}" value="${escapeHtml(t.name)}" placeholder="Nome" class="w-full text-xs font-bold rounded border-slate-200 p-1.5 focus:ring-1 focus:ring-blue-500"/></div>
                <div><input type="text" data-tech-field="role" data-tech-idx="${i}" value="${escapeHtml(t.role)}" placeholder="Função (ex: Eng. Eletrotécnico)" class="w-full text-[10px] rounded border-slate-200 p-1.5"/></div>
                <div class="grid grid-cols-2 gap-2">
                  <input type="text" data-tech-field="phone" data-tech-idx="${i}" value="${escapeHtml(t.phone)}" placeholder="Telefone" class="w-full text-[10px] rounded border-slate-200 p-1.5"/>
                  <input type="text" data-tech-field="email" data-tech-idx="${i}" value="${escapeHtml(t.email)}" placeholder="Email" class="w-full text-[10px] rounded border-slate-200 p-1.5"/>
                </div>
              </div>
            </div>
          </div>
        `).join("");
      };

      panel.querySelector("#add_technician_btn").addEventListener("click", () => {
        currentTechnicians.push({ name: "", role: "", phone: "", email: "", photo: "" });
        renderTechnicians();
      });

      list.addEventListener("input", (e) => {
        if (e.target.matches("[data-tech-field]")) {
          const idx = e.target.getAttribute("data-tech-idx");
          const field = e.target.getAttribute("data-tech-field");
          currentTechnicians[idx][field] = e.target.value;
        }
      });

      list.addEventListener("click", (e) => {
        if (e.target.matches("[data-remove-tech]")) {
          const idx = e.target.getAttribute("data-remove-tech");
          currentTechnicians.splice(idx, 1);
          renderTechnicians();
        }
        if (e.target.matches("[data-tech-photo-btn]")) {
          const idx = e.target.getAttribute("data-tech-photo-btn");
          list.querySelector(`[data-tech-photo-file="${idx}"]`).click();
        }
      });

      list.addEventListener("change", async (e) => {
        if (e.target.matches("[data-tech-photo-file]")) {
          const idx = e.target.getAttribute("data-tech-photo-file");
          if (!e.target.files.length) return;
          try {
            toast("A carregar foto do técnico...", { type: "info" });
            const result = await apiUpload(`/projects/${encodeURIComponent(id)}/technician-photo`, {
              file: e.target.files[0],
              fieldName: "photo"
            });
            currentTechnicians[idx].photo = result.photo;
            renderTechnicians();
            toast("Foto do técnico atualizada", { type: "success" });
          } catch (err) {
            toast("Erro ao carregar foto", { type: "error" });
          }
        }
      });

      renderTechnicians();
    }
  });
}

async function openCreate() {
  const [clients, contacts] = await Promise.all([loadClients(), loadContacts()]);

  openModal({
    title: "Cadastrar nova obra",
    primaryLabel: "Guardar Obra",
    contentHtml: `<form class="registry-form obra-form" id="obraCreateForm" novalidate>
      ${obraFormSectionsHtml({ clients, contacts })}
    </form>`,
    onRender: ({ overlay, panel }) => {
      overlay.classList.remove("items-center", "p-4");
      overlay.classList.add("items-start", "p-3", "md:p-6");
      panel.classList.remove("max-w-[640px]", "max-h-[90vh]");
      panel.classList.add("project-create-modal");
      const body = panel.querySelector("[data-body]");
      body?.classList.add("project-create-body");
      body?.classList.remove("px-8", "pb-8");
      const form = panel.querySelector("#obraCreateForm");
      bindObraForm(form);
      form?.addEventListener("submit", (event) => {
        event.preventDefault();
        panel.querySelector("[data-primary]")?.click();
      });
    },
    onPrimary: async ({ close, panel }) => {
      const form = panel.querySelector("#obraCreateForm");
      const btn = panel.querySelector("[data-primary]");
      try {
        setButtonLoading(btn, true);
        await apiRequest("/projects", {
          method: "POST",
          body: obraFormCreatePayload(form, contacts),
        });
        toast("Obra criada com sucesso", { type: "success" });
        close();
        state.page = 1;
        await load();
      } catch (err) {
        setButtonLoading(btn, false);
        toast(err.message || "Erro ao criar obra", { type: "error" });
      }
    },
  });
}

async function init() {
  const ok = await guardPageAccess("obras", "view");
  if (!ok) return;

  initMobileMenu();
  wireLogout();
  wireUsersNav();
  await initPermissionLayer();
  wireFilters();
  wireActions();
  await load();
}

init().catch((err) => toast(err.message || "Falha ao carregar Gestão de Obras. Verifique login/API.", { type: "error" }));
