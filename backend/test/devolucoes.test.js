const test = require("node:test");
const assert = require("node:assert/strict");
const DV = require("../src/services/finance/devolucoes");

const S = (id, amount, data) => ({ id, direction: "SAIDA", amount, movementDate: `${data}T00:00:00Z` });
const E = (id, amount, data, refundLink = null) => ({ id, direction: "ENTRADA", amount, movementDate: `${data}T00:00:00Z`, refundLink });

test("v734: a devolução reparte-se pelas saídas, pela ordem das datas", () => {
  const c = DV.repartir(E("e", 150, "2026-11-10"), [S("b", 100, "2026-11-05"), S("a", 100, "2026-11-01")]);
  assert.deepEqual(c.A, [{ id: "a", resto: 100, valor: 100 }, { id: "b", resto: 100, valor: 50 }]);
  assert.equal(c.excesso, -50);
});

test("v734: o que outras devoluções já cobriram não conta", () => {
  const outra = E("e0", 60, "2026-11-03", { saidas: [{ id: "a", valor: 60 }] });
  assert.equal(DV.jaDevolvido("a", [outra]), 60);
  assert.equal(DV.jaDevolvido("a", [outra], "e0"), 0);
  const c = DV.repartir(E("e", 40, "2026-11-10"), [S("a", 100, "2026-11-01")], [outra]);
  assert.deepEqual(c.A, [{ id: "a", resto: 40, valor: 40 }]);
});

test("v734: devolução maior do que as saídas pede justificação", () => {
  const e = E("e", 130, "2026-11-10");
  assert.throws(() => DV.ligacao(e, [S("a", 100, "2026-11-01")], []), /justificação da diferença de 30/);
  const l = DV.ligacao(e, [S("a", 100, "2026-11-01")], [], { nota: "Ficou no cartão de fundo de maneio", por: "Ana" });
  assert.equal(l.excesso, 30);
  assert.deepEqual(l.saidas, [{ id: "a", valor: 100 }]);
});

test("v734: validações — saídas, datas e saídas a mais", () => {
  const e = E("e", 50, "2026-11-10");
  assert.throws(() => DV.ligacao(e, [], []), /Pique/);
  assert.throws(() => DV.ligacao(S("x", 1, "2026-11-01"), [S("a", 1, "2026-11-01")], []), /Só uma entrada/);
  assert.throws(() => DV.ligacao(e, [S("a", 100, "2026-11-20")], []), /posterior/);
  assert.throws(() => DV.ligacao(e, [S("a", 100, "2026-11-01"), S("b", 100, "2026-11-02")], []), /não chega a todas/);
  const l = DV.ligacao(e, [S("a", 100, "2026-11-01")], []);
  assert.equal(l.falta, 50);
  assert.equal(l.excesso, 0);
});
