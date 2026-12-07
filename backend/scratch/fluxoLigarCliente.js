/**
 * «Também é cliente» (Sim/Não) no Editar Fornecedor, na API de TESTE
 * (porta 4100, base inforcliente_teste_fin). Nunca toca na API real.
 *
 *   node scratch/fluxoLigarCliente.js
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
const ver = (id) => db.supplier.findUnique({ where: { id }, select: { name: true, clientId: true, roles: true } });

(async () => {
  const u = await db.user.findFirst({ where: { role: "admin" } });
  T = jwt.sign({ sub: u.id, email: u.email, name: u.name || "Admin", role: "admin" }, process.env.JWT_SECRET, { expiresIn: "10m" });
  const [s1] = await db.supplier.findMany({ where: { clientId: null }, take: 1, orderBy: { name: "asc" }, select: { id: true, name: true } });
  const nCli0 = await db.client.count();

  // 1 · Sim, sem cliente com o mesmo nome → cria o cliente
  let r = await call("PATCH", `/suppliers/${s1.id}`, { name: s1.name, tambemCliente: true });
  let a = await ver(s1.id);
  const cli = a.clientId ? await db.client.findUnique({ where: { id: a.clientId }, select: { name: true, code: true } }) : null;
  ok("1 Sim cria o cliente com o mesmo nome", r.s === 200 && cli?.name === s1.name && a.roles.includes("CLIENTE") && (await db.client.count()) === nCli0 + 1, r.s !== 200 ? JSON.stringify(r.j) : `${cli?.code} · ${cli?.name} · papéis ${a.roles.join(", ")}`);

  // 2 · Gravar de novo com Sim não cria outro
  r = await call("PATCH", `/suppliers/${s1.id}`, { name: s1.name, tambemCliente: true });
  ok("2 repetir Sim não duplica o cliente", r.s === 200 && (await db.client.count()) === nCli0 + 1 && (await ver(s1.id)).clientId === a.clientId);

  // 3 · Editar sem o campo não mexe
  r = await call("PATCH", `/suppliers/${s1.id}`, { name: s1.name, phone: "923000000" });
  ok("3 editar o resto não mexe na ligação", r.s === 200 && (await ver(s1.id)).clientId === a.clientId);

  // 4 · Não desliga (o cliente fica, com as faturas que tiver)
  r = await call("PATCH", `/suppliers/${s1.id}`, { name: s1.name, tambemCliente: false });
  const b = await ver(s1.id);
  ok("4 Não desliga", r.s === 200 && b.clientId === null && !b.roles.includes("CLIENTE") && b.roles.length > 0, `papéis ${b.roles.join(", ")}`);

  // 5 · Sim outra vez → volta a ligar ao mesmo cliente (mesmo nome), sem criar
  r = await call("PATCH", `/suppliers/${s1.id}`, { name: s1.name, tambemCliente: true });
  ok("5 Sim de novo liga ao cliente existente com o mesmo nome", r.s === 200 && (await ver(s1.id)).clientId === a.clientId && (await db.client.count()) === nCli0 + 1);

  console.log(R.join("\n"));
  console.log(`\n${R.filter((x) => x.startsWith("✔")).length}/${R.length} passos certos`);
  await db.$disconnect();
})().catch(async (e) => {
  console.log(R.join("\n"));
  console.error("ERRO:", e.message);
  await db.$disconnect();
  process.exit(1);
});
