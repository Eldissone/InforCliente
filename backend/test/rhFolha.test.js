const test = require("node:test");
const assert = require("node:assert/strict");
const F = require("../src/services/rh/folha");

/** RH-3: folha de salários, salários por funcionário e custos por cargo/departamento. */
const pessoas = [
  { id: "a", firstName: "Ana", lastName: "Costa", role: "Encarregada", department: "Produção", active: true, salaryLevel: 300000, salaryCurrency: "AOA", hourlyCost: 2000 },
  { id: "b", firstName: "Rui", lastName: "Lopes", role: "Pedreiro", department: "Produção", active: true, salaryLevel: 150000, salaryCurrency: "AOA", hourlyCost: 1000 },
  { id: "c", firstName: "Eva", lastName: "Dias", role: "Contabilista", department: "Sede", active: true, salaryLevel: 400000, salaryCurrency: "AOA" },
];
const pedidos = [
  // salários de novembro: Ana ligada por id, Rui pelo nome; desconto de adiantamento da Ana; metade pago
  { id: "p1", number: "RP-1", status: "APROVADO", estado: "Pago em parte", total: 420000, pago: 210000,
    typeData: { sub: "Salário", mes: "2026-11", linhas: [{ nome: "x", personnelId: "a", valor: 300000 }, { nome: "ANA COSTA", personnelId: "a", valor: -30000 }, { nome: "rui  lopes", valor: 150000 }] } },
  // adiantamento de outubro da Ana
  { id: "p2", number: "RP-2", status: "CONCLUIDO", estado: "Pago", total: 30000, pago: 30000, typeData: { sub: "Adiantamento", mes: "2026-10", linhas: [{ nome: "Ana Costa", valor: 30000 }] } },
  // rejeitado: não conta
  { id: "p3", number: "RP-3", status: "NAO_APROVADO", total: 999, pago: 0, typeData: { sub: "Salário", mes: "2026-11", linhas: [{ nome: "Eva Dias", valor: 999 }] } },
  // subcontratado sem ficha
  { id: "p4", number: "RP-4", status: "APROVADO", total: 80000, pago: 0, typeData: { sub: "SUBCONTRATADOS", mes: "2026-11", linhas: [{ nome: "Equipa Zé", valor: 80000 }] } },
];

test("linhas: liga por id e por nome único; rejeitados ficam de fora; pago proporcional", () => {
  const L = F.linhasPessoal(pedidos, pessoas);
  assert.equal(L.filter((l) => l.pedidoId === "p3").length, 0);
  const rui = L.find((l) => l.pedidoId === "p1" && l.valor === 150000);
  assert.equal(rui.personId, "b", "liga pelo nome mesmo com maiúsculas e espaços");
  assert.equal(rui.pago, 75000, "metade do pedido pago");
  assert.equal(L.find((l) => l.pedidoId === "p4").personId, null);
  assert.equal(L.find((l) => l.pedidoId === "p4").tipo, "SUB");
});

test("R3 folha do mês: bruto, adiantamento descontado, sem pedido e diferença ficha×pedido", () => {
  const L = F.linhasPessoal(pedidos, pessoas);
  const f = F.folhaMes(L, pessoas, "2026-11");
  const ana = f.itens.find((x) => x.personId === "a");
  assert.equal(ana.bruto, 300000);
  assert.equal(ana.ad, 30000);
  assert.equal(ana.liq, 270000);
  assert.equal(ana.diferenca, 0);
  const eva = f.itens.find((x) => x.personId === "c");
  assert.equal(eva.semPedido, true, "o pedido rejeitado não conta");
  assert.equal(f.totais.semPedido, 1);
  assert.equal(f.itens.some((x) => x.nome === "Equipa Zé"), false, "subcontratados não entram na folha de salários");
  assert.deepEqual(F.mesesComSalarios(L), ["2026-11"]);
});

test("R4 por funcionário: mês a mês, salários e adiantamentos", () => {
  const L = F.linhasPessoal(pedidos, pessoas);
  const r = F.salariosFuncionario(L, "f:a", "2026");
  assert.deepEqual(r.meses.map((m) => m.mes), ["2026-11", "2026-10"]);
  assert.equal(r.totais.adiantamentos, 30000);
  assert.equal(r.totais.salarios, 270000, "o desconto do adiantamento abate ao salário");
  assert.ok(F.pessoasComSalarios(L, pessoas).some((p) => p.chave.startsWith("n:") && p.nome === "Equipa Zé"));
});

test("R6 custos: por departamento e por cargo, com pago e valor/hora médio", () => {
  const L = F.linhasPessoal(pedidos, pessoas);
  const d = F.custosMes(L, pessoas, "2026-11", "dep");
  const prod = d.grupos.find((g) => g.nome === "Produção");
  assert.equal(prod.n, 2);
  assert.equal(prod.ficha, 450000);
  assert.equal(prod.pago, 450000, "salários (positivos) do mês");
  assert.equal(prod.valorHoraMedio, 1500);
  assert.equal(d.totais.n, 3);
  const c = F.custosMes(L, pessoas, "2026-11", "cargo");
  assert.ok(c.grupos.some((g) => g.nome === "Contabilista" && g.pago === 0));
});
