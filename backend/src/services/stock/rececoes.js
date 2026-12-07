/**
 * Plano v746 Fase D (protótipo S2 «Entradas por Confirmar»): as compras pagas de produtos que
 * entram em stock pedem a entrada no armazém.
 *
 *  - Só os pedidos de pagamento de compras (Sede, Obra, Frota) já pagos — no todo ou em parte —
 *    a partir da data «Controlo de stock a partir de» (as compras pagas antes não pedem entrada).
 *  - Cada linha liga-se a um produto do catálogo (pelo código ou pelo nome); a categoria do
 *    produto diz se entra em stock e o armazém por defeito (Material de Obra → o armazém da obra).
 *  - **Só dá entrada com a fatura anexada ao pedido** (as linhas sem comprovativo — DSC / AF —
 *    dispensam a fatura).
 *  - A entrada vai ao custo da compra (sem IVA, com o desconto); o custo nasce na saída.
 *  - «Não entra» tira a linha da lista, com o motivo (ex.: consumido logo, devolvido ao fornecedor).
 */

const SC = require("./stockConfig");

const N = (v) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};
const r4 = (v) => Math.round(N(v) * 1e4) / 1e4;
const TIPOS_COMPRA = ["SEDE", "OBRA", "FROTA"];
const PAGOS = ["EM_PAGAMENTO", "CONCLUIDO"];
const norm = (s) =>
  String(s || "")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
const erro = (m) => Object.assign(new Error(m), { status: 400 });

/** O produto da linha: pelo código (sku) ou pelo nome exato. `porCodigo`/`porNome` são Maps. */
function produtoDaLinha(linha, porCodigo, porNome) {
  if (linha.code && porCodigo.get(norm(linha.code))) return porCodigo.get(norm(linha.code));
  return porNome.get(norm(linha.name)) || null;
}

/** Custo unitário da entrada: o preço da linha sem IVA, com o desconto. */
const custoDaLinha = (l) => r4(N(l.unitPrice) * (1 - N(l.discountPercent) / 100));

/**
 * As linhas por receber. `pedidos` = [{ id, number, status, requestType, projectId, supplierName,
 * pagoEm (AAAA-MM-DD), temFatura, items: [{ id, name, code, quantity, unit, unitPrice, discountPercent,
 * receivedQuantity, receptionSkip, docException }] }]. Devolve as linhas pendentes, com o armazém sugerido.
 */
function pendentes(pedidos, { cfg, porCodigo = new Map(), porNome = new Map(), armazemDaObra = () => null }) {
  const c = SC.config(cfg);
  const L = [];
  for (const p of pedidos || []) {
    if (!TIPOS_COMPRA.includes(p.requestType) || !PAGOS.includes(p.status)) continue;
    if (!p.pagoEm || p.pagoEm < c.desde) continue;
    for (const it of p.items || []) {
      if (it.receptionSkip) continue;
      const falta = r4(N(it.quantity) - N(it.receivedQuantity));
      if (!(falta > 0)) continue;
      const prod = produtoDaLinha(it, porCodigo, porNome);
      const chave = prod ? SC.chaveDoProduto(prod) : null;
      const conf = chave ? c.cats[chave] : null;
      if (conf && conf.tipo === "NAO_ENTRA") continue; // categoria que não entra em stock: custo direto
      // categoria ainda por configurar: aparece (para se configurar ou dar entrada à mão), sem armazém sugerido
      const dest = conf ? SC.destinoDaCompra(cfg, chave, { armazemDaObra: armazemDaObra(p.projectId) }) : null;
      if (!prod && !String(it.name || "").trim()) continue;
      L.push({
        pedidoId: p.id,
        pedido: p.number,
        fornecedor: p.supplierName || "",
        projectId: p.projectId || null,
        pagoEm: p.pagoEm,
        itemId: it.id,
        descricao: it.name,
        un: it.unit || prod?.unit || "UN",
        pedida: N(it.quantity),
        recebida: N(it.receivedQuantity),
        falta,
        custo: custoDaLinha(it),
        produtoId: prod?.id || null,
        produto: prod?.name || null,
        categoria: chave,
        armazemSugerido: dest?.armazemId || null,
        semCategoria: Boolean(prod) && !conf,
        precisaFatura: !it.docException && !p.temFatura,
      });
    }
  }
  return L.sort((a, b) => String(b.pagoEm).localeCompare(String(a.pagoEm)) || String(a.pedido).localeCompare(String(b.pedido)));
}

/** Valida a confirmação de uma entrada. `linha` vem de `pendentes`. */
function validarEntrada(linha, b) {
  if (!linha) throw erro("Esta linha já não está por receber.");
  if (linha.precisaFatura) throw erro("Só dá entrada com a fatura anexada ao pedido: anexe-a no Centro de Pagamentos.");
  const q = N(b.quantidade);
  if (!(q > 0)) throw erro("Indique a quantidade recebida.");
  if (q > linha.falta + 1e-6) throw erro(`Só faltam receber ${linha.falta}.`);
  if (!b.armazemId) throw erro("Escolha o armazém.");
  const produtoId = linha.produtoId || b.produtoId;
  if (!produtoId) throw erro("Ligue a linha a um produto do catálogo para dar entrada.");
  return { quantidade: q, armazemId: b.armazemId, produtoId, guia: String(b.guia || "").trim() || null, data: /^\d{4}-\d{2}-\d{2}$/.test(String(b.data || "")) ? b.data : null };
}

module.exports = { TIPOS_COMPRA, PAGOS, norm, produtoDaLinha, custoDaLinha, pendentes, validarEntrada };
