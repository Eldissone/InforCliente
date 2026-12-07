const test = require("node:test");
const assert = require("node:assert/strict");
const K = require("../src/services/fleet/kpiMotorista");

const ot = (id, rec) => ({ id, code: id, vehicleId: "v1", date: "2026-11-10", workOrder: { rec } });

test("KPI do motorista: higiene, ocorrências, consumo e faltas na receção", () => {
  const dados = {
    intervencoes: [ot("OT-1", { motId: "m1", hInt: "5", hExt: "4", chk: { kit: "Falta", luzes: "OK" } }), ot("OT-2", { motId: "m1", hInt: "3", hExt: "", chk: {} }), ot("OT-3", { motId: "m2", hInt: "", hExt: "" })],
    ocorrencias: [{ id: "o1", driverId: "m1", type: "Multa", date: "2026-11-01" }, { id: "o2", driverId: "m2", type: "Acidente", date: "2026-11-02" }, { id: "o3", driverId: "m2", type: "Uso indevido", date: "2026-11-03" }],
    abastecimentos: [{ id: "a1", driverId: "m1", date: "2026-11-05", liters: 50, amount: 1000 }, { id: "a2", driverId: "m2", date: "2026-11-06" }],
  };
  const consumo = new Map([["a1", { an: [["warn", "Consumo 20.0 L/100 km (referência 12.0)"]] }]]);
  const k1 = K.kpi("m1", dados, consumo);
  // higiene: interior (5+3)/2 = 4, exterior 4 → média 4 → +6; −10 multa −5 consumo −2 falta = 89
  assert.equal(k1.hi, 4);
  assert.equal(k1.he, 4);
  assert.equal(k1.sc, 89);
  assert.equal(k1.cls, "Conserva bem");
  assert.deepEqual([k1.ac, k1.mu, k1.ca, k1.fal, k1.nI], [0, 1, 1, 1, 2]);
  const k2 = K.kpi("m2", dados, consumo);
  assert.equal(k2.sc, 77, "100 − 15 acidente − 8 uso indevido");
  assert.equal(k2.cls, "Atenção");
  assert.equal(k2.nI, 0, "receção sem notas de higiene não conta");
  const k3 = K.kpi("m3", dados, consumo);
  assert.equal(k3.sc, null);
  assert.equal(k3.cls, "");
  const H = K.historico("m1", dados);
  assert.deepEqual(H.map((h) => h.tipo), ["Receção na oficina", "Receção na oficina", "Abastecimento", "Multa"]);
});

test("Receção: limpa as notas, a lista de verificação e mantém as fotografias", () => {
  const r = K.limparRececao({ hInt: "7", hExt: "2", comb: "½", chk: { kit: "Falta", xpto: "OK", luzes: "Partido" }, km: "1200", enc: " riscos " }, { fotos: [{ url: "/f.jpg" }] });
  assert.equal(r.hInt, "");
  assert.equal(r.hExt, "2");
  assert.equal(r.comb, "½");
  assert.deepEqual(r.chk, { kit: "Falta" });
  assert.equal(r.km, "1200");
  assert.equal(r.enc, "riscos");
  assert.deepEqual(r.fotos, [{ url: "/f.jpg" }]);
});
