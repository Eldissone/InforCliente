/**
 * Editar Terceiro (PUT /suppliers/terceiro/:id) na API de TESTE (porta 4100,
 * base inforcliente_teste_fin). Nunca toca na API real.
 *
 *   node scratch/fluxoEditarTerceiro.js
 */
require("dotenv").config({ quiet: true });
const fs = require("fs");
const path = require("path");
const jwt = require("jsonwebtoken");
const { PrismaClient } = require("@prisma/client");

const API = "http://localhost:4100";
const url = fs.readFileSync(path.join(__dirname, ".teste-db-url"), "utf8").trim();
if (!/inforcliente_teste_fin/.test(url)) throw new Error("Não é a base de teste.");
const db = new PrismaClient({ datasources: { db: { url } } });
const R = [];
const ok = (passo, cond, det = "") => R.push(`${cond ? "✔" : "✖"} ${passo}${det ? ` — ${det}` : ""}`);
let T = "";
async function call(m, p, body) {
  const r = await fetch(API + p, { method: m, headers: { Authorization: `Bearer ${T}`, "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const txt = await r.text();
  let j;
  try { j = JSON.parse(txt); } catch { j = { raw: txt.slice(0, 160) }; }
  return { s: r.status, j };
}

(async () => {
  const u = await db.user.findFirst({ where: { role: "admin" } });
  T = jwt.sign({ sub: u.id, email: u.email, name: u.name || "Admin", role: "admin" }, process.env.JWT_SECRET, { expiresIn: "10m" });
  const [s1, s2] = await db.supplier.findMany({ take: 2, orderBy: { name: "asc" }, include: { bankAccounts: true } });
  const g = await call("GET", `/suppliers/${s1.id}`);
  ok("1 abrir o terceiro (como a ficha faz)", g.s === 200, `${g.j.name} · NIF ${g.j.nif || "—"} · papéis ${(g.j.roles || []).join(", ")} · ${g.j.bankAccounts?.length || 0} conta(s)`);

  const base = {
    code: s1.code || null,
    name: s1.name,
    nif: s1.nif || "5000000001",
    roles: ["FORNECEDOR", "CLIENTE"],
    country: "Angola",
    region: "Luanda",
    address: "RUA TESTE, 1",
    setorCliente: "Empresa",
    setorFornecedor: "Prestador de Serviços",
    cliente: { cond: "30 dias", regimeIva: "Regime geral (14%)", seguroConstrucao: false, seguroGarantia: true, moeda: "AOA", desconto: null },
    fornecedor: { limiteCredito: 500000, cond: "60 dias", regimeIva: "Regime geral (14%)", retencao: true, moeda: "AOA", desconto: false },
    contas: [
      { iban: "AO06004000000000000000001", accountNumber: null, bankName: "BAI", description: "principal" },
      { iban: null, accountNumber: "123456789", bankName: "BFA", description: "só n.º de conta" },
    ],
    contatos: [{ nome: "ANA TESTE", cargo: "Gerente", telefone: "923000000", email: "ana@teste.ao" }],
  };
  let r = await call("PUT", `/suppliers/terceiro/${s1.id}`, base);
  let a = await db.supplier.findUnique({ where: { id: s1.id }, include: { bankAccounts: true } });
  const cli = a.clientId ? await db.client.findUnique({ where: { id: a.clientId }, select: { name: true } }) : null;
  ok("2 gravar a ficha completa", r.s === 200, r.s !== 200 ? JSON.stringify(r.j).slice(0, 200) : `papéis ${a.roles.join(", ")} · tipo ${a.type} · cond ${a.paymentTerm} · retenção ${a.withholdingPercent}% · telefone ${a.phone}`);
  ok("3 Cliente marcado liga/cria o cliente", Boolean(cli), cli ? `cliente «${cli.name}»` : "sem cliente");
  ok("4 contas bancárias (com e sem IBAN)", a.bankAccounts.length === 2 && a.bankAccounts.some((b) => !b.iban && b.accountNumber === "123456789"), a.bankAccounts.map((b) => `${b.bankName}:${b.iban || b.accountNumber}`).join(", "));
  ok("5 setor do cliente e condições guardados no perfil", a.profile?.setorCliente === "Empresa" && a.profile?.cliente?.cond === "30 dias" && a.profile?.fornecedor?.limiteCredito === 500000);

  if (s2) {
    r = await call("PUT", `/suppliers/terceiro/${s1.id}`, { ...base, nif: s2.nif || "x" });
    ok("6 recusa NIF de outro terceiro", !s2.nif || r.s === 409, s2.nif ? `${r.s}` : "(o outro não tem NIF)");
    if (s2.code) {
      r = await call("PUT", `/suppliers/terceiro/${s1.id}`, { ...base, code: s2.code });
      ok("7 recusa código de outro terceiro", r.s === 409, `${r.s} ${r.j.error || ""}`);
    }
  }
  r = await call("PUT", `/suppliers/terceiro/${s1.id}`, { ...base, roles: ["FORNECEDOR"], cliente: null, setorCliente: null, contas: [] });
  a = await db.supplier.findUnique({ where: { id: s1.id }, include: { bankAccounts: true } });
  ok("8 tirar Cliente desliga; sem contas apaga-as", r.s === 200 && a.clientId === null && !a.roles.includes("CLIENTE") && a.bankAccounts.length === 0 && a.iban === null);
  r = await call("PUT", `/suppliers/terceiro/${s1.id}`, { ...base, roles: ["FORNECEDOR"], fornecedor: null });
  ok("9 recusa fornecedor sem condições", r.s === 400, `${r.s} ${r.j.error || ""}`);

  console.log(R.join("\n"));
  console.log(`\n${R.filter((x) => x.startsWith("✔")).length}/${R.length} passos certos`);
  await db.$disconnect();
})().catch(async (e) => {
  console.log(R.join("\n"));
  console.error("ERRO:", e.message);
  await db.$disconnect();
  process.exit(1);
});
