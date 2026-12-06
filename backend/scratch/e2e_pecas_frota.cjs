/**
 * Teste de ponta a ponta: peças das manutenções a sair do Armazém da Frota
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
const stock = async (w, p) => Number((await prisma.warehouseStock.findFirst({ where: { warehouseId: w, productId: p } }))?.quantity || 0);

(async () => {
  const admin = await prisma.user.findFirst({ where: { role: "admin" } });
  T = jwt.sign({ sub: admin.id, email: admin.email, name: admin.name, role: "admin", clientId: null }, config.jwtSecret, { expiresIn: "1h" });
  const s = Date.now();
  const W = await prisma.warehouse.create({ data: { name: `E2E Armazém Oficina ${s}`, type: "CENTRAL" } });
  const P = await prisma.product.create({ data: { name: "E2E FILTRO DE ÓLEO", sku: `E2E-FO-${s}`, unit: "UN", category: "CONSUMABLE", minStock: 5 } });
  const V = await prisma.fleetVehicle.create({ data: { code: `E2E-V-${s}`, plate: `E2E-${String(s).slice(-6)}`, kind: "LIGEIRO", brand: "TOYOTA", model: "HILUX" } });

  let r = await api("PUT", "/fleet/pecas/config", { armazemId: W.id });
  ok("escolhe o Armazém da Frota", r.s === 200);
  // entrada: 10 filtros a 5 000
  await api("POST", "/compras-stock/operacoes", { tipo: "ENTRADA", armazemId: W.id, linhas: [{ produtoId: P.id, quantidade: 10, custo: 5000 }] });
  ok("entrada no armazém (10 a 5 000)", (await stock(W.id, P.id)) === 10);

  const corpo = (parts) => ({ vehicleId: V.id, date: "2026-12-06", type: "Manutenção Preventiva", description: "REVISÃO E2E", status: "Concluída", parts });
  r = await api("POST", "/fleet/interventions", corpo([{ produtoId: P.id, cod: P.sku, desc: "FILTRO", qtd: 3 }, { desc: "ÓLEO A GRANEL", qtd: 5, pu: 2000 }]));
  const I = r.j;
  ok("a intervenção grava; a peça sem preço leva o custo médio", r.s === 201 && I.parts[0].pu === 5000 && Number(I.partsCost) === 25000, `${r.s} ${JSON.stringify(I.parts || I)}`);
  ok("as 3 peças saem do Armazém da Frota", (await stock(W.id, P.id)) === 7);
  const mv = await prisma.stockMovement.findMany({ where: { reference: `Frota ${I.code}` } });
  ok("o movimento é «Consumo na viatura», ao custo médio", mv.length === 1 && mv[0].type === "EXIT" && Number(mv[0].totalValue) === 15000 && /Consumo na viatura/.test(mv[0].notes || ""));

  r = await api("PATCH", `/fleet/interventions/${I.id}`, { parts: [{ produtoId: P.id, cod: P.sku, desc: "FILTRO", qtd: 1, pu: 5000 }] });
  ok("editar para 1: devolvem-se 2 ao armazém", r.s === 200 && (await stock(W.id, P.id)) === 9, String(await stock(W.id, P.id)));
  r = await api("PATCH", `/fleet/interventions/${I.id}`, { parts: [{ produtoId: P.id, cod: P.sku, desc: "FILTRO", qtd: 1, pu: 5000 }] });
  const n = await prisma.stockMovement.count({ where: { reference: `Frota ${I.code}` } });
  ok("gravar sem mudanças não mexe no stock", (await stock(W.id, P.id)) === 9 && n === 2, `${n}`);
  r = await api("PATCH", `/fleet/interventions/${I.id}`, { description: "REVISÃO E2E (corrigida)" });
  ok("editar outros campos não mexe nas peças", (await stock(W.id, P.id)) === 9);

  const pc = await api("GET", "/fleet/pecas");
  const linha = pc.j.stock?.find((x) => x.productId === P.id);
  ok("Peças e Stock: o stock do armazém, o usado nas manutenções e as saídas", pc.s === 200 && pc.j.armazemId === W.id && linha?.quantity === 9 && linha.consumido === 1 && pc.j.saidas.some((m) => m.os === I.code), JSON.stringify(linha));

  r = await api("DELETE", `/fleet/interventions/${I.id}`);
  ok("apagar a intervenção devolve as peças", r.s === 200 && (await stock(W.id, P.id)) === 10, String(await stock(W.id, P.id)));
  ok("abaixo do mínimo: não (10 ≥ 5)", !(await api("GET", "/fleet/pecas")).j.stock.find((x) => x.productId === P.id).baixo);

  console.log(R.join("\n"));
  console.log(`\n${R.filter((z) => z.startsWith("OK")).length}/${R.length} OK`);
  await prisma.$disconnect();
})().catch(async (er) => {
  console.log(R.join("\n"));
  console.error("ERRO:", er.stack);
  await prisma.$disconnect();
  process.exit(1);
});
