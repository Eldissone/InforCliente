const test = require("node:test");
const assert = require("node:assert/strict");
const E = require("../src/services/finance/encontroContas");

const clients = [{ id: "c1", name: "Cora Angola, Lda" }, { id: "c2", name: "Mitrelli SA" }, { id: "c3", name: "Só Cliente" }];
const suppliers = [
  { id: "s1", name: "CORA ANGOLA", nif: "500", clientId: null }, // pelo nome
  { id: "s2", name: "Mitrelli Group", nif: "600", clientId: "c2" }, // pela ligação
  { id: "s3", name: "Só Fornecedor", clientId: null },
];
const invoices = [
  { id: "i1", clientId: "c1", netAmount: 1000, receivedAmount: 200, creditedAmount: 0, carInsuranceAmount: 50 },
  { id: "i2", clientId: "c2", netAmount: 500, receivedAmount: 500, carInsuranceAmount: 0 },
];
const orders = [
  { id: "o1", supplierId: "s1", falta: 300 },
  { id: "o2", supplierId: "s2", falta: 100 },
  { id: "o3", supplierId: "s3", falta: 999 },
];

test("chaveNome ignora acentos, Lda/SA e pontuação", () => {
  assert.equal(E.chaveNome("Cora Angola, Lda."), "cora angola");
  assert.equal(E.chaveNome("CORA ANGOLA"), "cora angola");
});

test("entidades: só quem é cliente e fornecedor; seguro já usado desconta", () => {
  const encontros = [{ k: "s1", L: [{ tipo: "SEG", id: "i1", valor: 20 }] }];
  const L = E.entidades({ suppliers, clients, invoices, orders, encontros });
  assert.deepEqual(L.map((x) => x.k), ["s1", "s2"]);
  const cora = L[0];
  assert.deepEqual([cora.dc, cora.sg, cora.df, cora.saldo, cora.n], [800, 30, 300, 500, 1]);
  assert.equal(L[1].dc, 0);
});

test("proximoNumero por ano", () => {
  assert.equal(E.proximoNumero([{ num: "EC-2026-0003" }, { num: "EC-2025-0009" }], "2026"), "EC-2026-0004");
  assert.equal(E.proximoNumero([], "2027"), "EC-2027-0001");
});

test("repartir: seguro primeiro, limite pelo menor dos lados", () => {
  const L = [{ tipo: "FT", id: "i1", ref: "FT 1", max: 800 }, { tipo: "SEG", id: "i1", ref: "FT 1", max: 50 }];
  const R = [{ id: "o1", num: "RP-1", max: 300 }];
  assert.match(E.repartir(L, R, 400).erro, /maior do que/);
  assert.match(E.repartir([], R, 10).erro, /cada lado/);
  assert.match(E.repartir(L, R, 0).erro, /valor/);
  const r = E.repartir(L, R, 300);
  assert.deepEqual(r.L, [{ tipo: "SEG", id: "i1", ref: "FT 1", valor: 50 }, { tipo: "FT", id: "i1", ref: "FT 1", valor: 250 }]);
  assert.deepEqual(r.R, [{ id: "o1", num: "RP-1", valor: 300 }]);
});
