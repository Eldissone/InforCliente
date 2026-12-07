/** Teste de ponta a ponta: componente salarial na conciliação (base de teste, API 4100). */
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
let T = "";
async function api(method, p, body, form) {
  const headers = { Authorization: `Bearer ${T}` };
  let b;
  if (form) {
    b = new FormData();
    Object.entries(form).forEach(([k, v]) => b.append(k, v));
  } else if (body) {
    headers["Content-Type"] = "application/json";
    b = JSON.stringify(body);
  }
  const r = await fetch(`http://localhost:4100${p}`, { method, headers, body: b });
  const t = await r.text();
  let j = t;
  try {
    j = JSON.parse(t);
  } catch {}
  return { s: r.status, j };
}

(async () => {
  const admin = await prisma.user.findFirst({ where: { role: "admin" } });
  T = jwt.sign({ sub: admin.id, email: admin.email, name: admin.name, role: "admin", clientId: null }, config.jwtSecret, { expiresIn: "1h" });
  const s = Date.now();
  const card = await prisma.pettyCashCard.findFirst();
  const st = await prisma.bankStatement.create({ data: { name: `E2E extrato ${s}`, ...(card ? { cardId: card.id } : {}) } }).catch(async () => prisma.bankStatement.findFirst());
  const mk = (desc, valor) => prisma.bankMovement.create({ data: { statementId: st.id, cardId: card?.id || null, direction: "SAIDA", amount: valor, movementDate: new Date(), description: desc } });
  let k = 0;
  const ped = (sub, valor) =>
    prisma.purchaseOrder.create({
      data: { number: `E2E-SAL-${++k}-${s}`, type: "PEDIDO", status: "APROVADO", requestedByName: "E2E", description: `${sub} E2E`, requestType: "PESSOAL", totalValue: valor, typeData: { sub, mes: "2026-07", linhas: [{ nome: "ANA", valor }] }, items: { create: [{ name: `${sub.toUpperCase()} JULHO`, quantity: 1, unit: "UN", unitPrice: valor, totalPrice: valor }] } },
    });

  const m1 = await mk("TRF SUBSIDIO DE FERIAS JUL", 500000);
  const p1 = await ped("Salário", 500000);
  let c = await api("GET", `/purchase-orders/bank-candidates?movementId=${m1.id}&todos=1&q=${encodeURIComponent(p1.number)}`);
  ok("candidatos: componente proposta pela descrição e o pedido marcado como salário", c.j.componenteProposto === "Subsídio de Férias" && c.j.items?.find((x) => x.id === p1.id)?.salario === true, `${c.s} ${c.j.componenteProposto}`);
  let r = await api("POST", `/purchase-orders/${p1.id}/bank-link`, null, { movementId: m1.id, registarPagamento: "0" });
  let mv = await prisma.bankMovement.findUnique({ where: { id: m1.id } });
  ok("sem escolha: fica a proposta (Subsídio de Férias)", r.s === 200 && mv.salaryComponent === "Subsídio de Férias", `${r.s} ${JSON.stringify(r.j).slice(0, 160)} ${mv.salaryComponent}`);
  ok("o histórico do movimento diz a componente", (mv.reconciliationLog || []).some((h) => /^Subsídio de Férias · Pedido/.test(h.t || "")));

  const m2 = await mk("TRF SALARIOS JUL", 300000);
  const p2 = await ped("Salário", 300000);
  r = await api("POST", "/purchase-orders/bank-reconcile", null, { movementId: m2.id, allocations: JSON.stringify([{ orderId: p2.id, amount: 300000, linkOnly: true }]), componente: "Salários em Atraso" });
  mv = await prisma.bankMovement.findUnique({ where: { id: m2.id } });
  ok("repartição: a componente escolhida prevalece", r.s === 200 && mv.salaryComponent === "Salários em Atraso", `${r.s} ${JSON.stringify(r.j).slice(0, 160)}`);

  const m3 = await mk("ADIANTAMENTO SUB FERIAS", 50000);
  const p3 = await ped("Adiantamento", 50000);
  r = await api("POST", `/purchase-orders/${p3.id}/bank-link`, null, { movementId: m3.id, registarPagamento: "0", componente: "Salário" });
  mv = await prisma.bankMovement.findUnique({ where: { id: m3.id } });
  ok("adiantamento: sem componente", r.s === 200 && mv.salaryComponent === null);

  r = await api("DELETE", `/purchase-orders/${p1.id}/bank-link/${m1.id}`);
  mv = await prisma.bankMovement.findUnique({ where: { id: m1.id } });
  ok("desconciliar limpa a componente", mv.purchaseOrderId === null && mv.salaryComponent === null, `${r.s} ${JSON.stringify(r.j).slice(0, 160)}`);

  console.log(R.join("\n"));
  console.log(`\n${R.filter((z) => z.startsWith("OK")).length}/${R.length} OK`);
  await prisma.$disconnect();
})().catch(async (er) => {
  console.log(R.join("\n"));
  console.error("ERRO:", er.stack);
  await prisma.$disconnect();
  process.exit(1);
});
