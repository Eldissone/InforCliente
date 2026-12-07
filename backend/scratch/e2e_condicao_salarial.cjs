/** Teste de ponta a ponta: Condição Salarial (base de teste, API 4100). */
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
  try { j = JSON.parse(t); } catch {}
  return { s: r.status, j };
}
(async () => {
  const admin = await prisma.user.findFirst({ where: { role: "admin" } });
  T = jwt.sign({ sub: admin.id, email: admin.email, name: admin.name, role: "admin", clientId: null }, config.jwtSecret, { expiresIn: "1h" });
  const s = Date.now();
  const P = await prisma.personnel.create({ data: { firstName: "E2E", lastName: `EXPAT ${s}`, role: "Engenheiro", active: true, salaryLevel: 2000, salaryCurrency: "USD", salaryExchangeRate: 900 } });
  let r = await api("GET", "/personnel/rh/salarios");
  let x = r.j.items.find((i) => i.id === P.id);
  ok("por omissão: nacional, férias em agosto, Natal em dezembro, 13.º repartido", x.workerOrigin === "Nacional" && x.holidayPayMonth === 8 && x.christmasPayMonth === 12 && x.split13th === true, JSON.stringify(x));
  const p0 = (await api("GET", "/rh/painel")).j.funcionarios;
  r = await api("PATCH", `/personnel/${P.id}/rh`, { workerOrigin: "Estrangeiro", holidayPayMonth: 7, christmasPayMonth: 12 });
  ok("grava a Condição Salarial", r.s === 200 && r.j.workerOrigin === "Estrangeiro" && r.j.holidayPayMonth === 7, `${r.s} ${JSON.stringify(r.j).slice(0, 200)}`);
  r = await api("PATCH", `/personnel/${P.id}/rh`, { holidayPayMonth: 13 });
  ok("mês inválido recusado", r.s === 400);
  const p1 = (await api("GET", "/rh/painel")).j.funcionarios;
  ok("Painel: +1 expatriado", p1.expatriados === p0.expatriados + 1 && p1.nacionais === p0.nacionais - 1 && p1.nacionais + p1.expatriados === p1.ativos, `${p0.nacionais}/${p0.expatriados} → ${p1.nacionais}/${p1.expatriados}`);
  const f = (await api("GET", "/rh/folha?mes=2026-07")).j;
  x = f.itens.find((i) => i.personId === P.id);
  ok("Folha de julho: esperado = 2 salários (subsídio de férias)", x && x.ficha === 1800000 && x.esperado === 3600000 && x.origem === "Estrangeiro", JSON.stringify(x && { f: x.ficha, e: x.esperado }));
  const f8 = (await api("GET", "/rh/folha?mes=2026-08")).j.itens.find((i) => i.personId === P.id);
  ok("agosto: esperado = 1 salário", f8.esperado === 1800000);
  console.log(R.join("\n"));
  console.log(`\n${R.filter((z) => z.startsWith("OK")).length}/${R.length} OK`);
  await prisma.$disconnect();
})().catch(async (er) => { console.log(R.join("\n")); console.error("ERRO:", er.stack); await prisma.$disconnect(); process.exit(1); });
