const test = require("node:test");
const assert = require("node:assert/strict");
const { nomeBase, anexoRepetido } = require("../src/services/purchase/anexos");

test("v724: o nome compara-se sem o prefixo do servidor e sem maiúsculas", () => {
  assert.equal(nomeBase("comprovativo-RC-Janeiro.pdf"), "rc-janeiro.pdf");
  assert.equal(nomeBase("RC-Janeiro.PDF"), "rc-janeiro.pdf");
  assert.equal(nomeBase("Comprovativo-comprovativo-x.pdf"), "x.pdf");
  assert.equal(nomeBase("fatura-FT 12.pdf"), "ft 12.pdf");
});

test("v724: mesmo nome e mesmo tamanho é o mesmo ficheiro; outro tamanho ou outro nome não", () => {
  const ex = [{ id: "a1", fileName: "comprovativo-RC-Janeiro.pdf", size: 81234 }];
  assert.equal(anexoRepetido(ex, { fileName: "RC-Janeiro.pdf", size: 81234 })?.id, "a1");
  assert.equal(anexoRepetido(ex, { fileName: "comprovativo-RC-Janeiro.pdf", size: 81234 })?.id, "a1");
  assert.equal(anexoRepetido(ex, { fileName: "RC-Janeiro.pdf", size: 81235 }), null);
  assert.equal(anexoRepetido(ex, { fileName: "RC-Fevereiro.pdf", size: 81234 }), null);
  // sem tamanho não se pode dizer que é o mesmo
  assert.equal(anexoRepetido(ex, { fileName: "RC-Janeiro.pdf" }), null);
  assert.equal(anexoRepetido([], { fileName: "RC-Janeiro.pdf", size: 81234 }), null);
});
