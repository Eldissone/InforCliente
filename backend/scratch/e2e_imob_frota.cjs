/** Teste de ponta a ponta: viatura ↔ Imobilizado (base de teste, API 4100). */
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
  const s = String(Date.now()).slice(-6);
  const antes = await prisma.fixedAsset.count();
  let r = await api("POST", "/fleet/vehicles", { plate: `E2E-${s}`, kind: "Camião", tipologia: "VIATURA", brand: "Hino", model: "500", ownership: "PROPRIA", acquisitionValue: 60000000, details: { dataEntrada: "2025-01-15", vin: "jx123" } });
  const V = r.j;
  ok("viatura própria com valor gravada", r.s === 201, `${r.s} ${r.j.message || ""}`);
  let b = await prisma.fixedAsset.findFirst({ where: { vehicleId: V.id } });
  ok("o bem nasce no imobilizado: pesados, Frota, 5 anos", b && b.assetClass === "VIATURAS PESADAS E CAMIÕES" && b.allocation === "FROTA" && Number(b.usefulLifeYears) === 5 && Number(b.value) === 60000000 && b.description === `HINO 500 E2E-${s}`, JSON.stringify(b && { c: b.assetClass, d: b.description }));
  await api("PATCH", `/fleet/vehicles/${V.id}`, { notes: "editada" });
  ok("gravar de novo não duplica o bem", (await prisma.fixedAsset.count({ where: { vehicleId: V.id } })) === 1);
  const boot = (await api("GET", "/fleet/bootstrap")).j;
  const v = boot.viaturas.find((x) => x.id === V.id);
  ok("a ficha da viatura traz o bem e a amortização", v._imob?.code === b.code && v._imob.valor === 60000000 && v._imob.mensal === 1000000, JSON.stringify(v._imob));
  const im = (await api("GET", "/finance/imobilizado")).j;
  ok("no Imobilizado, o bem mostra a viatura", im.items.some((x) => x.id === b.id && x.vehicle?.plate === `E2E-${s}` && x.centroCusto === "CC-FROTA"));

  r = await api("POST", "/fleet/vehicles", { plate: `E2A-${s}`, kind: "Ligeiro", tipologia: "VIATURA", brand: "Toyota", model: "Hilux", ownership: "ALUGADA", acquisitionValue: 1000 });
  ok("alugada não entra", r.s === 201 && !(await prisma.fixedAsset.findFirst({ where: { vehicleId: r.j.id } })));
  r = await api("POST", `/fleet/vehicles/${r.j.id}/imobilizado`);
  ok("e o botão recusa", r.s === 400, r.j.message);

  r = await api("POST", "/fleet/vehicles", { plate: `E2S-${s}`, kind: "Ligeiro", tipologia: "VIATURA", brand: "Toyota", model: "Hilux", ownership: "PROPRIA" });
  const V3 = r.j;
  ok("sem valor não entra", !(await prisma.fixedAsset.findFirst({ where: { vehicleId: V3.id } })));
  r = await api("POST", `/fleet/vehicles/${V3.id}/imobilizado`);
  ok("registar sem valor pede o valor", r.s === 400 && /valor de aquisição/.test(r.j.message), r.j.message);
  await prisma.fleetVehicle.update({ where: { id: V3.id }, data: { acquisitionValue: 20000000, year: 2023 } });
  r = await api("POST", `/fleet/vehicles/${V3.id}/imobilizado`);
  b = await prisma.fixedAsset.findFirst({ where: { vehicleId: V3.id } });
  ok("«Registar no imobilizado» (viatura antiga): ligeiras, 4 anos, data do ano", r.s === 201 && b.assetClass === "VIATURAS LIGEIRAS" && b.acquisitionDate.toISOString().slice(0, 10) === "2023-01-01" && r.j.code === b.code);
  ok("três bens a mais no total? não: dois", (await prisma.fixedAsset.count()) === antes + 2);
  console.log(R.join("\n"));
  console.log(`\n${R.filter((z) => z.startsWith("OK")).length}/${R.length} OK`);
  await prisma.$disconnect();
})().catch(async (er) => { console.log(R.join("\n")); console.error("ERRO:", er.stack); await prisma.$disconnect(); process.exit(1); });
