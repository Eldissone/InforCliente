/**
 * Plano v746 (protótipo S6 «Armazéns e Categorias»): que categorias de produtos entram em stock.
 *
 * Cada categoria de produto tem um **tipo de compra** e um **armazém por defeito**:
 *  - Mercadoria → Armazém Geral;
 *  - Material de Obra → o armazém da obra do pedido;
 *  - Ferramentas e Equipamentos → Armazém de Ferramentas (os equipamentos registam-se também no Imobilizado);
 *  - Consumíveis → Auxiliar; Informática → o seu armazém;
 *  - Não entra em stock → custo direto na compra.
 * «Controlo de stock a partir de»: as compras pagas antes desta data não pedem entrada.
 *
 * Guarda-se em CompanySetting «stock.config» = { desde, cats: { [categoriaId]: { tipo, armazemId } }, hist }.
 */

const KEY = "stock.config";
const TIPOS = [
  ["MERCADORIA", "Mercadoria", /geral|mercador/i],
  ["MATERIAL_OBRA", "Material de Obra", null],
  ["FERRAMENTAS", "Ferramentas e Equipamentos", /ferrament|equipament/i],
  ["CONSUMIVEIS", "Consumíveis", /auxiliar|consum/i],
  ["INFORMATICA", "Informática", /inform/i],
  ["NAO_ENTRA", "Não entra em stock (custo direto)", null],
];
const DATA_PADRAO = "2026-11-01";
/** As categorias de base dos produtos (`Product.category`), usadas enquanto o catálogo (RG2) não tem categorias. */
const CATEGORIAS_BASE = { MATERIAL: "Material", CONSUMABLE: "Consumíveis", TOOL: "Ferramentas", EQUIPMENT: "Equipamentos" };
/** A chave de configuração de um produto: a categoria do catálogo ou, sem ela, a de base. */
const chaveDoProduto = (p) => p?.catalogCategoryId || (p?.category ? `BASE:${p.category}` : null);
const erro = (m) => Object.assign(new Error(m), { status: 400 });

function config(valor) {
  const v = valor && typeof valor === "object" ? valor : {};
  return {
    desde: /^\d{4}-\d{2}-\d{2}$/.test(String(v.desde || "")) ? v.desde : DATA_PADRAO,
    cats: v.cats && typeof v.cats === "object" ? v.cats : {},
    hist: Array.isArray(v.hist) ? v.hist : [],
  };
}

/** O armazém proposto para um tipo de compra, pelo nome dos armazéns centrais. */
function armazemSugerido(tipo, armazens) {
  const t = TIPOS.find(([k]) => k === tipo);
  if (!t || !t[2]) return "";
  const a = (armazens || []).find((w) => w.active !== false && w.type !== "SITE" && t[2].test(w.name || ""));
  return a ? a.id : "";
}

/**
 * Para onde vai uma compra desta categoria: { entra, armazemId, obra } — `obra` quando o destino é o
 * armazém da obra do pedido. Sem configuração, não entra (custo direto).
 */
function destinoDaCompra(valor, categoriaId, { armazemDaObra = null } = {}) {
  const c = config(valor).cats[categoriaId];
  if (!c || !c.tipo || c.tipo === "NAO_ENTRA") return { entra: false, armazemId: null, obra: false };
  if (c.tipo === "MATERIAL_OBRA") return { entra: true, armazemId: armazemDaObra || c.armazemId || null, obra: Boolean(armazemDaObra) };
  return { entra: true, armazemId: c.armazemId || null, obra: false };
}

/** Aplica alterações { desde?, cats?: { id: { tipo, armazemId } } }; devolve o valor novo com histórico. */
function alterar(atual, mud, por, nomes = {}) {
  const c = config(atual);
  const novo = { ...c, cats: { ...c.cats } };
  const t = [];
  if (mud.desde !== undefined) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(mud.desde))) throw erro("Indique a data de arranque do controlo de stock.");
    if (mud.desde !== c.desde) t.push(`Controlo de stock a partir de ${mud.desde}`);
    novo.desde = mud.desde;
  }
  Object.entries(mud.cats || {}).forEach(([id, x]) => {
    const tipo = String(x?.tipo || "");
    if (tipo && !TIPOS.some(([k]) => k === tipo)) throw erro(`Tipo de compra inválido: ${tipo}.`);
    if (tipo && !["NAO_ENTRA", "MATERIAL_OBRA"].includes(tipo) && !x.armazemId) throw erro(`Escolha o armazém por defeito de «${nomes[id] || id}».`);
    const antes = c.cats[id] || {};
    const depois = tipo ? { tipo, armazemId: tipo === "NAO_ENTRA" ? null : x.armazemId || null } : null;
    if (JSON.stringify(antes.tipo ? antes : null) !== JSON.stringify(depois)) t.push(`«${nomes[id] || id}»: ${depois ? TIPOS.find(([k]) => k === tipo)[1] : "sem tipo"}`);
    if (depois) novo.cats[id] = depois;
    else delete novo.cats[id];
  });
  if (t.length) novo.hist = [...c.hist, { d: new Date().toISOString(), por: por || "", t: t.join(" · ") }].slice(-300);
  return novo;
}

module.exports = { KEY, TIPOS: TIPOS.map(([k, l]) => ({ k, l })), DATA_PADRAO, CATEGORIAS_BASE, chaveDoProduto, config, armazemSugerido, destinoDaCompra, alterar };
