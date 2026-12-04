const test = require("node:test");
const assert = require("node:assert/strict");
const { buildDefaultPermissions, PAGE_ROUTE_GUARDS } = require("../src/config/permissionsCatalog");

/**
 * RH-0 / RH-1: os salários e a ficha do RH são sensíveis. Por omissão só o
 * Administrador tem acesso; nenhum outro perfil (nem a Leitura, que vê o resto)
 * recebe RH sem alguém o dar explicitamente.
 */
test("RH: por omissão só o admin tem acesso (view, edit, ver_salarios, menu)", () => {
  const rows = buildDefaultPermissions().filter((r) => r.module === "rh" || (r.module === "navlinks" && r.action === "nav_rh"));
  assert.ok(rows.length > 0, "o módulo rh existe no catálogo");
  for (const r of rows) {
    if (r.role === "admin") assert.equal(r.allowed, "true", `admin ${r.module}:${r.action}`);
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
