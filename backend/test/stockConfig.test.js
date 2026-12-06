const test = require("node:test");
const assert = require("node:assert/strict");
const SC = require("../src/services/stock/stockConfig");

const ARM = [
  { id: "g", name: "Armazém Geral", type: "CENTRAL" },
  { id: "f", name: "Armazém de Ferramentas", type: "CENTRAL" },
  { id: "a", name: "Auxiliar", type: "CENTRAL" },
  { id: "o", name: "Estaleiro Obra X", type: "SITE" },
];

test("S6: o armazém sugerido vem do tipo de compra", () => {
  assert.equal(SC.armazemSugerido("MERCADORIA", ARM), "g");
  assert.equal(SC.armazemSugerido("FERRAMENTAS", ARM), "f");
  assert.equal(SC.armazemSugerido("CONSUMIVEIS", ARM), "a");
  assert.equal(SC.armazemSugerido("MATERIAL_OBRA", ARM), "");
  assert.equal(SC.armazemSugerido("NAO_ENTRA", ARM), "");
});

test("S6: destino de uma compra pela categoria", () => {
  const v = { cats: { c1: { tipo: "MERCADORIA", armazemId: "g" }, c2: { tipo: "MATERIAL_OBRA" }, c3: { tipo: "NAO_ENTRA" } } };
  assert.deepEqual(SC.destinoDaCompra(v, "c1"), { entra: true, armazemId: "g", obra: false });
  assert.deepEqual(SC.destinoDaCompra(v, "c2", { armazemDaObra: "o" }), { entra: true, armazemId: "o", obra: true });
  assert.deepEqual(SC.destinoDaCompra(v, "c3"), { entra: false, armazemId: null, obra: false });
  assert.deepEqual(SC.destinoDaCompra(v, "c9"), { entra: false, armazemId: null, obra: false });
});

test("S6: alterar valida, guarda e deixa histórico", () => {
  assert.throws(() => SC.alterar(null, { cats: { c1: { tipo: "MERCADORIA" } } }, "Ana", { c1: "Cabos" }), /armazém por defeito de «Cabos»/);
  assert.throws(() => SC.alterar(null, { cats: { c1: { tipo: "X" } } }), /inválido/);
  assert.throws(() => SC.alterar(null, { desde: "ontem" }), /data de arranque/);
  const n = SC.alterar(null, { desde: "2026-12-01", cats: { c1: { tipo: "MERCADORIA", armazemId: "g" }, c2: { tipo: "NAO_ENTRA", armazemId: "g" } } }, "Ana", { c1: "Cabos", c2: "Serviços" });
  assert.equal(n.desde, "2026-12-01");
  assert.deepEqual(n.cats.c2, { tipo: "NAO_ENTRA", armazemId: null });
  assert.match(n.hist[0].t, /2026-12-01.*«Cabos»: Mercadoria.*«Serviços»: Não entra/);
  const m = SC.alterar(n, { cats: { c1: { tipo: "" } } }, "Rui", { c1: "Cabos" });
  assert.equal(m.cats.c1, undefined);
  assert.equal(SC.config(null).desde, SC.DATA_PADRAO);
});
