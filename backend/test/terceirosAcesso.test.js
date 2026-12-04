const test = require("node:test");
const assert = require("node:assert/strict");
const { NOME_TIPO, rotaAntigaDeCriacao, exigirAlgumTipo, tiposSemPermissao, __test } = require("../src/services/terceiros/acesso");

/**
 * Terceiros num só formulário: permissões por tipo e rotas antigas fechadas.
 */
const { acoesDoTipo } = __test;

function resFalso() {
  return {
    statusCode: 200,
    headers: {},
    body: null,
    set(k, v) { this.headers[k] = v; return this; },
    status(c) { this.statusCode = c; return this; },
    json(b) { this.body = b; return this; },
  };
}

test("terceiros: os quatro tipos do protótipo têm nome", () => {
  assert.deepEqual(Object.keys(NOME_TIPO).sort(), ["CLIENTE", "FORNECEDOR", "GRUPO", "SOCIO"]);
});

test("terceiros: Cliente pede clientes:create (editar também clientes:edit)", () => {
  assert.deepEqual(acoesDoTipo("CLIENTE", false), [["clientes", "create"]]);
  assert.deepEqual(acoesDoTipo("CLIENTE", true), [["clientes", "create"], ["clientes", "edit"]]);
});

test("terceiros: Fornecedor, Grupo e Sócio pedem fornecedores:create ou manage (editar também edit)", () => {
  for (const t of ["FORNECEDOR", "GRUPO", "SOCIO"]) {
    assert.deepEqual(acoesDoTipo(t, false), [["fornecedores", "create"], ["fornecedores", "manage"]]);
    assert.ok(acoesDoTipo(t, true).some(([m, a]) => m === "fornecedores" && a === "edit"));
    assert.ok(!acoesDoTipo(t, true).some(([m]) => m === "clientes"), `${t} não depende de clientes`);
  }
});

test("terceiros: o Administrador tem todos os tipos", async () => {
  const req = { user: { sub: "1", role: "admin" } };
  assert.deepEqual(await tiposSemPermissao(req, Object.keys(NOME_TIPO)), []);
});

test("terceiros: rota antiga — 410 para quem não é admin", () => {
  const res = resFalso();
  let passou = false;
  rotaAntigaDeCriacao()({ user: { sub: "2", role: "operador" } }, res, () => { passou = true; });
  assert.equal(passou, false);
  assert.equal(res.statusCode, 410);
  assert.equal(res.body.error, "USE_NOVO_TERCEIRO");
});

test("terceiros: rota antiga — o admin passa com aviso de rota obsoleta", () => {
  const res = resFalso();
  let passou = false;
  rotaAntigaDeCriacao()({ user: { sub: "1", role: "admin" } }, res, () => { passou = true; });
  assert.equal(passou, true);
  assert.equal(res.headers.Deprecation, "true");
});

test("terceiros: ficha sem sessão responde 401", async () => {
  const res = resFalso();
  let passou = false;
  await exigirAlgumTipo()({ user: null }, res, () => { passou = true; });
  assert.equal(passou, false);
  assert.equal(res.statusCode, 401);
});
