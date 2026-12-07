/**
 * Plano v746 Frota fase 2 (protótipo V12 «Peças e Stock»): as peças usadas nas manutenções saem
 * do Armazém da Frota.
 *
 *  - Cada linha de peças da intervenção pode ligar-se a um produto do catálogo (`produtoId`).
 *  - Ao gravar a intervenção, o stock acerta-se: o que falta consumir sai do armazém (Consumo na
 *    viatura, ao custo médio — é aqui que nasce o custo); o que a intervenção já não usa volta ao
 *    armazém de onde saiu (Devolução). Apagar a intervenção devolve tudo.
 *  - Os movimentos ficam com a referência da intervenção (OS-AAAA-NNN), por isso o acerto é feito
 *    sempre pela diferença entre o que as linhas pedem e o que já saiu.
 *  - As linhas sem produto («fora de stock») só contam no custo da intervenção.
 */

const KEY = "frota.pecas";
const N = (v) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};
const r4 = (v) => Math.round(N(v) * 1e4) / 1e4;

/** Quanto cada produto já saiu por esta intervenção, por armazém: Map("armazém|produto" → qtd líquida). */
function jaConsumido(movimentos) {
  const M = new Map();
  for (const m of movimentos || []) {
    const s = m.type === "EXIT" ? 1 : m.type === "RETURN" ? -1 : 0;
    if (!s) continue;
    const k = `${m.warehouseId}|${m.productId}`;
    M.set(k, r4((M.get(k) || 0) + s * N(m.quantity)));
  }
  return M;
}

/** O que as linhas pedem: Map(produto → qtd). */
function pedido(linhas) {
  const M = new Map();
  for (const l of linhas || []) if (l && l.produtoId && N(l.qtd) > 0) M.set(l.produtoId, r4((M.get(l.produtoId) || 0) + N(l.qtd)));
  return M;
}

/**
 * Os movimentos que acertam o stock com as linhas da intervenção.
 * `interv` = { code, linhas }; `armazemId` = o Armazém da Frota (para as novas saídas);
 * `movimentos` = os já gravados com a referência da intervenção; `matricula` para a nota.
 * Devolve [{ warehouseId, productId, type: EXIT|RETURN, quantity, notes, reference }].
 */
function acerto({ code, linhas, armazemId, movimentos, matricula }) {
  const quer = pedido(linhas);
  const ja = jaConsumido(movimentos);
  const out = [];
  const nota = `Consumo na viatura ${matricula || ""}`.trim();
  // primeiro devolve o que sobra (de cada armazém de onde saiu)
  const porProduto = new Map();
  for (const [k, q] of ja) {
    const [w, p] = k.split("|");
    porProduto.set(p, [...(porProduto.get(p) || []), [w, q]]);
  }
  const prods = new Set([...quer.keys(), ...porProduto.keys()]);
  for (const p of prods) {
    const saiu = (porProduto.get(p) || []).reduce((s, [, q]) => s + q, 0);
    let dif = r4(N(quer.get(p)) - saiu);
    if (dif < 0) {
      for (const [w, q] of porProduto.get(p) || []) {
        if (dif >= 0) break;
        const d = Math.min(q, -dif);
        if (d > 0) out.push({ warehouseId: w, productId: p, type: "RETURN", quantity: r4(d), notes: `Devolução: já não usado na ${code}`, reference: code });
        dif = r4(dif + d);
      }
    } else if (dif > 0) {
      if (!armazemId) throw Object.assign(new Error("Escolha o Armazém da Frota (Frota › Peças e Stock) para as peças saírem do stock."), { status: 400 });
      out.push({ warehouseId: armazemId, productId: p, type: "EXIT", quantity: dif, notes: nota, reference: code });
    }
  }
  return out;
}

/** O armazém por defeito: o que está configurado, ou o primeiro com «frota» / «oficina» no nome. */
function armazemPorDefeito(cfg, armazens) {
  const id = cfg && cfg.armazemId;
  if (id && (armazens || []).some((w) => w.id === id)) return id;
  return (armazens || []).find((w) => /frota|oficina/i.test(w.name || ""))?.id || null;
}

module.exports = { KEY, jaConsumido, pedido, acerto, armazemPorDefeito };
