/**
 * Plano v746 Fase C — Pedido de Compra (porta de entrada de todas as compras), Painel de Compras
 * e Configurações de Compras (ver services/compras/processoCompra.js).
 *
 *   GET    /compras/pedidos                lista (+ alertas do painel)
 *   GET    /compras/pedidos/:id            um pedido (com as necessidades e as respostas da cotação)
 *   POST   /compras/pedidos                criar (qualquer utilizador — é a porta de entrada)
 *   PATCH  /compras/pedidos/:id            alterar (só na fase Pedido: quem pediu ou as Compras)
 *   POST   /compras/pedidos/:id/acao       cotar · cancelar · entrega · entregue
 *   POST   /compras/pedidos/:id/mensagem   conversa
 *   GET    /compras/pedidos/config         configurações
 *   PUT    /compras/pedidos/config         (administrador ou quem edita o Financeiro)
 *
 * «Pedir Cotação» cria as necessidades (WorkNeed, em cotação) ligadas ao pedido: aparecem nas
 * Cotações, onde se pedem e registam as propostas dos fornecedores.
 */

const express = require("express");
const { prisma } = require("../db");
const { asyncHandler } = require("../utils/http");
const { authRequired } = require("../middlewares/auth");
const { checkUserPermission } = require("../services/permissionResolver");
const PC = require("../services/compras/processoCompra");

const router = express.Router();
router.use(authRequired);
// Os clientes (portal) não fazem nem veem pedidos de compra da empresa.
router.use((req, res, next) => {
  if (String(req.user?.role || "").toLowerCase() === "cliente") {
    return res.status(403).json({ error: "FORBIDDEN", message: "Os pedidos de compra são internos da empresa." });
  }
  next();
});

const quem = (req) => req.user?.name || req.user?.email || "";
const isAdmin = (req) => String(req.user?.role || "").toLowerCase() === "admin";
async function pode(req, modulo, acao) {
  if (isAdmin(req)) return true;
  try {
    const { allowed } = await checkUserPermission(req.user?.sub, req.user?.role, modulo, acao, "GET");
    return allowed === "true";
  } catch {
    return false;
  }
}
/** As Compras: quem gere stock / logística. */
const isCompras = async (req) => (await pode(req, "logistica", "edit")) || (await pode(req, "stock", "manage"));
const veTodos = async (req) => (await isCompras(req)) || (await pode(req, "logistica", "view")) || (await pode(req, "stock", "view")) || (await pode(req, "financeiro", "view"));
const podeConfig = async (req) => isAdmin(req) || (await pode(req, "financeiro", "edit"));

const hojeKey = () => new Date().toISOString().slice(0, 10);
const registo = (hist, t, req) => [...(Array.isArray(hist) ? hist : []), { d: new Date().toISOString(), por: quem(req), t }].slice(-300);

async function lerConfig() {
  const s = await prisma.companySetting.findUnique({ where: { key: PC.CONFIG_KEY } });
  return s?.value || null;
}

const INCLUDE = {
  project: { select: { id: true, code: true, referencia: true, name: true } },
  needs: { select: { id: true, description: true, status: true, quotes: { select: { id: true, supplierId: true } } } },
};

function mapear(p) {
  const respostas = (p.needs || []).reduce((s, n) => s + (n.quotes || []).length, 0);
  const fornecedores = new Set((p.needs || []).flatMap((n) => (n.quotes || []).map((q) => q.supplierId))).size;
  return {
    ...p,
    fase: PC.FASES.find(([k]) => k === p.phase)?.[1] || p.phase,
    cor: PC.FASES.find(([k]) => k === p.phase)?.[2] || "#7a8580",
    obra: p.project ? [p.project.referencia || p.project.code, p.project.name].filter(Boolean).join(" · ") : null,
    respostas,
    fornecedores,
    mensagemPorResponder: PC.mensagemPorResponder(p),
  };
}

// ─── Configurações ──────────────────────────────────────────────────────────
router.get(
  "/config",
  asyncHandler(async (req, res) => {
    const c = PC.config(await lerConfig());
    return res.json({ ...c, hist: c.hist.slice(-40).reverse(), aprovadores: PC.APROVADORES, podeEditar: await podeConfig(req) });
  })
);

router.put(
  "/config",
  asyncHandler(async (req, res) => {
    if (!(await podeConfig(req))) return res.status(403).json({ error: "FORBIDDEN", message: "Só o administrador e a direção alteram as configurações de compras." });
    let value;
    try {
      value = PC.alterarConfig(await lerConfig(), req.body || {}, quem(req));
    } catch (e) {
      return res.status(e.status || 400).json({ error: "VALIDACAO", message: e.message });
    }
    await prisma.companySetting.upsert({ where: { key: PC.CONFIG_KEY }, create: { key: PC.CONFIG_KEY, value, label: "Compras — Configurações" }, update: { value } });
    return res.json({ ok: true });
  })
);

// ─── Pedidos ────────────────────────────────────────────────────────────────
router.get(
  "/",
  asyncHandler(async (req, res) => {
    const todos = await veTodos(req);
    const rows = await prisma.purchaseRequest.findMany({
      where: todos ? {} : { requestedById: req.user?.sub || "__nenhum__" },
      include: INCLUDE,
      orderBy: { createdAt: "desc" },
      take: 2000,
    });
    const items = rows.map(mapear);
    return res.json({
      items,
      fases: PC.FASES.map(([k, l, c]) => ({ k, l, c, n: items.filter((p) => p.phase === k).length })),
      areas: PC.AREAS.map(([k, l]) => ({ k, l })),
      alertas: PC.alertas(items, hojeKey()),
      compras: await isCompras(req),
      todos,
    });
  })
);

router.get(
  "/:id",
  asyncHandler(async (req, res) => {
    const p = await prisma.purchaseRequest.findUnique({ where: { id: req.params.id }, include: INCLUDE });
    if (!p) return res.status(404).json({ error: "NOT_FOUND" });
    if (!(await veTodos(req)) && p.requestedById !== req.user?.sub) return res.status(403).json({ error: "FORBIDDEN" });
    return res.json({ pedido: mapear(p), compras: await isCompras(req) });
  })
);

router.post(
  "/",
  asyncHandler(async (req, res) => {
    let d;
    try {
      d = PC.validarPedido(req.body || {});
    } catch (e) {
      return res.status(e.status || 400).json({ error: "VALIDACAO", message: e.message });
    }
    const ano = hojeKey().slice(0, 4);
    const p = await prisma.$transaction(async (tx) => {
      const nums = (await tx.purchaseRequest.findMany({ where: { number: { startsWith: `CP-${ano}-` } }, select: { number: true } })).map((x) => x.number);
      return tx.purchaseRequest.create({
        data: {
          ...d,
          number: PC.proximoNumero(nums, ano),
          requisitionId: req.body?.requisitionId || null,
          requestedById: req.user?.sub || null,
          requestedByName: quem(req) || null,
          history: registo([], `Pedido criado${d.urgent ? " (URGENTE)" : ""} — ${d.items.length} artigo(s)`, req),
        },
        include: INCLUDE,
      });
    });
    return res.status(201).json({ pedido: mapear(p) });
  })
);

router.patch(
  "/:id",
  asyncHandler(async (req, res) => {
    const p = await prisma.purchaseRequest.findUnique({ where: { id: req.params.id } });
    if (!p) return res.status(404).json({ error: "NOT_FOUND" });
    if (p.phase !== "PEDIDO") return res.status(409).json({ error: "FASE", message: "Só se altera um pedido na fase «Pedido»." });
    if (p.requestedById !== req.user?.sub && !(await isCompras(req))) return res.status(403).json({ error: "FORBIDDEN" });
    let d;
    try {
      d = PC.validarPedido(req.body || {});
    } catch (e) {
      return res.status(e.status || 400).json({ error: "VALIDACAO", message: e.message });
    }
    const r = await prisma.purchaseRequest.update({ where: { id: p.id }, data: { ...d, history: registo(p.history, "Pedido alterado", req) }, include: INCLUDE });
    return res.json({ pedido: mapear(r) });
  })
);

router.post(
  "/:id/acao",
  asyncHandler(async (req, res) => {
    const acao = String(req.body?.acao || "");
    const p = await prisma.purchaseRequest.findUnique({ where: { id: req.params.id } });
    if (!p) return res.status(404).json({ error: "NOT_FOUND" });
    const comp = await isCompras(req);
    const dono = p.requestedById === req.user?.sub;
    if (acao === "cancelar" ? !(comp || dono) : !comp) return res.status(403).json({ error: "FORBIDDEN", message: acao === "cancelar" ? "Só quem pediu ou as Compras cancelam." : "Só as Compras fazem esta ação." });
    let fase;
    try {
      fase = PC.transicao(p.phase, acao);
    } catch (e) {
      return res.status(e.status || 400).json({ error: "VALIDACAO", message: e.message });
    }
    const motivo = String(req.body?.motivo || "").trim();
    if (acao === "cancelar" && !motivo) return res.status(400).json({ error: "VALIDACAO", message: "Diga o motivo do cancelamento." });
    const r = await prisma.$transaction(async (tx) => {
      let nota = { cotar: "Enviado para cotação", cancelar: `Pedido cancelado: ${motivo}`, entrega: "Em entrega", entregue: "Entregue" }[acao];
      if (acao === "cotar") {
        // as necessidades da cotação, uma por artigo, ligadas a este pedido
        const items = Array.isArray(p.items) ? p.items : [];
        for (const it of items) {
          await tx.workNeed.create({
            data: {
              projectId: p.projectId || null,
              description: it.desc,
              quantity: String(it.q || 1),
              unit: it.un || "UN",
              status: "IN_QUOTATION",
              priority: p.urgent ? "ALTA" : "MEDIA",
              responsible: p.requestedByName || null,
              notes: [`Pedido de compra ${p.number}`, p.area !== "OBRA" ? PC.AREAS.find(([k]) => k === p.area)?.[1] : null, p.vehicle, it.obs].filter(Boolean).join(" · "),
              purchaseRequestId: p.id,
            },
          });
        }
        nota = `Enviado para cotação — ${items.length} necessidade(s) nas Cotações`;
      }
      return tx.purchaseRequest.update({ where: { id: p.id }, data: { phase: fase, history: registo(p.history, nota, req) }, include: INCLUDE });
    });
    return res.json({ pedido: mapear(r) });
  })
);

router.post(
  "/:id/mensagem",
  asyncHandler(async (req, res) => {
    const t = String(req.body?.texto || "").trim();
    if (!t) return res.status(400).json({ error: "VALIDACAO", message: "Escreva a mensagem." });
    const p = await prisma.purchaseRequest.findUnique({ where: { id: req.params.id } });
    if (!p) return res.status(404).json({ error: "NOT_FOUND" });
    const comp = await isCompras(req);
    const dono = p.requestedById === req.user?.sub;
    if (!comp && !dono && !(await veTodos(req))) return res.status(403).json({ error: "FORBIDDEN" });
    const lado = comp && !dono ? "comp" : "req";
    const chat = [...(Array.isArray(p.chat) ? p.chat : []), { d: new Date().toISOString(), por: quem(req), porId: req.user?.sub || null, t: t.slice(0, 2000), lado }].slice(-300);
    const r = await prisma.purchaseRequest.update({ where: { id: p.id }, data: { chat }, include: INCLUDE });
    return res.json({ pedido: mapear(r) });
  })
);

module.exports = { pedidosCompraRoutes: router };
