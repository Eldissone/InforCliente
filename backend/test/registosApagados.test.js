const test = require("node:test");
const assert = require("node:assert/strict");
const { descreverCaminho, juntarApagados } = require("../src/services/finance/registosApagados");

test("RG10: o caminho diz o que foi apagado", () => {
  assert.equal(descreverCaminho("/purchase-orders/abc/attachments/x1").tipo, "Anexo de pedido de pagamento");
  assert.equal(descreverCaminho("/finance/bank-movements/m1").tipo, "Movimento bancário");
  assert.equal(descreverCaminho("/clients/c1?x=1").financeiro, false, "clientes não são do Financeiro");
  assert.equal(descreverCaminho("/finance/despesas-sc/d1").tipo, "Despesa sem comprovante");
  assert.equal(descreverCaminho("/qualquer/coisa").tipo, "Registo");
});

test("RG10: junta pedidos eliminados e o registo, sem repetir o pedido e sem o corpo", () => {
  const L = juntarApagados({
    pedidos: [{ id: "p1", number: "RP-1", supplierName: "X", totalValue: "100", currency: "AOA", deletedAt: "2026-12-01T10:00:00Z", deletedReason: "duplicado", history: [{ action: "ELIMINADO", userName: "Ana" }] }],
    logs: [
      { id: "l1", createdAt: "2026-12-02T10:00:00Z", userId: "u1", userName: "Rui", details: { path: "/purchase-orders/p1", body: { senha: "x" } } },
      { id: "l2", createdAt: "2026-12-03T10:00:00Z", userId: null, userName: null, details: { path: "/finance/bank-movements/m9" } },
    ],
  });
  assert.equal(L.length, 2, "o DELETE do próprio pedido não aparece duas vezes");
  assert.equal(L[0].tipo, "Movimento bancário");
  assert.equal(L[0].origem, "sistema");
  assert.equal(L[1].motivo, "duplicado");
  assert.equal(L[1].pessoa, "Ana");
  assert.ok(!JSON.stringify(L).includes("senha"), "o corpo do pedido HTTP não sai");
});

test("RG10: só os registos do Financeiro (stock, frota, RH e utilizadores ficam de fora)", () => {
  const L = juntarApagados({
    logs: [
      { id: "1", createdAt: "2026-12-01", userName: "A", details: { path: "/stock/movements/x" } },
      { id: "2", createdAt: "2026-12-01", userName: "A", details: { path: "/users/u1" } },
      { id: "3", createdAt: "2026-12-01", userName: "A", details: { path: "/extra-requests/e1" } },
    ],
  });
  assert.deepEqual(L.map((x) => x.tipo), ["Pedido extra"]);
});
