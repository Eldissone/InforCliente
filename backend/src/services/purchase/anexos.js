/**
 * Protótipo v724: o mesmo ficheiro não se anexa duas vezes ao mesmo pedido.
 *
 * «O mesmo ficheiro» = mesmo tamanho e mesmo nome, sem o prefixo que o servidor
 * junta («comprovativo-», «fatura-», «proforma-») e sem diferença de maiúsculas.
 * Foi assim que o REQ-20261203-0001 ficou com o mesmo comprovativo duas vezes:
 * uma pelo pedido e outra pelo comprovativo em lote, com 11 segundos de intervalo.
 */

const PREFIXO = /^(proforma|fatura|comprovativo)-/i;

function nomeBase(nome) {
  let n = String(nome || "").trim().toLowerCase();
  // o prefixo pode ter sido junto mais de uma vez («comprovativo-comprovativo-…»)
  while (PREFIXO.test(n)) n = n.replace(PREFIXO, "");
  return n;
}

/** O anexo já existente que é o mesmo ficheiro, ou `null`. */
function anexoRepetido(existentes = [], { fileName, size } = {}) {
  const base = nomeBase(fileName);
  const tam = Number(size);
  if (!base || !Number.isFinite(tam) || tam <= 0) return null;
  return existentes.find((a) => Number(a.size) === tam && nomeBase(a.fileName) === base) || null;
}

module.exports = { nomeBase, anexoRepetido };
