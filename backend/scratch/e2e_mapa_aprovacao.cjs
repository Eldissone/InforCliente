/**
 * Teste de ponta a ponta do processo de compra completo (só na base de teste, API na porta 4100):
 * pedido → cotação (propostas de 2 fornecedores) → mapa com pesos → escolha → aprovação por
 * escalões → notas de encomenda → requisição de pagamento (à espera da Matriz: 2.ª aprovação).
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
  const obra = await prisma.project.findFirst({ where: { active: true } });
  const [A, B] = await prisma.supplier.findMany({ take: 2, orderBy: { createdAt: "asc" } });

  // valor no 2.º escalão (até 1 500 000): Compras + validação do mapa, mínimo 2 cotações
  const c = await api("POST", "/compras/pedidos", { area: "OBRA", projectId: obra.id, items: [{ desc: "CABO 35MM", q: 1000, un: "M" }, { desc: "TERMINAL", q: 50 }] });
  const id = c.j.pedido.id;
  await api("POST", `/compras/pedidos/${id}/acao`, { acao: "cotar" });
  const needs = await prisma.workNeed.findMany({ where: { purchaseRequestId: id }, orderBy: { createdAt: "asc" } });
  const q = async (need, sup, preco, credito) => prisma.needQuote.create({ data: { needId: need.id, supplierId: sup.id, quotedPrice: preco, quantity: need.quantity, totalValue: Number(need.quantity) * preco, creditTermDays: credito } });
  await q(needs[0], A, 900, 0);
  await q(needs[0], B, 950, 60);
  await q(needs[1], A, 2000, 0);
  await q(needs[1], B, 1500, 60);

  await api("PATCH", `/compras/pedidos/${id}/fornecedor/${A.id}`, { deliveryDays: 3, channel: "email" });
  await api("PATCH", `/compras/pedidos/${id}/fornecedor/${B.id}`, { deliveryDays: 10, channel: "telefone" });
  let m = await api("GET", `/compras/pedidos/${id}/mapa`);
  const L = m.j.mapa.linhas;
  const rec = Object.fromEntries(L.map((l) => [l.need.id, l.recomendada]));
  ok("mapa: 2 artigos, 2 fornecedores, recomendado em cada artigo", m.s === 200 && L.length === 2 && m.j.mapa.fornecedores.length === 2 && L.every((l) => l.recomendada), JSON.stringify(L.map((l) => l.propostas.map((p) => `${p.supplierName}:${p.pontos}`))));
  const naoRec = L[0].propostas.find((p) => p.id !== L[0].recomendada).id;
  let e = await api("POST", `/compras/pedidos/${id}/escolha`, { adj: { [L[0].need.id]: naoRec, [L[1].need.id]: rec[L[1].need.id] } });
  ok("escolher o não recomendado sem justificação é recusado", e.s === 400, e.j.message);
  const total = L.reduce((s, l) => s + l.propostas.find((p) => p.id === rec[l.need.id]).total, 0);
  e = await api("POST", `/compras/pedidos/${id}/escolha`, { adj: rec });
  const precisaEscrito = L.some((l) => l.propostas.find((p) => p.id === rec[l.need.id]).channel === "telefone") && total > 500000;
  if (precisaEscrito) {
    ok("telefone sem confirmação escrita bloqueia acima do 1.º escalão", e.s === 400, e.j.message);
    await api("PATCH", `/compras/pedidos/${id}/fornecedor/${B.id}`, { written: true });
    e = await api("POST", `/compras/pedidos/${id}/escolha`, { adj: rec });
  }
  ok("submeter o mapa → Por Aprovar, as Compras já aprovaram", e.s === 200 && e.j.pedido.phase === "POR_APROVAR" && e.j.pedido.approvals.comp, `${e.s} ${e.j.message || ""} total ${total}`);
  m = await api("GET", `/compras/pedidos/${id}/mapa`);
  ok("passos do escalão: Compras ✓ · validação do mapa (sem Direção abaixo de 1 500 000)", m.j.passos.map((x) => x.k).join(",") === (total > 1500000 ? "comp,val,dir" : "comp,val") && m.j.proximo === "val", m.j.passos.map((x) => x.k).join(","));

  const dv = await api("POST", `/compras/pedidos/${id}/devolver`, { motivo: "Rever prazos" });
  ok("devolver à cotação limpa a escolha", dv.s === 200 && dv.j.pedido.phase === "EM_COTACAO" && !dv.j.pedido.choice);
  await api("POST", `/compras/pedidos/${id}/escolha`, { adj: rec });
  let a = await api("POST", `/compras/pedidos/${id}/aprovar`, {});
  if (a.j.proximo) a = await api("POST", `/compras/pedidos/${id}/aprovar`, {});
  const p = a.j.pedido;
  ok("aprovado → Encomendado, uma nota de encomenda por fornecedor", a.s === 200 && p.phase === "ENCOMENDADO" && p.orderNotes.length >= 1 && p.orderNotes.every((n) => /^NE-\d{4}-\d{4}$/.test(n.num)), `${a.s} ${p?.orderNotes?.map((n) => `${n.num} ${n.forn}`).join(" · ")}`);
  const sel = await prisma.needQuote.count({ where: { id: { in: Object.values(rec) }, selected: true } });
  ok("as propostas escolhidas ficam adjudicadas", sel === Object.values(rec).length);
  const ne = p.orderNotes[0];
  const rq = await api("POST", `/compras/pedidos/${id}/ne/${ne.num}/requisicao`, {});
  const po = rq.j.requisicao && (await prisma.purchaseOrder.findUnique({ where: { id: rq.j.requisicao.id }, include: { items: true } }));
  ok("requisição de pagamento criada a partir da NE, à espera da Matriz (2.ª aprovação)", rq.s === 201 && po.status === "PENDENTE_APROVACAO" && po.typeData.neNum === ne.num && po.items.length === ne.linhas.length && po.supplierId === ne.supplierId, `${rq.s} ${po?.number} ${po?.status}`);
  const rq2 = await api("POST", `/compras/pedidos/${id}/ne/${ne.num}/requisicao`, {});
  ok("a mesma NE não dá duas requisições", rq2.s === 409);
  const en = await api("POST", `/compras/pedidos/${id}/acao`, { acao: "entregue" });
  ok("entregue", en.s === 200 && en.j.pedido.phase === "ENTREGUE");

  console.log(R.join("\n"));
  console.log(`\n${R.filter((z) => z.startsWith("OK")).length}/${R.length} OK`);
  await prisma.$disconnect();
})().catch(async (er) => {
  console.log(R.join("\n"));
  console.error("ERRO:", er.stack);
  await prisma.$disconnect();
  process.exit(1);
});
