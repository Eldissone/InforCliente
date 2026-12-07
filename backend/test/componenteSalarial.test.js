const test = require("node:test");
const assert = require("node:assert/strict");
const CS = require("../src/services/finance/componenteSalarial");

test("Componente salarial: proposta pela descrição do banco", () => {
  assert.equal(CS.proporComponente("TRF SALARIOS NOV 2026"), "Salário");
  assert.equal(CS.proporComponente("PAG SUBSIDIO DE FERIAS FUNC"), "Subsídio de Férias");
  assert.equal(CS.proporComponente("Sub. Fér. Julho"), "Subsídio de Férias");
  assert.equal(CS.proporComponente("SUBS NATAL 2026"), "Subsídio de Natal");
  assert.equal(CS.proporComponente("13º MES"), "Subsídio de Natal");
  assert.equal(CS.proporComponente("SALARIOS EM ATRASO OUT"), "Salários em Atraso");
  assert.equal(CS.proporComponente(null), "Salário");
});

test("Componente salarial: só nos pedidos de salários; a escolha válida prevalece", () => {
  assert.equal(CS.ePedidoSalario({ requestType: "PESSOAL", typeData: { sub: "Salário" } }), true);
  assert.equal(CS.ePedidoSalario({ requestType: "PESSOAL", typeData: {} }), true);
  assert.equal(CS.ePedidoSalario({ requestType: "PESSOAL", typeData: { sub: "Adiantamento" } }), false);
  assert.equal(CS.ePedidoSalario({ requestType: "PESSOAL", typeData: { sub: "SUBCONTRATADOS" } }), false);
  assert.equal(CS.ePedidoSalario({ requestType: "SEDE" }), false);
  assert.equal(CS.componenteFinal("Subsídio de Natal", "SALARIOS"), "Subsídio de Natal");
  assert.equal(CS.componenteFinal("Bónus", "SUB FERIAS"), "Subsídio de Férias");
  assert.equal(CS.componenteFinal("", "SALARIOS"), "Salário");
});
