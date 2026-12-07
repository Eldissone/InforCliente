/**
 * Teste de ponta a ponta: OT da oficina — diagnóstico → cotação → validação → requisição →
 * «A conciliar» → conciliado (só na base de teste, API na porta 4100).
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
let T = "";
async function api(method, p, body, tok = T) {
  const r = await fetch(`http://localhost:4100${p}`, { method, headers: { Authorization: `Bearer ${tok}`, "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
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
  const plate = `E2E-${String(s).slice(-6)}`;
  const V = await prisma.fleetVehicle.create({ data: { code: `E2E-V-${s}`, plate, kind: "Ligeiro", brand: "Toyota", model: "Hilux" } });

  let r = await api("POST", "/fleet/workshop", { modo: "frota", vehicleId: V.id, tipoServ: "Reparação", trab: [{ desc: "EMBRAIAGEM A PATINAR" }] });
  const OT = r.j;
  ok("pedido à oficina criado", r.s === 201, `${r.s}`);
  const passo = (acao, d = {}, tok) => api("POST", `/fleet/workshop/${OT.id}/compra`, { acao, ...d }, tok);
  const lista = async () => (await api("GET", "/fleet/workshop")).j;

  const outro = await prisma.user.findFirst({ where: { role: { notIn: ["admin", "ADMIN", "cliente"] }, active: true } }).catch(() => null);
  if (outro) {
    const t2 = jwt.sign({ sub: outro.id, email: outro.email, name: outro.name, role: outro.role, clientId: null }, config.jwtSecret, { expiresIn: "1h" });
    const L = await api("GET", "/fleet/workshop", null, t2);
    if (L.s === 200 && !L.j.papel.oficina) ok("sem permissão de oficina, não faz o diagnóstico", (await passo("diag", { av: "x" }, t2)).s === 403);
  }

  r = await passo("envDiag", { av: "KIT DE EMBRAIAGEM GASTO", causa: "desgaste", pec: [{ desc: "KIT EMBRAIAGEM", ref: "K-1", q: "1", un: "UN" }, { desc: "ÓLEO CAIXA", q: "2", un: "L" }], tec: "2", hT: "4", dias: "2", ch: "5000" });
  ok("diagnóstico enviado à frota", r.s === 200 && r.j.workOrder.diag.env, `${r.s} ${r.j.message || ""}`);
  let L = await lista();
  let x = L.ots.find((o) => o.id === OT.id);
  ok("fase: diagnóstico enviado — pedir cotação (e no ponto de situação? só depois de aceite)", x._cp[0] === "Diagnóstico enviado — pedir cotação" && x._sit[0] === "À espera que a oficina aceite");
  await api("POST", `/fleet/workshop/${OT.id}/state`, { estado: "Recebida" });

  r = await passo("pedeCot");
  ok("cotação pedida às compras (linhas do diagnóstico)", r.s === 200 && r.j.workOrder.cot.lin.length === 2 && r.j.workOrder.cot.lin[0].desc === "KIT EMBRAIAGEM — K-1");
  r = await passo("envCot", { lin: [{ desc: "KIT EMBRAIAGEM — K-1", q: "1", un: "UN", forn: "AUTO PEÇAS LDA", pu: "120000" }, { desc: "ÓLEO CAIXA", q: "2", un: "L", forn: "" , pu: "4000" }] });
  ok("sem fornecedor numa linha: recusado", r.s === 400, r.j.message);
  r = await passo("envCot", { lin: [{ desc: "KIT EMBRAIAGEM — K-1", q: "1", un: "UN", forn: "AUTO PEÇAS LDA", pu: "120000" }, { desc: "ÓLEO CAIXA", q: "2", un: "L", forn: "AUTO PEÇAS LDA", pu: "4000" }] });
  ok("preços enviados (128 000)", r.s === 200 && r.j.workOrder.cot.resp);
  r = await passo("valOf");
  ok("a oficina não valida antes da frota", r.s === 400, r.j.message);
  await passo("valFr");
  r = await passo("valOf");
  L = await lista();
  x = L.ots.find((o) => o.id === OT.id);
  ok("validado — gerar requisição (e no ponto de situação)", r.s === 200 && x._cp[0] === "Validado — gerar requisição" && x._sit[0] === "Validado — gerar requisição");

  // o pedido de pagamento gravado a partir da OT (typeData.otId), ainda por pagar
  const hoje = new Date();
  const po = await prisma.purchaseOrder.create({
    data: {
      number: `E2E-OT-${s}`, type: "PEDIDO", status: "PENDENTE_APROVACAO", requestedByName: "E2E", description: "Compra OT", requestType: "FROTA", paymentMode: "FORN",
      supplierName: "AUTO PEÇAS LDA", totalValue: 128000, typeData: { viatura: plate, natureza: "Manutenção Corretiva", otId: OT.id, otCode: OT.code },
      items: { create: [{ name: "KIT EMBRAIAGEM — K-1", quantity: 1, unit: "UN", unitPrice: 120000, totalPrice: 120000 }] },
    },
  });
  L = await lista();
  x = L.ots.find((o) => o.id === OT.id);
  ok("o pedido gravado a partir da OT liga-se sozinho: requisição feita", x._cp[0] === "Requisição de compra feita" && x._ped?.id === po.id && !x._aConc, x._cp?.[0]);
  const cands = await api("GET", `/fleet/workshop/${OT.id}/pedidos`);
  ok("o pedido aparece nos que se podem ligar", cands.j.items?.[0]?.id === po.id);
  r = await passo("conc");
  ok("ainda sem pagamento: não concilia", r.s === 400, r.j.message);

  // o Financeiro paga e anexa a fatura
  await prisma.purchaseOrder.update({ where: { id: po.id }, data: { status: "CONCLUIDO", paymentPlan: { create: { totalValue: 130000, status: "PAGO", installments: { create: [{ number: 1, amount: 130000, dueDate: hoje, paidAt: hoje, status: "PAGO" }] } } } } });
  await prisma.purchaseRequisition.create({ data: { purchaseOrderId: po.id, attachments: { create: [{ fileName: "fatura-FT 77.pdf", url: "/u/ft77.pdf", mimeType: "application/pdf", size: 10 }] } } });
  await api("POST", `/fleet/workshop/${OT.id}/state`, { estado: "Entregue" });
  L = await lista();
  x = L.ots.find((o) => o.id === OT.id);
  ok("pago e com fatura: «A conciliar» (mesmo já entregue)", x._aConc && x._cp[0] === "Pronto a conciliar" && x.workOrderStatus === "Entregue", x._cp?.[0]);

  r = await passo("conc");
  const I = await prisma.fleetIntervention.findUnique({ where: { id: OT.id } });
  ok("conciliado: valor final = pago; custos da OT atualizados", r.s === 200 && I.workOrder.conc.valor === 130000 && Number(I.partsCost) === 130000 && Number(I.laborCost) === 40000 && I.workOrder.comp.rpId === po.id, `${r.s} ${r.j.message || ""} ${I.partsCost} ${I.laborCost}`);
  L = await lista();
  x = L.ots.find((o) => o.id === OT.id);
  ok("sai de «A conciliar»", !x._aConc && x._cp[0] === "Conciliado");

  // outra OT não pode ligar o mesmo pedido
  const r2 = await api("POST", "/fleet/workshop", { modo: "frota", vehicleId: V.id, tipoServ: "Reparação", trab: [{ desc: "TRAVÕES" }] });
  const O2 = r2.j;
  await api("POST", `/fleet/workshop/${O2.id}/compra`, { acao: "envDiag", av: "PASTILHAS", pec: [{ desc: "PASTILHAS" }], tec: 1, hT: 1 });
  await api("POST", `/fleet/workshop/${O2.id}/compra`, { acao: "pedeCot" });
  await api("POST", `/fleet/workshop/${O2.id}/compra`, { acao: "envCot", lin: [{ desc: "PASTILHAS", q: 1, forn: "F", pu: 1000 }] });
  await api("POST", `/fleet/workshop/${O2.id}/compra`, { acao: "valFr" });
  await api("POST", `/fleet/workshop/${O2.id}/compra`, { acao: "valOf" });
  r = await api("POST", `/fleet/workshop/${O2.id}/compra`, { acao: "ligar", purchaseOrderId: po.id });
  ok("o mesmo pedido não se liga a duas OT", r.s === 400 && /já está ligado/.test(r.j.message), r.j.message);
  const c2 = await api("GET", `/fleet/workshop/${O2.id}/pedidos`);
  ok("e não aparece nos candidatos da outra OT", !c2.j.items.some((p) => p.id === po.id));

  console.log(R.join("\n"));
  console.log(`\n${R.filter((z) => z.startsWith("OK")).length}/${R.length} OK`);
  await prisma.$disconnect();
})().catch(async (er) => {
  console.log(R.join("\n"));
  console.error("ERRO:", er.stack);
  await prisma.$disconnect();
  process.exit(1);
});
