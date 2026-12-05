const test = require("node:test");
const assert = require("node:assert/strict");
const { porAprovar, dispensarAprovacao } = require("../src/services/purchase/aprovacaoDispensada");

function txFalso() {
  const R = { aprov: [], upd: [] };
  return {
    R,
    purchaseApproval: { create: async ({ data }) => R.aprov.push(data) },
    purchaseOrder: { update: async (a) => R.upd.push(a) },
  };
}

test("v749: só os pedidos por aprovar (ou em cotação) precisam da aprovação dispensada", () => {
  assert.equal(porAprovar("PENDENTE_APROVACAO"), true);
  assert.equal(porAprovar("PENDENTE_REQUISICAO"), true);
  ["APROVADO", "EM_PAGAMENTO", "CONCLUIDO", "NAO_APROVADO", "CANCELADO", "RASCUNHO", undefined].forEach((s) => assert.equal(porAprovar(s), false, s));
});

test("v749: conciliar um pedido por aprovar aprova-o, com quem e porquê", async () => {
  const tx = txFalso();
  const o = { id: "p1", status: "PENDENTE_APROVACAO" };
  const st = await dispensarAprovacao(tx, o, { motivo: "banco", detalhe: "movimento de 2026-12-01", user: { sub: "u1", name: "Ana" } });
  assert.equal(st, "APROVADO");
  assert.equal(o.status, "APROVADO");
  assert.equal(tx.R.aprov.length, 1);
  assert.equal(tx.R.aprov[0].decision, "APROVADO");
  assert.equal(tx.R.aprov[0].approverName, "Ana");
  assert.match(tx.R.aprov[0].observations, /banco confirma o pagamento.*2026-12-01/);
  const h = tx.R.upd[0].data.history.create;
  assert.equal(h.action, "APROVACAO_DISPENSADA");
  assert.equal(h.fromStatus, "PENDENTE_APROVACAO");
  assert.equal(h.toStatus, "APROVADO");
});

test("v749: um pedido já aprovado não ganha outra aprovação", async () => {
  const tx = txFalso();
  const st = await dispensarAprovacao(tx, { id: "p2", status: "EM_PAGAMENTO" }, { motivo: "comprovativo" });
  assert.equal(st, "EM_PAGAMENTO");
  assert.equal(tx.R.aprov.length, 0);
  assert.equal(tx.R.upd.length, 0);
});
