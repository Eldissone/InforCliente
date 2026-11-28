/**
 * Fluxos de escrita do Financeiro, de ponta a ponta, na API de TESTE (porta 4100,
 * base inforcliente_teste_fin). Nunca toca na API real.
 *
 *   node scratch/fluxosFin.js
 */
require("dotenv").config({ quiet: true });
const fs = require("fs");
const path = require("path");
const jwt = require("jsonwebtoken");
const { PrismaClient } = require("@prisma/client");

const API = "http://localhost:4100";
const url = fs.readFileSync(path.join(__dirname, ".teste-db-url"), "utf8").trim();
if (!/inforcliente_teste_fin/.test(url)) throw new Error("Não é a base de teste.");
const db = new PrismaClient({ datasources: { db: { url } } });

const R = [];
const ok = (passo, cond, det = "") => R.push(`${cond ? "✔" : "✖"} ${passo}${det ? ` — ${det}` : ""}`);
let T = "";
async function call(m, p, body, { form } = {}) {
  const headers = { Authorization: `Bearer ${T}` };
  let b;
  if (form) b = form;
  else if (body !== undefined) {
    headers["Content-Type"] = "application/json";
    b = JSON.stringify(body);
  }
  const r = await fetch(API + p, { method: m, headers, body: b });
  const txt = await r.text();
  let j;
  try { j = JSON.parse(txt); } catch { j = { raw: txt.slice(0, 120) }; }
  return { s: r.status, j };
}
const erroDe = (x) => JSON.stringify(x.j?.message || x.j?.error || x.j).slice(0, 220);
const pdf = () => new Blob([Buffer.from("%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF")], { type: "application/pdf" });
const hoje = new Date().toISOString().slice(0, 10);

async function fluxoA() {
  // A1 · pedido de pagamento (Sede, com itens)
  const c = await call("POST", "/purchase-orders", {
    type: "PEDIDO", requestType: "SEDE", requestedByName: "TESTE FLUXO", description: "TESTE FLUXO FINANCEIRO — material de escritório",
    requiresQuote: false, paymentTerm: "PRONTO", supplierName: "FORNECEDOR TESTE", items: [{ name: "Papel A4", quantity: 2, unitPrice: 5000, vatPercent: 14 }],
  });
  ok("A1 criar pedido de pagamento", c.s === 201 || c.s === 200, c.s >= 300 ? erroDe(c) : `${c.j.number || c.j.id} · ${c.j.status}`);
  if (c.s >= 300) return;
  const id = c.j.id;
  // A2 · submeter para aprovação (pode pedir requisição / proforma)
  let s = await call("POST", `/purchase-orders/${id}/submit-for-approval`);
  if (s.s >= 300 && /REQUISITION_REQUIRED|PROFORMA_REQUIRED/.test(JSON.stringify(s.j))) {
    const fd = new FormData();
    fd.append("file", pdf(), "requisicao.pdf");
    const up = await call("POST", `/purchase-orders/${id}/requisition/upload`, undefined, { form: fd });
    ok("A2a anexar requisição", up.s < 300, up.s >= 300 ? erroDe(up) : "");
    s = await call("POST", `/purchase-orders/${id}/submit-for-approval`);
  }
  const estado0 = (await db.purchaseOrder.findUnique({ where: { id }, select: { status: true } }))?.status;
  ok("A2 submeter para aprovação", s.s < 300 || estado0 === "PENDENTE_APROVACAO", s.s >= 300 ? `${erroDe(s)} (estado: ${estado0})` : s.j.status);
  // A3 · aprovar
  const a = await call("POST", `/purchase-orders/${id}/approve`, { decision: "APROVADO" });
  ok("A3 aprovar", a.s < 300, a.s >= 300 ? erroDe(a) : "");
  // A4 · pagar com comprovativo
  const fd = new FormData();
  fd.append("paidAmount", "11400");
  fd.append("paidAt", hoje);
  fd.append("reference", "TRF TESTE");
  fd.append("comprovativo", pdf(), "comprovativo.pdf");
  const p = await call("POST", `/purchase-orders/${id}/pay`, undefined, { form: fd });
  ok("A4 pagar com comprovativo", p.s < 300, p.s >= 300 ? erroDe(p) : "");
  const po = await db.purchaseOrder.findUnique({ where: { id }, select: { status: true, number: true } });
  ok("A4b estado depois de pagar", /PAGO|PAID|LIQUID/i.test(po?.status || ""), po?.status);
  // A5 · aparece no Centro de Pagamentos, nos Fluxos e no Calendário
  const cp = await call("GET", "/finance/payment-center");
  ok("A5 Centro de Pagamentos devolve o pedido", cp.s === 200 && JSON.stringify(cp.j).includes(po?.number || id), cp.s !== 200 ? erroDe(cp) : "");
  const fl = await call("GET", "/finance/flows");
  ok("A5b Mapa de Fluxos responde", fl.s === 200, fl.s !== 200 ? erroDe(fl) : "");
  return { id, number: po?.number };
}

async function fluxoB() {
  const proj = await db.project.findFirst({ where: { active: true }, select: { id: true, code: true, clientId: true, currency: true } });
  const f = await call("POST", "/finance/invoices", {
    projectId: proj?.id, docNumber: `FT TESTE/${Date.now() % 100000}`, docDate: hoje, dueDate: hoje, grossAmount: 100000, vatPercent: 14, notes: "TESTE FLUXO FINANCEIRO — fatura ao cliente",
  });
  ok("B1 registar fatura ao cliente", f.s < 300, f.s >= 300 ? erroDe(f) : `${f.j.number || f.j.id}`);
  if (f.s >= 300) return;
  const id = f.j.id || f.j.invoice?.id;
  const r = await call("POST", `/finance/invoices/${id}/receipts`, { amount: 50000, receivedDate: hoje, method: "TRANSFERENCIA", notes: "REC TESTE" });
  ok("B2 recebimento parcial", r.s < 300, r.s >= 300 ? erroDe(r) : "");
  const inv = await call("GET", "/finance/invoices");
  const linha = JSON.stringify(inv.j).includes(String(id));
  ok("B3 fatura aparece em Faturas", inv.s === 200 && linha);
  const cc = await call("GET", "/finance/client-accounts");
  ok("B4 Conta Corrente de Clientes responde", cc.s === 200, cc.s !== 200 ? erroDe(cc) : "");
  const nc = await call("POST", `/finance/invoices/${id}/credit-notes`, { numero: `NC TESTE/${Date.now() % 100000}`, data: hoje, valor: 4000, motivo: "TESTE" });
  ok("B5 nota de crédito", nc.s < 300, nc.s >= 300 ? erroDe(nc) : "");
  // B6 · os números batem: bruto 100 000 + IVA 14% = 114 000; recebido 50 000
  const f2 = await db.invoice.findUnique({ where: { id } });
  const n = (x) => Number(x || 0);
  ok("B6 valores da fatura", f2 && n(f2.grossAmount) === 100000 && n(f2.receivedAmount) === 50000, f2 ? `bruto ${n(f2.grossAmount)} · IVA ${n(f2.vatAmount)} · líquido ${n(f2.netAmount)} · recebido ${n(f2.receivedAmount)} · estado ${f2.status}` : "não encontrada");
  const cc2 = await call("GET", `/finance/client-accounts/statement?cliente=${encodeURIComponent(f2?.clientId || "")}`);
  ok("B7 extrato do cliente responde", cc2.s === 200 || cc2.s === 400, `HTTP ${cc2.s}`);
  return { invoiceId: id };
}

async function fluxoE() {
  // Pedido aprovado e ainda por pagar
  const c = await call("POST", "/purchase-orders", {
    type: "PEDIDO", requestType: "SEDE", requestedByName: "TESTE FLUXO", description: "TESTE CONCILIAÇÃO — pedido pago pelo banco",
    requiresQuote: false, paymentTerm: "PRONTO", supplierName: "FORNECEDOR TESTE", items: [{ name: "Serviço de limpeza", quantity: 1, unitPrice: 20000 }],
  });
  if (c.s >= 300) return ok("E0 criar pedido", false, erroDe(c));
  await call("POST", `/purchase-orders/${c.j.id}/approve`, { decision: "APROVADO" });
  const inv = await db.invoice.findFirst({ where: { notes: { contains: "TESTE FLUXO FINANCEIRO" } }, orderBy: { createdAt: "desc" } });
  // Extrato com uma saída (o pagamento do pedido) e uma entrada (o recebimento da fatura)
  const st = await call("POST", "/finance/bank-statements", {
    name: "EXTRATO TESTE", periodStart: hoje, periodEnd: hoje, openingBalance: 500000, closingBalance: 500000 - 20000 + 30000,
    movements: [
      { direction: "SAIDA", amount: 20000, movementDate: hoje, description: "TRF FORNECEDOR TESTE" },
      { direction: "ENTRADA", amount: 30000, movementDate: hoje, description: "TRF CLIENTE TESTE" },
    ],
  });
  ok("E1 importar extrato", st.s < 300, st.s >= 300 ? erroDe(st) : "");
  if (st.s >= 300) return;
  const movs = await db.bankMovement.findMany({ where: { description: { in: ["TRF FORNECEDOR TESTE", "TRF CLIENTE TESTE"] } }, orderBy: { createdAt: "desc" }, take: 2 });
  const saida = movs.find((m) => m.direction === "SAIDA");
  const entrada = movs.find((m) => m.direction === "ENTRADA");
  ok("E1b movimentos gravados", Boolean(saida && entrada), `${movs.length} movimento(s)`);
  // Ligar a saída ao pedido, registando o pagamento a partir do banco
  const fd = new FormData();
  fd.append("movementId", saida.id);
  fd.append("registarPagamento", "1");
  fd.append("comprovativo", pdf(), "comprovativo.pdf");
  const lk = await call("POST", `/purchase-orders/${c.j.id}/bank-link`, undefined, { form: fd });
  ok("E2 conciliar saída com o pedido", lk.s < 300, lk.s >= 300 ? erroDe(lk) : "");
  const po = await db.purchaseOrder.findUnique({ where: { id: c.j.id }, select: { status: true } });
  ok("E3 pedido fica pago pelo banco", /CONCLUIDO|PAGO/.test(po?.status || ""), po?.status);
  // Não se pode ligar a mesma saída a outro pedido
  const c2 = await call("POST", "/purchase-orders", { type: "PEDIDO", requestType: "SEDE", requestedByName: "TESTE", description: "TESTE DUPLO", requiresQuote: false, items: [{ name: "x", quantity: 1, unitPrice: 1 }] });
  if (c2.s < 300) {
    await call("POST", `/purchase-orders/${c2.j.id}/approve`, { decision: "APROVADO" });
    const fd2 = new FormData();
    fd2.append("movementId", saida.id);
    const dup = await call("POST", `/purchase-orders/${c2.j.id}/bank-link`, undefined, { form: fd2 });
    ok("E4 recusa conciliar a mesma saída duas vezes", dup.s === 409, `HTTP ${dup.s} ${erroDe(dup)}`);
  }
  // Recebimento da fatura ligado à entrada do banco
  if (inv) {
    const cl = await call("PATCH", `/finance/bank-movements/${entrada.id}`, { movementType: "RECEBIMENTO_CLIENTE", projectId: inv.projectId });
    ok("E5a classificar a entrada como recebimento do cliente", cl.s < 300, cl.s >= 300 ? erroDe(cl) : "");
    const r = await call("POST", `/finance/invoices/${inv.id}/receipts`, { amount: 30000, receivedDate: hoje, method: "TRANSFERENCIA", bankMovementId: entrada.id });
    ok("E5 recebimento ligado à entrada do banco", r.s < 300, r.s >= 300 ? erroDe(r) : "");
    const f3 = await db.invoice.findUnique({ where: { id: inv.id } });
    ok("E6 fatura soma os dois recebimentos", Number(f3.receivedAmount) === 80000, `recebido ${Number(f3.receivedAmount)}`);
  }
  // Os Fluxos do mês incluem a saída paga
  const fl = await call("GET", `/finance/flows`);
  ok("E7 Mapa de Fluxos responde depois da conciliação", fl.s === 200);
}

async function fluxoC() {
  const t = await call("POST", "/finance/taxes", { tipo: "IVA", mes: hoje.slice(0, 7), valor: 25000, notas: "TESTE FLUXO" });
  ok("C1 registar obrigação fiscal", t.s < 300, t.s >= 300 ? erroDe(t) : "");
  if (t.s >= 300) return;
  const id = t.j.id || t.j.item?.id;
  const p = await call("POST", `/finance/taxes/${id}/paid`, { data: hoje, nota: "TESTE" });
  ok("C2 marcar imposto como pago", p.s < 300, p.s >= 300 ? erroDe(p) : "");
  const m = await call("GET", "/finance/taxes/map");
  ok("C3 Mapa Fiscal responde", m.s === 200);
}

async function fluxoD() {
  const f = await call("POST", "/finance/financings", { tipo: "EMPRESTIMO_BANCARIO", entidade: "BANCO TESTE", moeda: "AOA", montante: 1000000, taxa: 12, inicio: hoje, prazoMeses: 12, periodoMeses: 1, carenciaMeses: 0, estado: "ATIVA" });
  ok("D1 criar financiamento", f.s < 300, f.s >= 300 ? erroDe(f) : "");
  if (f.s >= 300) return;
  const l = await call("GET", "/finance/financings");
  const item = (l.j.itens || []).find((x) => x.entidade === "BANCO TESTE");
  ok("D2 plano de prestações calculado", Boolean(item?.plano?.length), item ? `${item.plano.length} prestações` : "não aparece");
  if (item) {
    const d = await call("DELETE", `/finance/financings/${item.id}`);
    ok("D3 apagar financiamento", d.s < 300, d.s >= 300 ? erroDe(d) : "");
  }
}

(async () => {
  const u = await db.user.findFirst({ where: { role: "admin" } });
  T = jwt.sign({ sub: u.id, email: u.email, name: u.name || "Admin", role: "admin" }, process.env.JWT_SECRET, { expiresIn: "20m" });
  const h = await fetch(`${API}/health`).then((r) => r.json()).catch(() => null);
  if (!h?.ok) throw new Error("A API de teste (4100) não responde.");
  for (const [nome, fn] of [["A · Contas a Pagar", fluxoA], ["B · Contas a Receber", fluxoB], ["C · Impostos", fluxoC], ["D · Financiamentos", fluxoD], ["E · Conciliação bancária", fluxoE]]) {
    R.push(`\n${nome}`);
    try { await fn(); } catch (e) { R.push(`✖ erro inesperado: ${e.message}`); }
  }
  console.log(R.join("\n"));
  await db.$disconnect();
})();
