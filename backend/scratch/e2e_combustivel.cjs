/**
 * Teste de ponta a ponta: abastecimentos ↔ pedidos de pagamento de combustível
 * (só na base de teste, API na porta 4100).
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
async function api(method, p, body) {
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
  T = jwt.sign({ sub: admin.id, email: admin.email, name: admin.name, role: "admin", clientId: null }, config.jwtSecret, { expiresIn: "1h" });
  const s = Date.now();
  const plate = `E2E-${String(s).slice(-6)}`;
  const V = await prisma.fleetVehicle.create({ data: { code: `E2E-V-${s}`, plate, kind: "Ligeiro", brand: "Toyota", model: "Hilux" } });
  const hoje = new Date();
  const mk = async (num, { pago, fatura, valor }) => {
    const o = await prisma.purchaseOrder.create({
      data: {
        number: num, type: "PEDIDO", status: pago ? "CONCLUIDO" : "PENDENTE_APROVACAO", requestedByName: "E2E", description: "Combustível E2E", requestType: "FROTA", paymentMode: "FORN",
        supplierName: "Posto E2E", totalValue: valor, typeData: { viatura: plate, natureza: "Combustível" },
        items: { create: [{ name: `GASÓLEO — ${plate}`, quantity: 1, unit: "UN", unitPrice: valor, totalPrice: valor }] },
        ...(pago ? { paymentPlan: { create: { totalValue: valor, status: "PAGO", installments: { create: [{ number: 1, amount: valor, dueDate: hoje, paidAt: hoje, status: "PAGO" }] } } } } : {}),
      },
    });
    if (fatura) await prisma.purchaseRequisition.create({ data: { purchaseOrderId: o.id, attachments: { create: [{ fileName: "fatura-FT 9.pdf", url: "/u/ft9.pdf", mimeType: "application/pdf", size: 10 } ] } } });
    return o;
  };
  const porValidar = await mk(`E2E-CB-A-${s}`, { pago: false, fatura: false, valor: 50000 });
  const dia = hoje.toISOString().slice(0, 10);

  // abastecimento ligado a um pedido por validar → provisório
  let r = await api("POST", "/fleet/fuel", { vehicleId: V.id, date: dia, odometer: 1000, liters: 100, pricePerLiter: 600, amount: 60000, purchaseOrderId: porValidar.id });
  const A = r.j;
  ok("regista o abastecimento com a requisição ligada", r.s === 201 && A.purchaseOrderId === porValidar.id, `${r.s} ${JSON.stringify(r.j).slice(0, 120)}`);
  let Q = await api("GET", "/fleet/combustivel");
  let a = Q.j.pendentes?.find((x) => x.id === A.id);
  ok("fica provisório (o Financeiro ainda não validou)", a?.estado === "PROV", a?.estado);

  const pago = await mk(`E2E-CB-B-${s}`, { pago: true, fatura: true, valor: 50000 });
  const c = await api("GET", `/fleet/combustivel/pedidos?vehicleId=${V.id}&date=${dia}&amount=60000`);
  ok("os pedidos de combustível da viatura aparecem para ligar", c.s === 200 && c.j.items.some((x) => x.id === pago.id && x.validado) && c.j.items.some((x) => x.id === porValidar.id && !x.validado));

  await api("PUT", `/fleet/fuel/${A.id}`, { purchaseOrderId: pago.id }).then(async (u) => (u.s === 404 ? api("PATCH", `/fleet/fuel/${A.id}`, { purchaseOrderId: pago.id }) : u));
  Q = await api("GET", "/fleet/combustivel");
  a = Q.j.pendentes.find((x) => x.id === A.id);
  ok("ligado a um pedido pago e com fatura: pronto a conciliar", a?.estado === "RDY" && a.candidatos[0].id === pago.id, a?.estado);

  let k = await api("POST", `/fleet/combustivel/${A.id}/conciliar`, { purchaseOrderId: pago.id });
  ok("o pedido não chega para o valor: pede confirmação", k.s === 409, `${k.s} ${k.j.message || ""}`);
  k = await api("POST", `/fleet/combustivel/${A.id}/conciliar`, { purchaseOrderId: porValidar.id === "x" ? "" : "nao-existe" });
  ok("pedido que não é candidato é recusado", k.s === 400, k.j.message);
  k = await api("POST", `/fleet/combustivel/${A.id}/conciliar`, { purchaseOrderId: pago.id, confirmar: true });
  Q = await api("GET", "/fleet/combustivel");
  ok("conciliado: definitivo, sai da lista", k.s === 200 && k.j.conciliacao.valor === 50000 && !Q.j.pendentes.some((x) => x.id === A.id), JSON.stringify(k.j.conciliacao || k.j));
  const f = await prisma.fleetFuel.findUnique({ where: { id: A.id } });
  ok("fica gravado no abastecimento quem conciliou", f.conciliation?.por === admin.name && f.conciliation?.number === pago.number);

  const solo = await mk(`E2E-CB-C-${s}`, { pago: true, fatura: true, valor: 30000 });
  Q = await api("GET", "/fleet/combustivel");
  ok("pagamento sem registo do motorista aparece à parte, com a viatura", Q.j.semRegisto.some((p) => p.id === solo.id && p.vehicleIds.includes(V.id)));
  ok("o pedido já conciliado não aparece como sem registo", !Q.j.semRegisto.some((p) => p.id === pago.id));

  const d = await api("POST", `/fleet/combustivel/${A.id}/desconciliar`, {});
  Q = await api("GET", "/fleet/combustivel");
  ok("desfazer: volta a pronto a conciliar", d.s === 200 && Q.j.pendentes.find((x) => x.id === A.id)?.estado === "RDY");

  console.log(R.join("\n"));
  console.log(`\n${R.filter((z) => z.startsWith("OK")).length}/${R.length} OK`);
  await prisma.$disconnect();
})().catch(async (er) => {
  console.log(R.join("\n"));
  console.error("ERRO:", er.stack);
  await prisma.$disconnect();
  process.exit(1);
});
