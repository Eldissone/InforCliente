const test = require("node:test");
const assert = require("node:assert/strict");
const IM = require("../src/services/finance/imobilizado");

const bem = (o = {}) => ({ value: 120000, usefulLifeYears: 1, acquisitionDate: "2026-01-15", status: "EM_USO", additions: [], ...o });

test("Imobilizado: quotas constantes mês a mês; o mês de início conta", () => {
  const a = IM.amortizacao(bem(), "2026-01-31");
  assert.equal(a.acum, 10000);
  assert.equal(a.mensal, 10000);
  assert.equal(IM.amortizacao(bem(), "2026-06-30").acum, 60000);
  assert.equal(IM.amortizacao(bem(), "2027-05-01").vlc, 0, "totalmente amortizado ao fim de 12 meses");
  assert.equal(IM.amortizacao(bem(), "2026-03-01").fim, "2026-12");
});

test("Imobilizado: entrada em funcionamento manda sobre a data de aquisição", () => {
  assert.equal(IM.amortizacao(bem({ inServiceDate: "2026-04-01" }), "2026-03-31").acum, 0);
  assert.equal(IM.amortizacao(bem({ inServiceDate: "2026-04-01" }), "2026-04-30").acum, 10000);
});

test("Imobilizado: a melhoria amortiza-se no tempo de vida que resta", () => {
  const b = bem({ additions: [{ d: "2026-07-01", valor: 6000 }] });
  // 6 meses restantes (jul–dez) → 1 000 por mês
  assert.equal(IM.amortizacao(b, "2026-07-31").mensal, 11000);
  assert.equal(IM.amortizacao(b, "2026-12-31").acum, 126000);
});

test("Imobilizado: vendido pára na data de saída e calcula a mais-valia", () => {
  const b = bem({ status: "VENDIDO", exitDate: "2026-03-31", saleValue: 100000 });
  assert.equal(IM.amortizacao(b, "2026-12-31").acum, 30000);
  assert.deepEqual(IM.saida(b), { tipo: "venda", vlc: 90000, resultado: 10000 });
  assert.equal(IM.saida(bem({ status: "ABATIDO", exitDate: "2026-03-31" })).resultado, -90000);
});

test("Imobilizado: amortização entre datas e mapa anual por classe", () => {
  const b = bem({ assetClass: "EQUIPAMENTO INFORMÁTICO", usefulLifeYears: 2, value: 240000 });
  assert.equal(IM.amortizacaoEntre(b, "2026-03-01", "2026-03-31"), 10000);
  const M = IM.mapaAnual([b], 2026);
  assert.equal(M.linhas[0].ano, 120000);
  assert.equal(M.total.vlc, 120000);
  const P = IM.plano(b);
  assert.deepEqual(P.map((y) => y.ano), ["2026", "2027"]);
  assert.equal(P[1].vlc, 0);
});

test("Imobilizado: código IM-NNNN e configuração limpa", () => {
  assert.equal(IM.proximoCodigo(["IM-0003", "IM-0010"]), "IM-0011");
  const c = IM.limparCfg({ minimo: "50000", classes: [{ nome: " viaturas ", g: "X", anos: 0 }] });
  assert.deepEqual(c, { minimo: 50000, classes: [{ nome: "VIATURAS", g: "C", anos: 1 }] });
});
