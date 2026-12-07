const test = require("node:test");
const assert = require("node:assert/strict");
const MP = require("../src/services/compras/mapaPonderado");

const needs = [
  {
    id: "n1",
    description: "CABO",
    unit: "M",
    quantity: 100,
    quotes: [
      { id: "a1", supplierId: "A", supplierName: "Alfa", unitPrice: 1000, creditDays: 0, deliveryDays: 2, channel: "email" },
      { id: "b1", supplierId: "B", supplierName: "Beta", unitPrice: 1100, creditDays: 60, deliveryDays: 10, channel: "telefone", written: false },
    ],
  },
  { id: "n2", description: "LIGADOR", unit: "UN", quantity: 10, quotes: [{ id: "b2", supplierId: "B", supplierName: "Beta", unitPrice: 500, creditDays: 60, deliveryDays: 10 }] },
];

test("C2: pontuação ponderada e recomendado (Normal vs Urgente)", () => {
  const M = MP.mapa(needs, null, false);
  const l = M.linhas[0];
  assert.equal(l.propostas.length, 2);
  assert.equal(l.recomendada, "a1", "Alfa: mais barato e mais rápido");
  assert.equal(l.propostas[0].total, 100000);
  assert.ok(l.propostas[1].efetivo < 1100, "o crédito desconta no preço efetivo");
  assert.equal(M.fornecedores.length, 2);
  const U = MP.mapa(needs, null, true);
  assert.deepEqual(U.pesos, { preco: 25, prazo: 50, cred: 10, qual: 15 });
});

test("C2: passos de aprovação pelo escalão (validação sempre; Direção só acima)", () => {
  assert.deepEqual(MP.passos(100000), ["comp", "val"]);
  assert.deepEqual(MP.passos(1000000), ["comp", "val"]);
  assert.deepEqual(MP.passos(2000000), ["comp", "val", "dir"]);
  assert.equal(MP.proximo(2000000, { comp: {} }), "val");
  assert.equal(MP.proximo(100000, { comp: {}, val: {} }), null);
});

test("C2: escolha — justificação quando não é o recomendado e abaixo do mínimo de cotações", () => {
  const M = MP.mapa(needs, null, false);
  assert.throws(() => MP.escolher(M, { adj: {} }), /pelo menos um artigo/);
  assert.throws(() => MP.escolher(M, { adj: { n1: "b1" } }), /não é o recomendado/);
  const e = MP.escolher(M, { adj: { n1: "a1", n2: "b2" } });
  assert.equal(e.grupos.length, 2);
  assert.equal(e.total, 105000);
  assert.equal(e.escalao, 1);
  assert.equal(e.justMin, null, "2 cotações ≥ mínimo 1");
});

test("C2: abaixo do mínimo pede justificação; telefone sem confirmação escrita acima do 1.º escalão bloqueia", () => {
  const big = [{ id: "n9", description: "TRANSFORMADOR", quantity: 1, quotes: [{ id: "x", supplierId: "X", supplierName: "Xis", unitPrice: 2000000, channel: "telefone", written: false }] }];
  const M = MP.mapa(big, null, false);
  assert.throws(() => MP.escolher(M, { adj: { n9: "x" } }), /3 cotações e há 1/);
  assert.throws(() => MP.escolher(M, { adj: { n9: "x" }, justMin: "fornecedor único" }), /telefone sem confirmação escrita/);
  big[0].quotes[0].written = true;
  const e = MP.escolher(MP.mapa(big, null, false), { adj: { n9: "x" }, justMin: "fornecedor único" });
  assert.equal(e.escalao, 3);
  assert.equal(e.justMin, "fornecedor único");
});

test("C2: números das notas de encomenda", () => {
  assert.deepEqual(MP.proximaNE([], "2026", 2), ["NE-2026-0001", "NE-2026-0002"]);
  assert.deepEqual(MP.proximaNE(["NE-2026-0004", "NE-2025-0009"], "2026"), ["NE-2026-0005"]);
});
