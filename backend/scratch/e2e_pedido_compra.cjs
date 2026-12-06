/**
 * Teste de ponta a ponta do Pedido de Compra (só na base de teste, API na porta 4100).
 */
const fs = require("fs");
const path = require("path");
const url = fs.readFileSync(path.join(__dirname, ".teste-db-url"), "utf8").trim();
if (!/inforcliente_teste_fin/.test(url)) throw new Error("Não é a base de teste.");
process.env.DATABASE_URL = url;
const jwt = require("jsonwebtoken");
const { prisma } = require("../src/db");
const { config } = require("../src/config");

const R = [];
const ok = (n, c, i = "") => R.push(`${c ? "OK  " : "FALHA"} ${n}${i ? ` — ${i}` : ""}`);
const tok = (u, role) => jwt.sign({ sub: u.id, email: u.email, name: u.name, role, clientId: null }, config.jwtSecret, { expiresIn: "1h" });
async function api(T, method, p, body) {
  const r = await fetch(`http://localhost:4100${p}`, { method, headers: { Authorization: `Bearer ${T}`, "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  const t = await r.text();
  let j = t;
  try {
    j = JSON.parse(t);
  } catch {}
  return { s: r.status, j };
}

(async () => {
  const admin = await prisma.user.findFirst({ where: { role: "admin" } });
  const A = tok(admin, "admin");
  // um utilizador fora das Compras e sem editar o Financeiro (para testar as permissões)
  const { checkUserPermission } = require("../src/services/permissionResolver");
  let op = null;
  for (const u of await prisma.user.findMany({ where: { role: { notIn: ["admin", "cliente"] }, clientId: null }, take: 200 })) {
    const t = await Promise.all([["logistica", "edit"], ["stock", "manage"], ["financeiro", "edit"]].map(([m, a]) => checkUserPermission(u.id, u.role, m, a, "GET")));
    if (t.every((x) => x.allowed !== "true")) {
      op = u;
      break;
    }
  }
  const O = op ? tok(op, op.role) : null;
  const obra = await prisma.project.findFirst({ where: { active: true } });

  // um operador (fora das Compras) faz o pedido
  const T = O || A;
  const sem = await api(T, "POST", "/compras/pedidos", { area: "OBRA", items: [{ desc: "CABO 16MM", q: 100, un: "M" }] });
  ok("sem obra é recusado", sem.s === 400, sem.j.message);
  const c = await api(T, "POST", "/compras/pedidos", { area: "OBRA", projectId: obra.id, urgent: true, neededBy: "2026-12-20", justification: "Ramal novo", items: [{ desc: "CABO 16MM", q: 100, un: "M" }, { desc: "LIGADOR", q: 20 }] });
  const p = c.j.pedido;
  ok(`pedido criado (${op ? `por ${op.role}, fora das Compras` : "admin"})`, c.s === 201 && /^CP-\d{4}-\d{4}$/.test(p.number) && p.phase === "PEDIDO" && p.title === "CABO 16MM", `${c.s} ${p?.number}`);
  const ed = await api(T, "PATCH", `/compras/pedidos/${p.id}`, { area: "OBRA", projectId: obra.id, urgent: true, title: "Cabo para ramal", items: [{ desc: "CABO 16MM", q: 120, un: "M" }, { desc: "LIGADOR", q: 20 }] });
  ok("quem pediu altera na fase Pedido", ed.s === 200 && ed.j.pedido.items[0].q === 120);
  if (O) {
    const cot = await api(O, "POST", `/compras/pedidos/${p.id}/acao`, { acao: "cotar" });
    ok("o operador não pede cotação (só as Compras)", cot.s === 403, String(cot.s));
  }
  const m1 = await api(T, "POST", `/compras/pedidos/${p.id}/mensagem`, { texto: "É para segunda-feira, por favor." });
  ok("conversa: mensagem do requisitante", m1.s === 200 && m1.j.pedido.mensagemPorResponder === true);
  const lst = await api(A, "GET", "/compras/pedidos");
  ok("painel: pedido novo, mensagem por responder", lst.s === 200 && lst.j.alertas.novos.includes(p.id) && lst.j.alertas.mensagens.includes(p.id));

  const ct = await api(A, "POST", `/compras/pedidos/${p.id}/acao`, { acao: "cotar" });
  const needs = await prisma.workNeed.findMany({ where: { purchaseRequestId: p.id } });
  ok("pedir cotação: fase Em Cotação e 2 necessidades nas Cotações", ct.s === 200 && ct.j.pedido.phase === "EM_COTACAO" && needs.length === 2 && needs.every((n) => n.status === "IN_QUOTATION" && n.priority === "ALTA" && n.projectId === obra.id), `${ct.s} ${needs.length}`);
  const ed2 = await api(T, "PATCH", `/compras/pedidos/${p.id}`, { area: "SEDE", items: [{ desc: "X", q: 1 }] });
  ok("em cotação já não se altera", ed2.s === 409);
  const cn0 = await api(T, "POST", `/compras/pedidos/${p.id}/acao`, { acao: "cancelar" });
  ok("cancelar sem motivo é recusado", cn0.s === 400);
  const cn = await api(T, "POST", `/compras/pedidos/${p.id}/acao`, { acao: "cancelar", motivo: "Já não é preciso" });
  ok("quem pediu cancela, com motivo", cn.s === 200 && cn.j.pedido.phase === "CANCELADO" && cn.j.pedido.history.some((h) => /Já não é preciso/.test(h.t)));

  const cli = await prisma.user.findFirst({ where: { role: "cliente" } });
  if (cli) {
    const cr = await api(tok(cli, "cliente"), "POST", "/compras/pedidos", { area: "SEDE", items: [{ desc: "X", q: 1 }] });
    ok("um cliente (portal) não faz pedidos de compra", cr.s === 403, String(cr.s));
  }

  // configurações
  const cf = await api(A, "GET", "/compras/pedidos/config");
  ok("configurações por omissão", cf.s === 200 && cf.j.esc.length === 3 && cf.j.pesos.preco === 40);
  const bad = await api(A, "PUT", "/compras/pedidos/config", { pesos: { preco: 50, prazo: 25, cred: 20, qual: 15 } });
  ok("pesos que não somam 100 são recusados", bad.s === 400, bad.j.message);
  const put = await api(A, "PUT", "/compras/pedidos/config", { taxaMes: 2.5 });
  const cf2 = await api(A, "GET", "/compras/pedidos/config");
  ok("gravar com histórico", put.s === 200 && cf2.j.taxaMes === 2.5 && cf2.j.hist.length === 1);
  if (O) {
    const no = await api(O, "PUT", "/compras/pedidos/config", { taxaMes: 1 });
    ok("o operador não altera as configurações", no.s === 403, String(no.s));
  }

  console.log(R.join("\n"));
  console.log(`\n${R.filter((z) => z.startsWith("OK")).length}/${R.length} OK`);
  await prisma.$disconnect();
})().catch(async (e) => {
  console.log(R.join("\n"));
  console.error("ERRO:", e.stack);
  await prisma.$disconnect();
  process.exit(1);
});
