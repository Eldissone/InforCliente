import { apiRequest } from "../../services/api.js";
import { checkAuth } from "../../services/auth.js";
import { openModal, toast, escapeHtml } from "../../shared/ui.js";
import { guardPageAccess, initPermissionLayer } from "../../shared/permissions.js";
import { wireLogout, wireUsersNav } from "../../shared/session.js";

checkAuth();

function el(id) {
  return document.getElementById(id);
}

const TYPE_MAP = {
  MATERIAL: { label: "Material", pill: "bg-emerald-50 text-emerald-700 border-emerald-100" },
  SERVICO: { label: "Serviço", pill: "bg-blue-50 text-blue-700 border-blue-100" },
  TRANSPORTADOR: { label: "Transportador", pill: "bg-amber-50 text-amber-700 border-amber-100" },
};

let allSuppliers = [];
let state = {
  page: 1,
  pageSize: 10,
  search: "",
  type: "",
  sort: "name_asc",
};

/** Todos / Materiais / Serviços / Transportador, com contagem (como nas outras listas do protótipo). */
function renderTypes() {
  const host = el("suppliersTypes");
  if (!host) return;
  const n = (t) => allSuppliers.filter((s) => !t || s.type === t).length;
  host.innerHTML = [["", "Todos"], ["MATERIAL", "Materiais"], ["SERVICO", "Serviços"], ["TRANSPORTADOR", "Transportadores"]]
    .map(([t, l]) => `<button type="button" class="pl-btn${state.type === t ? " on" : ""}" data-type="${t}">${l} (${n(t)})</button>`)
    .join("");
}

const vazio = `<span class="fx2-mut">—</span>`;

function renderRow(item) {
  const tipo = TYPE_MAP[item.type]?.label || item.type || "Geral";
  const contactos = [item.phone && escapeHtml(item.phone), item.email && `<span class="fx2-mut">${escapeHtml(item.email)}</span>`]
    .filter(Boolean)
    .join("<br>");
  return `
    <tr data-row="${item.id}" title="Clique para abrir a ficha do fornecedor"${item.active === false ? ` class="is-off"` : ""}>
      <td style="white-space:normal"><b>${escapeHtml(item.name)}</b>${item.category ? `<div class="fx2-mut">${escapeHtml(item.category)}</div>` : ""}</td>
      <td style="white-space:nowrap">${item.nif ? escapeHtml(item.nif) : vazio}${item.agtStatus ? `<div class="fx2-mut">AGT: ${escapeHtml(item.agtStatus)}</div>` : ""}</td>
      <td class="fx2-mut">${escapeHtml(tipo)}</td>
      <td style="white-space:nowrap">${contactos || vazio}</td>
      <td style="white-space:nowrap;font-variant-numeric:tabular-nums">${item.iban ? escapeHtml(item.iban) : vazio}</td>
      <td class="r" style="white-space:nowrap">
        <button type="button" data-edit="${item.id}" class="pl-ico" title="Editar fornecedor"><span class="material-symbols-outlined">edit</span></button>
        <button type="button" data-delete="${item.id}" class="pl-ico is-danger" title="Eliminar fornecedor"><span class="material-symbols-outlined">delete</span></button>
      </td>
    </tr>
  `;
}

function getFilteredSuppliers() {
  let list = [...allSuppliers];

  if (state.search) {
    const q = state.search.toLowerCase();
    list = list.filter((item) =>
      String(item.name || "").toLowerCase().includes(q) ||
      String(item.nif || "").toLowerCase().includes(q) ||
      String(item.phone || "").toLowerCase().includes(q) ||
      String(item.email || "").toLowerCase().includes(q) ||
      String(item.iban || "").toLowerCase().includes(q)
    );
  }

  if (state.type) {
    list = list.filter((item) => item.type === state.type);
  }

  if (state.sort === "name_asc") {
    list.sort((a, b) => String(a.name || "").localeCompare(String(b.name || "")));
  } else if (state.sort === "name_desc") {
    list.sort((a, b) => String(b.name || "").localeCompare(String(a.name || "")));
  } else if (state.sort === "nif_asc") {
    list.sort((a, b) => String(a.nif || "").localeCompare(String(b.nif || "")));
  }

  return list;
}

function renderTable() {
  renderTypes();
  const tbody = el("suppliersTbody");
  if (!tbody) return;

  const filtered = getFilteredSuppliers();
  const total = filtered.length;
  const totalPages = Math.max(1, Math.ceil(total / state.pageSize));

  if (state.page > totalPages) state.page = totalPages;

  const start = (state.page - 1) * state.pageSize;
  const slice = filtered.slice(start, start + state.pageSize);

  if (!slice.length) {
    tbody.innerHTML = `<tr><td colspan="6"><div class="finance-empty">${
      allSuppliers.length ? "Nenhum fornecedor corresponde aos filtros." : "Ainda não há fornecedores registados."
    }</div></td></tr>`;
  } else {
    tbody.innerHTML = slice.map(renderRow).join("");
  }

  const count = el("suppliersCount");
  if (count) count.textContent = `${total} de ${allSuppliers.length} fornecedor(es)`;

  const pagingText = el("suppliersPagingText");
  if (pagingText) {
    const from = total === 0 ? 0 : start + 1;
    const to = Math.min(total, start + state.pageSize);
    pagingText.textContent = `Mostrando ${from}-${to} de ${total} fornecedores`;
  }

  renderPages(totalPages);
}

function renderPages(totalPages) {
  const host = el("suppliersPages");
  const prev = el("suppliersPrev");
  const next = el("suppliersNext");
  if (!host || !prev || !next) return;

  prev.disabled = state.page <= 1;
  next.disabled = state.page >= totalPages;

  const windowSize = 5;
  const half = Math.floor(windowSize / 2);
  let start = Math.max(1, state.page - half);
  let end = Math.min(totalPages, start + windowSize - 1);
  start = Math.max(1, end - windowSize + 1);

  host.innerHTML = "";
  for (let i = start; i <= end; i++) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.textContent = String(i);
    btn.className = i === state.page ? "pl-btn on" : "pl-btn";
    btn.addEventListener("click", () => {
      state.page = i;
      renderTable();
    });
    host.appendChild(btn);
  }
}

async function loadSuppliers() {
  try {
    const res = await apiRequest("/suppliers");
    allSuppliers = Array.isArray(res?.items) ? res.items : Array.isArray(res) ? res : [];
    renderTable();
  } catch (error) {
    toast(error?.message || "Erro ao carregar fornecedores.", { type: "error" });
    const tbody = el("suppliersTbody");
    if (tbody) {
      tbody.innerHTML = `<tr><td colspan="6"><div class="finance-empty">Não foi possível carregar os fornecedores.</div></td></tr>`;
    }
  }
}

/** Editar abre a ficha completa do terceiro (a mesma do Novo Terceiro). */
function handleEdit(supplierId) {
  window.location.href = `/registos/terceiros?id=${encodeURIComponent(supplierId)}`;
}

function handleDelete(supplierId) {
  const supplier = allSuppliers.find((s) => s.id === supplierId);
  if (!supplier) return;

  const contentHtml = `
    <div class="py-2 text-slate-600 text-sm">
      <p class="mb-2">Tem a certeza que deseja eliminar o fornecedor <strong class="text-slate-900">${escapeHtml(supplier.name)}</strong>?</p>
      <p class="text-xs text-slate-400">Se existirem faturas ou pedidos de compra associados, a remoção será validada pelo sistema.</p>
    </div>
  `;

  openModal({
    title: "Confirmar Eliminação",
    contentHtml,
    primaryLabel: "Sim, Eliminar",
    secondaryLabel: "Cancelar",
    onPrimary: async ({ close }) => {
      try {
        await apiRequest(`/suppliers/${supplier.id}`, { method: "DELETE" });
        toast("Fornecedor removido com sucesso!", { type: "success" });
        close();
        await loadSuppliers();
      } catch (err) {
        toast(err?.message || "Erro ao eliminar fornecedor.", { type: "error" });
      }
    },
  });
}

function bindEvents() {
  el("suppliersSearch")?.addEventListener("input", (e) => {
    state.search = e.target.value.trim();
    state.page = 1;
    renderTable();
  });

  el("suppliersTypes")?.addEventListener("click", (e) => {
    const b = e.target.closest("[data-type]");
    if (!b) return;
    state.type = b.dataset.type;
    state.page = 1;
    renderTable();
  });

  el("suppliersSort")?.addEventListener("change", (e) => {
    state.sort = e.target.value;
    renderTable();
  });

  el("suppliersPrev")?.addEventListener("click", () => {
    if (state.page > 1) {
      state.page -= 1;
      renderTable();
    }
  });

  el("suppliersNext")?.addEventListener("click", () => {
    state.page += 1;
    renderTable();
  });

  el("suppliersTbody")?.addEventListener("click", (e) => {
    const editBtn = e.target.closest("[data-edit]");
    if (editBtn) {
      handleEdit(editBtn.dataset.edit);
      return;
    }

    const deleteBtn = e.target.closest("[data-delete]");
    if (deleteBtn) {
      handleDelete(deleteBtn.dataset.delete);
      return;
    }

    // Clicar na linha abre a ficha (como nos Produtos e Serviços).
    const row = e.target.closest("[data-row]");
    if (row) handleEdit(row.dataset.row);
  });
}

async function init() {
  const ok = await guardPageAccess("fornecedores:view|stock:view|financeiro:view");
  if (!ok) return;
  await initPermissionLayer();
  wireLogout();
  wireUsersNav();
  bindEvents();
  await loadSuppliers();
}

init();

