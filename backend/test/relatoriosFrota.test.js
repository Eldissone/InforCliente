const test = require("node:test");
const assert = require("node:assert/strict");
const RF = require("../src/services/fleet/relatoriosFrota");

const dados = () => ({
  viaturas: [
    { id: "v1", plate: "LD-1", brand: "TOYOTA", model: "HILUX", projectId: "o1" },
    { id: "v2", plate: "LD-2", brand: "HINO", model: "300" },
  ],
  obras: [{ id: "o1", code: "OB-1", name: "Ponte" }],
  motoristas: [{ id: "m1", name: "ANA" }],
  abastecimentos: [
    { id: "a1", vehicleId: "v1", driverId: "m1", date: "2026-11-05", liters: 50, amount: 20000, odometer: 1000, fullTank: true },
    { id: "a2", vehicleId: "v1", driverId: "m1", date: "2026-11-20", liters: 40, amount: 16000, odometer: 1400, fullTank: true },
    { id: "a3", vehicleId: "v2", date: "2026-10-10", liters: 100, amount: 40000, odometer: 500 },
  ],
  intervencoes: [{ id: "i1", vehicleId: "v1", code: "OS-1", date: "2026-11-10", type: "Manutenção Preventiva", description: "REVISÃO", laborCost: 10000, parts: [{ desc: "FILTRO", qtd: 1, pu: 5000 }], partsCost: 5000, odometer: 1200 }],
  ocorrencias: [{ id: "c1", vehicleId: "v2", date: "2026-11-15", type: "Avaria", status: "Aberta", cost: 7000 }],
  documentos: [],
  seguros: [],
  pneus: [{ id: "p1", vehicleId: "v1", installDate: "2026-11-12", cost: 30000, code: "PN-1", pos: "E1E", status: "Removido", removalDate: "2026-11-25", replacedBy: "PN-2" }],
});

test("Relatório: período, anterior de igual duração, ano e custo por km", () => {
  const R = RF.relatorio(dados(), { de: "2026-11-01", ate: "2026-11-30", grupo: "v" });
  assert.deepEqual(R.anterior, { de: "2026-10-02", ate: "2026-10-31" });
  assert.equal(R.total, 20000 + 16000 + 15000 + 30000 + 7000);
  assert.equal(R.totalAnterior, 40000);
  assert.equal(R.totalAno, 128000);
  const v1 = R.linhas.find((l) => l.k === "v1");
  assert.equal(v1.atual, 81000);
  assert.equal(v1.km, 400);
  assert.equal(v1.custoKm, 202.5);
  assert.equal(v1.tendencia, "sobe");
  const v2 = R.linhas.find((l) => l.k === "v2");
  assert.equal(v2.variacao, -82.5);
  assert.deepEqual(R.porMotorista[0], { motorista: "ANA", n: 2, litros: 90, valor: 36000 });
  assert.deepEqual(R.porTipo[0], { tipo: "Avaria", total: 1, abertas: 1, custo: 7000 });
});

test("Relatório: por categoria e por obra", () => {
  const C = RF.relatorio(dados(), { de: "2026-11-01", ate: "2026-11-30", grupo: "c" });
  assert.equal(C.linhas.find((l) => l.k === "Pneus").atual, 30000);
  const O = RF.relatorio(dados(), { de: "2026-11-01", ate: "2026-11-30", grupo: "o" });
  assert.equal(O.linhas.find((l) => l.k === "OB-1 · Ponte").atual, 81000);
  assert.equal(O.linhas.find((l) => l.k === "Sem obra").atual, 7000);
});

test("Histórico por viatura: eventos, componentes, pneus e resumo", () => {
  const D = dados();
  const H = RF.historico(D.viaturas[0], D, { de: "2026-11-01", ate: "2026-11-30", pagamentos: [{ number: "REQ-9", data: "2026-11-21", descricao: "Gasóleo", valor: 16000 }] });
  assert.deepEqual(H.contagem, { gas: 1, fab: 2, fint: 1, comp: 1, focr: 0, fpneu: 2, doc: 0 });
  assert.equal(H.eventos[0].titulo, "Pneu removido");
  assert.equal(H.total, 81000, "os pagamentos não entram no total (já estão nos registos)");
  assert.equal(H.km, 400);
  assert.equal(H.custoKm, 202.5);
  assert.equal(H.litros, 90);
  assert.equal(H.consumoMedio, 10);
});
