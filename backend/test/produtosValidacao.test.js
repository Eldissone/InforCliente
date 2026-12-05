const test = require("node:test");
const assert = require("node:assert/strict");
const V = require("../src/services/produtosValidacao");

test("RG1: semelhança dos nomes (acentos e pontuação não contam)", () => {
  assert.equal(V.semelhanca("Cabo XLPE 3x240 mm²", "CABO XLPE 3X240 MM"), 1);
  assert.ok(V.semelhanca("CIMENTO 42,5 SACO 50KG", "CIMENTO 42.5 SACO 50 KG") >= 0.5);
  assert.ok(V.semelhanca("GERADOR 100 KVA", "BOMBA SUBMERSÍVEL") < 0.2);
});

test("RG1: possíveis duplicados — mesmo tipo, ativos, sem os marcados como diferentes", () => {
  const P = [
    { id: "1", name: "CABO XLPE 3X240", kind: "PRODUTO" },
    { id: "2", name: "Cabo XLPE 3x240", kind: "PRODUTO" },
    { id: "3", name: "CABO XLPE 3X240", kind: "SERVICO" },
    { id: "4", name: "CABO XLPE 3X240", kind: "PRODUTO", active: false },
    { id: "5", name: "PARAFUSO M12", sku: "REF-9", kind: "PRODUTO" },
    { id: "6", name: "PARAFUSO SEXTAVADO", sku: "ref 9", kind: "PRODUTO" },
  ];
  const D = V.duplicados(P);
  assert.deepEqual(D.map((d) => d.k).sort(), ["1|2", "5|6"]);
  assert.equal(D.find((d) => d.k === "5|6").mesmoCodigo, true);
  assert.deepEqual(V.duplicados(P, ["1|2"]).map((d) => d.k), ["5|6"]);
});

test("RG1: código provisório", () => {
  assert.equal(V.proximoProvisorio(["PROV-0002", "CAB-01", "PROV-0010"]), "PROV-0011");
  assert.equal(V.proximoProvisorio([]), "PROV-0001");
});
