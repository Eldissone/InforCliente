/**
 * Teste de ponta a ponta das regras da secção 2.3 do plano v746 (só na base de teste, API na porta 4100):
 *  v705 pedido criado a partir da DSC fica pago — também por quem não regista pagamentos ·
 *  v727 comprovativo substituído no pagamento passa para o banco e para os outros pedidos da transferência ·
 *  v701 várias viaturas num pedido de Frota.
 */
const fs = require("fs");
const path = require("path");
const url = fs.readFileSync(path.join(__dirname, ".teste-db-url"), "utf8").trim();
if (!/inforcliente_teste_fin/.test(url)) throw new Error("Não é a base de teste.");
process.env.DATABASE_URL = url;
const jwt = require("jsonwebtoken");
const { prisma } = require("../src/db");
const { config } = require("../src/config");

const API = "http://localhost:4100";
const R = [];
const ok = (nome, cond, info = "") => R.push(`${cond ? "OK  " : "FALHA"} ${nome}${info ? ` — ${info}` : ""}`);
const tok = (u, role) => jwt.sign({ sub: u.id, email: u.email, name: u.name, role, clientId: null }, config.jwtSecret, { expiresIn: "1h" });
async function api(token, method, p, body, form) {
  const opts = { method, headers: { Authorization: `Bearer ${token}` } };
  if (form) opts.body = form;
  else if (body) {
    opts.headers["Content-Type"] = "application/json";
    opts.body = JSON.stringify(body);
  }
  const r = await fetch(API + p, opts);
  const t = await r.text();
  let j = t;
  try {
    j = JSON.parse(t);
  } catch {}
  return { s: r.status, j };
}
const ficheiro = (n) => new Blob([`%PDF-1.4 ${n} ${Date.now()}`], { type: "application/pdf" });

(async () => {
  const admin = await prisma.user.findFirst({ where: { role: "admin" } });
  const A = tok(admin, "admin");

  // ── v705: um utilizador que regista despesas mas não paga
  const outro = await prisma.user.findFirst({ where: { role: { notIn: ["admin", "financeiro"] } } });
  let T = A;
  let quem = "admin";
  if (outro) {
    T = tok(outro, outro.role);
    quem = `${outro.role}`;
  }
  const body = { date: "2026-12-02", responsible: "Teste E2E", lines: [{ description: "COMBUSTIVEL E2E", qty: 1, unitPrice: 5000, link: "novo" }] };
  let dsc = await api(T, "POST", "/finance/despesas-sc", body);
  if (dsc.s === 403 && T !== A) {
    quem = "admin (o outro utilizador não regista despesas)";
    T = A;
    dsc = await api(T, "POST", "/finance/despesas-sc", body);
  }
  ok("despesa sem comprovante registada", dsc.s === 201, `${dsc.s} ${quem}`);
  const cp = await api(T, "POST", `/finance/despesas-sc/${dsc.j.id}/criar-pedido`, {});
  const po = cp.j.pedido && (await prisma.purchaseOrder.findUnique({ where: { id: cp.j.pedido.id }, include: { history: true } }));
  ok("v705: pedido da DSC fica pago, sem aprovação", cp.s === 201 && po?.status === "CONCLUIDO", `${cp.s} ${po?.status} (${quem}) ${typeof cp.j === "object" ? cp.j.message || "" : ""}`);

  // ── v727: substituir o comprovativo de um pagamento ligado ao banco (repartido por dois pedidos)
  const mk = async (v, n) => {
    const r = await api(A, "POST", "/purchase-orders", { requestedByName: "E2E", description: n, requestType: "SEDE", paymentMode: "FORN", requiresQuote: false, supplierName: "Fornecedor E2E", items: [{ name: n, quantity: 1, unitPrice: v, vatPercent: 0 }] });
    await prisma.purchaseOrder.update({ where: { id: r.j.id }, data: { status: "APROVADO" } });
    return r.j;
  };
  const mov = await prisma.bankMovement.findFirst({ where: { direction: "SAIDA", purchaseOrderId: null, costAssigned: false, movementType: { not: "TRANSFERENCIA_INTERNA" }, amount: { gt: 1000 } }, orderBy: { movementDate: "desc" } });
  const v = Math.abs(Number(mov.amount));
  const a = await mk(Math.round(v * 60) / 100, "E2E TRANSF A");
  const b = await mk(Math.round((v - Math.round(v * 60) / 100) * 100) / 100, "E2E TRANSF B");
  const fd = new FormData();
  fd.append("movementId", mov.id);
  fd.append("allocations", JSON.stringify([{ orderId: a.id, amount: Math.round(v * 60) / 100 }, { orderId: b.id, amount: Math.round((v - Math.round(v * 60) / 100) * 100) / 100 }]));
  fd.append("comprovativo", ficheiro("antigo"), "comprovativo-antigo.pdf");
  const rc = await api(A, "POST", "/purchase-orders/bank-reconcile", null, fd);
  ok("conciliação repartida por dois pedidos", rc.s === 200, String(rc.s));
  const inst = (await prisma.purchasePaymentInstallment.findMany({ where: { paymentPlan: { purchaseOrderId: a.id }, status: "PAGO" } }))[0];
  const fe = new FormData();
  fe.append("cardLabel", "BFA C2");
  fe.append("reference", "TRF 99");
  fe.append("comprovativo", ficheiro("novo"), "comprovativo-novo.pdf");
  const ed = await api(A, "PATCH", `/purchase-orders/${a.id}/payments/${inst.id}`, null, fe);
  const inst2 = await prisma.purchasePaymentInstallment.findUnique({ where: { id: inst.id } });
  ok("editar o pagamento não perde a ligação ao banco", ed.s === 200 && String(inst2.notes).includes(`Movimento bancário ${mov.id}`), `${ed.s} «${inst2.notes}»`);
  const m2 = await prisma.bankMovement.findUnique({ where: { id: mov.id } });
  const nomes = (m2.attachments || []).map((x) => x.nome);
  ok("v727: o movimento fica com o comprovativo novo", nomes.includes("comprovativo-novo.pdf"), nomes.join(", "));
  const attA = await prisma.purchaseAttachment.findMany({ where: { requisition: { purchaseOrderId: a.id } } });
  const attB = await prisma.purchaseAttachment.findMany({ where: { requisition: { purchaseOrderId: b.id } } });
  ok("v727: o antigo sai do pedido; o novo fica", !attA.some((x) => x.fileName === "comprovativo-antigo.pdf") && attA.some((x) => x.fileName === "comprovativo-novo.pdf"), attA.map((x) => x.fileName).join(", "));
  ok("v727: o outro pedido da transferência troca o antigo pelo novo", attB.some((x) => x.fileName === "comprovativo-novo.pdf") && !attB.some((x) => x.fileName === "comprovativo-antigo.pdf"), attB.map((x) => x.fileName).join(", "));

  // ── v701: várias viaturas
  const fr = await api(A, "POST", "/purchase-orders", {
    requestedByName: "E2E",
    description: "E2E FROTA",
    requestType: "FROTA",
    paymentMode: "FORN",
    requiresQuote: false,
    supplierName: "Oficina E2E",
    typeData: { viatura: "LD-1 + LD-2", viaturas: [{ viatura: "LD-1", pct: 70, valor: 700 }, { viatura: "LD-2", pct: 30, valor: 300 }], viaturasModo: "pct", natureza: "Manutenção Corretiva" },
    items: [{ name: "REVISÃO", quantity: 1, unitPrice: 1000, vatPercent: 0 }],
  });
  const fo = fr.j?.id && (await prisma.purchaseOrder.findUnique({ where: { id: fr.j.id } }));
  ok("v701: pedido de Frota com duas viaturas", fr.s < 300 && fo?.typeData?.viaturas?.length === 2, `${fr.s}`);

  console.log(R.join("\n"));
  console.log(`\n${R.filter((x) => x.startsWith("OK")).length}/${R.length} OK`);
  await prisma.$disconnect();
})().catch(async (e) => {
  console.log(R.join("\n"));
  console.error("ERRO:", e.stack);
  await prisma.$disconnect();
  process.exit(1);
});
