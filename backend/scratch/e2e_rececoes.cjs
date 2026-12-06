/**
 * Teste de ponta a ponta das Receções (só na base de teste, API na porta 4100).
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
  const W = await prisma.warehouse.create({ data: { name: "E2E Armazém Geral", type: "CENTRAL" } });
  const P = await prisma.product.create({ data: { name: "E2E DISJUNTOR 32A", sku: `E2E-DJ-${Date.now()}`, unit: "UN", category: "MATERIAL" } });
  await api("PUT", "/compras-stock/config", { desde: "2026-11-01", cats: { "BASE:MATERIAL": { tipo: "MERCADORIA", armazemId: W.id } } });

  const mk = async (num, fatura) => {
    const o = await prisma.purchaseOrder.create({
      data: {
        number: num,
        type: "PEDIDO",
        status: "CONCLUIDO",
        requestedByName: "E2E",
        description: "Compra E2E",
        requestType: "SEDE",
        paymentMode: "FORN",
        supplierName: "Fornecedor E2E",
        items: { create: [{ name: P.name, code: P.sku, quantity: 10, unit: "UN", unitPrice: 5000, discountPercent: 10, totalPrice: 45000 }, { name: "E2E SERVIÇO DE MONTAGEM", quantity: 1, unit: "UN", unitPrice: 1000 }] },
        paymentPlan: { create: { totalValue: 46000, status: "PAGO", installments: { create: [{ number: 1, amount: 46000, dueDate: new Date("2026-11-20"), paidAt: new Date("2026-11-20T12:00:00Z"), status: "PAGO" }] } } },
      },
      include: { items: true },
    });
    if (fatura) await prisma.purchaseRequisition.create({ data: { purchaseOrderId: o.id, attachments: { create: [{ fileName: "fatura-FT 12.pdf", url: "/u/ft12.pdf", mimeType: "application/pdf", size: 100 }] } } });
    return o;
  };
  const com = await mk(`E2E-REQ-${Date.now()}`, true);
  const sem = await mk(`E2E-REQ-S-${Date.now()}`, false);

  let L = await api("GET", "/compras-stock/rececoes");
  const lc = L.j.linhas.find((l) => l.itemId === com.items[0].id);
  ok("compra paga aparece, com o armazém da categoria e o custo sem IVA com desconto", L.s === 200 && lc && lc.armazemSugerido === W.id && lc.custo === 4500 && lc.falta === 10 && lc.produtoId === P.id, JSON.stringify(lc && { arm: lc.armazemSugerido === W.id, custo: lc.custo, falta: lc.falta }));
  const ls = L.j.linhas.find((l) => l.itemId === sem.items[0].id);
  ok("sem fatura fica marcada", ls && ls.precisaFatura === true);
  const nf = await api("POST", `/compras-stock/rececoes/${sem.items[0].id}/entrada`, { quantidade: 1, armazemId: W.id });
  ok("sem fatura não dá entrada", nf.s === 400, nf.j.message);

  let e = await api("POST", `/compras-stock/rececoes/${com.items[0].id}/entrada`, { quantidade: 6, armazemId: W.id, guia: "GR 77" });
  let st = await prisma.warehouseStock.findFirst({ where: { warehouseId: W.id, productId: P.id } });
  ok("entrada parcial: 6 em stock a 4 500", e.s === 201 && Number(st.quantity) === 6 && Number(st.avgCost) === 4500, `${e.s} ${st?.quantity} @ ${st?.avgCost}`);
  const mais = await api("POST", `/compras-stock/rececoes/${com.items[0].id}/entrada`, { quantidade: 5, armazemId: W.id });
  ok("não recebe mais do que falta", mais.s === 400, mais.j.message);
  L = await api("GET", "/compras-stock/rececoes");
  ok("fica a faltar 4", L.j.linhas.find((l) => l.itemId === com.items[0].id)?.falta === 4);
  e = await api("POST", `/compras-stock/rececoes/${com.items[0].id}/entrada`, { quantidade: 4, armazemId: W.id });
  L = await api("GET", "/compras-stock/rececoes");
  st = await prisma.warehouseStock.findFirst({ where: { warehouseId: W.id, productId: P.id } });
  const it = await prisma.purchaseOrderItem.findUnique({ where: { id: com.items[0].id } });
  ok("recebido tudo: sai da lista, 10 em stock, duas entradas registadas", e.s === 201 && !L.j.linhas.some((l) => l.itemId === com.items[0].id) && Number(st.quantity) === 10 && it.receptions.length === 2, `${st.quantity}`);
  const mv = await prisma.stockMovement.findFirst({ where: { warehouseId: W.id, productId: P.id, reference: com.number } });
  ok("o movimento fica nos Movimentos, com o pedido e a guia", Boolean(mv) && /GR 77/.test(mv.notes || ""));

  const serv = L.j.linhas.find((l) => l.itemId === com.items[1].id);
  ok("linha sem produto do catálogo fica «por ligar»", serv && !serv.produtoId);
  const ne = await api("POST", `/compras-stock/rececoes/${com.items[1].id}/nao-entra`, { motivo: "É um serviço" });
  L = await api("GET", "/compras-stock/rececoes");
  ok("«não entra» tira a linha, com o motivo", ne.s === 200 && !L.j.linhas.some((l) => l.itemId === com.items[1].id));

  await api("PUT", "/compras-stock/config", { desde: "2026-12-01" });
  L = await api("GET", "/compras-stock/rececoes");
  ok("compras pagas antes da data de arranque não pedem entrada", !L.j.linhas.some((l) => l.pedidoId === sem.id));

  console.log(R.join("\n"));
  console.log(`\n${R.filter((z) => z.startsWith("OK")).length}/${R.length} OK`);
  await prisma.$disconnect();
})().catch(async (er) => {
  console.log(R.join("\n"));
  console.error("ERRO:", er.stack);
  await prisma.$disconnect();
  process.exit(1);
});
