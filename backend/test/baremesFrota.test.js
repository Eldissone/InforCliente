const test = require("node:test");
const assert = require("node:assert/strict");
const BF = require("../src/services/fleet/baremesFrota");

const HOJE = "2026-12-06";

test("Frota: barem por dia — parado e em movimento", () => {
  const v = { tipologia: "VIATURA", unit: "KM", acquisitionValue: 13200000, refConsumption: 10, details: { cont: { dataAquisicao: "2024-12-06" } } };
  const d = {
    abastecimentos: [{ date: "2026-11-01", pricePerLiter: 400, liters: 50, odometer: 1000 }],
    intervencoes: [{ date: "2026-06-01", laborCost: 100000, partsCost: 164000 }, { date: "2025-01-01", laborCost: 999999 }],
    documentos: [{ issueDate: "2026-03-01", cost: 26400 }],
    seguros: [{ endDate: "2027-01-01", premium: 264000, vehicleIds: ["v"], periodicity: "ANUAL" }],
  };
  const c = BF.calcular(v, d, HOJE);
  // amortização: 13 200 000 × 0,9 ÷ 5 = 2 376 000
  assert.equal(c.detalhe.amortAnual, 2376000);
  // parado = (2 376 000 + 264 000 + 26 400) ÷ 264 = 10 100
  assert.equal(c.parado, 10100);
  // combustível/dia = 10/100 × 100 km × 400 = 4 000 ; manutenção 264 000 ÷ 264 = 1 000
  assert.equal(c.detalhe.combDia, 4000);
  assert.equal(c.custo, 15100);
  assert.equal(c.un, "Dia");
  assert.deepEqual(c.falta, []);
});

test("Frota: máquinas por hora (÷ 8) e dados em falta", () => {
  const c = BF.calcular({ tipologia: "MAQUINA", unit: "HORA", details: {} }, {}, HOJE);
  assert.equal(c.un, "Hora");
  assert.deepEqual(c.falta, ["valor de aquisição", "consumo"]);
});

test("Frota: consumo médio de cheio a cheio", () => {
  const A = [
    { odometer: 1000, liters: 40, fullTank: true },
    { odometer: 1300, liters: 20, fullTank: false },
    { odometer: 1500, liters: 30, fullTank: true },
  ];
  assert.equal(BF.consumoMedio(A, false), 10); // 50 L em 500 km
});

test("Frota: estado do barem — sem, variação > 10 %, revisão semestral, em dia", () => {
  assert.equal(BF.estado(null, { custo: 100 }, HOJE).k, "sem");
  assert.equal(BF.estado({ custo: 100, d: "2026-11-01" }, { custo: 115 }, HOJE).k, "var");
  assert.equal(BF.estado({ custo: 100, d: "2026-01-01" }, { custo: 105 }, HOJE).k, "sem6");
  assert.equal(BF.estado({ custo: 100, d: "2026-11-01" }, { custo: 105 }, HOJE).k, "ok");
  const a = BF.aprovar({ custo: 90 }, { custo: 100, parado: 40, un: "Dia" }, "Ana", "revisão");
  assert.equal(a.custo, 100);
  assert.ok(a.hist[0].t.includes("(antes 90.00) — revisão"), a.hist[0].t);
});
