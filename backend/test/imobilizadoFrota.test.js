const test = require("node:test");
const assert = require("node:assert/strict");
const IF = require("../src/services/fleet/imobilizadoFrota");
const { CFG_DEF } = require("../src/services/finance/imobilizado");

test("Imobilizado da Frota: classe pelo tipo, data e valor", () => {
  assert.equal(IF.classeDaViatura({ tipologia: "MAQUINA", kind: "Escavadora" }), "MÁQUINAS E EQUIPAMENTO");
  assert.equal(IF.classeDaViatura({ tipologia: "VIATURA", kind: "Camião" }), "VIATURAS PESADAS E CAMIÕES");
  assert.equal(IF.classeDaViatura({ tipologia: "TRAILER", kind: "" }), "VIATURAS PESADAS E CAMIÕES");
  assert.equal(IF.classeDaViatura({ tipologia: "VIATURA", kind: "Ligeiro" }), "VIATURAS LIGEIRAS");
  const v = { id: "v1", code: "FR-001", plate: "LD-12-34", brand: "Toyota", model: "Hilux", kind: "Ligeiro", acquisitionValue: "24000000", details: { dataEntrada: "2025-03-10", vin: "abc123" } };
  const b = IF.bemDaViatura(v, CFG_DEF, "2026-12-07");
  assert.equal(b.description, "TOYOTA HILUX LD-12-34");
  assert.equal(b.assetClass, "VIATURAS LIGEIRAS");
  assert.equal(b.usefulLifeYears, 4);
  assert.equal(b.value, 24000000);
  assert.equal(b.allocation, "FROTA");
  assert.equal(b.acquisitionDate.toISOString().slice(0, 10), "2025-03-10");
  assert.equal(b.serial, "ABC123");
  assert.equal(IF.bemDaViatura({ ...v, details: {}, year: 2022 }, CFG_DEF, "2026-12-07").acquisitionDate.toISOString().slice(0, 10), "2022-01-01");
});

test("Imobilizado da Frota: sem valor ou alugada não entra", () => {
  assert.equal(IF.bemDaViatura({ id: "v", acquisitionValue: null }, CFG_DEF, "2026-12-07"), null);
  assert.equal(IF.bemDaViatura({ id: "v", acquisitionValue: 1000, ownership: "Alugada" }, CFG_DEF, "2026-12-07"), null);
  assert.equal(IF.bemDaViatura({ id: "v", acquisitionValue: 1000, company: "OUTRA (ALUGADA / TERCEIROS)" }, CFG_DEF, "2026-12-07"), null);
});
