const test = require("node:test");
const assert = require("node:assert/strict");
const F = require("../src/services/stock/ferramentas");

const it = (o = {}) => ({ status: "AVAILABLE", warehouseId: "g", projectId: null, responsibleName: null, ...o });

test("S5: filtros Em uso · Avariadas · Abatidas", () => {
  assert.equal(F.grupo("ASSIGNED"), "uso");
  assert.equal(F.grupo("BROKEN"), "avariadas");
  assert.equal(F.grupo("RETIRED"), "abatidas");
  assert.equal(F.grupo("LOST"), "abatidas");
});

test("S5: transferir para uma obra fica em uso, com o responsável", () => {
  const r = F.aplicar(it(), { acao: "TRANSFERIR", obraId: "o1", armazemDaObra: "wo", responsavel: "João" }, { origem: "Geral", destino: "Obra X" });
  assert.deepEqual({ w: r.data.warehouseId, p: r.data.projectId, s: r.data.status, r: r.data.responsibleName }, { w: "wo", p: "o1", s: "ASSIGNED", r: "João" });
  assert.match(r.registo.t, /Geral → Obra X · responsável João/);
  const v = F.aplicar(it({ status: "ASSIGNED", warehouseId: "wo", projectId: "o1" }), { acao: "TRANSFERIR", armazemId: "g" });
  assert.equal(v.data.status, "AVAILABLE");
  assert.throws(() => F.aplicar(it(), { acao: "TRANSFERIR", obraId: "o1" }), /não tem armazém/);
  assert.throws(() => F.aplicar(it(), { acao: "TRANSFERIR", armazemId: "g" }), /já está neste local/);
  assert.throws(() => F.aplicar(it({ status: "BROKEN" }), { acao: "TRANSFERIR", armazemId: "x" }), /avariada/);
});

test("S5: avaria e reparação, com o motivo", () => {
  assert.throws(() => F.aplicar(it(), { acao: "AVARIA" }), /Descreva/);
  assert.equal(F.aplicar(it(), { acao: "AVARIA", motivo: "motor queimado" }).data.status, "BROKEN");
  assert.throws(() => F.aplicar(it(), { acao: "REPARADA" }), /não está avariada/);
  assert.equal(F.aplicar(it({ status: "BROKEN", projectId: "o1" }), { acao: "REPARADA" }).data.status, "ASSIGNED");
});

test("S5: baixa com motivo; abatida não se movimenta mais", () => {
  assert.throws(() => F.aplicar(it(), { acao: "BAIXA" }), /motivo da baixa/);
  assert.equal(F.aplicar(it(), { acao: "BAIXA", motivo: "fim de vida" }).data.status, "RETIRED");
  assert.equal(F.aplicar(it(), { acao: "BAIXA", motivo: "roubada na obra", tipoBaixa: "PERDIDA" }).data.status, "LOST");
  assert.throws(() => F.aplicar(it({ status: "RETIRED" }), { acao: "TRANSFERIR", armazemId: "x" }), /já foi abatida/);
  assert.equal(F.juntar([], { a: "Avaria", t: "x" }, "Ana")[0].por, "Ana");
});
