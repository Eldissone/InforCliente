import { apiRequest, getAssetUrl } from "../../services/api.js";
import { checkAuth } from "../../services/auth.js";
import { openModal, toast, escapeHtml } from "../../shared/ui.js";
import { can, initPermissionLayer } from "../../shared/permissions.js";
import { wireLogout, wireUsersNav } from "../../shared/session.js";

/**
 * RG1 Produtos e Serviços › lista (o V.cprod do protótipo), no aspeto desta
 * página: Todos / Produtos / Serviços (com contagem), pesquisa, categoria,
 * Ativos / Inativos; Importar Excel, Categorias, Unidades, + Novo. Colunas:
 * Código · Descrição · Tipo · Un. · Categoria · Subcategoria · IVA ·
 * Ret. Fonte · Preço Ref. · Estado · Ações. Clicar na linha abre a ficha.
 */

checkAuth();

const el = (id) => document.getElementById(id);
const SHEETJS = "https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js";
const UNIT_LABELS = {
  UN: "UN — unidade",
  M: "M — metro",
  MT2: "M² — metro quadrado",
  MT3: "M³ — metro cúbico",
  KG: "KG — quilograma",
  TON: "TON — tonelada",
  L: "L — litro",
  H: "H — hora",
  DIA: "DIA — dia",
  MES: "MÊS — mês",
  CX: "CX — caixa",
  PAR: "PAR — par",
};
const unidade = (u) => ({ MT2: "M²", MT3: "M³", MES: "MÊS" })[u] || u || "UN";
const norm = (v) =>
  String(v ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .trim();
const fmt = (v) => (Number(v) || 0).toLocaleString("pt-PT", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const pct = (v) => (v == null || v === "" ? "—" : `${Number(v).toLocaleString("pt-PT", { maximumFractionDigits: 2 })}%`);

let allProducts = [];
let cats = [];
const state = { page: 1, pageSize: 25, search: "", kind: "", category: "", active: "1", sort: "name_asc", modo: "", dups: null };

// ─── RG1 (protótipo v675): Catálogo · Por Validar · Possíveis Duplicados ─────
const icone = (n) => `<span class="material-symbols-outlined" style="font-size:16px;vertical-align:-3px" aria-hidden="true">${n}</span>`;
const porValidar = () => allProducts.filter((p) => p.provisional && p.active !== false);

function renderModos() {
  const blk = document.querySelector(".pl-blk");
  let host = el("productsModos");
  if (!host && blk) {
    host = document.createElement("div");
    host.id = "productsModos";
    blk.parentNode.insertBefore(host, blk);
  }
  if (!host) return;
  const gere = can("materiais", "manage");
  const n = porValidar().length;
  const chip = (k, ic, l, v) => `<button type="button" class="pl-btn${state.modo === k ? " on" : ""}" data-modo="${k}">${icone(ic)} ${l} <b>${v}</b></button>`;
  const barra = `<div class="pl-seg" style="margin:0 0 10px;display:flex;gap:6px;align-items:center;flex-wrap:wrap">
      ${chip("", "inventory_2", "Catálogo", allProducts.filter((p) => p.active !== false).length)}
      ${chip("prov", "pending", "Por Validar", n)}
      ${chip("dup", "join", "Possíveis Duplicados", state.dups ? state.dups.length : "…")}
      <span class="fx2-mut" style="margin-left:auto">${gere ? "Só as Compras validam produtos e resolvem duplicados." : "Os produtos novos criados nos pedidos ficam provisórios até as Compras validarem."}</span></div>`;
  if (blk) blk.style.display = state.modo ? "none" : "";
  document.querySelectorAll(".pl-pag, #productsPagingText").forEach((x) => (x.style.display = state.modo ? "none" : ""));
  if (!state.modo) return (host.innerHTML = barra);
  if (state.modo === "prov") {
    const L = porValidar();
    host.innerHTML = `${barra}<section class="fx2-blk pl-blk" style="display:block">${
      L.length
        ? `<table class="fx2-t pl-t"><thead><tr><th>Código</th><th>Descrição</th><th>Tipo</th><th>Un.</th><th>Criado por</th><th>Em</th><th>Parecidos no catálogo</th><th></th></tr></thead><tbody>${L.map((p) => {
            const parecidos = allProducts
              .filter((x) => x.id !== p.id && x.active !== false && !x.provisional)
              .map((x) => ({ x, s: parecenca(p.name, x.name) }))
              .filter((z) => z.s >= 0.5)
              .sort((a, b) => b.s - a.s)
              .slice(0, 3);
            return `<tr><td><b>${escapeHtml(p.sku || "")}</b> <span class="fcal-pill fcal-pill--warn">prov.</span></td><td style="white-space:normal">${escapeHtml(p.name)}</td><td class="fx2-mut">${p.kind === "SERVICO" ? "Serviço" : "Produto"}</td><td>${escapeHtml(unidade(p.unit))}</td>
              <td>${escapeHtml(p.provisionalBy || "—")}</td><td>${escapeHtml(String(p.provisionalAt || p.createdAt || "").slice(0, 10).split("-").reverse().join("/"))}</td>
              <td style="white-space:normal">${parecidos.map((z) => `<a class="t3-lnk" href="/registos/produtos?id=${encodeURIComponent(z.x.id)}">${escapeHtml(z.x.sku || "")} ${escapeHtml(z.x.name)}</a>`).join("<br>") || '<span class="fx2-mut">—</span>'}</td>
              <td style="white-space:nowrap">${
                gere
                  ? `<button type="button" class="pl-btn" data-validar="${p.id}">${icone("check")} Validar</button> <button type="button" class="pl-btn" data-recusar="${p.id}" style="color:#b91c1c">${icone("close")} Recusar</button>`
                  : ""
              } <a class="pl-ico" href="/registos/produtos?id=${encodeURIComponent(p.id)}" title="Abrir a ficha"><span class="material-symbols-outlined">edit</span></a></td></tr>`;
          }).join("")}</tbody></table>`
        : '<div class="finance-empty">Não há produtos por validar.</div>'
    }</section>`;
    return;
  }
  const D = state.dups;
  host.innerHTML = `${barra}<section class="fx2-blk pl-blk" style="display:block">${
    !D
      ? '<div class="finance-empty">A procurar…</div>'
      : D.length
        ? `<table class="fx2-t pl-t"><thead><tr><th>Produto A</th><th>Produto B</th><th class="c">Semelhança</th><th></th></tr></thead><tbody>${D.map(
            (d) => `<tr><td><a class="t3-lnk" href="/registos/produtos?id=${encodeURIComponent(d.a.id)}"><b>${escapeHtml(d.a.sku || "")}</b></a> ${escapeHtml(d.a.name)}</td>
              <td><a class="t3-lnk" href="/registos/produtos?id=${encodeURIComponent(d.b.id)}"><b>${escapeHtml(d.b.sku || "")}</b></a> ${escapeHtml(d.b.name)}</td>
              <td class="c">${d.mesmoCodigo ? "mesmo código" : `${Math.round(d.s * 100)}%`}</td>
              <td style="white-space:nowrap">${
                gere
                  ? `<button type="button" class="pl-btn" data-desativar="${d.b.id}" title="Fica só o produto A">${icone("block")} Desativar B</button> <button type="button" class="pl-btn" data-desativar="${d.a.id}" title="Fica só o produto B">${icone("block")} Desativar A</button> <button type="button" class="pl-btn" data-naodup="${d.a.id}|${d.b.id}">${icone("call_split")} Não são duplicados</button>`
                  : ""
              }</td></tr>`
          ).join("")}</tbody></table>`
        : '<div class="finance-empty">Não há possíveis duplicados.</div>'
  }<p class="fx2-mut" style="margin:8px 0 0">Desativar não apaga: o produto deixa de aparecer nas escolhas, e o histórico (pedidos, stock) fica.</p></section>`;
}

/** Semelhança de dois nomes (palavras em comum, sem acentos) — a mesma regra do servidor. */
function parecenca(a, b) {
  const w = (s) => new Set(String(s || "").normalize("NFD").replace(/\p{M}/gu, "").toUpperCase().replace(/[^A-Z0-9]+/g, " ").trim().split(" ").filter((x) => x.length > 1));
  const A = w(a);
  const B = w(b);
  if (!A.size || !B.size) return 0;
  let c = 0;
  for (const x of A) if (B.has(x)) c++;
  return c / (A.size + B.size - c);
}

async function carregarDuplicados() {
  try {
    state.dups = (await apiRequest("/products/duplicados")).items || [];
  } catch (e) {
    state.dups = [];
    toast(e?.message || "Não foi possível procurar duplicados.", { type: "error" });
  }
  renderModos();
}

function renderKinds() {
  const host = el("productsKinds");
  if (!host) return;
  const base = allProducts.filter((p) => state.active === "" || (state.active === "1" ? p.active !== false : p.active === false));
  const n = (k) => base.filter((p) => !k || p.kind === k).length;
  host.innerHTML = [
    ["", "Todos"],
    ["PRODUTO", "Produtos"],
    ["SERVICO", "Serviços"],
  ]
    .map(([k, l]) => `<button type="button" class="pl-btn${state.kind === k ? " on" : ""}" data-kind="${k}">${l} (${n(k)})</button>`)
    .join("");
}

function renderCategoryFilter() {
  const sel = el("productsCategory");
  if (!sel) return;
  const L = cats.filter((c) => !state.kind || c.kind === state.kind);
  sel.innerHTML = `<option value="">Todas as categorias</option>${L.map(
    (c) => `<option value="${escapeHtml(c.id)}"${state.category === c.id ? " selected" : ""}>${escapeHtml(c.name)}</option>`
  ).join("")}`;
}

function renderRow(item) {
  const serv = item.kind === "SERVICO";
  const alias = (item.aliases || []).map((a) => a.alias).join(", ");
  const ref = item.precoRef;
  const vazio = `<span class="fx2-mut">—</span>`;
  const iva = item.vatPercent == null || item.vatPercent === "" ? "" : Number(item.vatPercent) === 0 ? "Isento" : pct(item.vatPercent);
  return `
    <tr data-row="${item.id}" title="Clique para abrir a ficha completa"${item.active === false ? ` class="is-off"` : ""}>
      <td style="white-space:nowrap"><b>${escapeHtml(item.sku || "—")}</b>${item.provisional ? ' <span class="fcal-pill fcal-pill--warn" title="Por validar pelas Compras">prov.</span>' : ""}</td>
      <td style="white-space:normal">${escapeHtml(item.name)}${alias ? `<div class="fx2-mut">${escapeHtml(alias)}</div>` : ""}</td>
      <td class="fx2-mut">${serv ? "Serviço" : "Produto"}</td>
      <td>${escapeHtml(unidade(item.unit))}</td>
      <td style="white-space:normal">${item.catalogCategory?.name ? escapeHtml(item.catalogCategory.name) : vazio}</td>
      <td style="white-space:normal">${item.catalogSubcategory?.name ? escapeHtml(item.catalogSubcategory.name) : vazio}</td>
      <td class="r">${iva}</td>
      <td class="c">${serv && item.withholdingPercent != null && item.withholdingPercent !== "" ? pct(item.withholdingPercent) : vazio}</td>
      <td class="r" title="${ref ? escapeHtml(`Fornecedor: ${ref.fornecedor || "—"} · ${String(ref.data || "").slice(0, 10)}`) : ""}">${ref ? `${fmt(ref.valor)} <span class="fx2-mut">${escapeHtml(ref.moeda || "")}</span>` : "—"}</td>
      <td class="r" style="white-space:nowrap">
        <a href="/registos/produtos?id=${encodeURIComponent(item.id)}" class="pl-ico" title="Editar"><span class="material-symbols-outlined">edit</span></a>
        ${
          can("materiais", "manage")
            ? `<button type="button" data-delete="${item.id}" class="pl-ico is-danger" title="Eliminar"><span class="material-symbols-outlined">delete</span></button>`
            : ""
        }
      </td>
    </tr>`;
}

function getFilteredProducts() {
  const q = norm(state.search);
  let list = allProducts.filter(
    (p) =>
      (state.active === "" || (state.active === "1" ? p.active !== false : p.active === false)) &&
      (!state.kind || p.kind === state.kind) &&
      (!state.category || p.catalogCategoryId === state.category) &&
      (!q ||
        norm([p.name, p.sku, p.notes, p.catalogCategory?.name, p.catalogSubcategory?.name, ...(p.aliases || []).map((a) => a.alias)].join(" ")).includes(q))
  );
  if (state.sort === "name_desc") list.sort((a, b) => String(b.name || "").localeCompare(String(a.name || ""), "pt"));
  else if (state.sort === "sku_asc") list.sort((a, b) => String(a.sku || "").localeCompare(String(b.sku || ""), "pt", { numeric: true }));
  else list.sort((a, b) => String(a.name || "").localeCompare(String(b.name || ""), "pt"));
  return list;
}

function renderTable() {
  renderModos();
  renderKinds();
  const tbody = el("productsTbody");
  if (!tbody) return;
  const filtered = getFilteredProducts();
  const total = filtered.length;
  const totalPages = Math.max(1, Math.ceil(total / state.pageSize));
  if (state.page > totalPages) state.page = totalPages;
  const start = (state.page - 1) * state.pageSize;
  const slice = filtered.slice(start, start + state.pageSize);
  tbody.innerHTML = slice.length
    ? slice.map(renderRow).join("")
    : `<tr><td colspan="10"><div class="finance-empty">${
        allProducts.length
          ? "Nenhum produto corresponde aos filtros."
          : "Ainda não há produtos. Crie o primeiro ou importe uma lista em Excel (colunas código, descrição, unidade, categoria, subcategoria, IVA)."
      }</div></td></tr>`;
  const count = el("productsCount");
  if (count) count.textContent = `${total} de ${allProducts.length} produto(s)`;
  const pagingText = el("productsPagingText");
  if (pagingText) pagingText.textContent = `Mostrando ${total ? start + 1 : 0}-${Math.min(total, start + state.pageSize)} de ${total} itens`;
  renderPages(totalPages);
}

function renderPages(totalPages) {
  const host = el("productsPages");
  const prev = el("productsPrev");
  const next = el("productsNext");
  if (!host || !prev || !next) return;
  prev.disabled = state.page <= 1;
  next.disabled = state.page >= totalPages;
  let start = Math.max(1, state.page - 2);
  const end = Math.min(totalPages, start + 4);
  start = Math.max(1, end - 4);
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

async function loadProducts() {
  try {
    const [res, c] = await Promise.all([apiRequest("/products?includeInactive=true"), apiRequest("/catalog-categories").catch(() => ({ items: [] }))]);
    allProducts = Array.isArray(res?.items) ? res.items : [];
    cats = c.items || [];
    renderCategoryFilter();
    renderTable();
  } catch (error) {
    toast(error?.message || "Erro ao carregar o catálogo de produtos e serviços.", { type: "error" });
    const tbody = el("productsTbody");
    if (tbody) tbody.innerHTML = `<tr><td colspan="10"><div class="finance-empty">Não foi possível carregar os produtos. Tente recarregar a página.</div></td></tr>`;
  }
}

function handleDelete(productId) {
  const product = allProducts.find((p) => p.id === productId);
  if (!product) return;
  openModal({
    title: "Confirmar Eliminação",
    contentHtml: `<div class="py-2 text-slate-600 text-sm">
      <p class="mb-2">Tem a certeza que deseja eliminar <strong class="text-slate-900">${escapeHtml(product.name)}</strong>?</p>
      <p class="text-xs text-slate-400">Se já tiver histórico em obras ou requisições, fica inativo em vez de ser apagado, sem perda de dados.</p></div>`,
    primaryLabel: "Sim, Eliminar",
    secondaryLabel: "Cancelar",
    onPrimary: async ({ close }) => {
      try {
        await apiRequest(`/products/${product.id}`, { method: "DELETE" });
        toast("Item removido.", { type: "success" });
        close();
        await loadProducts();
      } catch (err) {
        toast(err?.message || "Erro ao eliminar item.", { type: "error" });
      }
    },
  });
}

function abrirUnidades() {
  const uso = (u) => allProducts.filter((p) => p.unit === u).length;
  openModal({
    title: "Unidades",
    contentHtml: `<table class="w-full text-sm"><thead><tr class="text-left text-[10px] uppercase tracking-widest text-slate-400"><th class="py-2">Unidade</th><th class="py-2 text-right">Produtos</th></tr></thead><tbody>${Object.entries(UNIT_LABELS)
      .map(([k, l]) => `<tr class="border-t border-slate-100"><td class="py-2">${escapeHtml(l)}</td><td class="py-2 text-right">${uso(k) || "—"}</td></tr>`)
      .join("")}</tbody></table>
      <p class="text-xs text-slate-400 mt-3">As unidades são fixas na aplicação (as do protótipo e ainda CX e PAR).</p>`,
    primaryLabel: null,
    secondaryLabel: "Fechar",
  });
}

/** Importar Excel: colunas código, descrição, unidade, categoria, subcategoria, IVA (e tipo, se houver). */
async function importarExcel(file) {
  if (!window.XLSX) {
    await new Promise((res, rej) => {
      const s = document.createElement("script");
      s.src = SHEETJS;
      s.onload = res;
      s.onerror = () => rej(new Error("não foi possível carregar o leitor de Excel"));
      document.head.appendChild(s);
    });
  }
  const wb = window.XLSX.read(await file.arrayBuffer(), { type: "array" });
  const rows = window.XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, defval: "" });
  const hi = rows.findIndex((r) => r.some((c) => /descri/i.test(norm(c))));
  if (hi < 0) throw new Error("não encontrei a coluna «descrição»");
  const cab = rows[hi].map(norm);
  const col = (re) => cab.findIndex((c) => re.test(c));
  const C = { cod: col(/^cod|^ref|^sku/), desc: col(/descri/), un: col(/^un/), cat: col(/^categ/), sub: col(/^sub/), iva: col(/^iva/), tipo: col(/^tipo/) };
  const UN = { un: "UN", unidade: "UN", m: "M", metro: "M", m2: "MT2", "m²": "MT2", m3: "MT3", "m³": "MT3", kg: "KG", ton: "TON", t: "TON", l: "L", lt: "L", h: "H", hora: "H", dia: "DIA", mes: "MES", "mês": "MES", cx: "CX", par: "PAR" };
  const L = rows
    .slice(hi + 1)
    .map((r) => ({
      sku: C.cod >= 0 ? String(r[C.cod]).trim() : "",
      name: String(r[C.desc] || "").trim(),
      unit: UN[norm(C.un >= 0 ? r[C.un] : "un")] || "UN",
      cat: C.cat >= 0 ? String(r[C.cat]).trim() : "",
      sub: C.sub >= 0 ? String(r[C.sub]).trim() : "",
      iva: C.iva >= 0 && String(r[C.iva]).trim() !== "" ? Number(String(r[C.iva]).replace(/[%\s]/g, "").replace(",", ".")) : 14,
      kind: C.tipo >= 0 && /serv/i.test(norm(r[C.tipo])) ? "SERVICO" : "PRODUTO",
    }))
    .filter((x) => x.name.length >= 2);
  if (!L.length) throw new Error("o ficheiro não tem linhas com descrição");
  const existe = new Set(allProducts.map((p) => norm(p.name)));
  const novos = L.filter((x) => !existe.has(norm(x.name)));
  openModal({
    title: "Importar produtos do Excel",
    contentHtml: `<p class="text-sm text-slate-600">${L.length} linha(s) no ficheiro · <b>${novos.length} novo(s)</b>${L.length - novos.length ? ` · ${L.length - novos.length} já existem (ignorados)` : ""}.</p>
      <p class="text-xs text-slate-400 mt-2">As categorias e subcategorias que não existem são criadas. Sem coluna de IVA fica 14%; sem condição, «Compra».</p>`,
    primaryLabel: novos.length ? `Importar ${novos.length}` : null,
    secondaryLabel: "Cancelar",
    onPrimary: async ({ close, btn }) => {
      btn.disabled = true;
      let ok = 0;
      const erros = [];
      let lista = (await apiRequest("/catalog-categories")).items || [];
      const catId = async (nome, kind, parentId) => {
        if (!nome) return null;
        const pool = parentId ? lista.find((c) => c.id === parentId)?.subs || [] : lista.filter((c) => c.kind === kind);
        const hit = pool.find((c) => norm(c.name) === norm(nome));
        if (hit) return hit.id;
        const c = await apiRequest("/catalog-categories", { method: "POST", body: { name: nome, kind, parentId } });
        lista = (await apiRequest("/catalog-categories")).items || [];
        return c.id;
      };
      for (const x of novos) {
        try {
          const cat = await catId(x.cat, x.kind, null);
          const sub = cat && x.sub ? await catId(x.sub, x.kind, cat) : null;
          await apiRequest("/products", {
            method: "POST",
            body: { name: x.name, sku: x.sku || null, unit: x.unit, kind: x.kind, conditions: ["COMPRA"], vatPercent: Number.isFinite(x.iva) ? x.iva : 14, catalogCategoryId: cat, catalogSubcategoryId: sub, minStock: 0 },
          });
          ok++;
        } catch (e) {
          erros.push(`${x.name}: ${e?.data?.error || e?.message}`);
        }
      }
      toast(`${ok} importado(s)${erros.length ? ` · ${erros.length} com erro (${erros.slice(0, 2).join("; ")})` : ""}.`, { type: erros.length ? "info" : "success" });
      close();
      await loadProducts();
    },
  });
}

function bindEvents() {
  el("productsSearch")?.addEventListener("input", (e) => {
    state.search = e.target.value;
    state.page = 1;
    renderTable();
  });
  el("productsKinds")?.addEventListener("click", (e) => {
    const b = e.target.closest("[data-kind]");
    if (!b) return;
    state.kind = b.dataset.kind;
    state.category = "";
    state.page = 1;
    renderCategoryFilter();
    renderTable();
  });
  el("productsCategory")?.addEventListener("change", (e) => {
    state.category = e.target.value;
    state.page = 1;
    renderTable();
  });
  el("productsActive")?.addEventListener("change", (e) => {
    state.active = e.target.value;
    state.page = 1;
    renderTable();
  });
  el("productsSort")?.addEventListener("change", (e) => {
    state.sort = e.target.value;
    renderTable();
  });
  el("productsPrev")?.addEventListener("click", () => {
    if (state.page > 1) {
      state.page -= 1;
      renderTable();
    }
  });
  el("productsNext")?.addEventListener("click", () => {
    state.page += 1;
    renderTable();
  });
  el("productsUnits")?.addEventListener("click", abrirUnidades);
  el("productsImport")?.addEventListener("change", (e) => {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (f) importarExcel(f).catch((err) => toast(`Não foi possível ler o ficheiro: ${err.message || err}`, { type: "error" }));
  });
  el("productsTbody")?.addEventListener("click", (e) => {
    const del = e.target.closest("[data-delete]");
    if (del) return handleDelete(del.dataset.delete);
    if (e.target.closest("a")) return;
    const row = e.target.closest("[data-row]");
    if (row) window.location.href = `/registos/produtos?id=${encodeURIComponent(row.dataset.row)}`;
  });
}

async function init() {
  await initPermissionLayer();
  wireLogout();
  wireUsersNav();
  bindEvents();
  document.addEventListener("click", async (e) => {
    const t = e.target;
    let b;
    if ((b = t.closest("[data-modo]"))) {
      state.modo = b.dataset.modo;
      if (state.modo === "dup" && !state.dups) carregarDuplicados();
      return renderModos();
    }
    const acao = async (url, body, ok) => {
      try {
        await apiRequest(url, { method: "POST", body });
        toast(ok, { type: "success" });
        state.dups = null;
        await loadProducts();
        if (state.modo === "dup") carregarDuplicados();
      } catch (er) {
        toast(er?.message || "Não foi possível gravar.", { type: "error" });
      }
    };
    if ((b = t.closest("[data-validar]"))) return acao(`/products/${b.dataset.validar}/validar`, {}, "Produto validado.");
    if ((b = t.closest("[data-recusar]"))) {
      const motivo = window.prompt("Recusar este produto? Fica inativo (os pedidos que o usam não mudam). Motivo:", "");
      if (motivo == null) return;
      return acao(`/products/${b.dataset.recusar}/recusar`, { motivo }, "Produto recusado.");
    }
    if ((b = t.closest("[data-naodup]"))) {
      const [a, c] = b.dataset.naodup.split("|");
      return acao("/products/duplicados/ignorar", { a, b: c }, "Marcados como produtos diferentes.");
    }
    if ((b = t.closest("[data-desativar]"))) {
      const p = allProducts.find((x) => x.id === b.dataset.desativar);
      if (!window.confirm(`Desativar «${p?.name || ""}»? Deixa de aparecer nas escolhas; o histórico fica.`)) return;
      try {
        await apiRequest(`/products/${b.dataset.desativar}`, { method: "PATCH", body: { active: false } });
        toast("Produto desativado.", { type: "success" });
        state.dups = null;
        await loadProducts();
        carregarDuplicados();
      } catch (er) {
        toast(er?.message || "Não foi possível desativar.", { type: "error" });
      }
    }
  });
  await loadProducts();
}

init();
