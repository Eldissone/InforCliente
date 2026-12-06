const test = require("node:test");
const assert = require("node:assert/strict");
const PN = require("../src/services/fleet/pneusFrota");

test("Pneus: posições pelo esquema dos eixos", () => {
  const lig = PN.posicoes({ kind: "Ligeiro", brand: "Toyota", model: "Hilux", details: {} });
  assert.deepEqual(lig.map((p) => p.c), ["E1E", "E1D", "E2E", "E2D", "SUP1"]);
  const hino = PN.posicoes({ kind: "Camião", brand: "HINO", model: "300", details: { suplentes: "2" } });
  assert.deepEqual(hino.map((p) => p.c), ["E1E", "E1D", "E2EE", "E2EI", "E2DI", "E2DE", "SUP1", "SUP2"]);
  assert.equal(PN.eixosDe({ tipologia: "TRAILER", details: {} }), "D,D,D");
  assert.equal(PN.eixosDe({ details: { eixos: "S,D,D" } }), "S,D,D");
  assert.equal(PN.rotulo({ details: {} }, "E1E"), "Eixo 1 (dianteiro) · Esquerdo");
  assert.equal(PN.posicoes({ details: { suplentes: 0 } }).length, 4);
});

test("Pneus: degradação pelo maior entre km e piso", () => {
  const p = { installOdometer: 10000, lifeKm: 60000, treadInitial: 8 };
  assert.deepEqual(PN.calcular(p, 40000).e, ["Bom", "good"]); // 50 %
  assert.equal(PN.calcular(p, 40000).rest, 30000);
  assert.deepEqual(PN.calcular(p, 50000).e, ["Atenção", "warn"]); // 67 %
  assert.deepEqual(PN.calcular({ ...p, treadCurrent: 3 }, 12000).e, ["Substituir", "bad"]); // piso no mínimo
  assert.equal(PN.calcular({ ...p, treadCurrent: 4 }, 12000).deg, 0.8);
  assert.deepEqual(PN.calcular({}, 1000).e, ["Sem dados", "neu"]);
  assert.deepEqual(PN.calcular({ ...p, status: "Removido", removalOdometer: 20000 }, 90000).e, ["Removido", "neu"]);
  assert.equal(PN.calcular({ ...p, status: "Removido", removalOdometer: 20000 }, 90000).perc, 10000, "os km de um pneu removido param na remoção");
});

test("Pneus: troca (o que lá estava sai) e rotação (troca de posições)", () => {
  const v = { details: {} };
  const velho = { id: "a", code: "PN-1", pos: "E1E", status: "Montado", history: [] };
  const outro = { id: "b", code: "PN-2", pos: "E2E", status: "Montado" };
  const novo = { id: "n", code: "PN-3", pos: "E1E", status: "Montado", installDate: "2026-12-01", installOdometer: 50000, mountReason: "Furo" };
  const [t] = PN.efeitos(novo, null, [velho, outro], v, "Ana");
  assert.equal(t.id, "a");
  assert.equal(t.data.status, "Removido");
  assert.equal(t.data.removalOdometer, 50000);
  assert.equal(t.data.replacedBy, "PN-3");
  assert.match(t.data.history[0].t, /substituído por PN-3 \(Furo\)/);
  // rotação: o PN-2 sai de E2E para E1E; o que estava em E1E vai para E2E
  const [r] = PN.efeitos({ ...outro, vehicleId: "v", pos: "E1E" }, { ...outro, vehicleId: "v" }, [velho], v, "Ana");
  assert.equal(r.data.pos, "E2E");
  assert.equal(r.data.position, "Eixo 2 · Esquerdo");
  assert.equal(PN.efeitos({ ...novo, status: "Removido" }, null, [velho], v).length, 0);
  assert.throws(() => PN.validar({ pos: "E9X" }, v), /posição/);
});

test("Pneus: o custo entra nos custos da viatura (categoria Pneus)", () => {
  const F = require("../src/services/fleet/fleetCore");
  const [l] = F.linhasDeCusto({ pneus: [{ installDate: "2026-12-01", vehicleId: "v", cost: 130000, code: "PN-1", position: "Eixo 1 · Esquerdo" }] });
  assert.equal(l.cat, "Pneus");
  assert.equal(l.v, 130000);
});
