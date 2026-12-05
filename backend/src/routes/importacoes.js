/**
 * I1 Importações (protótipo v451/v467) — `/finance/importacoes`.
 *
 * Processos de importação: dados (DU, RF, despachante, BL, fornecedor, fatura, motivo,
 * obra, estado), pedidos de pagamento ligados e registos manuais de pagamentos e
 * documentos. Os pedidos não mudam: a ligação fica no processo (`purchaseOrderIds`).
 * Ver: `financeiro:view`; gravar: `financeiro:edit`.
 */

const express = require("express");
const multer = require("multer");
const { prisma } = require("../db");
const { authRequired, requirePermission } = require("../middlewares/auth");
const { asyncHandler } = require("../utils/http");
const { uploadToSupabase } = require("../utils/storage");
const PT = require("../services/purchase/purchaseTotals");
const I = require("../services/finance/importacoes");

const router = express.Router();
router.use(authRequired);
const ver = requirePermission("financeiro", "view");
const editar = requirePermission("financeiro", "edit");
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 20 * 1024 * 1024 } });

router.use((req, res, next) => {
  if (!prisma.importProcess) return res.status(503).json({ error: "PRISMA_DESATUALIZADO", message: "Reinicie o servidor (prisma generate) para usar as Importações." });
  next();
});

const quem = (req) => req.user?.name || req.user?.email || "";
const hist = (p, t, req) => [...(Array.isArray(p?.history) ? p.history : []), { d: new Date().toISOString(), por: quem(req), t }];
const up = (v) => (v ? String(v).trim().toUpperCase() : null);

/** Os pedidos ligados, com o total, o pago, se têm fatura e se a saída do banco está conciliada. */
async function pedidosDe(ids) {
  const L = [...new Set((ids || []).filter(Boolean))];
  if (!L.length) return new Map();
  const [orders, movs] = await Promise.all([
    prisma.purchaseOrder.findMany({
      where: { id: { in: L } },
      include: { items: true, paymentPlan: { include: { installments: true } }, requisition: { include: { attachments: { select: { fileName: true } } } } },
    }),
    prisma.bankMovement.findMany({ where: { purchaseOrderId: { in: L } }, select: { purchaseOrderId: true } }),
  ]);
  const conc = new Set(movs.map((m) => m.purchaseOrderId));
  return new Map(
    orders.map((o) => {
      const fats = Array.isArray(o.typeData?.faturas) ? o.typeData.faturas.length : 0;
      const temFatura = fats > 0 || (o.requisition?.attachments || []).some((a) => /fatura/i.test(a.fileName || ""));
      return [
        o.id,
        {
          id: o.id,
          number: o.number,
          status: o.status,
          deleted: Boolean(o.deletedAt),
          date: (o.createdAt || new Date()).toISOString().slice(0, 10),
          beneficiario: o.supplierName || o.typeData?.benefNome || "—",
          descricao: o.description || "",
          total: PT.orderTotals(o).total,
          pago: PT.paidAmount(o),
          temFatura,
          conciliado: conc.has(o.id),
          currency: o.currency || "AOA",
        },
      ];
    })
  );
}

async function mapear(lista) {
  const P = await pedidosDe(lista.flatMap((p) => p.purchaseOrderIds || []));
  const pids = [...new Set(lista.map((p) => p.projectId).filter(Boolean))];
  const O = new Map((pids.length ? await prisma.project.findMany({ where: { id: { in: pids } }, select: { id: true, code: true, name: true } }) : []).map((o) => [o.id, o]));
  return lista.map((p) => {
    const pedidos = (p.purchaseOrderIds || []).map((id) => P.get(id)).filter((x) => x && !x.deleted && x.status !== "CANCELADO" && x.status !== "NAO_APROVADO");
    return { ...p, project: p.projectId ? O.get(p.projectId) || null : null, pedidos, totais: I.totais(p, pedidos) };
  });
}

router.get(
  "/",
  ver,
  asyncHandler(async (_req, res) => {
    const L = await prisma.importProcess.findMany({ where: { deletedAt: null }, orderBy: { createdAt: "desc" } });
    res.json({ items: await mapear(L), custos: I.CUSTOS });
  })
);

/** Pedidos de pagamento que se podem ligar (pesquisa por n.º, beneficiário, descrição). */
router.get(
  "/pedidos",
  ver,
  asyncHandler(async (req, res) => {
    const q = String(req.query.q || "").trim();
    const L = await prisma.purchaseOrder.findMany({
      where: {
        deletedAt: null,
        status: { notIn: ["CANCELADO", "NAO_APROVADO"] },
        ...(q ? { OR: [{ number: { contains: q, mode: "insensitive" } }, { supplierName: { contains: q, mode: "insensitive" } }, { description: { contains: q, mode: "insensitive" } }] } : {}),
      },
      select: { id: true },
      orderBy: { createdAt: "desc" },
      take: 40,
    });
    const P = await pedidosDe(L.map((x) => x.id));
    res.json({ items: L.map((x) => P.get(x.id)).filter(Boolean) });
  })
);

router.get(
  "/:id",
  ver,
  asyncHandler(async (req, res) => {
    const p = await prisma.importProcess.findUnique({ where: { id: String(req.params.id) } });
    if (!p || p.deletedAt) return res.status(404).json({ error: "NOT_FOUND" });
    res.json((await mapear([p]))[0]);
  })
);

async function gravar(req, res, atual) {
  const b = req.body || {};
  const du = up(b.du);
  const reason = b.reason ? String(b.reason).trim() : null;
  if (!du && !reason) return res.status(400).json({ error: "VALIDACAO", message: "Indique o DU ou o motivo da importação (o resto pode ser completado depois)." });
  const status = I.ESTADOS.includes(b.status) ? b.status : "EM_CURSO";
  const ids = [...new Set((Array.isArray(b.purchaseOrderIds) ? b.purchaseOrderIds : []).map(String))];
  if (ids.length) {
    const n = await prisma.purchaseOrder.count({ where: { id: { in: ids } } });
    if (n !== ids.length) return res.status(400).json({ error: "PEDIDO", message: "Um dos pedidos ligados não existe." });
    // um pedido só pertence a um processo
    const outro = await prisma.importProcess.findFirst({ where: { deletedAt: null, purchaseOrderIds: { hasSome: ids }, ...(atual ? { id: { not: atual.id } } : {}) }, select: { du: true, reason: true } });
    if (outro) return res.status(409).json({ error: "PEDIDO_NOUTRO_PROCESSO", message: `Um dos pedidos já está ligado ao processo ${outro.du || outro.reason}.` });
  }
  const dados = {
    du,
    rf: b.rf ? String(b.rf).trim() : null,
    broker: b.broker ? String(b.broker).trim() : null,
    bl: up(b.bl),
    supplierName: b.supplierName ? String(b.supplierName).trim() : null,
    invoice: up(b.invoice),
    reason,
    projectId: b.projectId || null,
    status,
    notes: b.notes ? String(b.notes).trim() : null,
    purchaseOrderIds: ids,
    lines: I.limparLinhas(b.lines),
  };
  let r;
  if (atual) {
    const muda = [];
    if (atual.status !== status) muda.push(`estado ${atual.status} → ${status}`);
    const add = ids.filter((x) => !(atual.purchaseOrderIds || []).includes(x)).length;
    const rem = (atual.purchaseOrderIds || []).filter((x) => !ids.includes(x)).length;
    if (add) muda.push(`${add} pedido(s) ligado(s)`);
    if (rem) muda.push(`${rem} pedido(s) desligado(s)`);
    r = await prisma.importProcess.update({ where: { id: atual.id }, data: { ...dados, history: hist(atual, `Processo atualizado${muda.length ? ` — ${muda.join(" · ")}` : ""}`, req) } });
  } else {
    r = await prisma.importProcess.create({ data: { ...dados, createdById: req.user?.sub || null, createdByName: quem(req) || null, history: hist(null, "Processo criado", req) } });
  }
  res.status(atual ? 200 : 201).json((await mapear([r]))[0]);
}

router.post("/", editar, asyncHandler((req, res) => gravar(req, res, null)));
router.put(
  "/:id",
  editar,
  asyncHandler(async (req, res) => {
    const atual = await prisma.importProcess.findUnique({ where: { id: String(req.params.id) } });
    if (!atual || atual.deletedAt) return res.status(404).json({ error: "NOT_FOUND" });
    return gravar(req, res, atual);
  })
);

router.delete(
  "/:id",
  editar,
  asyncHandler(async (req, res) => {
    const p = await prisma.importProcess.findUnique({ where: { id: String(req.params.id) } });
    if (!p || p.deletedAt) return res.status(404).json({ error: "NOT_FOUND" });
    await prisma.importProcess.update({ where: { id: p.id }, data: { deletedAt: new Date(), history: hist(p, "Processo apagado", req) } });
    res.json({ ok: true });
  })
);

/** Documento de um registo manual: guarda o ficheiro e devolve { url, nome } para a linha. */
router.post(
  "/:id/documento",
  editar,
  upload.single("file"),
  asyncHandler(async (req, res) => {
    if (!req.file) return res.status(400).json({ error: "FALTA_FICHEIRO", message: "Escolha o ficheiro." });
    if (!(req.file.mimetype === "application/pdf" || req.file.mimetype.startsWith("image/"))) return res.status(400).json({ error: "TIPO_INVALIDO", message: "Só PDF ou imagem." });
    const ext = (req.file.originalname || "doc").split(".").pop();
    const url = await uploadToSupabase(`importacoes/${String(req.params.id)}/doc-${Date.now()}.${ext}`, req.file.buffer, req.file.mimetype);
    res.json({ url, nome: req.file.originalname || `documento.${ext}` });
  })
);

module.exports = { importacoesRoutes: router };
