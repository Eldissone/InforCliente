const test = require("node:test");
const assert = require("node:assert/strict");
const D = require("../src/services/finance/despesasSemComprovante");

test("DSC: número DSC-AAAA-NNNN por ano", () => {
  assert.equal(D.proximoNumero([], "2026-12-05"), "DSC-2026-0001");
  assert.equal(D.proximoNumero(["DSC-2026-0007", "DSC-2025-0099"], "2026-01-02"), "DSC-2026-0008");
  assert.equal(D.proximoNumero(["DSC-2025-0099"], "2026-01-02"), "DSC-2026-0001");
});

test("DSC: estado da despesa como no protótipo", () => {
  assert.equal(D.estadoDespesa({ lines: [{ purchaseOrderItemId: "i1" }] }), "ok");
  assert.equal(D.estadoDespesa({ lines: [{ purchaseOrderItemId: "i1" }, { link: "novo" }] }), "novo");
  assert.equal(D.estadoDespesa({ lines: [{ link: "novo" }, { link: "pedido" }] }), "falta");
  assert.equal(D.estadoDespesa({ lines: [] }), "falta");
});

test("DSC: validação diz o que falta", () => {
  const r = D.validar({ date: "2026-12-05", responsible: "", lines: [{ description: "TOMATE", qty: 2, unitPrice: 750 }] });
  assert.ok(r.erros.includes("quem fez a despesa"));
  assert.ok(r.erros.some((e) => /a que pedido corresponde/.test(e)));
  const ok = D.validar({ date: "2026-12-05", responsible: "Ana", lines: [{ description: "TOMATE", qty: 2, unitPrice: 750, link: "novo" }] });
  assert.deepEqual(ok.erros, []);
  assert.equal(D.totalDespesa(ok.lines), 1500);
});

test("DSC: a mesma linha de pedido não pode estar duas vezes", () => {
  const r = D.validar({ date: "2026-12-05", responsible: "Ana", lines: [{ description: "A", unitPrice: 1, purchaseOrderItemId: "x" }, { description: "B", unitPrice: 1, purchaseOrderItemId: "x" }] });
  assert.ok(r.erros.some((e) => /duas linhas/.test(e)));
});

test("DSC: ao gravar, solta as linhas que saíram e liga as novas ou alteradas", () => {
  const antes = [{ purchaseOrderItemId: "a", qty: 1, unitPrice: 10 }, { purchaseOrderItemId: "b", qty: 1, unitPrice: 5 }];
  const depois = [{ purchaseOrderItemId: "a", qty: 1, unitPrice: 12 }, { purchaseOrderItemId: "c", qty: 1, unitPrice: 3 }];
  const r = D.diferencas(antes, depois);
  assert.deepEqual(r.soltar, ["b"]);
  assert.deepEqual(r.ligar.map((l) => l.purchaseOrderItemId).sort(), ["a", "c"]);
});

test("DSC v705: estado da conciliação pelos pedidos ligados", () => {
  const C = new Set(["p1"]);
  assert.equal(D.estadoConciliacao([], C).k, "na");
  assert.equal(D.estadoConciliacao([{ purchaseOrderId: "p1" }, { purchaseOrderId: "p1" }], C).k, "ok");
  assert.deepEqual(D.estadoConciliacao([{ purchaseOrderId: "p1" }, { purchaseOrderId: "p2" }], C), { k: "parc", n: 1, de: 2 });
  assert.equal(D.estadoConciliacao([{ purchaseOrderId: "p3" }], C).k, "por");
});
