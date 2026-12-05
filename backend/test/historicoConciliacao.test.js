const test = require("node:test");
const assert = require("node:assert/strict");
const H = require("../src/services/finance/historicoConciliacao");

test("v740: cada registo diz quem, quando, o quê, a ligação e o valor (positivo)", () => {
  const e = H.entrada({ a: "Conciliado", t: "  Pedido   RP26-0012 · Fornecedor A ", v: -150000.456, por: "Ana", d: "2026-12-05T10:00:00Z" });
  assert.deepEqual(e, { d: "2026-12-05T10:00:00.000Z", por: "Ana", a: "Conciliado", t: "Pedido RP26-0012 · Fornecedor A", v: 150000.46 });
  assert.throws(() => H.entrada({ a: "Apagado" }));
  assert.equal(H.entrada({ a: "Desconciliado", t: "x".repeat(300) }).t.length, 160);
});

test("v740: o histórico guarda os 40 mais recentes e não repete o mesmo registo", () => {
  let L = [];
  for (let i = 0; i < 45; i++) L = H.juntar(L, H.entrada({ a: "Conciliado", t: `n${i}`, d: new Date(Date.UTC(2026, 0, 1, 0, i)) }));
  assert.equal(L.length, 40);
  assert.equal(L[0].t, "n5");
  assert.equal(L[39].t, "n44");
  const e = L[39];
  assert.equal(H.juntar(L, e).length, 40);
  assert.equal(H.juntar(null, e).length, 1);
});

test("v740: registar junta ao que o movimento já tem e não rebenta se o movimento não existir", async () => {
  const guardado = { m1: { reconciliationLog: [H.entrada({ a: "Conciliado", t: "antigo", d: "2026-11-01T00:00:00Z" })] } };
  const db = {
    bankMovement: {
      findUnique: async ({ where }) => guardado[where.id] || null,
      update: async ({ where, data }) => {
        guardado[where.id] = { ...guardado[where.id], ...data };
      },
    },
  };
  await H.registar(db, "m1", { a: "Desconciliado", t: "Pedido RP1", por: "Rui" });
  assert.deepEqual(guardado.m1.reconciliationLog.map((x) => x.a), ["Conciliado", "Desconciliado"]);
  await H.registar(db, "nao-existe", { a: "Conciliado" });
  await H.registar(db, null, { a: "Conciliado" });
});
