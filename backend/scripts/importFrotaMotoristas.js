/**
 * Importa motoristas para a Frota a partir de um JSON (uma linha por motorista:
 * code, name, licenseNumber, licenseCategory, licenseExpiry, phone, status,
 * department, notes, plate / plates).
 *
 *   node scripts/importFrotaMotoristas.js scripts/data/frota-motoristas-2026-11.json            (simulação)
 *   node scripts/importFrotaMotoristas.js scripts/data/frota-motoristas-2026-11.json --aplicar  (grava)
 *
 * Não duplica: um motorista cujo nome (ou n.º de carta) já existe é ignorado.
 * Se a linha indicar `plate` (ou `plates`), associa o motorista como motorista
 * habitual das viaturas correspondentes que existam na frota e não tenham
 * motorista atribuído.
 */

require("dotenv").config({ quiet: true });
const fs = require("fs");
const path = require("path");
const { PrismaClient } = require("@prisma/client");
const F = require("../src/services/fleet/fleetCore");

const prisma = new PrismaClient();
const ficheiro = process.argv[2];
const aplicar = process.argv.includes("--aplicar");
if (!ficheiro) {
  console.error("Indique o ficheiro JSON.");
  process.exit(1);
}

const CATEGORIAS = new Set(F.LISTAS.categoriasCarta);
const ESTADOS = new Set(["Ativo", "Inativo"]);
const normNome = (s) => String(s || "").trim().replace(/\s+/g, " ").toUpperCase();
const normCarta = (s) => String(s || "").trim().replace(/\s+/g, "").toUpperCase();
const normMat = (s) => String(s || "").trim().toUpperCase().replace(/\s+/g, "-");

function parseData(v) {
  if (!v) return null;
  const s = String(v).trim().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) throw new Error(`Data de validade inválida: ${v}`);
  return new Date(`${s}T00:00:00Z`);
}

function linhaParaMotorista(r) {
  const name = String(r.name || "").trim().replace(/\s+/g, " ");
  const licenseNumber = String(r.licenseNumber || "").trim().toUpperCase() || null;
  const cat = String(r.licenseCategory || "").trim();
  const licenseCategory = cat ? (CATEGORIAS.has(cat) ? cat : cat) : null;
  const licenseExpiry = parseData(r.licenseExpiry);
  const phone = String(r.phone || "").trim() || null;
  const status = ESTADOS.has(r.status) ? r.status : "Ativo";
  const department = String(r.department || "").trim() || null;
  const notes = String(r.notes || "").trim() || null;
  const plates = (Array.isArray(r.plates) ? r.plates : r.plate ? [r.plate] : []).map(normMat).filter(Boolean);
  const codePref = String(r.code || "").trim().toUpperCase() || null;
  return {
    codePref,
    plates,
    data: { name, licenseNumber, licenseCategory, licenseExpiry, phone, status, department, notes },
  };
}

(async () => {
  const linhas = JSON.parse(fs.readFileSync(path.resolve(ficheiro), "utf8"));
  const [existentes, viaturas] = await Promise.all([
    prisma.fleetDriver.findMany({ select: { id: true, code: true, name: true, licenseNumber: true } }),
    prisma.fleetVehicle.findMany({ select: { id: true, plate: true, driverId: true } }),
  ]);

  const porNome = new Map(existentes.map((m) => [normNome(m.name), m]));
  const porCarta = new Map(existentes.filter((m) => m.licenseNumber).map((m) => [normCarta(m.licenseNumber), m]));
  const codigosUsados = new Set(existentes.map((m) => m.code));
  const viaturaPorMat = new Map(viaturas.map((v) => [v.plate, v]));

  const novos = [];
  const ignorados = [];
  const associacoes = [];
  const avisosViatura = [];
  const vistosNome = new Set();
  const vistosCarta = new Set();

  for (const r of linhas) {
    const { codePref, plates, data } = linhaParaMotorista(r);
    if (!data.name) {
      ignorados.push(["(sem nome)", "linha sem nome"]);
      continue;
    }
    const kNome = normNome(data.name);
    const kCarta = data.licenseNumber ? normCarta(data.licenseNumber) : "";
    const jaExiste = porNome.get(kNome) || (kCarta ? porCarta.get(kCarta) : null);

    if (jaExiste || vistosNome.has(kNome) || (kCarta && vistosCarta.has(kCarta))) {
      ignorados.push([data.name, jaExiste ? `já registado (${jaExiste.code})` : "duplicado no ficheiro"]);
      if (jaExiste && plates.length) {
        for (const p of plates) {
          const v = viaturaPorMat.get(p);
          if (!v) avisosViatura.push(`${p} (${data.name}) — matrícula não existe na frota`);
          else if (!v.driverId) associacoes.push({ plate: p, vehicleId: v.id, driverId: jaExiste.id, driverName: jaExiste.name });
        }
      }
      continue;
    }

    vistosNome.add(kNome);
    if (kCarta) vistosCarta.add(kCarta);

    const code = codePref && !codigosUsados.has(codePref)
      ? codePref
      : F.proximoCodigo("MOT", [...codigosUsados]);
    codigosUsados.add(code);
    data.code = code;

    const validPlates = [];
    for (const p of plates) {
      const v = viaturaPorMat.get(p);
      if (!v) avisosViatura.push(`${p} (${data.name}) — matrícula não existe na frota`);
      else if (v.driverId) avisosViatura.push(`${p} (${data.name}) — viatura já tem motorista atribuído`);
      else validPlates.push({ plate: p, vehicleId: v.id });
    }

    novos.push({ data, validPlates });
  }

  console.log(`${linhas.length} linha(s) no ficheiro · ${novos.length} a criar · ${ignorados.length} ignorada(s)`);
  for (const n of novos) {
    const d = n.data;
    const val = d.licenseExpiry ? d.licenseExpiry.toISOString().slice(0, 10) : "—";
    const viats = n.validPlates.length ? `   → viatura: ${n.validPlates.map((v) => v.plate).join(", ")}` : "";
    console.log(`  ${d.code}  ${d.name.slice(0, 32).padEnd(32)} ${(d.licenseNumber || "—").padEnd(11)} ${(d.licenseCategory || "—").padEnd(4)} ${val.padEnd(11)} ${(d.phone || "—").padEnd(10)} ${d.status}${viats}`);
  }
  ignorados.forEach(([n, m]) => console.log(`  ignorado: ${n} — ${m}`));
  associacoes.forEach((a) => console.log(`  associar viatura: ${a.plate} → ${a.driverName}`));
  avisosViatura.forEach((w) => console.log(`  aviso viatura: ${w}`));

  if (!aplicar) {
    console.log("\nSimulação: nada foi gravado. Para gravar, repita com --aplicar.");
  } else {
    await prisma.$transaction(async (tx) => {
      for (const n of novos) {
        const criado = await tx.fleetDriver.create({ data: n.data });
        for (const v of n.validPlates) {
          await tx.fleetVehicle.update({ where: { id: v.vehicleId }, data: { driverId: criado.id } });
        }
      }
      for (const a of associacoes) {
        await tx.fleetVehicle.update({ where: { id: a.vehicleId }, data: { driverId: a.driverId } });
      }
    });
    console.log(`\nGravado(s) ${novos.length} motorista(s)${associacoes.length ? ` e ${associacoes.length} associação(ões) de viatura` : ""}.`);
  }
  await prisma.$disconnect();
})().catch(async (e) => {
  console.error("Falhou:", e.message);
  await prisma.$disconnect();
  process.exit(1);
});
