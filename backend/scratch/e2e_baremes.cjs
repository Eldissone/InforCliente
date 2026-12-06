/**
 * Teste de ponta a ponta dos Baremes da Frota (só na base de teste, API na porta 4100).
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
  const V = await prisma.fleetVehicle.create({ data: { code: `E2E-V-${s}`, plate: `E2E-${s}`, kind: "Ligeiro", brand: "Toyota", model: "Hilux", tipologia: "VIATURA", unit: "KM", acquisitionValue: 13200000, refConsumption: 10 } });
  const M = await prisma.fleetVehicle.create({ data: { code: `E2E-M-${s}`, plate: `E2E-M-${s}`, kind: "Máquina", brand: "CAT", model: "320", tipologia: "MAQUINA", unit: "HORAS" } });
  const hoje = new Date();
  await prisma.fleetFuel.create({ data: { code: `E2E-A-${s}`, date: hoje, vehicleId: V.id, liters: 50, pricePerLiter: 400, amount: 20000, odometer: 1000 } });
  await prisma.fleetIntervention.create({ data: { code: `E2E-I-${s}`, date: hoje, vehicleId: V.id, laborCost: 100000, partsCost: 164000, type: "PREVENTIVA", description: "Revisão E2E" } }).catch((e) => ok("criar intervenção de teste", false, e.message.split("\n").pop()));

  let r = await api("GET", "/fleet/baremes");
  let x = r.j.items?.find((i) => i.id === V.id);
  ok("lista os baremes, com o calculado da viatura", r.s === 200 && x && x.calc.un === "Dia" && x.calc.detalhe.amortAnual === 2376000 && x.calc.custo > 0, JSON.stringify(x?.calc && { custo: x.calc.custo, parado: x.calc.parado, falta: x.calc.falta }));
  ok("sem barem aprovado", x?.estado.k === "sem");
  ok("falta a data de aquisição", x?.calc.falta.includes("data de aquisição"));
  const m = r.j.items.find((i) => i.id === M.id);
  ok("máquina: por hora, com dados em falta", m?.calc.un === "Hora" && m.calc.falta.includes("valor de aquisição"));

  r = await api("PATCH", `/fleet/baremes/${V.id}/dados`, { dataAquisicao: "2024-12-06", dias: 220, kmDia: 80, resid: 20 });
  r = await api("GET", "/fleet/baremes");
  x = r.j.items.find((i) => i.id === V.id);
  ok("guardar os dados contabilísticos recalcula", x.calc.falta.length === 0 && x.calc.detalhe.dias === 220 && x.calc.detalhe.kmDia === 80 && x.calc.detalhe.amortAnual === 2112000, JSON.stringify(x.calc.detalhe));

  r = await api("POST", "/fleet/baremes/aprovar", { ids: [V.id, M.id], nota: "E2E" });
  ok("aprovar: só os que têm custo calculado", r.s === 200 && r.j.aprovados >= 1, JSON.stringify(r.j));
  r = await api("GET", "/fleet/baremes");
  x = r.j.items.find((i) => i.id === V.id);
  ok("aprovado fica em vigor e «em dia», com histórico", x.vigor?.custo === x.calc.custo && x.estado.k === "ok" && x.vigor.hist.length === 1 && /E2E/.test(x.vigor.hist[0].t));

  await api("PATCH", `/fleet/baremes/${V.id}/dados`, { precoL: 800 });
  r = await api("GET", "/fleet/baremes");
  x = r.j.items.find((i) => i.id === V.id);
  ok("variação > 10 % pede revisão", x.estado.k === "var", x.estado.l);

  const vazio = await api("POST", "/fleet/baremes/aprovar", { ids: [] });
  ok("aprovar sem viaturas é recusado", vazio.s === 400);
  const op = await prisma.user.findFirst({ where: { role: "cliente" } });
  if (op) {
    const t2 = jwt.sign({ sub: op.id, email: op.email, name: op.name, role: "cliente", clientId: op.clientId || null }, config.jwtSecret, { expiresIn: "1h" });
    const n = await api("POST", "/fleet/baremes/aprovar", { ids: [V.id] }, t2);
    ok("utilizador do portal não aprova", n.s === 403 || n.s === 401, String(n.s));
  }

  console.log(R.join("\n"));
  console.log(`\n${R.filter((z) => z.startsWith("OK")).length}/${R.length} OK`);
  await prisma.$disconnect();
})().catch(async (er) => {
  console.log(R.join("\n"));
  console.error("ERRO:", er.stack);
  await prisma.$disconnect();
  process.exit(1);
});
