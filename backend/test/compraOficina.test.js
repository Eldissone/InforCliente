const test = require("node:test");
const assert = require("node:assert/strict");
const CO = require("../src/services/fleet/compraOficina");

const TODOS = { oficina: true, frota: true, compras: true };
const passo = (wo, acao, dados, extra = {}) => CO.aplicar(wo, acao, dados, { por: "X", papel: TODOS, agora: "2026-12-07T10:00:00Z", ...extra }).wo;

test("Compra da OT: o circuito inteiro até «A conciliar» e conciliado", () => {
  let wo = { chat: [] };
  assert.equal(CO.fase(wo), null);
  wo = passo(wo, "diag", { av: "Embraiagem gasta", pec: [{ desc: "KIT EMBRAIAGEM", ref: "K-1", q: "1" }, { desc: "" }], tec: "2", hT: "3", ch: "5000" });
  assert.deepEqual(CO.fase(wo), ["Diagnóstico em curso", "neu"]);
  assert.equal(wo.diag.pec.length, 1);
  wo = passo(wo, "envDiag", {});
  assert.equal(CO.dgTot(wo.diag), 30000);
  assert.equal(CO.fase(wo)[0], "Diagnóstico enviado — pedir cotação");
  wo = passo(wo, "pedeCot");
  assert.equal(wo.cot.lin[0].desc, "KIT EMBRAIAGEM — K-1");
  assert.throws(() => passo(wo, "envCot", {}), /fornecedor e o preço/);
  wo = passo(wo, "envCot", { lin: [{ desc: "KIT EMBRAIAGEM — K-1", q: "1", forn: "AUTO PEÇAS", pu: "120000" }] });
  assert.equal(CO.cotTot(wo.cot), 120000);
  assert.equal(CO.fase(wo)[0], "Cotação recebida — validar");
  assert.throws(() => passo(wo, "valOf"), /Primeiro valida o gestor/);
  wo = passo(wo, "valFr");
  assert.equal(CO.fase(wo)[0], "À espera da validação da oficina");
  wo = passo(wo, "valOf");
  assert.equal(CO.fase(wo)[0], "Validado — gerar requisição");
  assert.deepEqual(CO.linhasRequisicao(wo)[0], { name: "KIT EMBRAIAGEM — K-1", quantity: 1, unitPrice: 120000, unit: "UN", vatPercent: 0, lineSupplierName: "AUTO PEÇAS" });
  wo = passo(wo, "ligar", { purchaseOrderId: "po1", number: "REQ-1" });
  assert.equal(CO.fase(wo, { validado: false })[0], "Requisição de compra feita");
  assert.equal(CO.aConciliar(wo, { validado: false }), false);
  assert.equal(CO.aConciliar(wo, { validado: true }), true);
  assert.throws(() => passo(wo, "conc", {}, { pedido: { id: "po1", validado: false, pago: 0 } }), /pago com a fatura/);
  const R = CO.aplicar(wo, "conc", {}, { por: "X", papel: TODOS, pedido: { id: "po1", number: "REQ-1", validado: true, pago: 125000 } });
  assert.deepEqual(CO.fase(R.wo), ["Conciliado", "good"]);
  assert.deepEqual(R.custos, { partsCost: 125000, laborCost: 30000 });
  assert.match(R.wo.chat.at(-1).t, /Conciliado com o pagamento REQ-1/);
  assert.throws(() => passo(R.wo, "desligar"), /Desfaça primeiro/);
});

test("Compra da OT: papéis, devolver às compras e corrigir o diagnóstico", () => {
  const so = (k) => ({ [k]: true });
  assert.throws(() => CO.aplicar({}, "diag", { av: "x" }, { papel: so("frota") }), /oficina/);
  let wo = CO.aplicar({}, "envDiag", { av: "Travões", pec: [{ desc: "PASTILHAS" }], tec: 1, hT: 2 }, { papel: so("oficina") }).wo;
  wo = CO.aplicar(wo, "reabrir", {}, { papel: so("oficina") }).wo;
  assert.equal(wo.diag.env, undefined);
  wo = CO.aplicar(wo, "envDiag", {}, { papel: so("oficina") }).wo;
  assert.throws(() => CO.aplicar(wo, "pedeCot", {}, { papel: so("oficina") }), /gestor da frota/);
  wo = CO.aplicar(wo, "pedeCot", {}, { papel: so("frota") }).wo;
  assert.throws(() => CO.aplicar(wo, "reabrir", {}, { papel: so("oficina") }), /já foi pedida/);
  assert.throws(() => CO.aplicar(wo, "envCot", { lin: [{ desc: "P", forn: "F", pu: 1 }] }, { papel: so("frota") }), /Compras/);
  wo = CO.aplicar(wo, "envCot", { lin: [{ desc: "PASTILHAS", q: 2, forn: "F", pu: 5000 }] }, { papel: so("compras") }).wo;
  wo = CO.aplicar(wo, "valFr", {}, { papel: so("frota") }).wo;
  assert.throws(() => CO.aplicar(wo, "devCot", {}, { papel: so("frota") }), /rever/);
  wo = CO.aplicar(wo, "devCot", { motivo: "Outro fornecedor" }, { papel: so("frota") }).wo;
  assert.equal(CO.fase(wo)[0], "Cotação pedida às compras");
  assert.deepEqual(wo.val, {});
});
