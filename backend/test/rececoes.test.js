const test = require("node:test");
const assert = require("node:assert/strict");
const RC = require("../src/services/stock/rececoes");

const P1 = { id: "pc", sku: "CAB16", name: "Cabo 16mm", unit: "M", category: "MATERIAL", catalogCategoryId: null };
const P2 = { id: "pf", sku: "BERB", name: "Berbequim", unit: "UN", category: "TOOL", catalogCategoryId: null };
const porCodigo = new Map([["cab16", P1], ["berb", P2]]);
const porNome = new Map([["cabo 16mm", P1], ["berbequim", P2]]);
const cfg = { desde: "2026-11-01", cats: { "BASE:MATERIAL": { tipo: "MATERIAL_OBRA" }, "BASE:TOOL": { tipo: "FERRAMENTAS", armazemId: "wf" } } };
const ped = (o = {}) => ({ id: "o1", number: "REQ-1", status: "CONCLUIDO", requestType: "OBRA", projectId: "ob1", supplierName: "Forn", pagoEm: "2026-11-20", temFatura: true, items: [], ...o });

test("Receções: só compras pagas desde a data de arranque, das categorias que entram em stock", () => {
  const items = [
    { id: "i1", name: "CABO 16MM", code: "CAB16", quantity: 100, unitPrice: 1000, discountPercent: 10, receivedQuantity: 40 },
    { id: "i2", name: "Berbequim", quantity: 2, unitPrice: 50000, receivedQuantity: 0 },
    { id: "i3", name: "Serviço de grua", quantity: 1, unitPrice: 1, receivedQuantity: 0 },
  ];
  const L = RC.pendentes([ped({ items }), ped({ id: "o2", pagoEm: "2026-10-01", items }), ped({ id: "o3", status: "APROVADO", items }), ped({ id: "o4", requestType: "PESSOAL", items })], { cfg, porCodigo, porNome, armazemDaObra: (id) => (id === "ob1" ? "wo" : null) });
  assert.deepEqual(L.map((x) => x.itemId), ["i1", "i2", "i3"]);
  const c = L.find((x) => x.itemId === "i1");
  assert.equal(c.falta, 60);
  assert.equal(c.custo, 900, "sem IVA, com o desconto");
  assert.equal(c.armazemSugerido, "wo", "Material de Obra → armazém da obra");
  assert.equal(L.find((x) => x.itemId === "i2").armazemSugerido, "wf");
  assert.equal(L.find((x) => x.itemId === "i3").produtoId, null, "sem produto: fica para ligar");
});

test("Receções: categoria «não entra» e linhas marcadas saem da lista", () => {
  const cfg2 = { ...cfg, cats: { ...cfg.cats, "BASE:TOOL": { tipo: "NAO_ENTRA" } } };
  const L = RC.pendentes([ped({ items: [{ id: "a", name: "Berbequim", quantity: 1, unitPrice: 1 }, { id: "b", name: "Cabo 16mm", quantity: 1, unitPrice: 1, receptionSkip: "consumido logo" }] })], { cfg: cfg2, porCodigo, porNome });
  assert.equal(L.length, 0);
});

test("Receções: categoria por configurar aparece, sem armazém sugerido", () => {
  const [l] = RC.pendentes([ped({ items: [{ id: "q", name: "Berbequim", quantity: 1, unitPrice: 1 }] })], { cfg: { desde: "2026-11-01", cats: {} }, porCodigo, porNome });
  assert.equal(l.semCategoria, true);
  assert.equal(l.armazemSugerido, null);
});

test("Receções: só dá entrada com fatura (DSC dispensa); quantidade e armazém", () => {
  const [sem] = RC.pendentes([ped({ temFatura: false, items: [{ id: "x", name: "Cabo 16mm", quantity: 10, unitPrice: 5 }] })], { cfg, porCodigo, porNome });
  assert.throws(() => RC.validarEntrada(sem, { quantidade: 1, armazemId: "w" }), /fatura/);
  const [dsc] = RC.pendentes([ped({ temFatura: false, items: [{ id: "y", name: "Cabo 16mm", quantity: 10, unitPrice: 5, docException: "DSC" }] })], { cfg, porCodigo, porNome });
  assert.equal(dsc.precisaFatura, false);
  assert.throws(() => RC.validarEntrada(dsc, { quantidade: 11, armazemId: "w" }), /Só faltam receber 10/);
  assert.throws(() => RC.validarEntrada(dsc, { quantidade: 2 }), /armazém/);
  assert.deepEqual(RC.validarEntrada(dsc, { quantidade: 2, armazemId: "w", guia: "GR 5" }), { quantidade: 2, armazemId: "w", produtoId: "pc", guia: "GR 5", data: null });
  const [semProd] = RC.pendentes([ped({ items: [{ id: "z", name: "Coisa rara", quantity: 1, unitPrice: 1 }] })], { cfg, porCodigo, porNome });
  assert.throws(() => RC.validarEntrada(semProd, { quantidade: 1, armazemId: "w" }), /produto do catálogo/);
});
