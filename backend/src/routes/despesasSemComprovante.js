/**
 * P6 Registo de Despesas sem Comprovante (protótipo v689) — `/finance/despesas-sc`.
 *
 * Regista a despesa feita sem documento fiscal e liga cada produto à linha do pedido
 * de pagamento a que corresponde. O pedido MANTÉM o valor previsto: a linha guarda o
 * custo real ao lado (`dscRealAmount`) e fica marcada DSC. Nada é aprovado nem pago
 * aqui; as linhas «sem pedido» ganham pedido pelo circuito normal (o ecrã cria-o em
 * `POST /purchase-orders`, que segue a aprovação) e depois ligam-se em `/:id/ligar-pedido`.
 */

const express = require("express");
const multer = require("multer");
const { prisma } = require("../db");
const { authRequired, requireAnyPermission } = require("../middlewares/auth");
const { asyncHandler } = require("../utils/http");
const { uploadToSupabase } = require("../utils/storage");
const PT = require("../services/purchase/purchaseTotals");
const D = require("../services/finance/despesasSemComprovante");

const router = express.Router();
router.use(authRequired);

const podeVer = requireAnyPermission([
  ["financeiro", "view"],
  ["pedidosExtras", "view"],
]);
const podeRegistar = requireAnyPermission([
  ["pedidosExtras", "create"],
  ["financeiro", "edit"],
]);
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 20 * 1024 * 1024 } });

// O cliente Prisma só conhece a tabela depois de `prisma generate` (com o servidor parado).
router.use((req, res, next) => {
  if (!prisma.expenseNoReceipt) return res.status(503).json({ error: "PRISMA_DESATUALIZADO", message: "Reinicie o servidor (prisma generate) para usar o Registo de Despesas." });
  next();
});

const agora = () => new Date().toISOString();
const quem = (req) => req.user?.name || req.user?.email || "";
const hist = (d, t, req) => [...(Array.isArray(d?.history) ? d.history : []), { d: agora(), por: quem(req), t }];
const fmt = (n) => (Number(n) || 0).toLocaleString("pt-PT", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function mapa(d, projetos = new Map()) {
  return {
    ...d,
    date: d.date ? d.date.toISOString().slice(0, 10) : null,
    total: Number(d.total) || 0,
    estado: D.estadoDespesa(d),
    project: d.projectId ? projetos.get(d.projectId) || null : null,
  };
}

async function projetosDe(ids) {
  const L = [...new Set(ids.filter(Boolean))];
  if (!L.length) return new Map();
  const P = await prisma.project.findMany({ where: { id: { in: L } }, select: { id: true, code: true, name: true } });
  return new Map(P.map((p) => [p.id, p]));
}

/** Liga uma linha da despesa à linha do pedido: custo real ao lado, marca DSC, histórico do pedido. */
async function ligar(tx, despesa, l, req) {
  const it = await tx.purchaseOrderItem.findUnique({ where: { id: l.purchaseOrderItemId }, include: { purchaseOrder: { select: { id: true, number: true } } } });
  if (!it) return null;
  if (it.dscExpenseId && it.dscExpenseId !== despesa.id) {
    const e = new Error(`A linha «${it.name}» do pedido ${it.purchaseOrder?.number || ""} já está ligada à despesa ${it.dscExpenseNumber || ""}.`);
    e.status = 409;
    throw e;
  }
  const real = D.totalLinha(l);
  const prev = PT.lineTotals(it).total;
  if (l.prevDocException === undefined) l.prevDocException = it.docException || null;
  await tx.purchaseOrderItem.update({
    where: { id: it.id },
    data: {
      dscExpenseId: despesa.id,
      dscExpenseNumber: despesa.number,
      dscRealAmount: real,
      dscRealQty: l.qty,
      dscRealUnitPrice: l.unitPrice,
      docException: "DSC",
    },
  });
  l.purchaseOrderId = it.purchaseOrderId;
  l.purchaseOrderNumber = it.purchaseOrder?.number || null;
  await tx.purchaseHistoryLog.create({
    data: {
      purchaseOrderId: it.purchaseOrderId,
      action: "DSC_LIGADA",
      userId: req.user?.sub || null,
      userName: quem(req) || null,
      notes: `Despesa sem comprovante ${despesa.number} — linha «${it.name}»: previsto ${fmt(prev)} · custo real ${fmt(real)}${Math.abs(real - prev) < 0.005 ? " (igual)" : ` (diferença ${fmt(real - prev)})`}`,
    },
  });
  return it;
}

/** Desfaz a ligação: a linha do pedido volta como estava (o valor previsto nunca mudou). */
async function soltar(tx, despesa, itemId, prevDocException, req) {
  const it = await tx.purchaseOrderItem.findUnique({ where: { id: itemId } });
  if (!it || it.dscExpenseId !== despesa.id) return;
  await tx.purchaseOrderItem.update({
    where: { id: itemId },
    data: {
      dscExpenseId: null,
      dscExpenseNumber: null,
      dscRealAmount: null,
      dscRealQty: null,
      dscRealUnitPrice: null,
      ...(it.dscDecision ? {} : { docException: prevDocException ?? null }),
    },
  });
  await tx.purchaseHistoryLog.create({
    data: { purchaseOrderId: it.purchaseOrderId, action: "DSC_SOLTA", userId: req.user?.sub || null, userName: quem(req) || null, notes: `Linha «${it.name}» deixou de estar ligada à despesa ${despesa.number}` },
  });
}

/** Grava as ligações que mudaram entre as linhas antigas e as novas. */
async function aplicarLigacoes(tx, despesa, antes, depois, req) {
  const { soltar: sair, ligar: entrar } = D.diferencas(antes, depois);
  // Campos guardados pelo servidor (nunca vindos do ecrã): a marca que a linha tinha antes e o n.º do pedido.
  const antesDe = new Map((antes || []).filter((l) => l.purchaseOrderItemId).map((l) => [l.purchaseOrderItemId, l]));
  for (const id of sair) await soltar(tx, despesa, id, antesDe.get(id)?.prevDocException, req);
  for (const l of depois) {
    if (!l.purchaseOrderItemId) continue;
    const a = antesDe.get(l.purchaseOrderItemId);
    if (a) {
      l.prevDocException = a.prevDocException;
      l.purchaseOrderNumber = a.purchaseOrderNumber || null;
    }
    if (entrar.includes(l)) await ligar(tx, despesa, l, req);
  }
  return entrar.length;
}

// ─── Lista ────────────────────────────────────────────────────────────────────
router.get(
  "/",
  podeVer,
  asyncHandler(async (_req, res) => {
    const L = await prisma.expenseNoReceipt.findMany({ where: { deletedAt: null }, orderBy: [{ date: "desc" }, { number: "desc" }], take: 3000 });
    const P = await projetosDe(L.map((d) => d.projectId));
    res.json({ items: L.map((d) => mapa(d, P)) });
  })
);

// ─── Linhas de pedidos que a despesa pode justificar ─────────────────────────
router.get(
  "/candidatas",
  podeVer,
  asyncHandler(async (req, res) => {
    const despesaId = String(req.query.despesa || "");
    const itens = await prisma.purchaseOrderItem.findMany({
      where: {
        OR: [{ dscExpenseId: null }, ...(despesaId ? [{ dscExpenseId: despesaId }] : [])],
        // só os tipos que se descrevem por itens (requestType é obrigatório no pedido)
        purchaseOrder: { deletedAt: null, status: { notIn: ["CANCELADO", "NAO_APROVADO"] }, requestType: { in: ["SEDE", "OBRA", "FROTA"] } },
      },
      include: { purchaseOrder: { select: { id: true, number: true, createdAt: true, projectId: true, supplierName: true, status: true } } },
      orderBy: { createdAt: "desc" },
      take: 1500,
    });
    const P = await projetosDe(itens.map((i) => i.purchaseOrder?.projectId));
    res.json({
      items: itens.map((i) => ({
        itemId: i.id,
        orderId: i.purchaseOrderId,
        number: i.purchaseOrder?.number || "",
        date: i.purchaseOrder?.createdAt ? i.purchaseOrder.createdAt.toISOString().slice(0, 10) : null,
        project: P.get(i.purchaseOrder?.projectId) || null,
        projectId: i.purchaseOrder?.projectId || null,
        supplierName: i.purchaseOrder?.supplierName || null,
        description: i.name,
        code: i.code || null,
        notes: i.notes || null,
        qty: Number(i.quantity) || 1,
        previsto: PT.lineTotals(i).total,
      })),
    });
  })
);

router.get(
  "/:id",
  podeVer,
  asyncHandler(async (req, res) => {
    const d = await prisma.expenseNoReceipt.findUnique({ where: { id: String(req.params.id) } });
    if (!d || d.deletedAt) return res.status(404).json({ error: "NOT_FOUND" });
    res.json(mapa(d, await projetosDe([d.projectId])));
  })
);

// ─── Criar / alterar ─────────────────────────────────────────────────────────
async function gravar(req, res, atual) {
  const { lines, erros } = D.validar(req.body);
  if (erros.length) return res.status(400).json({ error: "VALIDACAO", message: `Falta: ${erros.join(" · ")}`, errors: erros });
  const date = new Date(`${String(req.body.date).slice(0, 10)}T00:00:00Z`);
  const total = D.totalDespesa(lines);
  const base = {
    date,
    responsible: String(req.body.responsible).trim(),
    projectId: req.body.projectId || null,
    notes: req.body.notes ? String(req.body.notes).trim() : null,
    total,
  };
  const r = await prisma.$transaction(async (tx) => {
    let d = atual;
    if (!d) {
      const nums = (await tx.expenseNoReceipt.findMany({ where: { number: { startsWith: `DSC-${base.date.toISOString().slice(0, 4)}-` } }, select: { number: true } })).map((x) => x.number);
      d = await tx.expenseNoReceipt.create({
        data: { ...base, number: D.proximoNumero(nums, base.date.toISOString()), lines: [], history: [], createdById: req.user?.sub || null, createdByName: quem(req) || null },
      });
    }
    const n = await aplicarLigacoes(tx, d, atual ? atual.lines : [], lines, req);
    return tx.expenseNoReceipt.update({
      where: { id: d.id },
      data: { ...base, lines, history: hist(d, `${atual ? "Alterada" : "Registada"} — ${fmt(total)}${n ? ` · ${n} linha(s) ligada(s)` : ""}`, req) },
    });
  });
  res.status(atual ? 200 : 201).json(mapa(r, await projetosDe([r.projectId])));
}

router.post("/", podeRegistar, asyncHandler((req, res) => gravar(req, res, null)));

router.put(
  "/:id",
  podeRegistar,
  asyncHandler(async (req, res) => {
    const atual = await prisma.expenseNoReceipt.findUnique({ where: { id: String(req.params.id) } });
    if (!atual || atual.deletedAt) return res.status(404).json({ error: "NOT_FOUND" });
    return gravar(req, res, atual);
  })
);

// ─── Eliminar (as linhas dos pedidos voltam como estavam) ────────────────────
router.delete(
  "/:id",
  podeRegistar,
  asyncHandler(async (req, res) => {
    const d = await prisma.expenseNoReceipt.findUnique({ where: { id: String(req.params.id) } });
    if (!d || d.deletedAt) return res.status(404).json({ error: "NOT_FOUND" });
    await prisma.$transaction(async (tx) => {
      for (const l of d.lines || []) if (l.purchaseOrderItemId) await soltar(tx, d, l.purchaseOrderItemId, l.prevDocException, req);
      await tx.expenseNoReceipt.update({ where: { id: d.id }, data: { deletedAt: new Date(), history: hist(d, "Eliminada", req) } });
    });
    res.json({ ok: true });
  })
);

// ─── Foto / nota ─────────────────────────────────────────────────────────────
router.post(
  "/:id/anexo",
  podeRegistar,
  upload.single("file"),
  asyncHandler(async (req, res) => {
    const d = await prisma.expenseNoReceipt.findUnique({ where: { id: String(req.params.id) } });
    if (!d || d.deletedAt) return res.status(404).json({ error: "NOT_FOUND" });
    if (!req.file) return res.status(400).json({ error: "FALTA_FICHEIRO", message: "Escolha o ficheiro." });
    if (!(req.file.mimetype === "application/pdf" || req.file.mimetype.startsWith("image/"))) return res.status(400).json({ error: "TIPO_INVALIDO", message: "Só PDF ou imagem." });
    const ext = (req.file.originalname || "anexo").split(".").pop();
    const url = await uploadToSupabase(`despesas-sc/${d.id}/anexo-${Date.now()}.${ext}`, req.file.buffer, req.file.mimetype);
    const r = await prisma.expenseNoReceipt.update({ where: { id: d.id }, data: { attachmentUrl: url, attachmentName: req.file.originalname || `anexo.${ext}`, history: hist(d, "Foto / nota anexada", req) } });
    res.json(mapa(r, await projetosDe([r.projectId])));
  })
);

router.delete(
  "/:id/anexo",
  podeRegistar,
  asyncHandler(async (req, res) => {
    const d = await prisma.expenseNoReceipt.findUnique({ where: { id: String(req.params.id) } });
    if (!d || d.deletedAt) return res.status(404).json({ error: "NOT_FOUND" });
    const r = await prisma.expenseNoReceipt.update({ where: { id: d.id }, data: { attachmentUrl: null, attachmentName: null, history: hist(d, "Foto / nota retirada", req) } });
    res.json(mapa(r, await projetosDe([r.projectId])));
  })
);

// ─── Linhas «sem pedido»: ligar ao pedido criado a partir da despesa ─────────
router.post(
  "/:id/ligar-pedido",
  podeRegistar,
  asyncHandler(async (req, res) => {
    const d = await prisma.expenseNoReceipt.findUnique({ where: { id: String(req.params.id) } });
    if (!d || d.deletedAt) return res.status(404).json({ error: "NOT_FOUND" });
    const order = await prisma.purchaseOrder.findUnique({ where: { id: String(req.body?.purchaseOrderId || "") }, include: { items: { orderBy: { order: "asc" } } } });
    if (!order || order.deletedAt) return res.status(404).json({ error: "PEDIDO_NAO_ENCONTRADO" });
    const lines = JSON.parse(JSON.stringify(d.lines || []));
    const livres = order.items.filter((i) => !i.dscExpenseId);
    const nome = (s) => String(s || "").trim().toUpperCase();
    const r = await prisma.$transaction(async (tx) => {
      for (const l of lines) {
        if (l.link !== "novo" || l.purchaseOrderItemId) continue;
        // a linha do pedido com o mesmo produto; senão, a próxima livre
        const i = Math.max(0, livres.findIndex((x) => nome(x.name) === nome(l.description)));
        const it = livres.splice(i, 1)[0];
        if (!it) break;
        l.purchaseOrderItemId = it.id;
        l.purchaseOrderId = order.id;
        await ligar(tx, d, l, req);
      }
      return tx.expenseNoReceipt.update({ where: { id: d.id }, data: { lines, history: hist(d, `Pedido de pagamento ${order.number} criado para as linhas sem pedido`, req) } });
    });
    res.json(mapa(r, await projetosDe([r.projectId])));
  })
);

module.exports = { despesasScRoutes: router };
