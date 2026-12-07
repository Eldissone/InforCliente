/**
 * Importa contas e cartões (T5 Contas e Cartões) a partir de um JSON
 * ({ contas: [{ codigo, banco, tipo, numeroConta, iban, validade }] }).
 *
 *   node scripts/importContasCartoes.js scripts/data/contas-cartoes-2026-11.json            (simulação)
 *   node scripts/importContasCartoes.js scripts/data/contas-cartoes-2026-11.json --aplicar  (grava)
 *
 * Cria cada conta como o «+ Nova Conta / Cartão» da app: um fundo e o cartão,
 * com o n.º de conta e o IBAN guardados no registo, saldo inicial 0.
 * Não duplica: uma conta com o mesmo código, ou o mesmo IBAN, que já existe é
 * ignorada. Um IBAN com os dígitos de controlo errados pára a importação.
 */
require("dotenv").config({ quiet: true });
const fs = require("fs");
const path = require("path");
const { PrismaClient } = require("@prisma/client");
const CARDS = require("../src/services/finance/cards");

const prisma = new PrismaClient();
const ficheiro = process.argv[2];
const aplicar = process.argv.includes("--aplicar");
if (!ficheiro) {
  console.error("Indique o ficheiro JSON.");
  process.exit(1);
}

const limpa = (v) => String(v || "").replace(/\s+/g, "").toUpperCase();
/** IBAN válido (ISO 13616, mod 97 = 1). */
function ibanValido(iban) {
  const s = limpa(iban);
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]+$/.test(s)) return false;
  const r = (s.slice(4) + s.slice(0, 4)).replace(/[A-Z]/g, (c) => String(c.charCodeAt(0) - 55));
  let m = 0;
  for (const d of r) m = (m * 10 + Number(d)) % 97;
  return m === 1;
}

(async () => {
  const J = JSON.parse(fs.readFileSync(path.resolve(ficheiro), "utf8"));
  const contas = J.contas || [];
  const maus = contas.filter((c) => c.iban && !ibanValido(c.iban));
  if (maus.length) {
    console.error(`IBAN inválido — corrija o ficheiro antes de importar:\n${maus.map((c) => `  ${c.codigo}: ${c.iban}`).join("\n")}`);
    process.exit(1);
  }
  const atuais = await prisma.pettyCashCard.findMany({ select: { label: true, cardNumberMasked: true, fund: { select: { notes: true } } } });
  const codigos = new Set(atuais.map((c) => c.label.trim().toUpperCase()));
  const ibans = new Set(
    atuais
      .flatMap((c) => {
        let meta = {};
        try {
          meta = JSON.parse(c.fund?.notes || "{}");
        } catch {
          /* notas antigas, sem meta */
        }
        return [limpa(c.cardNumberMasked), limpa(meta.iban)];
      })
      .filter((x) => x.startsWith("AO"))
  );

  const novas = [];
  const ignoradas = [];
  for (const c of contas) {
    const label = String(c.codigo).trim().toUpperCase();
    const iban = limpa(c.iban);
    if (codigos.has(label) || (iban && ibans.has(iban))) {
      ignoradas.push(`${label} (${codigos.has(label) ? "código" : "IBAN"} já existe)`);
      continue;
    }
    if (!["DEBITO", "PREPAGO", "CREDITO"].includes(c.tipo)) {
      console.error(`${label}: tipo «${c.tipo}» desconhecido (DEBITO, PREPAGO ou CREDITO).`);
      process.exit(1);
    }
    novas.push({ ...c, label, iban, bank: CARDS.bancoSig(c.banco) || String(c.banco).trim(), numeroConta: limpa(c.numeroConta), validade: c.validade ? String(c.validade).slice(0, 7) : "" });
    codigos.add(label);
    if (iban) ibans.add(iban);
  }

  console.log(`${contas.length} conta(s) no ficheiro · ${novas.length} nova(s) · ${ignoradas.length} já existente(s)`);
  novas.forEach((c) => console.log(`  + ${c.label.padEnd(16)} ${c.bank.padEnd(5)} ${c.tipo.padEnd(8)} ${c.numeroConta.padEnd(15)} ${c.iban}${c.validade ? `  validade ${c.validade}` : ""}`));
  ignoradas.forEach((x) => console.log(`  = ${x}`));

  if (!aplicar) {
    console.log("\nSimulação: nada foi gravado. Para gravar, repita com --aplicar.");
    return prisma.$disconnect();
  }
  for (const c of novas) {
    await prisma.$transaction(async (tx) => {
      const fund = await tx.pettyCashFund.create({
        data: {
          projectId: null,
          name: c.label,
          currency: "AOA",
          initialBalance: "0",
          currentBalance: "0",
          notes: CARDS.serializeCardMeta({ accountNumber: c.numeroConta, iban: c.iban, validade: c.validade, notes: "" }),
          active: true,
          createdBy: "Importação (contas-cartoes)",
        },
      });
      await tx.pettyCashCard.create({
        data: {
          fundId: fund.id,
          label: c.label,
          bank: c.bank,
          lastDigits: null,
          cardNumberMasked: c.iban || c.numeroConta || null,
          type: c.tipo,
          expiresAt: c.validade ? new Date(`${c.validade}-01T00:00:00Z`) : null,
          initialBalance: "0",
          currentBalance: "0",
          active: true,
        },
      });
    });
  }
  console.log(`\nGravado: ${novas.length} conta(s).`);
  await prisma.$disconnect();
})().catch(async (e) => {
  console.error("ERRO:", e.message);
  await prisma.$disconnect();
  process.exit(1);
});
