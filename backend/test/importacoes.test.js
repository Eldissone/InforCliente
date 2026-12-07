const test = require("node:test");
const assert = require("node:assert/strict");
const I = require("../src/services/finance/importacoes");

test("Importações: pago, documentado e por regularizar com registos manuais e pedidos", () => {
  const proc = {
    lines: [
      { k: "PAG", valor: 1000 },
      { k: "DOC", valor: 600, est: "OK" },
      { k: "DOC", valor: 300, est: "FALTA" },
      { k: "DOC", valor: 50, est: "INV" },
    ],
  };
  const pedidos = [
    { total: 500, pago: 500, temFatura: true },
    { total: 200, pago: 0, temFatura: false },
  ];
  assert.deepEqual(I.totais(proc, pedidos), { pag: 1500, doc: 1100, porPagar: 200, saldo: 400, nPend: 2, pendV: 350 });
});

test("Importações: sem nada, tudo a zero", () => {
  assert.deepEqual(I.totais({}, []), { pag: 0, doc: 0, porPagar: 0, saldo: 0, nPend: 0, pendV: 0 });
});

test("Importações: registos manuais limpos (tipo, estado, quem pagou)", () => {
  const L = I.limparLinhas([
    { k: "PAG", valor: "100", pp: "X", est: "INV", data: "2026-12-05" },
    { k: "?", valor: 20, est: "FALTA" },
    { k: "DOC", valor: 0 },
  ]);
  assert.equal(L.length, 2);
  assert.deepEqual([L[0].k, L[0].pp, L[0].est, L[0].valor], ["PAG", "DESP", null, 100]);
  assert.deepEqual([L[1].k, L[1].est, L[1].data], ["DOC", "FALTA", null]);
});
