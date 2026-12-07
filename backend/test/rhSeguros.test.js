const test = require("node:test");
const assert = require("node:assert/strict");
const SG = require("../src/services/rh/seguros");

/** RH-4: estado das apólices e avisos dos seguros obrigatórios (protótipo R5). */
const H = "2026-12-04";
const d = (s) => new Date(`${s}T00:00:00Z`);

test("estado: válido, a expirar em ≤30 dias, expirado, datas por confirmar", () => {
  assert.deepEqual(SG.estadoSeguro({ startDate: d("2026-01-01"), endDate: d("2027-06-30") }, H), ["Válido", "good"]);
  assert.equal(SG.estadoSeguro({ startDate: d("2026-01-01"), endDate: d("2026-12-20") }, H)[1], "warn");
  assert.match(SG.estadoSeguro({ startDate: d("2026-01-01"), endDate: d("2026-12-20") }, H)[0], /16 dias/);
  assert.deepEqual(SG.estadoSeguro({ startDate: d("2025-01-01"), endDate: d("2025-12-31") }, H), ["Expirado", "bad"]);
  assert.deepEqual(SG.estadoSeguro({ startDate: d("2026-01-01"), endDate: d("2027-01-01"), datesConfirmed: false }, H), ["Datas por confirmar", "warn"]);
  assert.deepEqual(SG.estadoSeguro({ startDate: null, endDate: null }, H), ["Datas por confirmar", "warn"]);
});

test("avisos: obrigatório em falta, a terminar, e conta a apólice mais recente", () => {
  const L = [
    { id: "1", type: "AT", insurer: "ENSA", startDate: d("2025-01-01"), endDate: d("2025-12-31") },
    { id: "2", type: "AT", insurer: "ENSA", startDate: d("2026-01-01"), endDate: d("2026-12-20") },
  ];
  const A = SG.alertasSeguros(L, H);
  assert.ok(A.some((a) => a.tipo === "RC" && a.grave), "RC em falta é grave");
  assert.ok(A.some((a) => a.tipo === "AT" && !a.grave && /renovação/.test(a.texto)), "AT a terminar (a mais recente)");
  const R = SG.resumoObrigatorios(L, H);
  assert.equal(R.find((r) => r.tipo === "AT").id, "2");
  assert.equal(R.find((r) => r.tipo === "RC").tom, "bad");
});

test("código seguinte", () => {
  assert.equal(SG.proximoCodigo([]), "SRH-001");
  assert.equal(SG.proximoCodigo(["SRH-001", "SRH-009"]), "SRH-010");
});
