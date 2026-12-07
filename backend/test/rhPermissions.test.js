const test = require("node:test");
const assert = require("node:assert/strict");
const { buildDefaultPermissions, PAGE_ROUTE_GUARDS } = require("../src/config/permissionsCatalog");

/**
 * RH-0 / RH-1: os salários e a ficha do RH são sensíveis. Por omissão só o
 * Administrador tem acesso; nenhum outro perfil (nem a Leitura, que vê o resto)
 * recebe RH sem alguém o dar explicitamente.
 */
test("RH: por omissão só o admin e o perfil rh têm acesso (view, edit, ver_salarios, menu)", () => {
  const rows = buildDefaultPermissions().filter((r) => r.module === "rh" || (r.module === "navlinks" && r.action === "nav_rh"));
  assert.ok(rows.length > 0, "o módulo rh existe no catálogo");
  for (const r of rows) {
    if (r.role === "admin") assert.equal(r.allowed, "true", `admin ${r.module}:${r.action}`);
    else if (r.role === "rh") continue;
    else assert.equal(r.allowed, "false", `${r.role} ${r.module}:${r.action} tem de ficar fechado`);
  }
  const acoes = new Set(rows.filter((r) => r.module === "rh").map((r) => r.action));
  for (const a of ["view", "edit", "ver_salarios"]) assert.ok(acoes.has(a), `ação rh:${a}`);
});

test("RH: a página R1 Funcionários está guardada por rh:view", () => {
  const g = PAGE_ROUTE_GUARDS.find((x) => x.route === "/rh/funcionarios");
  assert.ok(g, "rota /rh/funcionarios no catálogo");
  assert.equal(g.module, "rh");
  assert.equal(g.action, "view");
});

test("Perfil rh: área RH com salários, pessoal e criar pedidos — sem Financeiro", () => {
  const { defaultAllowedFor, ROLES, ROLE_LABELS } = require("../src/config/permissionsCatalog");
  assert.ok(ROLES.includes("rh"));
  assert.equal(ROLE_LABELS.rh, "Recursos Humanos");
  assert.equal(defaultAllowedFor("rh", "rh", "view"), "true");
  assert.equal(defaultAllowedFor("rh", "rh", "ver_salarios"), "true");
  assert.equal(defaultAllowedFor("rh", "navlinks", "nav_rh"), "true");
  assert.equal(defaultAllowedFor("rh", "cadastros", "edit"), "true");
  assert.equal(defaultAllowedFor("rh", "pedidosExtras", "create"), "true");
  assert.equal(defaultAllowedFor("rh", "pedidosExtras", "approve"), "false");
  assert.equal(defaultAllowedFor("rh", "financeiro", "view"), "false");
  assert.equal(defaultAllowedFor("rh", "obras", "view"), "false");
});

test("RH-2: o que conta como pedido do RH, tipo e mês", () => {
  const { __test: R } = require("../src/routes/rh");
  assert.equal(R.ePedidoRh({ requestType: "PESSOAL", typeData: {} }), true);
  assert.equal(R.ePedidoRh({ requestType: "IMPOSTOS", typeData: { tipo: "IRT" } }), true);
  assert.equal(R.ePedidoRh({ requestType: "IMPOSTOS", typeData: { tipo: "INSS" } }), true);
  assert.equal(R.ePedidoRh({ requestType: "IMPOSTOS", typeData: { tipo: "IVA" } }), false, "IVA é do Financeiro");
  assert.equal(R.ePedidoRh({ requestType: "SEDE", typeData: {} }), false);
  assert.equal(R.tipoDe({ requestType: "PESSOAL", typeData: { sub: "Adiantamento" } }), "Adiantamento");
  assert.equal(R.tipoDe({ requestType: "PESSOAL", typeData: { sub: "SUBCONTRATADOS" } }), "Subcontratado");
  assert.equal(R.tipoDe({ requestType: "PESSOAL", typeData: { sub: "Salário" } }), "Salário");
  assert.equal(R.tipoDe({ requestType: "IMPOSTOS", typeData: { tipo: "IRT-B" } }), "IRT");
  assert.equal(R.situacaoDe("POR_APROVAR"), "Por aprovar");
  assert.equal(R.situacaoDe("ATRASADO"), "Atrasado", "plano v746: o Atrasado é uma situação própria, como no protótipo");
  assert.equal(R.situacaoDe("EM_ABERTO"), "Por pagar");
  assert.equal(R.situacaoDe("CANCELADO"), "Rejeitado");
  assert.equal(R.mesDe({ typeData: { mes: "2026-11" } }), "2026-11");
  assert.equal(R.mesDe({ typeData: {}, dueDate: new Date("2026-10-15T00:00:00Z") }), "2026-10");
});
