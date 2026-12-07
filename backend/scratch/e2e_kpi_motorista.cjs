/** Teste de ponta a ponta: receção na oficina e KPI do motorista (base de teste, API 4100). */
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
  const M = await prisma.fleetDriver.create({ data: { code: `E2E-M-${s}`, name: "E2E MOTORISTA KPI", status: "Ativo" } });
  const V = await prisma.fleetVehicle.create({ data: { code: `E2E-V-${s}`, plate: `E2E-${String(s).slice(-6)}`, kind: "Ligeiro", brand: "Toyota", model: "Hilux", driverId: M.id } });
  let b = (await api("GET", "/fleet/bootstrap")).j;
  ok("sem registos: sem KPI", b.motoristas.find((m) => m.id === M.id)._kpi.cls === "");

  const OT = (await api("POST", "/fleet/workshop", { modo: "frota", vehicleId: V.id, tipoServ: "Reparação", trab: [{ desc: "REVISÃO" }] })).j;
  const w = (await api("GET", "/fleet/workshop")).j;
  ok("a oficina tem a lista de verificação e os motoristas", w.listas.rececao.checklist.length === 12 && w.motoristas.some((m) => m.id === M.id) && w.viaturas.find((v) => v.id === V.id).driverId === M.id);
  let r = await api("PATCH", `/fleet/workshop/${OT.id}`, { rec: { d: "2026-12-07T08:30", km: "15000", comb: "½", motId: M.id, hInt: "2", hExt: "3", chk: { kit: "Falta", carro: "Danificado", luzes: "OK" }, enc: "riscos na porta", falta: "triângulo" } });
  ok("receção gravada na OT", r.s === 200 && r.j.workOrder.rec.hInt === "2" && r.j.workOrder.rec.chk.kit === "Falta", `${r.s} ${r.j.message || ""}`);
  await api("POST", "/fleet/incidents", { date: "2026-12-05", vehicleId: V.id, driverId: M.id, type: "Multa", description: "EXCESSO DE VELOCIDADE" });
  b = (await api("GET", "/fleet/bootstrap")).j;
  const k = b.motoristas.find((m) => m.id === M.id)._kpi;
  // higiene (2+3)/2 = 2,5 → −12; multa −10; 2 faltas/danos −4 → 74
  ok("KPI: 74 · Atenção", k.sc === 74 && k.cls === "Atenção" && k.hi === 2 && k.he === 3 && k.mu === 1 && k.fal === 2, JSON.stringify(k));
  const h = b.motoristas.find((m) => m.id === M.id)._hist;
  ok("histórico: receção e multa", h.some((x) => x.tipo === "Receção na oficina" && x.abre[1] === OT.id) && h.some((x) => x.tipo === "Multa"));
  r = await api("PATCH", `/fleet/workshop/${OT.id}`, { tec: "JOÃO" });
  const I = await prisma.fleetIntervention.findUnique({ where: { id: OT.id } });
  ok("gravar outros campos não apaga a receção", I.workOrder.rec?.hInt === "2");
  console.log(R.join("\n"));
  console.log(`\n${R.filter((z) => z.startsWith("OK")).length}/${R.length} OK`);
  await prisma.$disconnect();
})().catch(async (er) => { console.log(R.join("\n")); console.error("ERRO:", er.stack); await prisma.$disconnect(); process.exit(1); });
