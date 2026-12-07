const test = require("node:test");
const assert = require("node:assert/strict");
const { regraObraDaFatura } = require("../src/services/finance/faturaArea");

test("v747: Projeto de Eletrificação (ou sem área) precisa da obra", () => {
  assert.equal(regraObraDaFatura({ businessArea: "PROJ", projectId: "p1" }), null);
  assert.equal(regraObraDaFatura({ projectId: "p1" }), null);
  assert.equal(regraObraDaFatura({ businessArea: "PROJ" }).error, "OBRA_OBRIGATORIA");
  assert.equal(regraObraDaFatura({}).error, "OBRA_OBRIGATORIA");
});

test("v747: Manutenção, Venda e Outros — sem obra, com cliente e sempre Fatura Única", () => {
  for (const a of ["MANUT", "VENDA", "OUT"]) {
    assert.equal(regraObraDaFatura({ businessArea: a, clientId: "c1" }), null, a);
    assert.equal(regraObraDaFatura({ businessArea: a, clientId: "c1", invoiceType: "FU" }), null, a);
    assert.equal(regraObraDaFatura({ businessArea: a, clientId: "c1", projectId: "p1" }).error, "SEM_OBRA", a);
    assert.equal(regraObraDaFatura({ businessArea: a }).error, "CLIENTE_OBRIGATORIO", a);
    assert.equal(regraObraDaFatura({ businessArea: a, clientId: "c1", invoiceType: "AM" }).error, "SO_FATURA_UNICA", a);
    assert.equal(regraObraDaFatura({ businessArea: a, clientId: "c1", measurementId: "m1" }).error, "SO_FATURA_UNICA", a);
  }
});
