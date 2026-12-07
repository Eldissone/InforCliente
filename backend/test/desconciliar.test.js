const test = require("node:test");
const assert = require("node:assert/strict");
const DC = require("../src/services/finance/desconciliar");

const mov = { id: "m1", movementDate: "2026-11-12T00:00:00Z", amount: 100 };

test("v740: o pedido criado a partir do movimento é apagado", () => {
  const R = DC.planoDesfazer({ id: "p", number: "RP-1", typeData: { movimentoId: "m1" } }, mov);
  assert.equal(R.apagarPedido, true);
  assert.match(R.resumo[0], /criado a partir deste movimento/);
});

test("v740: o pagamento registado pela conciliação volta a ficar por pagar", () => {
  const o = { id: "p", number: "RP-2", typeData: {}, paymentPlan: { installments: [{ id: "i1", status: "PAGO", amount: 100, paidAt: "2026-11-12", notes: "Movimento bancário m1" }, { id: "i2", status: "PAGO", amount: 50, notes: "Movimento bancário m9" }] } };
  const R = DC.planoDesfazer(o, mov);
  assert.deepEqual(R.reabrir, ["i1"]);
  assert.deepEqual(R.desligar, []);
  assert.match(R.resumo[0], /100.00.*anulado/);
});

test("v740: o pagamento já registado antes (só ligado ao banco) fica — perde só a ligação", () => {
  const o = {
    id: "p",
    number: "RP-3",
    typeData: { pagamentos: [{ valor: 80, data: "2026-11-10" }] },
    paymentPlan: {
      installments: [
        { id: "a", status: "PAGO", amount: 70, paidAt: "2026-11-11", notes: "BFA C2 · Movimento bancário m1" },
        { id: "b", status: "PAGO", amount: 80, paidAt: "2026-11-10T12:00:00Z", notes: "Movimento bancário m1" },
      ],
    },
  };
  const R = DC.planoDesfazer(o, mov);
  assert.deepEqual(R.reabrir, []);
  assert.deepEqual(R.desligar, [{ id: "a", notes: "BFA C2" }, { id: "b", notes: null }]);
});

test("v740: a aprovação dispensada pelo banco é retirada e o pedido volta a por aprovar", () => {
  const o = {
    id: "p",
    number: "RP-4",
    typeData: {},
    approvals: [{ id: "ap1", decision: "APROVADO", observations: "Aprovação dispensada: o banco confirma o pagamento (conciliação bancária) — movimento de 2026-11-12 (100)" }],
    paymentPlan: { installments: [{ id: "i1", status: "PAGO", amount: 100, notes: "Movimento bancário m1" }] },
  };
  const R = DC.planoDesfazer(o, mov);
  assert.equal(R.retirarAprovacao, "ap1");
  assert.equal(DC.estadoDepois({ total: 100, pagoDepois: 0, retirouAprovacao: true, estadoAntes: "CONCLUIDO" }), "PENDENTE_APROVACAO");
});

test("v740: estado depois de desfazer", () => {
  assert.equal(DC.estadoDepois({ total: 100, pagoDepois: 100, estadoAntes: "CONCLUIDO" }), "CONCLUIDO");
  assert.equal(DC.estadoDepois({ total: 100, pagoDepois: 40, estadoAntes: "CONCLUIDO" }), "EM_PAGAMENTO");
  assert.equal(DC.estadoDepois({ total: 100, pagoDepois: 0, estadoAntes: "CONCLUIDO" }), "APROVADO");
  assert.equal(DC.estadoDepois({ total: 100, pagoDepois: 0, estadoAntes: "APROVADO" }), "APROVADO");
});
