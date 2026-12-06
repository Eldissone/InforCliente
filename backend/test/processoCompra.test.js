const test = require("node:test");
const assert = require("node:assert/strict");
const PC = require("../src/services/compras/processoCompra");

test("C: escalões por omissão — até 500 000 · até 1 500 000 · acima", () => {
  assert.deepEqual(PC.escalao(100000).ap, ["comp"]);
  assert.equal(PC.escalao(500000).min, 1);
  assert.deepEqual(PC.escalao(500001).ap, ["comp", "obr"]);
  assert.equal(PC.escalao(1500000).min, 2);
  assert.deepEqual(PC.escalao(9e9).ap, ["comp", "obr", "dir"]);
  assert.equal(PC.escalao(9e9).min, 3);
});

test("C: configurações validam e deixam histórico", () => {
  assert.throws(() => PC.alterarConfig(null, { pesos: { preco: 50, prazo: 25, cred: 20, qual: 15 } }), /somar 100/);
  assert.throws(() => PC.alterarConfig(null, { esc: [{ ate: 100, ap: [], min: 1 }] }), /quem aprova/);
  assert.throws(() => PC.alterarConfig(null, { esc: [{ ate: 100, ap: ["comp"], min: 1 }, { ate: 50, ap: ["comp"], min: 1 }, { ate: 0, ap: ["dir"], min: 1 }] }), /crescentes/);
  assert.throws(() => PC.alterarConfig(null, { taxaMes: 50 }), /0 e 20/);
  const n = PC.alterarConfig(null, { urg: { preco: 20, prazo: 55, cred: 10, qual: 15 }, taxaMes: 3 }, "Direção");
  assert.equal(n.urg.prazo, 55);
  assert.equal(n.taxaMes, 3);
  assert.match(n.hist[0].t, /Urgente.*prazo 55.*3 % ao mês/);
  const e = PC.alterarConfig(null, { esc: [{ ate: 300000, ap: ["comp"], min: 1 }, { ate: 999, ap: ["comp", "dir"], min: 2 }] });
  assert.equal(e.esc[1].ate, 0, "o último escalão não tem limite");
});

test("C: número CP-AAAA-NNNN", () => {
  assert.equal(PC.proximoNumero([], "2026"), "CP-2026-0001");
  assert.equal(PC.proximoNumero(["CP-2026-0007", "CP-2025-0099", "x"], "2026"), "CP-2026-0008");
});

test("C: o pedido valida-se — destino, artigos e quantidades", () => {
  assert.throws(() => PC.validarPedido({ area: "OBRA", items: [{ desc: "Cabo", q: 1 }] }), /obra/);
  assert.throws(() => PC.validarPedido({ area: "FROTA", items: [{ desc: "Pneu", q: 1 }] }), /viatura/);
  assert.throws(() => PC.validarPedido({ area: "SEDE", items: [] }), /artigo/);
  assert.throws(() => PC.validarPedido({ area: "SEDE", items: [{ desc: "Papel", q: 0 }] }), /quantidade/);
  const p = PC.validarPedido({ area: "SEDE", urgent: 1, neededBy: "2026-12-20", items: [{ desc: "Papel A4", q: 10 }, { desc: "", q: 1 }] });
  assert.equal(p.title, "Papel A4");
  assert.equal(p.items.length, 1);
  assert.equal(p.urgent, true);
  assert.equal(p.projectId, null);
});

test("C: fases — só as mudanças permitidas", () => {
  assert.equal(PC.transicao("PEDIDO", "cotar"), "EM_COTACAO");
  assert.throws(() => PC.transicao("EM_COTACAO", "cotar"), /Não se pode/);
  assert.equal(PC.transicao("POR_APROVAR", "cancelar"), "CANCELADO");
  assert.throws(() => PC.transicao("ENCOMENDADO", "cancelar"), /Não se pode/);
  assert.equal(PC.transicao("ENCOMENDADO", "entregue"), "ENTREGUE");
});

test("C: alertas do painel", () => {
  const P = [
    { id: "a", phase: "PEDIDO", updatedAt: "2026-12-05", chat: [{ lado: "req" }] },
    { id: "b", phase: "EM_COTACAO", updatedAt: "2026-12-01", respostas: 0, neededBy: "2026-12-02" },
    { id: "c", phase: "EM_COTACAO", updatedAt: "2026-12-05", respostas: 2 },
    { id: "d", phase: "POR_APROVAR", updatedAt: "2026-12-01" },
    { id: "e", phase: "ENTREGUE", updatedAt: "2026-12-01", neededBy: "2026-11-01" },
  ];
  const A = PC.alertas(P, "2026-12-06");
  assert.deepEqual(A.novos, ["a"]);
  assert.deepEqual(A.mensagens, ["a"]);
  assert.deepEqual(A.semResposta, ["b"]);
  assert.deepEqual(A.respostas, ["c"]);
  assert.deepEqual(A.aprovacaoParada, ["d"]);
  assert.deepEqual(A.atrasados, ["b"]);
});
