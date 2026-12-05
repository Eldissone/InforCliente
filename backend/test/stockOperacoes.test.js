const test = require("node:test");
const assert = require("node:assert/strict");
const OP = require("../src/services/stock/operacoes");

test("entrada e inventário inicial: ao custo de compra", () => {
  const P = OP.planear({ tipo: "ENTRADA", armazemId: "a", inicial: true, linhas: [{ produtoId: "p", quantidade: 10, custo: 50 }] });
  assert.deepEqual(P, [{ warehouseId: "a", productId: "p", type: "ENTRY", quantity: 10, unitCost: 50, notes: "Inventário inicial", reference: "Inventário inicial" }]);
  assert.throws(() => OP.planear({ tipo: "ENTRADA", linhas: [{ produtoId: "p", quantidade: 1 }] }), /armazém de entrada/);
  assert.throws(() => OP.planear({ tipo: "ENTRADA", armazemId: "a", linhas: [{ produtoId: "p", quantidade: 0 }] }), /quantidade/);
});

test("transferência: sai de um, entra no outro (não é custo)", () => {
  const P = OP.planear({ tipo: "TRANSFERENCIA", armazemId: "a", destinoId: "b", linhas: [{ produtoId: "p", quantidade: 3 }] });
  assert.deepEqual(P.map((x) => [x.warehouseId, x.type, x.quantity]), [["a", "TRANSFER_OUT", 3], ["b", "TRANSFER_IN", 3]]);
  assert.throws(() => OP.planear({ tipo: "TRANSFERENCIA", armazemId: "a", destinoId: "a", linhas: [{ produtoId: "p", quantidade: 1 }] }), /outro/);
});

test("saída / consumo: o custo nasce aqui — na obra, na viatura ou na sede", () => {
  const P = OP.planear({ tipo: "SAIDA", armazemId: "a", destino: "OBRA", obraId: "o1", linhas: [{ produtoId: "p", quantidade: 2 }] });
  assert.equal(P[0].type, "EXIT");
  assert.equal(P[0].projectId, "o1");
  assert.match(OP.planear({ tipo: "SAIDA", armazemId: "a", destino: "VIATURA", viatura: "LD-1", linhas: [{ produtoId: "p", quantidade: 1 }] })[0].notes, /viatura LD-1/);
  assert.throws(() => OP.planear({ tipo: "SAIDA", armazemId: "a", destino: "OBRA", linhas: [{ produtoId: "p", quantidade: 1 }] }), /obra/);
  assert.throws(() => OP.planear({ tipo: "SAIDA", armazemId: "a", linhas: [{ produtoId: "p", quantidade: 1 }] }), /obra, viatura ou sede/);
});

test("inventário por contagem: só a diferença, como acerto", () => {
  const atual = new Map([["p", 10], ["q", 4], ["r", 7]]);
  const P = OP.planear({ tipo: "INVENTARIO", armazemId: "a", linhas: [{ produtoId: "p", contado: 8 }, { produtoId: "q", contado: 4 }, { produtoId: "r", contado: 9 }, { produtoId: "s", contado: "" }] }, { atual });
  assert.deepEqual(P.map((x) => [x.productId, x.type, x.quantity]), [["p", "ADJUSTMENT", -2], ["r", "ADJUSTMENT", 2]]);
  assert.throws(() => OP.planear({ tipo: "INVENTARIO", armazemId: "a", linhas: [{ produtoId: "p", contado: -1 }] }, { atual }), /negativa/);
});
