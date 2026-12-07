const test = require("node:test");
const assert = require("node:assert/strict");
const IR = require("../src/services/finance/ivaRegisto");

test("v736: taxas por omissão — 14, 7, 5 e isento", () => {
  assert.deepEqual(IR.registo(null).taxas.map((t) => t.pct), [14, 7, 5, 0]);
});

test("v736: só o Regime Geral liquida IVA por omissão; a decisão gravada prevalece", () => {
  assert.equal(IR.regimeLiquida(null, "Regime geral (14%)"), true);
  assert.equal(IR.regimeLiquida(null, "Regime simplificado"), false);
  assert.equal(IR.regimeLiquida(null, "Regime de exclusão"), false);
  assert.equal(IR.regimeLiquida(null, ""), true);
  assert.equal(IR.regimeLiquida({ regimes: { "Regime simplificado": true } }, "Regime simplificado"), true);
  assert.equal(IR.regimeLiquida({ regimes: { "Regime geral (14%)": false } }, "Regime geral (14%)"), false);
});

test("v736: sugestão de IVA não dedutível nas despesas de representação", () => {
  assert.equal(IR.sugestaoDedutivel("Deslocações", "Alojamento / Estadia"), "N");
  assert.equal(IR.sugestaoDedutivel("Pessoal", "Alimentação"), "N");
  assert.equal(IR.sugestaoDedutivel("Instalações", "Arrendamento de escritório"), "");
  assert.equal(IR.sugestaoDedutivel("Material", "Cabos"), "");
  assert.equal(IR.dedutivel({ dedSub: { 12: "N" } }, 12), "N");
  assert.equal(IR.dedutivel(null, 12), "S");
});

test("v736: taxas validam-se — percentagem, sem duplicadas ativas, em uso não se apagam", () => {
  assert.throws(() => IR.validarTaxas([{ desc: "x", pct: "" }]), /percentagem/);
  assert.throws(() => IR.validarTaxas([{ pct: 14 }, { pct: 14 }]), /duas taxas ativas com 14/);
  assert.equal(IR.validarTaxas([{ pct: 14 }, { pct: 14, ativo: false }]).length, 2);
  assert.throws(() => IR.alterar(null, { taxas: [{ id: "t14", pct: 14 }] }, "Ana", [7]), /em uso/);
  const n = IR.alterar(null, { taxas: [{ id: "t14", pct: 14, desc: "Taxa normal" }, { id: "t7", pct: 7, desc: "Taxa reduzida", ativo: false }] }, "Ana", [7]);
  assert.match(n.hist[0].t, /«Taxa reduzida» alterada.*apagada/);
});

test("v736: regimes e IVA dedutível ficam no histórico", () => {
  const n = IR.alterar(null, { regimes: { "Regime simplificado": true }, dedSub: { 5: "N", 6: "S" } }, "Rui");
  assert.equal(n.regimes["Regime simplificado"], true);
  assert.match(n.hist[0].t, /Regime simplificado.*liquida IVA.*1 subcategoria/);
  assert.throws(() => IR.alterar(null, { dedSub: { 5: "X" } }), /inválido/);
});
