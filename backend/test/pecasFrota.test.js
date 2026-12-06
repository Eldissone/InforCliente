const test = require("node:test");
const assert = require("node:assert/strict");
const PF = require("../src/services/fleet/pecasFrota");

test("Peças: a primeira gravação tira do Armazém da Frota o que as linhas pedem", () => {
  const L = PF.acerto({ code: "OS-1", armazemId: "wf", matricula: "LD-1", movimentos: [], linhas: [{ produtoId: "p1", qtd: 2 }, { produtoId: "p1", qtd: 1 }, { desc: "fora de stock", qtd: 5 }] });
  assert.deepEqual(L, [{ warehouseId: "wf", productId: "p1", type: "EXIT", quantity: 3, notes: "Consumo na viatura LD-1", reference: "OS-1" }]);
});

test("Peças: editar acerta só a diferença; o que sobra volta ao armazém de onde saiu", () => {
  const mov = [{ type: "EXIT", warehouseId: "wa", productId: "p1", quantity: 3 }, { type: "EXIT", warehouseId: "wa", productId: "p2", quantity: 1 }];
  const L = PF.acerto({ code: "OS-1", armazemId: "wf", movimentos: mov, linhas: [{ produtoId: "p1", qtd: 5 }] });
  assert.deepEqual(
    L.map((x) => [x.type, x.warehouseId, x.productId, x.quantity]),
    [
      ["EXIT", "wf", "p1", 2],
      ["RETURN", "wa", "p2", 1],
    ]
  );
  assert.equal(PF.acerto({ code: "OS-1", armazemId: "wf", movimentos: mov, linhas: [{ produtoId: "p1", qtd: 3 }, { produtoId: "p2", qtd: 1 }] }).length, 0, "sem mudanças, sem movimentos");
  // apagar: devolve tudo
  const D = PF.acerto({ code: "OS-1", armazemId: "wf", movimentos: [...mov, { type: "RETURN", warehouseId: "wa", productId: "p1", quantity: 1 }], linhas: [] });
  assert.deepEqual(D.map((x) => [x.type, x.productId, x.quantity]), [["RETURN", "p1", 2], ["RETURN", "p2", 1]]);
});

test("Peças: sem Armazém da Frota não dá saída; armazém por defeito pelo nome", () => {
  assert.throws(() => PF.acerto({ code: "OS-1", armazemId: null, movimentos: [], linhas: [{ produtoId: "p", qtd: 1 }] }), /Armazém da Frota/);
  assert.equal(PF.armazemPorDefeito({}, [{ id: "a", name: "Central" }, { id: "b", name: "Armazém da Frota" }]), "b");
  assert.equal(PF.armazemPorDefeito({ armazemId: "a" }, [{ id: "a", name: "Central" }]), "a");
  assert.equal(PF.armazemPorDefeito({ armazemId: "x" }, [{ id: "a", name: "Central" }]), null);
});
