/**
 * RG1 Produtos e Serviços — «Por Validar» e «Possíveis Duplicados» (protótipo v675).
 * Regras sem base de dados.
 *
 * Semelhança de dois nomes: proporção de palavras em comum (sem acentos, sem palavras
 * curtas), com bónus quando um nome contém o outro. Dois produtos com a mesma referência
 * do fabricante (SKU / código) são o mesmo. A partir de 0,75 conta como possível duplicado.
 */

const IGNORAR_KEY = "materiais.nao_duplicados";
const LIMIAR = 0.75;

const norm = (v) =>
  String(v || "")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, " ")
    .trim();

const palavras = (s) => new Set(norm(s).split(" ").filter((w) => w.length > 1));

function semelhanca(a, b) {
  const A = palavras(a);
  const B = palavras(b);
  if (!A.size || !B.size) return 0;
  let comum = 0;
  for (const w of A) if (B.has(w)) comum++;
  const jac = comum / (A.size + B.size - comum);
  const na = norm(a);
  const nb = norm(b);
  if (na === nb) return 1;
  const contem = na.includes(nb) || nb.includes(na) ? 0.15 : 0;
  return Math.min(1, Math.round((jac + contem) * 100) / 100);
}

const chavePar = (a, b) => [a, b].sort().join("|");

/** Pares de possíveis duplicados (ativos, do mesmo tipo), sem os já marcados como diferentes. */
function duplicados(produtos, ignorados = [], { max = 150 } = {}) {
  const no = new Set(ignorados);
  const L = (produtos || []).filter((p) => p.active !== false);
  const R = [];
  for (let i = 0; i < L.length; i++)
    for (let j = i + 1; j < L.length; j++) {
      const a = L[i];
      const b = L[j];
      if ((a.kind || "PRODUTO") !== (b.kind || "PRODUTO")) continue;
      const k = chavePar(a.id, b.id);
      if (no.has(k)) continue;
      const mesmoCodigo = a.sku && b.sku && norm(a.sku) === norm(b.sku);
      const s = mesmoCodigo ? 1 : semelhanca(a.name, b.name);
      if (s >= LIMIAR) R.push({ a, b, s, k, mesmoCodigo: Boolean(mesmoCodigo) });
    }
  return R.sort((x, y) => y.s - x.s).slice(0, max);
}

/** Próximo código provisório: PROV-0001… */
function proximoProvisorio(codigos) {
  const m = (codigos || []).reduce((a, c) => {
    const r = /^PROV-(\d+)$/.exec(String(c || ""));
    return r ? Math.max(a, Number(r[1])) : a;
  }, 0);
  return `PROV-${String(m + 1).padStart(4, "0")}`;
}

module.exports = { IGNORAR_KEY, LIMIAR, semelhanca, duplicados, chavePar, proximoProvisorio };
