const express = require("express");
const { z } = require("zod");
const { prisma } = require("../db");
const { authRequired, requirePermissionOrLegacyRole } = require("../middlewares/auth");
const { asyncHandler } = require("../utils/http");
const { uploadToSupabase } = require("../utils/storage");
const { createLog } = require("../services/logService");
const {
  applyRequisitionFromCotacao,
  buildCotacaoSnapshot,
  cotacaoFromOrder,
  withSourceTag,
} = require("../services/purchaseQuoteBridge");
const multer = require("multer");

const fileUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 20 * 1024 * 1024 }, // 20MB para proformas
  fileFilter: (_req, file, cb) => {
    if (file.mimetype === "application/pdf" || file.mimetype.startsWith("image/")) {
      cb(null, true);
    } else {
      cb(new Error("Apenas PDF e imagens são permitidos"));
    }
  },
});

const PT = require("../services/purchase/purchaseTotals");
const { anexoRepetido } = require("../services/purchase/anexos");
const HC = require("../services/finance/historicoConciliacao");
const { registarPagamentoPedido } = require("../services/purchase/registarPagamento");
const AD = require("../services/purchase/aprovacaoDispensada");
const CPM = require("../services/finance/comprovativosMovimento");
const DC = require("../services/finance/desconciliar");
const CSAL = require("../services/finance/componenteSalarial");

/** Plano v746 RH: a componente salarial da saída, quando algum pedido ligado é de salários (senão null). */
const componenteDaSaida = (orders, mov, escolhida) => (orders.some(CSAL.ePedidoSalario) ? CSAL.componenteFinal(escolhida, mov.description) : null);

/** v732: o comprovativo da conciliação fica também no movimento bancário (cada saída com o seu). */
async function juntarAoMovimento(movementId, anexos, user, pedidoId) {
  const ok = (anexos || []).filter((a) => a && a.url);
  if (!ok.length) return;
  const m = await prisma.bankMovement.findUnique({ where: { id: movementId }, select: { attachments: true } });
  if (!m) return;
  let L = CPM.anexosDe(m);
  for (const a of ok) {
    L = CPM.juntarAnexo(L, { url: a.url, nome: a.fileName || "comprovativo", tipo: CPM.TIPO_PAG, tam: a.size || null, por: user?.name || null, em: new Date().toISOString(), pedidoId });
  }
  await prisma.bankMovement.update({ where: { id: movementId }, data: { attachments: L } });
}

const purchaseRouter = express.Router();
purchaseRouter.use(authRequired);
purchaseRouter.use((req, res, next) => {
  const role = (req.user?.role || "").toLowerCase();
  if (role === "cliente") {
    return res.status(403).json({ error: "FORBIDDEN" });
  }
  return next();
});

// Roles que podem APROVAR
const APPROVER_ROLES = ["admin", "financeiro", "supervisor"];
// Roles que podem VER
const VIEWER_ROLES = ["admin", "financeiro", "rh", "supervisor", "operador", "tecnico", "leitura"];
const WRITER_ROLES = ["admin", "financeiro", "rh", "supervisor", "operador", "tecnico"];
const FINANCE_ROLES = ["admin", "financeiro"];

const requirePurchaseView = requirePermissionOrLegacyRole("pedidosExtras", "view", VIEWER_ROLES);
const requirePurchaseCreate = requirePermissionOrLegacyRole("pedidosExtras", "create", WRITER_ROLES);
const requirePurchaseEdit = requirePermissionOrLegacyRole("pedidosExtras", "edit", WRITER_ROLES);
const requirePurchaseCancel = requirePermissionOrLegacyRole("pedidosExtras", "cancel", WRITER_ROLES);
const requirePurchaseDelete = requirePermissionOrLegacyRole("pedidosExtras", "delete", ["admin"]);
const requirePurchaseApprove = requirePermissionOrLegacyRole("pedidosExtras", "approve", APPROVER_ROLES);
const requirePurchasePay = requirePermissionOrLegacyRole("pedidosExtras", "pay", FINANCE_ROLES);

function assertOwnPurchaseOrder(req, order) {
  if (req.permissionScope !== "own") return;
  const userId = req.user?.sub;
  if (userId && order?.requestedById === userId) return;
  const err = new Error("FORBIDDEN");
  err.status = 403;
  throw err;
}

const PURCHASE_ORDER_STATUSES = [
  "RASCUNHO",
  "PENDENTE_REQUISICAO",
  "PENDENTE_APROVACAO",
  "APROVADO",
  "NAO_APROVADO",
  "EM_PAGAMENTO",
  "CONCLUIDO",
  "CANCELADO",
];

async function logAction(req, { action, purchaseOrderId, details }) {
  const u = req.user || {};
  await createLog({
    userId: u.sub || u.id || null,
    userName: u.name || null,
    userEmail: u.email || null,
    action,
    module: "centroCompras",
    status: "success",
    ipAddress: req.ip || null,
    userAgent: String(req.headers["user-agent"] || ""),
    details: { purchaseOrderId, ...(details || null) },
  });
}

/** Gera número sequencial REQ-AAAAMMDD-NNNN */
async function generateOrderNumber() {
  const today = new Date();
  const prefix = `REQ-${today.getFullYear()}${String(today.getMonth() + 1).padStart(2, "0")}${String(today.getDate()).padStart(2, "0")}`;
  const count = await prisma.purchaseOrder.count({
    where: { number: { startsWith: prefix } },
  });
  return `${prefix}-${String(count + 1).padStart(4, "0")}`;
}

const { fireApprovalRequested, money: approvalMoney } = require("../services/approvals/notify");
function notifyOrderForApproval(req, order) {
  fireApprovalRequested(req, {
    kind: "PURCHASE_ORDER",
    ids: [order.id],
    projectId: order.projectId || null,
    title: `Requisição para aprovar · ${order.number}`,
    body: [order.requestedByName, order.description, approvalMoney(order.totalValue, order.currency)].filter(Boolean).join(" · "),
    link: "/Financeiro/centro-pagamentos?tab=compras",
    urgent: order.priority === "URGENTE",
  });
}

const PURCHASE_ORDER_INCLUDE = {
  items: { orderBy: { order: "asc" } },
  supplier: { select: { id: true, name: true, nif: true, iban: true } },
  // O fundo de maneio que paga o pedido (modo FM): sem ele, os ecrãs sabiam
  // que o pedido sai do fundo mas não de qual.
  pettyCashFund: { select: { id: true, name: true, currency: true } },
  project: { select: { id: true, name: true, code: true, referencia: true } },
  costCenter: { select: { id: true, name: true, code: true, currency: true } },
  requisition: {
    include: {
      attachments: true,
      supplier: { select: { id: true, name: true, nif: true, iban: true } },
    },
  },
  approvals: { orderBy: { decidedAt: "desc" } },
  paymentPlan: { include: { installments: { orderBy: { number: "asc" } } } },
  history: { orderBy: { createdAt: "asc" } },
  workNeeds: {
    include: {
      quotes: {
        include: {
          supplier: {
            select: {
              id: true,
              name: true,
              nif: true,
              vatPercent: true,
              withholdingPercent: true,
              discountPercent: true,
            },
          },
          supplierProduct: {
            select: { vatPercent: true, withholdingPercent: true, discountPercent: true },
          },
          supplierOrder: { select: { proformaUrl: true } },
        },
        orderBy: [{ selected: "desc" }, { createdAt: "desc" }],
      },
    },
  },
};

/**
 * A fiscalidade das linhas vive em `services/purchase/purchaseTotals.js`.
 * Estava aqui, lida por expressão regular do texto das notas, e a retenção na
 * fonte era extraída e descartada — o que fazia o sistema mandar pagar ao
 * fornecedor o valor que devia ficar retido. Agora há uma só fórmula.
 */
const parseItemTaxNotes = PT.parseRatesFromNotes;
const itemBaseAmount = PT.itemGross;

async function savePurchaseDoc(orderId, requisitionId, file, kind, user) {
  // v724: o mesmo ficheiro não se anexa duas vezes ao mesmo pedido — devolve o que já existe.
  const existentes = await prisma.purchaseAttachment.findMany({
    where: { purchaseRequisitionId: requisitionId },
    select: { id: true, fileName: true, size: true, url: true, mimeType: true, createdAt: true },
  });
  const repetido = anexoRepetido(existentes, { fileName: file.originalname, size: file.size });
  if (repetido) return { ...repetido, repetido: true };
  const ext = (file.originalname || "pdf").split(".").pop() || "pdf";
  const storagePath = `purchase-proformas/${orderId}/${kind}-${Date.now()}.${ext}`;
  const url = await uploadToSupabase(storagePath, file.buffer, file.mimetype);
  const prefix = kind === "proforma" ? "proforma" : kind === "comprovativo" ? "comprovativo" : "fatura";
  const original = file.originalname || `${prefix}.${ext}`;
  const fileName = new RegExp(prefix, "i").test(original) ? original : `${prefix}-${original}`;
  return prisma.purchaseAttachment.create({
    data: {
      purchaseRequisitionId: requisitionId,
      fileName,
      mimeType: file.mimetype,
      size: file.size,
      url,
      uploadedById: user?.sub || null,
      uploadedByName: user?.name || null,
    },
  });
}

/** O que o fornecedor recebe nesta linha: base + IVA − retenção. */
function itemGrossAmount(item) {
  return PT.lineTotals(item).total;
}

/** O que o fornecedor recebe no pedido todo. */
function orderTotalWithTax(order) {
  return PT.orderTotals(order).total;
}

function mapOrder(o) {
  const items = (o.items || []).map((i) => ({
    ...i,
    quantity: String(i.quantity),
    unitPrice: i.unitPrice != null ? String(i.unitPrice) : null,
    totalPrice: i.totalPrice != null ? String(i.totalPrice) : null,
    totalWithTax: String(itemGrossAmount(i)),
  }));
  const { workNeeds, ...rest } = o;
  const extra = PT.decorateOrder(o);
  return {
    ...rest,
    totalValue: o.totalValue != null ? String(o.totalValue) : null,
    totalWithTax: String(extra.totals.total),
    /** Totais decompostos: base, IVA, retenção e o que o fornecedor recebe. */
    fiscal: extra.totals,
    paidAmount: extra.paid,
    outstanding: extra.outstanding,
    /** Estado derivado (ver purchaseTotals.derivedStatus). */
    derivedStatus: extra.status,
    derivedStatusLabel: extra.statusLabel,
    derivedStatusSeverity: extra.statusSeverity,
    documents: extra.documents,
    beneficiary: extra.beneficiary,
    shortDescription: extra.shortDescription,
    items,
    requisition: o.requisition
      ? {
          ...o.requisition,
          quotedValue: o.requisition.quotedValue != null ? String(o.requisition.quotedValue) : null,
        }
      : null,
    paymentPlan: o.paymentPlan
      ? {
          ...o.paymentPlan,
          totalValue: String(o.paymentPlan.totalValue),
          installments: (o.paymentPlan.installments || []).map((inst) => ({
            ...inst,
            amount: String(inst.amount),
          })),
        }
      : null,
    cotacao: cotacaoFromOrder(o),
  };
}

// ═══ Conciliação bancária (T2): ligar uma saída do extrato a um pedido ═══════
//
// Como no protótipo: a saída concilia-se com o pedido do Centro de Pagamentos
// que pagou. Se o pedido ainda não estava pago, regista-se o pagamento (o valor
// do movimento), com o comprovativo e, se houver, a fatura. Um pedido pode ser
// pago por vários movimentos.

const ESTADOS_CONCILIAVEIS = ["APROVADO", "EM_PAGAMENTO", "CONCLUIDO"];
const CONC_REPARTICOES_KEY = "conciliacao.reparticoes";

async function loadConcReparticoes(db = prisma) {
  const row = await db.companySetting.findUnique({ where: { key: CONC_REPARTICOES_KEY } });
  return row && row.value && typeof row.value === "object" && !Array.isArray(row.value) ? row.value : {};
}

async function saveConcReparticoes(map, db = prisma) {
  await db.companySetting.upsert({
    where: { key: CONC_REPARTICOES_KEY },
    create: { key: CONC_REPARTICOES_KEY, value: map },
    update: { value: map },
  });
}

function parseFlexQueryNumber(raw) {
  const s = String(raw || "").trim();
  if (!s || !/^[-+]?[\d\s.,]+$/.test(s)) return null;
  const digits = s.replace(/\D/g, "");
  if (digits.length < 2) return null;
  const normNum = s.replace(/\s+/g, "").replace(/\.(?=\d{3}(\D|$))/g, "").replace(",", ".");
  const val = Math.abs(Number(normNum));
  return { digits, val: Number.isFinite(val) ? val : null };
}

function matchesFlexAmount(amount, qParsed) {
  if (!qParsed) return false;
  const abs = Math.abs(Number(amount) || 0);
  if (qParsed.val !== null && Math.abs(abs - qParsed.val) < 0.01) return true;
  const centsDigits = abs.toFixed(2).replace(/\D/g, "");
  const intDigits = String(Math.round(abs));
  return centsDigits.includes(qParsed.digits) || intDigits.includes(qParsed.digits);
}

/** Quanto do pedido já está conciliado com movimentos do banco (incluindo repartições v630). */
async function conciliadoDoPedido(orderIds) {
  if (!orderIds.length) return new Map();
  const idSet = new Set(orderIds);
  const [rows, repMap] = await Promise.all([
    prisma.bankMovement.findMany({
      where: { purchaseOrderId: { in: orderIds } },
      select: { id: true, purchaseOrderId: true, amount: true },
    }),
    loadConcReparticoes(),
  ]);
  const res = new Map();
  const add = (oid, val) => {
    const cur = res.get(oid) || { valor: 0, n: 0 };
    cur.valor = Math.round((cur.valor + val) * 100) / 100;
    cur.n += 1;
    res.set(oid, cur);
  };
  const handledMovs = new Set();
  for (const [movId, rep] of Object.entries(repMap || {})) {
    if (rep && rep.aloc && typeof rep.aloc === "object") {
      handledMovs.add(movId);
      for (const [oid, val] of Object.entries(rep.aloc)) {
        if (idSet.has(oid) && Number(val) > 0.005) add(oid, Number(val));
      }
    }
  }
  for (const m of rows) {
    if (handledMovs.has(m.id)) continue;
    if (m.purchaseOrderId && idSet.has(m.purchaseOrderId)) add(m.purchaseOrderId, Number(m.amount || 0));
  }
  return res;
}

/** GET /purchase-orders/bank-candidates?movementId=&q=&todos=1 — pedidos para conciliar com a saída. */
purchaseRouter.get(
  "/bank-candidates",
  requirePurchaseView,
  asyncHandler(async (req, res) => {
    const mov = await prisma.bankMovement.findUnique({ where: { id: String(req.query.movementId || "") } });
    if (!mov) return res.status(404).json({ error: "MOVEMENT_NOT_FOUND" });
    const todos = req.query.todos === "1";
    const q = String(req.query.q || "").trim();
    const qParsed = parseFlexQueryNumber(q);
    const textFilter =
      q && !qParsed
        ? {
            OR: [
              { number: { contains: q, mode: "insensitive" } },
              { supplierName: { contains: q, mode: "insensitive" } },
              { description: { contains: q, mode: "insensitive" } },
              { items: { some: { name: { contains: q, mode: "insensitive" } } } },
            ],
          }
        : {};
    const orders = await prisma.purchaseOrder.findMany({
      where: {
        deletedAt: null,
        // v749: também os pedidos por aprovar — o banco confirma o pagamento e o pedido fica aprovado
        status: { in: [...ESTADOS_CONCILIAVEIS, ...AD.POR_APROVAR] },
        ...(todos ? {} : { paymentMode: "FORN", requestType: { in: ["SEDE", "OBRA", "FROTA"] } }),
        ...textFilter,
      },
      include: {
        items: true,
        paymentPlan: { include: { installments: true } },
        supplier: { select: { name: true } },
        requisition: { include: { attachments: { select: { id: true, fileName: true } } } },
      },
      orderBy: { createdAt: "desc" },
      take: 400,
    });
    const [conc, repMap] = await Promise.all([conciliadoDoPedido(orders.map((o) => o.id)), loadConcReparticoes()]);
    const movRep = repMap[mov.id];
    const movAlready = movRep && movRep.aloc ? Object.values(movRep.aloc).reduce((s, v) => s + (Number(v) || 0), 0) : 0;
    const valorRestanteMov = Math.max(0, Math.round((Number(mov.amount) - movAlready) * 100) / 100);
    const valor = valorRestanteMov > 0.005 ? valorRestanteMov : Number(mov.amount);
    const movDay = mov.movementDate ? new Date(mov.movementDate) : null;
    // Protótipo v721: o n.º do pedido escrito na descrição do banco (ex.: «TRF RP26-0312»)
    // põe esse pedido no topo da lista. Compara-se sem espaços, traços nem barras.
    const soAlnum = (s) => String(s || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
    const movTexto = soAlnum(`${mov.description || ""} ${mov.docNumber || ""}`);
    const numNoBanco = (num) => {
      const n = soAlnum(num);
      return n.length >= 5 && /\d/.test(n) && movTexto.includes(n);
    };

    const candidato = (o) => {
        const total = PT.orderTotals(o).total;
        const ja = conc.get(o.id)?.valor || 0;
        const pago = PT.paidAmount(o);
        const faltaConc = Math.max(0, Math.round((total - ja) * 100) / 100);
        const faltaPagar = Math.max(0, Math.round((total - pago) * 100) / 100);
        const insts = o.paymentPlan?.installments || [];
        const regSemBanco = insts
          .filter((inst) => {
            if (inst.status !== "PAGO") return false;
            const n = String(inst.notes || "");
            if (n.includes("Movimento bancário ")) return false;
            if (!movDay || !inst.paidAt) return true;
            return Math.abs(new Date(inst.paidAt) - movDay) / 86400000 <= 10;
          })
          .map((inst) => ({
            id: inst.id,
            amount: Number(inst.amount || 0),
            paidAt: inst.paidAt,
          }));
        const regTotal = Math.round(regSemBanco.reduce((s, x) => s + x.amount, 0) * 100) / 100;
        const temComprovativo = (o.requisition?.attachments || []).some((a) =>
          String(a.fileName || "").toLowerCase().includes("comprovativo")
        );
        return {
          id: o.id,
          number: o.number,
          dueDate: o.dueDate,
          terceiro: o.supplierName || o.supplier?.name || PT.beneficiary?.(o) || null,
          descricao: (o.items[0]?.name || o.description || "").slice(0, 80),
          requestType: o.requestType,
          paymentMode: o.paymentMode,
          status: o.status,
          salario: CSAL.ePedidoSalario(o),
          porAprovar: AD.porAprovar(o.status),
          total,
          pago,
          conciliado: ja,
          falta: faltaConc,
          faltaPagar,
          regSemBanco,
          regTotal,
          temComprovativo,
          estado: pago >= total - 0.5 ? "Pago" : pago > 0 ? "Pago em parte" : "Em aberto",
          proximo: Math.abs(faltaConc - valor) <= 0.5 || (regTotal > 0 && Math.abs(regTotal - valor) <= 0.5),
          naDescricao: numNoBanco(o.number),
          dias: o.dueDate ? Math.abs(new Date(o.dueDate) - new Date(mov.movementDate)) / 86400000 : 999,
        };
      };
    const items = orders
      .map(candidato)
      .filter((o) => {
        if (!q) return o.falta > 0.5;
        if (qParsed) {
          return (
            String(o.number || "").includes(qParsed.digits) ||
            matchesFlexAmount(o.total, qParsed) ||
            matchesFlexAmount(o.falta, qParsed) ||
            matchesFlexAmount(o.pago, qParsed)
          );
        }
        return true;
      })
      .sort((a, b) => Number(b.naDescricao) - Number(a.naDescricao) || Number(b.proximo) - Number(a.proximo) || a.dias - b.dias)
      .slice(0, 40);
    // v738: empréstimos já criados e ainda por conciliar (pagos sem banco ou por pagar) — primeiro, para não duplicar
    const soAlnumDesc = String(mov.description || "").toLowerCase();
    const empRows = await prisma.purchaseOrder.findMany({
        where: { deletedAt: null, requestType: "EMPRESTIMO", status: { in: [...ESTADOS_CONCILIAVEIS, ...AD.POR_APROVAR] } },
        include: { items: true, paymentPlan: { include: { installments: true } }, supplier: { select: { name: true } }, requisition: { include: { attachments: { select: { id: true, fileName: true } } } } },
        orderBy: { createdAt: "desc" },
        take: 200,
      });
    const concE = await conciliadoDoPedido(empRows.filter((o) => !conc.has(o.id)).map((o) => o.id));
    concE.forEach((v, k) => conc.set(k, v));
    const emprestimos = empRows
      .map((o) => ({ ...candidato(o), terceiro: o.typeData?.por || o.typeData?.benefNome || o.supplierName || o.supplier?.name || null }))
      .filter((x) => x.falta > 0.5);
    const benefDe = (x) => String(x.terceiro || "").toLowerCase();
    emprestimos.forEach((x) => {
      x.terceiro = x.terceiro || "—";
      x.igual = Math.abs(x.falta - valor) <= 0.5 || Math.abs(x.regTotal - valor) <= 0.5 || Math.abs(x.faltaPagar - valor) <= 0.5;
      x.nomeNoBanco = benefDe(x).split(/[\s,.-]+/).filter((w) => w.length >= 3).some((w) => soAlnumDesc.includes(w));
    });
    emprestimos.sort((p, q2) => Number(q2.igual) * 10 + Number(q2.nomeNoBanco) * 3 - (Number(p.igual) * 10 + Number(p.nomeNoBanco) * 3));
    return res.json({ items, movementRemaining: valor, emprestimos: emprestimos.slice(0, 20), componentes: CSAL.COMPONENTES, componenteProposto: CSAL.proporComponente(mov.description) });
  })
);

/**
 * POST /purchase-orders/bank-reconcile (multipart, v630)
 *   movementId, allocations (JSON: [{ orderId, amount, linkOnly }]), comprovativo[], fatura[]
 * Reparte uma saída bancária por 1 ou vários pedidos (ou concilia apenas parte do movimento,
 * deixando o resto como «Parcial · falta X» para conciliar depois).
 */
purchaseRouter.post(
  "/bank-reconcile",
  requirePurchasePay,
  fileUpload.fields([
    { name: "comprovativo", maxCount: 10 },
    { name: "fatura", maxCount: 5 },
  ]),
  asyncHandler(async (req, res) => {
    const movementId = String(req.body?.movementId || "");
    let allocations = [];
    try {
      allocations = JSON.parse(String(req.body?.allocations || "[]"));
    } catch {
      return res.status(400).json({ error: "INVALID_ALLOCATIONS", message: "Repartição inválida." });
    }
    allocations = (Array.isArray(allocations) ? allocations : [])
      .map((a) => ({
        orderId: String(a.orderId || ""),
        amount: Math.round((Number(a.amount) || 0) * 100) / 100,
        linkOnly: Boolean(a.linkOnly),
      }))
      .filter((a) => a.orderId && a.amount > 0.005);
    if (!movementId || !allocations.length) {
      return res.status(400).json({ error: "EMPTY_ALLOCATIONS", message: "Indique pelo menos um pedido e valor a conciliar." });
    }

    const mov = await prisma.bankMovement.findUnique({ where: { id: movementId } });
    if (!mov) return res.status(404).json({ error: "MOVEMENT_NOT_FOUND" });
    if (mov.direction !== "SAIDA") return res.status(400).json({ error: "SO_SAIDAS", message: "Só uma saída do banco paga um pedido." });
    if (mov.costAssigned) {
      return res.status(409).json({ error: "MOVEMENT_HAS_COST", message: "Este movimento já tem custo associado: desfaça-o antes de o ligar a um pedido." });
    }

    const repMap = await loadConcReparticoes();
    const existingRep = repMap[mov.id]?.aloc || {};
    const alreadyAllocated = Object.values(existingRep).reduce((s, v) => s + (Number(v) || 0), 0);
    if (mov.purchaseOrderId && !repMap[mov.id]) {
      return res.status(409).json({ error: "JA_CONCILIADO", message: "Este movimento já está conciliado por inteiro." });
    }

    const sumNow = Math.round(allocations.reduce((s, a) => s + a.amount, 0) * 100) / 100;
    const movTotal = Math.round(Number(mov.amount) * 100) / 100;
    if (alreadyAllocated + sumNow > movTotal + 0.5) {
      return res.status(400).json({ error: "EXCEEDS_MOVEMENT", message: "O total a conciliar ultrapassa o valor disponível do movimento." });
    }

    const orderIds = [...new Set(allocations.map((a) => a.orderId))];
    const orders = await prisma.purchaseOrder.findMany({
      where: { id: { in: orderIds }, deletedAt: null },
      include: { items: true, requisition: true, paymentPlan: { include: { installments: true } } },
    });
    const orderById = new Map(orders.map((o) => [o.id, o]));
    for (const a of allocations) {
      const o = orderById.get(a.orderId);
      if (!o) return res.status(404).json({ error: "NOT_FOUND", message: "Pedido não encontrado." });
      const doMov = o.typeData && o.typeData.movimentoId === mov.id;
      if (!ESTADOS_CONCILIAVEIS.includes(o.status) && !doMov && !AD.porAprovar(o.status)) {
        return res.status(409).json({ error: "PEDIDO_NAO_APROVADO", message: `O pedido ${o.number} não pode ser conciliado (${o.status}).` });
      }
    }

    const comps = req.files?.comprovativo || [];
    const fats = req.files?.fatura || [];
    const now = new Date();
    const dataPag = mov.effectiveDate || mov.movementDate || now;

    const mergedAloc = { ...existingRep };
    for (const a of allocations) {
      mergedAloc[a.orderId] = Math.round(((Number(mergedAloc[a.orderId]) || 0) + a.amount) * 100) / 100;
    }
    const newSum = Math.round(Object.values(mergedAloc).reduce((s, v) => s + (Number(v) || 0), 0) * 100) / 100;
    const partial = movTotal - newSum > 0.5;
    const primaryOrderId = mov.purchaseOrderId || allocations[0].orderId;

    const compSal = componenteDaSaida(orders, mov, String(req.body?.componente || ""));
    await prisma.$transaction(async (tx) => {
      await tx.bankMovement.update({ where: { id: mov.id }, data: { purchaseOrderId: primaryOrderId, ...(compSal ? { salaryComponent: compSal } : {}) } });
      // v740: histórico de conciliação do movimento
      await HC.registar(tx, mov.id, {
        a: mov.purchaseOrderId ? "Conciliação alterada" : "Conciliado",
        t: `${compSal ? `${compSal} · ` : ""}Pedido${allocations.length > 1 ? "s" : ""} ${allocations.map((a) => orderById.get(a.orderId)?.number || a.orderId).join(", ")}${partial ? " (em parte)" : ""}`,
        v: allocations.reduce((s2, a) => s2 + (Number(a.amount) || 0), 0),
        por: HC.quem(req),
      });
      for (const a of allocations) {
        const order = orderById.get(a.orderId);
        const valor = a.amount;
        const total = PT.orderTotals(order).total || valor;
        // v749: o banco confirma o pagamento — o pedido por aprovar passa a aprovado
        await AD.dispensarAprovacao(tx, order, { motivo: "banco", detalhe: `movimento de ${new Date(mov.movementDate).toISOString().slice(0, 10)} (${valor})`, user: req.user });
        if (a.linkOnly) {
          // Marca a prestação já paga como ligada ao movimento bancário.
          const plan = order.paymentPlan;
          if (plan?.installments?.length) {
            const match = plan.installments.find((i) => i.status === "PAGO" && !String(i.notes || "").includes("Movimento bancário "));
            if (match) {
              await tx.purchasePaymentInstallment.update({
                where: { id: match.id },
                // v740: «Já registado · …» — desconciliar sabe que este pagamento não foi criado pela conciliação
                data: { notes: [match.notes || "Já registado", `Movimento bancário ${mov.id}`].filter(Boolean).join(" · ") },
              });
            }
          }
          await tx.purchaseHistoryLog.create({
            data: {
              purchaseOrderId: order.id,
              action: "CONCILIADO_BANCO",
              fromStatus: order.status,
              toStatus: order.status,
              userId: req.user?.sub || null,
              userName: req.user?.name || null,
              notes: `Conciliado com o movimento bancário de ${new Date(mov.movementDate).toISOString().slice(0, 10)}: ${valor} — pagamento já registado, ligado ao banco`,
            },
          });
          continue;
        }
        const plan = order.paymentPlan;
        if (!plan) {
          const resto = Math.round((total - valor) * 100) / 100;
          await tx.purchasePaymentPlan.create({
            data: {
              purchaseOrderId: order.id,
              totalValue: Math.max(total, valor),
              currency: order.currency || "AOA",
              status: resto > 0.5 ? "PARCIAL" : "PAGO",
              notes: "Pago pelo banco (conciliação)",
              installments: {
                create: [
                  { number: 1, amount: valor, currency: order.currency || "AOA", dueDate: dataPag, paidAt: dataPag, status: "PAGO", notes: `Movimento bancário ${mov.id}` },
                  ...(resto > 0.5 ? [{ number: 2, amount: resto, currency: order.currency || "AOA", dueDate: order.dueDate || now, status: "PENDENTE" }] : []),
                ],
              },
            },
          });
        } else {
          const abertas = plan.installments.filter((i) => i.status !== "PAGO").sort((x, y) => x.number - y.number);
          const igual = abertas.find((i) => Math.abs(Number(i.amount) - valor) <= 0.5);
          const restoAberto = abertas.reduce((s2, i) => s2 + Number(i.amount), 0);
          if (igual) {
            await tx.purchasePaymentInstallment.update({ where: { id: igual.id }, data: { status: "PAGO", paidAt: dataPag, notes: `Movimento bancário ${mov.id}` } });
          } else if (abertas.length && valor >= restoAberto - 0.5) {
            await tx.purchasePaymentInstallment.updateMany({ where: { id: { in: abertas.map((i) => i.id) } }, data: { status: "PAGO", paidAt: dataPag, notes: `Movimento bancário ${mov.id}` } });
          } else if (abertas.length) {
            const p0 = abertas[0];
            const n = Math.max(...plan.installments.map((i) => i.number)) + 1;
            await tx.purchasePaymentInstallment.create({
              data: { paymentPlanId: plan.id, number: n, amount: valor, currency: order.currency || "AOA", dueDate: dataPag, paidAt: dataPag, status: "PAGO", notes: `Movimento bancário ${mov.id}` },
            });
            await tx.purchasePaymentInstallment.update({ where: { id: p0.id }, data: { amount: Math.max(0, Math.round((Number(p0.amount) - valor) * 100) / 100) } });
          } else {
            const n = Math.max(0, ...plan.installments.map((i) => i.number)) + 1;
            await tx.purchasePaymentInstallment.create({
              data: { paymentPlanId: plan.id, number: n, amount: valor, currency: order.currency || "AOA", dueDate: dataPag, paidAt: dataPag, status: "PAGO", notes: `Movimento bancário ${mov.id}` },
            });
          }
          const depois = await tx.purchasePaymentInstallment.findMany({ where: { paymentPlanId: plan.id } });
          const tudo = depois.every((i) => i.status === "PAGO" || Number(i.amount) <= 0.005);
          await tx.purchasePaymentPlan.update({ where: { id: plan.id }, data: { status: tudo ? "PAGO" : "PARCIAL" } });
        }
        const pagoAgora = await tx.purchasePaymentInstallment.aggregate({
          where: { paymentPlan: { purchaseOrderId: order.id }, status: "PAGO" },
          _sum: { amount: true },
        });
        const pagoTudo = Number(pagoAgora._sum.amount || 0) >= total - 0.5;
        const novo = pagoTudo ? "CONCLUIDO" : "EM_PAGAMENTO";
        const nextTd = order.typeData && typeof order.typeData === "object" ? { ...order.typeData } : {};
        if (nextTd.emTransito) delete nextTd.emTransito;
        await tx.purchaseOrder.update({
          where: { id: order.id },
          data: {
            status: novo,
            typeData: nextTd,
            history: {
              create: {
                action: pagoTudo ? "CONCLUIDO" : "PAGAMENTO_PARCIAL",
                fromStatus: order.status,
                toStatus: novo,
                userId: req.user?.sub || null,
                userName: req.user?.name || null,
                notes: `Pago pelo banco: ${valor} (movimento de ${new Date(mov.movementDate).toISOString().slice(0, 10)})`,
              },
            },
          },
        });
      }
      if (Object.keys(mergedAloc).length > 1 || partial) {
        repMap[mov.id] = { aloc: mergedAloc, partial, updatedAt: now.toISOString() };
      } else {
        delete repMap[mov.id];
      }
      await saveConcReparticoes(repMap, tx);
    });

    if (comps.length || fats.length) {
      for (const a of allocations) {
        const order = orderById.get(a.orderId);
        let requisitionId = order.requisition?.id;
        if (!requisitionId) requisitionId = (await prisma.purchaseRequisition.create({ data: { purchaseOrderId: order.id } })).id;
        const guardados = [];
        for (const f of comps) guardados.push(await savePurchaseDoc(order.id, requisitionId, f, "comprovativo", req.user));
        for (const f of fats) await savePurchaseDoc(order.id, requisitionId, f, "fatura", req.user);
        await juntarAoMovimento(mov.id, guardados, req.user, order.id);
      }
    }
    await logAction(req, { action: "PURCHASE_BANK_RECONCILE", purchaseOrderId: primaryOrderId, details: { movementId: mov.id, allocations, partial } });
    return res.json({ ok: true, partial, remaining: Math.max(0, Math.round((movTotal - newSum) * 100) / 100) });
  })
);

/**
 * POST /purchase-orders/:id/bank-link (multipart)
 *   movementId, registarPagamento ("1"), comprovativo[] (ficheiros), fatura
 * Liga a saída ao pedido; se se pedir, regista o pagamento do valor do
 * movimento. Um pedido criado a partir deste movimento («Registar o Pagamento
 * e Conciliar») fica pago mesmo antes de aprovado: o dinheiro já saiu do banco.
 */
purchaseRouter.post(
  "/:id/bank-link",
  requirePurchasePay,
  fileUpload.fields([
    { name: "comprovativo", maxCount: 10 },
    { name: "fatura", maxCount: 5 },
  ]),
  asyncHandler(async (req, res) => {
    const movementId = String(req.body?.movementId || "");
    const registar = req.body?.registarPagamento === "1" || req.body?.registarPagamento === "true";
    const [order, mov] = await Promise.all([
      prisma.purchaseOrder.findUnique({
        where: { id: req.params.id },
        include: { items: true, requisition: true, paymentPlan: { include: { installments: true } } },
      }),
      prisma.bankMovement.findUnique({ where: { id: movementId } }),
    ]);
    if (!order || order.deletedAt) return res.status(404).json({ error: "NOT_FOUND" });
    if (!mov) return res.status(404).json({ error: "MOVEMENT_NOT_FOUND" });
    if (mov.direction !== "SAIDA") return res.status(400).json({ error: "SO_SAIDAS", message: "Só uma saída do banco paga um pedido." });
    if (mov.purchaseOrderId && mov.purchaseOrderId !== order.id) {
      return res.status(409).json({ error: "JA_CONCILIADO", message: "Este movimento já está conciliado com outro pedido." });
    }
    if (mov.costAssigned) {
      return res.status(409).json({ error: "MOVEMENT_HAS_COST", message: "Este movimento já tem custo associado: desfaça-o antes de o ligar a um pedido." });
    }
    const doMovimento = order.typeData && order.typeData.movimentoId === mov.id;
    if (!ESTADOS_CONCILIAVEIS.includes(order.status) && !doMovimento && !AD.porAprovar(order.status)) {
      return res.status(409).json({ error: "PEDIDO_NAO_APROVADO", message: "Este pedido não pode ser conciliado no estado em que está." });
    }
    const comps = req.files?.comprovativo || [];
    const fats = req.files?.fatura || [];

    const valor = Math.round(Number(mov.amount) * 100) / 100;
    const total = PT.orderTotals(order).total || valor;
    const now = new Date();
    const dataPag = mov.effectiveDate || mov.movementDate || now;

    const compSal = componenteDaSaida([order], mov, String(req.body?.componente || ""));
    await prisma.$transaction(async (tx) => {
      await tx.bankMovement.update({ where: { id: mov.id }, data: { purchaseOrderId: order.id, ...(compSal ? { salaryComponent: compSal } : {}) } });
      // v749: o banco confirma o pagamento — o pedido por aprovar passa a aprovado
      // (o pedido criado a partir do extrato já tinha esta exceção; agora fica escrita)
      await AD.dispensarAprovacao(tx, order, { motivo: "banco", detalhe: `movimento de ${new Date(mov.movementDate).toISOString().slice(0, 10)} (${valor})`, user: req.user });
      await HC.registar(tx, mov.id, {
        a: mov.purchaseOrderId && mov.purchaseOrderId !== order.id ? "Conciliação alterada" : "Conciliado",
        t: `${compSal ? `${compSal} · ` : ""}Pedido ${order.number}${order.supplierName ? ` · ${order.supplierName}` : ""}`,
        v: valor,
        por: HC.quem(req),
      });
      if (!registar) return;
      const plan = order.paymentPlan;
      if (!plan) {
        const resto = Math.round((total - valor) * 100) / 100;
        await tx.purchasePaymentPlan.create({
          data: {
            purchaseOrderId: order.id,
            totalValue: Math.max(total, valor),
            currency: order.currency || "AOA",
            status: resto > 0.5 ? "PARCIAL" : "PAGO",
            notes: "Pago pelo banco (conciliação)",
            installments: {
              create: [
                { number: 1, amount: valor, currency: order.currency || "AOA", dueDate: dataPag, paidAt: dataPag, status: "PAGO", notes: `Movimento bancário ${mov.id}` },
                ...(resto > 0.5 ? [{ number: 2, amount: resto, currency: order.currency || "AOA", dueDate: order.dueDate || now, status: "PENDENTE" }] : []),
              ],
            },
          },
        });
      } else {
        const abertas = plan.installments.filter((i) => i.status !== "PAGO").sort((a, b) => a.number - b.number);
        const igual = abertas.find((i) => Math.abs(Number(i.amount) - valor) <= 0.5);
        const restoAberto = abertas.reduce((s2, i) => s2 + Number(i.amount), 0);
        if (igual) {
          await tx.purchasePaymentInstallment.update({ where: { id: igual.id }, data: { status: "PAGO", paidAt: dataPag, notes: `Movimento bancário ${mov.id}` } });
        } else if (valor >= restoAberto - 0.5) {
          await tx.purchasePaymentInstallment.updateMany({ where: { id: { in: abertas.map((i) => i.id) } }, data: { status: "PAGO", paidAt: dataPag } });
        } else if (abertas.length) {
          // Pagamento parcial: a primeira prestação em aberto fica com o resto.
          const p0 = abertas[0];
          const n = Math.max(...plan.installments.map((i) => i.number)) + 1;
          await tx.purchasePaymentInstallment.create({
            data: { paymentPlanId: plan.id, number: n, amount: valor, currency: order.currency || "AOA", dueDate: dataPag, paidAt: dataPag, status: "PAGO", notes: `Movimento bancário ${mov.id}` },
          });
          await tx.purchasePaymentInstallment.update({ where: { id: p0.id }, data: { amount: Math.max(0, Math.round((Number(p0.amount) - valor) * 100) / 100) } });
        }
        const depois = await tx.purchasePaymentInstallment.findMany({ where: { paymentPlanId: plan.id } });
        const tudo = depois.every((i) => i.status === "PAGO" || Number(i.amount) <= 0.005);
        await tx.purchasePaymentPlan.update({ where: { id: plan.id }, data: { status: tudo ? "PAGO" : "PARCIAL" } });
      }
      const pagoAgora = await tx.purchasePaymentInstallment.aggregate({
        where: { paymentPlan: { purchaseOrderId: order.id }, status: "PAGO" },
        _sum: { amount: true },
      });
      const pagoTudo = Number(pagoAgora._sum.amount || 0) >= total - 0.5;
      const novo = pagoTudo ? "CONCLUIDO" : "EM_PAGAMENTO";
      await tx.purchaseOrder.update({
        where: { id: order.id },
        data: {
          status: novo,
          history: {
            create: {
              action: pagoTudo ? "CONCLUIDO" : "PAGAMENTO_PARCIAL",
              fromStatus: order.status,
              toStatus: novo,
              userId: req.user?.sub || null,
              userName: req.user?.name || null,
              notes: `Pago pelo banco: ${valor} (movimento de ${new Date(mov.movementDate).toISOString().slice(0, 10)}${doMovimento ? ", pedido criado a partir do extrato" : ""})`,
            },
          },
        },
      });
    });

    if (comps.length || fats.length) {
      let requisitionId = order.requisition?.id;
      if (!requisitionId) requisitionId = (await prisma.purchaseRequisition.create({ data: { purchaseOrderId: order.id } })).id;
      const guardados = [];
      for (const f of comps) guardados.push(await savePurchaseDoc(order.id, requisitionId, f, "comprovativo", req.user));
      for (const f of fats) await savePurchaseDoc(order.id, requisitionId, f, "fatura", req.user);
      await juntarAoMovimento(mov.id, guardados, req.user, order.id);
    }
    await logAction(req, { action: "PURCHASE_BANK_LINK", purchaseOrderId: order.id, details: { movementId: mov.id, registar, valor } });
    const updated = await prisma.purchaseOrder.findUnique({ where: { id: order.id }, include: PURCHASE_ORDER_INCLUDE });
    return res.json(mapOrder(updated));
  })
);

/**
 * v740 — desconciliar desfaz tudo (ver services/finance/desconciliar.js).
 * O plano: o movimento, os pedidos ligados (principal e repartição) e o que acontece a cada um.
 * Só se o movimento ainda estiver ligado a este pedido (uma vista desatualizada não desliga outro).
 */
async function planoDesconciliar(movementId, orderId) {
  const mov = await prisma.bankMovement.findUnique({ where: { id: movementId }, select: { id: true, purchaseOrderId: true, movementDate: true, amount: true, attachments: true } });
  const repMap = await loadConcReparticoes();
  const rep = repMap[movementId];
  if (!mov || (mov.purchaseOrderId !== orderId && !(rep && rep.aloc && rep.aloc[orderId] != null))) return null;
  const ids = [...new Set([mov.purchaseOrderId, ...Object.keys(rep?.aloc || {})].filter(Boolean))];
  const orders = await prisma.purchaseOrder.findMany({ where: { id: { in: ids }, deletedAt: null }, include: { items: true, approvals: true, paymentPlan: { include: { installments: true } } } });
  return { mov, repMap, planos: orders.map((o) => ({ o, p: DC.planoDesfazer(o, mov) })) };
}

/** GET /purchase-orders/:id/bank-link/:movementId/desfazer — o que desconciliar vai desfazer (para o aviso). */
purchaseRouter.get(
  "/:id/bank-link/:movementId/desfazer",
  requirePurchasePay,
  asyncHandler(async (req, res) => {
    const P = await planoDesconciliar(req.params.movementId, req.params.id);
    if (!P) return res.status(404).json({ error: "NOT_LINKED", message: "Este movimento já não está ligado a este pedido (a lista estava desatualizada)." });
    const resumo = P.planos.flatMap((x) => x.p.resumo);
    return res.json({ pedidos: P.planos.map((x) => x.o.number), resumo: resumo.length ? resumo : ["Só se desliga o movimento: nenhum pagamento foi registado pela conciliação."] });
  })
);

/** DELETE /purchase-orders/:id/bank-link/:movementId — desconcilia e desfaz tudo o que a conciliação fez (v740). */
purchaseRouter.delete(
  "/:id/bank-link/:movementId",
  requirePurchasePay,
  asyncHandler(async (req, res) => {
    const P = await planoDesconciliar(req.params.movementId, req.params.id);
    if (!P) return res.status(404).json({ error: "NOT_LINKED", message: "Este movimento já não está ligado a este pedido (a lista estava desatualizada)." });
    const { mov, repMap, planos } = P;
    const dataMov = new Date(mov.movementDate).toISOString().slice(0, 10);
    const quemFez = { userId: req.user?.sub || null, userName: req.user?.name || null };
    const resumo = [];
    await prisma.$transaction(async (tx) => {
      for (const { o, p } of planos) {
        resumo.push(...p.resumo);
        if (p.apagarPedido) {
          await tx.purchaseOrder.update({
            where: { id: o.id },
            data: {
              status: "CANCELADO",
              deletedAt: new Date(),
              deletedReason: `Desconciliado: o pedido tinha sido criado a partir do movimento de ${dataMov}`,
              history: { create: { action: "ELIMINADO", fromStatus: o.status, toStatus: "CANCELADO", ...quemFez, notes: `Desconciliado do movimento de ${dataMov}: o pedido criado pela conciliação é apagado` } },
            },
          });
          // as linhas da despesa sem comprovante deixam de estar ligadas a este pedido
          const dscId = o.typeData?.dscOrig?.id;
          if (dscId && tx.expenseNoReceipt) {
            const d = await tx.expenseNoReceipt.findUnique({ where: { id: dscId } });
            if (d) {
              const lines = (Array.isArray(d.lines) ? d.lines : []).map((l) => (l.purchaseOrderId === o.id ? { ...l, purchaseOrderId: null, purchaseOrderItemId: null, link: "novo" } : l));
              const history = [...(Array.isArray(d.history) ? d.history : []), { d: new Date().toISOString(), por: req.user?.name || "", t: `Pedido ${o.number} apagado ao desconciliar o movimento de ${dataMov}` }];
              await tx.expenseNoReceipt.update({ where: { id: d.id }, data: { lines, history } });
            }
          }
          continue;
        }
        if (p.reabrir.length) await tx.purchasePaymentInstallment.updateMany({ where: { id: { in: p.reabrir } }, data: { status: "PENDENTE", paidAt: null, notes: null } });
        for (const x of p.desligar) await tx.purchasePaymentInstallment.update({ where: { id: x.id }, data: { notes: x.notes } });
        if (p.retirarAprovacao) await tx.purchaseApproval.delete({ where: { id: p.retirarAprovacao } });
        const insts = o.paymentPlan ? await tx.purchasePaymentInstallment.findMany({ where: { paymentPlanId: o.paymentPlan.id } }) : [];
        const pagoDepois = insts.filter((i) => i.status === "PAGO").reduce((s2, i) => s2 + Number(i.amount || 0), 0);
        const total = PT.orderTotals(o).total;
        const novo = DC.estadoDepois({ total, pagoDepois, retirouAprovacao: Boolean(p.retirarAprovacao), estadoAntes: o.status });
        if (o.paymentPlan) await tx.purchasePaymentPlan.update({ where: { id: o.paymentPlan.id }, data: { status: pagoDepois >= total - 0.5 && total > 0 ? "PAGO" : pagoDepois > 0.005 ? "PARCIAL" : "PENDENTE" } });
        await tx.purchaseOrder.update({
          where: { id: o.id },
          data: {
            status: novo,
            history: { create: { action: "DESCONCILIADO", fromStatus: o.status, toStatus: novo, ...quemFez, notes: p.resumo.join(" ") || `Desligado do movimento bancário de ${dataMov}` } },
          },
        });
      }
      const ids = new Set(planos.map((x) => x.o.id));
      const anexos = CPM.anexosDe(mov).filter((a) => !a.pedidoId || !ids.has(a.pedidoId));
      await tx.bankMovement.update({ where: { id: mov.id }, data: { purchaseOrderId: null, attachments: anexos, salaryComponent: null } });
      await HC.registar(tx, mov.id, { a: "Desconciliado", t: `Pedido${planos.length > 1 ? "s" : ""} ${planos.map((x) => x.o.number).join(", ")} — desfeito o que a conciliação fez`, por: HC.quem(req) });
      if (repMap[mov.id]) {
        delete repMap[mov.id];
        await saveConcReparticoes(repMap, tx);
      }
    });
    await logAction(req, { action: "PURCHASE_BANK_UNLINK", purchaseOrderId: req.params.id, details: { movementId: mov.id, resumo } });
    return res.json({ ok: true, resumo });
  })
);


// ─── GET /purchase-orders — Listar ────────────────────────────────────────────
purchaseRouter.get(
  "/",
  requirePurchaseView,
  asyncHandler(async (req, res) => {
    const role = (req.user?.role || "").toLowerCase();
    if (!VIEWER_ROLES.includes(role)) return res.status(403).json({ error: "FORBIDDEN" });

    const { status, priority, type, requestType, search, page: pg, pageSize: ps, projectId } = req.query;
    const page = Math.max(1, Number(pg || 1));
    const pageSize = Math.min(100, Math.max(1, Number(ps || 20)));
    const statuses = String(status || "")
      .split(",")
      .map((s) => s.trim())
      .filter((s) => PURCHASE_ORDER_STATUSES.includes(s));

    const where = {
      ...(statuses.length === 1 ? { status: statuses[0] } : {}),
      ...(statuses.length > 1 ? { status: { in: statuses } } : {}),
      ...(projectId === "__null__" ? { projectId: null } : {}),
      ...(projectId && projectId !== "__null__" ? { projectId: String(projectId) } : {}),
      ...(priority ? { priority } : {}),
      ...(type ? { type } : {}),
      // Tipo do pedido de pagamento (sede, obra, frota, impostos, pessoal,
      // empréstimo): o ecrã precisa de poder ver um tipo de cada vez.
      ...(PT.REQUEST_TYPES.some(([k]) => k === requestType) ? { requestType } : {}),
      ...(search
        ? {
            OR: [
              { number: { contains: search, mode: "insensitive" } },
              { description: { contains: search, mode: "insensitive" } },
              { requestedByName: { contains: search, mode: "insensitive" } },
              { department: { contains: search, mode: "insensitive" } },
              // Quem recebe também se procura pelo nome.
              { supplierName: { contains: search, mode: "insensitive" } },
            ],
          }
        : {}),
    };

    const [total, items] = await Promise.all([
      prisma.purchaseOrder.count({ where }),
      prisma.purchaseOrder.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: PURCHASE_ORDER_INCLUDE,
      }),
    ]);

    return res.json({ page, pageSize, total, items: items.map(mapOrder) });
  })
);

// ─── GET /purchase-orders/dashboard — KPIs ───────────────────────────────────
purchaseRouter.get(
  "/dashboard",
  requirePurchaseView,
  asyncHandler(async (req, res) => {
    const role = (req.user?.role || "").toLowerCase();
    if (!VIEWER_ROLES.includes(role)) return res.status(403).json({ error: "FORBIDDEN" });

    const [
      pedidosPendentes,
      requisicoesPendentes,
      aprovacoesPendentes,
      pagamentosPendentes,
      emAndamento,
      committedOrders,
      recentes,
    ] = await Promise.all([
      prisma.purchaseOrder.count({ where: { status: "PENDENTE_REQUISICAO" } }),
      prisma.purchaseOrder.count({ where: { status: "PENDENTE_REQUISICAO" } }),
      prisma.purchaseOrder.count({ where: { status: "PENDENTE_APROVACAO" } }),
      prisma.purchaseOrder.count({
        where: { status: { in: ["APROVADO", "EM_PAGAMENTO"] } },
      }),
      prisma.purchaseOrder.count({
        where: {
          status: { in: ["PENDENTE_REQUISICAO", "PENDENTE_APROVACAO", "APROVADO", "EM_PAGAMENTO"] },
        },
      }),
      prisma.purchaseOrder.findMany({
        where: { status: { in: ["APROVADO", "EM_PAGAMENTO"] } },
        include: {
          items: { select: { quantity: true, unitPrice: true, totalPrice: true, notes: true } },
          requisition: { select: { quotedValue: true } },
        },
      }),
      prisma.purchaseOrder.findMany({
        orderBy: { createdAt: "desc" },
        take: 10,
        include: {
          items: { select: { quantity: true, unitPrice: true, totalPrice: true, notes: true } },
          supplier: { select: { id: true, name: true } },
          requisition: { select: { id: true, quotedValue: true } },
          approvals: { orderBy: { decidedAt: "desc" }, take: 1 },
          paymentPlan: false,
          history: false,
        },
      }),
    ]);

    const valorComprometido = committedOrders.reduce((sum, o) => sum + orderTotalWithTax(o), 0);

    return res.json({
      kpis: {
        pedidosPendentes,
        requisicoesPendentes,
        aprovacoesPendentes,
        pagamentosPendentes,
        emAndamento,
        valorComprometido: String(valorComprometido),
      },
      recentes: recentes.map((o) => ({
        id: o.id,
        number: o.number,
        description: o.description,
        requestedByName: o.requestedByName,
        department: o.department,
        status: o.status,
        priority: o.priority,
        type: o.type,
        totalValue: o.totalValue != null ? String(o.totalValue) : null,
        totalWithTax: String(orderTotalWithTax(o)),
        currency: o.currency,
        createdAt: o.createdAt,
        supplier: o.supplier,
        requisition: o.requisition
          ? { quotedValue: o.requisition.quotedValue != null ? String(o.requisition.quotedValue) : null }
          : null,
        lastApproval: o.approvals?.[0] || null,
      })),
    });
  })
);

// ─── GET /purchase-orders/:id ─────────────────────────────────────────────────
purchaseRouter.get(
  "/:id",
  requirePurchaseView,
  asyncHandler(async (req, res) => {
    const role = (req.user?.role || "").toLowerCase();
    if (!VIEWER_ROLES.includes(role)) return res.status(403).json({ error: "FORBIDDEN" });

    let order = await prisma.purchaseOrder.findUnique({
      where: { id: req.params.id },
      include: PURCHASE_ORDER_INCLUDE,
    });
    if (!order) return res.status(404).json({ error: "NOT_FOUND" });
    await applyRequisitionFromCotacao(prisma, order.id);
    order = await prisma.purchaseOrder.findUnique({
      where: { id: req.params.id },
      include: PURCHASE_ORDER_INCLUDE,
    });
    return res.json(mapOrder(order));
  })
);

/**
 * Crédito em Parcelas: as parcelas que se acordaram na requisição (datas e
 * valores) passam a ser o plano de pagamento, sem esperar pelo Centro de
 * Pagamentos. Só enquanto nada foi pago — depois o plano refaz-se à mão.
 * Devolve true se gravou.
 */
async function gravarParcelasAcordadas(order) {
  if (!order || order.paymentTerm !== "PARCIAL") return false;
  const total = PT.orderTotals(order).total;
  const parts = PT.parcelasAcordadas(order.typeData, total);
  if (!parts) return false;
  const plan = await prisma.purchasePaymentPlan.findUnique({
    where: { purchaseOrderId: order.id },
    include: { installments: true },
  });
  if (plan && plan.installments.some((i) => i.status === "PAGO")) return false;
  const currency = order.currency || "AOA";
  const installments = parts.map((p) => ({
    number: p.number,
    amount: p.amount,
    currency,
    dueDate: new Date(`${p.dueDate}T00:00:00Z`),
  }));
  await prisma.$transaction(async (tx) => {
    if (plan) {
      await tx.purchasePaymentInstallment.deleteMany({ where: { paymentPlanId: plan.id } });
      await tx.purchasePaymentPlan.update({
        where: { id: plan.id },
        data: { totalValue: total, currency, status: "PENDENTE", installments: { create: installments } },
      });
    } else {
      await tx.purchasePaymentPlan.create({
        data: {
          purchaseOrderId: order.id,
          totalValue: total,
          currency,
          status: "PENDENTE",
          notes: `${parts.length} parcelas acordadas na requisição`,
          installments: { create: installments },
        },
      });
    }
    await tx.purchaseOrder.update({ where: { id: order.id }, data: { dueDate: installments[0].dueDate } });
  });
  return true;
}

// ─── POST /purchase-orders — Criar pedido ─────────────────────────────────────
const createOrderSchema = z.object({
  type: z.enum(["PEDIDO", "ORCAMENTO"]).default("PEDIDO"),
  priority: z.enum(["NORMAL", "ALTA", "URGENTE"]).default("NORMAL"),
  department: z.string().optional().nullable(),
  requestedByName: z.string().min(1, "Solicitante obrigatório"),
  requestedById: z.string().optional().nullable(),
  description: z.string().min(1, "Descrição obrigatória"),
  justification: z.string().optional().nullable(),
  needDate: z.string().optional().nullable(),
  requiresQuote: z.boolean().default(true),
  projectId: z.string().optional().nullable(),
  costCenterId: z.string().optional().nullable(),
  supplierId: z.string().optional().nullable(),
  supplierName: z.string().optional().nullable(),
  currency: z.string().default("AOA"),
  notes: z.string().optional().nullable(),

  // ─── Pedido de pagamento (Fase 5) ───
  requestType: z.enum(["SEDE", "OBRA", "FROTA", "IMPOSTOS", "PESSOAL", "EMPRESTIMO"]).optional(),
  paymentMode: z.enum(["FORN", "FM"]).optional(),
  pettyCashFundId: z.string().optional().nullable(),
  /** Dados próprios dos tipos sem itens (impostos, pessoal, empréstimo) */
  typeData: z.record(z.string(), z.any()).optional(),
  paymentTerm: z.enum(["PRONTO", "CREDITO", "PARCIAL"]).optional(),
  creditDays: z.number().int().nonnegative().optional().nullable(),
  dueDate: z.string().optional().nullable(),

  items: z
    .array(
      z.object({
        name: z.string().min(1),
        quantity: z.number().positive(),
        unit: z.string().optional().nullable(),
        unitPrice: z.number().optional().nullable(),
        notes: z.string().optional().nullable(),
        /** A fiscalidade passa a vir em campos, não escrita no texto das notas */
        vatPercent: z.number().min(0).max(100).optional().nullable(),
        withholdingPercent: z.number().min(0).max(100).optional().nullable(),
        discountPercent: z.number().min(0).max(100).optional().nullable(),
        docException: z.enum(["DSC", "AF"]).optional().nullable(),
        code: z.string().optional().nullable(),
        lineSupplierName: z.string().optional().nullable(),
      })
    )
    .default([]),
});

purchaseRouter.post(
  "/",
  requirePurchaseCreate,
  asyncHandler(async (req, res) => {
    const parsed = createOrderSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });

    const data = parsed.data;
    if (data.projectId && data.costCenterId) {
      const cc = await prisma.costCenter.findFirst({
        where: { id: data.costCenterId, projectId: data.projectId },
        select: { id: true },
      });
      if (!cc) return res.status(400).json({ error: "COST_CENTER_NOT_IN_PROJECT" });
    } else if (data.requiresQuote && data.projectId && !data.costCenterId) {
      return res.status(400).json({
        error: "COST_CENTER_REQUIRED_FOR_QUOTE",
        message: "Seleccione o centro de custo da obra para enviar à cotação.",
      });
    }
    const number = await generateOrderNumber();

    const requestType = data.requestType || (data.projectId ? "OBRA" : "SEDE");
    const typeHasItems = PT.hasItems(requestType);

    if (typeHasItems && !data.items.length) {
      return res.status(400).json({
        error: "SEM_ITENS",
        message: "Este tipo de pedido descreve-se por itens: acrescente pelo menos um.",
      });
    }
    if (!typeHasItems && !Object.keys(data.typeData || {}).length) {
      return res.status(400).json({
        error: "SEM_DADOS_DO_TIPO",
        message: "Preencha os dados próprios deste tipo de pedido.",
      });
    }
    if (data.paymentMode === "FM" && !data.pettyCashFundId) {
      return res.status(400).json({
        error: "SEM_FUNDO",
        message: "Pagando por fundo de maneio, escolha o fundo.",
      });
    }

    // Calcula valor total se preços fornecidos
    // A linha vai por uma regra só, partilhada com a edicao (PT.itemRowForDb).
    const itemsWithTotals = data.items.map(PT.itemRowForDb);
    let totalValue = itemsWithTotals.reduce(
      (sum, r) => (r.totalPrice != null ? (sum || 0) + r.totalPrice : sum),
      null
    );

    // O valor do pedido é o que o fornecedor recebe: base + IVA − retenção
    const fiscalTotal = PT.orderTotals({
      requestType,
      typeData: data.typeData || {},
      items: itemsWithTotals,
      totalValue,
    }).total;
    if (fiscalTotal > 0) totalValue = fiscalTotal;

    const dueFromTerm =
      data.dueDate
        ? new Date(data.dueDate)
        : data.paymentTerm === "CREDITO" && data.creditDays
          ? new Date(Date.now() + Number(data.creditDays) * 86400000)
          : null;

    // Status inicial: sem cotação → vai directo para aprovação
    const initialStatus = data.requiresQuote ? "PENDENTE_REQUISICAO" : "PENDENTE_APROVACAO";

    const order = await prisma.purchaseOrder.create({
      data: {
        number,
        type: data.type,
        status: initialStatus,
        priority: data.priority,
        department: data.department || null,
        requestedByName: data.requestedByName,
        requestedById: data.requestedById || null,
        description: data.description,
        justification: data.justification || null,
        needDate: data.needDate ? new Date(data.needDate) : null,
        requiresQuote: data.requiresQuote,
        projectId: data.projectId || null,
        costCenterId: data.costCenterId || null,
        supplierId: data.supplierId || null,
        supplierName: data.supplierName || null,
        currency: data.currency,
        totalValue: totalValue,
        notes: data.notes || null,
        requestType,
        paymentMode: data.paymentMode || "FORN",
        pettyCashFundId: data.pettyCashFundId || null,
        typeData: data.typeData || {},
        paymentTerm: data.paymentTerm || "PRONTO",
        creditDays: data.creditDays ?? null,
        dueDate: dueFromTerm,
        items: { create: itemsWithTotals },
        history: {
          create: {
            action: "CRIADO",
            toStatus: initialStatus,
            userId: req.user?.sub || null,
            userName: req.user?.name || null,
            notes: `Pedido criado por ${data.requestedByName}`,
          },
        },
      },
      include: PURCHASE_ORDER_INCLUDE,
    });

    await gravarParcelasAcordadas(order);
    await logAction(req, { action: "CREATE_PURCHASE_ORDER", purchaseOrderId: order.id });
    // v749: o pedido criado com o comprovativo de pagamento fica pago a seguir (POST /:id/ja-pago):
    // não se pede a aprovação a ninguém.
    if (order.status === "PENDENTE_APROVACAO" && !(order.typeData && order.typeData.jaPago)) notifyOrderForApproval(req, order);
    if (order.requiresQuote) {
      const { ensureQuotationNeedsFromPedido } = require("../services/quotationNeedService");
      await ensureQuotationNeedsFromPedido(prisma, {
        projectId: order.projectId || null,
        costCenterId: order.costCenterId || null,
        description: order.description,
        items: order.items,
        purchaseOrderId: order.id,
        priority: order.priority,
        responsible: order.requestedByName,
        notes: order.notes,
      });
    }
    return res.status(201).json(mapOrder(order));
  })
);

/**
 * P6 Registo de Despesas: editar um pedido recria as linhas. As que estavam ligadas a uma
 * despesa sem comprovante passam para a linha nova com o mesmo produto (o custo real vai
 * junto); se o produto saiu do pedido, a linha da despesa fica «por ligar».
 */
async function religarDespesas(tx, order, ligadas, req) {
  const novas = await tx.purchaseOrderItem.findMany({ where: { purchaseOrderId: order.id }, orderBy: [{ order: "asc" }, { createdAt: "asc" }] });
  const nome = (s) => String(s || "").trim().toUpperCase();
  const usadas = new Set();
  const troca = new Map();
  for (const v of ligadas) {
    const n = novas.find((x) => !usadas.has(x.id) && nome(x.name) === nome(v.name));
    if (!n) {
      troca.set(v.id, null);
      continue;
    }
    usadas.add(n.id);
    troca.set(v.id, n.id);
    await tx.purchaseOrderItem.update({
      where: { id: n.id },
      data: {
        dscExpenseId: v.dscExpenseId,
        dscExpenseNumber: v.dscExpenseNumber,
        dscRealAmount: v.dscRealAmount,
        dscRealQty: v.dscRealQty,
        dscRealUnitPrice: v.dscRealUnitPrice,
        docException: n.docException || v.docException || "DSC",
      },
    });
  }
  if (!tx.expenseNoReceipt) return;
  for (const id of new Set(ligadas.map((v) => v.dscExpenseId))) {
    const d = await tx.expenseNoReceipt.findUnique({ where: { id } });
    if (!d) continue;
    let soltas = 0;
    const lines = (Array.isArray(d.lines) ? d.lines : []).map((l) => {
      if (!troca.has(l.purchaseOrderItemId)) return l;
      const novo = troca.get(l.purchaseOrderItemId);
      if (!novo) soltas++;
      return novo ? { ...l, purchaseOrderItemId: novo } : { ...l, purchaseOrderItemId: null, purchaseOrderId: null, purchaseOrderNumber: null, link: l.link === "novo" ? "novo" : "pedido" };
    });
    const history = [...(Array.isArray(d.history) ? d.history : []), { d: new Date().toISOString(), por: req.user?.name || "", t: `Pedido ${order.number} editado${soltas ? ` — ${soltas} linha(s) deixaram de estar no pedido e ficam por ligar` : ""}` }];
    await tx.expenseNoReceipt.update({ where: { id }, data: { lines, history } });
  }
}

// ─── PATCH /purchase-orders/:id — Actualizar pedido (rascunho/pendente/rejeitado)
purchaseRouter.patch(
  "/:id",
  requirePurchaseEdit,
  asyncHandler(async (req, res) => {
    const order = await prisma.purchaseOrder.findUnique({
      where: { id: req.params.id },
      include: { items: true },
    });
    if (!order) return res.status(404).json({ error: "NOT_FOUND" });
    assertOwnPurchaseOrder(req, order);

    if (!["RASCUNHO", "PENDENTE_REQUISICAO", "PENDENTE_APROVACAO", "NAO_APROVADO", "APROVADO"].includes(order.status)) {
      return res.status(400).json({ error: "CANNOT_EDIT_IN_CURRENT_STATUS" });
    }

    const parsed = createOrderSchema.partial().safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
    const data = parsed.data;

    let itemsWithTotals = null;
    let totalValue = order.totalValue;
    if (Array.isArray(data.items) && data.items.length) {
      // Uma só regra para a linha, partilhada com a criação (PT.itemRowForDb):
      // foram duas cópias que fizeram a edição perder a fiscalidade.
      itemsWithTotals = data.items.map(PT.itemRowForDb);
      totalValue = itemsWithTotals.reduce((sum, r) => (r.totalPrice != null ? (sum || 0) + r.totalPrice : sum), null);

      // O valor do pedido é o que o fornecedor recebe: base + IVA − retenção,
      // pela mesma conta que a criação usa.
      const fiscalTotal = PT.orderTotals({
        requestType: data.requestType || order.requestType,
        typeData: data.typeData !== undefined ? data.typeData || {} : order.typeData || {},
        items: itemsWithTotals,
        totalValue,
      }).total;
      if (fiscalTotal > 0) totalValue = fiscalTotal;
    }

    const nextRequiresQuote =
      data.requiresQuote != null ? data.requiresQuote : order.requiresQuote;
    // `undefined` = não mexer; `null` = limpar. A condição de crédito manda na
    // data, como na criação.
    const dueFromTerm =
      data.dueDate !== undefined
        ? data.dueDate
          ? new Date(data.dueDate)
          : null
        : data.paymentTerm === "CREDITO" && data.creditDays
          ? new Date(Date.now() + Number(data.creditDays) * 86400000)
          : undefined;

    const reopenAfterReject = order.status === "NAO_APROVADO";
    const nextStatus = reopenAfterReject
      ? nextRequiresQuote
        ? "PENDENTE_REQUISICAO"
        : "PENDENTE_APROVACAO"
      : order.status;

    const updated = await prisma.$transaction(async (tx) => {
      if (itemsWithTotals) {
        // P6: as linhas ligadas a uma despesa sem comprovante não perdem a ligação ao editar.
        const ligadas = (order.items || []).filter((i) => i.dscExpenseId);
        await tx.purchaseOrderItem.deleteMany({ where: { purchaseOrderId: order.id } });
        await tx.purchaseOrderItem.createMany({
          data: itemsWithTotals.map((item) => ({
            ...item,
            purchaseOrderId: order.id,
          })),
        });
        if (ligadas.length) await religarDespesas(tx, order, ligadas, req);
      }

      return tx.purchaseOrder.update({
        where: { id: order.id },
        data: {
          ...(data.description ? { description: data.description } : {}),
          ...(data.justification !== undefined ? { justification: data.justification } : {}),
          ...(data.needDate !== undefined
            ? { needDate: data.needDate ? new Date(data.needDate) : null }
            : {}),
          ...(data.priority ? { priority: data.priority } : {}),
          ...(data.notes !== undefined ? { notes: data.notes } : {}),
          ...(data.department !== undefined ? { department: data.department } : {}),
          ...(data.requestedByName ? { requestedByName: data.requestedByName } : {}),
          ...(data.requiresQuote != null ? { requiresQuote: data.requiresQuote } : {}),
          ...(data.projectId !== undefined ? { projectId: data.projectId || null } : {}),
          ...(data.costCenterId !== undefined ? { costCenterId: data.costCenterId || null } : {}),
          ...(data.supplierId !== undefined ? { supplierId: data.supplierId || null } : {}),
          ...(data.supplierName !== undefined ? { supplierName: data.supplierName || null } : {}),
          ...(itemsWithTotals ? { totalValue } : {}),

          // ─── Requisição de pagamento ───
          // Estes campos existiam na base de dados e na validação, mas a
          // actualização não os escrevia: o tipo, a condição e os dados próprios
          // do tipo gravavam-se na criação e desapareciam na primeira edição.
          ...(data.requestType ? { requestType: data.requestType } : {}),
          ...(data.paymentMode ? { paymentMode: data.paymentMode } : {}),
          ...(data.pettyCashFundId !== undefined
            ? { pettyCashFundId: data.pettyCashFundId || null }
            : {}),
          ...(data.typeData !== undefined ? { typeData: data.typeData || {} } : {}),
          ...(data.paymentTerm ? { paymentTerm: data.paymentTerm } : {}),
          ...(data.creditDays !== undefined ? { creditDays: data.creditDays ?? null } : {}),
          ...(dueFromTerm !== undefined ? { dueDate: dueFromTerm } : {}),
          status: nextStatus,
          history: {
            create: {
              action: reopenAfterReject ? "REABERTO_EDICAO" : "EDITADO",
              fromStatus: order.status,
              toStatus: nextStatus,
              userId: req.user?.sub || null,
              userName: req.user?.name || null,
            },
          },
        },
        include: PURCHASE_ORDER_INCLUDE,
      });
    });

    if (order.status !== "PENDENTE_APROVACAO" && updated.status === "PENDENTE_APROVACAO") notifyOrderForApproval(req, updated);
    if (await gravarParcelasAcordadas(updated)) {
      const fresh = await prisma.purchaseOrder.findUnique({ where: { id: updated.id }, include: PURCHASE_ORDER_INCLUDE });
      return res.json(mapOrder(fresh));
    }
    return res.json(mapOrder(updated));
  })
);

// ─── DELETE /purchase-orders/:id — Cancelar ──────────────────────────────────
purchaseRouter.delete(
  "/:id",
  requirePurchaseCancel,
  asyncHandler(async (req, res) => {
    const order = await prisma.purchaseOrder.findUnique({ where: { id: req.params.id } });
    if (!order) return res.status(404).json({ error: "NOT_FOUND" });
    assertOwnPurchaseOrder(req, order);

    if (["EM_PAGAMENTO", "CONCLUIDO"].includes(order.status)) {
      return res.status(400).json({ error: "CANNOT_CANCEL_IN_CURRENT_STATUS" });
    }

    await prisma.purchaseOrder.update({
      where: { id: req.params.id },
      data: {
        status: "CANCELADO",
        history: {
          create: {
            action: "CANCELADO",
            fromStatus: order.status,
            toStatus: "CANCELADO",
            userId: req.user?.sub || null,
            userName: req.user?.name || null,
          },
        },
      },
    });

    return res.json({ ok: true });
  })
);

// ─── POST /purchase-orders/:id/requisition — Criar/actualizar requisição ─────
const requisitionSchema = z.object({
  supplierId: z.string().optional().nullable(),
  supplierName: z.string().optional().nullable(),
  quotedValue: z.number().optional().nullable(),
  currency: z.string().default("AOA"),
  notes: z.string().optional().nullable(),
});

purchaseRouter.post(
  "/:id/requisition",
  requirePurchaseEdit,
  asyncHandler(async (req, res) => {
    const order = await prisma.purchaseOrder.findUnique({
      where: { id: req.params.id },
      include: { requisition: true },
    });
    if (!order) return res.status(404).json({ error: "NOT_FOUND" });
    assertOwnPurchaseOrder(req, order);
    if (!["PENDENTE_REQUISICAO", "NAO_APROVADO"].includes(order.status)) {
      return res.status(400).json({ error: "ORDER_NOT_IN_REQUISITION_STATUS" });
    }

    const parsed = requisitionSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });

    const data = parsed.data;

    let requisition;
    if (order.requisition) {
      requisition = await prisma.purchaseRequisition.update({
        where: { purchaseOrderId: order.id },
        data: {
          supplierId: data.supplierId || null,
          supplierName: data.supplierName || null,
          quotedValue: data.quotedValue || null,
          currency: data.currency,
          notes: withSourceTag(data.notes, "manual"),
        },
        include: { attachments: true },
      });
    } else {
      requisition = await prisma.purchaseRequisition.create({
        data: {
          purchaseOrderId: order.id,
          supplierId: data.supplierId || null,
          supplierName: data.supplierName || null,
          quotedValue: data.quotedValue || null,
          currency: data.currency,
          notes: withSourceTag(data.notes, "manual"),
        },
        include: { attachments: true },
      });

      await prisma.purchaseHistoryLog.create({
        data: {
          purchaseOrderId: order.id,
          action: "REQUISICAO_CRIADA",
          userId: req.user?.sub || null,
          userName: req.user?.name || null,
          notes: "Requisição criada com cotação",
        },
      });
    }

    // Actualizar valor total do pedido se cotação fornecida
    if (data.quotedValue != null || data.supplierId || data.supplierName) {
      await prisma.purchaseOrder.update({
        where: { id: order.id },
        data: {
          ...(data.quotedValue != null ? { totalValue: data.quotedValue } : {}),
          supplierId: data.supplierId || order.supplierId,
          supplierName: data.supplierName || order.supplierName,
        },
      });
    }

    return res.json({
      ...requisition,
      quotedValue: requisition.quotedValue != null ? String(requisition.quotedValue) : null,
    });
  })
);

// ─── POST /purchase-orders/:id/requisition/upload — Upload proforma PDF ──────
purchaseRouter.post(
  "/:id/requisition/upload",
  requirePurchaseEdit,
  fileUpload.single("file"),
  asyncHandler(async (req, res) => {
    const order = await prisma.purchaseOrder.findUnique({
      where: { id: req.params.id },
      include: { requisition: true },
    });
    if (!order) return res.status(404).json({ error: "NOT_FOUND" });
    assertOwnPurchaseOrder(req, order);
    if (!req.file) return res.status(400).json({ error: "FILE_REQUIRED" });

    const requisition =
      order.requisition ||
      (await prisma.purchaseRequisition.create({ data: { purchaseOrderId: order.id } }));

    let url;
    try {
      const ext = (req.file.originalname || "pdf").split(".").pop() || "pdf";
      const filePath = `purchase-proformas/${order.id}/proforma-${Date.now()}.${ext}`;
      url = await uploadToSupabase(filePath, req.file.buffer, req.file.mimetype);
    } catch (err) {
      console.error("Upload proforma error:", err);
      return res.status(500).json({ error: "UPLOAD_FAILED" });
    }

    const attachment = await prisma.purchaseAttachment.create({
      data: {
        purchaseRequisitionId: requisition.id,
        fileName: req.file.originalname,
        mimeType: req.file.mimetype,
        size: req.file.size,
        url,
        uploadedById: req.user?.sub || null,
        uploadedByName: req.user?.name || null,
      },
    });

    await prisma.purchaseHistoryLog.create({
      data: {
        purchaseOrderId: order.id,
        action: "ANEXO_ADICIONADO",
        userId: req.user?.sub || null,
        userName: req.user?.name || null,
        notes: `Proforma anexada: ${req.file.originalname}`,
      },
    });

    return res.status(201).json(attachment);
  })
);

// ─── DELETE /purchase-orders/:orderId/requisition/attachments/:attachId ───────
purchaseRouter.delete(
  "/:orderId/requisition/attachments/:attachId",
  requirePurchaseEdit,
  asyncHandler(async (req, res) => {
    const attachment = await prisma.purchaseAttachment.findUnique({
      where: { id: req.params.attachId },
      include: { requisition: { select: { purchaseOrderId: true, purchaseOrder: { select: { requestedById: true } } } } },
    });
    if (!attachment) return res.status(404).json({ error: "NOT_FOUND" });
    if (attachment.requisition?.purchaseOrderId !== req.params.orderId) {
      return res.status(400).json({ error: "ATTACHMENT_NOT_FROM_ORDER" });
    }
    assertOwnPurchaseOrder(req, attachment.requisition?.purchaseOrder);

    await prisma.purchaseAttachment.delete({ where: { id: req.params.attachId } });
    return res.json({ ok: true });
  })
);

// ─── POST /purchase-orders/:id/submit-for-approval — Submeter para aprovação ─
purchaseRouter.post(
  "/:id/submit-for-approval",
  requirePurchaseEdit,
  asyncHandler(async (req, res) => {
    await applyRequisitionFromCotacao(prisma, req.params.id);
    const cotacao = await buildCotacaoSnapshot(prisma, req.params.id);

    const order = await prisma.purchaseOrder.findUnique({
      where: { id: req.params.id },
      include: { requisition: { include: { attachments: true } } },
    });
    if (!order) return res.status(404).json({ error: "NOT_FOUND" });
    assertOwnPurchaseOrder(req, order);

    if (!["PENDENTE_REQUISICAO", "NAO_APROVADO"].includes(order.status)) {
      return res.status(400).json({ error: "CANNOT_SUBMIT_IN_CURRENT_STATUS" });
    }

    const hasRequisition = Boolean(order.requisition || cotacao.quoted);
    const hasProforma =
      (order.requisition?.attachments || []).length > 0 || (cotacao.proformas || []).length > 0;

    if (order.requiresQuote && !hasRequisition) {
      return res.status(400).json({ error: "REQUISITION_REQUIRED" });
    }
    if (order.requiresQuote && !hasProforma) {
      return res.status(400).json({
        error: "PROFORMA_REQUIRED",
        message: "Anexe a proforma na cotação antes de submeter para aprovação.",
      });
    }

    await prisma.purchaseOrder.update({
      where: { id: req.params.id },
      data: {
        status: "PENDENTE_APROVACAO",
        history: {
          create: {
            action: "SUBMETIDO_APROVACAO",
            fromStatus: order.status,
            toStatus: "PENDENTE_APROVACAO",
            userId: req.user?.sub || null,
            userName: req.user?.name || null,
          },
        },
      },
    });

    notifyOrderForApproval(req, order);
    return res.json({ ok: true, status: "PENDENTE_APROVACAO" });
  })
);

// ─── POST /purchase-orders/:id/approve — Aprovar ou Rejeitar ─────────────────
const approvalSchema = z.object({
  decision: z.enum(["APROVADO", "NAO_APROVADO"]),
  observations: z.string().optional().nullable(),
});

purchaseRouter.post(
  "/:id/approve",
  requirePurchaseApprove,
  asyncHandler(async (req, res) => {
    const role = (req.user?.role || "").toLowerCase();

    const parsed = approvalSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });

    const order = await prisma.purchaseOrder.findUnique({ where: { id: req.params.id }, include: { items: true } });
    if (!order) return res.status(404).json({ error: "NOT_FOUND" });

    if (order.status !== "PENDENTE_APROVACAO") {
      return res.status(400).json({ error: "ORDER_NOT_PENDING_APPROVAL" });
    }

    const { decision, observations } = parsed.data;
    const newStatus = decision === "APROVADO" ? "APROVADO" : "NAO_APROVADO";

    // AU2 Matriz de Aprovação (desligada por omissão): com circuito, cada passo decide por ordem.
    const AP = require("../services/finance/aprovacoes");
    const circ = await require("../services/finance/circuitoAprovacao").circuito(order);
    let typeDataNovo = null;
    if (circ.steps.length) {
      const eu = { id: req.user?.sub, role, name: req.user?.name };
      if (!AP.podeDecidir(circ.steps, circ.dec, eu, circ.U)) {
        return res.status(403).json({ error: "NAO_E_O_SEU_PASSO", message: circ.atual ? `Este pedido está à espera de: ${circ.atual} (passo ${circ.p + 1} de ${circ.steps.length}).` : "Este pedido já não está à espera de aprovação." });
      }
      const dec = [...circ.dec, { passo: circ.p, porId: eu.id, por: eu.name || null, dec: decision, nota: observations || null, data: new Date().toISOString(), ...(role === "admin" ? { admin: true } : {}) }];
      typeDataNovo = { ...(order.typeData || {}), apv: { dec } };
      const proximo = AP.passoAtual(circ.steps, dec, circ.U);
      if (decision === "APROVADO" && proximo < circ.steps.length) {
        await prisma.$transaction([
          prisma.purchaseApproval.create({ data: { purchaseOrderId: order.id, approverId: eu.id || "unknown", approverName: eu.name || "Desconhecido", decision, observations: observations || null } }),
          prisma.purchaseOrder.update({
            where: { id: order.id },
            data: {
              typeData: typeDataNovo,
              history: {
                create: {
                  action: "APROVADO_PASSO",
                  fromStatus: "PENDENTE_APROVACAO",
                  toStatus: "PENDENTE_APROVACAO",
                  userId: eu.id || null,
                  userName: eu.name || null,
                  notes: `Aprovado no passo ${circ.p + 1} de ${circ.steps.length} (${circ.labels[circ.p]}) — segue para ${circ.labels[proximo]}${observations ? `: ${observations}` : ""}`,
                },
              },
            },
          }),
        ]);
        await logAction(req, { action: "PURCHASE_APROVADO_PASSO", purchaseOrderId: order.id, details: { passo: circ.p + 1, observations } });
        return res.json({ ok: true, status: "PENDENTE_APROVACAO", passo: proximo + 1, de: circ.steps.length, aguarda: circ.labels[proximo] });
      }
    } else if (!APPROVER_ROLES.includes(role)) {
      return res.status(403).json({ error: "FORBIDDEN" });
    }

    await prisma.$transaction([
      prisma.purchaseApproval.create({
        data: {
          purchaseOrderId: order.id,
          approverId: req.user?.sub || "unknown",
          approverName: req.user?.name || "Desconhecido",
          decision,
          observations: observations || null,
        },
      }),
      prisma.purchaseOrder.update({
        where: { id: order.id },
        data: {
          status: newStatus,
          ...(typeDataNovo ? { typeData: typeDataNovo } : {}),
          history: {
            create: {
              action: decision === "APROVADO" ? "APROVADO" : "REJEITADO",
              fromStatus: "PENDENTE_APROVACAO",
              toStatus: newStatus,
              userId: req.user?.sub || null,
              userName: req.user?.name || null,
              notes: observations || null,
            },
          },
        },
      }),
    ]);

    await logAction(req, {
      action: `PURCHASE_${decision}`,
      purchaseOrderId: order.id,
      details: { observations },
    });

    return res.json({ ok: true, status: newStatus });
  })
);

// ─── POST /purchase-orders/:id/pay — Liquidar no plano de pagamentos ──────────
purchaseRouter.post(
  "/:id/pay",
  requirePurchasePay,
  fileUpload.fields([
    { name: "comprovativo", maxCount: 1 },
    { name: "fatura", maxCount: 1 },
    { name: "proforma", maxCount: 1 },
  ]),
  asyncHandler(async (req, res) => {
    const role = (req.user?.role || "").toLowerCase();
    if (!FINANCE_ROLES.includes(role)) {
      return res.status(403).json({ error: "FORBIDDEN" });
    }

    const order = await prisma.purchaseOrder.findUnique({
      where: { id: req.params.id },
      include: {
        items: true,
        requisition: true,
        paymentPlan: { include: { installments: true } },
      },
    });
    if (!order) return res.status(404).json({ error: "NOT_FOUND" });
    if (!["APROVADO", "EM_PAGAMENTO"].includes(order.status)) {
      return res.status(409).json({ error: "ONLY_APPROVED_CAN_BE_PAID" });
    }

    const fallbackAmount = orderTotalWithTax(order);
    const paidAmountRaw = req.body?.paidAmount;
    const paidAmount =
      paidAmountRaw != null && paidAmountRaw !== ""
        ? Number(paidAmountRaw)
        : fallbackAmount;
    if (!Number.isFinite(paidAmount) || paidAmount <= 0) {
      return res.status(400).json({ error: "INVALID_AMOUNT" });
    }

    const paidDateRaw = req.body?.paidAt;
    const now = paidDateRaw && /^\d{4}-\d{2}-\d{2}/.test(String(paidDateRaw)) ? new Date(`${String(paidDateRaw).slice(0, 10)}T12:00:00Z`) : new Date();
    const cardId = req.body?.cardId ? String(req.body.cardId).trim() : null;
    const cardLabel = req.body?.cardLabel ? String(req.body.cardLabel).trim() : null;
    const reference = req.body?.reference ? String(req.body.reference).trim() : null;

    const totalOrder = fallbackAmount > 0 ? fallbackAmount : paidAmount;
    await prisma.$transaction((tx) =>
      registarPagamentoPedido(tx, order, { paidAmount, now, cardId, cardLabel, reference, user: req.user, totalOrder })
    );

    await logAction(req, {
      action: "PURCHASE_PAY",
      purchaseOrderId: order.id,
      details: { paidAmount },
    });

    const uploaded = req.files || {};
    const docs = [
      { file: uploaded.proforma?.[0], kind: "proforma" },
      { file: uploaded.comprovativo?.[0], kind: "comprovativo" },
      { file: uploaded.fatura?.[0], kind: "fatura" },
    ].filter((d) => d.file);

    if (docs.length) {
      let requisitionId = order.requisition?.id;
      if (!requisitionId) {
        const created = await prisma.purchaseRequisition.create({
          data: { purchaseOrderId: order.id },
        });
        requisitionId = created.id;
      }
      for (const doc of docs) {
        await savePurchaseDoc(order.id, requisitionId, doc.file, doc.kind, req.user);
      }
    }

    const updated = await prisma.purchaseOrder.findUnique({
      where: { id: order.id },
      include: PURCHASE_ORDER_INCLUDE,
    });
    return res.json(mapOrder(updated));
  })
);

// ─── POST /purchase-orders/:id/ja-pago — criado com o comprovativo de pagamento (v749) ─
/**
 * multipart: cardId* (conta de saída), paidAt* (AAAA-MM-DD), reference, comprovativo[]*.
 * O pedido acabado de criar com um «Comprovativo de Pagamento» anexado fica registado
 * como pago, sem passar por aprovação: aprovação dispensada (com quem e porquê) e o
 * pagamento do total na conta indicada — é o que permite conciliar depois com o banco
 * sem anexar nada de novo. Só para quem regista pagamentos.
 */
purchaseRouter.post(
  "/:id/ja-pago",
  requirePurchasePay,
  fileUpload.fields([{ name: "comprovativo", maxCount: 10 }]),
  asyncHandler(async (req, res) => {
    const comps = req.files?.comprovativo || [];
    const cardId = String(req.body?.cardId || "").trim();
    const paidAt = String(req.body?.paidAt || "").trim();
    const reference = String(req.body?.reference || "").trim() || null;
    if (!comps.length) return res.status(400).json({ error: "FALTA_COMPROVATIVO", message: "Anexe o comprovativo de pagamento." });
    if (!cardId || !/^\d{4}-\d{2}-\d{2}$/.test(paidAt)) {
      return res.status(400).json({ error: "FALTA_CONTA_DATA", message: "Indique a conta de saída e a data do pagamento." });
    }
    const [order, card] = await Promise.all([
      prisma.purchaseOrder.findUnique({ where: { id: req.params.id }, include: { items: true, requisition: true, paymentPlan: { include: { installments: true } } } }),
      prisma.pettyCashCard.findUnique({ where: { id: cardId }, select: { id: true, label: true, bank: true, lastDigits: true } }),
    ]);
    if (!order || order.deletedAt) return res.status(404).json({ error: "NOT_FOUND" });
    if (!card) return res.status(400).json({ error: "CONTA", message: "A conta de saída não existe." });
    if (!AD.porAprovar(order.status) && order.status !== "APROVADO") {
      return res.status(409).json({ error: "ESTADO", message: "Este pedido já não está à espera de aprovação nem de pagamento." });
    }
    if (PT.paidAmount(order) > 0.005) return res.status(409).json({ error: "JA_TEM_PAGAMENTO", message: "Este pedido já tem pagamentos registados." });
    const total = PT.orderTotals(order).total;
    if (!(total > 0)) return res.status(400).json({ error: "SEM_VALOR", message: "O pedido não tem valor." });
    const now = new Date(`${paidAt}T12:00:00Z`);
    const cardLabel = [card.bank, card.label].filter(Boolean).join(" ") + (card.lastDigits ? ` •${card.lastDigits}` : "");

    await prisma.$transaction(async (tx) => {
      await AD.dispensarAprovacao(tx, order, { motivo: "comprovativo", detalhe: `pago a ${paidAt} por ${cardLabel}`, user: req.user });
      await registarPagamentoPedido(tx, order, { paidAmount: total, now, cardId: card.id, cardLabel, reference: reference || "comprovativo anexado", user: req.user, totalOrder: total });
    });
    let requisitionId = order.requisition?.id;
    if (!requisitionId) requisitionId = (await prisma.purchaseRequisition.create({ data: { purchaseOrderId: order.id } })).id;
    for (const f of comps) await savePurchaseDoc(order.id, requisitionId, f, "comprovativo", req.user);
    await logAction(req, { action: "PURCHASE_JA_PAGO", purchaseOrderId: order.id, details: { cardId: card.id, paidAt, total } });
    const updated = await prisma.purchaseOrder.findUnique({ where: { id: order.id }, include: PURCHASE_ORDER_INCLUDE });
    return res.json(mapOrder(updated));
  })
);

// ─── POST /purchase-orders/:id/payment-plan — Criar plano de pagamento ────────
const paymentPlanSchema = z.object({
  totalValue: z.number().positive("Valor total obrigatório"),
  currency: z.string().default("AOA"),
  notes: z.string().optional().nullable(),
  installments: z
    .array(
      z.object({
        number: z.number().int().positive(),
        amount: z.number().positive(),
        dueDate: z.string().min(1),
        notes: z.string().optional().nullable(),
      })
    )
    .min(1, "Pelo menos uma parcela é obrigatória"),
});

purchaseRouter.post(
  "/:id/payment-plan",
  requirePurchasePay,
  asyncHandler(async (req, res) => {
    const role = (req.user?.role || "").toLowerCase();
    if (!FINANCE_ROLES.includes(role)) return res.status(403).json({ error: "FORBIDDEN" });

    const parsed = paymentPlanSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });

    const order = await prisma.purchaseOrder.findUnique({
      where: { id: req.params.id },
      include: { paymentPlan: true },
    });
    if (!order) return res.status(404).json({ error: "NOT_FOUND" });

    if (!["APROVADO", "EM_PAGAMENTO"].includes(order.status)) {
      return res.status(400).json({ error: "ORDER_NOT_APPROVED" });
    }

    const data = parsed.data;

    // Remover plano existente se houver
    if (order.paymentPlan) {
      await prisma.purchasePaymentInstallment.deleteMany({
        where: { paymentPlanId: order.paymentPlan.id },
      });
      await prisma.purchasePaymentPlan.delete({ where: { id: order.paymentPlan.id } });
    }

    const plan = await prisma.purchasePaymentPlan.create({
      data: {
        purchaseOrderId: order.id,
        totalValue: data.totalValue,
        currency: data.currency,
        notes: data.notes || null,
        installments: {
          create: data.installments.map((inst) => ({
            number: inst.number,
            amount: inst.amount,
            currency: data.currency,
            dueDate: new Date(inst.dueDate),
            notes: inst.notes || null,
          })),
        },
      },
      include: { installments: { orderBy: { number: "asc" } } },
    });

    await prisma.purchaseOrder.update({
      where: { id: order.id },
      data: {
        status: "EM_PAGAMENTO",
        history: {
          create: {
            action: "PLANO_PAGAMENTO_CRIADO",
            fromStatus: order.status,
            toStatus: "EM_PAGAMENTO",
            userId: req.user?.sub || null,
            userName: req.user?.name || null,
          },
        },
      },
    });

    return res.status(201).json({
      ...plan,
      totalValue: String(plan.totalValue),
      installments: plan.installments.map((i) => ({ ...i, amount: String(i.amount) })),
    });
  })
);

// ─── PATCH /purchase-orders/:id/payment-plan/installments/:instId — Marcar pago
purchaseRouter.patch(
  "/:id/payment-plan/installments/:instId",
  requirePurchasePay,
  asyncHandler(async (req, res) => {
    const role = (req.user?.role || "").toLowerCase();
    if (!FINANCE_ROLES.includes(role)) return res.status(403).json({ error: "FORBIDDEN" });

    const inst = await prisma.purchasePaymentInstallment.findUnique({
      where: { id: req.params.instId },
      include: { paymentPlan: true },
    });
    if (!inst) return res.status(404).json({ error: "NOT_FOUND" });
    if (inst.paymentPlan.purchaseOrderId !== req.params.id) {
      return res.status(400).json({ error: "INSTALLMENT_NOT_FROM_ORDER" });
    }

    const { status, paidAt, notes } = req.body;
    const validStatuses = ["PENDENTE", "PAGO", "CANCELADO"];
    if (!validStatuses.includes(status)) {
      return res.status(400).json({ error: "INVALID_STATUS" });
    }

    const updated = await prisma.purchasePaymentInstallment.update({
      where: { id: inst.id },
      data: {
        status,
        paidAt: status === "PAGO" ? (paidAt ? new Date(paidAt) : new Date()) : null,
        notes: notes || inst.notes,
      },
    });

    // Verificar se todas as parcelas estão pagas → marcar pedido como concluído
    const allInstallments = await prisma.purchasePaymentInstallment.findMany({
      where: { paymentPlanId: inst.paymentPlanId },
    });
    const allPaid = allInstallments.every((i) => i.id === inst.id ? status === "PAGO" : i.status === "PAGO");

    if (allPaid) {
      await prisma.purchaseOrder.update({
        where: { id: req.params.id },
        data: {
          status: "CONCLUIDO",
          history: {
            create: {
              action: "CONCLUIDO",
              fromStatus: "EM_PAGAMENTO",
              toStatus: "CONCLUIDO",
              userId: req.user?.sub || null,
              userName: req.user?.name || null,
              notes: "Todas as parcelas pagas",
            },
          },
        },
      });

      await prisma.purchasePaymentPlan.update({
        where: { id: inst.paymentPlanId },
        data: { status: "PAGO" },
      });
    }

    return res.json({ ...updated, amount: String(updated.amount) });
  })
);


// ════════════════════════════════════════════════════════════════════════════
// PEDIDO DE PAGAMENTO — Fase 5
// ════════════════════════════════════════════════════════════════════════════

// ─── GET /purchase-orders/payment-meta — tipos, condições e fundos ───────────
purchaseRouter.get(
  "/payment/meta",
  requirePurchaseView,
  asyncHandler(async (_req, res) => {
    const funds = await prisma.pettyCashFund.findMany({
      select: { id: true, name: true, projectId: true },
      orderBy: { name: "asc" },
      take: 200,
    });
    res.json({
      requestTypes: PT.REQUEST_TYPES.map(([k, label, hasItems]) => ({ k, label, hasItems })),
      paymentTerms: PT.PAYMENT_TERMS,
      paymentModes: [
        { k: "FORN", label: "Transferência ao fornecedor" },
        { k: "FM", label: "Fundo de maneio" },
      ],
      docExceptions: [
        { k: "DSC", label: "Despesa sem comprovativo", help: "Não há documento fiscal para esta linha." },
        { k: "AF", label: "Autofaturação", help: "A empresa emite o documento mais tarde." },
      ],
      funds,
    });
  })
);

// ─── GET /purchase-orders/payment/aging — mapa de vencimentos ────────────────
/**
 * O que a empresa deve, por beneficiário e por antiguidade. Só entram os pedidos
 * aprovados: os que estão por aprovar vão à parte, para não dar a ideia de que já
 * são dívida.
 */
purchaseRouter.get(
  "/payment/aging",
  requirePurchaseView,
  asyncHandler(async (_req, res) => {
    const orders = await prisma.purchaseOrder.findMany({
      where: { deletedAt: null, status: { in: ["APROVADO", "EM_PAGAMENTO", "PENDENTE_APROVACAO"] } },
      include: PURCHASE_ORDER_INCLUDE,
      take: 1000,
    });

    const today = new Date();
    // Os escalões e as chaves são os de `frontend/src/shared/finance/aging.js`
    // (AGING_COLUMNS), para o ecrã reaproveitar o que já tem em vez de haver
    // dois vocabulários de antiguidade.
    const BUCKETS = [
      ["a_vencer", "A vencer", (late) => late <= 0],
      ["d0_30", "0–30 dias", (late) => late > 0 && late <= 30],
      ["d31_60", "31–60 dias", (late) => late > 30 && late <= 60],
      ["d61_90", "61–90 dias", (late) => late > 60 && late <= 90],
      ["d90_mais", "+90 dias", (late) => late > 90],
    ];
    const emptyAging = () => ({ a_vencer: 0, d0_30: 0, d31_60: 0, d61_90: 0, d90_mais: 0 });

    const byBeneficiary = new Map();
    let pendingApproval = { count: 0, value: 0 };
    let noDueDate = { count: 0, value: 0 };

    for (const o of orders) {
      const x = PT.decorateOrder(o, today);
      const outstanding = x.outstanding;
      if (outstanding <= 0.5) continue;

      if (o.status === "PENDENTE_APROVACAO") {
        pendingApproval = { count: pendingApproval.count + 1, value: pendingApproval.value + outstanding };
        continue;
      }

      const name = x.beneficiary || "—";
      const row = byBeneficiary.get(name) || { beneficiary: name, total: 0, orders: 0, ...emptyAging() };
      row.orders += 1;
      row.total += outstanding;

      if (!x.dueDate) {
        noDueDate = { count: noDueDate.count + 1, value: noDueDate.value + outstanding };
      } else {
        // Dias de atraso: positivo quando já venceu, como em aging.js
        const late = Math.floor((today - new Date(x.dueDate)) / 86400000);
        const bucket = BUCKETS.find(([, , test]) => test(late));
        if (bucket) row[bucket[0]] += outstanding;
      }
      byBeneficiary.set(name, row);
    }

    const round2 = (v) => Math.round(v * 100) / 100;
    const KEYS = BUCKETS.map(([k]) => k);
    const rows = [...byBeneficiary.values()]
      .map((r) => {
        const out = { ...r, total: round2(r.total) };
        for (const k of KEYS) out[k] = round2(r[k]);
        return out;
      })
      .sort((a, b) => b.total - a.total);

    res.json({
      buckets: BUCKETS.map(([k, label]) => ({ k, label })),
      rows,
      totals: {
        total: round2(rows.reduce((s, r) => s + r.total, 0)),
        ...Object.fromEntries(KEYS.map((k) => [k, round2(rows.reduce((s, r) => s + r[k], 0))])),
      },
      excluded: {
        pendingApproval: { ...pendingApproval, value: round2(pendingApproval.value) },
        noDueDate: { ...noDueDate, value: round2(noDueDate.value) },
      },
    });
  })
);

// ─── POST /purchase-orders/:id/hold — pôr em pausa / retomar (v635) ──────────
/**
 * Em pausa é diferente de rejeitado: o pedido fica retido sem se perder a
 * aprovação nem o histórico, como no protótipo (v635: retomar só volta a
 * «Por aprovar» se o valor mudou desde a aprovação; o Financeiro pode retomar).
 */
purchaseRouter.post(
  "/:id/hold",
  asyncHandler(async (req, res) => {
    const role = String(req.user?.role || "").toLowerCase();
    if (!APPROVER_ROLES.includes(role) && !FINANCE_ROLES.includes(role)) {
      return res.status(403).json({ error: "FORBIDDEN" });
    }
    const schema = z.object({ onHold: z.boolean(), reason: z.string().trim().max(500).optional().nullable() });
    const parsed = schema.safeParse(req.body || {});
    if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
    const { onHold, reason } = parsed.data;

    const order = await prisma.purchaseOrder.findUnique({
      where: { id: req.params.id },
      include: { items: true, requisition: true, approvals: true },
    });
    if (!order) return res.status(404).json({ error: "NOT_FOUND" });
    if (order.deletedAt) return res.status(409).json({ error: "ELIMINADO" });
    if (onHold && !reason) {
      return res.status(400).json({ error: "FALTA_MOTIVO", message: "Escreva porque é que o pedido fica em pausa." });
    }

    const curTot = Math.round(PT.orderTotals(order).total * 100) / 100;
    const td = order.typeData && typeof order.typeData === "object" ? { ...order.typeData } : {};
    let nextStatus = order.status;
    let histNote = reason || null;

    if (onHold) {
      td.pausa = { tot: curTot, status: order.status, at: new Date().toISOString(), by: req.user?.name || null };
    } else {
      if (!FINANCE_ROLES.includes(role) && role !== "admin") {
        return res.status(403).json({ error: "SO_FINANCEIRO_RETOMA", message: "Só o Financeiro retoma pedidos em pausa." });
      }
      const hadApproval =
        ["APROVADO", "EM_PAGAMENTO", "CONCLUIDO"].includes(order.status) ||
        (order.approvals || []).some((a) => a.decision === "APROVADO");
      const refTot = td.pausa?.tot != null ? Number(td.pausa.tot) : null;
      const changed = refTot !== null && Math.abs(refTot - curTot) > 0.5;
      if (hadApproval && !changed) {
        nextStatus = order.status === "PENDENTE_APROVACAO" ? "APROVADO" : order.status;
        histNote = "Retomada (mantém a aprovação — o valor não mudou)";
      } else {
        nextStatus = "PENDENTE_APROVACAO";
        histNote = changed
          ? `Retomada — volta a aprovação porque o valor mudou (${refTot} → ${curTot})`
          : "Retomada — ainda não tinha sido aprovada";
      }
      delete td.pausa;
    }

    const updated = await prisma.purchaseOrder.update({
      where: { id: req.params.id },
      data: {
        onHold,
        holdReason: onHold ? reason : null,
        status: nextStatus,
        typeData: td,
        history: {
          create: {
            action: onHold ? "EM_PAUSA" : "RETOMADO",
            fromStatus: order.status,
            toStatus: nextStatus,
            userId: req.user?.sub || null,
            userName: req.user?.name || null,
            notes: histNote,
          },
        },
      },
      include: PURCHASE_ORDER_INCLUDE,
    });
    res.json(mapOrder(updated));
  })
);

// ─── POST /purchase-orders/:id/transit — pôr / tirar «Em trânsito» (v607) ────
purchaseRouter.post(
  "/:id/transit",
  requirePurchasePay,
  asyncHandler(async (req, res) => {
    const schema = z.object({
      inTransit: z.boolean(),
      cardId: z.string().optional().nullable(),
      cardLabel: z.string().optional().nullable(),
    });
    const parsed = schema.safeParse(req.body || {});
    if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
    const order = await prisma.purchaseOrder.findUnique({ where: { id: req.params.id } });
    if (!order) return res.status(404).json({ error: "NOT_FOUND" });

    const td = order.typeData && typeof order.typeData === "object" ? { ...order.typeData } : {};
    if (parsed.data.inTransit) {
      td.emTransito = {
        cardId: parsed.data.cardId || null,
        cardLabel: parsed.data.cardLabel || null,
        at: new Date().toISOString(),
        by: req.user?.name || null,
      };
    } else {
      delete td.emTransito;
    }

    const updated = await prisma.purchaseOrder.update({
      where: { id: order.id },
      data: {
        typeData: td,
        history: {
          create: {
            action: parsed.data.inTransit ? "EM_TRANSITO" : "EM_ABERTO",
            fromStatus: order.status,
            toStatus: order.status,
            userId: req.user?.sub || null,
            userName: req.user?.name || null,
            notes: parsed.data.inTransit
              ? `Em trânsito${parsed.data.cardLabel ? ` · ${parsed.data.cardLabel}` : ""}`
              : "Retirado de trânsito",
          },
        },
      },
      include: PURCHASE_ORDER_INCLUDE,
    });
    res.json(mapOrder(updated));
  })
);

// ─── POST /purchase-orders/bulk-proof — um comprovativo para vários pedidos (v592)
purchaseRouter.post(
  "/bulk-proof",
  requirePurchasePay,
  fileUpload.single("comprovativo"),
  asyncHandler(async (req, res) => {
    const file = req.file;
    if (!file) return res.status(400).json({ error: "FALTA_FICHEIRO", message: "Anexe o comprovativo." });
    let ids = [];
    try {
      ids = Array.isArray(req.body?.orderIds)
        ? req.body.orderIds
        : JSON.parse(String(req.body?.orderIds || "[]"));
    } catch {
      ids = String(req.body?.orderIds || "")
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
    }
    ids = [...new Set(ids.map(String).filter(Boolean))];
    if (!ids.length) return res.status(400).json({ error: "SEM_PEDIDOS", message: "Selecione pelo menos um pedido." });

    const ext = (file.originalname || "pdf").split(".").pop() || "pdf";
    const storagePath = `purchase-proformas/bulk/comprovativo-${Date.now()}.${ext}`;
    const url = await uploadToSupabase(storagePath, file.buffer, file.mimetype);
    const original = file.originalname || `comprovativo.${ext}`;
    const fileName = /comprovativo/i.test(original) ? original : `comprovativo-${original}`;

    const repetidos = [];
    const orders = await prisma.purchaseOrder.findMany({
      where: { id: { in: ids }, deletedAt: null },
      include: { requisition: true },
    });
    for (const order of orders) {
      let reqId = order.requisition?.id;
      if (!reqId) {
        const cr = await prisma.purchaseRequisition.create({ data: { purchaseOrderId: order.id } });
        reqId = cr.id;
      }
      const jaTem = await prisma.purchaseAttachment.findMany({ where: { purchaseRequisitionId: reqId }, select: { fileName: true, size: true } });
      if (anexoRepetido(jaTem, { fileName, size: file.size })) {
        repetidos.push(order.number);
        continue;
      }
      await prisma.purchaseAttachment.create({
        data: {
          purchaseRequisitionId: reqId,
          fileName,
          mimeType: file.mimetype,
          size: file.size,
          url,
          uploadedById: req.user?.sub || null,
          uploadedByName: req.user?.name || null,
        },
      });
      await prisma.purchaseHistoryLog.create({
        data: {
          purchaseOrderId: order.id,
          action: "COMPROVATIVO_ANEXADO",
          fromStatus: order.status,
          toStatus: order.status,
          userId: req.user?.sub || null,
          userName: req.user?.name || null,
          notes: `Comprovativo anexado em lote (${orders.map((o) => o.number).join(", ")})`,
        },
      });
    }
    res.json({ ok: true, count: orders.length - repetidos.length, url, repetidos });
  })
);

// ─── GET /purchase-orders/:id/invoice-check?num= — protótipo v723(3)
// Só avisa: a mesma fatura do mesmo fornecedor já está anexada noutro pedido?
// Compara o número sem espaços, barras nem traços («FT 2026/104» = «FT2026-104»).
purchaseRouter.get(
  "/:id/invoice-check",
  requirePurchaseView,
  asyncHandler(async (req, res) => {
    const soAlnum = (s) => String(s || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
    const num = soAlnum(req.query.num);
    if (num.length < 2) return res.json({ items: [] });
    const order = await prisma.purchaseOrder.findUnique({
      where: { id: req.params.id },
      select: { id: true, supplierId: true, supplierName: true },
    });
    if (!order) return res.status(404).json({ error: "NOT_FOUND" });
    const forn = [];
    if (order.supplierId) forn.push({ supplierId: order.supplierId });
    if (order.supplierName) forn.push({ supplierName: { equals: order.supplierName, mode: "insensitive" } });
    if (!forn.length) return res.json({ items: [] });
    const outros = await prisma.purchaseOrder.findMany({
      where: { deletedAt: null, id: { not: order.id }, OR: forn },
      select: { id: true, number: true, status: true, supplierName: true, typeData: true },
      orderBy: { createdAt: "desc" },
      take: 2000,
    });
    const items = [];
    for (const o of outros) {
      const fats = Array.isArray(o.typeData?.faturas) ? o.typeData.faturas : [];
      const f = fats.find((x) => soAlnum(x?.num) === num);
      if (f) items.push({ id: o.id, number: o.number, status: o.status, num: f.num, tipo: f.tipo || "FT", data: f.data || null });
    }
    res.json({ items });
  })
);

// ─── POST /purchase-orders/:id/doc/:kind — carregar proforma / fatura / comprovativo
purchaseRouter.post(
  "/:id/doc/:kind",
  requirePurchaseEdit,
  fileUpload.single("file"),
  asyncHandler(async (req, res) => {
    const kind = String(req.params.kind || "").toLowerCase();
    if (!["proforma", "fatura", "comprovativo"].includes(kind)) {
      return res.status(400).json({ error: "TIPO_INVALIDO" });
    }
    const file = req.file;
    if (!file) return res.status(400).json({ error: "FALTA_FICHEIRO", message: "Escolha o ficheiro." });

    const order = await prisma.purchaseOrder.findUnique({
      where: { id: req.params.id },
      include: { requisition: true },
    });
    if (!order) return res.status(404).json({ error: "NOT_FOUND" });

    let reqId = order.requisition?.id;
    if (!reqId) {
      const cr = await prisma.purchaseRequisition.create({ data: { purchaseOrderId: order.id } });
      reqId = cr.id;
    }
    const att = await savePurchaseDoc(order.id, reqId, file, kind, req.user);
    if (att.repetido) {
      return res.status(409).json({
        error: "ANEXO_REPETIDO",
        message: `Este ficheiro já está anexado a ${order.number} («${att.fileName}», ${new Date(att.createdAt).toLocaleDateString("pt-PT")}).`,
      });
    }

    const td = order.typeData && typeof order.typeData === "object" ? { ...order.typeData } : {};
    if (kind === "fatura" && (req.body?.docNumber || req.body?.docType)) {
      const fats = Array.isArray(td.faturas) ? [...td.faturas] : [];
      fats.push({
        attId: att.id,
        num: String(req.body.docNumber || "").trim(),
        tipo: String(req.body.docType || "FT").trim(),
        data: req.body.docDate || new Date().toISOString().slice(0, 10),
        url: att.url,
        nome: att.fileName,
      });
      td.faturas = fats;
    }

    const updated = await prisma.purchaseOrder.update({
      where: { id: order.id },
      data: {
        typeData: td,
        history: {
          create: {
            action: "DOCUMENTO_ANEXADO",
            fromStatus: order.status,
            toStatus: order.status,
            userId: req.user?.sub || null,
            userName: req.user?.name || null,
            notes: `${kind.toUpperCase()} anexado: ${att.fileName}`,
          },
        },
      },
      include: PURCHASE_ORDER_INCLUDE,
    });
    res.json(mapOrder(updated));
  })
);

// ─── DELETE /purchase-orders/:id/attachments/:attId — retirar anexo errado (v634)
purchaseRouter.delete(
  "/:id/attachments/:attId",
  requirePurchasePay,
  asyncHandler(async (req, res) => {
    const order = await prisma.purchaseOrder.findUnique({
      where: { id: req.params.id },
      include: { requisition: { include: { attachments: true } } },
    });
    if (!order) return res.status(404).json({ error: "NOT_FOUND" });
    const att = (order.requisition?.attachments || []).find((a) => a.id === req.params.attId);
    if (!att) return res.status(404).json({ error: "ATTACHMENT_NOT_FOUND" });

    await prisma.purchaseAttachment.delete({ where: { id: att.id } });
    const td = order.typeData && typeof order.typeData === "object" ? { ...order.typeData } : {};
    if (Array.isArray(td.faturas)) td.faturas = td.faturas.filter((f) => f.attId !== att.id);

    const updated = await prisma.purchaseOrder.update({
      where: { id: order.id },
      data: {
        typeData: td,
        history: {
          create: {
            action: "ANEXO_RETIRADO",
            fromStatus: order.status,
            toStatus: order.status,
            userId: req.user?.sub || null,
            userName: req.user?.name || null,
            notes: `Anexo retirado: ${att.fileName}`,
          },
        },
      },
      include: PURCHASE_ORDER_INCLUDE,
    });
    res.json(mapOrder(updated));
  })
);

// ─── PATCH /purchase-orders/:id/payments/:instId — editar pagamento registado (v632)
purchaseRouter.patch(
  "/:id/payments/:instId",
  requirePurchasePay,
  fileUpload.single("comprovativo"),
  asyncHandler(async (req, res) => {
    const order = await prisma.purchaseOrder.findUnique({
      where: { id: req.params.id },
      include: { requisition: true, paymentPlan: { include: { installments: true } }, items: true },
    });
    if (!order) return res.status(404).json({ error: "NOT_FOUND" });
    const inst = (order.paymentPlan?.installments || []).find((i) => i.id === req.params.instId);
    if (!inst) return res.status(404).json({ error: "INSTALLMENT_NOT_FOUND" });

    const amount = req.body?.amount != null ? Number(req.body.amount) : Number(inst.amount);
    const dateStr = req.body?.paidAt ? String(req.body.paidAt).slice(0, 10) : inst.paidAt ? inst.paidAt.toISOString().slice(0, 10) : new Date().toISOString().slice(0, 10);
    const cardLabel = req.body?.cardLabel !== undefined ? String(req.body.cardLabel || "").trim() : null;
    const reference = req.body?.reference !== undefined ? String(req.body.reference || "").trim() : null;
    if (!(amount > 0)) return res.status(400).json({ error: "INVALID_AMOUNT", message: "Indique um valor maior que zero." });

    // a ligação ao banco («Já registado · Movimento bancário <id>») nunca se perde ao editar
    const ligacao = (String(inst.notes || "").match(/(?:Já registado · )?Movimento bancário \S+/) || [])[0] || "";
    const notesParts = [cardLabel, reference].filter(Boolean);
    const nextNotes = notesParts.length ? [...notesParts, ligacao].filter(Boolean).join(" · ") : inst.notes;
    const movLigado = (ligacao.match(/Movimento bancário (\S+)/) || [])[1] || null;

    await prisma.purchasePaymentInstallment.update({
      where: { id: inst.id },
      data: {
        amount,
        paidAt: new Date(`${dateStr}T12:00:00Z`),
        notes: nextNotes,
      },
    });

    if (req.file) {
      let reqId = order.requisition?.id;
      if (!reqId) {
        const cr = await prisma.purchaseRequisition.create({ data: { purchaseOrderId: order.id } });
        reqId = cr.id;
      }
      const novo = await savePurchaseDoc(order.id, reqId, req.file, "comprovativo", req.user);
      // v727: o comprovativo deste pagamento substitui-se no próprio pedido e passa para o banco
      // (o movimento ligado) e para os outros pedidos pagos pela mesma transferência.
      if (movLigado && novo?.url) {
        const m = await prisma.bankMovement.findUnique({ where: { id: movLigado }, select: { id: true, attachments: true, purchaseOrderId: true } });
        if (m) {
          const antigos = CPM.anexosDe(m).filter((a) => a.pedidoId === order.id && a.url !== novo.url);
          if (antigos.length) {
            // os ficheiros antigos deste pagamento saem do pedido (o novo fica no lugar deles)
            await prisma.purchaseAttachment.deleteMany({ where: { purchaseRequisitionId: reqId, url: { in: antigos.map((a) => a.url) } } });
          }
          const fica = CPM.anexosDe(m).filter((a) => !(a.pedidoId === order.id && a.url !== novo.url));
          const lista = CPM.juntarAnexo(fica, { url: novo.url, nome: novo.fileName || "comprovativo", tipo: CPM.TIPO_PAG, tam: novo.size || null, por: req.user?.name || null, em: new Date().toISOString(), pedidoId: order.id });
          await prisma.bankMovement.update({ where: { id: m.id }, data: { attachments: lista } });
          await HC.registar(prisma, m.id, { a: "Comprovativo anexado", t: `Comprovativo substituído no pedido ${order.number}`, por: HC.quem(req) });
          // os outros pedidos da mesma transferência (repartição) recebem o mesmo comprovativo
          const rep = (await loadConcReparticoes())[m.id];
          const outros = [...new Set([m.purchaseOrderId, ...Object.keys(rep?.aloc || {})].filter((id) => id && id !== order.id))];
          for (const oid of outros) {
            const o2 = await prisma.purchaseOrder.findUnique({ where: { id: oid }, select: { id: true, number: true, status: true, requisition: { select: { id: true } } } });
            if (!o2) continue;
            const r2 = o2.requisition?.id || (await prisma.purchaseRequisition.create({ data: { purchaseOrderId: o2.id } })).id;
            // o comprovativo antigo da mesma transferência (mesmo ficheiro, carregado para cada pedido) sai também
            const antigosAqui = await prisma.purchaseAttachment.findMany({ where: { purchaseRequisitionId: r2 }, select: { id: true, fileName: true, size: true } });
            const velhos = antigosAqui.filter((x) => antigos.some((a) => a.nome === x.fileName && (!a.tam || a.tam === x.size)));
            if (velhos.length) await prisma.purchaseAttachment.deleteMany({ where: { id: { in: velhos.map((x) => x.id) } } });
            const ja = await prisma.purchaseAttachment.findFirst({ where: { purchaseRequisitionId: r2, url: novo.url } });
            if (ja) continue;
            await prisma.purchaseAttachment.create({ data: { purchaseRequisitionId: r2, fileName: novo.fileName, mimeType: novo.mimeType, size: novo.size, url: novo.url, uploadedById: req.user?.sub || null, uploadedByName: req.user?.name || null } });
            await prisma.purchaseHistoryLog.create({ data: { purchaseOrderId: o2.id, action: "COMPROVATIVO_ANEXADO", fromStatus: o2.status, toStatus: o2.status, userId: req.user?.sub || null, userName: req.user?.name || null, notes: `Comprovativo da transferência substituído no pedido ${order.number}` } });
          }
        }
      }
    }

    const refreshedPlan = await prisma.purchasePaymentPlan.findUnique({
      where: { id: order.paymentPlan.id },
      include: { installments: true },
    });
    const totalOrder = PT.orderTotals(order).total;
    const paidSum = PT.paidAmount({ paymentPlan: refreshedPlan });
    const allPaid = totalOrder > 0 && paidSum >= totalOrder - 0.5;

    await prisma.purchaseOrder.update({
      where: { id: order.id },
      data: {
        status: allPaid ? "CONCLUIDO" : "EM_PAGAMENTO",
        history: {
          create: {
            action: "PAGAMENTO_EDITADO",
            fromStatus: order.status,
            toStatus: allPaid ? "CONCLUIDO" : "EM_PAGAMENTO",
            userId: req.user?.sub || null,
            userName: req.user?.name || null,
            notes: `Pagamento editado: ${amount} em ${dateStr}${nextNotes ? ` (${nextNotes})` : ""}`,
          },
        },
      },
    });

    const fresh = await prisma.purchaseOrder.findUnique({ where: { id: order.id }, include: PURCHASE_ORDER_INCLUDE });
    res.json(mapOrder(fresh));
  })
);

// ─── POST /purchase-orders/:id/payment-plan/split — prestações iguais ────────
purchaseRouter.post(
  "/:id/payment-plan/split",
  requirePurchasePay,
  asyncHandler(async (req, res) => {
    const schema = z.object({
      count: z.number().int().min(2).max(24),
      firstDate: z.string().optional().nullable(),
      stepDays: z.number().int().min(1).max(365).optional(),
    });
    const parsed = schema.safeParse(req.body || {});
    if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });

    const order = await prisma.purchaseOrder.findUnique({
      where: { id: req.params.id },
      include: PURCHASE_ORDER_INCLUDE,
    });
    if (!order) return res.status(404).json({ error: "NOT_FOUND" });
    if (order.deletedAt) return res.status(409).json({ error: "ELIMINADO" });

    const paid = PT.paidAmount(order);
    if (paid > 0) {
      return res.status(409).json({
        error: "JA_TEM_PAGAMENTOS",
        message: "Já houve pagamentos: refaça o plano à mão para não perder o que foi pago.",
      });
    }

    const total = PT.orderTotals(order).total;
    if (!(total > 0)) return res.status(400).json({ error: "SEM_VALOR" });

    const parts = PT.splitInstallments(total, parsed.data.count, parsed.data.firstDate, parsed.data.stepDays || 30);

    await prisma.$transaction(async (tx) => {
      if (order.paymentPlan) {
        await tx.purchasePaymentInstallment.deleteMany({ where: { paymentPlanId: order.paymentPlan.id } });
        await tx.purchasePaymentPlan.update({
          where: { id: order.paymentPlan.id },
          data: {
            totalValue: total,
            status: "PENDENTE",
            installments: {
              create: parts.map((p) => ({
                number: p.number,
                amount: p.amount,
                currency: order.currency || "AOA",
                dueDate: new Date(`${p.dueDate}T00:00:00Z`),
              })),
            },
          },
        });
      } else {
        await tx.purchasePaymentPlan.create({
          data: {
            purchaseOrderId: order.id,
            totalValue: total,
            currency: order.currency || "AOA",
            status: "PENDENTE",
            notes: `Dividido em ${parts.length} prestações iguais`,
            installments: {
              create: parts.map((p) => ({
                number: p.number,
                amount: p.amount,
                currency: order.currency || "AOA",
                dueDate: new Date(`${p.dueDate}T00:00:00Z`),
              })),
            },
          },
        });
      }
      await tx.purchaseOrder.update({
        where: { id: order.id },
        data: { paymentTerm: "PARCIAL", dueDate: new Date(`${parts[0].dueDate}T00:00:00Z`) },
      });
    });

    const fresh = await prisma.purchaseOrder.findUnique({ where: { id: order.id }, include: PURCHASE_ORDER_INCLUDE });
    res.status(201).json(mapOrder(fresh));
  })
);

// ─── PATCH /purchase-orders/:id/items/:itemId/fiscal — fiscalidade da linha ──
purchaseRouter.patch(
  "/:id/items/:itemId/fiscal",
  requirePurchaseEdit,
  asyncHandler(async (req, res) => {
    const schema = z.object({
      vatPercent: z.number().min(0).max(100).optional().nullable(),
      withholdingPercent: z.number().min(0).max(100).optional().nullable(),
      discountPercent: z.number().min(0).max(100).optional().nullable(),
      docException: z.enum(["DSC", "AF"]).optional().nullable(),
    });
    const parsed = schema.safeParse(req.body || {});
    if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });

    const item = await prisma.purchaseOrderItem.findFirst({
      where: { id: req.params.itemId, purchaseOrderId: req.params.id },
    });
    if (!item) return res.status(404).json({ error: "NOT_FOUND" });

    const order = await prisma.purchaseOrder.findUnique({ where: { id: req.params.id } });
    if (order?.deletedAt) return res.status(409).json({ error: "ELIMINADO" });
    if (PT.paidAmount({ paymentPlan: await prisma.purchasePaymentPlan.findUnique({ where: { purchaseOrderId: req.params.id }, include: { installments: true } }) }) > 0) {
      return res.status(409).json({
        error: "JA_TEM_PAGAMENTOS",
        message: "Já houve pagamentos neste pedido: a fiscalidade das linhas não se altera.",
      });
    }

    await prisma.purchaseOrderItem.update({ where: { id: item.id }, data: parsed.data });

    // O valor do pedido acompanha a fiscalidade das linhas
    const fresh = await prisma.purchaseOrder.findUnique({ where: { id: req.params.id }, include: PURCHASE_ORDER_INCLUDE });
    const total = PT.orderTotals(fresh).total;
    const updated = await prisma.purchaseOrder.update({
      where: { id: req.params.id },
      data: { totalValue: total > 0 ? total : null },
      include: PURCHASE_ORDER_INCLUDE,
    });
    res.json(mapOrder(updated));
  })
);

// ─── DELETE /purchase-orders/:id/with-reason — eliminar com motivo ───────────
/**
 * Só o administrador elimina, e sempre com motivo. Não apaga o registo: marca-o
 * como eliminado, para o histórico não desaparecer.
 */
purchaseRouter.post(
  "/:id/delete-with-reason",
  requirePurchaseDelete,
  asyncHandler(async (req, res) => {
    const role = String(req.user?.role || "").toLowerCase();
    if (role !== "admin") {
      return res.status(403).json({
        error: "SO_ADMIN_ELIMINA",
        message: "Só a administração elimina pedidos de pagamento.",
      });
    }
    const schema = z.object({ reason: z.string().trim().min(3).max(500) });
    const parsed = schema.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(400).json({ error: "FALTA_MOTIVO", message: "Escreva o motivo da eliminação." });
    }

    const order = await prisma.purchaseOrder.findUnique({
      where: { id: req.params.id },
      include: { paymentPlan: { include: { installments: true } } },
    });
    if (!order) return res.status(404).json({ error: "NOT_FOUND" });
    if (order.deletedAt) return res.status(409).json({ error: "JA_ELIMINADO" });
    if (PT.paidAmount(order) > 0) {
      return res.status(409).json({
        error: "JA_TEM_PAGAMENTOS",
        message: "Este pedido já tem pagamentos registados: não se elimina.",
      });
    }

    const updated = await prisma.purchaseOrder.update({
      where: { id: req.params.id },
      data: {
        status: "CANCELADO",
        deletedAt: new Date(),
        deletedReason: parsed.data.reason,
        history: {
          create: {
            action: "ELIMINADO",
            fromStatus: order.status,
            toStatus: "CANCELADO",
            userId: req.user?.sub || null,
            userName: req.user?.name || null,
            notes: parsed.data.reason,
          },
        },
      },
      include: PURCHASE_ORDER_INCLUDE,
    });
    res.json(mapOrder(updated));
  })
);

module.exports = { purchaseOrderRoutes: purchaseRouter, generateOrderNumber, notifyOrderForApproval };
