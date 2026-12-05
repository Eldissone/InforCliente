const test = require("node:test");
const assert = require("node:assert/strict");
const C = require("../src/services/finance/comprovativosMovimento");

const mv = (id, data, amount, description = "") => ({ id, movementDate: `${data}T00:00:00Z`, amount, description });
const an = (nome) => ({ url: `/u/${nome}`, nome });

test("v750: entrada = Comprovativo de Recebimento; saída = Pagamento; transferência interna = nenhum", () => {
  assert.equal(C.tipoComprovativo({ direction: "ENTRADA", movementType: "REEMBOLSO" }), C.TIPO_REC);
  assert.equal(C.tipoComprovativo({ direction: "SAIDA", movementType: "OUTRO" }), C.TIPO_PAG);
  assert.equal(C.tipoComprovativo({ direction: "ENTRADA", movementType: "TRANSFERENCIA_INTERNA" }), null);
});

test("v732: o mesmo ficheiro não se junta duas vezes ao movimento", () => {
  let L = C.juntarAnexo([], { url: "/a", nome: "comprovativo-TRF.pdf", tam: 10 });
  L = C.juntarAnexo(L, { url: "/a", nome: "x" });
  L = C.juntarAnexo(L, { url: "/b", nome: "TRF.pdf", tam: 10 });
  assert.equal(L.length, 1);
  L = C.juntarAnexo(L, { url: "/c", nome: "TRF2.pdf", tam: 10 });
  assert.equal(L.length, 2);
});

test("v732: data e valor no nome do ficheiro", () => {
  assert.deepEqual(C.nomeInfo("TRF_FORNECEDOR_1.250.000,00_ 12NOV26.pdf"), { d: "2026-11-12", v: 1250000 });
  assert.deepEqual(C.nomeInfo("comprovativo.pdf"), { d: "", v: null });
});

test("v732: emparelha pela data e pelo valor do nome", () => {
  const M = [mv("m1", "2026-11-12", -500), mv("m2", "2026-11-14", -700)];
  const A = [an("TRF_X_700,00_ 14NOV26.pdf"), an("TRF_X_500,00_ 12NOV26.pdf")];
  const R = C.emparelhar(M, A);
  assert.equal(R.get("m1").nome, "TRF_X_500,00_ 12NOV26.pdf");
  assert.equal(R.get("m2").nome, "TRF_X_700,00_ 14NOV26.pdf");
});

test("v752: nome igual à descrição, tranches e palavras em comum", () => {
  const R1 = C.emparelhar([mv("m1", "2026-11-01", -1, "TRF KWIK SUBCONT JOAO"), mv("m2", "2026-11-02", -1, "TRF KWIK SUBCONT ANA")], [an("TRF KWIK SUBCONT ANA.pdf"), an("TRF KWIK SUBCONT JOAO.pdf")]);
  assert.equal(R1.get("m1").nome, "TRF KWIK SUBCONT JOAO.pdf");
  assert.equal(R1.get("m2").nome, "TRF KWIK SUBCONT ANA.pdf");
  const R2 = C.emparelhar([mv("b", "2026-11-05", -1), mv("a", "2026-11-03", -1)], [an("Tranche 2.pdf"), an("Tranche 1.pdf")]);
  assert.equal(R2.get("a").nome, "Tranche 1.pdf");
  assert.equal(R2.get("b").nome, "Tranche 2.pdf");
  const R3 = C.emparelhar([mv("m1", "2026-11-01", -1, "PAGAMENTO GRUA CUNENE SERV"), mv("m2", "2026-11-01", -1, "ALIMENTACAO EKUNHA OBRA")], [an("grua cunene.pdf")]);
  assert.equal(R3.get("m1").nome, "grua cunene.pdf");
  assert.equal(R3.has("m2"), false);
});

test("v752: sem pistas, pela ordem só quando sobram tantos ficheiros como saídas", () => {
  const R = C.emparelhar([mv("m2", "2026-11-05", -1), mv("m1", "2026-11-03", -1)], [an("b.pdf"), an("a.pdf")]);
  assert.equal(R.get("m1").nome, "a.pdf");
  assert.equal(R.get("m2").nome, "b.pdf");
  assert.equal(C.emparelhar([mv("m1", "2026-11-03", -1), mv("m2", "2026-11-04", -1)], [an("a.pdf")]).size, 0);
});
