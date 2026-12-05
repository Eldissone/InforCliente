/**
 * Teste de ponta a ponta das operações de armazém (só na base de teste, API na porta 4100):
 * entrada ao custo → custo médio; transferência ao custo médio (não é custo);
 * consumo na obra ao custo médio (custo da obra); inventário por contagem (só a diferença).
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
const st = async (w, p) => prisma.warehouseStock.findFirst({ where: { warehouseId: w, productId: p, ownerId: null } });

(async () => {
  const admin = await prisma.user.findFirst({ where: { role: "admin" } });
  T = jwt.sign({ sub: admin.id, email: admin.email, name: admin.name, role: "admin", clientId: null }, config.jwtSecret, { expiresIn: "1h" });
  const A = await prisma.warehouse.create({ data: { name: "E2E Armazém A", type: "CENTRAL" } });
  const B = await prisma.warehouse.create({ data: { name: "E2E Armazém B", type: "CENTRAL" } });
  const P = await prisma.product.create({ data: { name: "E2E CABO 16MM", unit: "UN" } });
  const obra = await prisma.project.findFirst({ where: { active: true } });

  const op = await api("GET", `/compras-stock/operacoes/opcoes?armazem=${A.id}`);
  ok("opções do formulário", op.s === 200 && op.j.armazens.some((a) => a.id === A.id) && op.j.produtos.some((p) => p.id === P.id));

  let r = await api("POST", "/compras-stock/operacoes", { tipo: "ENTRADA", armazemId: A.id, inicial: true, linhas: [{ produtoId: P.id, quantidade: 10, custo: 100 }] });
  r = await api("POST", "/compras-stock/operacoes", { tipo: "ENTRADA", armazemId: A.id, referencia: "FT 1", linhas: [{ produtoId: P.id, quantidade: 10, custo: 200 }] });
  let a = await st(A.id, P.id);
  ok("entrada: custo médio (10×100 + 10×200) / 20 = 150", r.s === 201 && Number(a.quantity) === 20 && Number(a.avgCost) === 150, `${a.quantity} @ ${a.avgCost}`);

  r = await api("POST", "/compras-stock/operacoes", { tipo: "TRANSFERENCIA", armazemId: A.id, destinoId: B.id, linhas: [{ produtoId: P.id, quantidade: 5 }] });
  a = await st(A.id, P.id);
  let b = await st(B.id, P.id);
  ok("transferência: sai 5 de A, entra 5 em B ao custo médio", r.s === 201 && Number(a.quantity) === 15 && Number(b.quantity) === 5 && Number(b.avgCost) === 150, `A ${a.quantity} · B ${b.quantity} @ ${b.avgCost}`);

  r = await api("POST", "/compras-stock/operacoes", { tipo: "SAIDA", armazemId: A.id, destino: "OBRA", obraId: obra.id, linhas: [{ produtoId: P.id, quantidade: 4 }] });
  const mv = await prisma.stockMovement.findFirst({ where: { warehouseId: A.id, productId: P.id, type: "EXIT" } });
  ok("consumo na obra: custo 4 × 150 = 600 na obra", r.s === 201 && Number(mv.totalValue) === 600 && mv.projectId === obra.id, `${mv?.totalValue}`);
  const sem = await api("POST", "/compras-stock/operacoes", { tipo: "SAIDA", armazemId: A.id, linhas: [{ produtoId: P.id, quantidade: 1 }] });
  ok("consumo sem destino é recusado", sem.s === 400, sem.j.message);

  r = await api("POST", "/compras-stock/operacoes", { tipo: "INVENTARIO", armazemId: A.id, linhas: [{ produtoId: P.id, contado: 9 }] });
  a = await st(A.id, P.id);
  const aj = await prisma.stockMovement.findFirst({ where: { warehouseId: A.id, productId: P.id, type: "ADJUSTMENT" } });
  ok("inventário: contado 9 (tinha 11) → acerto de −2", r.s === 201 && Number(a.quantity) === 9 && Number(aj.quantity) === -2, `${a.quantity} · acerto ${aj?.quantity}`);
  r = await api("POST", "/compras-stock/operacoes", { tipo: "INVENTARIO", armazemId: A.id, linhas: [{ produtoId: P.id, contado: 9 }] });
  ok("inventário igual: nada a gravar", r.s === 200 && r.j.movimentos === 0);

  r = await api("POST", "/compras-stock/operacoes", { tipo: "DEVOLUCAO", armazemId: A.id, obraId: obra.id, linhas: [{ produtoId: P.id, quantidade: 1 }] });
  a = await st(A.id, P.id);
  ok("devolução volta ao armazém ao custo médio", r.s === 201 && Number(a.quantity) === 10 && Number(a.avgCost) === 150, `${a.quantity} @ ${a.avgCost}`);

  const mvl = await api("GET", `/compras-stock/movements?armazem=${A.id}`);
  ok("os movimentos aparecem em S4 Movimentos", mvl.s === 200 && (mvl.j.items || []).length >= 5, String((mvl.j.items || []).length));

  console.log(R.join("\n"));
  console.log(`\n${R.filter((x) => x.startsWith("OK")).length}/${R.length} OK`);
  await prisma.$disconnect();
})().catch(async (e) => {
  console.log(R.join("\n"));
  console.error("ERRO:", e.stack);
  await prisma.$disconnect();
  process.exit(1);
});
