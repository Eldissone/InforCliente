import { apiRequest, getAssetUrl } from "../../services/api.js";
import { abrirEditarCliente } from "../../shared/terceiroModal.js";
import { checkAuth } from "../../services/auth.js";
import { toast, initMobileMenu, escapeHtml } from "../../shared/ui.js";
import { guardPageAccess, initPermissionLayer } from "../../shared/permissions.js";

checkAuth(); // apenas verifica sessão válida
import { formatCurrencyKZ } from "../../shared/format.js";
import { wireLogout, wireUsersNav } from "../../shared/session.js";

function el(id) {
  return document.getElementById(id);
}

function renderStatusPill(status) {
  if (status === "AT_RISK") {
    return `<span class="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-red-50 text-red-700 text-[10px] font-bold border border-red-100">
      <span class="w-1.5 h-1.5 rounded-full bg-red-500"></span> EM RISCO
    </span>`;
  }
  if (status === "INACTIVE") {
    return `<span class="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-slate-50 text-slate-600 text-[10px] font-bold border border-slate-100">
      <span class="w-1.5 h-1.5 rounded-full bg-slate-400"></span> INATIVO
    </span>`;
  }
  return `<span class="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-50 text-emerald-700 text-[10px] font-bold border border-emerald-100">
    <span class="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse"></span> ATIVO
  </span>`;
}

function renderRow(c) {
  return `
    <tr class="hover:bg-slate-50 transition-all duration-200 group border-b border-slate-50 last:border-0">
      <td class="px-8 py-5">
        <div class="flex items-center gap-4">
          ${c.profilePic
      ? `<div class="h-11 w-11 rounded-2xl overflow-hidden border border-slate-100 shadow-sm group-hover:scale-105 transition-transform duration-300">
                 <img src="${getAssetUrl(c.profilePic)}" alt="Perfil" class="w-full h-full object-cover" />
               </div>`
      : `<div class="h-11 w-11 rounded-2xl bg-slate-900 border border-slate-800 flex items-center justify-center font-bold text-[#2afc8d] shadow-lg shadow-black/10 group-hover:scale-105 transition-transform duration-300">
                 ${String(c.code || "ID").slice(0, 2)}
               </div>`
    }
          <div>
            <p class="text-sm font-bold text-slate-900 group-hover:text-slate-700 transition-colors">${escapeHtml(c.name)}</p>
            <p class="text-[10px] font-black text-slate-400 uppercase tracking-widest mt-0.5">ID: ${escapeHtml(c.code)}</p>
          </div>
        </div>
      </td>
      <td class="px-8 py-5 text-center">
        <span class="inline-flex items-center px-2.5 py-0.5 rounded-lg bg-slate-100 text-slate-500 text-[10px] font-black uppercase tracking-widest">
          ${escapeHtml(c.industry || "-")}
        </span>
      </td>
      <td class="px-8 py-5 text-sm font-semibold text-slate-600">${escapeHtml(c.region || "-")}</td>
      <td class="px-8 py-5">${renderStatusPill(c.status)}</td>
      <td class="px-8 py-5 text-right">
        <div class="flex items-center justify-end gap-1 transition-opacity duration-200">
          <button data-view="${c.id}" class="h-9 px-4 rounded-xl bg-slate-100 text-slate-600 text-[10px] font-black uppercase tracking-widest hover:bg-slate-900 hover:text-[#2afc8d] transition-all">ABRIR</button>
          <button data-edit="${c.id}" class="h-9 w-9 flex items-center justify-center rounded-xl bg-white border border-slate-200 text-slate-400 hover:text-slate-900 hover:border-slate-400 transition-all">
            <span class="material-symbols-outlined text-xl">edit</span>
          </button>
        </div>
      </td>
    </tr>
  `;
}

let state = {
  page: 1,
  pageSize: 10,
  total: 0,
  search: "",
  status: "",
  industry: "",
  sort: "updatedAt_desc",
};

function setPagingText() {
  const start = state.total === 0 ? 0 : (state.page - 1) * state.pageSize + 1;
  const end = Math.min(state.total, state.page * state.pageSize);
  el("clientsPagingText").textContent = `Mostrando ${start}-${end} de ${state.total} clientes`;
}

function renderPages() {
  const host = el("clientsPages");
  const prev = el("clientsPrev");
  const next = el("clientsNext");
  if (!host || !prev || !next) return;

  const totalPages = Math.max(1, Math.ceil(state.total / state.pageSize));
  prev.disabled = state.page <= 1;
  next.disabled = state.page >= totalPages;

  const windowSize = 5;
  const half = Math.floor(windowSize / 2);
  let start = Math.max(1, state.page - half);
  let end = Math.min(totalPages, start + windowSize - 1);
  start = Math.max(1, end - windowSize + 1);

  host.innerHTML = "";
  for (let p = start; p <= end; p++) {
    const btn = document.createElement("button");
    btn.className =
      p === state.page
        ? "flex h-9 w-9 items-center justify-center rounded-xl bg-slate-900 text-[11px] font-black uppercase text-[#2afc8d] shadow-lg"
        : "flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-white text-[11px] font-black uppercase text-slate-400 hover:text-slate-900 hover:border-slate-300 transition-all";
    btn.textContent = String(p);
    btn.addEventListener("click", () => {
      state.page = p;
      load();
    });
    host.appendChild(btn);
  }

  prev.onclick = () => {
    if (state.page > 1) {
      state.page -= 1;
      load();
    }
  };
  next.onclick = () => {
    if (state.page < totalPages) {
      state.page += 1;
      load();
    }
  };
}

async function loadIndustries(items) {
  const sel = el("clientsIndustry");
  if (!sel) return;
  const industries = Array.from(new Set(items.map((c) => c.industry).filter(Boolean))).sort();
  const current = state.industry;
  sel.innerHTML = `<option value="">Todas</option>` + industries.map((i) => `<option value="${escapeHtml(i)}">${escapeHtml(i)}</option>`).join("");
  sel.value = current;
}

async function load() {
  const tbody = el("clientsTbody");
  if (!tbody) return;
  tbody.innerHTML = `<tr><td class="px-6 py-6 text-sm text-on-surface-variant" colspan="7">Carregando...</td></tr>`;

  const qs = new URLSearchParams({
    search: state.search,
    status: state.status,
    industry: state.industry,
    sort: state.sort,
    page: String(state.page),
    pageSize: String(state.pageSize),
  });

  const data = await apiRequest(`/clients?${qs.toString()}`);
  state.total = data.total || 0;

  if (!data.items?.length) {
    tbody.innerHTML = `<tr><td class="px-6 py-6 text-sm text-on-surface-variant" colspan="7">Nenhum cliente encontrado.</td></tr>`;
    el("clientsPagingText").textContent = "Mostrando 0-0 de 0 clientes";
    renderPages();
    return;
  }

  tbody.innerHTML = data.items.map(renderRow).join("");
  setPagingText();
  renderPages();
  await loadIndustries(data.items);
}

function wireFilters() {
  const search = el("clientsSearch");
  const status = el("clientsStatus");
  const industry = el("clientsIndustry");
  const sort = el("clientsSort");

  let t = null;
  search?.addEventListener("input", () => {
    state.search = search.value.trim();
    state.page = 1;
    if (t) window.clearTimeout(t);
    t = window.setTimeout(() => load().catch(() => toast("Erro ao carregar clientes", { type: "error" })), 250);
  });
  status?.addEventListener("change", () => {
    state.status = status.value;
    state.page = 1;
    load().catch(() => toast("Erro ao carregar clientes", { type: "error" }));
  });
  industry?.addEventListener("change", () => {
    state.industry = industry.value;
    state.page = 1;
    load().catch(() => toast("Erro ao carregar clientes", { type: "error" }));
  });
  sort?.addEventListener("change", () => {
    state.sort = sort.value;
    state.page = 1;
    load().catch(() => toast("Erro ao carregar clientes", { type: "error" }));
  });
}

function wireActions() {
  document.addEventListener("click", (e) => {
    const view = e.target?.closest?.("[data-view]")?.getAttribute?.("data-view");
    if (view) {
      window.location.href = `../ClienteDetalhe/client.html?id=${encodeURIComponent(view)}`;
      return;
    }
    const edit = e.target?.closest?.("[data-edit]")?.getAttribute?.("data-edit");
    if (edit) {
      openEdit(edit);
    }
  });

  el("addClientBtn")?.addEventListener("click", () => openCreate());
}

/**
 * «Novo Cliente» abre a ficha única Novo Terceiro (protótipo `FXDRAW.terc`), já como cliente.
 * O acesso ao portal (email e palavra-passe) cria-se em Utilizadores › perfil Cliente.
 */
function openCreate() {
  window.location.href = "/registos/terceiros?tipo=cliente";
}

/** Editar cliente: a mesma ficha de terceiro (Registos › Terceiros), numa janela por cima. */
async function openEdit(id) {
  const r = await abrirEditarCliente(id);
  if (!r) return;
  if (r.excluido) state.page = 1;
  await load();
}

async function init() {
  const ok = await guardPageAccess("clientes", "view");
  if (!ok) return;

  initMobileMenu();
  wireLogout();
  wireUsersNav();
  await initPermissionLayer();
  wireFilters();
  wireActions();
  await load();
}

init().catch((err) => toast(err.message || "Falha ao carregar clientes. Verifique login/API.", { type: "error" }));
