/**
 * Teste de ponta a ponta dos Pneus da Frota (só na base de teste, API na porta 4100).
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
  const V = await prisma.fleetVehicle.create({ data: { code: `E2E-V-${s}`, plate: `E2E-${String(s).slice(-6)}`, kind: "CAMIÃO", brand: "HINO", model: "300", odometer: 40000 } });

  let r = await api("POST", "/fleet/tyres", { vehicleId: V.id, pos: "E9X", installDate: "2026-06-01" });
  ok("posição fora do esquema é recusada", r.s === 400, r.j.message);
  r = await api("POST", "/fleet/tyres", { vehicleId: V.id, pos: "E1E", installDate: "2026-06-01", installOdometer: 10000, brand: "bridgestone", size: "215/75 r17.5", cost: 120000 });
  const A = r.j;
  ok("regista o pneu, com o rótulo da posição e os valores por defeito", r.s === 201 && A.position === "Eixo 1 (dianteiro) · Esquerdo" && A.treadInitial === 8 && A.lifeKm === 60000 && A.brand === "BRIDGESTONE" && /^PN-/.test(A.code), JSON.stringify({ s: r.s, pos: A.position, code: A.code }));
  r = await api("POST", "/fleet/tyres", { vehicleId: V.id, pos: "E2EE", installDate: "2026-06-01", installOdometer: 10000, treadCurrent: 3 });
  const B = r.j;
  ok("camião HINO: eixo traseiro duplo (E2EE)", r.s === 201);

  let b = await api("GET", "/fleet/bootstrap");
  const pa = b.j.pneus.find((p) => p.id === A.id);
  const pb = b.j.pneus.find((p) => p.id === B.id);
  ok("desgaste: 30 000 km de 60 000 → Bom (50 %)", pa?._calc.e[0] === "Bom" && pa._calc.deg === 0.5 && pa._calc.rest === 30000, JSON.stringify(pa?._calc));
  ok("piso no mínimo → Substituir", pb?._calc.e[0] === "Substituir");
  const vv = b.j.viaturas.find((v) => v.id === V.id);
  ok("a viatura traz o esquema dos eixos", vv?._eixos === "S,D" && vv._posicoes.length === 7, `${vv?._eixos} ${vv?._posicoes?.length}`);
  const ov = await api("GET", "/fleet/overview");
  const al = (ov.j.alertas || []).find((x) => x.vid === V.id && x.area === "Pneus");
  ok("alerta «Pneu a substituir»", al?.problema === "Pneu a substituir", JSON.stringify(al || ov.s));

  // troca: um pneu novo em E2EE tira o que lá estava
  r = await api("POST", "/fleet/tyres", { vehicleId: V.id, pos: "E2EE", installDate: "2026-12-01", installOdometer: 40000, mountReason: "Desgaste", cost: 130000 });
  const C = r.j;
  const bAntes = await prisma.fleetTyre.findUnique({ where: { id: B.id } });
  ok("troca: o pneu que lá estava fica Removido, com os km e o substituto", bAntes.status === "Removido" && Number(bAntes.removalOdometer) === 40000 && bAntes.replacedBy === C.code && /substituído por/.test(bAntes.history[0]?.t || ""), bAntes.status);

  // rotação: o pneu A (E1E) passa para E2EE; o C (E2EE) vai para E1E
  r = await api("PATCH", `/fleet/tyres/${A.id}`, { pos: "E2EE" });
  const cDepois = await prisma.fleetTyre.findUnique({ where: { id: C.id } });
  ok("rotação: os dois trocam de posição", r.s === 200 && r.j.pos === "E2EE" && cDepois.pos === "E1E" && cDepois.status === "Montado" && /Rotação/.test(cDepois.history[0]?.t || ""), `${r.s} ${cDepois.pos}`);

  // remover
  r = await api("PATCH", `/fleet/tyres/${A.id}`, { status: "Removido", removalReason: "Furo" });
  ok("remover: fica com a data de remoção", r.s === 200 && r.j.status === "Removido" && Boolean(r.j.removalDate));

  const cus = await api("GET", `/fleet/overview`);
  ok("os pneus entram nos custos da frota (Pneus)", cus.s === 200);
  const dados = await api("GET", "/fleet/bootstrap");
  ok("custo dos pneus contado na categoria Pneus", (dados.j.listas?.categoriasCusto || []).includes("Pneus"));

  console.log(R.join("\n"));
  console.log(`\n${R.filter((z) => z.startsWith("OK")).length}/${R.length} OK`);
  await prisma.$disconnect();
})().catch(async (er) => {
  console.log(R.join("\n"));
  console.error("ERRO:", er.stack);
  await prisma.$disconnect();
  process.exit(1);
});
