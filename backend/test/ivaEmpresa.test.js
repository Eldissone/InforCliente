const test = require("node:test");
const assert = require("node:assert/strict");
const IE = require("../src/services/finance/ivaEmpresa");

test("v748: Dados da Empresa por omissão — Regime Geral · 14 %", () => {
  assert.deepEqual(IE.dadosEmpresa(null), { regime: "Regime Geral", iva: 14, hist: [] });
  assert.equal(IE.ivaDasFaturas(null), 14);
  assert.equal(IE.ivaDasFaturas({ regime: "Regime Geral", iva: 7 }), 7);
});

test("v748: fora do Regime Geral a empresa não liquida IVA nas faturas", () => {
  assert.equal(IE.ivaDasFaturas({ regime: "Regime Simplificado", iva: 14 }), 0);
  assert.equal(IE.ivaDasFaturas({ regime: "Regime de Exclusão", iva: 14 }), 0);
});

test("v748: alterar os Dados da Empresa valida e deixa histórico", () => {
  const n = IE.alterarDadosEmpresa({ regime: "Regime Geral", iva: 14 }, { regime: "Regime Simplificado", iva: 7 }, "Ana");
  assert.equal(n.regime, "Regime Simplificado");
  assert.equal(n.iva, 7);
  assert.equal(n.hist.length, 1);
  assert.match(n.hist[0].t, /Regime Geral · 14 % → Regime Simplificado · 7 %/);
  assert.equal(n.hist[0].por, "Ana");
  assert.throws(() => IE.alterarDadosEmpresa(null, { regime: "Outro", iva: 14 }), /Regime do IVA inválido/);
  assert.throws(() => IE.alterarDadosEmpresa(null, { regime: "Regime Geral", iva: 9 }), /Taxa de IVA inválida/);
});

test("v748: seguro, garantia e IVA cativo só se o cliente (ou a obra) os tiver", () => {
  const sem = IE.condicoesFatura({ area: "PROJ", cliente: {}, obra: {} });
  assert.deepEqual(sem, { retencao: true, ivaCativo: false, seguro: false, seguroPct: 0, garantia: false, garantiaPct: 0 });
  const cli = IE.condicoesFatura({ area: "PROJ", cliente: { ivaCativo: true, seguroConstrucao: true, seguroConstrucaoPct: 1, seguroGarantia: true, seguroGarantiaPct: 5 } });
  assert.equal(cli.ivaCativo, true);
  assert.equal(cli.seguro, true);
  assert.equal(cli.seguroPct, 1);
  assert.equal(cli.garantiaPct, 5);
  // a percentagem gravada na obra prevalece sobre a da ficha do cliente
  const ob = IE.condicoesFatura({ area: "MANUT", cliente: { seguroGarantia: true, seguroGarantiaPct: 5 }, obra: { billingGuaranteePercent: 10, billingVatCativo: true } });
  assert.equal(ob.garantiaPct, 10);
  assert.equal(ob.ivaCativo, true);
});

test("v748: Venda de Produtos leva só IVA — sem retenção, seguro nem garantia", () => {
  const v = IE.condicoesFatura({ area: "VENDA", cliente: { seguroConstrucao: true, seguroConstrucaoPct: 1, seguroGarantia: true, seguroGarantiaPct: 5 }, obra: { billingCarPercent: 2 } });
  assert.equal(v.retencao, false);
  assert.equal(v.seguro, false);
  assert.equal(v.garantia, false);
  assert.equal(v.seguroPct, 0);
});
