import { apiRequest, apiUpload, getAssetUrl } from "/services/api.js";
import { guardPageAccess, initPermissionLayer } from "/shared/permissions.js";
import { wireLogout, wireUsersNav } from "/shared/session.js";
import { applyEmbedMode, isEmbeddedView } from "/shared/embedMode.js";
import { openQuotePricingModal, submitQuoteForm } from "/shared/quotePricingModal.js";
import {
  computeQuoteLineFiscalBreakdown,
  formatFiscalAmount,
} from "/shared/supplierFiscal.js";
import { initExtraRequestModal, wireExtraRequestButton } from "/shared/extraRequestModal.js";
import { escapeHtml } from "/shared/ui.js";

applyEmbedMode();

let currentProjectId = null;
let currentNeeds = [];
let currentSuppliers = [];
let allProjects = [];
let pendingBundleProforma = null;
const GERAL_SCOPE = "__geral__";

function isGeralScope() {
  return !currentProjectId;
}

document.addEventListener("DOMContentLoaded", async () => {
  const ok = await guardPageAccess("obras:view|stock:view|logistica:view");
  if (!ok) return;

  await initPermissionLayer();
  wireLogout();
  wireUsersNav();
  await initExtraRequestModal({
    showToast,
    onSuccess: async () => {
      await loadNeeds();
    },
  });
  wireExtraRequestButton("btnNewExtra", () => {
    if (isGeralScope()) {
      return { type: "GERAL", lockType: true };
    }
    return {
      type: "OBRA",
      projectId: currentProjectId,
      lockType: true,
      lockProject: true,
    };
  });

  const urlParams = new URLSearchParams(window.location.search);
  if (urlParams.get("embed") === "1") document.body.classList.add("is-embed");
  const scope = urlParams.get("scope");
  currentProjectId =
    scope === "geral"
      ? null
      : urlParams.get("project") || localStorage.getItem("InfoCliente.currentProjectId");

  await loadProjects();

  initEvents();

  const backBtn = document.getElementById("btnBackToBudget");
  if (document.body.classList.contains("is-embed")) {
    if (backBtn) backBtn.style.display = "none";
  } else if (isGeralScope()) {
    if (backBtn) backBtn.style.display = "none";
    document.getElementById("selectedProjName").textContent = "Pedidos Gerais";
  } else {
    if (backBtn) backBtn.href = `../projectView.html?id=${currentProjectId}&tab=orcamento_cotacao`;
  }

  await loadSuppliers();
  await loadNeeds();
});

// ── Load Projects ──────────────────────────────────────────────────────────────
/** Limita o comprimento das opções do seletor (a lista nativa ajusta-se à opção mais longa). */
function shortOptionLabel(text, max = 56) {
  const t = String(text || "").trim();
  return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t;
}

async function loadProjects() {
  try {
    const data = await apiRequest("/projects?pageSize=100&sort=updatedAt_desc");
    allProjects = data.items || [];
    const selector = document.getElementById("projectSelector");
    
    if (selector) {
      selector.innerHTML =
        `<option value="${GERAL_SCOPE}" ${isGeralScope() ? "selected" : ""}>Pedidos Gerais</option>` +
        allProjects
          .map(
            (p) =>
              `<option value="${escapeHtml(p.id)}" title="${escapeHtml(p.name)}" ${p.id === currentProjectId ? "selected" : ""}>${escapeHtml(shortOptionLabel(p.name))}</option>`
          )
          .join("");
      
      if (!document.body.classList.contains("is-embed")) {
        selector.classList.remove("hidden");
        selector.addEventListener("change", (e) => {
          const id = e.target.value;
          if (id === GERAL_SCOPE || !id) {
            localStorage.removeItem("InfoCliente.currentProjectId");
            window.location.href = `?scope=geral`;
            return;
          }
          localStorage.setItem("InfoCliente.currentProjectId", id);
          window.location.href = `?project=${id}`;
        });
      }
      
      if (currentProjectId) {
        const p = allProjects.find(x => x.id === currentProjectId);
        if (p) {
          document.getElementById("selectedProjName").textContent = p.name;
        }
      }
    }
  } catch (err) {
    console.error("Erro a carregar obras:", err);
  }
}

function initEvents() {
  document.getElementById("formAddQuote").addEventListener("submit", (e) =>
    submitQuoteForm(e, {
      apiRequest,
      apiUpload,
      showToast,
      suppliers: currentSuppliers,
      openProformaViewer: window.openProformaViewer,
    })
  );

  const searchInput = document.getElementById("searchPendentes");
  const filterCc = document.getElementById("filterCentroCusto");
  if (searchInput) searchInput.addEventListener("input", renderNeeds);
  if (filterCc) filterCc.addEventListener("change", renderNeeds);
  document.getElementById("selectAllPendentes")?.addEventListener("change", (e) => {
    document.querySelectorAll(".need-batch-check").forEach((cb) => {
      cb.checked = e.target.checked;
    });
    syncBatchQuoteButton();
  });
  document.getElementById("btnBatchQuote")?.addEventListener("click", openBatchQuoteModal);
  document.getElementById("btnCloseBatchQuote")?.addEventListener("click", () => {
    document.getElementById("modalBatchQuote")?.classList.remove("open");
  });
  document.getElementById("btnSaveBatchQuote")?.addEventListener("click", submitBatchQuote);
  document.getElementById("batchQuoteSupplier")?.addEventListener("change", refreshBatchFiscalTotals);
  document.getElementById("btnCloseBundleProforma")?.addEventListener("click", () => {
    document.getElementById("modalBundleProforma")?.classList.remove("open");
    pendingBundleProforma = null;
  });
  document.getElementById("btnSubmitBundleProforma")?.addEventListener("click", submitBundleProforma);
}

// ==========================================
// PENDENTES / NEEDS
// ==========================================
async function loadNeeds() {
  try {
    const data = isGeralScope()
      ? await apiRequest("/quotes/geral/needs")
      : await apiRequest(`/quotes/project/${currentProjectId}/needs`);
    currentNeeds = data.items || [];

    const filterCc = document.getElementById("filterCentroCusto");
    if (filterCc) {
      if (isGeralScope()) {
        const cats = [];
        const seen = new Set();
        currentNeeds.forEach((n) => {
          const label =
            n.extraRequest?.costCategory?.name ||
            n.extraRequest?.generalCostCenter?.name ||
            "Geral";
          const key = String(label).toLowerCase();
          if (seen.has(key)) return;
          seen.add(key);
          cats.push(label);
        });
        cats.sort((a, b) => a.localeCompare(b, "pt"));
        const currentVal = filterCc.value;
        filterCc.innerHTML =
          '<option value="">Todas as categorias</option>' +
          cats.map((c) => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join("");
        if (cats.includes(currentVal)) filterCc.value = currentVal;
      } else {
        try {
          const ccData = await apiRequest(`/cost-centers/project/${currentProjectId}`);
          const ccs = ccData.items || [];
          ccs.sort((a, b) => a.name.localeCompare(b.name));
          const currentVal = filterCc.value;
          filterCc.innerHTML = '<option value="">Todos Centros de Custo</option>' + 
            ccs.map(c => `<option value="${escapeHtml(c.id)}">${escapeHtml(c.name)}</option>`).join("");
          if (ccs.some(c => c.id === currentVal)) {
            filterCc.value = currentVal;
          }
        } catch (ccErr) {
          console.error("Erro a carregar centros de custo:", ccErr);
        }
      }
    }

    renderNeeds();
  } catch (err) {
    console.error("Erro a carregar needs:", err);
    document.getElementById("pendentesTableBody").innerHTML = `<tr><td colspan="8"><div class="finance-empty">Não foi possível carregar: ${escapeHtml(err.message)}</div></td></tr>`;
  }
}

function renderNeeds() {
  const tbody = document.getElementById("pendentesTableBody");
  
  const searchInput = document.getElementById("searchPendentes");
  const filterCc = document.getElementById("filterCentroCusto");
  
  const term = searchInput ? searchInput.value.toLowerCase() : "";
  const ccId = filterCc ? filterCc.value : "";

  let filtered = currentNeeds;
  
  if (term) {
    filtered = filtered.filter(n => n.description.toLowerCase().includes(term));
  }
  
  if (ccId) {
    filtered = filtered.filter((n) => {
      if (isGeralScope()) {
        const label =
          n.extraRequest?.costCategory?.name ||
          n.extraRequest?.generalCostCenter?.name ||
          "Geral";
        return label === ccId;
      }
      return String(n.costCenter?.id || n.costCenterId) === String(ccId);
    });
  }

  renderSummary(filtered);
  if (statusFilter) filtered = filtered.filter((n) => n.status === statusFilter);

  document.getElementById("pendentesCount").textContent =
    `· ${filtered.length} artigo${filtered.length === 1 ? "" : "s"}`;

  if (filtered.length === 0) {
    tbody.innerHTML = `<tr><td colspan="8"><div class="finance-empty">${
      currentNeeds.length ? "Nada a mostrar com estes filtros." : "Ainda não há artigos em cotação nesta obra."
    }</div></td></tr>`;
    syncBatchQuoteButton();
    return;
  }

  const groups = groupNeedsForTable(filtered);
  tbody.innerHTML = groups.map((group) => {
    if (group.type === "bundle") return renderBundleGroup(group);
    return renderNeedRow(group.needs[0], { variant: "single" });
  }).join("");

  tbody.querySelectorAll(".need-batch-check").forEach((cb) => {
    cb.addEventListener("change", syncBatchQuoteButton);
  });
  syncBatchQuoteButton();
}

const NEED_STATUS_LABELS = {
  PENDING: "Pendente",
  IN_QUOTATION: "Em Cotação",
  ORDERED: "Encomenda",
  EM_ANALISE: "Em Análise",
  APPROVED: "Aprovado",
  REJECTED: "Rejeitado",
};

const NEED_STATUS_CLASSES = {
  PENDING: "fcal-pill--slate",
  IN_QUOTATION: "fcal-pill--blue",
  ORDERED: "fcal-pill--warn",
  EM_ANALISE: "fcal-pill--warn",
  APPROVED: "fcal-pill--good",
  REJECTED: "fcal-pill--bad",
};

/** Filtro rápido por estado (os chips por cima da tabela). */
let statusFilter = "";

const SUMMARY_STATUSES = ["PENDING", "IN_QUOTATION", "EM_ANALISE", "APPROVED", "ORDERED", "REJECTED"];

/** Indicadores e chips do topo, contados sobre a pesquisa e o centro de custo (antes do filtro de estado). */
function renderSummary(list) {
  const count = (s) => list.filter((n) => n.status === s).length;
  const semPreco = list.filter((n) => ["PENDING", "IN_QUOTATION"].includes(n.status) && !(n.quotes || []).length).length;
  const kpiEl = document.getElementById("cotKpis");
  if (kpiEl) {
    const card = (tom, titulo, valor, nota) =>
      `<div class="fx2-k fx2-k--${tom}"><span class="fx2-kt">${escapeHtml(titulo)}</span><b class="fx2-kv">${valor}</b><span class="fx2-kn">${nota || "&nbsp;"}</span></div>`;
    kpiEl.innerHTML = [
      card("neu", "Por tratar", count("PENDING") + count("IN_QUOTATION"), semPreco ? `${semPreco} ainda sem nenhum preço` : "todos com preços"),
      card(count("EM_ANALISE") ? "warn" : "neu", "Em análise", count("EM_ANALISE"), "à espera de aprovação"),
      card("good", "Aprovados", count("APPROVED"), "preço escolhido"),
      card("warn", "Encomendados", count("ORDERED"), "à espera da proforma"),
    ].join("");
  }
  const chipsEl = document.getElementById("cotChips");
  if (chipsEl) {
    const chip = (v, label, n) =>
      `<button type="button" class="fx2-chip${statusFilter === v ? " on" : ""}" data-status-chip="${v}"><span>${escapeHtml(label)}</span><b>${n}</b></button>`;
    chipsEl.innerHTML =
      chip("", "Todos", list.length) +
      SUMMARY_STATUSES.filter((s) => count(s) || statusFilter === s)
        .map((s) => chip(s, NEED_STATUS_LABELS[s], count(s)))
        .join("");
    chipsEl.querySelectorAll("[data-status-chip]").forEach((b) =>
      b.addEventListener("click", () => {
        statusFilter = b.dataset.statusChip;
        renderNeeds();
      })
    );
  }
}

function formatEfRef(num) {
  if (num == null || num === "") return "";
  return `EF${String(num).padStart(3, "0")}`;
}

function needBundleMeta(n) {
  const q = (n.quotes || []).find((x) => x.supplierOrder?.id || x.supplierOrderId || x.orderNumber != null);
  if (!q) return null;
  return {
    orderId: q.supplierOrder?.id || q.supplierOrderId || null,
    orderNumber: q.supplierOrder?.orderNumber ?? q.orderNumber ?? null,
    supplierName: q.supplier?.name || "Fornecedor",
    proformaUrl: q.supplierOrder?.proformaUrl || q.proformaUrl || null,
    quoteId: q.id,
  };
}

function needBundleKey(n) {
  const meta = needBundleMeta(n);
  if (!meta) return null;
  if (meta.orderId) return `so:${meta.orderId}`;
  if (meta.orderNumber != null) return `ef:${meta.orderNumber}`;
  return null;
}

function groupNeedsForTable(filtered) {
  const used = new Set();
  const groups = [];
  for (const n of filtered) {
    if (used.has(n.id)) continue;
    const key = needBundleKey(n);
    if (!key) {
      used.add(n.id);
      groups.push({ type: "single", needs: [n] });
      continue;
    }
    const siblings = filtered.filter((x) => needBundleKey(x) === key);
    siblings.forEach((x) => used.add(x.id));
    if (siblings.length >= 2) {
      groups.push({ type: "bundle", key, needs: siblings, meta: needBundleMeta(n) });
    } else {
      groups.push({ type: "single", needs: siblings });
    }
  }
  return groups;
}

function costCenterLabel(n) {
  return escapeHtml(
    n.costCenter?.name ||
    n.extraRequest?.costCategory?.name ||
    n.extraRequest?.generalCostCenter?.name ||
    (isGeralScope() ? "Geral" : "—")
  );
}

function statusBadge(status) {
  return `<span class="fcal-pill ${NEED_STATUS_CLASSES[status] || "fcal-pill--slate"}">${escapeHtml(NEED_STATUS_LABELS[status] || status)}</span>`;
}

function renderNeedRow(n, { variant = "single" } = {}) {
  const qty = n.quantity ? Number(n.quantity).toLocaleString("pt-PT", { minimumFractionDigits: 2 }) : "—";
  const quotesCount = n.quotes ? n.quotes.length : 0;

  let bestQuotePriceStr = "";
  if (quotesCount > 0 && n.status === "IN_QUOTATION") {
    const minPrice = Math.min(...n.quotes.map((q) => Number(q.quotedPrice)));
    bestQuotePriceStr = `<div class="fx2-mut">melhor preço <b>${Number(minPrice).toLocaleString("pt-PT", { minimumFractionDigits: 2 })}</b></div>`;
  }

  const isApproved = n.status === "APPROVED";
  const isOrdered = n.status === "ORDERED";
  const isPedidoQuote = Boolean(n.extraRequestId || n.purchaseOrderId);
  const sourceBadge = isPedidoQuote ? ` <span class="fcal-pill fcal-pill--good">pedido</span>` : "";

  const meta = needBundleMeta(n);
  const efRef = meta?.orderNumber != null ? formatEfRef(meta.orderNumber) : "";
  const canBatch = ["IN_QUOTATION", "PENDING"].includes(n.status) && !efRef && variant === "single";
  const isChild = variant === "child";

  const label = isChild ? "Ver" : isApproved ? "Ver cotação" : isOrdered ? "Proforma" : "Precificar";
  const primary = !isChild && !isApproved;
  const actionBtn = `<button type="button" onclick="openQuoteModal('${n.id}')" class="cot-btn${primary ? " cot-btn--pri" : ""}">${label}</button>`;

  return `
      <tr class="${isChild ? "quote-bundle-child" : ""}">
        <td>${canBatch ? `<input type="checkbox" class="need-batch-check accent-emerald-600" value="${n.id}" aria-label="Seleccionar">` : ""}</td>
        <td class="fx2-mut" style="white-space:nowrap">${new Date(n.createdAt).toLocaleDateString("pt-PT")}</td>
        <td>${costCenterLabel(n)}</td>
        <td>
          <div>${isChild ? `<span class="fx2-mut">↳ </span>` : ""}<b>${escapeHtml(n.description)}</b>${sourceBadge}</div>
          ${bestQuotePriceStr}
          ${!isChild && efRef ? `<div class="fx2-mut"><b>${escapeHtml(efRef)}</b> · ${escapeHtml(meta?.supplierName || "Encomenda")}</div>` : ""}
        </td>
        <td class="r">${qty} <span class="fx2-mut">${escapeHtml(n.unit || "")}</span></td>
        <td class="r">${quotesCount}</td>
        <td>${statusBadge(n.status)}</td>
        <td class="r">${actionBtn}</td>
      </tr>
    `;
}

function renderBundleGroup(group) {
  const { needs, meta } = group;
  const first = needs[0];
  const ref = meta?.orderNumber != null ? formatEfRef(meta.orderNumber) : "Cotação conjunta";
  const supplier = meta?.supplierName || "Fornecedor";
  const allHaveProforma = needs.every((n) => {
    const m = needBundleMeta(n);
    return Boolean(m?.proformaUrl);
  });
  const statuses = [...new Set(needs.map((n) => n.status))];
  const groupStatus = statuses.length === 1
    ? statuses[0]
    : statuses.includes("ORDERED")
      ? "ORDERED"
      : statuses.includes("EM_ANALISE")
        ? "EM_ANALISE"
        : first.status;
  const leadId = first.id;
  const action = allHaveProforma
    ? `<button type="button" onclick="viewBundleProforma('${leadId}')" class="cot-btn">Ver proforma</button>`
    : `<button type="button" onclick="openBundleProformaFromNeed('${leadId}')" class="cot-btn cot-btn--pri">Proforma</button>`;

  const head = `
    <tr class="quote-bundle-head">
      <td></td>
      <td class="fx2-mut" style="white-space:nowrap">${new Date(first.createdAt).toLocaleDateString("pt-PT")}</td>
      <td>${costCenterLabel(first)}</td>
      <td>
        <div><b>${escapeHtml(ref)} · ${escapeHtml(supplier)}</b></div>
        <div class="fx2-mut">${needs.length} artigos cotados em conjunto — uma proforma para o pedido</div>
      </td>
      <td class="r">${needs.length} artigos</td>
      <td class="r"></td>
      <td>${statusBadge(groupStatus)}</td>
      <td class="r">${action}</td>
    </tr>`;

  const children = needs.map((n, idx) => {
    const row = renderNeedRow(n, { variant: "child" });
    return idx === needs.length - 1 ? row.replace('quote-bundle-child"', 'quote-bundle-child quote-bundle-last"') : row;
  }).join("");

  return head + children;
}

function bundlePayloadFromNeed(needId) {
  const need = currentNeeds.find((n) => n.id === needId);
  if (!need) return null;
  const key = needBundleKey(need);
  const siblings = key
    ? currentNeeds.filter((n) => needBundleKey(n) === key)
    : [need];
  const meta = needBundleMeta(need);
  return {
    orderId: meta?.orderId || null,
    orderNumber: meta?.orderNumber ?? null,
    supplierName: meta?.supplierName || "Fornecedor",
    quoteId: meta?.quoteId || null,
    proformaUrl: meta?.proformaUrl || null,
    items: siblings.map((n) => ({
      description: n.description,
      quantity: n.quantity,
      unit: n.unit,
    })),
  };
}

window.openBundleProformaFromNeed = function (needId) {
  const payload = bundlePayloadFromNeed(needId);
  if (!payload) return;
  openBundleProformaModal(payload);
};

window.viewBundleProforma = function (needId) {
  const payload = bundlePayloadFromNeed(needId);
  const url = payload?.proformaUrl ? getAssetUrl(payload.proformaUrl) : null;
  if (!url) {
    showToast("Este pedido ainda não tem proforma", "warning");
    return;
  }
  window.openProformaViewer(url);
};

function openBundleProformaModal(payload) {
  pendingBundleProforma = payload;
  const ref = payload.orderNumber != null ? formatEfRef(payload.orderNumber) : "Cotação conjunta";
  const title = document.getElementById("bundleProformaTitle");
  const subtitle = document.getElementById("bundleProformaSubtitle");
  const list = document.getElementById("bundleProformaItems");
  const file = document.getElementById("bundleProformaFile");
  if (title) title.textContent = `Proforma · ${ref}`;
  if (subtitle) subtitle.textContent = `${payload.supplierName} — ${payload.items.length} item(ns) no mesmo pedido`;
  if (list) {
    list.innerHTML = payload.items
      .map((item) => {
        const qty = item.quantity != null ? Number(item.quantity).toLocaleString("pt-PT") : "—";
        return `<li>${escapeHtml(item.description)} · ${qty} ${escapeHtml(item.unit || "")}</li>`;
      })
      .join("");
  }
  if (file) file.value = "";
  document.getElementById("modalBundleProforma")?.classList.add("open");
}

async function submitBundleProforma() {
  if (!pendingBundleProforma) return;
  const file = document.getElementById("bundleProformaFile")?.files?.[0];
  if (!file) {
    showToast("Seleccione o ficheiro da proforma", "error");
    return;
  }
  const fd = new FormData();
  fd.append("proforma", file);
  const path = pendingBundleProforma.orderId
    ? `/quotes/supplier-orders/${pendingBundleProforma.orderId}/proforma`
    : pendingBundleProforma.quoteId
      ? `/quotes/${pendingBundleProforma.quoteId}/proforma`
      : null;
  if (!path) {
    showToast("Não foi possível identificar o pedido", "error");
    return;
  }
  try {
    const result = await apiUpload(path, fd, "POST");
    document.getElementById("modalBundleProforma")?.classList.remove("open");
    const count = result.itemCount || pendingBundleProforma.items.length;
    showToast(`Proforma aplicada aos ${count} itens do pedido`, "success");
    const url = result.order?.proformaUrl || result.quote?.proformaUrl;
    pendingBundleProforma = null;
    await loadNeeds();
    if (url) {
      setTimeout(() => {
        if (confirm("Proforma carregada. Deseja visualizar agora?")) {
          window.openProformaViewer(getAssetUrl(url));
        }
      }, 200);
    }
  } catch (err) {
    showToast(err?.data?.message || err.message || "Erro ao carregar a proforma", "error");
  }
}

function needOrderRef(n) {
  const meta = needBundleMeta(n);
  if (meta?.orderNumber == null) return "";
  return formatEfRef(meta.orderNumber);
}

function selectedBatchNeeds() {
  return [...document.querySelectorAll(".need-batch-check:checked")]
    .map((cb) => currentNeeds.find((n) => n.id === cb.value))
    .filter(Boolean);
}

function syncBatchQuoteButton() {
  const btn = document.getElementById("btnBatchQuote");
  const n = selectedBatchNeeds().length;
  if (btn) {
    btn.disabled = n < 2;
    btn.title = n < 2 ? "Seleccione pelo menos 2 itens" : `Precificar ${n} itens no mesmo fornecedor`;
  }
}

function openBatchQuoteModal() {
  const needs = selectedBatchNeeds();
  if (needs.length < 2) {
    showToast("Seleccione pelo menos dois itens", "warning");
    return;
  }
  const sel = document.getElementById("batchQuoteSupplier");
  if (sel) {
    sel.innerHTML =
      `<option value="">Seleccionar fornecedor...</option>` +
      currentSuppliers
        .filter((s) => s.active !== false)
        .map((s) => `<option value="${escapeHtml(s.id)}">${escapeHtml(s.name)}</option>`)
        .join("");
  }
  const body = document.getElementById("batchQuoteItemsBody");
  if (body) {
    body.innerHTML = needs
      .map((n) => {
        const qty = Number(n.quantity) || 1;
        return `<tr class="border-t border-slate-100" data-need-id="${n.id}">
          <td class="py-2 px-3 text-sm font-semibold text-slate-800">${escapeHtml(n.description)}</td>
          <td class="py-2 px-3 text-center">
            <input type="number" min="0" step="0.01" value="${qty}" data-qty
              class="w-16 h-9 px-2 border border-slate-200 rounded-lg text-center text-sm">
            <span class="text-[10px] text-slate-400 ml-1">${escapeHtml(n.unit || "")}</span>
          </td>
          <td class="py-2 px-3 text-right">
            <input type="number" min="0" step="0.01" value="" data-price required
              class="w-24 h-9 px-2 border border-slate-200 rounded-lg text-right text-sm" placeholder="0,00">
          </td>
          <td class="py-2 px-2 text-center">
            <input type="number" min="0" max="100" step="0.01" value="" data-vat
              class="w-16 h-9 px-1 border border-slate-200 rounded-lg text-center text-sm" placeholder="0">
          </td>
          <td class="py-2 px-2 text-center">
            <input type="number" min="0" max="100" step="0.01" value="" data-wh
              class="w-16 h-9 px-1 border border-slate-200 rounded-lg text-center text-sm" placeholder="0">
          </td>
          <td class="py-2 px-2 text-center">
            <input type="number" min="0" max="100" step="0.01" value="" data-disc
              class="w-16 h-9 px-1 border border-slate-200 rounded-lg text-center text-sm" placeholder="0">
          </td>
          <td class="py-2 px-3 text-right text-xs font-bold text-slate-700 tabular-nums" data-line-base>—</td>
        </tr>`;
      })
      .join("");
  }
  const notes = document.getElementById("batchQuoteNotes");
  if (notes) notes.value = "";
  const file = document.getElementById("batchQuoteProforma");
  if (file) file.value = "";
  document.getElementById("batchQuoteItemsBody")?.querySelectorAll("[data-qty], [data-price], [data-vat], [data-wh], [data-disc]").forEach((el) => {
    el.addEventListener("input", refreshBatchFiscalTotals);
  });
  wireBatchQuoteInvoiceScanner(needs);
  document.getElementById("modalBatchQuote")?.classList.add("open");
  refreshBatchFiscalTotals();
}

function readLinePercent(el) {
  const raw = el?.value?.trim();
  if (!raw) return 0;
  const n = parseFloat(raw);
  return Number.isFinite(n) && n >= 0 ? n : 0;
}

function refreshBatchFiscalTotals() {
  let baseSum = 0;
  let netSum = 0;
  const extraByKind = { discount: 0, vat: 0, withholding: 0 };

  document.querySelectorAll("#batchQuoteItemsBody tr").forEach((tr) => {
    const qty = parseFloat(tr.querySelector("[data-qty]")?.value || "0") || 0;
    const price = parseFloat(tr.querySelector("[data-price]")?.value || "0") || 0;
    const base = qty * price;
    baseSum += base;
    const br = computeQuoteLineFiscalBreakdown(
      {
        vatPercent: readLinePercent(tr.querySelector("[data-vat]")),
        withholdingPercent: readLinePercent(tr.querySelector("[data-wh]")),
        discountPercent: readLinePercent(tr.querySelector("[data-disc]")),
      },
      base
    );
    netSum += br.net;
    extraByKind.discount += br.discount || 0;
    extraByKind.vat += br.vat || 0;
    extraByKind.withholding += br.withholding || 0;
    const cell = tr.querySelector("[data-line-base]");
    if (cell) {
      cell.textContent = Number.isFinite(base)
        ? base.toLocaleString("pt-PT", { minimumFractionDigits: 2, maximumFractionDigits: 2 })
        : "—";
    }
  });

  const box = document.getElementById("batchQuoteTotals");
  if (!box) return;
  if (baseSum <= 0) {
    box.innerHTML = `<p class="text-xs text-slate-500 font-semibold">Preencha os preços para ver o total com impostos.</p>`;
    return;
  }

  const money = (n) => formatFiscalAmount(n, "AOA");
  const extras = [];
  if (extraByKind.discount > 0) extras.push(`<div class="flex justify-between"><span class="text-slate-500">Desconto</span><span class="font-bold tabular-nums text-red-600">−${money(extraByKind.discount)}</span></div>`);
  if (extraByKind.vat > 0) extras.push(`<div class="flex justify-between"><span class="text-slate-500">IVA</span><span class="font-bold tabular-nums text-emerald-700">+${money(extraByKind.vat)}</span></div>`);
  if (extraByKind.withholding > 0) extras.push(`<div class="flex justify-between"><span class="text-slate-500">Retenção</span><span class="font-bold tabular-nums text-red-600">−${money(extraByKind.withholding)}</span></div>`);
  box.innerHTML = `
    <div class="flex justify-between text-slate-600"><span>Base (s/ impostos)</span><span class="font-bold tabular-nums">${money(baseSum)}</span></div>
    ${extras.join("") || `<p class="text-[11px] text-slate-400">Sem IVA, retenção ou desconto neste lote.</p>`}
    <div class="flex justify-between pt-1.5 border-t border-slate-200"><span class="font-black text-slate-800 uppercase text-[11px] tracking-wide">Líquido a pagar</span><span class="font-black tabular-nums text-[#212e3e]">${money(netSum)}</span></div>
  `;
}

async function submitBatchQuote() {
  const supplierId = document.getElementById("batchQuoteSupplier")?.value;
  if (!supplierId) {
    showToast("Seleccione o fornecedor", "error");
    return;
  }
  const rows = [...document.querySelectorAll("#batchQuoteItemsBody tr")];
  const items = [];
  for (const tr of rows) {
    const needId = tr.dataset.needId;
    const quotedPrice = parseFloat(tr.querySelector("[data-price]")?.value || "");
    const quantity = parseFloat(tr.querySelector("[data-qty]")?.value || "");
    if (!Number.isFinite(quotedPrice) || quotedPrice < 0) {
      showToast("Indique o preço unitário de todos os itens", "error");
      return;
    }
    items.push({
      needId,
      quotedPrice,
      quantity: Number.isFinite(quantity) && quantity > 0 ? quantity : 1,
      vatPercent: readLinePercent(tr.querySelector("[data-vat]")),
      withholdingPercent: readLinePercent(tr.querySelector("[data-wh]")),
      discountPercent: readLinePercent(tr.querySelector("[data-disc]")),
    });
  }
  const fd = new FormData();
  fd.append(
    "payload",
    JSON.stringify({
      supplierId,
      projectId: isGeralScope() ? null : currentProjectId,
      notes: document.getElementById("batchQuoteNotes")?.value?.trim() || null,
      placeOrder: false,
      items,
    })
  );
  const file = document.getElementById("batchQuoteProforma")?.files?.[0];
  if (file) fd.append("proforma", file);

  try {
    await apiUpload("/quotes/bundle", fd, "POST");
    document.getElementById("modalBatchQuote")?.classList.remove("open");
    showToast(`Cotação conjunta guardada (${items.length} itens)`, "success");
    await loadNeeds();
  } catch (err) {
    showToast(err?.data?.message || err.message || "Erro ao guardar o lote", "error");
  }
}


// ==========================================
// FORNECEDORES
// ==========================================
async function loadSuppliers() {
  try {
    const data = await apiRequest(`/suppliers`);
    currentSuppliers = data.items || [];
    updateQuoteSupplierSelect();
  } catch (err) {
    console.error("Erro a carregar fornecedores:", err);
  }
}


// ==========================================
// COTAÇÕES / PREÇOS
// ==========================================
function updateQuoteSupplierSelect() {
  const sel = document.getElementById("quoteSupplier");
  if (!sel) return;
  sel.innerHTML = `<option value="">Selecionar...</option>` +
    currentSuppliers.map(s => {
      let termStr = "";
      if (s.paymentTerm === "CREDITO") termStr = " (Crédito)";
      else if (s.paymentTerm === "PRONTO_PAGAMENTO") termStr = " (PP)";
      return `<option value="${escapeHtml(s.id)}">${escapeHtml(s.name)}${termStr}</option>`;
    }).join("");
}

async function openQuoteModal(needId) {
  const need = currentNeeds.find((n) => n.id === needId);
  if (!need) return;
  window.onQuoteApproved = async () => {
    await loadNeeds();
    // Avisa o Orçamento de Custo (outro separador) para recarregar os preços.
    try {
      const ch = new BroadcastChannel("orcamento-custo");
      ch.postMessage({ type: "orcamento-custo-updated", projectId: currentProjectId });
      ch.close();
    } catch {}
  };
  window.showQuoteToast = showToast;
  await openQuotePricingModal({
    need,
    suppliers: currentSuppliers,
    apiRequest,
    openProformaViewer: window.openProformaViewer,
    showToast,
  });
}

window.openQuoteModal = openQuoteModal;

function showToast(msg, type = "info") {
  const container = document.getElementById("toast");
  if (!container) return;
  
  const toast = document.createElement("div");
  toast.className = `px-4 py-3 rounded-xl font-bold text-sm text-white shadow-lg flex items-center gap-2 transform transition-all translate-y-full opacity-0 duration-300`;
  
  if (type === "success") {
    toast.classList.add("bg-emerald-500", "shadow-emerald-500/20");
    toast.innerHTML = `<span class="material-symbols-outlined text-lg">check_circle</span> ${escapeHtml(msg)}`;
  } else if (type === "error") {
    toast.classList.add("bg-red-500", "shadow-red-500/20");
    toast.innerHTML = `<span class="material-symbols-outlined text-lg">error</span> ${escapeHtml(msg)}`;
  } else {
    toast.classList.add("bg-[#212e3e]", "shadow-slate-900/20");
    toast.innerHTML = `<span class="material-symbols-outlined text-lg">info</span> ${escapeHtml(msg)}`;
  }

  container.appendChild(toast);
  
  setTimeout(() => {
    toast.classList.remove("translate-y-full", "opacity-0");
    toast.classList.add("translate-y-0", "opacity-100");
  }, 10);

  setTimeout(() => {
    toast.classList.remove("translate-y-0", "opacity-100");
    toast.classList.add("translate-y-full", "opacity-0");
    setTimeout(() => toast.remove(), 300);
  }, 4000);
}

window.openProformaViewer = function(url) {
  const iframe = document.getElementById('sideViewerIframe');
  const loading = document.getElementById('sideViewerLoading');
  const downloadBtn = document.getElementById('sideViewerDownloadBtn');
  
  // Reset
  iframe.classList.add('hidden');
  loading.style.display = 'flex';
  iframe.src = url;
  if (downloadBtn) downloadBtn.href = url;

  // Open panel
  document.getElementById('sideViewerOverlay').classList.remove('opacity-0', 'pointer-events-none');
  document.getElementById('sideViewerPanel').style.transform = 'translateX(0)';
};

window.closeProformaViewer = function() {
  document.getElementById('sideViewerOverlay').classList.add('opacity-0', 'pointer-events-none');
  document.getElementById('sideViewerPanel').style.transform = 'translateX(100%)';
  setTimeout(() => {
    document.getElementById('sideViewerIframe').src = '';
  }, 300);
};

function wireBatchQuoteInvoiceScanner(needs = []) {
  const proformaInput = document.getElementById("batchQuoteProforma");
  if (!proformaInput) return;

  let container = document.getElementById("batchQuoteAiScanBox");
  if (!container) {
    container = document.createElement("div");
    container.id = "batchQuoteAiScanBox";
    container.className = "mt-2 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs";
    container.innerHTML = `
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div class="flex items-center gap-1.5 font-bold text-slate-800">
          <i class="fas fa-magic text-emerald-600"></i>
          <span>Preenchimento Automático por Leitura de Fatura / Proforma (IA)</span>
        </div>
        <button type="button" id="btnBatchQuoteAiScan" class="inline-flex items-center gap-1.5 rounded-lg bg-[#212e3e] px-3 py-1.5 text-[11px] font-bold text-white shadow-xs hover:bg-slate-800 transition">
          <i class="fas fa-bolt"></i> Ler Fatura e Preencher Lote
        </button>
      </div>
      <div id="batchQuoteAiBanner" class="hidden mt-2 rounded border border-emerald-200 bg-emerald-50 p-2 text-[11px] text-emerald-900"></div>
    `;
    proformaInput.parentElement?.appendChild(container);
  }

  const banner = document.getElementById("batchQuoteAiBanner");
  if (banner) {
    banner.innerHTML = "";
    banner.classList.add("hidden");
  }

  const runBatchScan = async (file) => {
    if (!file) {
      showToast("Selecione primeiro o PDF ou imagem da fatura/proforma.", "warning");
      proformaInput.click();
      return;
    }

    const btn = document.getElementById("btnBatchQuoteAiScan");
    const prevHtml = btn ? btn.innerHTML : "";
    if (btn) {
      btn.disabled = true;
      btn.innerHTML = `<i class="fas fa-spinner fa-spin"></i> A ler fatura...`;
    }
    if (banner) {
      banner.classList.remove("hidden");
      banner.className = "mt-2 rounded border border-slate-200 bg-white p-2 text-[11px] text-slate-700";
      banner.innerHTML = `<i class="fas fa-spinner fa-spin mr-1"></i> A associar linhas da fatura aos ${needs.length} itens selecionados...`;
    }

    try {
      const fd = new FormData();
      fd.append("file", file);
      fd.append("needIds", JSON.stringify(needs.map((n) => n.id)));
      fd.append("autoCreateSupplier", "true");

      const res = await apiUpload("/quotes/scan-document", fd, "POST");
      const supplier = res?.supplier || null;
      const fields = res?.fields || {};
      const mappings = res?.needMappings || [];

      if (supplier) {
        if (!currentSuppliers.some((s) => s.id === supplier.id)) {
          currentSuppliers.push(supplier);
        }
        const sel = document.getElementById("batchQuoteSupplier");
        if (sel) {
          let opt = sel.querySelector(`option[value="${supplier.id}"]`);
          if (!opt) {
            opt = document.createElement("option");
            opt.value = supplier.id;
            opt.textContent = supplier.name;
            sel.appendChild(opt);
          }
          sel.value = supplier.id;
        }
      }

      const mapByNeed = new Map(mappings.map((m) => [m.needId, m]));
      let filledCount = 0;

      document.querySelectorAll("#batchQuoteItemsBody tr").forEach((tr) => {
        const needId = tr.dataset.needId;
        const m = mapByNeed.get(needId);
        if (!m) return;

        const priceInput = tr.querySelector("[data-price]");
        const qtyInput = tr.querySelector("[data-qty]");
        const vatInput = tr.querySelector("[data-vat]");
        const whInput = tr.querySelector("[data-wh]");
        const discInput = tr.querySelector("[data-disc]");

        if (priceInput && m.quotedPrice != null && Number(m.quotedPrice) > 0) {
          priceInput.value = Number(m.quotedPrice);
          filledCount += 1;
        }
        if (qtyInput && m.quantity != null && Number(m.quantity) > 0) {
          qtyInput.value = Number(m.quantity);
        }
        if (vatInput && m.vatPercent != null) vatInput.value = m.vatPercent;
        if (whInput && m.withholdingPercent != null) whInput.value = m.withholdingPercent;
        if (discInput && m.discountPercent != null) discInput.value = m.discountPercent;
      });

      const notesEl = document.getElementById("batchQuoteNotes");
      if (notesEl && !notesEl.value && fields.docNumber) {
        notesEl.value = `Doc: ${fields.docNumber}`;
      }

      refreshBatchFiscalTotals();

      if (banner) {
        banner.className = "mt-2 rounded border border-emerald-200 bg-emerald-50 p-2 text-[11px] text-emerald-900";
        banner.innerHTML = `
          <div><i class="fas fa-check-circle mr-1"></i> <strong>${filledCount} de ${needs.length} itens</strong> preenchidos automaticamente.</div>
          <div>Fornecedor: <strong>${escapeHtml(supplier?.name || fields.supplierName || "—")}</strong>${fields.docNumber ? ` · Doc: ${escapeHtml(fields.docNumber)}` : ""}</div>
        `;
      }
      showToast("Lote preenchido automaticamente a partir da fatura!", "success");
    } catch (err) {
      if (banner) {
        banner.className = "mt-2 rounded border border-rose-200 bg-rose-50 p-2 text-[11px] text-rose-800";
        banner.innerHTML = `<i class="fas fa-exclamation-triangle mr-1"></i> ${escapeHtml(err.message || "Falha na leitura da fatura.")}`;
      }
      showToast(err.message || "Erro ao ler fatura", "error");
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.innerHTML = prevHtml || `<i class="fas fa-bolt"></i> Ler Fatura e Preencher Lote`;
      }
    }
  };

  const btnScan = document.getElementById("btnBatchQuoteAiScan");
  if (btnScan) btnScan.onclick = () => runBatchScan(proformaInput.files?.[0]);
  proformaInput.onchange = () => {
    if (proformaInput.files?.[0]) runBatchScan(proformaInput.files[0]);
  };
}
