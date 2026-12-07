const test = require("node:test");
const assert = require("node:assert/strict");
const A = require("../src/services/finance/aprovacoes");

const M = { ...A.MATRIZ_DEF, on: true };
const U = [
  { id: "f1", role: "financeiro", name: "Fin" },
  { id: "s1", role: "supervisor", name: "Sup 1" },
  { id: "s2", role: "supervisor", name: "Sup 2" },
  { id: "a1", role: "admin", name: "Admin" },
];

test("AU2: desligada ou tipo isento → sem circuito (aprovação de sempre)", () => {
  assert.deepEqual(A.passos(A.MATRIZ_DEF, { requestType: "SEDE", total: 10 }), []);
  assert.deepEqual(A.passos(M, { requestType: "IMPOSTOS", total: 10 }), []);
});

test("AU2: nível pelo valor (outra moeda → o último)", () => {
  assert.equal(A.nivel(M, 500000), 0);
  assert.equal(A.nivel(M, 500000.01), 1);
  assert.equal(A.nivel(M, 99999999), 2);
  assert.equal(A.nivel(M, 10, "USD"), 2);
});

test("AU1: o circuito avança passo a passo; «todos» espera por todos", () => {
  const S = A.passos(M, { requestType: "OBRA", total: 30000000 });
  assert.equal(S.length, 2);
  const dec = [];
  assert.equal(A.passoAtual(S, dec, U), 0);
  assert.equal(A.podeDecidir(S, dec, U[1], U), false, "supervisor ainda não");
  assert.equal(A.podeDecidir(S, dec, U[0], U), true);
  dec.push({ passo: 0, porId: "f1", dec: "APROVADO" });
  assert.equal(A.passoAtual(S, dec, U), 1);
  assert.equal(A.podeDecidir(S, dec, U[0], U), false, "financeiro já não");
  dec.push({ passo: 1, porId: "s1", dec: "APROVADO" });
  assert.equal(A.passoAtual(S, dec, U), 1, "falta o segundo supervisor");
  assert.equal(A.podeDecidir(S, dec, U[1], U), false, "o mesmo não decide duas vezes");
  dec.push({ passo: 1, porId: "s2", dec: "APROVADO" });
  assert.equal(A.passoAtual(S, dec, U), 2, "circuito completo");
});

test("AU1: o administrador decide em qualquer passo; passo por pessoa", () => {
  const S = [{ tipo: "user", ref: "s2", modo: "um" }];
  assert.equal(A.podeDecidir(S, [], U[3], U), true);
  assert.equal(A.podeDecidir(S, [], U[1], U), false);
  assert.equal(A.podeDecidir(S, [], U[2], U), true);
  assert.equal(A.rotuloPasso(S[0], U), "Sup 2");
});

test("AU2: matriz limpa — ordenada, último nível sem limite, isentos válidos", () => {
  const m = A.limparMatriz({ on: 1, niveis: [{ ate: 900, steps: [{ ref: "supervisor" }] }, { ate: 100, steps: [{ ref: "financeiro", modo: "todos" }] }, { ate: 5, steps: [] }], isentos: ["IMPOSTOS", "X"] });
  assert.equal(m.on, true);
  assert.deepEqual(m.niveis.map((n) => n.ate), [100, null]);
  assert.equal(m.niveis[0].steps[0].modo, "todos");
  assert.deepEqual(m.isentos, ["IMPOSTOS"]);
});

test("AU1: a aprovação do administrador fecha um passo «todos»", () => {
  const S = A.passos(M, { requestType: "OBRA", total: 30000000 });
  assert.equal(A.passoAtual(S, [{ passo: 0, porId: "f1", dec: "APROVADO" }, { passo: 1, porId: "a1", dec: "APROVADO", admin: true }], U), 2);
});
