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
  // novembro, nacional: esperado 300 000 × 7/6 (13.º repartido) = 350 000
  assert.equal(ana.esperado, 350000);
  assert.equal(ana.diferenca, -50000);
  assert.equal(F.folhaMes(L, pessoas.map((p) => ({ ...p, split13th: false })), "2026-11").itens.find((x) => x.personId === "a").diferenca, 0, "13.º desligado: compara com o nível");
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

test("R0: adiantamentos por descontar e salários do mês", () => {
  const L = F.linhasPessoal(pedidos, pessoas);
  // a Ana teve 30 000 adiantados e 30 000 descontados → nada pendente
  assert.equal(F.adiantamentosPorDescontar(L).length, 0);
  const L2 = F.linhasPessoal(
    [...pedidos, { id: "p5", number: "RP-5", status: "APROVADO", total: 20000, pago: 0, typeData: { sub: "Adiantamento", mes: "2026-11", linhas: [{ nome: "Rui Lopes", valor: 20000 }] } }],
    pessoas
  );
  const A = F.adiantamentosPorDescontar(L2);
  assert.equal(A.length, 1);
  assert.equal(A[0].nome, "Rui Lopes");
  assert.equal(A[0].pendente, 20000);
  assert.equal(A[0].pedidos[0].numero, "RP-5");
  assert.equal(F.salariosDoMes(L, "2026-11"), 420000, "300 000 − 30 000 + 150 000");
});

test("R4: adiantamento alocado a outro mês conta nesse mês; R3 mostra os adiantamentos e o valor/hora", () => {
  const P2 = [
    ...pedidos,
    { id: "p6", number: "RP-6", status: "APROVADO", total: 10000, pago: 0, createdAt: new Date("2026-11-10"), typeData: { sub: "Adiantamento", linhas: [{ nome: "Rui Lopes", valor: 10000, mes: "2026-12" }] } },
  ];
  const L = F.linhasPessoal(P2, pessoas);
  const l6 = L.find((l) => l.pedidoId === "p6");
  assert.equal(l6.mes, "2026-12", "o mês da linha manda");
  assert.equal(l6.auto, false);
  const r = F.salariosFuncionario(L, "f:b", "");
  assert.ok(r.meses.some((m) => m.mes === "2026-12" && m.adiantamentos === 10000));
  const f = F.folhaMes(L, pessoas, "2026-11");
  const rui = f.itens.find((x) => x.personId === "b");
  assert.equal(rui.adPendente, 10000);
  assert.equal(rui.adiantamentos.length, 1);
  assert.equal(F.valorHora({ salaryLevel: 176000, salaryCurrency: "AOA" }), 1000);
  assert.equal(F.valorHora({ salaryLevel: 176000, hourlyCost: 1500 }), 1500);
});

test("câmbio: ficha em USD converte pelo câmbio próprio, senão pela tabela; sem câmbio fica marcada", () => {
  const p = { id: "u", firstName: "Joe", salaryLevel: 1000, salaryCurrency: "USD", active: true };
  assert.equal(F.fichaAOA(p, { USD: { cambio: 900 } }), 900000);
  assert.equal(F.fichaAOA({ ...p, salaryExchangeRate: 950 }, { USD: { cambio: 900 } }), 950000);
  assert.equal(F.fichaAOA(p, {}), 0);
  assert.equal(F.valorHora(p, { USD: 880 }), 5000, "880 000 ÷ 176");
  const f = F.folhaMes([], [p], "2026-11", {});
  assert.equal(f.itens[0].semCambio, true);
  assert.equal(F.folhaMes([], [p], "2026-11", { USD: { cambio: 900 } }).itens[0].ficha, 900000);
});

test("Condição Salarial: salário esperado do mês (13.º repartido, subsídios do estrangeiro)", () => {
  const F = require("../src/services/rh/folha");
  const nac = { salaryLevel: 600000 };
  assert.equal(F.fatorEsperado(nac, "2026-06"), 1);
  assert.equal(F.esperadoAOA(nac, "2026-07"), 700000, "julho: +1/6");
  assert.equal(F.esperadoAOA(nac, "2026-12"), 700000);
  assert.equal(F.esperadoAOA({ ...nac, split13th: false }, "2026-12"), 600000, "13.º desligado");
  const est = { salaryLevel: 1000, salaryCurrency: "USD", salaryExchangeRate: 900, workerOrigin: "Estrangeiro" };
  assert.equal(F.origemDe(est), "Estrangeiro");
  assert.equal(F.esperadoAOA(est, "2026-08"), 1800000, "agosto: subsídio de férias");
  assert.equal(F.esperadoAOA(est, "2026-12"), 1800000, "dezembro: subsídio de Natal");
  assert.equal(F.esperadoAOA(est, "2026-07"), 900000);
  assert.equal(F.esperadoAOA({ ...est, holidayPayMonth: 7, christmasPayMonth: 7 }, "2026-07"), 2700000, "os dois no mesmo mês");
  // a Folha compara o pago com o esperado
  const pessoas = [{ id: "p1", firstName: "ANA", salaryLevel: 600000, active: true }];
  const linhas = [{ tipo: "SAL", mes: "2026-07", chave: "f:p1", personId: "p1", nome: "ANA", valor: 700000, pago: 0, pedidoId: "o1", pedido: "REQ-1" }];
  const R = F.folhaMes(linhas, pessoas, "2026-07");
  assert.equal(R.itens[0].esperado, 700000);
  assert.equal(R.itens[0].diferenca, 0);
  assert.equal(R.totais.comDiferenca, 0);
});
