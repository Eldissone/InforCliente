const test = require("node:test");
const assert = require("node:assert/strict");
const CP = require("../src/services/fleet/combustivelPagamentos");

const ped = (o = {}) => ({ id: "p1", number: "REQ-1", status: "CONCLUIDO", requestType: "FROTA", totalValue: 100000, typeData: { viatura: "LD-12-34-AB", natureza: "Combustível" }, items: [], pagamentos: [{ paidAt: "2026-11-10", amount: 100000 }], temFatura: true, createdAt: "2026-11-01", ...o });

test("Combustível: identifica os pedidos e as viaturas", () => {
  assert.equal(CP.eCombustivel(ped()), true);
  assert.equal(CP.eCombustivel(ped({ typeData: { viatura: "X", natureza: "Outros Custos" }, items: [{ name: "GASÓLEO — LD-12-34-AB" }] })), true);
  assert.equal(CP.eCombustivel(ped({ typeData: { natureza: "Seguro" } })), false);
  assert.equal(CP.eCombustivel(ped({ requestType: "SEDE" })), false);
  assert.deepEqual(CP.viaturasDoPedido(ped({ typeData: { viaturas: [{ viatura: "ld 12 34 ab" }, { viatura: "LX-1" }] } })), ["LD1234AB", "LX1"]);
});

test("Combustível: estados provisório / pronto a conciliar / definitivo e candidatos", () => {
  const V = [{ id: "v", plate: "LD-12-34-AB" }];
  const semFat = CP.resumoPedido(ped({ id: "p2", number: "REQ-2", temFatura: false, pagamentos: [] }));
  const ok = CP.resumoPedido(ped());
  const a = { id: "a", vehicleId: "v", date: "2026-11-12", amount: 60000 };
  let Q = CP.quadro({ abastecimentos: [a], viaturas: V, pedidos: [semFat] });
  assert.equal(Q.pendentes[0].estado, "PROV");
  Q = CP.quadro({ abastecimentos: [a], viaturas: V, pedidos: [semFat, ok] });
  assert.equal(Q.pendentes[0].estado, "RDY");
  assert.equal(Q.pendentes[0].candidatos[0].id, "p1", "o que chega e está mais perto vem primeiro");
  // ligado a um pedido por validar: provisório, e vem primeiro
  Q = CP.quadro({ abastecimentos: [{ ...a, purchaseOrderId: "p2" }], viaturas: V, pedidos: [ok, semFat] });
  assert.equal(Q.pendentes[0].estado, "PROV");
  assert.equal(Q.pendentes[0].candidatos[0].id, "p2");
  // conciliado: sai dos pendentes; o pedido fica com 40 000 por conciliar
  const c = CP.conciliar(a, "p1", CP.candidatos(a, "LD-12-34-AB", [ok], new Map()), "Ana");
  assert.equal(c.valor, 60000);
  Q = CP.quadro({ abastecimentos: [{ ...a, conciliation: c }], viaturas: V, pedidos: [ok] });
  assert.equal(Q.pendentes.length, 0);
  assert.equal(Q.semRegisto[0].porConciliar, 40000);
  assert.deepEqual(Q.semRegisto[0].vehicleIds, ["v"]);
});

test("Combustível: fora dos 45 dias ou de outra viatura não é candidato; conciliar recusa", () => {
  const p = CP.resumoPedido(ped());
  const longe = { id: "b", vehicleId: "v", date: "2027-02-01", amount: 1000 };
  assert.equal(CP.candidatos(longe, "LD-12-34-AB", [p], new Map()).length, 0);
  assert.equal(CP.candidatos({ ...longe, date: "2026-11-11" }, "OUTRA", [p], new Map()).length, 0);
  assert.throws(() => CP.conciliar(longe, "p1", [], "x"), /não é um pagamento/);
  const c = CP.conciliar({ amount: 150000 }, "p1", CP.candidatos({ date: "2026-11-10", amount: 150000 }, "LD-12-34-AB", [p], new Map()), "x");
  assert.equal(c.valor, 100000);
  assert.equal(c.excede, true);
});
