/** Teste de ponta a ponta: eliminar Requisição de Pagamento pela permissão (base de teste, API 4100). */
const fs = require("fs");
const path = require("path");
const url = fs.readFileSync(path.join(__dirname, ".teste-db-url"), "utf8").trim();
if (!/inforcliente_teste_fin/.test(url)) throw new Error("Não é a base de teste.");
process.env.DATABASE_URL = url;
const jwt = require("jsonwebtoken");
const { prisma } = require("../src/db");
const { config } = require("../src/config");
const { getEffectivePermissionsForUser } = require("../src/services/permissionResolver");
const R = [];
const ok = (n, c, i = "") => R.push(`${c ? "OK  " : "FALHA"} ${n}${i ? ` — ${i}` : ""}`);
const tok = (u) => jwt.sign({ sub: u.id, email: u.email, name: u.name, role: u.role, clientId: null }, config.jwtSecret, { expiresIn: "1h" });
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
  const users = await prisma.user.findMany({ where: { role: { not: "admin" } }, select: { id: true, email: true, name: true, role: true } });
  let com = null;
  let sem = null;
  for (const u of users) {
    const d = await getEffectivePermissionsForUser(u.id);
    const v = d?.effectiveMap?.["pedidosExtras:delete"];
    if (v === "true" && !com) com = u;
    if ((!v || v === "false") && !sem) sem = u;
    if (com && sem) break;
  }
  ok("há utilizador com e sem a permissão", com && sem, `com=${com?.role} sem=${sem?.role}`);
  const s = Date.now();
  let k = 0;
  const ped = (extra = {}) =>
    prisma.purchaseOrder.create({ data: { number: `E2E-DEL-${++k}-${s}`, type: "PEDIDO", status: "PENDENTE_APROVACAO", requestedByName: "E2E", description: "E2E eliminar", requestType: "SEDE", totalValue: 1000, ...extra } });

  const a = await ped();
  let r = await api(tok(sem), "POST", `/purchase-orders/${a.id}/delete-with-reason`, { reason: "teste sem permissão" });
  ok("sem a permissão: recusado (403)", r.s === 403, String(r.s));

  r = await api(tok(com), "POST", `/purchase-orders/${a.id}/delete-with-reason`, { reason: "x" });
  ok("motivo curto: recusado (400)", r.s === 400, String(r.s));

  r = await api(tok(com), "POST", `/purchase-orders/${a.id}/delete-with-reason`, { reason: "pedido duplicado" });
  ok("com a permissão (não admin): eliminado", r.s === 200, `${r.s} ${JSON.stringify(r.j).slice(0, 120)}`);
  const a2 = await prisma.purchaseOrder.findUnique({ where: { id: a.id }, include: { history: true } });
  ok("marcado como eliminado, com motivo e histórico", a2.deletedAt && a2.deletedReason === "pedido duplicado" && a2.history.some((h) => h.action === "ELIMINADO" && h.userName === com.name));

  const adm0 = await prisma.user.findFirst({ where: { role: "admin" } });
  r = await api(tok(adm0), "GET", `/finance/deleted-records`);
  const lista = Array.isArray(r.j) ? r.j : r.j?.items || r.j?.registos || r.j?.L || [];
  ok("aparece em Registos Apagados", JSON.stringify(r.j).includes(a.number), String(r.s));

  r = await api(tok(com), "POST", `/purchase-orders/${a.id}/delete-with-reason`, { reason: "outra vez" });
  ok("eliminar duas vezes: recusado (409)", r.s === 409, String(r.s));

  const b = await ped({ status: "EM_PAGAMENTO", paymentPlan: { create: { totalValue: 1000, installments: { create: [{ number: 1, amount: 500, dueDate: new Date(), paidAt: new Date(), status: "PAGO" }] } } } });
  r = await api(tok(com), "POST", `/purchase-orders/${b.id}/delete-with-reason`, { reason: "tem pagamentos" });
  ok("com pagamentos: recusado (409)", r.s === 409, `${r.s} ${r.j?.error || ""}`);

  const adm = await prisma.user.findFirst({ where: { role: "admin" } });
  const c = await ped();
  r = await api(tok(adm), "POST", `/purchase-orders/${c.id}/delete-with-reason`, { reason: "admin elimina" });
  ok("administrador continua a eliminar", r.s === 200, String(r.s));

  console.log(R.join("\n"));
  console.log(`${R.filter((x) => x.startsWith("OK")).length}/${R.length}`);
  await prisma.$disconnect();
})().catch(async (e) => {
  console.error(e);
  await prisma.$disconnect();
  process.exit(1);
});
