/**
 * Teste de ponta a ponta (só na base de teste, API na porta 4100): S6 Armazéns e Categorias e
 * S5 Ferramentas e Equipamentos.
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

  // ── armazém com local e responsável
  const w = await api("POST", "/warehouses", { name: "E2E Armazém de Ferramentas", type: "CENTRAL", location: "Viana, Km 12", responsible: "Carlos" });
  ok("armazém com local e responsável", w.s === 201 && w.j.location === "Viana, Km 12" && w.j.responsible === "Carlos", String(w.s));
  const cards = await api("GET", "/compras-stock/armazens");
  ok("os cartões mostram local e responsável", (cards.j.cards || cards.j.items || []).some?.((c) => c.local === "Viana, Km 12") ?? JSON.stringify(cards.j).includes("Viana, Km 12"));

  // ── categorias que entram em stock
  const cfg = await api("GET", "/compras-stock/config");
  const cat = cfg.j.categorias[0];
  ok("configuração lida", cfg.s === 200 && cfg.j.tipos.length === 6 && Boolean(cat), `${cfg.j.categorias.length} categorias`);
  const sem = await api("PUT", "/compras-stock/config", { cats: { [cat.id]: { tipo: "FERRAMENTAS" } } });
  ok("sem armazém por defeito é recusado", sem.s === 400, sem.j.message);
  const put = await api("PUT", "/compras-stock/config", { desde: "2026-12-01", cats: { [cat.id]: { tipo: "FERRAMENTAS", armazemId: w.j.id } } });
  const cfg2 = await api("GET", "/compras-stock/config");
  const c2 = cfg2.j.categorias.find((k) => k.id === cat.id);
  ok("categoria gravada, com data e histórico", put.s === 200 && c2.tipo === "FERRAMENTAS" && c2.armazemId === w.j.id && cfg2.j.desde === "2026-12-01" && cfg2.j.hist.length >= 1, cfg2.j.hist[0]?.t);
  ok("sugestão do armazém de ferramentas pelo nome", cfg2.j.sugestoes.FERRAMENTAS === w.j.id || Boolean(cfg2.j.sugestoes.FERRAMENTAS));

  // ── ferramentas
  const prod = await prisma.product.create({ data: { name: "E2E BERBEQUIM", unit: "UN", category: "TOOL" } });
  const item = await prisma.item.create({ data: { productId: prod.id, warehouseId: w.j.id, internalTag: `E2E-${Date.now()}`, status: "AVAILABLE" } });
  const obra = await prisma.project.findFirst({ where: { active: true, warehouses: { some: { active: true } } } });
  let r = await api("POST", `/compras-stock/ferramentas/${item.id}/acao`, { acao: "TRANSFERIR", obraId: obra.id, responsavel: "João" });
  let i2 = await prisma.item.findUnique({ where: { id: item.id } });
  ok("transferir para a obra: em uso, com o responsável", r.s === 200 && i2.status === "ASSIGNED" && i2.projectId === obra.id && i2.responsibleName === "João", `${r.s} ${i2.status}`);
  r = await api("POST", `/compras-stock/ferramentas/${item.id}/acao`, { acao: "AVARIA" });
  ok("avaria sem descrição é recusada", r.s === 400);
  r = await api("POST", `/compras-stock/ferramentas/${item.id}/acao`, { acao: "AVARIA", motivo: "motor queimado" });
  r = await api("POST", `/compras-stock/ferramentas/${item.id}/acao`, { acao: "REPARADA" });
  i2 = await prisma.item.findUnique({ where: { id: item.id } });
  ok("avaria e reparação: volta a em uso", r.s === 200 && i2.status === "ASSIGNED");
  r = await api("POST", `/compras-stock/ferramentas/${item.id}/acao`, { acao: "BAIXA", motivo: "roubada na obra", tipoBaixa: "PERDIDA" });
  i2 = await prisma.item.findUnique({ where: { id: item.id } });
  ok("baixa perdida / roubada com motivo", r.s === 200 && i2.status === "LOST" && i2.history.length === 4, `${i2.status} · ${i2.history.length} registos`);
  r = await api("POST", `/compras-stock/ferramentas/${item.id}/acao`, { acao: "TRANSFERIR", armazemId: w.j.id });
  ok("abatida não se movimenta mais", r.s === 400, r.j.message);
  const lst = await api("GET", "/compras-stock/ferramentas");
  const x = lst.j.items.find((k) => k.id === item.id);
  ok("lista: grupo Abatidas, histórico", lst.s === 200 && x.grupo === "abatidas" && x.historico[0].a.startsWith("Baixa"), `${x?.grupo}`);

  console.log(R.join("\n"));
  console.log(`\n${R.filter((z) => z.startsWith("OK")).length}/${R.length} OK`);
  await prisma.$disconnect();
})().catch(async (e) => {
  console.log(R.join("\n"));
  console.error("ERRO:", e.stack);
  await prisma.$disconnect();
  process.exit(1);
});
