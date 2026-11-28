const test = require("node:test");
const assert = require("node:assert/strict");
const P = require("../src/services/finance/paymentPlan");

const HOJE = "2026-11-28"; // sábado
const cal = [
  { id: "P:1", lado: "P", data: "2026-11-20", valor: 1000, valorOriginal: 1000, estado: "atr", grupo: "Fornecedores", entidade: "A", source: "PEDIDO_COMPRA", sourceId: "po1" },
  { id: "P:2", lado: "P", data: "2026-11-29", valor: 500, valorOriginal: 800, estado: "pp", grupo: "Fornecedores", entidade: "B" },
  { id: "P:3", lado: "P", data: "2026-12-10", valor: 300, estado: "abe", grupo: "Impostos", entidade: "AGT" },
  { id: "P:4", lado: "P", data: "2026-11-25", valor: 999, estado: "comp", grupo: "Compromissos" },
  { id: "R:1", lado: "R", data: "2026-11-25", valor: 5000, estado: "abe" },
];

test("segunda e fim da semana", () => {
  assert.equal(P.segunda(HOJE), "2026-11-23");
  assert.equal(P.segunda("2026-11-23"), "2026-11-23");
  assert.equal(P.fimDaSemana("2026-11-23"), "2026-11-29");
});

test("itens: só a pagar, sem compromissos, até ao fim da semana", () => {
  const L = P.itensDoPlano(cal, { semana: "2026-11-23", hoje: HOJE, pedidos: new Map([["po1", "REQ-1"]]) });
  assert.deepEqual(L.map((i) => i.k), ["P:1", "P:2"]);
  assert.equal(L[0].pedidoNum, "REQ-1");
  assert.equal(L[0].atr, true);
  assert.equal(L[1].v, 800);
  assert.equal(L[1].f, 500);
  const tudo = P.itensDoPlano(cal, { semana: "2026-11-23", ext: true, hoje: HOJE });
  assert.equal(tudo.length, 3);
});

test("tesouraria: Contas Principais e Fundo de Maneio, só kwanzas", () => {
  const T = P.tesouraria([
    { card: { id: "a", label: "BFA", type: "DEBITO" }, currency: "AOA", balance: 1000, cashBalance: 1000 },
    { card: { id: "b", label: "Cartão", type: "PREPAGO" }, currency: "AOA", balance: 300, cashBalance: 300 },
    { card: { id: "c", label: "USD", type: "DEBITO" }, currency: "USD", balance: 9999 },
  ]);
  assert.equal(T.cp, 1000);
  assert.equal(T.fm, 300);
  assert.equal(T.contas.length, 2);
});

test("gravar e resumir um plano", () => {
  const itens = P.itensDoPlano(cal, { semana: "2026-11-23", hoje: HOJE });
  const g = P.gravarPlano(null, { semana: "2026-11-23", sel: ["P:1", "P:2", "P:x"], itens, por: "Ana", agora: "2026-11-28T10:00:00Z" });
  assert.deepEqual(g.sel, ["P:1", "P:2"]);
  assert.equal(g.hist[0].tot, 1500);
  // depois de pagar P:1, deixa de estar em aberto
  const r = P.resumoPlano(g, new Set(["P:2"]));
  assert.deepEqual([r.n, r.tot, r.pagos, r.por], [2, 1500, 1, "Ana"]);
  const g2 = P.gravarPlano(g, { semana: "2026-11-23", sel: ["P:2"], itens, por: "Rui" });
  assert.equal(g2.criadoPor, "Ana");
  assert.equal(g2.hist.length, 2);
});

test("tesouraria: cartão de crédito não conta como dinheiro disponível", () => {
  const T = P.tesouraria([
    { card: { id: "a", type: "DEBITO" }, currency: "AOA", cashBalance: 100 },
    { card: { id: "k", type: "CREDITO" }, currency: "AOA", cashBalance: 5000 },
  ]);
  assert.deepEqual([T.cp, T.fm, T.contas.length], [100, 0, 1]);
});
