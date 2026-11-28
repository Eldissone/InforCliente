/**
 * P3 Encontro de Contas e o pagamento de pedidos (depois de o núcleo ter ido
 * para services/purchase/registarPagamento.js), na API de TESTE (porta 4100,
 * base inforcliente_teste_fin). Nunca toca na API real.
 *
 *   node scratch/fluxoEncontro.js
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
async function call(m, p, body, { form, token } = {}) {
  const headers = { Authorization: `Bearer ${token || T}` };
  let b;
  if (form) b = form;
  else if (body !== undefined) {
    headers["Content-Type"] = "application/json";
    b = JSON.stringify(body);
  }
  const r = await fetch(API + p, { method: m, headers, body: b });
  const txt = await r.text();
  let j;
  try { j = JSON.parse(txt); } catch { j = { raw: txt.slice(0, 160) }; }
  return { s: r.status, j };
}
const erroDe = (x) => JSON.stringify(x.j?.message || x.j?.error || x.j).slice(0, 240);
const pdf = () => new Blob([Buffer.from("%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF")], { type: "application/pdf" });
const hoje = new Date().toISOString().slice(0, 10);
const n = (x) => Number(x || 0);

async function pedidoAprovado(desc, preco, supplierName) {
  const c = await call("POST", "/purchase-orders", {
    type: "PEDIDO", requestType: "SEDE", requestedByName: "TESTE EC", description: desc,
    requiresQuote: false, paymentTerm: "CREDITO", supplierName, items: [{ name: desc, quantity: 1, unitPrice: preco }],
  });
  if (c.s >= 300) throw new Error(`criar pedido: ${erroDe(c)}`);
  const id = c.j.id;
  let s = await call("POST", `/purchase-orders/${id}/submit-for-approval`);
  if (s.s >= 300 && /REQUISITION_REQUIRED|PROFORMA_REQUIRED/.test(JSON.stringify(s.j))) {
    const fd = new FormData();
    fd.append("file", pdf(), "requisicao.pdf");
    await call("POST", `/purchase-orders/${id}/requisition/upload`, undefined, { form: fd });
    s = await call("POST", `/purchase-orders/${id}/submit-for-approval`);
  }
  const a = await call("POST", `/purchase-orders/${id}/approve`, { decision: "APROVADO" });
  if (a.s >= 300) throw new Error(`aprovar: ${erroDe(a)}`);
  return db.purchaseOrder.findUnique({ where: { id }, select: { id: true, number: true, supplierId: true, status: true } });
}

(async () => {
  const u = await db.user.findFirst({ where: { role: "admin" } });
  T = jwt.sign({ sub: u.id, email: u.email, name: u.name || "Admin", role: "admin" }, process.env.JWT_SECRET, { expiresIn: "20m" });
  const uf = await db.user.findFirst({ where: { role: "financeiro" } });
  const TF = uf ? jwt.sign({ sub: uf.id, email: uf.email, name: uf.name, role: "financeiro" }, process.env.JWT_SECRET, { expiresIn: "20m" }) : null;

  // 1 · O pagamento normal continua igual (núcleo partilhado)
  const p1 = await pedidoAprovado("TESTE EC — pagamento normal", 10000, "FORNECEDOR TESTE");
  let fd = new FormData();
  fd.append("paidAmount", "4000");
  fd.append("paidAt", hoje);
  fd.append("reference", "TRF PARCIAL");
  let r = await call("POST", `/purchase-orders/${p1.id}/pay`, undefined, { form: fd });
  let po = await db.purchaseOrder.findUnique({ where: { id: p1.id }, include: { paymentPlan: { include: { installments: true } } } });
  ok("1a pagamento parcial no Centro", r.s < 300 && po.status === "EM_PAGAMENTO", r.s >= 300 ? erroDe(r) : `${po.status} · prestações ${po.paymentPlan?.installments.map((i) => `${i.amount}:${i.status}`).join(", ")}`);
  fd = new FormData();
  fd.append("paidAmount", "6000");
  fd.append("paidAt", hoje);
  r = await call("POST", `/purchase-orders/${p1.id}/pay`, undefined, { form: fd });
  po = await db.purchaseOrder.findUnique({ where: { id: p1.id }, include: { paymentPlan: { include: { installments: true } } } });
  const pags = po.typeData?.pagamentos || [];
  ok("1b liquidação do resto", r.s < 300 && po.status === "CONCLUIDO" && pags.length === 2, r.s >= 300 ? erroDe(r) : `${po.status} · ${pags.length} pagamentos · plano ${po.paymentPlan?.status}`);

  // 2 · Empresas reais que já são cliente e fornecedor (cópia da base)
  const lst = await call("GET", "/finance/offsets");
  ok("2 lista de empresas (dados reais)", lst.s === 200, lst.s !== 200 ? erroDe(lst) : `${lst.j.items.length} empresa(s): ${lst.j.items.slice(0, 4).map((e) => e.nome).join("; ")}`);

  // 3 · Cenário: fatura nossa (com seguro CAR retido) e pedido deles, mesma empresa
  const proj = await db.project.findFirst({ where: { active: true, clientId: { not: null }, OR: [{ currency: "AOA" }, { currency: null }] }, select: { id: true, clientId: true, code: true, client: { select: { name: true } } } });
  const f = await call("POST", "/finance/invoices", { projectId: proj.id, docNumber: `FT EC/${Date.now() % 100000}`, docDate: hoje, dueDate: hoje, grossAmount: 100000, vatPercent: 14, notes: "TESTE ENCONTRO DE CONTAS" });
  const invId = f.j.id || f.j.invoice?.id;
  await db.invoice.update({ where: { id: invId }, data: { carInsuranceAmount: 5000 } });
  const inv0 = await db.invoice.findUnique({ where: { id: invId } });
  ok("3a fatura ao cliente", f.s < 300, f.s >= 300 ? erroDe(f) : `${inv0.docNumber} · líquido ${n(inv0.netAmount)} · seguro retido 5 000 · cliente ${proj.client?.name}`);
  const p2 = await pedidoAprovado("TESTE EC — seguro CAR da obra", 20000, "SEGURADORA TESTE EC");
  let sid = p2.supplierId;
  if (!sid) {
    sid = (await db.supplier.create({ data: { name: "SEGURADORA TESTE EC" } })).id;
    await db.purchaseOrder.update({ where: { id: p2.id }, data: { supplierId: sid } });
  }
  await db.supplier.update({ where: { id: sid }, data: { clientId: proj.clientId } });
  const lst2 = await call("GET", "/finance/offsets");
  const e = lst2.j.items?.find((x) => x.k === sid);
  ok("3b a empresa aparece no Encontro de Contas", Boolean(e), e ? `deve-nos ${e.dc} · seguro ${e.sg} · devemos ${e.df} · saldo ${e.saldo}` : erroDe(lst2));
  const det = await call("GET", `/finance/offsets/${sid}`);
  const dInv = det.j.nossas?.find((i) => i.id === invId);
  const dPo = det.j.deles?.find((o) => o.id === p2.id);
  ok("3c detalhe com a fatura e o pedido", det.s === 200 && dInv && dPo, det.s !== 200 ? erroDe(det) : `fatura falta ${dInv?.falta} · seguro ${dInv?.seguroDisp} · pedido ${dPo?.num} falta ${dPo?.falta}`);

  // 4 · Regras
  const base = { supplierId: sid, data: hoje, obs: "TESTE", L: [{ tipo: "SEG", id: invId }, { tipo: "FT", id: invId }], R: [p2.id] };
  r = await call("POST", "/finance/offsets", { ...base, valor: dPo.falta + 1 });
  ok("4a recusa valor acima do menor dos lados", r.s === 400, `${r.s} ${erroDe(r)}`);
  r = await call("POST", "/finance/offsets", { ...base, L: [], valor: 10 });
  ok("4b recusa sem documentos de um lado", r.s === 400, `${r.s}`);
  const amanha = new Date(Date.now() + 2 * 864e5).toISOString().slice(0, 10);
  r = await call("POST", "/finance/offsets", { ...base, data: amanha, valor: 10 });
  ok("4c recusa data futura", r.s === 400, `${r.s}`);
  if (TF) {
    const rf = await call("GET", "/finance/offsets", undefined, { token: TF });
    ok("4d perfil Financeiro vê a lista", rf.s === 200, `${rf.s}`);
  }

  // 5 · Encontro de 10 000: 5 000 de seguro + 5 000 da fatura, pago no pedido deles
  fd = new FormData();
  fd.append("dados", JSON.stringify({ ...base, valor: 10000 }));
  fd.append("acordo", pdf(), "acordo-assinado.pdf");
  r = await call("POST", "/finance/offsets", undefined, { form: fd });
  const num = r.j.num;
  ok("5a registar encontro de contas", r.s === 201, r.s !== 201 ? erroDe(r) : `${num} · nosso ${JSON.stringify(r.j.encontro?.L)} · deles ${JSON.stringify(r.j.encontro?.R)}`);
  const inv1 = await db.invoice.findUnique({ where: { id: invId }, include: { receipts: true } });
  ok("5b fatura: recebido 5 000 por encontro (o seguro não mexe no em falta)", n(inv1.receivedAmount) === 5000 && inv1.receipts.some((x) => x.method === "Encontro de contas"), `recebido ${n(inv1.receivedAmount)} · ${inv1.status}`);
  po = await db.purchaseOrder.findUnique({ where: { id: p2.id }, include: { paymentPlan: { include: { installments: true } }, requisition: { include: { attachments: true } } } });
  const pg = (po.typeData?.pagamentos || []).slice(-1)[0];
  ok("5c pedido deles: pago 10 000 sem banco, marcado como compensação", po.status === "EM_PAGAMENTO" && pg?.compensacao === true && pg?.ecNum === num && !pg?.contaId, `${po.status} · ${JSON.stringify({ valor: pg?.valor, ref: pg?.ref, contaId: pg?.contaId })}`);
  ok("5d acordo anexado como comprovativo", (po.requisition?.attachments || []).some((a) => a.fileName.startsWith(`comprovativo-${num}`)));
  const det2 = await call("GET", `/finance/offsets/${sid}`);
  const i2 = det2.j.nossas?.find((i) => i.id === invId);
  ok("5e seguro gasto e em falta atualizados", i2 && i2.seguroDisp === 0 && det2.j.encontros?.length === 1, `seguro ${i2?.seguroDisp} · fatura falta ${i2?.falta} · pedido falta ${det2.j.deles?.find((o) => o.id === p2.id)?.falta}`);
  r = await call("POST", "/finance/offsets", { ...base, valor: 100 });
  ok("5f recusa reutilizar o seguro já gasto", r.s === 409, `${r.s} ${erroDe(r)}`);

  // 6 · Liquidar o resto do pedido com a fatura
  const falta = det2.j.deles.find((o) => o.id === p2.id).falta;
  r = await call("POST", "/finance/offsets", { supplierId: sid, data: hoje, L: [{ tipo: "FT", id: invId }], R: [p2.id], valor: falta });
  po = await db.purchaseOrder.findUnique({ where: { id: p2.id } });
  ok("6 segundo encontro liquida o pedido", r.s === 201 && po.status === "CONCLUIDO", r.s !== 201 ? erroDe(r) : `${r.j.num} · pedido ${po.status}`);

  // 7 · Os outros ecrãs continuam a responder
  for (const p of ["/finance/payment-center", "/finance/calendar", "/finance/flows", "/finance/client-accounts", "/finance/payment-plan"]) {
    const x = await call("GET", p);
    ok(`7 ${p}`, x.s === 200, x.s !== 200 ? erroDe(x) : "");
  }

  console.log(R.join("\n"));
  console.log(`\n${R.filter((x) => x.startsWith("✔")).length}/${R.length} passos certos`);
  await db.$disconnect();
})().catch(async (e) => {
  console.log(R.join("\n"));
  console.error("ERRO:", e.message);
  await db.$disconnect();
  process.exit(1);
});
