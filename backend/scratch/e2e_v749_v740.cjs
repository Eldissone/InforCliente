/**
 * Teste de ponta a ponta (só na base de teste, API na porta 4100 — scratch/apiTeste.js):
 *  v749 conciliar pedido por aprovar · v740 desconciliar desfaz tudo · v749 pedido já pago ·
 *  v732 comprovativo no movimento · v734 devolução ligada a várias saídas · v747 fatura sem obra.
 */
const fs = require("fs");
const path = require("path");
const url = fs.readFileSync(path.join(__dirname, ".teste-db-url"), "utf8").trim();
if (!/inforcliente_teste_fin/.test(url)) throw new Error("Não é a base de teste.");
process.env.DATABASE_URL = url;
const jwt = require("jsonwebtoken");
const { prisma } = require("../src/db");
const { Prisma } = require("@prisma/client");
const { config } = require("../src/config");

const API = "http://localhost:4100";
let TOKEN = "";
const R = [];
const ok = (nome, cond, info = "") => R.push(`${cond ? "OK  " : "FALHA"} ${nome}${info ? ` — ${info}` : ""}`);

async function api(method, p, body, form) {
  const opts = { method, headers: { Authorization: `Bearer ${TOKEN}` } };
  if (form) opts.body = form;
  else if (body) {
    opts.headers["Content-Type"] = "application/json";
    opts.body = JSON.stringify(body);
  }
  const r = await fetch(API + p, opts);
  const t = await r.text();
  let j = null;
  try {
    j = JSON.parse(t);
  } catch {
    j = t;
  }
  return { s: r.status, j };
}
const ficheiro = (nome) => new Blob([`%PDF-1.4 teste ${nome} ${Date.now()}`], { type: "application/pdf" });

async function novoPedido(valor, nome) {
  const r = await api("POST", "/purchase-orders", {
    requestedByName: "Teste E2E",
    description: nome,
    requestType: "SEDE",
    paymentMode: "FORN",
    requiresQuote: false,
    supplierName: "Fornecedor Teste E2E",
    items: [{ name: nome, quantity: 1, unitPrice: valor, vatPercent: 0 }],
  });
  if (r.s >= 300) throw new Error(`criar pedido: ${r.s} ${JSON.stringify(r.j).slice(0, 300)}`);
  return r.j;
}

(async () => {
  const user = await prisma.user.findFirst({ where: { role: "admin" } });
  TOKEN = jwt.sign({ sub: user.id, email: user.email, name: user.name, role: "admin", clientId: null }, config.jwtSecret, { expiresIn: "1h" });

  // ── v749 conciliar pedido por aprovar + v740 desconciliar
  const mov = await prisma.bankMovement.findFirst({ where: { direction: "SAIDA", purchaseOrderId: null, costAssigned: false, movementType: { not: "TRANSFERENCIA_INTERNA" } }, orderBy: { movementDate: "desc" } });
  const valor = Math.abs(Number(mov.amount));
  const p1 = await novoPedido(valor, "E2E CONCILIAR POR APROVAR");
  const st1 = await prisma.purchaseOrder.findUnique({ where: { id: p1.id }, select: { status: true } });
  ok("pedido novo fica por aprovar", ["PENDENTE_APROVACAO", "PENDENTE_REQUISICAO"].includes(st1.status), st1.status);
  const cand = await api("GET", `/purchase-orders/bank-candidates?movementId=${mov.id}&q=${encodeURIComponent(p1.number)}&todos=1`);
  ok("aparece na lista da conciliação como «por aprovar»", (cand.j.items || []).some((x) => x.id === p1.id && x.porAprovar));
  const fd = new FormData();
  fd.append("movementId", mov.id);
  fd.append("registarPagamento", "1");
  fd.append("comprovativo", ficheiro("cp1"), "comprovativo-e2e.pdf");
  const lk = await api("POST", `/purchase-orders/${p1.id}/bank-link`, null, fd);
  const d1 = await prisma.purchaseOrder.findUnique({ where: { id: p1.id }, include: { approvals: true, paymentPlan: { include: { installments: true } } } });
  ok("conciliar aprova e paga", lk.s === 200 && d1.status === "CONCLUIDO", `${lk.s} ${d1.status}`);
  ok("aprovação dispensada registada", d1.approvals.some((a) => /banco confirma/.test(a.observations || "")));
  const m1 = await prisma.bankMovement.findUnique({ where: { id: mov.id } });
  ok("comprovativo também no movimento (v732)", (m1.attachments || []).length === 1 && m1.attachments[0].pedidoId === p1.id);
  const pv = await api("GET", `/purchase-orders/${p1.id}/bank-link/${mov.id}/desfazer`);
  ok("pré-visualização do desfazer", pv.s === 200 && pv.j.resumo.length >= 2, pv.j.resumo?.join(" | "));
  const un = await api("DELETE", `/purchase-orders/${p1.id}/bank-link/${mov.id}`);
  const d2 = await prisma.purchaseOrder.findUnique({ where: { id: p1.id }, include: { approvals: true, paymentPlan: { include: { installments: true } } } });
  const m2 = await prisma.bankMovement.findUnique({ where: { id: mov.id } });
  ok("desconciliar desfaz o pagamento", un.s === 200 && d2.paymentPlan.installments.every((i) => i.status !== "PAGO"), d2.paymentPlan.installments.map((i) => i.status).join(","));
  ok("volta a por aprovar e perde a aprovação dispensada", d2.status === "PENDENTE_APROVACAO" && !d2.approvals.some((a) => /banco confirma/.test(a.observations || "")), d2.status);
  ok("o movimento fica livre e sem o comprovativo", !m2.purchaseOrderId && (m2.attachments || []).length === 0);
  const un2 = await api("DELETE", `/purchase-orders/${p1.id}/bank-link/${mov.id}`);
  ok("v740 ponto 1: desfazer outra vez (vista desatualizada) é recusado", un2.s === 404, String(un2.s));

  // ── pagamento já registado no Centro de Pagamentos + ligado: desconciliar mantém o pagamento
  const p3 = await novoPedido(valor, "E2E JA PAGO ANTES");
  await prisma.purchaseOrder.update({ where: { id: p3.id }, data: { status: "APROVADO" } });
  const card = await prisma.pettyCashCard.findFirst({ where: { active: true } });
  const fdp = new FormData();
  fdp.append("paidAmount", String(valor));
  fdp.append("cardId", card.id);
  const pay = await api("POST", `/purchase-orders/${p3.id}/pay`, null, fdp);
  const fd3 = new FormData();
  fd3.append("movementId", mov.id);
  fd3.append("allocations", JSON.stringify([{ orderId: p3.id, amount: valor, linkOnly: true }]));
  const rc = await api("POST", "/purchase-orders/bank-reconcile", null, fd3);
  const un3 = await api("DELETE", `/purchase-orders/${p3.id}/bank-link/${mov.id}`);
  const d3 = await prisma.purchaseOrder.findUnique({ where: { id: p3.id }, include: { paymentPlan: { include: { installments: true } } } });
  ok("pagamento registado antes fica ao desconciliar", pay.s === 200 && rc.s === 200 && un3.s === 200 && d3.status === "CONCLUIDO" && d3.paymentPlan.installments.some((i) => i.status === "PAGO" && !String(i.notes || "").includes("Movimento bancário")), `${pay.s}/${rc.s}/${un3.s} ${d3.status}`);

  // ── v749 pedido criado já pago
  const p2 = await novoPedido(1234.5, "E2E JA PAGO");
  const fd2 = new FormData();
  fd2.append("cardId", card.id);
  fd2.append("paidAt", "2026-12-01");
  fd2.append("reference", "TRF 1");
  fd2.append("comprovativo", ficheiro("cp2"), "comprovativo-ja-pago.pdf");
  const jp = await api("POST", `/purchase-orders/${p2.id}/ja-pago`, null, fd2);
  const d4 = await prisma.purchaseOrder.findUnique({ where: { id: p2.id }, include: { approvals: true } });
  ok("pedido com comprovativo fica pago sem aprovação", jp.s === 200 && d4.status === "CONCLUIDO" && d4.approvals.some((a) => /comprovativo de pagamento/.test(a.observations || "")), `${jp.s} ${d4.status}`);

  // ── v732 comprovativo do movimento (entrada → recebimento)
  const ent = await prisma.bankMovement.findFirst({ where: { direction: "ENTRADA", movementType: "OUTRO", refundLink: { equals: Prisma.DbNull } }, orderBy: { movementDate: "desc" } });
  const fdc = new FormData();
  fdc.append("comprovativo", ficheiro("rec"), "recibo-e2e.pdf");
  const cp = await api("POST", `/finance/bank-movements/${ent.id}/comprovativos`, null, fdc);
  ok("comprovativo de recebimento na entrada", cp.s === 200 && cp.j.attachments[0]?.tipo === "Comprovativo de Recebimento");
  const docs = await api("GET", "/finance/documentos");
  ok("entra na Gestão Documental", (docs.j.docs || []).some((d) => d.movId === ent.id && d.tipo === "Comprovativo de Recebimento"));
  const cpd = await api("DELETE", `/finance/bank-movements/${ent.id}/comprovativos`, { url: cp.j.attachments[0].url });
  ok("retirar o comprovativo", cpd.s === 200 && cpd.j.attachments.length === 0);

  // ── v734 devolução ligada a duas saídas (a mais, com justificação)
  const S2 = await prisma.bankMovement.findMany({ where: { direction: "SAIDA", movementType: { not: "TRANSFERENCIA_INTERNA" }, movementDate: { lte: ent.movementDate } }, orderBy: { movementDate: "desc" }, take: 2 });
  const sem = await api("POST", `/finance/bank-movements/${ent.id}/devolucao`, { saidas: S2.map((s) => s.id) });
  const soma = S2.reduce((a, s) => a + Math.abs(Number(s.amount)), 0);
  const precisaNota = Math.abs(Number(ent.amount)) - soma > 0.5;
  const dv = await api("POST", `/finance/bank-movements/${ent.id}/devolucao`, { saidas: S2.map((s) => s.id), nota: "Ficou no cartão de fundo de maneio" });
  const e2 = await prisma.bankMovement.findUnique({ where: { id: ent.id } });
  ok("devolução: sem justificação recusa quando é a mais", !precisaNota || sem.s === 400, String(sem.s));
  ok("devolução ligada e entrada passa a Reembolso", dv.s === 200 && e2.refundLink && e2.movementType === "REEMBOLSO", `${dv.s} ${JSON.stringify(dv.j).slice(0, 160)}`);
  const dvd = await api("DELETE", `/finance/bank-movements/${ent.id}/devolucao`);
  ok("desfazer a devolução", dvd.s === 200);

  // ── v747 fatura sem obra
  const cli = await prisma.client.findFirst();
  const fat = await api("POST", "/finance/invoices", { businessArea: "VENDA", clientId: cli.id, currency: "AOA", docNumber: `E2E-${Date.now()}`, docDate: "2026-12-01", grossAmount: 1000, vatPercent: 14, withholdingPercent: 0 });
  ok("fatura de Venda sem obra", fat.s === 201 && !fat.j.invoice.projectId && fat.j.invoice.semObra && fat.j.invoice.invoiceType === "FU", `${fat.s} ${JSON.stringify(fat.j).slice(0, 160)}`);
  const lst = await api("GET", "/finance/invoices");
  ok("lista de faturas com a fatura sem obra", (lst.j.items || []).some((i) => i.id === fat.j.invoice?.id));
  for (const u of ["/finance/receivables", "/finance/business-areas", "/finance/client-accounts"]) {
    const x = await api("GET", u);
    ok(`ecrã ${u} com a fatura sem obra`, x.s === 200, String(x.s));
  }
  const pt = await api("PATCH", `/finance/invoices/${fat.j.invoice.id}`, { grossAmount: 1500 });
  ok("editar a fatura sem obra", pt.s === 200 && pt.j.invoice.grossAmount === 1500, String(pt.s));

  console.log(R.join("\n"));
  console.log(`\n${R.filter((x) => x.startsWith("OK")).length}/${R.length} OK`);
  await prisma.$disconnect();
})().catch(async (e) => {
  console.log(R.join("\n"));
  console.error("ERRO:", e.message);
  await prisma.$disconnect();
  process.exit(1);
});
