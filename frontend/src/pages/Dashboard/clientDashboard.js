import { apiRequest, getApiBaseUrl, getAssetUrl } from "../../services/api.js";
import { checkAuth } from "../../services/auth.js";
import { wireLogout, wireUsersNav } from "../../shared/session.js";
import { mountAppHeader } from "../../shared/appHeader.js";
import { installPortalDemo } from "../../shared/portalDemo.js";

installPortalDemo();

checkAuth({ allowedRoles: ["cliente", "admin", "operador", "user"] });
import { formatCurrencyKZ, formatCurrency, formatDateBR, getExchangeRate } from "../../shared/format.js";
import { toast, initMobileMenu, setButtonLoading, openModal, escapeHtml, renderProductImageThumb } from "../../shared/ui.js";
import {
  parseStockMovementLogistics,
  buildStockMovementDetailHtml,
  buildStockInventoryOnlyHtml,
  computeStockTotals,
  pickPrimaryEntryMovement,
  filterLogisticsEntries,
} from "../../shared/stockDetail.js";
import {
  initPermissionLayer,
  activateFirstVisibleProjectTab,
  activateFirstVisibleStockSubtab,
  getVisibleTabTriggers,
} from "../../shared/permissions.js";
import {
  buildContractualReportData,
  exportContractualReportPdf,
  exportContractualReportExcel,
  safeFilePart,
} from "../../shared/contractualReportExport.js";
import {
  openGalleryLightbox,
  closeGalleryLightbox,
  initGalleryLightboxActions,
  galleryPhotoTitle,
} from "../../shared/galleryLightbox.js";

const STOCK_ENTRY_TYPES = new Set(["ENTRY", "TRANSFER_IN", "ENTRADA"]);

function isStockEntryMovement(m) {
  return STOCK_ENTRY_TYPES.has(m.type);
}

/** Cliente: apenas materiais / consumíveis no armazém (sem ferramentas nem equipamentos). */
function isClientStockMaterialProduct(product) {
  const cat = (product?.category || "").toUpperCase();
  return cat === "MATERIAL" || cat === "CONSUMABLE" || cat === "BT" || cat === "MT";
}

function isClientVisibleStockMovement(m) {
  return isStockEntryMovement(m) && isClientStockMaterialProduct(m?.product);
}

/**
 * Total recebido de um material. O servidor agrega o histórico completo; a lista de
 * movimentos é apenas um extracto recente e só serve de recurso se o total faltar.
 */
function clientReceivedTotal(item, entryMovements = []) {
  if (item?.totalIn != null) return Number(item.totalIn || 0);
  return entryMovements
    .filter(
      (m) =>
        m.productId === item?.productId &&
        String(m.warehouseId || "") === String(item?.warehouseId || "")
    )
    .reduce((acc, m) => acc + Number(m.quantity || 0), 0);
}

let stockPageData = { summary: [], movements: [] };

let dashboardData = null;
let charts = {
  finances: null,
  stock: null,
  progress: null,
  safety: null
};

let state = {
  projectId: null,
  startDate: "",
  endDate: "",
  activeTab: "dashboard",
  currentFolderId: null,
  breadcrumbs: [],
  files: [],
  photos: [],
  progressTasks: [],
  galleryObraStartDate: "",
  galleryObraEndDate: "",
  galleryObraMaterial: "all",
  galleryCampoStartDate: "",
  galleryCampoEndDate: "",
  galleryCampoMaterial: "all",
  stockSubTab: "history",
  stockFilters: {
    search: "",
  },
  selectedStockWarehouseId: null,
  collapsedTables: JSON.parse(localStorage.getItem("InfoCliente.clientCollapsedTables") || "{}")
};

async function loadDashboardData() {
  try {
    let url = "/dashboard/client-summary";
    const params = new URLSearchParams();
    if (state.startDate) params.append("start", state.startDate);
    if (state.endDate) params.append("end", state.endDate);
    if (params.toString()) url += `?${params.toString()}`;

    dashboardData = await apiRequest(url);

    // Prioridade para a obra selecionada na tela de boas-vindas
    const savedProjectId = localStorage.getItem("selected_project_id");
    if (savedProjectId && dashboardData.projects.find(p => p.id === savedProjectId)) {
      state.projectId = savedProjectId;
      localStorage.removeItem("selected_project_id"); // Limpar após uso
    } else if ((!state.projectId || state.projectId === "all") && dashboardData.projects && dashboardData.projects.length > 0) {
      state.projectId = dashboardData.projects[0].id;
    }

    renderDashboard(state.projectId);

    // Update select filter if it still exists (fallback)
    const select = document.getElementById("projectFilter");
    if (select) {
      if (select.options.length === 0) {
        dashboardData.projects.forEach(p => {
          const opt = document.createElement("option");
          opt.value = p.id;
          opt.textContent = p.name;
          select.appendChild(opt);
        });
      }
      select.value = state.projectId;
      syncProjectPicker();
    }

    if (state.activeTab === "arquivos" && state.projectId !== "all") {
      await loadFiles();
    }
    if (state.activeTab === "galeria-obra" && state.projectId !== "all") {
      await loadPhotos();
    }
    if (state.activeTab === "galeria-campo" && state.projectId !== "all") {
      await loadPhotos();
    }

  } catch (err) {
    toast("Não foi possível carregar os dados.", { type: "error" });
    console.error(err);
  }
}

async function renderDashboard(projectId) {
  const data = !projectId
    ? dashboardData
    : filterDataByProject(projectId);

  if (!data) return;

  await updateMetrics(data);
  renderStockChart(data.stock);

  if (projectId) {
    loadProgressBreakdown(projectId);
  } else {
    document.getElementById("progressBreakdownTbody").innerHTML = `<tr><td colspan="4" class="p-8 text-center text-sm font-bold text-slate-400">Selecione uma obra no filtro acima para ver os detalhes</td></tr>`;
  }

  updateTabUI();
}

function updateTabUI() {
  // Role-based visibility
  const user = JSON.parse(localStorage.getItem("InfoCliente.user") || "{}");
  if (user.role === "cliente") {
    const campoBtn = document.querySelector('[data-tab-trigger="galeria-campo"]');
    if (campoBtn) campoBtn.classList.add("hidden");
    if (state.activeTab === "galeria-campo") state.activeTab = "galeria-obra";
  }

  const activeBtn = document.querySelector(`[data-tab-trigger="${state.activeTab}"]`);
  if (activeBtn?.dataset.permDenied === "true" || activeBtn?.classList.contains("hidden")) {
    const visible = getVisibleTabTriggers("[data-tab-trigger]");
    if (visible.length) {
      state.activeTab = visible[0].getAttribute("data-tab-trigger");
    }
  }

  document.querySelectorAll(".tab-content").forEach(el => el.classList.add("hidden"));
  document.getElementById(`tab-${state.activeTab}`)?.classList.remove("hidden");

  document.querySelectorAll("[data-tab-trigger]").forEach(btn => {
    btn.classList.toggle(
      "is-active",
      btn.getAttribute("data-tab-trigger") === state.activeTab
    );
  });

  const sectionLabels = {
    dashboard: "Resumo Executivo",
    arquivos: "Documentação",
    obra: "Obra",
    stock: "Armazém",
    "galeria-obra": "Galeria da Obra",
    "galeria-campo": "Galeria do Armazém",
    equipa: "Contactos",
  };
  const sectionLabel = document.getElementById("currentSectionLabel");
  if (sectionLabel) {
    sectionLabel.textContent = sectionLabels[state.activeTab] || "Portal";
  }

  const btnUpload = document.getElementById("btnUploadFile");
  if (state.activeTab === "arquivos") {
    if (state.projectId === "all") {
      if (btnUpload) btnUpload.classList.add("hidden");
      const filesList = document.getElementById("filesList");
      if (filesList) {
        filesList.innerHTML = `<div class="cd-empty"><span class="material-symbols-outlined">folder_off</span><p>Nenhuma obra selecionada</p><span>Escolha uma obra no filtro acima para ver os arquivos.</span></div>`;
      }
    } else {
      if (btnUpload) btnUpload.classList.remove("hidden");
      // loadFiles() is called elsewhere or here
      loadFiles();
    }
  }

  if (state.activeTab === "galeria-obra") {
    if (state.projectId === "all") {
      document.getElementById("galleryObraContainer").innerHTML = `<div class="col-span-full p-8 text-center text-sm font-bold text-slate-400">Selecione uma obra no filtro acima para ver a galeria.</div>`;
    } else {
      loadPhotos();
    }
  }

  if (state.activeTab === "galeria-campo") {
    if (state.projectId === "all") {
      document.getElementById("galleryCampoContainer").innerHTML = `<div class="col-span-full p-8 text-center text-sm font-bold text-slate-400">Selecione uma obra no filtro acima para ver a galeria técnica.</div>`;
    } else {
      loadPhotos();
    }
  }

  if (state.activeTab === "stock" && dashboardData) {
    loadStock();
  }

  if (state.activeTab === "obra" && dashboardData) {
    loadProgressBreakdown(state.projectId);
    loadProgressHistoryData();
  }
  updateStockRequestsBadge();
}

function filterDataByProject(pid) {
  if (!dashboardData) return null;
  const p = dashboardData.projects.find(x => x.id === pid);
  if (!p) return dashboardData;

  return {
    financials: {
      totalContract: p.budget,
      totalPaid: p.paid,
      totalDebt: p.debt
    },
    overallProgress: p.progress,
    projects: [p],
    stock: dashboardData.stock
  };
}

async function updateMetrics(data) {
  const { financials, projects } = data;

  // Se tivermos um projecto selecionado (que não seja "all")
  const currentProject = projects.length === 1 ? projects[0] : null;

  const projNameEl = document.getElementById("currentProjectName");
  if (projNameEl) {
    projNameEl.textContent = currentProject ? currentProject.name : "Visão Consolidada (Todos)";
  }

  const projectCurrency = currentProject ? (currentProject.currency || "AOA") : "AOA";
  const exchangeRate = await getExchangeRate();

  const setMetric = (id, value, primaryCurrency) => {
    const el = document.getElementById(id);
    const secEl = document.getElementById(id + "Secondary");
    if (!el) return;

    el.textContent = formatCurrency(value, primaryCurrency);

    if (secEl) {
      const secondaryCurrency = primaryCurrency === "USD" ? "AOA" : "USD";
      const convertedValue = primaryCurrency === "USD" ? value * exchangeRate : value / exchangeRate;
      secEl.textContent = formatCurrency(convertedValue, secondaryCurrency);
    }
  };

  setMetric("metricTotalContract", financials.totalContract, projectCurrency);
  setMetric("metricTotalPaid", financials.totalPaid, projectCurrency);
  setMetric("metricDebt", financials.totalDebt, projectCurrency);

  // Payment Progress
  const paymentPct = financials.totalContract > 0
    ? (financials.totalPaid / financials.totalContract) * 100
    : 0;

  const metricPayment = document.getElementById("metricPaymentProgress");
  if (metricPayment) metricPayment.textContent = `${paymentPct.toFixed(2)}%`;

  const paymentLine = document.getElementById("paymentProgressLine");
  if (paymentLine) paymentLine.style.width = `${paymentPct}%`;

  renderExecutiveHero(currentProject, data);
  renderProjectFacts(currentProject);

  // Director Info (if on "Resumo da obra" tab or just update anyway)
  renderDirectorInfo(currentProject);

  // Safety & Staff Analytics
  renderSafetyAnalytics(data);
}

function formatProjectPlace(location, region) {
  const base = String(location || "").trim();
  const extra = String(region || "").trim();
  if (!base) return extra;
  if (!extra) return base;
  return base.toLowerCase().includes(extra.toLowerCase()) ? base : `${base} · ${extra}`;
}

function formatExecutiveDate(value) {
  if (!value) return "—";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "—";
  const months = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
  return `${String(d.getDate()).padStart(2, "0")} ${months[d.getMonth()]} ${d.getFullYear()}`;
}

/** Preenche o destaque (hero) do Resumo Executivo: identidade, prazos e avanço. */
function renderExecutiveHero(project, data) {
  const progressRaw = project
    ? Number(project.progress || 0)
    : Number(data?.overallProgress || 0);
  const progress = Math.max(0, Math.min(100, Math.round(progressRaw)));

  const ring = document.getElementById("heroProgressRing");
  if (ring) ring.style.setProperty("--p", String(progress));

  const ringValue = document.getElementById("heroProgressValue");
  if (ringValue) ringValue.textContent = `${progress}%`;

  const note = document.getElementById("heroProgressNote");
  if (note) {
    note.textContent = project
      ? "Avanço físico registado na obra"
      : "Média do avanço físico de todas as obras";
  }

  const locationEl = document.getElementById("heroLocation");
  if (locationEl) {
    const place = project ? formatProjectPlace(project.location, project.region) : "";
    locationEl.textContent = place || "Localização por definir";
  }

  const referenceEl = document.getElementById("heroReference");
  if (referenceEl) referenceEl.textContent = project?.referencia || "Sem referência";

  const contractorEl = document.getElementById("heroContractor");
  if (contractorEl) contractorEl.textContent = project?.empreiteiro || "Empreiteiro por definir";

  const startEl = document.getElementById("heroStartDate");
  if (startEl) startEl.textContent = formatExecutiveDate(project?.startDate);

  const dueEl = document.getElementById("heroDueDate");
  if (dueEl) dueEl.textContent = formatExecutiveDate(project?.dueDate);

  const due = project?.dueDate ? new Date(project.dueDate) : null;
  const hasDue = due && !Number.isNaN(due.getTime());
  const isDone = progress >= 100;
  const daysLeft = hasDue
    ? Math.ceil((due.getTime() - Date.now()) / (1000 * 60 * 60 * 24))
    : null;
  const isLate = !isDone && daysLeft !== null && daysLeft < 0;

  const statusEl = document.getElementById("heroStatus");
  if (statusEl) {
    const tone = isDone ? "done" : isLate ? "late" : "progress";
    const label = isDone ? "Concluída" : isLate ? "Prazo excedido" : "Em execução";
    statusEl.className = `cd-status cd-status--${tone}`;
    statusEl.innerHTML = `<span class="cd-status__dot" aria-hidden="true"></span>${label}`;
  }

  const deadlineEl = document.getElementById("heroDeadline");
  if (deadlineEl) {
    let text = "Sem prazo definido";
    let tone = "";
    if (isDone) {
      text = "Obra concluída";
      tone = "is-done";
    } else if (daysLeft !== null) {
      if (daysLeft > 0) {
        text = `Faltam ${daysLeft} ${daysLeft === 1 ? "dia" : "dias"}`;
      } else if (daysLeft === 0) {
        text = "Termina hoje";
      } else {
        text = `Excedido há ${Math.abs(daysLeft)} ${Math.abs(daysLeft) === 1 ? "dia" : "dias"}`;
        tone = "is-late";
      }
    }
    deadlineEl.textContent = text;
    deadlineEl.className = `cd-hero__meta-value cd-hero__deadline ${tone}`.trim();
  }
}

function renderProjectFacts(project) {
  const setFact = (id, value) => {
    const el = document.getElementById(id);
    if (el) el.textContent = value || "—";
  };

  setFact(
    "factLocation",
    project ? formatProjectPlace(project.location, project.region) : "Visão consolidada de todas as obras"
  );
  setFact("factReference", project?.referencia || (project ? "Sem referência" : "—"));
  setFact("factContractor", project?.empreiteiro || (project ? "Empreiteiro por definir" : "—"));
  setFact("factStart", formatExecutiveDate(project?.startDate));
  setFact("factDue", formatExecutiveDate(project?.dueDate));
  setFact("factDirector", project?.director?.name || "—");
}

function syncProjectPicker() {
  const select = document.getElementById("projectFilter");
  const valueEl = document.getElementById("projectPickerValue");
  const btn = document.getElementById("projectPickerBtn");
  if (!select || !valueEl) return;
  const selected = select.options[select.selectedIndex];
  valueEl.textContent = selected?.textContent || "Selecione uma obra";
  if (btn) {
    btn.setAttribute("aria-label", `Obra em análise: ${selected?.textContent || "nenhuma"}. Alterar obra`);
  }
}

function closeProjectPicker() {
  const overlay = document.getElementById("projectPickerModal");
  if (!overlay) return;
  if (overlay._onKey) document.removeEventListener("keydown", overlay._onKey);
  overlay.classList.add("is-closing");
  document.getElementById("projectPickerBtn")?.setAttribute("aria-expanded", "false");
  document.body.style.overflow = "";
  setTimeout(() => overlay.remove(), 180);
  document.getElementById("projectPickerBtn")?.focus({ preventScroll: true });
}

function openProjectPicker() {
  const existing = document.getElementById("projectPickerModal");
  if (existing) return;

  const projects = Array.isArray(dashboardData?.projects) ? dashboardData.projects : [];
  const current = state.projectId;

  const overlay = document.createElement("div");
  overlay.id = "projectPickerModal";
  overlay.className = "cd-picker-modal";
  overlay.innerHTML = `
    <div class="cd-picker-modal__box" role="dialog" aria-modal="true" aria-labelledby="projectPickerTitle">
      <header class="cd-picker-modal__head">
        <div>
          <span class="cd-picker-modal__eyebrow">Obra em análise</span>
          <h3 id="projectPickerTitle">Escolher obra</h3>
        </div>
        <button type="button" class="cd-picker-modal__close" data-picker-close aria-label="Fechar">
          <span class="material-symbols-outlined">close</span>
        </button>
      </header>
      <div class="cd-picker-modal__list" role="listbox" aria-label="Obras disponíveis">
        ${projects.length ? projects.map((p) => {
          const progress = Math.max(0, Math.min(100, Math.round(Number(p.progress || 0))));
          const meta = [formatProjectPlace(p.location, p.region), p.referencia].filter(Boolean).join(" · ");
          return `<button type="button" class="cd-obra-option ${p.id === current ? "is-active" : ""}"
              data-project-id="${escapeHtml(p.id)}" role="option" aria-selected="${p.id === current}">
            <span class="cd-obra-option__icon material-symbols-outlined">apartment</span>
            <span class="cd-obra-option__body">
              <span class="cd-obra-option__name">${escapeHtml(p.name)}</span>
              <span class="cd-obra-option__meta">${escapeHtml(meta || "Sem localização")}</span>
            </span>
            <span class="cd-obra-option__progress" aria-hidden="true">
              <strong>${progress}%</strong>
              <span class="cd-obra-option__bar"><i style="width:${progress}%"></i></span>
            </span>
            <span class="material-symbols-outlined cd-obra-option__check">check_circle</span>
          </button>`;
        }).join("") : `<p class="cd-picker-modal__empty">Sem obras disponíveis.</p>`}
      </div>
    </div>`;

  document.body.appendChild(overlay);
  document.body.style.overflow = "hidden";
  document.getElementById("projectPickerBtn")?.setAttribute("aria-expanded", "true");

  const close = () => closeProjectPicker();
  overlay.addEventListener("click", (event) => {
    if (event.target === overlay) close();
  });
  overlay.querySelector("[data-picker-close]")?.addEventListener("click", close);
  overlay.querySelectorAll("[data-project-id]").forEach((option) => {
    option.addEventListener("click", () => {
      const select = document.getElementById("projectFilter");
      if (select) {
        select.value = option.dataset.projectId;
        select.dispatchEvent(new Event("change", { bubbles: true }));
      }
      close();
    });
  });

  requestAnimationFrame(() => {
    overlay.classList.add("is-open");
    (overlay.querySelector(".cd-obra-option.is-active") || overlay.querySelector("[data-project-id]"))?.focus({
      preventScroll: true,
    });
  });

  const onKey = (event) => {
    if (event.key === "Escape") close();
  };
  overlay._onKey = onKey;
  document.addEventListener("keydown", onKey);
}

function wireProjectPicker() {
  document.getElementById("projectPickerBtn")?.addEventListener("click", openProjectPicker);
  syncProjectPicker();
}

function initialsFromName(name) {
  const parts = String(name || "")
    .replace(/^(eng\.?º?|engª|dr\.?|dra\.?|sr\.?|sra\.?)\s+/i, "")
    .split(/\s+/)
    .filter(Boolean);
  if (!parts.length) return "—";
  return (parts[0][0] + (parts[1]?.[0] || "")).toUpperCase();
}

function contactAction({ href, icon, value }) {
  const text = value || "Por definir";
  if (!href || !value) {
    return `<span class="cd-contact__action is-disabled">
      <span class="material-symbols-outlined">${icon}</span>
      <span>${escapeHtml(text)}</span>
    </span>`;
  }
  return `<a class="cd-contact__action" href="${escapeHtml(href)}">
    <span class="material-symbols-outlined">${icon}</span>
    <span>${escapeHtml(text)}</span>
  </a>`;
}

function renderDirectorInfo(project) {
  const nameEl = document.getElementById("directorName");
  const photoEl = document.getElementById("directorPhoto");
  const initialsEl = document.getElementById("directorInitials");
  const phoneLink = document.getElementById("directorPhoneLink");
  const emailLink = document.getElementById("directorEmailLink");

  if (!nameEl) return;

  const director = project?.director || null;
  const directorName = director?.name || "Eng. Por Atribuir";
  nameEl.textContent = directorName;
  if (initialsEl) initialsEl.textContent = initialsFromName(directorName);

  if (photoEl) {
    if (director?.photo) {
      photoEl.src = getAssetUrl(director.photo);
      photoEl.classList.remove("hidden");
      if (initialsEl) initialsEl.classList.add("hidden");
    } else {
      photoEl.classList.add("hidden");
      if (initialsEl) initialsEl.classList.remove("hidden");
    }
  }

  const phone = director?.phone || "";
  const email = director?.email || "";
  const phoneEl = document.getElementById("directorPhone");
  const emailEl = document.getElementById("directorEmail");
  if (phoneEl) phoneEl.textContent = phone || "—";
  if (emailEl) emailEl.textContent = email || "—";

  if (phoneLink) {
    if (phone) {
      phoneLink.href = `tel:${phone.replace(/\s+/g, "")}`;
      phoneLink.classList.remove("is-disabled");
    } else {
      phoneLink.removeAttribute("href");
      phoneLink.classList.add("is-disabled");
    }
  }
  if (emailLink) {
    if (email) {
      emailLink.href = `mailto:${email}`;
      emailLink.classList.remove("is-disabled");
    } else {
      emailLink.removeAttribute("href");
      emailLink.classList.add("is-disabled");
    }
  }

  const technicians = Array.isArray(project?.technicians) ? project.technicians : [];
  const techContainer = document.getElementById("techTeamContainer");
  const techCount = document.getElementById("techTeamCount");
  const headline = document.getElementById("contactsHeadline");

  if (headline) {
    const total = 1 + technicians.length;
    headline.textContent = `${total} ${total === 1 ? "contacto" : "contactos"} nesta obra`;
  }
  if (techCount) {
    techCount.textContent = technicians.length
      ? `${technicians.length} ${technicians.length === 1 ? "pessoa" : "pessoas"}`
      : "Sem equipa registada";
  }

  if (techContainer) {
    if (!technicians.length) {
      techContainer.innerHTML = `<div class="cd-empty cd-empty--compact">
        <span class="material-symbols-outlined">group_off</span>
        <p>Sem equipa técnica registada</p>
        <span>A equipa de acompanhamento aparece aqui quando for associada à obra.</span>
      </div>`;
      return;
    }

    techContainer.innerHTML = technicians
      .map((t) => {
        const name = t.name || "Técnico";
        const phoneValue = t.phone || "";
        const emailValue = t.email || "";

        return `<article class="cd-contact">
          <div class="cd-contact__top">
            <div class="cd-contact__avatar">
              <span class="cd-contact__initials">${escapeHtml(initialsFromName(name))}</span>
              ${t.photo ? `<img src="${getAssetUrl(t.photo)}" alt="${escapeHtml(name)}" loading="lazy" />` : ""}
            </div>
            <div class="cd-contact__id">
              <h4 class="cd-contact__name">${escapeHtml(name)}</h4>
              <p class="cd-contact__role">${escapeHtml(t.role || "Técnico")}</p>
            </div>
          </div>
          <div class="cd-contact__actions">
            ${contactAction({
              href: phoneValue ? `tel:${phoneValue.replace(/\s+/g, "")}` : "",
              icon: "call",
              value: phoneValue,
            })}
            ${contactAction({
              href: emailValue ? `mailto:${emailValue}` : "",
              icon: "mail",
              value: emailValue,
            })}
          </div>
        </article>`;
      })
      .join("");
  }
}



function renderStockChart(stock) {
  // Não é mais usada para render — os dados do stock são carregados via API direta
}

async function loadStock() {
  const headlineEl = document.getElementById("stockHeadline");

  if (!state.projectId || state.projectId === "all") {
    renderStockSummaryCards([], []);
    renderStockMovements([]);
    renderStockInventory([], []);
    if (headlineEl) headlineEl.textContent = "Selecione uma obra para ver o armazém";
    return;
  }

  const historyTbody = document.getElementById("stockMovementsTbody");
  const inventoryTbody = document.getElementById("stockInventoryTbody");
  const galleryContainer = document.getElementById("stockGalleryContainer");

  const summaryContainer = document.getElementById("stockSummary");
  const headline = document.getElementById("stockHeadline");
  if (summaryContainer) summaryContainer.innerHTML = stockSummarySkeleton();
  if (headline) headline.textContent = "A carregar armazém…";
  if (historyTbody) historyTbody.innerHTML = stockTableSkeleton(5);
  if (inventoryTbody) inventoryTbody.innerHTML = stockTableSkeleton(6);

  try {
    const { items: warehouses } = await apiRequest("/warehouses");
    const projectWarehouses = warehouses.filter(
      (w) => w.projectId === state.projectId && w.type === "SITE"
    );
    const hasMultipleWarehouses = projectWarehouses.length > 1;

    if (!projectWarehouses.length) {
      stockPageData = { summary: [], movements: [] };
      state.selectedStockWarehouseId = null;
      renderStockSummaryCards([], []);
      renderStockWarehouseSelector([], null);
      renderStockMovements([]);
      renderStockInventory([], []);
      renderStockGallery([]);
      return;
    }

    if (!state.selectedStockWarehouseId || !projectWarehouses.some((w) => w.id === state.selectedStockWarehouseId)) {
      state.selectedStockWarehouseId = projectWarehouses[0].id;
    }
    const projectWarehouse = projectWarehouses.find((w) => w.id === state.selectedStockWarehouseId) || projectWarehouses[0];

    const movementsUrl = projectWarehouse
      ? `/stock/movements?warehouseId=${encodeURIComponent(projectWarehouse.id)}`
      : `/stock/movements?projectId=${state.projectId}`;

    const balanceUrl = projectWarehouse
      ? `/stock/project/${state.projectId}/balance?warehouseId=${encodeURIComponent(projectWarehouse.id)}`
      : `/stock/project/${state.projectId}/balance`;

    const [balanceRes, movementsRes, photosRes] = await Promise.all([
      apiRequest(balanceUrl),
      apiRequest(movementsUrl),
      apiRequest(`/projects/${state.projectId}/photos`)
    ]);

    const summaryItems = (balanceRes.items || []).filter((item) =>
      isClientStockMaterialProduct(item?.product)
    );
    const movements = (movementsRes.items || []).filter(isClientVisibleStockMovement);
    const photos = photosRes.items || [];

    stockPageData = { summary: summaryItems, movements };

    renderStockSummaryCards(summaryItems, movements);
    renderStockWarehouseSelector(projectWarehouses, hasMultipleWarehouses ? projectWarehouse.id : null);
    renderStockMovements(movements);
    renderStockInventory(summaryItems, movements);
    renderStockGallery(photos);

  } catch (err) {
    console.error("Erro ao carregar stock", err);
    toast("Erro ao carregar dados de stock", { type: "error" });
  }
}

function renderStockSummaryCards(summary, movements) {
  const container = document.getElementById("stockSummary");
  if (!container) return;

  const entryMovements = filterLogisticsEntries(movements || []);
  const visibleSummary = (summary || []).filter((item) => {
    const balance = Number(item.quantity || 0);
    return balance > 0 || clientReceivedTotal(item, entryMovements) > 0;
  });

  const uniqueProducts = visibleSummary.length;
  const totalEntries = visibleSummary.reduce((acc, item) => acc + clientReceivedTotal(item, entryMovements), 0);
  const currentBalance = visibleSummary.reduce((acc, s) => acc + Number(s.quantity || 0), 0);
  container.innerHTML = `
        <article class="cd-metric cd-metric--blue">
            <span class="cd-metric__icon"><span class="material-symbols-outlined">inventory_2</span></span>
            <div class="cd-metric__body">
                <span class="cd-metric__label">Artigos em armazém</span>
                <p class="cd-metric__value">${uniqueProducts}</p>
                <span class="cd-metric__foot">Materiais com saldo ou entradas</span>
            </div>
        </article>
        <article class="cd-metric cd-metric--green">
            <span class="cd-metric__icon"><span class="material-symbols-outlined">south_west</span></span>
            <div class="cd-metric__body">
                <span class="cd-metric__label">Total recebido</span>
                <p class="cd-metric__value">${totalEntries.toLocaleString("pt-AO")}</p>
                <span class="cd-metric__foot">Unidades registadas em entradas</span>
            </div>
        </article>
        <article class="cd-metric cd-metric--dark">
            <span class="cd-metric__icon"><span class="material-symbols-outlined">warehouse</span></span>
            <div class="cd-metric__body">
                <span class="cd-metric__label">Saldo em armazém</span>
                <p class="cd-metric__value">${currentBalance.toLocaleString("pt-AO")}</p>
                <span class="cd-metric__foot">Unidades disponíveis no estaleiro</span>
            </div>
        </article>
    `;

  const headline = document.getElementById("stockHeadline");
  if (headline) {
    headline.textContent = `${uniqueProducts} ${uniqueProducts === 1 ? "artigo" : "artigos"} · ${(movements || []).length} entradas registadas`;
  }
}

function stockSummarySkeleton() {
  const card = `
    <article class="cd-metric cd-metric--skeleton">
      <div class="cd-skeleton cd-skeleton--icon"></div>
      <div class="cd-metric__skeleton">
        <div class="cd-skeleton" style="width: 55%"></div>
        <div class="cd-skeleton cd-skeleton--value"></div>
      </div>
    </article>`;
  return card.repeat(3);
}

function stockTableSkeleton(columns = 5, rows = 4) {
  const cells = `<td><div class="cd-skeleton cd-skeleton--row"></div></td>`.repeat(columns);
  return `<tr class="cd-stock-skeleton-row">${cells}</tr>`.repeat(rows);
}

function renderStockWarehouseSelector(projectWarehouses = [], selectedWarehouseId = null) {
  const inventoryContent = document.getElementById("stock_inventory_content");
  if (!inventoryContent) return;

  const existing = document.getElementById("clientStockWarehouseSelectorWrap");
  if (existing) existing.remove();

  if ((projectWarehouses || []).length <= 1) return;

  const wrap = document.createElement("div");
  wrap.id = "clientStockWarehouseSelectorWrap";
  wrap.className = "mb-4 px-4 py-3 rounded-xl bg-slate-50 border border-slate-100 flex flex-col md:flex-row md:items-center md:justify-between gap-3";
  wrap.innerHTML = `
    <div class="flex items-center gap-2">
      <span class="material-symbols-outlined text-slate-400 text-lg">warehouse</span>
      <div>
        <p class="text-[10px] font-black uppercase tracking-widest text-slate-400">Armazém visível</p>
        <p class="text-[10px] font-bold text-slate-500">${projectWarehouses.length} armazéns disponíveis</p>
      </div>
    </div>
    <div class="flex items-center gap-2 md:min-w-[320px]">
      <select id="clientStockWarehouseSelectInline" class="h-10 w-full bg-white border border-slate-200 rounded-xl px-3 text-xs font-bold text-slate-700 focus:ring-2 focus:ring-[#2afc8d] transition-all">
        ${projectWarehouses.map((w) => `<option value="${w.id}" ${w.id === selectedWarehouseId ? "selected" : ""}>${escapeHtml(w.name)}</option>`).join("")}
      </select>
    </div>
  `;
  inventoryContent.prepend(wrap);

  const select = document.getElementById("clientStockWarehouseSelectInline");
  select?.addEventListener("change", async (e) => {
    state.selectedStockWarehouseId = e.target.value || null;
    await loadStock();
  });
}

function buildClientEntryStockSummary(productId, warehouseId, warehouseName) {
  const item = stockPageData.summary?.find(
    (s) => s.productId === productId && String(s.warehouseId || "") === String(warehouseId || "")
  );
  const productEntries = filterLogisticsEntries(stockPageData.movements || []);
  return {
    planned: Number(item?.quantityPlanned || 0),
    received: clientReceivedTotal(item, productEntries),
    balance: Number(item?.quantity || 0),
    warehouseName: warehouseName || item?.warehouse?.name || "Geral",
    entriesOnly: true,
  };
}

function openStockMovementDetailModal(moveId) {
  const movements = document.getElementById("stockMovementsTable")?._movementsData || stockPageData.movements || [];
  const m = movements.find((x) => x.id === moveId);
  if (!m) return;

  const { entries } = pickPrimaryEntryMovement(
    movements.filter(
      (x) => x.productId === m.productId && String(x.warehouseId || "") === String(m.warehouseId || "")
    )
  );

  openModal({
    title: "Detalhes da Entrada em Armazém",
    contentHtml: buildStockMovementDetailHtml(m, {
      entriesOnly: true,
      stockSummary: buildClientEntryStockSummary(m.productId, m.warehouseId, m.warehouse?.name),
      entryHistory: entries,
    }),
    primaryLabel: "Fechar",
    onPrimary: async ({ close }) => close(),
  });
}

function openStockInventoryDetailModal(productId, warehouseId) {
  const summary = stockPageData.summary || [];
  const movements = stockPageData.movements || [];
  const item = summary.find(
    (s) => s.productId === productId && String(s.warehouseId || "") === String(warehouseId || "")
  );
  if (!item) return;

  const stockSummary = buildClientEntryStockSummary(productId, warehouseId);
  const { primary, entries } = pickPrimaryEntryMovement(
    filterLogisticsEntries(
      movements.filter((m) => m.productId === productId && String(m.warehouseId || "") === String(warehouseId || ""))
    )
  );

  if (!primary) {
    openModal({
      title: "Material em Armazém",
      contentHtml: buildStockInventoryOnlyHtml(item, stockSummary, { entriesOnly: true }),
      primaryLabel: "Fechar",
      onPrimary: async ({ close }) => close(),
    });
    return;
  }

  openModal({
    title: "Detalhes da Entrada em Armazém",
    contentHtml: buildStockMovementDetailHtml(primary, {
      entriesOnly: true,
      stockSummary,
      entryHistory: entries,
    }),
    primaryLabel: "Fechar",
    onPrimary: async ({ close }) => close(),
  });
}

function renderStockMovements(items) {
  const tbody = document.getElementById("stockMovementsTbody");
  const table = document.getElementById("stockMovementsTable");
  if (!tbody) return;
  if (table) table._movementsData = items;

  const search = state.stockFilters.search.toLowerCase();

  const filtered = items.filter((m) => {
    if (!isClientVisibleStockMovement(m)) return false;
    const { driverInfo, vehicleInfo } = parseStockMovementLogistics(m);
    return !search ||
      (m.product?.name || "").toLowerCase().includes(search) ||
      (m.notes || "").toLowerCase().includes(search) ||
      driverInfo.toLowerCase().includes(search) ||
      vehicleInfo.toLowerCase().includes(search);
  });

  if (filtered.length === 0) {
    tbody.innerHTML = `<tr class="cd-stock-empty"><td colspan="5">
      <span class="material-symbols-outlined">package_2</span>
      <strong>Sem entradas registadas</strong>
      <span>As entradas de material desta obra aparecem aqui.</span>
    </td></tr>`;
    return;
  }

  const typeLabel = { ENTRY: "Entrada", ENTRADA: "Entrada", TRANSFER_IN: "Transferência" };

  tbody.innerHTML = filtered.map(m => {
    const date = m.createdAt ? formatExecutiveDate(m.createdAt) : "—";
    const qty = Number(m.quantity || 0);

    const { driverInfo: driver, vehicleInfo: vehicle } = parseStockMovementLogistics(m);

    return `
          <tr class="cd-stock-row" data-view-stock="${m.id}" tabindex="0">
            <td class="cd-stock-row__date" data-label="Data">
                <strong>${date}</strong>
                <span>${escapeHtml(m.user?.name || 'Sistema')}</span>
            </td>
            <td class="cd-stock-row__material">
                <span class="cd-stock-row__name">${escapeHtml(m.product?.name || "—")}</span>
                <span class="cd-pill cd-pill--soft">${typeLabel[m.type] || m.type}</span>
            </td>
            <td class="cd-stock-row__qty" data-label="Quantidade">
                <strong>${qty.toLocaleString("pt-AO")}</strong>
                <span>${escapeHtml(m.product?.unit || "")}</span>
            </td>
            <td class="cd-stock-row__logi" data-label="Logística">
                <span>${escapeHtml(driver)}</span>
                <span>${escapeHtml(vehicle)}</span>
            </td>
            <td class="cd-stock-row__status" data-label="Estado">
                <span class="cd-pill cd-pill--ok">Aprovado</span>
            </td>
          </tr>`;
  }).join("");
}

function renderStockInventory(summary, movements) {
  const tbody = document.getElementById("stockInventoryTbody");
  const root = document.getElementById("stock_inventory_content");
  if (!tbody) return;

  stockPageData = { summary, movements };
  if (root) {
    root._summary = summary;
    root._movements = movements;
  }

  const emptyInventory = `<tr class="cd-stock-empty"><td colspan="6">
      <span class="material-symbols-outlined">inventory_2</span>
      <strong>Sem stock em armazém</strong>
      <span>Quando a equipa registar entradas de material, elas aparecem aqui.</span>
    </td></tr>`;

  if (!summary || summary.length === 0) {
    tbody.innerHTML = emptyInventory;
    return;
  }

  const entryMovements = filterLogisticsEntries(movements);
  const visibleSummary = summary.filter((item) => {
    const balance = Number(item.quantity || 0);
    return balance > 0 || clientReceivedTotal(item, entryMovements) > 0;
  });

  if (visibleSummary.length === 0) {
    tbody.innerHTML = emptyInventory;
    return;
  }

  tbody.innerHTML = visibleSummary.map(item => {
    const saldo = Number(item.quantity || 0);
    const product = item.product || {};
    const warehouseName = item.warehouse?.name || "Geral";
    const colorClass = saldo < 0 ? "cd-stock-row__balance--negative" : "";

    const totalIn = clientReceivedTotal(item, entryMovements);
    const planned = Number(item.quantityPlanned || 0);
    const unit = escapeHtml(product.unit || "un");

    return `
          <tr class="cd-stock-row" data-view-inventory="${item.productId}::${item.warehouseId || ""}" title="Ver detalhes da entrada" tabindex="0">
            <td class="cd-stock-row__material">
                <div class="cd-stock-row__thumb">${renderProductImageThumb(product)}</div>
                <div class="cd-stock-row__info">
                    <span class="cd-stock-row__name">${escapeHtml(product.name || "Desconhecido")}</span>
                    <span class="cd-stock-row__sku">${escapeHtml(product.sku || "Sem referência")}</span>
                    <span class="cd-stock-row__mobile">Prev. ${planned.toLocaleString("pt-AO")} · Entradas ${totalIn.toLocaleString("pt-AO")} ${unit}</span>
                </div>
            </td>
            <td class="cd-stock-row__wh"><span class="cd-stock-row__wh-text">${escapeHtml(warehouseName)}</span></td>
            <td class="cd-stock-row__unit">${unit}</td>
            <td class="cd-stock-row__planned">${planned.toLocaleString("pt-AO")}</td>
            <td class="cd-stock-row__in">${totalIn.toLocaleString("pt-AO")}</td>
            <td class="cd-stock-row__balance ${colorClass}">${saldo.toLocaleString("pt-AO")}</td>
          </tr>`;
  }).join("");
}

function renderStockGallery(photos) {
  const container = document.getElementById("stockGalleryContainer");
  if (!container) return;

  // Apenas fotos que tenham relação com stock ou sejam da categoria obra mas enviadas via stock
  // Na verdade, projectPhotos podem ter movementId.
  const stockPhotos = photos.filter(p => p.movementId || (p.description && p.description.toLowerCase().includes("stock")));

  if (stockPhotos.length === 0) {
    container.innerHTML = `<div class="p-10 text-center text-sm font-bold text-slate-400 uppercase tracking-widest bg-slate-50 rounded-2xl border border-dashed border-slate-200">Nenhuma evidência fotográfica registada.</div>`;
    return;
  }

  // Agrupar por data
  const groups = {};
  stockPhotos.forEach(p => {
    const d = p.createdAt ? new Date(p.createdAt).toLocaleDateString("pt-PT") : "Sem Data";
    if (!groups[d]) groups[d] = [];
    groups[d].push(p);
  });

  container.innerHTML = Object.keys(groups).sort((a, b) => b.localeCompare(a)).map(date => `
        <div class="space-y-4">
            <div class="flex items-center gap-3">
                <span class="w-2 h-2 rounded-full bg-emerald-500 shadow-sm shadow-emerald-200"></span>
                <h4 class="text-[10px] font-black uppercase tracking-[0.2em] text-slate-400">${date}</h4>
            </div>
            <div class="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-4">
                ${groups[date].map(p => `
                    <div data-preview-photo="${p.id}" class="aspect-square rounded-2xl overflow-hidden bg-slate-100 border border-slate-100 hover:scale-105 active:scale-95 transition-all cursor-pointer shadow-sm">
                        <img src="${getAssetUrl(p.path)}" class="w-full h-full object-cover" loading="lazy" />
                    </div>
                `).join("")}
            </div>
        </div>
    `).join("");
}

async function loadProgressHistoryData() {
  if (!state.projectId || state.projectId === "all") return;

  const dailyTbody = document.getElementById("progressDailyTbody");
  if (!dailyTbody) return;

  dailyTbody.innerHTML = skeletonTableRows(5, 5);

  try {
    const res = await apiRequest(`/projects/${state.projectId}/progress-history`);
    const history = res.items || [];

    const fTask = document.getElementById("progressDailyFilterTask")?.value?.toLowerCase() || "";
    const fDate = document.getElementById("progressDailyFilterDate")?.value || "";

    const filtered = history.filter(h => {
      const matchTask = h.task?.description?.toLowerCase().includes(fTask) || false;
      const matchDate = !fDate || (h.date && h.date.startsWith(fDate));
      return matchTask && matchDate;
    });

    if (filtered.length === 0) {
      dailyTbody.innerHTML = `<tr class="cd-row cd-row--empty"><td colspan="5"><span class="material-symbols-outlined">event_busy</span> Sem registos correspondentes</td></tr>`;
    } else {
      dailyTbody.innerHTML = filtered.map(h => {
        const date = h.date ? new Date(h.date).toLocaleDateString("pt-PT") : "—";
        const qtyExec = Number(h.executedQty || 0);
        const qtyAcc = Number(h.accumulatedQty || 0);
        const unit = h.task?.unit || "un";
        const isNegative = qtyExec < 0;
        const colorClass = isNegative ? "text-red-500" : "text-blue-600";
        const sign = isNegative ? "" : "+";

        return `
          <tr class="cd-diary-row">
            <td class="cd-diary-row__date" data-label="Data">${date}</td>
            <td class="cd-diary-row__task" data-label="Tarefa">${escapeHtml(h.task?.description || "—")}</td>
            <td class="cd-diary-row__value ${colorClass}" data-label="Executado no dia"><span class="cd-diary-row__measure">${sign}${qtyExec.toLocaleString("pt-AO")}<span>${escapeHtml(unit)}</span></span></td>
            <td class="cd-diary-row__value cd-diary-row__value--total" data-label="Total acumulado"><span class="cd-diary-row__measure">${qtyAcc.toLocaleString("pt-AO")}<span>${escapeHtml(unit)}</span></span></td>
            <td class="cd-diary-row__owner" data-label="Responsável">${escapeHtml(h.technicianName || "—")}</td>
          </tr>`;
      }).join("");
    }
  } catch (err) {
    console.error("Erro ao carregar histórico de progresso", err);
    dailyTbody.innerHTML = `<tr class="cd-row cd-row--empty"><td colspan="5"><span class="material-symbols-outlined">cloud_off</span> Não foi possível carregar o diário de execução</td></tr>`;
  }
}

function renderSafetyAnalytics(data) {
  const { projects } = data;

  // 1. Agregação de Dados
  let totalActiveStaff = 0;
  let mostRecentAccident = null;
  const monthlyAccidents = {}; // { "Jan": 2, ... }

  projects.forEach(p => {
    totalActiveStaff += (p.activeStaffCount || 0);

    if (p.lastAccidentDate) {
      const d = new Date(p.lastAccidentDate);
      if (!mostRecentAccident || d > mostRecentAccident) {
        mostRecentAccident = d;
      }
    }

    // Agregar histórico
    if (p.safetyHistory && Array.isArray(p.safetyHistory)) {
      p.safetyHistory.forEach(entry => {
        if (entry.month && entry.count !== undefined) {
          monthlyAccidents[entry.month] = (monthlyAccidents[entry.month] || 0) + entry.count;
        }
      });
    }
  });

  // 2. Calcular Dias sem Acidentes
  let daysWithoutAccidents = 0;
  if (mostRecentAccident) {
    const diff = Date.now() - mostRecentAccident.getTime();
    daysWithoutAccidents = Math.floor(diff / (1000 * 60 * 60 * 24));
  } else {
    daysWithoutAccidents = projects.length > 0 ? 30 : 0; // Fallback se nunca houve
  }

  // 3. Atualizar UI Textual
  document.getElementById("dashboardSafetyDays").textContent = daysWithoutAccidents;
  document.getElementById("dashboardActiveStaffCount").textContent = totalActiveStaff;

  // Calcular Máximo (Simulação baseada no histórico ou valor atual + margem se não houver dados reais)
  let maxStaff = totalActiveStaff;
  projects.forEach(p => {
    // Se no futuro houver p.maxStaffCount vindo da API, usamos aqui.
    // Por agora, garantimos que o máximo é pelo menos o atual.
    if (p.activeStaffCount > maxStaff) maxStaff = p.activeStaffCount;
  });
  // Se for 0, mantemos 0. Se houver pessoas, mostramos um pico realista (ex: +12% do atual) se não houver registo histórico
  const peak = maxStaff > 0 ? Math.max(maxStaff, Math.round(totalActiveStaff * 2.15)) : 0;
  if (document.getElementById("dashboardMaxStaffCount")) {
    document.getElementById("dashboardMaxStaffCount").textContent = peak;
  }

  // 4. Preparar Gráfico
  const consolidatedHistory = Object.entries(monthlyAccidents).map(([month, count]) => ({ month, count }));
  if (consolidatedHistory.length === 0) {
    // Mock se vazio
    ["Jan", "Fev", "Mar"].forEach(m => consolidatedHistory.push({ month: m, count: 0 }));
  }

  const options = {
    chart: {
      type: 'area',
      height: 140,
      sparkline: { enabled: true },
      animations: { enabled: true, easing: 'easeinout', speed: 800 },
      fontFamily: 'Inter, sans-serif',
      dropShadow: {
        enabled: true,
        top: 8,
        left: 0,
        blur: 8,
        opacity: 0.1,
        color: '#3b82f6'
      }
    },
    stroke: { curve: 'smooth', width: 4, lineCap: 'round' },
    fill: {
      type: 'gradient',
      gradient: {
        shadeIntensity: 1,
        opacityFrom: 0.5,
        opacityTo: 0.0,
        stops: [0, 90],
        colorStops: [
          { offset: 0, color: '#3b82f6', opacity: 0.4 },
          { offset: 100, color: '#3b82f6', opacity: 0 }
        ]
      }
    },
    markers: {
      size: 4,
      colors: ['#3b82f6'],
      strokeColors: '#fff',
      strokeWidth: 2,
      hover: { size: 6 }
    },
    series: [{
      name: 'Acidentes',
      data: consolidatedHistory.map(h => h.count)
    }],
    xaxis: {
      categories: consolidatedHistory.map(h => h.month),
      crosshairs: { show: false }
    },
    colors: ['#3b82f6'],
    tooltip: {
      theme: 'light',
      y: { formatter: (val) => `${val} incidente(s)` },
      fixed: { enabled: false },
      x: { show: true },
      marker: { show: false }
    }
  };

  const container = document.querySelector("#dashboardSafetyChart");
  if (!container) return;

  if (charts.safety) {
    charts.safety.destroy();
    charts.safety = null;
  }

  charts.safety = new ApexCharts(container, options);
  charts.safety.render();
}

async function loadProgressBreakdown(projectId) {
  const tbody = document.getElementById("progressBreakdownTbody");
  const filterSelect = document.getElementById("progressGroupFilter");
  if (!tbody) return;

  tbody.innerHTML = skeletonTableRows(4, 5);
  const summaryLoading = document.getElementById("progressBreakdownSummaryTbody");
  if (summaryLoading) summaryLoading.innerHTML = skeletonTableRows(4, 4);

  try {
    const data = await apiRequest(`/projects/${projectId}/progress-tasks`);
    state.progressTasks = data.tasks || [];

    if (state.progressTasks.length === 0) {
      tbody.innerHTML = `<tr class="cd-row cd-row--empty"><td colspan="4"><span class="material-symbols-outlined">lane</span> Sem tarefas de avanço físico registadas</td></tr>`;
      const summaryEmpty = document.getElementById("progressBreakdownSummaryTbody");
      if (summaryEmpty) {
        summaryEmpty.innerHTML = `<tr class="cd-row cd-row--empty"><td colspan="4">Sem tarefas de avanço físico registadas</td></tr>`;
      }
      if (filterSelect) filterSelect.innerHTML = `<option value="all">Todos os Separadores</option>`;
      return;
    }

    // Popular o Select de Filtro
    if (filterSelect) {
      // extraimos os separators unicos mantendo a ordem aproximada
      const groupNames = Array.from(new Set(state.progressTasks.map(t => escapeHtml(t.itemGroup || "Outros / Geral"))));
      let opts = `<option value="all">Todos os Separadores</option>`;
      groupNames.forEach(g => {
        opts += `<option value="${g}">${g}</option>`;
      });
      // não alterar o valor se já estiver selecionado um válido e se ele existir no novo dropdown
      const currentVal = filterSelect.value;
      filterSelect.innerHTML = opts;
      if (groupNames.includes(currentVal)) {
        filterSelect.value = currentVal;
      } else {
        filterSelect.value = "all";
      }
    }

    renderProgressBreakdownRows();
  } catch (err) {
    console.error("Erro ao carregar avanço físico", err);
    tbody.innerHTML = `<tr class="cd-row cd-row--empty"><td colspan="4"><span class="material-symbols-outlined">cloud_off</span> Não foi possível carregar o avanço físico</td></tr>`;
  }
}

function renderProgressBreakdownRows() {
  const tbody = document.getElementById("progressBreakdownTbody");
  const filterSelect = document.getElementById("progressGroupFilter");
  if (!tbody) return;

  const filterVal = filterSelect ? filterSelect.value : "all";
  const tasksToRender = state.progressTasks.filter(t => filterVal === "all" || escapeHtml(t.itemGroup || "Outros / Geral") === filterVal);

  if (tasksToRender.length === 0) {
    tbody.innerHTML = `<tr class="cd-row cd-row--empty"><td colspan="4"><span class="material-symbols-outlined">filter_alt_off</span> Nenhuma tarefa neste separador</td></tr>`;
    return;
  }

  // Ordenar pela ordem do orçamento (WBS) e, dentro do grupo, pela ordem da tarefa
  const groupSortKey = {};
  tasksToRender.forEach((t) => {
    const g = t.itemGroup || "";
    const key = t.wbsCode ? String(t.wbsCode) : String(t.order ?? "").padStart(4, "0");
    if (!groupSortKey[g] || key < groupSortKey[g]) groupSortKey[g] = key;
  });
  tasksToRender.sort((a, b) => {
    const ga = a.itemGroup || "";
    const gb = b.itemGroup || "";
    if (ga !== gb) {
      return String(groupSortKey[ga] || "").localeCompare(String(groupSortKey[gb] || ""), "pt", {
        sensitivity: "base",
      });
    }
    return Number(a.order || 0) - Number(b.order || 0);
  });

  let html = "";
  let lastGroup = null;

  const groupInvoicingTotals = {};
  const groupInvoicedTotals = {};
  const groupCurrencies = {};
  const groupTasks = {};

  tasksToRender.forEach(t => {
    const g = t.itemGroup || "";
    if (!groupInvoicingTotals[g]) groupInvoicingTotals[g] = 0;
    if (!groupInvoicedTotals[g]) groupInvoicedTotals[g] = 0;
    if (!groupTasks[g]) groupTasks[g] = [];

    const exp = Number(t.expectedQty || 0);
    const exe = Number(t.executedQty || 0);
    const uv = Number(t.unitValue || 0);

    groupInvoicingTotals[g] += (uv * exp);
    groupInvoicedTotals[g] += (uv * exe);
    groupTasks[g].push(t);

    if (!groupCurrencies[g] || t.currency === "USD") {
      groupCurrencies[g] = t.currency === "USD" ? "USD" : "Kz";
    }
  });

  const groupProgressMap = {};
  Object.keys(groupTasks).forEach(g => {
    const invVal = groupInvoicingTotals[g] || 0;
    const exdVal = groupInvoicedTotals[g] || 0;
    groupProgressMap[g] = invVal > 0 ? (exdVal / invVal) * 100 : 0;
  });

  // Separar pais ou independentes e as filhas
  const parentsAndOrphans = tasksToRender.filter(t => !t.parentId);
  const children = tasksToRender.filter(t => t.parentId);
  let groupIndex = 0;

  parentsAndOrphans.forEach(t => {
    const safeGroupName = escapeHtml(t.itemGroup || "Outros / Geral");

    if (t.itemGroup !== lastGroup) {
      const tgv = groupInvoicingTotals[t.itemGroup || ""] || 0;
      const tge = groupInvoicedTotals[t.itemGroup || ""] || 0;
      const gPct = groupProgressMap[t.itemGroup || ""] || 0;
      const c = groupCurrencies[t.itemGroup || ""] || "Kz";

      const fPct = `<span class="text-[10px] bg-blue-100 border border-blue-200 text-blue-700 px-1.5 py-0.5 rounded-md font-black shadow-sm">${gPct.toFixed(2)}%</span>`;

      html += `
    <tr class="bg-slate-50/80 cursor-pointer select-none group" data-toggle-progress-group="${safeGroupName}">
      <td class="px-6 py-3 border-y border-slate-100 hover:bg-slate-100/50 transition-colors">
        <div class="flex items-center gap-2">
          <span class="material-symbols-outlined text-slate-400 group-hover:text-blue-600 transition-colors text-lg" data-icon style="transform: rotate(-90deg);">expand_more</span>
          <span class="w-1.5 h-3 bg-blue-600 rounded-full"></span>
          <span class="text-[10px] font-black uppercase tracking-[0.2em] text-[#212e3e]">${safeGroupName}</span>
        </div>
        <span class="cd-detail__mobile-amount">Previsto ${tgv.toLocaleString('pt-AO', { minimumFractionDigits: 2 })} ${c} · Executado ${tge.toLocaleString('pt-AO', { minimumFractionDigits: 2 })} ${c}</span>
      </td>
      <td class="px-4 py-3 border-y border-slate-100 text-center font-bold text-slate-400 text-[10px]">${tgv.toLocaleString('pt-AO', { minimumFractionDigits: 2 })} ${c}</td>
      <td class="px-4 py-3 border-y border-slate-100 text-center font-bold text-slate-400 text-[10px]">${tge.toLocaleString('pt-AO', { minimumFractionDigits: 2 })} ${c}</td>
      <td class="px-6 py-3 border-y border-slate-100 text-right">${fPct}</td>
    </tr>
      `;
      lastGroup = t.itemGroup;
    }

    groupIndex++;
    const subs = children.filter(c => c.parentId === t.id);

    const renderRow = (task, prefixStr, isSub = false, hasChildren = false) => {
      let exp = Number(task.expectedQty || 0);
      let exe = Number(task.executedQty || 0);

      const uvS = Number(task.unitValueService || 0);
      const uvM = Number(task.unitValueMaterial || 0);
      const uv = Number(task.unitValue || (uvS + uvM));

      let invoicingVal = uv * exp;
      let invoicedVal = uv * exe;

      if (hasChildren) {
        const subs = children.filter(c => c.parentId === task.id);
        const sInv = subs.reduce((acc, s) => acc + (Number(s.unitValue || 0) * Number(s.expectedQty || 0)), 0);
        const sExd = subs.reduce((acc, s) => acc + (Number(s.unitValue || 0) * Number(s.executedQty || 0)), 0);
        const sExp = subs.reduce((acc, s) => acc + Number(s.expectedQty || 0), 0);
        const sExe = subs.reduce((acc, s) => acc + Number(s.executedQty || 0), 0);

        invoicingVal = sInv;
        invoicedVal = sExd;
        exp = sExp;
        exe = sExe;
      }

      const exePct = invoicingVal > 0 ? (invoicedVal / invoicingVal) * 100 : (exe > 0 ? 100 : 0);

      const cStr = task.currency === "USD" ? "USD" : "Kz";
      const uvSStr = uvS > 0 ? `${uvS.toLocaleString('pt-AO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${cStr} ` : "-";
      const uvMStr = uvM > 0 ? `${uvM.toLocaleString('pt-AO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${cStr} ` : "-";
      const invoicingValStr = invoicingVal > 0 ? `${invoicingVal.toLocaleString('pt-AO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${cStr} ` : "-";
      const invoicedValStr = invoicedVal > 0 ? `${invoicedVal.toLocaleString('pt-AO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${cStr} ` : "-";

      const indentStyle = isSub ? "pl-14 bg-slate-50/40" : "px-6";
      const iconSub = isSub ? `<span class="material-symbols-outlined text-[16px] text-slate-300 mr-2 -ml-6">subdirectory_arrow_right</span>` : "";
      const parentClass = hasChildren ? "bg-slate-100 border-y border-slate-200/50 cursor-pointer select-none" : "";
      const descClass = hasChildren ? "font-black text-slate-900" : "font-medium text-slate-800";
      const toggleAttr = hasChildren ? `data-toggle-sub-tasks="${task.id}"` : "";

      return `
      <tr class="hover:bg-slate-50 transition-colors text-sm ${parentClass} hidden" data-progress-item-group="${safeGroupName}" ${toggleAttr}>
          <td class="py-3 ${descClass} ${indentStyle}">
             <div class="flex items-center">
                ${iconSub}
                ${hasChildren ? `<span class="material-symbols-outlined text-slate-400 mr-2 text-lg" data-sub-icon style="transform: rotate(-90deg);">expand_more</span>` : ""}
                <div class="flex items-center gap-2">
                  ${task.itemCode ? `<span class="text-[9px] font-mono text-slate-400 bg-slate-100 px-1 py-0.5 rounded border border-slate-200/50">${escapeHtml(task.itemCode)}</span>` : ""}
                  <span>${escapeHtml(task.description)}</span>
                </div>
                <span class="cd-detail__mobile-amount">Prev. ${exp.toLocaleString('pt-AO')} ${escapeHtml(task.unit)} · Exec. ${exe.toLocaleString('pt-AO')} ${escapeHtml(task.unit)}</span>
             </div>
          </td>
          <td class="px-4 py-3 text-center text-slate-500">${exp.toLocaleString('pt-AO')} <span class="text-[9px] uppercase tracking-wider">${escapeHtml(task.unit)}</span></td>
          <td class="px-4 py-3 text-center font-bold text-blue-600">
             ${exe.toLocaleString('pt-AO')}
          </td>
          <td class="px-6 py-3 text-right">
             <span class="text-[10px] bg-blue-50 text-blue-700 px-1.5 py-0.5 rounded-md font-bold">${exePct.toFixed(2)}%</span>
          </td>
        </tr>
      `;
    };

    html += renderRow(t, groupIndex.toString(), false, subs.length > 0);

    subs.forEach((sub, subI) => {
      const subRow = renderRow(sub, `${groupIndex}.${subI + 1}`, true, false);
      // Injetar o data-sub-of no tr do subitem
      html += subRow.replace('<tr', `<tr data-sub-of="${t.id}"`);
    });
  });
  let activeProgress = 0;
  if (filterVal === "all") {
    const numGroups = Object.keys(groupProgressMap).length;
    if (numGroups > 0) {
      const totalPct = Object.values(groupProgressMap).reduce((a, b) => a + b, 0);
      activeProgress = Math.round(totalPct / numGroups);
    }
  } else {
    activeProgress = Math.round(groupProgressMap[filterVal] || 0);
  }

  if (charts.progress) {
    charts.progress.updateSeries([activeProgress]);
  }

  const summaryTbody = document.getElementById("progressBreakdownSummaryTbody");
  if (summaryTbody) {
    if (filterVal === "all") {
      let summaryHtml = "";
      Object.keys(groupProgressMap).forEach(g => {
        const gPct = groupProgressMap[g] || 0;
        const tgv = groupInvoicingTotals[g] || 0;
        const tge = groupInvoicedTotals[g] || 0;
        const c = (groupCurrencies[g] || "Kz").replace('kz', 'Kz');

        summaryHtml += `
            <tr class="cd-row">
              <td class="cd-row__name" data-label="Grupo">${escapeHtml(g)}</td>
              <td class="cd-row__num" data-label="Previsto">${tgv.toLocaleString('pt-AO', { minimumFractionDigits: 2 })} ${c}</td>
              <td class="cd-row__num" data-label="Executado">${tge.toLocaleString('pt-AO', { minimumFractionDigits: 2 })} ${c}</td>
              <td class="cd-row__pct" data-label="Progresso">
                <div class="cd-progress-group">
                  <div class="cd-progress">
                    <div class="cd-progress__bar" style="width: ${gPct}%"></div>
                  </div>
                  <span class="cd-pct">${gPct.toFixed(2)}%</span>
                </div>
              </td>
            </tr>
      `;
      });
      summaryTbody.innerHTML = summaryHtml;
    } else {
      let summaryHtml = "";
      const gPct = Math.round(groupProgressMap[filterVal] || 0);
      summaryHtml += `
          <tr class="cd-row">
            <td class="cd-row__name" data-label="Grupo">${escapeHtml(filterVal)}</td>
            <td class="cd-row__pct" data-label="Progresso">
              <div class="cd-progress-group">
                <div class="cd-progress">
                  <div class="cd-progress__bar" style="width: ${gPct}%"></div>
                </div>
                <span class="cd-pct">${gPct}%</span>
              </div>
            </td>
          </tr>
      `;
      summaryTbody.innerHTML = summaryHtml;
    }
  }

  tbody.innerHTML = html;
}

async function exportContractualSummary(type) {
  if (!state.projectId || state.projectId === "all") {
    toast("Seleccione uma obra para exportar o relatório.", { type: "warning" });
    return;
  }
  if (!state.progressTasks?.length) {
    toast("Sem dados do resumo contratual. Aguarde o carregamento ou registe tarefas de avanço.", { type: "warning" });
    return;
  }

  const filterVal = document.getElementById("progressGroupFilter")?.value || "all";
  let projectDetail = null;
  try {
    const res = await apiRequest(`/projects/${state.projectId}`);
    projectDetail = res.project;
  } catch {
    /* metadados mínimos vêm do client-summary */
  }

  const reportData = buildContractualReportData(
    state.progressTasks,
    filterVal,
    dashboardData,
    state.projectId,
    projectDetail
  );

  if (!reportData.rows.length) {
    toast("Nenhuma tarefa no separador seleccionado.", { type: "warning" });
    return;
  }

  const base = safeFilePart(reportData.meta.obra);
  try {
    if (type === "pdf") {
      exportContractualReportPdf(reportData, base);
    } else {
      exportContractualReportExcel(reportData, base);
    }
    toast("Relatório exportado com sucesso.", { type: "success" });
  } catch (err) {
    if (err.message === "PDF_LIBRARY_MISSING" || err.message === "EXCEL_LIBRARY_MISSING") {
      toast("Biblioteca de exportação não carregada. Recarregue a página.", { type: "error" });
      return;
    }
    console.error("Exportação do resumo contratual", err);
    toast("Não foi possível gerar o relatório.", { type: "error" });
  }
}

/* =================================================================================
 *  FILE MANAGEMENT
 * ================================================================================= */

function skeletonTableRows(cols, rows = 4) {
  return Array.from({ length: rows })
    .map(
      () =>
        `<tr class="cd-row cd-row--skeleton"><td colspan="${cols}"><div class="cd-skeleton cd-skeleton--row"></div></td></tr>`
    )
    .join("");
}

function fileSkeletonRows(count = 5) {
  return Array.from({ length: count })
    .map(
      () =>
        `<div class="cd-file-row cd-file-row--skeleton"><div class="cd-skeleton cd-skeleton--icon"></div><div class="cd-skeleton cd-skeleton--row"></div></div>`
    )
    .join("");
}

function fileKind(file) {
  const name = String(file?.originalName || "").toLowerCase();
  const mime = String(file?.mimeType || "").toLowerCase();

  if (mime.startsWith("image/") || /\.(png|jpe?g|webp|gif|bmp)$/.test(name)) {
    return { icon: "image", tone: "magenta" };
  }
  if (mime === "application/pdf" || name.endsWith(".pdf")) {
    return { icon: "picture_as_pdf", tone: "red" };
  }
  if (/sheet|excel|\.xlsx?$/.test(`${mime} ${name}`)) {
    return { icon: "table_chart", tone: "green" };
  }
  if (/\.(dwg|dxf)$/.test(name)) {
    return { icon: "architecture", tone: "teal" };
  }
  if (/\.(docx?|txt|rtf)$/.test(name)) {
    return { icon: "article", tone: "blue" };
  }
  return { icon: "draft", tone: "slate" };
}

function updateFilesSummary(folders, files) {
  const el = document.getElementById("filesSummary");
  if (!el) return;
  el.innerHTML = `
    <div class="cd-files-stat"><strong>${folders.length}</strong><span>${folders.length === 1 ? "pasta" : "pastas"}</span></div>
    <div class="cd-files-stat"><strong>${files.length}</strong><span>${files.length === 1 ? "ficheiro" : "ficheiros"}</span></div>
  `;
}

async function loadFiles() {
  if (!state.projectId || state.projectId === "all") return;
  const list = document.getElementById("filesList");
  if (!list) return;

  try {
    list.innerHTML = fileSkeletonRows(5);

    // Load Folders & Files
    const qs = state.currentFolderId ? `?parentId=${state.currentFolderId}` : `?parentId=root`;
    const fqs = state.currentFolderId ? `?folderId=${state.currentFolderId}` : `?folderId=root`;

    const [fRes, filesRes] = await Promise.all([
      apiRequest(`/projects/${state.projectId}/folders${qs}`),
      apiRequest(`/projects/${state.projectId}/files${fqs}`)
    ]);

    const folders = fRes.items || [];
    const files = filesRes.items || [];

    renderFiles(folders, files);
    renderBreadcrumbs();
  } catch (err) {
    console.error(err);
    list.innerHTML = `<div class="cd-empty cd-empty--error"><span class="material-symbols-outlined">cloud_off</span><p>Falha ao carregar arquivos</p><span>Tente novamente dentro de instantes.</span></div>`;
  }
}

function renderFiles(folders, files) {
  const list = document.getElementById("filesList");
  if (!list) return;
  state.files = files; // Store files for lookup in openPreview
  updateFilesSummary(folders, files);
  list.innerHTML = "";

  if (folders.length === 0 && files.length === 0) {
    list.innerHTML = `<div class="cd-empty"><span class="material-symbols-outlined">folder_off</span><p>Nenhum documento nesta pasta</p><span>Os ficheiros partilhados pela equipa aparecem aqui.</span></div>`;
    return;
  }

  folders.forEach((f) => {
    list.insertAdjacentHTML(
      "beforeend",
      `
      <div class="cd-file-row cd-file-row--folder" data-enter-folder="${f.id}" data-folder-name="${escapeHtml(f.name)}" role="button" tabindex="0">
        <span class="cd-file-row__icon cd-file-row__icon--amber material-symbols-outlined">folder</span>
        <div class="cd-file-row__body">
          <p class="cd-file-row__name">${escapeHtml(f.name)}</p>
          <p class="cd-file-row__meta">Pasta · ${formatDateBR(f.createdAt)}</p>
        </div>
        <span class="cd-file-row__action material-symbols-outlined">chevron_right</span>
      </div>`
    );
  });

  files.forEach((f) => {
    const kind = fileKind(f);
    list.insertAdjacentHTML(
      "beforeend",
      `
      <div class="cd-file-row" data-preview-file="${f.id}" role="button" tabindex="0">
        <span class="cd-file-row__icon cd-file-row__icon--${kind.tone} material-symbols-outlined">${kind.icon}</span>
        <div class="cd-file-row__body">
          <p class="cd-file-row__name">${escapeHtml(f.originalName)}</p>
          <p class="cd-file-row__meta">${escapeHtml(f.category || "OUTROS")} · ${formatBytes(f.size)} · ${formatDateBR(f.createdAt)}</p>
        </div>
        <span class="cd-file-row__action material-symbols-outlined">visibility</span>
      </div>`
    );
  });
}

function renderBreadcrumbs() {
  const container = document.getElementById("fileBreadcrumbs");
  if (!container) return;
  let html = `<button type="button" class="cd-breadcrumb-btn" data-go-folder="root"><span class="material-symbols-outlined">home</span>Geral</button>`;

  state.breadcrumbs.forEach((b) => {
    html += `<span class="cd-breadcrumbs__sep material-symbols-outlined">chevron_right</span><button type="button" class="cd-breadcrumb-btn" data-go-folder="${b.id}">${escapeHtml(b.name)}</button>`;
  });
  container.innerHTML = html;
}

function wireFileNavigation() {
  document.addEventListener("click", async (e) => {
    const enterBtn = e.target?.closest("[data-enter-folder]");
    if (enterBtn) {
      const fid = enterBtn.getAttribute("data-enter-folder");
      const fname = enterBtn.getAttribute("data-folder-name");
      state.currentFolderId = fid;
      state.breadcrumbs.push({ id: fid, name: fname });
      loadFiles();
      return;
    }

    const goBtn = e.target?.closest("[data-go-folder]");
    if (goBtn) {
      const gid = goBtn.getAttribute("data-go-folder");
      if (gid === "root") {
        state.currentFolderId = null;
        state.breadcrumbs = [];
      } else {
        const idx = state.breadcrumbs.findIndex(b => b.id === gid);
        if (idx !== -1) {
          state.currentFolderId = gid;
          state.breadcrumbs = state.breadcrumbs.slice(0, idx + 1);
        }
      }
      loadFiles();
      return;
    }
  });

  document.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" && e.key !== " ") return;
    const row = e.target?.closest?.("[data-enter-folder], [data-preview-file]");
    if (!row) return;
    e.preventDefault();
    row.click();
  });

  const uploadBtn = document.getElementById("btnUploadFile");
  if (uploadBtn) {
    uploadBtn.addEventListener("click", () => {
      if (state.projectId === "all") return;
      openModal({
        title: "Enviar Arquivo",
        primaryLabel: "Enviar",
        contentHtml: `
           <div class="space-y-4">
             <div>
               <label class="block text-[10px] font-black uppercase text-slate-500 mb-2">Arquivo</label>
               <input type="file" id="upload_file" class="w-full text-sm border border-slate-200 rounded-xl p-2 bg-slate-50"/>
             </div>
             <div>
               <label class="block text-[10px] font-black uppercase text-slate-500 mb-2">Categoria</label>
               <select id="upload_cat" class="w-full rounded-xl border-slate-300 text-sm">
                 <option value="OUTROS">Outros</option>
                 <option value="PLANTA">Planta / Projecto</option>
                 <option value="CONTRATO">Contrato / Legal</option>
                 <option value="FOTO">Registo Fotográfico</option>
                 <option value="RELATORIO">Relatório Técnico</option>
               </select>
             </div>
           </div>
        `,
        onPrimary: async ({ close, panel }) => {
          const fileInput = panel.querySelector("#upload_file");
          const file = fileInput.files?.[0];
          if (!file) { toast("Selecione um arquivo", { type: "error" }); return; }
          const cat = panel.querySelector("#upload_cat").value;

          const formData = new FormData();
          formData.append("file", file);
          formData.append("category", cat);
          if (state.currentFolderId) formData.append("folderId", state.currentFolderId);

          const btn = panel.querySelector("[data-primary]");
          try {
            setButtonLoading(btn, true);
            await apiRequest(`/projects/${state.projectId}/files`, { method: "POST", body: formData });
            toast("Arquivo enviado com sucesso", { type: "success" });
            close();
            loadFiles();
          } catch (err) {
            setButtonLoading(btn, false);
            toast("Erro ao enviar arquivo", { type: "error" });
          }
        }
      });
    });
  }
}

/* =================================================================================
 *  PHOTO GALLERY
 * ================================================================================= */

function getDateCategory(dateStr) {
  const d = new Date(dateStr);
  const now = new Date();

  const dMidnight = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const nowMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate());

  const diffTime = Math.abs(nowMidnight - dMidnight);
  const diffDays = Math.floor(diffTime / (1000 * 60 * 60 * 24));

  if (diffDays === 0) return "Hoje";
  if (diffDays === 1) return "Ontem";
  if (diffDays <= 7) return "Última semana";

  if (d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear()) {
    return "Anteriormente neste mês";
  }
  return "Anteriormente";
}

async function loadPhotos() {
  if (state.projectId === "all") return;

  const containerObra = document.getElementById("galleryObraContainer");
  const containerCampo = document.getElementById("galleryCampoContainer");

  try {
    if (containerObra) containerObra.innerHTML = gallerySkeleton();
    if (containerCampo) containerCampo.innerHTML = gallerySkeleton();
    const countEl = document.getElementById("galleryObraCount");
    if (countEl) countEl.textContent = "A carregar…";

    const res = await apiRequest(`/projects/${state.projectId}/photos`);
    const allPhotos = res.items || [];

    // Populate Material Filters
    populateMaterialFilters(allPhotos);

    // 1. Fotos da Obra (movementId is null)
    let photosObra = allPhotos.filter(p => !p.movementId);
    if (state.galleryObraStartDate) {
      const gs = new Date(state.galleryObraStartDate).getTime();
      photosObra = photosObra.filter(p => new Date(p.createdAt).getTime() >= gs);
    }
    if (state.galleryObraEndDate) {
      const ge = new Date(state.galleryObraEndDate);
      ge.setHours(23, 59, 59, 999);
      photosObra = photosObra.filter(p => new Date(p.createdAt).getTime() <= ge.getTime());
    }
    if (state.galleryObraMaterial !== "all") {
      photosObra = photosObra.filter(p => (p.movement?.material?.name || p.description) === state.galleryObraMaterial);
    }

    // 2. Fotos de Campo (movementId is NOT null)
    let photosCampo = allPhotos.filter(p => !!p.movementId);
    if (state.galleryCampoStartDate) {
      const gs = new Date(state.galleryCampoStartDate).getTime();
      photosCampo = photosCampo.filter(p => new Date(p.createdAt).getTime() >= gs);
    }
    if (state.galleryCampoEndDate) {
      const ge = new Date(state.galleryCampoEndDate);
      ge.setHours(23, 59, 59, 999);
      photosCampo = photosCampo.filter(p => new Date(p.createdAt).getTime() <= ge.getTime());
    }
    if (state.galleryCampoMaterial !== "all") {
      photosCampo = photosCampo.filter(p => (p.movement?.material?.name || p.description) === state.galleryCampoMaterial);
    }

    renderGallerySection("galleryObraContainer", photosObra, false);
    renderGallerySection("galleryCampoContainer", photosCampo, true);

    const galleryCount = document.getElementById("galleryObraCount");
    if (galleryCount) {
      galleryCount.textContent = `${photosObra.length} ${photosObra.length === 1 ? "foto" : "fotos"}`;
    }

  } catch (err) {
    console.error(err);
    if (containerObra) containerObra.innerHTML = `<div class="p-8 text-center text-sm font-bold text-red-400">Erro ao carregar fotos.</div>`;
  }
}

function populateMaterialFilters(photos) {
  const obraSelect = document.getElementById("galleryObraFilterMaterial");
  const campoSelect = document.getElementById("galleryCampoFilterMaterial");

  if (!obraSelect || !campoSelect) return;

  const materialsObra = new Set();
  const materialsCampo = new Set();

  photos.forEach(p => {
    const name = p.movement?.material?.name || p.description;
    if (name) {
      if (!p.movementId) materialsObra.add(name);
      else materialsCampo.add(name);
    }
  });

  const updateSelect = (select, materials, currentVal) => {
    const options = Array.from(materials).sort();
    const currentOptions = Array.from(select.options).map(o => o.value);

    // Only re-populate if options changed
    const newOptionsStr = ["all", ...options].join(",");
    const oldOptionsStr = currentOptions.join(",");

    if (newOptionsStr !== oldOptionsStr) {
      select.innerHTML = '<option value="all">Todos os materiais</option>';
      options.forEach(m => {
        const opt = document.createElement("option");
        opt.value = m;
        opt.textContent = m;
        select.appendChild(opt);
      });
      select.value = currentVal;
    }
  };

  updateSelect(obraSelect, materialsObra, state.galleryObraMaterial);
  updateSelect(campoSelect, materialsCampo, state.galleryCampoMaterial);
}

function gallerySkeleton() {
  return `
    <section class="cd-gallery-group">
      <div class="cd-gallery-group__head">
        <div class="cd-skeleton" style="width: 7rem"></div>
        <div class="cd-skeleton" style="width: 3rem"></div>
      </div>
      <div class="cd-gallery-grid">${`<div class="cd-photo cd-photo--skeleton"></div>`.repeat(8)}</div>
    </section>`;
}

function renderGallerySection(containerId, photos, isCampo) {
  const grid = document.getElementById(containerId);
  if (!grid) return;

  if (photos.length === 0) {
    grid.innerHTML = `<div class="cd-empty">
      <span class="material-symbols-outlined">photo_library</span>
      <p>Sem fotografias</p>
      <span>${isCampo
        ? "As fotografias de recebimento de material aparecem aqui."
        : "As fotografias do progresso da obra aparecem aqui."}</span>
    </div>`;
    return;
  }

  const groups = {};
  photos.forEach(p => {
    const cat = getDateCategory(p.createdAt);
    if (!groups[cat]) groups[cat] = [];
    groups[cat].push(p);
  });

  const order = ["Hoje", "Ontem", "Última semana", "Anteriormente neste mês", "Anteriormente"];

  grid.innerHTML = order
    .filter(cat => groups[cat] && groups[cat].length)
    .map(cat => {
      const items = groups[cat];
      const cards = items
        .map(p => {
          const url = p.url || getAssetUrl(p.path);
          const title = galleryPhotoTitle(p);
          const dateStr = formatExecutiveDate(p.createdAt);

          return `<button type="button" class="cd-photo" data-preview-url="${url}" data-preview-title="${escapeHtml(title)}"
              data-preview-date="${dateStr}" data-preview-photo-id="${p.id}"
              aria-label="Ver fotografia: ${escapeHtml(title)}">
            <span class="cd-photo__media">
              <img src="${url}" alt="${escapeHtml(title)}" loading="lazy" />
              <span class="cd-photo__zoom material-symbols-outlined">open_in_full</span>
            </span>
            <span class="cd-photo__meta">
              <strong>${escapeHtml(title)}</strong>
              <span>${dateStr}</span>
            </span>
          </button>`;
        })
        .join("");

      return `<section class="cd-gallery-group">
        <header class="cd-gallery-group__head">
          <h4>${cat}</h4>
          <span>${items.length} ${items.length === 1 ? "foto" : "fotos"}</span>
        </header>
        <div class="cd-gallery-grid">${cards}</div>
      </section>`;
    })
    .join("");
}

function toggleTable(tableId, manual = true) {
  const body = document.querySelector(`[data-table-body="${tableId}"]`);
  const btn = document.querySelector(`[data-toggle-table="${tableId}"]`);
  if (!body) return;

  if (manual) {
    state.collapsedTables[tableId] = !state.collapsedTables[tableId];
    localStorage.setItem("InfoCliente.clientCollapsedTables", JSON.stringify(state.collapsedTables));
  }

  const isCollapsed = state.collapsedTables[tableId];

  if (isCollapsed) {
    body.classList.add("hidden");
  } else {
    body.classList.remove("hidden");
  }

  if (btn) {
    const icon = btn.querySelector(".material-symbols-outlined");
    if (icon) {
      icon.style.transform = isCollapsed ? "rotate(-90deg)" : "rotate(0deg)";
    }
  }
}

function formatBytes(bytes, decimals = 2) {
  if (bytes === 0) return '0 Bytes';
  const k = 1024;
  const dm = decimals < 0 ? 0 : decimals;
  const sizes = ['Bytes', 'KB', 'MB', 'GB', 'TB', 'PB', 'EB', 'ZB', 'YB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(dm)) + ' ' + sizes[i];
}

function openPreview(fileId) {
  const file = state.files.find(f => f.id === fileId);
  if (!file) return;

  const fileUrl = getAssetUrl(file.path);

  document.getElementById("previewFileName").textContent = file.originalName;
  document.getElementById("previewFileMeta").textContent = `${formatBytes(file.size)} • ${formatDateBR(file.createdAt)} • ${file.category}`;
  const downloadBtn = document.getElementById("previewDownloadBtn");
  downloadBtn.href = fileUrl;
  downloadBtn.setAttribute("download", file.originalName);

  const body = document.getElementById("previewBody");
  body.innerHTML = "";

  const mime = (file.mimeType || "").toLowerCase();

  if (mime.startsWith("image/")) {
    body.innerHTML = `<img src="${fileUrl}" class="max-w-full max-h-full rounded-lg shadow-lg object-contain" />`;
  } else if (mime === "application/pdf") {
    body.innerHTML = `<iframe src="${fileUrl}" class="w-full h-full rounded-lg border-0 bg-white"></iframe>`;
  } else {
    body.innerHTML = `
      <div class="text-center">
        <span class="material-symbols-outlined text-7xl text-slate-200 mb-6">description</span>
        <p class="text-slate-500 font-bold mb-4 text-sm">Este arquivo não suporta pré-visualização direta.</p>
        <a href="${fileUrl}" download="${file.originalName}" class="inline-flex items-center gap-2 bg-[#212e3e] text-white px-8 py-3 rounded-xl font-bold hover:scale-105 transition-all">
          <span class="material-symbols-outlined">download</span> Download do Arquivo
        </a>
      </div>
    `;
  }

  document.getElementById("previewPanel").classList.add("open");
  document.getElementById("previewBackdrop").classList.add("open");
}

function wirePreview() {
  document.getElementById("closePreviewBtn")?.addEventListener("click", () => {
    document.getElementById("previewPanel").classList.remove("open");
    document.getElementById("previewBackdrop").classList.remove("open");
  });

  document.getElementById("previewBackdrop")?.addEventListener("click", () => {
    document.getElementById("previewPanel").classList.remove("open");
    document.getElementById("previewBackdrop").classList.remove("open");
  });

  document.addEventListener("click", (e) => {
    const card = e.target.closest("[data-preview-file]");
    if (card && !e.target.closest("button") && !e.target.closest("a")) {
      const id = card.getAttribute("data-preview-file");
      openPreview(id);
    }
  });
}

function wireEvents() {
  // Filters
  const filterSelect = document.getElementById("projectFilter");
  if (filterSelect) {
    filterSelect.addEventListener("change", async (e) => {
      state.projectId = e.target.value;
      syncProjectPicker();
      await renderDashboard(state.projectId);
    });
  }

  // Progress Group Filter
  const progressFilter = document.getElementById("progressGroupFilter");
  if (progressFilter) {
    progressFilter.addEventListener("change", () => {
      renderProgressBreakdownRows();
    });
  }

  document.getElementById("exportContractualPdfBtn")?.addEventListener("click", () => {
    exportContractualSummary("pdf");
  });
  document.getElementById("exportContractualExcelBtn")?.addEventListener("click", () => {
    exportContractualSummary("excel");
  });

  // Stock Filters
  ["stockFilterMaterial", "stockFilterState"].forEach(id => {
    document.getElementById(id)?.addEventListener("input", () => {
      if (dashboardData && dashboardData.stock) {
        renderStockTable(dashboardData.stock);
      }
    });
  });

  // Handle document clicks for interactive components like progress group toggles, breadcrumbs, logic
  document.addEventListener("click", async (e) => {
    // Progress Breakdown Group Toggle
    const toggleRow = e.target?.closest("[data-toggle-progress-group]");
    if (toggleRow) {
      const groupName = toggleRow.getAttribute("data-toggle-progress-group");
      const icon = toggleRow.querySelector("[data-icon]");
      const items = document.querySelectorAll(`[data-progress-item-group="${groupName}"]`);
      let isHidden = false;
      items.forEach(item => {
        isHidden = item.classList.toggle("hidden");
      });
      if (icon) {
        icon.textContent = isHidden ? "chevron_right" : "expand_more";
      }
      return;
    }

    // Progress Sub-tasks Toggle
    const toggleSub = e.target?.closest("[data-toggle-sub-tasks]");
    if (toggleSub) {
      const parentId = toggleSub.getAttribute("data-toggle-sub-tasks");
      const icon = toggleSub.querySelector("[data-sub-icon]");
      const children = document.querySelectorAll(`[data-sub-of="${parentId}"]`);

      let isHidden = false;
      children.forEach(child => {
        isHidden = child.classList.toggle("hidden");
      });

      if (icon) {
        icon.textContent = isHidden ? "chevron_right" : "expand_more";
      }
      return;
    }

    // Breadcrumbs nav for files
    const btnBread = e.target.closest("[data-go-folder]");
    if (btnBread) {
      const fid = btnBread.getAttribute("data-go-folder");
      state.currentFolderId = fid === "root" ? null : fid;

      if (fid === "root") {
        state.breadcrumbs = [];
      } else {
        const crtIdx = state.breadcrumbs.findIndex(x => x.id === fid);
        if (crtIdx >= 0) {
          state.breadcrumbs = state.breadcrumbs.slice(0, crtIdx + 1);
        }
      }
      loadFiles();
    }

    // Lightbox Toggle
    const galleryItem = e.target.closest("[data-preview-url]");
    if (galleryItem) {
      const url = galleryItem.getAttribute("data-preview-url");
      const title = galleryItem.getAttribute("data-preview-title");
      const date = galleryItem.getAttribute("data-preview-date") || "";
      const photoId = galleryItem.getAttribute("data-preview-photo-id");
      openGalleryLightbox({
        url,
        title,
        date,
        projectId: state.projectId !== "all" ? state.projectId : undefined,
        photoId: photoId || undefined,
        portal: true,
      });
      return;
    }

    const lightboxOverlay = document.getElementById("imageLightbox");
    const closeBtn = e.target.closest("#closeLightbox");
    if (closeBtn || e.target === lightboxOverlay) {
      closeGalleryLightbox();
    }

    // Individual Table Toggles
    const toggleTableBtn = e.target.closest("[data-toggle-table]");
    if (toggleTableBtn) {
      const tableId = toggleTableBtn.getAttribute("data-toggle-table");
      toggleTable(tableId, true);
      return;
    }
  });

  // Apply initial states for tables
  document.querySelectorAll("[data-toggle-table]").forEach(btn => {
    const tableId = btn.getAttribute("data-toggle-table");
    toggleTable(tableId, false);
  });

  // Handle ESC key for Lightbox
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") closeGalleryLightbox();
  });
  const updateDates = () => {
    state.startDate = document.getElementById("filterStart")?.value || "";
    state.endDate = document.getElementById("filterEnd")?.value || "";
    loadDashboardData();
  };

  document.getElementById("filterStart")?.addEventListener("change", updateDates);
  document.getElementById("filterEnd")?.addEventListener("change", updateDates);

  // Gallery Filters - Obra
  const updateGalleryObraDates = () => {
    state.galleryObraStartDate = document.getElementById("galleryObraFilterStart")?.value || "";
    state.galleryObraEndDate = document.getElementById("galleryObraFilterEnd")?.value || "";
    if (state.activeTab === "galeria-obra") loadPhotos();
  };
  document.getElementById("galleryObraFilterStart")?.addEventListener("change", updateGalleryObraDates);
  document.getElementById("galleryObraFilterEnd")?.addEventListener("change", updateGalleryObraDates);
  document.getElementById("galleryObraFilterMaterial")?.addEventListener("change", (e) => {
    state.galleryObraMaterial = e.target.value;
    if (state.activeTab === "galeria-obra") loadPhotos();
  });

  // Gallery Filters - Campo
  const updateGalleryCampoDates = () => {
    state.galleryCampoStartDate = document.getElementById("galleryCampoFilterStart")?.value || "";
    state.galleryCampoEndDate = document.getElementById("galleryCampoFilterEnd")?.value || "";
    if (state.activeTab === "galeria-campo") loadPhotos();
  };
  document.getElementById("galleryCampoFilterStart")?.addEventListener("change", updateGalleryCampoDates);
  document.getElementById("galleryCampoFilterEnd")?.addEventListener("change", updateGalleryCampoDates);
  document.getElementById("galleryCampoFilterMaterial")?.addEventListener("change", (e) => {
    state.galleryCampoMaterial = e.target.value;
    if (state.activeTab === "galeria-campo") loadPhotos();
  });

  // Stock Filters
  const reloadStock = () => { if (state.activeTab === "stock") loadStockData(); };
  document.getElementById("stockSummaryFilter")?.addEventListener("input", reloadStock);
  document.getElementById("stockDailyFilterMaterial")?.addEventListener("input", reloadStock);
  document.getElementById("stockDailyFilterDate")?.addEventListener("change", reloadStock);
  document.getElementById("stockDailyFilterType")?.addEventListener("change", reloadStock);

  // Progress Diary Filters
  const reloadProgressDiary = () => { if (state.activeTab === "obra") loadProgressHistoryData(); };
  document.getElementById("progressDailyFilterTask")?.addEventListener("input", reloadProgressDiary);
  document.getElementById("progressDailyFilterDate")?.addEventListener("change", reloadProgressDiary);

  // Tabs — event delegation para funcionar com botões dentro do conteúdo
  document.addEventListener("click", (e) => {
    const tabBtn = e.target?.closest("[data-tab-trigger]");
    if (tabBtn) {
      state.activeTab = tabBtn.getAttribute("data-tab-trigger");
      updateTabUI();
    }
  });

  wireFileNavigation();
}

// --- Wire Events ---
function wireStockEvents() {
  // Sub-tabs
  document.querySelectorAll("[data-stock-subtab]").forEach(btn => {
    btn.addEventListener("click", () => {
      if (btn.dataset.permDenied === "true" || btn.classList.contains("hidden")) return;
      state.stockSubTab = btn.getAttribute("data-stock-subtab");

      // Update buttons UI
      document.querySelectorAll("[data-stock-subtab]").forEach((b) => {
        b.classList.toggle("is-active", b === btn);
      });

      // Update content visibility
      const historyContent = document.getElementById("stock_history_content");
      const inventoryContent = document.getElementById("stock_inventory_content");
      const galleryContent = document.getElementById("stock_gallery_content");
      const requestsContent = document.getElementById("stock_requests_content");

      if (historyContent) historyContent.classList.add("hidden");
      if (inventoryContent) inventoryContent.classList.add("hidden");
      if (galleryContent) galleryContent.classList.add("hidden");
      if (requestsContent) requestsContent.classList.add("hidden");

      const targetContent = document.getElementById(`stock_${state.stockSubTab}_content`);
      if (targetContent) targetContent.classList.remove("hidden");

      if (state.stockSubTab === "requests") {
        loadStockRequests();
      }
    });
  });

  // Initial badge update
  updateStockRequestsBadge();

  document.addEventListener("click", (e) => {
    const rowStock = e.target.closest("[data-view-stock]");
    if (rowStock) {
      openStockMovementDetailModal(rowStock.dataset.viewStock);
      return;
    }
    const rowInv = e.target.closest("[data-view-inventory]");
    if (rowInv) {
      const [productId, warehouseId] = String(rowInv.dataset.viewInventory || "").split("::");
      openStockInventoryDetailModal(productId, warehouseId || null);
    }
  });
}

async function updateStockRequestsBadge() {
  try {
    if (!state.projectId || state.projectId === "all") return;
    const plans = (await apiRequest(`/daily-plans?projectId=${encodeURIComponent(state.projectId)}`) || [])
      .filter(p => p.status === "PENDING_MATERIAL");
    const badge = document.getElementById("stock_requests_badge");
    if (badge) {
      if (plans.length > 0) {
        badge.classList.remove("hidden");
      } else {
        badge.classList.add("hidden");
      }
    }
  } catch (err) {
    console.error("Erro ao atualizar stock badge:", err);
  }
}

async function loadStockRequests() {
  const container = document.getElementById("stockRequestsContainer");
  if (!container) return;

  if (!state.projectId || state.projectId === "all") {
    container.innerHTML = `<div class="p-10 text-center text-slate-400 font-bold">Selecione uma obra para ver os pedidos.</div>`;
    return;
  }

  container.innerHTML = `<div class="p-10 text-center"><div class="animate-spin rounded-full h-8 w-8 border-b-2 border-amber-500 mx-auto"></div></div>`;

  try {
    const plans = (await apiRequest(`/daily-plans?projectId=${encodeURIComponent(state.projectId)}`) || [])
      .filter(p => p.status === "PENDING_MATERIAL");

    if (!plans.length) {
      container.innerHTML = `
                <div class="p-10 text-center bg-slate-50 rounded-2xl border-2 border-dashed border-slate-100">
                    <span class="material-symbols-outlined text-4xl text-slate-300 mb-2">fact_check</span>
                    <p class="text-slate-500 font-bold">Sem pedidos pendentes para esta obra.</p>
                </div>
            `;
      return;
    }

    const esc = (t) => (t || "").toString().replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

    container.innerHTML = plans.map(p => `
            <div class="bg-white rounded-3xl border border-slate-100 shadow-sm overflow-hidden flex flex-col lg:flex-row">
                <div class="p-6 flex-1">
                    <div class="flex items-center gap-3 mb-4">
                        <span class="px-2 py-1 bg-amber-100 text-amber-600 rounded-lg text-[10px] font-black tracking-widest uppercase">Aguardando Material</span>
                        <span class="text-xs font-bold text-slate-400">${new Date(p.date).toLocaleDateString('pt-PT')}</span>
                    </div>
                    <h3 class="text-lg font-bold text-slate-900 mb-1">${esc(p.description || "Sem descrição")}</h3>
                    <p class="text-xs text-slate-500 mb-4">${p.tasks.length} Tarefas associadas</p>

                    <div class="bg-slate-50 rounded-2xl p-4 border border-slate-100">
                        <h5 class="text-xs font-black uppercase tracking-widest text-slate-400 mb-3 flex items-center gap-2">
                            <span class="material-symbols-outlined text-sm">inventory_2</span> Materiais Requisitados
                        </h5>
                        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            ${p.materials.map(m => `
                                <div class="bg-white rounded-xl p-3 shadow-sm border border-slate-100 flex items-center justify-between">
                                    <span class="text-sm font-bold text-slate-800 line-clamp-1">${esc(m.product?.name || "Desconhecido")}</span>
                                    <span class="bg-amber-100 text-amber-800 px-2 py-1 rounded-lg text-xs font-black">${m.requestedQty}</span>
                                </div>
                            `).join('')}
                        </div>
                    </div>
                </div>

                </div>
            </div>
        `).join('');

  } catch (err) {
    container.innerHTML = `<div class="p-8 text-center text-red-600 bg-red-50 rounded-2xl font-bold">Erro: ${err.message}</div>`;
  }
}

// O cliente apenas visualiza, por isso removemos a função providePlanMaterialsGlobal deste ficheiro

// Filtro de pesquisa do diário (apenas entradas)
const searchInput = document.getElementById("stockFilterSearch");

if (searchInput) {
  searchInput.addEventListener("input", () => {
    state.stockFilters.search = searchInput.value;
    renderStockMovements(stockPageData.movements || []);
  });
}


function hoistTabs() {
  // Ensure all .tab-content divs are direct children of <main>
  // This corrects any HTML nesting errors without touching the HTML source
  const main = document.querySelector("main");
  if (!main) return;
  document.querySelectorAll(".tab-content").forEach(tab => {
    if (tab.parentElement !== main) {
      main.appendChild(tab);
    }
  });
}

async function init() {
  hoistTabs(); // Fix any tab nesting issues first
  mountAppHeader();
  initMobileMenu();
  wireLogout();

  const user = JSON.parse(localStorage.getItem("InfoCliente.user") || "{}");
  if (user) {
    const userDisplay = document.getElementById("userName");
    if (userDisplay) userDisplay.textContent = user.name || user.email || "Cliente";

    // Se for um cliente, podemos mostrar também o nome da empresa se houver um local para isso
    const clientHeader = document.getElementById("clientNameHeader");
    if (clientHeader && user.client) {
      clientHeader.textContent = user.client.name;
    }
  }

  wireUsersNav();
  await initPermissionLayer();
  const firstTab = activateFirstVisibleProjectTab();
  if (firstTab) state.activeTab = firstTab;
  activateFirstVisibleStockSubtab();
  wireEvents();
  wireProjectPicker();
  wirePreview();
  wireStockEvents();
  loadDashboardData();

  // Global click for photos and lightbox (evidências de stock — sem download de galeria)
  document.addEventListener("click", e => {
    const photoItem = e.target.closest("[data-preview-photo]");
    if (photoItem) {
      const img = photoItem.querySelector("img");
      if (img) {
        openGalleryLightbox({
          url: img.src,
          title: "Evidência de Obra",
          date: "",
        });
      }
      return;
    }

    if (e.target.id === "imageLightbox" || e.target.closest("#closeLightbox")) {
      closeGalleryLightbox();
    }
  });

  initGalleryLightboxActions();
}

document.addEventListener("DOMContentLoaded", init);
