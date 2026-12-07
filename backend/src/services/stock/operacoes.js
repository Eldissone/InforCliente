/**
 * Protótipo (S3 Stock por Armazém / S4 Movimentos): as operações de armazém.
 *
 *  - ENTRADA (ou Inventário Inicial): entra no armazém ao custo de compra; atualiza o custo médio.
 *    Material comprado para armazém **não é custo**.
 *  - TRANSFERENCIA: sai de um armazém ao custo médio e entra no outro a esse custo. Não é custo.
 *  - SAIDA (Consumo): sai ao custo médio do armazém — **é aqui que nasce o custo**
 *    (consumo na obra, na viatura ou na sede).
 *  - DEVOLUCAO: o material não consumido volta ao armazém ao custo médio.
 *  - INVENTARIO (contagem): a diferença entre o contado e o que o sistema tem fica como
 *    «Acerto de inventário».
 *
 * As funções daqui validam e montam os movimentos; `executar` grava-os com
 * `stockCost.applyMovement` (o mesmo que as requisições usam).
 */

const { applyMovement, readStock } = require("./stockCost");

const N = (v) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};
const TIPOS = ["ENTRADA", "TRANSFERENCIA", "SAIDA", "DEVOLUCAO", "INVENTARIO"];
const DESTINOS = ["OBRA", "VIATURA", "SEDE"];
const erro = (message) => Object.assign(new Error(message), { status: 400 });

/**
 * Valida o pedido e devolve a lista de movimentos a gravar:
 * [{ warehouseId, productId, type, quantity, unitCost?, projectId?, notes, reference, delta? }].
 * Para o inventário, `atual` = Map(productId → quantidade no sistema).
 */
function planear(b, { atual = new Map() } = {}) {
  const tipo = String(b?.tipo || "");
  if (!TIPOS.includes(tipo)) throw erro("Escolha o tipo de movimento.");
  const notas = String(b.notas || "").trim() || null;
  const ref = String(b.referencia || "").trim() || null;
  if (tipo === "INVENTARIO") {
    if (!b.armazemId) throw erro("Escolha o armazém contado.");
    const L = (Array.isArray(b.linhas) ? b.linhas : []).filter((l) => l && l.produtoId && l.contado !== "" && l.contado != null);
    if (!L.length) throw erro("Indique pelo menos um produto contado.");
    const out = [];
    for (const l of L) {
      const c = N(l.contado);
      if (c < 0) throw erro("A quantidade contada não pode ser negativa.");
      const d = Math.round((c - N(atual.get(l.produtoId))) * 1e4) / 1e4;
      if (Math.abs(d) < 1e-6) continue;
      out.push({ warehouseId: b.armazemId, productId: l.produtoId, type: "ADJUSTMENT", quantity: d, notes: notas || `Inventário: contado ${c}`, reference: ref || "Inventário" });
    }
    return out;
  }
  const L = (Array.isArray(b.linhas) ? b.linhas : []).filter((l) => l && l.produtoId);
  if (!L.length) throw erro("Escolha pelo menos um produto.");
  if (L.some((l) => !(N(l.quantidade) > 0))) throw erro("Indique a quantidade de cada produto.");
  if (tipo === "ENTRADA") {
    if (!b.armazemId) throw erro("Escolha o armazém de entrada.");
    return L.map((l) => ({ warehouseId: b.armazemId, productId: l.produtoId, type: "ENTRY", quantity: N(l.quantidade), unitCost: N(l.custo) > 0 ? N(l.custo) : null, notes: notas || (b.inicial ? "Inventário inicial" : null), reference: ref || (b.inicial ? "Inventário inicial" : null) }));
  }
  if (tipo === "TRANSFERENCIA") {
    if (!b.armazemId || !b.destinoId) throw erro("Escolha o armazém de origem e o de destino.");
    if (b.armazemId === b.destinoId) throw erro("O armazém de destino tem de ser outro.");
    return L.flatMap((l) => [
      { warehouseId: b.armazemId, productId: l.produtoId, type: "TRANSFER_OUT", quantity: N(l.quantidade), notes: notas, reference: ref || "Transferência", par: 0 },
      { warehouseId: b.destinoId, productId: l.produtoId, type: "TRANSFER_IN", quantity: N(l.quantidade), notes: notas, reference: ref || "Transferência", par: 1 },
    ]);
  }
  if (tipo === "SAIDA") {
    if (!b.armazemId) throw erro("Escolha o armazém de onde sai.");
    if (!DESTINOS.includes(b.destino)) throw erro("Diga onde foi consumido: obra, viatura ou sede.");
    if (b.destino === "OBRA" && !b.obraId) throw erro("Escolha a obra onde foi consumido.");
    if (b.destino === "VIATURA" && !String(b.viatura || "").trim()) throw erro("Indique a viatura.");
    const onde = b.destino === "VIATURA" ? `Consumo na viatura ${String(b.viatura).trim()}` : b.destino === "SEDE" ? "Consumo na sede" : "Consumo na obra";
    return L.map((l) => ({ warehouseId: b.armazemId, productId: l.produtoId, type: "EXIT", quantity: N(l.quantidade), projectId: b.destino === "OBRA" ? b.obraId : null, notes: [onde, notas].filter(Boolean).join(" · "), reference: ref }));
  }
  // DEVOLUCAO
  if (!b.armazemId) throw erro("Escolha o armazém para onde volta.");
  return L.map((l) => ({ warehouseId: b.armazemId, productId: l.produtoId, type: "RETURN", quantity: N(l.quantidade), projectId: b.obraId || null, notes: notas || "Devolução ao armazém", reference: ref || "Devolução" }));
}

/** Grava os movimentos dentro de uma transação. Devolve { movimentos, avisos }. */
async function executar(tx, plano, userId) {
  const avisos = [];
  const movimentos = [];
  let custoSaida = null;
  for (const p of plano) {
    // na transferência, a entrada no destino leva o custo médio da saída da origem
    const unitCost = p.type === "TRANSFER_IN" ? custoSaida : p.type === "RETURN" ? (await readStock(p.warehouseId, p.productId, { client: tx })).avgCost : p.unitCost;
    const r = await applyMovement({ warehouseId: p.warehouseId, productId: p.productId, type: p.type, quantity: p.quantity, unitCost, client: tx });
    if (p.type === "TRANSFER_OUT") custoSaida = r.unitCost;
    if (r.warning) avisos.push(r.warning);
    movimentos.push(
      await tx.stockMovement.create({
        data: {
          type: p.type,
          quantity: p.quantity,
          productId: p.productId,
          warehouseId: p.warehouseId,
          projectId: p.projectId || null,
          userId,
          reference: p.reference || null,
          notes: p.notes || null,
          unitCost: r.unitCost,
          totalValue: r.totalValue !== null && p.type === "ADJUSTMENT" ? Math.round(r.unitCost * Math.abs(p.quantity) * 100) / 100 : r.totalValue,
        },
      })
    );
  }
  return { movimentos, avisos: [...new Set(avisos)] };
}

module.exports = { TIPOS, DESTINOS, planear, executar };
