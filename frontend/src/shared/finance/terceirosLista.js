/**
 * RG3 Terceiros — a lista do protótipo (`V.rterc`): clientes e fornecedores numa
 * só lista, com o mesmo formulário (Novo Terceiro / Editar).
 *
 * Separadores Todos · Clientes · Fornecedores · Empresas do Grupo · Sócios, setor,
 * pesquisa (nome, NIF, código, setor, província) e «N de M». Clicar numa linha abre
 * a ficha. Os clientes registados antes da ficha única (sem ficha de terceiro)
 * aparecem como clientes e abrem a ficha já preenchida com o que o cliente tem.
 *
 * Só leitura: os dados vêm de `GET /suppliers` (quem vê fornecedores) e
 * `GET /clients` (quem vê clientes). Cada um carrega se o utilizador o puder ver.
 */

import { apiRequest } from "../../services/api.js";
import { can } from "../permissions.js";
import { esc, vazio, erro } from "./f2Ui.js";

const root = () => document.getElementById("financeRoot");
const TIPOS = [
  ["", "Todos"],
  ["CLIENTE", "Clientes"],
  ["FORNECEDOR", "Fornecedores"],
  ["GRUPO", "Empresas do Grupo"],
  ["SOCIO", "Sócios"],
];
const NOME_TIPO = { CLIENTE: "Cliente", FORNECEDOR: "Fornecedor", GRUPO: "Empresa do grupo", SOCIO: "Sócio" };
const S = { L: null, erro: null, tipo: "", setor: "", q: "", ativos: "1" };
const norm = (v) =>
  String(v || "")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase();

function deFornecedor(s) {
  const roles = new Set(s.roles?.length ? s.roles : ["FORNECEDOR"]);
  if (s.clientId) roles.add("CLIENTE");
  const p = s.profile && typeof s.profile === "object" ? s.profile : {};
  return {
    href: `/registos/terceiros?id=${encodeURIComponent(s.id)}`,
    code: s.code || "",
    nome: s.name || "",
    nif: s.nif || "",
    roles: [...roles],
    setores: [p.setorCliente, s.category].filter(Boolean),
    regiao: s.region || "",
    pais: s.country || "",
    contacto: [s.contact, s.phone, s.email].filter(Boolean).join(" · "),
    ativo: s.active !== false,
    clientId: s.clientId || null,
  };
}

function deCliente(c) {
  return {
    href: `/registos/terceiros?cliente=${encodeURIComponent(c.id)}`,
    code: c.code || "",
    nome: c.name || "",
    nif: "",
    roles: ["CLIENTE"],
    setores: [c.industry].filter(Boolean),
    regiao: c.region || "",
    pais: "",
    contacto: "",
    ativo: c.status !== "INACTIVE",
    semFicha: true,
  };
}

/** Os clientes vêm por páginas de 100 (`GET /clients`). */
async function todosOsClientes() {
  const L = [];
  for (let page = 1; page <= 50; page++) {
    const r = await apiRequest(`/clients?page=${page}&pageSize=100&sort=name_asc`);
    L.push(...(r.items || []));
    if (L.length >= (r.total || 0) || !(r.items || []).length) break;
  }
  return L;
}

async function carregar() {
  try {
    const [sup, cli] = await Promise.all([
      can("fornecedores", "view") ? apiRequest("/suppliers").catch(() => null) : null,
      can("clientes", "view") ? todosOsClientes().catch(() => null) : null,
    ]);
    const L = (sup?.items || []).map(deFornecedor);
    const ligados = new Set(L.map((x) => x.clientId).filter(Boolean));
    const clientes = cli || [];
    for (const c of clientes) if (!ligados.has(c.id)) L.push(deCliente(c));
    if (!sup && !cli) throw new Error("Sem permissão para ver clientes nem fornecedores.");
    S.L = L.sort((a, b) => a.nome.localeCompare(b.nome, "pt"));
    S.erro = null;
  } catch (e) {
    S.erro = e.message;
  }
  desenhar();
}

function desenhar(foco) {
  const el = root();
  if (S.erro) return (el.innerHTML = erro(S.erro));
  if (!S.L) return (el.innerHTML = vazio("A carregar…"));
  const base = S.L.filter((x) => (S.ativos === "1" ? x.ativo : S.ativos === "0" ? !x.ativo : true));
  const n = (k) => (k ? base.filter((x) => x.roles.includes(k)).length : base.length);
  const setores = [...new Set(base.flatMap((x) => x.setores))].sort((a, b) => a.localeCompare(b, "pt"));
  const q = norm(S.q).trim();
  const L = base.filter(
    (x) =>
      (!S.tipo || x.roles.includes(S.tipo)) &&
      (!S.setor || x.setores.includes(S.setor)) &&
      (!q || norm([x.nome, x.nif, x.code, x.setores.join(" "), x.regiao, x.pais].join(" ")).includes(q))
  );
  el.innerHTML = `
    <div class="fcal-filtros">
      <span class="finance-seg">${TIPOS.map(([k, l]) => `<button type="button" class="${S.tipo === k ? "active" : ""}" data-rtt="${k}">${esc(l)} (${n(k)})</button>`).join("")}</span>
      <select class="finance-input" data-rtf="setor"><option value="">Todos os setores</option>${setores.map((s) => `<option${S.setor === s ? " selected" : ""}>${esc(s)}</option>`).join("")}</select>
      <select class="finance-input" data-rtf="ativos">${[["1", "Ativos"], ["0", "Inativos"], ["", "Todos"]].map(([v, l]) => `<option value="${v}"${S.ativos === v ? " selected" : ""}>${l}</option>`).join("")}</select>
      <input type="search" class="finance-input" data-rtq placeholder="Pesquisar nome, NIF, código, setor, província…" value="${esc(S.q)}" style="min-width:260px">
      <span class="fx2-mut">${L.length} de ${base.length}</span>
    </div>
    <section class="fx2-blk"><div class="fx2-tw"><table class="fx2-t">
      <thead><tr><th>Código</th><th>Nome</th><th>NIF</th><th>Tipo</th><th>Setor</th><th>Região</th><th>Contacto</th><th>Estado</th></tr></thead>
      <tbody>${
        L.map(
          (x) => `<tr class="fx2-k-row" data-rth="${esc(x.href)}" style="cursor:pointer" title="Abrir a ficha">
          <td class="fx2-mut">${esc(x.code || "—")}</td>
          <td><b>${esc(x.nome)}</b>${x.semFicha ? ' <span class="fcal-pill" title="Cliente registado antes da ficha única: abra para completar NIF e condições">sem ficha</span>' : ""}</td>
          <td>${esc(x.nif || "—")}</td>
          <td>${x.roles.map((r) => `<span class="fcal-pill">${esc(NOME_TIPO[r] || r)}</span>`).join(" ")}</td>
          <td class="fx2-mut">${esc(x.setores.join(" · ") || "—")}</td>
          <td class="fx2-mut">${esc([x.regiao, x.pais && x.pais !== "Angola" ? x.pais : ""].filter(Boolean).join(", ") || "—")}</td>
          <td class="fx2-mut">${esc(x.contacto || "—")}</td>
          <td>${x.ativo ? "Ativo" : '<span class="fx2-mut">Inativo</span>'}</td></tr>`
        ).join("") || `<tr><td colspan="8" class="fx2-mut">Sem terceiros${S.q || S.tipo || S.setor ? " com estes filtros" : ""}.</td></tr>`
      }</tbody></table></div></section>
    <p class="fcal-nota">Clientes e fornecedores numa só lista, com o mesmo formulário. Um terceiro pode ser cliente e fornecedor ao mesmo tempo. Clique numa linha para abrir a ficha.</p>`;
  if (foco != null) {
    const i = el.querySelector("[data-rtq]");
    i?.focus();
    i?.setSelectionRange(foco, foco);
  }
}

export async function render() {
  const acts = document.getElementById("financePageActions");
  if (acts && (can("clientes", "create") || can("fornecedores", "create") || can("fornecedores", "manage"))) {
    acts.innerHTML = `<a class="finance-btn finance-btn--primary" href="/registos/terceiros">+ Criar terceiro</a>`;
  }
  const el = root();
  el.addEventListener("click", (e) => {
    const t = e.target.closest("[data-rtt]");
    if (t) {
      S.tipo = t.dataset.rtt;
      return desenhar();
    }
    const r = e.target.closest("[data-rth]");
    if (r) window.location.href = r.dataset.rth;
  });
  el.addEventListener("change", (e) => {
    const k = e.target.dataset.rtf;
    if (!k) return;
    S[k] = e.target.value;
    desenhar();
  });
  let tq = null;
  el.addEventListener("input", (e) => {
    if (e.target.dataset.rtq === undefined) return;
    S.q = e.target.value;
    clearTimeout(tq);
    const pos = e.target.selectionStart;
    tq = setTimeout(() => desenhar(pos), 200);
  });
  desenhar();
  await carregar();
}
