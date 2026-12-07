const express = require("express");
const { z } = require("zod");
const { prisma } = require("../db");
const { authRequired, requireRole, requirePermission, requirePermissionOrLegacyRole } = require("../middlewares/auth");
const { asyncHandler } = require("../utils/http");
const { uploadToSupabase } = require("../utils/storage");
const multer = require("multer");
const { parseBudgetSheet } = require("../utils/budgetImport");
const { parseTaskSheet } = require("../utils/taskImport");
const { getTemplateForProjectType } = require("../utils/projectTemplates");
const { getAccessibleProjectWhere, enforceOwnProjectScope } = require("../services/scopeService");
const { checkUserPermission } = require("../services/permissionResolver");
const {
  softDeleteProject,
  restoreProject,
  permanentDeleteProject,
} = require("../services/projectLifecycleService");
const {
  PROJECT_STATUSES,
  LABEL_FROM_STATUS,
  lifecycleInclude,
  serializeLifecycle,
  applyProjectRegistry,
  buildProjectRegistryState,
  assertContactsExist,
  contactSnapshot,
} = require("../services/projectRegistryService");
const { computeProjectBudgetSummary } = require("../services/projectBudgetSummaryService");
const { INVOICE_CATEGORY_META } = require("../services/invoiceScanService");
const { inferCategoryKeyFromCostCenter } = require("../services/invoiceSupplierMatchService");
const { needLineTotal, needRealizadoUnitPrice } = require("../services/needBudgetService");
const path = require("path");
const fs = require("fs");
function ensureDir(dir) {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}

const MIME_BY_EXT = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".gif": "image/gif",
};

function resolvePhotoDownloadFilename(description, ext) {
  const normalizedExt = ext && ext.startsWith(".") ? ext.toLowerCase() : ".jpg";
  const label = String(description ?? "").trim() || "foto-obra";
  const fullName = `${label}${normalizedExt}`;
  const asciiFallback =
    label
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[\\/:*?"<>|]+/g, "_")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 120) || "foto-obra";
  const asciiName = `${asciiFallback}${normalizedExt}`;
  return { fullName, asciiName };
}

async function loadProjectPhotoAsset(photoPath) {
  const raw = String(photoPath || "").trim();
  if (!raw) {
    const err = new Error("PHOTO_PATH_MISSING");
    err.status = 404;
    throw err;
  }

  if (/^https?:\/\//i.test(raw)) {
    const upstream = await fetch(raw);
    if (!upstream.ok) {
      const err = new Error("PHOTO_FETCH_FAILED");
      err.status = 502;
      throw err;
    }
    let ext = ".jpg";
    try {
      ext = path.extname(new URL(raw).pathname) || ".jpg";
    } catch {
      ext = ".jpg";
    }
    return {
      buffer: Buffer.from(await upstream.arrayBuffer()),
      contentType: upstream.headers.get("content-type") || MIME_BY_EXT[ext.toLowerCase()] || "application/octet-stream",
      ext,
    };
  }

  const rel = raw.replace(/^\/+/, "");
  const candidates = [
    path.join(process.cwd(), rel),
    path.join(process.cwd(), "uploads", rel.replace(/^uploads[/\\]/, "")),
  ];

  const localPath = candidates.find((candidate) => fs.existsSync(candidate));
  if (!localPath) {
    const err = new Error("PHOTO_FILE_NOT_FOUND");
    err.status = 404;
    throw err;
  }

  const ext = path.extname(localPath) || ".jpg";
  return {
    buffer: fs.readFileSync(localPath),
    contentType: MIME_BY_EXT[ext.toLowerCase()] || "application/octet-stream",
    ext,
  };
}

const PROJECT_STATUS_INPUT = [...PROJECT_STATUSES, "Por Iniciar", "Em Execução", "Em Pausa", "Concluído"];
const pauseInputSchema = z.object({
  startDate: z.string().optional(),
  endDate: z.string().optional(),
  inicio: z.string().optional(),
  fim: z.string().optional(),
  reason: z.string().optional().nullable(),
});

const projectRoutes = express.Router();
projectRoutes.use(authRequired);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024 }, // 15MB
});

const fileUpload = multer({ 
  storage: multer.memoryStorage(),
  limits: { fileSize: 20 * 1024 * 1024 } // 20MB limit
});

function safeStorageFileName(name, fallback = "ficheiro") {
  const base = path
    .basename(String(name || ""))
    .replace(/[^\w.\-() ]+/g, "_")
    .replace(/\s+/g, " ")
    .trim();
  return (base || fallback).slice(0, 120);
}

function getScopedClientId(req) {
  const role = (req.user?.role || "").toLowerCase();
  if (role !== "cliente") return null;
  return req.user.clientId || null;
}

async function ensureClientExists(clientId) {
  if (!clientId) return;
  const client = await prisma.client.findUnique({
    where: { id: clientId },
    select: { id: true },
  });
  if (!client) {
    const err = new Error("CLIENT_NOT_FOUND");
    err.status = 404;
    throw err;
  }
}

async function ensureProjectReadable(req, projectId) {
  const condition = getAccessibleProjectWhere(req);
  const where = condition
    ? { AND: [{ id: String(projectId) }, condition] }
    : { id: String(projectId) };

  const project = await prisma.project.findFirst({
    where,
    include: {
      client: { select: { id: true, name: true, code: true } },
      ...lifecycleInclude(),
    },
  });

  if (!project) {
    const err = new Error("NOT_FOUND");
    err.status = 404;
    throw err;
  }

  return project;
}

async function requireGalleryDownload(req, res, next) {
  const userId = req.user?.sub;
  const userRole = (req.user?.role || "").toLowerCase();
  if (!userId || !userRole) return res.status(401).json({ error: "UNAUTHORIZED" });
  if (userRole === "admin") return next();

  try {
    for (const mod of ["obras", "portal"]) {
      const { allowed } = await checkUserPermission(userId, userRole, mod, "download_gallery", "POST");
      if (allowed === "true") return next();
      if (allowed === "own") {
        req.permissionScope = "own";
        return next();
      }
    }
    return res.status(403).json({ error: "FORBIDDEN_BY_PERMISSION" });
  } catch (error) {
    console.error("Permission check error:", error);
    return res.status(500).json({ error: "PERMISSION_CHECK_FAILED" });
  }
}

async function generateProjectCode() {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const timestamp = Date.now().toString(36).toUpperCase();
    const entropy = Math.random().toString(36).slice(2, 6).toUpperCase();
    const code = `OBR-${timestamp}-${entropy}`;
    const exists = await prisma.project.findUnique({
      where: { code },
      select: { id: true },
    });
    if (!exists) return code;
  }

  const err = new Error("PROJECT_CODE_GENERATION_FAILED");
  err.status = 500;
  throw err;
}

projectRoutes.get(
  "/",
  requirePermission("obras", "view"),
  asyncHandler(async (req, res) => {
    const search = String(req.query.search || "").trim();
    const status = req.query.status ? String(req.query.status) : "";
    const region = req.query.region ? String(req.query.region) : "";
    const dateFrom = req.query.dateFrom ? new Date(String(req.query.dateFrom)) : null;
    const dateTo = req.query.dateTo ? new Date(String(req.query.dateTo)) : null;
    const sort = String(req.query.sort || "updatedAt_desc");
    const page = Math.max(1, Number(req.query.page || 1));
    const pageSize = Math.min(100, Math.max(1, Number(req.query.pageSize || 10)));

    const whereClauses = [];
    const role = (req.user?.role || "").toLowerCase();
    const scopedClientId = getScopedClientId(req);

    if (role === "cliente") {
      whereClauses.push({
        OR: [
          ...(scopedClientId ? [{ clientId: scopedClientId }] : []),
          { assignedUsers: { some: { id: req.user.sub } } }
        ]
      });
    }
    if (search) {
      whereClauses.push({
        OR: [
          { name: { contains: search, mode: "insensitive" } },
          { code: { contains: search, mode: "insensitive" } },
          { referencia: { contains: search, mode: "insensitive" } },
          { client: { name: { contains: search, mode: "insensitive" } } },
        ],
      });
    }
    if (status) {
      whereClauses.push({ status });
    }
    if (region) {
      whereClauses.push({ region: { contains: region, mode: "insensitive" } });
    }
    if (dateFrom || dateTo) {
      whereClauses.push({
        OR: [
          {
            startDate: {
              ...(dateFrom ? { gte: dateFrom } : {}),
              ...(dateTo ? { lte: dateTo } : {}),
            },
          },
          {
            dueDate: {
              ...(dateFrom ? { gte: dateFrom } : {}),
              ...(dateTo ? { lte: dateTo } : {}),
            },
          },
        ],
      });
    }

    if (req.permissionScope === "own") {
      whereClauses.push({
        assignedUsers: {
          some: { id: req.user.sub }
        }
      });
    }

    const { includeDeleted } = req.query;
    if (includeDeleted !== "true") {
      whereClauses.push({ active: true });
    }

    const where = whereClauses.length ? { AND: whereClauses } : {};

    const orderBy =
      sort === "progress_desc"
        ? { physicalProgressPct: "desc" }
        : sort === "budget_desc"
          ? { budgetTotal: "desc" }
          : sort === "created_asc"
            ? { createdAt: "asc" }
            : sort === "created_desc"
              ? { createdAt: "desc" }
              : { updatedAt: "desc" };

    const [total, items] = await Promise.all([
      prisma.project.count({ where }),
      prisma.project.findMany({
        where,
        orderBy,
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: { client: { select: { id: true, name: true } } },
      }),
    ]);

    return res.json({
      page,
      pageSize,
      total,
      items: items.map((p) => {
        const estado = LABEL_FROM_STATUS[p.status] || p.phaseLabel || null;
        return {
          ...p,
          estado,
          lifecycle: {
            status: p.status,
            estado,
            operationalStartDate: p.startDate || null,
            launchDate: p.launchDate || null,
            plannedEndDate: p.dueDate || null,
            actualEndDate: p.actualEndDate || null,
          },
          budgetTotal: String(p.budgetTotal),
          budgetAllocated: String(p.budgetAllocated),
          budgetConsumed: String(p.budgetConsumed),
          budgetCommitted: String(p.budgetCommitted),
          budgetAvailable: String(p.budgetAvailable),
        };
      }),
    });
  })
);

projectRoutes.post(
  "/",
  requirePermission("obras", "create"),
  asyncHandler(async (req, res) => {
    const body = z
      .object({
        code: z.string().min(3).optional(),
        name: z.string().min(2),
        contact: z.string().optional().nullable(),
        location: z.string().optional().nullable(),
        region: z.string().optional().nullable(),
        status: z.enum(PROJECT_STATUS_INPUT).optional(),
        startDate: z.string().optional().nullable(),
        dueDate: z.string().optional().nullable(),
        launchDate: z.string().optional().nullable(),
        actualEndDate: z.string().optional().nullable(),
        pauses: z.array(pauseInputSchema).optional(),
        contactIds: z.array(z.string()).optional(),
        budgetTotal: z.union([z.number(), z.string()]),
        budgetAllocated: z.union([z.number(), z.string()]).optional(),
        budgetConsumed: z.union([z.number(), z.string()]).optional(),
        budgetCommitted: z.union([z.number(), z.string()]).optional(),
        budgetAvailable: z.union([z.number(), z.string()]).optional(),
        physicalProgressPct: z.number().min(0).max(100).optional(),
        currency: z.string().optional().nullable(),
        phaseLabel: z.string().optional().nullable(),
        clientId: z.string().optional().nullable(),
        projectType: z.string().optional().nullable(),
        empreiteiro: z.string().optional().nullable(),
        subempreiteiro: z.string().optional().nullable(),
        directorObra: z.string().optional().nullable(),
        directorPhoto: z.string().optional().nullable(),
        directorPhone: z.string().optional().nullable(),
        directorEmail: z.string().optional().nullable(),
        referencia: z.string().optional().nullable(),
        lastAccidentDate: z.string().datetime().optional().nullable(),
        activeStaffCount: z.number().int().optional().nullable(),
        technicians: z.any().optional().nullable(),
        safetyHistory: z.any().optional().nullable(),
        maoDeObraIndireta: z.any().optional().nullable(),
        maoDeObraDireta: z.any().optional().nullable(),
        equipamentos: z.any().optional().nullable(),
      })
      .parse(req.body);

    await ensureClientExists(body.clientId || null);
    const budgetTotal = String(body.budgetTotal);
    const budgetAllocated =
      body.budgetAllocated !== undefined ? String(body.budgetAllocated) : budgetTotal;
    const budgetConsumed =
      body.budgetConsumed !== undefined ? String(body.budgetConsumed) : "0";
    const budgetCommitted =
      body.budgetCommitted !== undefined ? String(body.budgetCommitted) : "0";
    const budgetAvailable =
      body.budgetAvailable !== undefined ? String(body.budgetAvailable) : budgetTotal;
    let code = body.code?.trim();
    if (code) {
      const existing = await prisma.project.findUnique({
        where: { code },
        select: { id: true },
      });
      if (existing) {
        return res.status(400).json({ error: "PROJECT_CODE_ALREADY_EXISTS" });
      }
    } else {
      code = await generateProjectCode();
    }

    const registry = buildProjectRegistryState({
      status: body.status,
      phaseLabel: body.phaseLabel,
      startDate: body.startDate,
      dueDate: body.dueDate,
      launchDate: body.launchDate,
      actualEndDate: body.actualEndDate,
      pauses: body.pauses,
      contactIds: body.contactIds,
      maoDeObraIndireta: body.maoDeObraIndireta,
    }, null);
    const contacts = await assertContactsExist(prisma, body.contactIds);
    const fromContacts = body.contactIds !== undefined ? contactSnapshot(contacts) : null;
    const progressTemplates = body.projectType ? getTemplateForProjectType(body.projectType) : [];

    const created = await prisma.$transaction(async (tx) => {
      const p = await tx.project.create({
        data: {
          code,
          name: body.name,
          contact: fromContacts ? fromContacts.contact : (body.contact || null),
          location: body.location || null,
          region: body.region || null,
          ...registry.projectData,
          budgetTotal,
          budgetAllocated,
          budgetConsumed,
          budgetCommitted,
          budgetAvailable,
          physicalProgressPct: body.physicalProgressPct ?? 0,
          currency: body.currency || "AOA",
          clientId: body.clientId || null,
          projectType: body.projectType || null,
          empreiteiro: body.empreiteiro || null,
          subempreiteiro: body.subempreiteiro || null,
          directorObra: fromContacts ? fromContacts.directorObra : (body.directorObra || null),
          directorPhoto: body.directorPhoto || null,
          directorPhone: fromContacts ? fromContacts.directorPhone : (body.directorPhone || null),
          directorEmail: fromContacts ? fromContacts.directorEmail : (body.directorEmail || null),
          referencia: body.referencia || null,
          lastAccidentDate: body.lastAccidentDate ? new Date(body.lastAccidentDate) : null,
          activeStaffCount: body.activeStaffCount ?? 0,
          technicians: fromContacts ? fromContacts.technicians : (body.technicians || []),
          safetyHistory: body.safetyHistory || null,
          maoDeObraDireta: body.maoDeObraDireta || null,
          equipamentos: body.equipamentos || null,
          warehouses: {
            create: {
              name: `Estaleiro: ${body.name}`,
              type: "SITE",
              visibleToClient: true,
            },
          },
          pauses: registry.pauses?.length
            ? { create: registry.pauses }
            : undefined,
          projectContacts: contacts.length
            ? { create: contacts.map((contact) => ({ contactId: contact.id })) }
            : undefined,
          progressTasks: progressTemplates.length
            ? {
              create: progressTemplates.map((t) => ({
                itemGroup: body.projectType,
                order: t.order,
                description: t.description,
                expectedQty: t.expectedQty,
                unit: t.unit,
                executedQty: 0,
              })),
            }
            : undefined,
        },
        select: { id: true, name: true },
      });

      return p;
    }, { maxWait: 10_000, timeout: 20_000 });

    return res.status(201).json({ id: created.id });
  })
);

projectRoutes.get(
  "/:id/budget-summary",
  requirePermission("obras", "view"),
  enforceOwnProjectScope("id"),
  asyncHandler(async (req, res) => {
    const projectId = String(req.params.id);
    await ensureProjectReadable(req, projectId);
    const summary = await computeProjectBudgetSummary(projectId);
    return res.json(summary);
  })
);

projectRoutes.get(
  "/:id",
  requirePermissionOrLegacyRole("obras", "view", ["cliente"]),
  enforceOwnProjectScope("id"),
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    const project = await ensureProjectReadable(req, id);

    // Aggregate Budget by Category
    const budgetAgg = await prisma.projectBudgetLine.groupBy({
      by: ["category"],
      where: { projectId: id },
      _sum: { total: true },
    });

    // Aggregate Transactions by Category
    const transAgg = await prisma.projectTransaction.groupBy({
      by: ["category"],
      where: { projectId: id },
      _sum: { amount: true, realizedAmount: true },
    });

    // Build CBS Summary Map
    const cbsSummary = {};

    // Initialize with all categories from the enum to ensure they exist
    // and include legacy categories if they exist in the DB
    const allExpectedCategories = [
      "MATERIAIS_INSUMOS", "SERVICOS_MAO_DE_OBRA", "GASTOS_PESSOAL",
      "DESPESAS_OPERACIONAIS", "INVESTIMENTOS", "DEPRECIACAO",
      "OUTRAS_DESPESAS", "DEDUCOES", "IMPOSTOS",
      "MATERIALS", "EQUIPMENT", "LABOR", "OTHER"
    ];

    allExpectedCategories.forEach(cat => {
      cbsSummary[cat] = { budgeted: 0, realized: 0 };
    });

    budgetAgg.forEach(b => {
      if (b.category) {
        if (!cbsSummary[b.category]) cbsSummary[b.category] = { budgeted: 0, realized: 0 };
        cbsSummary[b.category].budgeted = Number(b._sum?.total || 0);
      }
    });

    transAgg.forEach(t => {
      if (t.category) {
        if (!cbsSummary[t.category]) cbsSummary[t.category] = { budgeted: 0, realized: 0 };
        // Use realizedAmount if available, otherwise amount
        const amount = Number(t._sum?.realizedAmount || t._sum?.amount || 0);
        cbsSummary[t.category].realized = amount;
      }
    });

    // Integrar Centros de Custo + Orçamento Geral (WorkNeed) + Pagamentos de Custo (CostPayment) por categoria
    const [costCenters, workNeeds, costPayments] = await Promise.all([
      prisma.costCenter.findMany({ where: { projectId: id } }),
      prisma.workNeed.findMany({
        where: { projectId: id, status: { not: "REJECTED" } },
        include: { _count: { select: { quotes: true } } },
      }),
      prisma.costPayment.findMany({
        where: { projectId: id, status: { not: "CANCELADO" } },
      }),
    ]);

    const ccById = new Map(costCenters.map((cc) => [cc.id, cc]));
    const ccNeedsPrevisto = new Map();
    const ccNeedsRealizado = new Map();
    let totalCostBudgetPrevisto = 0;
    let totalCostBudgetRealizado = 0;

    for (const need of workNeeds) {
      const prev = needLineTotal(need, "previsto");
      const real =
        needRealizadoUnitPrice(need) != null ? needLineTotal(need, "realizado") : 0;
      ccNeedsPrevisto.set(need.costCenterId, (ccNeedsPrevisto.get(need.costCenterId) || 0) + prev);
      ccNeedsRealizado.set(need.costCenterId, (ccNeedsRealizado.get(need.costCenterId) || 0) + real);
    }

    const cbsCostCenterBudgeted = {};
    const cbsCostCenterRealized = {};

    for (const cc of costCenters) {
      const catKey = inferCategoryKeyFromCostCenter(cc);
      const cbsCat =
        INVOICE_CATEGORY_META[catKey]?.cbsCategory || "DESPESAS_OPERACIONAIS";
      const ccManualBudget = Number(cc.budget || 0);
      const ccPrevistoItems = ccNeedsPrevisto.get(cc.id) || 0;
      const effectiveBudget = Math.max(ccManualBudget, ccPrevistoItems);
      const effectiveRealized = ccNeedsRealizado.get(cc.id) || 0;

      cbsCostCenterBudgeted[cbsCat] = (cbsCostCenterBudgeted[cbsCat] || 0) + effectiveBudget;
      cbsCostCenterRealized[cbsCat] = (cbsCostCenterRealized[cbsCat] || 0) + effectiveRealized;
      totalCostBudgetPrevisto += effectiveBudget;
      totalCostBudgetRealizado += effectiveRealized;
    }

    let totalCostPaid = 0;
    let totalCostCommitted = 0;
    const cbsCostPaid = {};
    for (const cp of costPayments) {
      const cc = ccById.get(cp.costCenterId);
      const catKey = inferCategoryKeyFromCostCenter(cc);
      const cbsCat =
        INVOICE_CATEGORY_META[catKey]?.cbsCategory || "DESPESAS_OPERACIONAIS";
      const paidVal = Number(cp.paidAmount || 0);
      if (cp.status === "CONFIRMADO") {
        totalCostPaid += paidVal;
        cbsCostPaid[cbsCat] = (cbsCostPaid[cbsCat] || 0) + paidVal;
      } else if (cp.status === "PENDENTE") {
        totalCostCommitted += paidVal;
      }
    }

    for (const [cbsCat, amount] of Object.entries(cbsCostCenterBudgeted)) {
      if (!cbsSummary[cbsCat]) cbsSummary[cbsCat] = { budgeted: 0, realized: 0 };
      if (amount > cbsSummary[cbsCat].budgeted) {
        cbsSummary[cbsCat].budgeted = Math.round((amount + Number.EPSILON) * 100) / 100;
      }
    }
    for (const [cbsCat, amount] of Object.entries(cbsCostCenterRealized)) {
      if (!cbsSummary[cbsCat]) cbsSummary[cbsCat] = { budgeted: 0, realized: 0 };
      const paidInCat = cbsCostPaid[cbsCat] || 0;
      const effectiveCatRealized = Math.max(amount, paidInCat);
      if (effectiveCatRealized > cbsSummary[cbsCat].realized) {
        cbsSummary[cbsCat].realized = Math.round((effectiveCatRealized + Number.EPSILON) * 100) / 100;
      }
    }

    // Aggregate Payments (confirmed)
    const paymentAgg = await prisma.projectPayment.aggregate({
      where: { projectId: id, status: "CONFIRMADO" },
      _sum: { valor: true },
    });
    const totalPago = Number(paymentAgg._sum?.valor || 0);
    const budgetTotalNum = Number(project.budgetTotal || 0);
    const divida = Math.max(0, budgetTotalNum - totalPago);
    const percentualPago = budgetTotalNum > 0
      ? Math.min(100, Math.round((totalPago / budgetTotalNum) * 100))
      : 0;

    return res.json({
      project: {
        ...project,
        ...serializeLifecycle(project),
        budgetTotal: String(project.budgetTotal || 0),
        budgetAllocated: String(project.budgetAllocated || 0),
        budgetConsumed: String(project.budgetConsumed || 0),
        budgetCommitted: String(project.budgetCommitted || 0),
        budgetAvailable: String(project.budgetAvailable || 0),
        cbsSummary,
        costBudgetSummary: {
          totalPrevisto: Math.round((totalCostBudgetPrevisto + Number.EPSILON) * 100) / 100,
          totalRealizado: Math.round((totalCostBudgetRealizado + Number.EPSILON) * 100) / 100,
          totalPaid: Math.round((totalCostPaid + Number.EPSILON) * 100) / 100,
          totalCommitted: Math.round((totalCostCommitted + Number.EPSILON) * 100) / 100,
          costCenterCount: costCenters.length,
          needCount: workNeeds.length,
        },
        totalPago,
        divida,
        percentualPago,
      },
    });
  })
);

projectRoutes.patch(
  "/:id",
  requirePermission("obras", "edit"),
  enforceOwnProjectScope("id"),
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    await ensureProjectReadable(req, id);
    const body = z
      .object({
        name: z.string().min(2).optional(),
        contact: z.string().optional().nullable(),
        location: z.string().optional().nullable(),
        region: z.string().optional().nullable(),
        status: z.enum(PROJECT_STATUS_INPUT).optional(),
        startDate: z.string().optional().nullable(),
        dueDate: z.string().optional().nullable(),
        launchDate: z.string().optional().nullable(),
        actualEndDate: z.string().optional().nullable(),
        pauses: z.array(pauseInputSchema).optional(),
        contactIds: z.array(z.string()).optional(),
        budgetTotal: z.union([z.number(), z.string()]).optional(),
        budgetAllocated: z.union([z.number(), z.string()]).optional(),
        budgetConsumed: z.union([z.number(), z.string()]).optional(),
        budgetCommitted: z.union([z.number(), z.string()]).optional(),
        budgetAvailable: z.union([z.number(), z.string()]).optional(),
        physicalProgressPct: z.number().min(0).max(100).optional(),
        currency: z.string().optional().nullable(),
        phaseLabel: z.string().optional().nullable(),
        clientId: z.string().optional().nullable(),
        projectType: z.string().optional().nullable(),
        empreiteiro: z.string().optional().nullable(),
        subempreiteiro: z.string().optional().nullable(),
        directorObra: z.string().optional().nullable(),
        directorPhoto: z.string().optional().nullable(),
        directorPhone: z.string().optional().nullable(),
        directorEmail: z.string().optional().nullable(),
        referencia: z.string().optional().nullable(),
        lastAccidentDate: z.string().datetime().optional().nullable(),
        activeStaffCount: z.number().int().optional().nullable(),
        technicians: z.any().optional().nullable(),
        safetyHistory: z.any().optional().nullable(),
        maoDeObraIndireta: z.any().optional().nullable(),
        maoDeObraDireta: z.any().optional().nullable(),
        equipamentos: z.any().optional().nullable(),
      })
      .parse(req.body);

    await ensureClientExists(body.clientId || null);

    let extraFields = {};
    if (body.budgetTotal !== undefined) {
      // Auto-recalculate budgetAvailable whenever budgetTotal changes
      const current = await prisma.project.findUnique({
        where: { id },
        select: { budgetConsumed: true, budgetCommitted: true },
      });
      const consumed = Number(current?.budgetConsumed || 0);
      const committed = Number(current?.budgetCommitted || 0);
      const newTotal = Number(body.budgetTotal);
      extraFields = { budgetAvailable: String(newTotal - consumed - committed) };
    }

    const updated = await prisma.project.update({
      where: { id },
      data: {
        ...(body.name ? { name: body.name } : {}),
        ...(body.contact !== undefined ? { contact: body.contact } : {}),
        ...(body.location !== undefined ? { location: body.location } : {}),
        ...(body.region !== undefined ? { region: body.region } : {}),
        ...(body.status ? { status: body.status } : {}),
        ...(body.startDate !== undefined
          ? { startDate: body.startDate ? new Date(body.startDate) : null }
          : {}),
        ...(body.dueDate !== undefined
          ? { dueDate: body.dueDate ? new Date(body.dueDate) : null }
          : {}),
        ...(body.budgetTotal !== undefined ? { budgetTotal: String(body.budgetTotal) } : {}),
        ...(body.budgetAllocated !== undefined
          ? { budgetAllocated: String(body.budgetAllocated) }
          : {}),
        ...(body.budgetConsumed !== undefined ? { budgetConsumed: String(body.budgetConsumed) } : {}),
        ...(body.budgetCommitted !== undefined
          ? { budgetCommitted: String(body.budgetCommitted) }
          : {}),
        // If caller explicitly passed budgetAvailable, use that; otherwise auto-calc from budgetTotal change
        ...(body.budgetAvailable !== undefined
          ? { budgetAvailable: String(body.budgetAvailable) }
          : extraFields),
        ...(body.physicalProgressPct !== undefined
          ? { physicalProgressPct: body.physicalProgressPct }
          : {}),
        ...(body.currency !== undefined ? { currency: body.currency } : {}),
        ...(body.phaseLabel !== undefined ? { phaseLabel: body.phaseLabel } : {}),
        ...(body.clientId !== undefined
          ? { client: body.clientId ? { connect: { id: body.clientId } } : { disconnect: true } }
          : {}),
        ...(body.projectType !== undefined ? { projectType: body.projectType } : {}),
        ...(body.empreiteiro !== undefined ? { empreiteiro: body.empreiteiro } : {}),
        ...(body.subempreiteiro !== undefined ? { subempreiteiro: body.subempreiteiro } : {}),
        ...(body.directorObra !== undefined ? { directorObra: body.directorObra } : {}),
        ...(body.directorPhoto !== undefined ? { directorPhoto: body.directorPhoto } : {}),
        ...(body.directorPhone !== undefined ? { directorPhone: body.directorPhone } : {}),
        ...(body.directorEmail !== undefined ? { directorEmail: body.directorEmail } : {}),
        ...(body.referencia !== undefined ? { referencia: body.referencia } : {}),
        ...(body.lastAccidentDate !== undefined
          ? { lastAccidentDate: body.lastAccidentDate ? new Date(body.lastAccidentDate) : null }
          : {}),
        ...(body.activeStaffCount !== undefined ? { activeStaffCount: body.activeStaffCount } : {}),
        ...(body.technicians !== undefined ? { technicians: body.technicians } : {}),
        ...(body.safetyHistory !== undefined ? { safetyHistory: body.safetyHistory } : {}),
        ...(body.maoDeObraIndireta !== undefined ? { maoDeObraIndireta: body.maoDeObraIndireta } : {}),
        ...(body.maoDeObraDireta !== undefined ? { maoDeObraDireta: body.maoDeObraDireta } : {}),
        ...(body.equipamentos !== undefined ? { equipamentos: body.equipamentos } : {}),
      },
      select: { id: true },
    });

    const hasRegistry =
      body.status !== undefined
      || body.phaseLabel !== undefined
      || body.startDate !== undefined
      || body.dueDate !== undefined
      || body.launchDate !== undefined
      || body.actualEndDate !== undefined
      || body.pauses !== undefined
      || body.contactIds !== undefined
      || body.maoDeObraIndireta !== undefined;

    if (hasRegistry) {
      const current = await prisma.project.findUnique({
        where: { id },
        include: lifecycleInclude(),
      });
      await prisma.$transaction(async (tx) => {
        await applyProjectRegistry(tx, id, {
          status: body.status,
          phaseLabel: body.phaseLabel,
          startDate: body.startDate,
          dueDate: body.dueDate,
          launchDate: body.launchDate,
          actualEndDate: body.actualEndDate,
          pauses: body.pauses,
          contactIds: body.contactIds,
          maoDeObraIndireta: body.maoDeObraIndireta,
        }, current);
      }, { maxWait: 10_000, timeout: 20_000 });
    }

    if (body.projectType) {
      const existingTasks = await prisma.projectProgressTask.count({ where: { projectId: id } });
      if (existingTasks === 0) {
        const templates = getTemplateForProjectType(body.projectType);
        if (templates.length > 0) {
          await prisma.projectProgressTask.createMany({
            data: templates.map(t => ({
              projectId: id,
              itemGroup: body.projectType,
              order: t.order,
              description: t.description,
              expectedQty: t.expectedQty,
              executedQty: 0,
              unit: t.unit
            }))
          });
        }
      }
    }

    return res.json({ id: updated.id });
  })
);

projectRoutes.post(
  "/:id/director-photo",
  requireRole(["admin", "operador"]),
  fileUpload.single("photo"),
  asyncHandler(async (req, res) => {
    const { id } = req.params;
    await ensureProjectReadable(req, id);
    if (!req.file) return res.status(400).json({ error: "NO_FILE_UPLOADED" });

    const extension = path.extname(req.file.originalname).toLowerCase();
    const storagePath = `projects/${id}/director-${Date.now()}${extension}`;

    const publicUrl = await uploadToSupabase(storagePath, req.file.buffer, req.file.mimetype);

    const updated = await prisma.project.update({
      where: { id },
      data: { directorPhoto: publicUrl },
      select: { directorPhoto: true }
    });

    return res.json({ photo: updated.directorPhoto });
  })
);

projectRoutes.post(
  "/:id/technician-photo",
  requireRole(["admin", "operador"]),
  fileUpload.single("photo"),
  asyncHandler(async (req, res) => {
    const { id } = req.params;
    await ensureProjectReadable(req, id);
    if (!req.file) return res.status(400).json({ error: "NO_FILE_UPLOADED" });

    const extension = path.extname(req.file.originalname).toLowerCase();
    const storagePath = `projects/${id}/technician-${Date.now()}${extension}`;

    const publicUrl = await uploadToSupabase(storagePath, req.file.buffer, req.file.mimetype);

    return res.json({ photo: publicUrl });
  })
);

projectRoutes.delete(
  "/:id",
  requirePermission("obras", "delete"),
  enforceOwnProjectScope("id"),
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    await ensureProjectReadable(req, id);
    await softDeleteProject(id);

    return res.json({ ok: true });
  })
);

// POST - Restaurar obra da reciclagem
projectRoutes.post(
  "/:id/restore",
  requirePermission("obras", "manage"),
  enforceOwnProjectScope("id"),
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    await ensureProjectReadable(req, id);
    await restoreProject(id);
    return res.json({ ok: true });
  })
);

// DELETE - Eliminar permanentemente obra da reciclagem
projectRoutes.delete(
  "/:id/permanent",
  requirePermission("obras", "delete"),
  enforceOwnProjectScope("id"),
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    await ensureProjectReadable(req, id);
    await permanentDeleteProject(id);

    return res.json({ ok: true });
  })
);

projectRoutes.get(
  "/:id/transactions",
  requirePermission("obras", "view"),
  enforceOwnProjectScope("id"),
  asyncHandler(async (req, res) => {
    const projectId = String(req.params.id);
    await ensureProjectReadable(req, projectId);
    const search = String(req.query.search || "").trim();
    const status = req.query.status ? String(req.query.status) : "";
    const category = req.query.category ? String(req.query.category) : "";
    const page = Math.max(1, Number(req.query.page || 1));
    const pageSize = Math.min(100, Math.max(1, Number(req.query.pageSize || 10)));

    const where = {
      projectId,
      ...(search ? { description: { contains: search, mode: "insensitive" } } : {}),
      ...(status ? { status } : {}),
      ...(category ? { category } : {}),
    };

    const [total, items] = await Promise.all([
      prisma.projectTransaction.count({ where }),
      prisma.projectTransaction.findMany({
        where,
        orderBy: { date: "desc" },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
    ]);

    const supplierNames = [...new Set(items.map((t) => t.supplier).filter(Boolean))];
    const supplierMap = {};
    if (supplierNames.length > 0) {
      const suppliers = await prisma.supplier.findMany({
        where: { name: { in: supplierNames } },
        select: { name: true, nif: true, iban: true },
      });
      suppliers.forEach((s) => {
        supplierMap[s.name] = s;
      });
    }

    return res.json({
      page,
      pageSize,
      total,
      items: items.map((t) => {
        const sup = supplierMap[t.supplier] || {};
        return {
          ...t,
          nif: sup.nif || null,
          iban: sup.iban || null,
          amount: String(t.amount),
          realizedAmount: t.realizedAmount != null ? String(t.realizedAmount) : null,
        };
      }),
    });
  })
);

projectRoutes.post(
  "/:id/transactions",
  requireRole(["admin", "operador"]),
  asyncHandler(async (req, res) => {
    const projectId = String(req.params.id);
    await ensureProjectReadable(req, projectId);
    const body = z
      .object({
        date: z.string().datetime().optional(),
        description: z.string().min(2),
        category: z.enum([
          "MATERIALS", "EQUIPMENT", "LABOR", "OTHER",
          "MATERIAIS_INSUMOS", "SERVICOS_MAO_DE_OBRA", "GASTOS_PESSOAL",
          "DESPESAS_OPERACIONAIS", "INVESTIMENTOS", "DEPRECIACAO",
          "OUTRAS_DESPESAS", "DEDUCOES", "IMPOSTOS"
        ]).optional(),
        ownerName: z.string().optional().nullable(),
        status: z.enum(["PAID", "PENDING", "LATE"]).optional(),
        amount: z.union([z.number(), z.string()]),
        budgetLineId: z.string().optional().nullable(),
        currency: z.string().optional().nullable(),
        costCenterId: z.string().optional().nullable(),
        supplier: z.string().optional().nullable(),
        paymentType: z.string().optional().nullable(),
      })
      .parse(req.body);

    const amount = Number(body.amount);
    const isPaid = body.status === "PAID";
    const isInvestment = body.category === "INVESTIMENTOS";
    // DEPRECIACAO is purely informational and never affects the budget
    const isInfoOnly = body.category === "DEPRECIACAO";

    const created = await prisma.$transaction(async (tx) => {
      // 1. Criar a transação
      const t = await tx.projectTransaction.create({
        data: {
          projectId,
          date: body.date ? new Date(body.date) : new Date(),
          description: body.description,
          category: body.category || "OTHER",
          ownerName: body.ownerName || null,
          status: body.status || "PENDING",
          amount: String(amount),
          budgetLineId: body.budgetLineId || null,
          currency: body.currency || "AOA",
          costCenterId: body.costCenterId || null,
          supplier: body.supplier || null,
          paymentType: body.paymentType || "PRONTO_PAGAMENTO",
        },
        select: { id: true },
      });

      if (isInvestment || isInfoOnly) {
        // Investment and depreciation: no budget impact on creation (only on liquidation)
      } else {
        // Regular operational cost: affects consumed/committed/available
        await tx.project.update({
          where: { id: projectId },
          data: {
            budgetConsumed: { increment: isPaid ? amount : 0 },
            budgetCommitted: { increment: !isPaid ? amount : 0 },
            budgetAvailable: { decrement: amount },
          },
        });
      }

      return t;
    });

    return res.status(201).json({ id: created.id });
  })
);

projectRoutes.patch(
  "/:id/transactions/:txId/liquidate",
  requireRole(["admin", "operador"]),
  asyncHandler(async (req, res) => {
    const projectId = String(req.params.id);
    await ensureProjectReadable(req, projectId);
    const txId = String(req.params.txId);

    const body = z.object({
      realizedAmount: z.union([z.number(), z.string()]).optional(),
    }).parse(req.body || {});

    const txRecord = await prisma.projectTransaction.findUnique({
      where: { id: txId, projectId },
    });

    if (!txRecord) return res.status(404).json({ error: "TRANSACTION_NOT_FOUND" });
    if (txRecord.status === "PAID") return res.status(400).json({ error: "ALREADY_PAID" });

    const isInvestment = txRecord.category === "INVESTIMENTOS";
    const isInfoOnly = txRecord.category === "DEPRECIACAO";

    const committedAmount = Number(txRecord.amount);
    const realizedAmount = body.realizedAmount != null ? Number(body.realizedAmount) : committedAmount;
    const diff = committedAmount - realizedAmount;

    const txOps = [
      prisma.projectTransaction.update({
        where: { id: txId },
        data: {
          status: "PAID",
          realizedAmount: String(realizedAmount),
        },
      }),
    ];

    if (!isInvestment && !isInfoOnly) {
      // Regular cost: normal liquidation flow
      txOps.push(
        prisma.project.update({
          where: { id: projectId },
          data: {
            budgetCommitted: { decrement: committedAmount },
            budgetConsumed: { increment: realizedAmount },
            budgetAvailable: { increment: diff },
          },
        })
      );
    }
    // INVESTIMENTOS and DEPRECIACAO: only update status, no budget impact
    // DEPRECIACAO: only update status, no budget impact

    await prisma.$transaction(txOps);

    return res.json({ ok: true });
  })
);

projectRoutes.patch(
  "/:id/transactions/:txId",
  requireRole(["admin", "operador"]),
  asyncHandler(async (req, res) => {
    const projectId = String(req.params.id);
    await ensureProjectReadable(req, projectId);
    const txId = String(req.params.txId);

    const body = z
      .object({
        date: z.string().datetime().optional(),
        description: z.string().min(2).optional(),
        category: z.enum([
          "MATERIALS", "EQUIPMENT", "LABOR", "OTHER",
          "MATERIAIS_INSUMOS", "SERVICOS_MAO_DE_OBRA", "GASTOS_PESSOAL",
          "DESPESAS_OPERACIONAIS", "INVESTIMENTOS", "DEPRECIACAO",
          "OUTRAS_DESPESAS", "DEDUCOES", "IMPOSTOS"
        ]).optional(),
        ownerName: z.string().optional().nullable(),
        status: z.enum(["PAID", "PENDING", "LATE"]).optional(),
        amount: z.union([z.number(), z.string()]).optional(),
        currency: z.string().optional().nullable(),
        costCenterId: z.string().optional().nullable(),
        supplier: z.string().optional().nullable(),
        paymentType: z.string().optional().nullable(),
      })
      .parse(req.body);

    const oldTx = await prisma.projectTransaction.findUnique({
      where: { id: txId, projectId },
    });

    if (!oldTx) return res.status(404).json({ error: "TRANSACTION_NOT_FOUND" });

    const newAmount = body.amount !== undefined ? Number(body.amount) : Number(oldTx.amount);
    const newStatus = body.status !== undefined ? body.status : oldTx.status;
    const oldAmount = Number(oldTx.amount);
    const oldIsPaid = oldTx.status === "PAID";
    const newIsPaid = newStatus === "PAID";

    const isInvestmentOld = oldTx.category === "INVESTIMENTOS";
    const isInfoOnlyOld = oldTx.category === "DEPRECIACAO";
    const newCategory = body.category !== undefined ? body.category : oldTx.category;
    const isInvestmentNew = newCategory === "INVESTIMENTOS";
    const isInfoOnlyNew = newCategory === "DEPRECIACAO";

    const txOps = [];

    // Revert old impact if it was a regular cost
    if (!isInvestmentOld && !isInfoOnlyOld) {
      txOps.push(
        prisma.project.update({
          where: { id: projectId },
          data: {
            budgetConsumed: { decrement: oldIsPaid ? oldAmount : 0 },
            budgetCommitted: { decrement: !oldIsPaid ? oldAmount : 0 },
            budgetAvailable: { increment: oldAmount },
          },
        })
      );
    }

    // Apply new impact if it is a regular cost
    if (!isInvestmentNew && !isInfoOnlyNew) {
      txOps.push(
        prisma.project.update({
          where: { id: projectId },
          data: {
            budgetConsumed: { increment: newIsPaid ? newAmount : 0 },
            budgetCommitted: { increment: !newIsPaid ? newAmount : 0 },
            budgetAvailable: { decrement: newAmount },
          },
        })
      );
    }

    // Update the transaction
    txOps.push(
      prisma.projectTransaction.update({
        where: { id: txId },
        data: {
          ...(body.date ? { date: new Date(body.date) } : {}),
          ...(body.description ? { description: body.description } : {}),
          ...(body.category ? { category: body.category } : {}),
          ...(body.ownerName !== undefined ? { ownerName: body.ownerName } : {}),
          ...(body.status ? { status: body.status } : {}),
          ...(body.amount !== undefined ? { amount: String(newAmount) } : {}),
          ...(body.currency !== undefined ? { currency: body.currency } : {}),
        },
      })
    );

    await prisma.$transaction(txOps);

    return res.json({ ok: true });
  })
);

projectRoutes.delete(
  "/:id/transactions/:txId",
  requireRole(["admin", "operador"]),
  asyncHandler(async (req, res) => {
    const projectId = String(req.params.id);
    await ensureProjectReadable(req, projectId);
    const txId = String(req.params.txId);

    const oldTx = await prisma.projectTransaction.findUnique({
      where: { id: txId, projectId },
    });

    if (!oldTx) return res.status(404).json({ error: "TRANSACTION_NOT_FOUND" });

    const isInvestment = oldTx.category === "INVESTIMENTOS";
    const isInfoOnly = oldTx.category === "DEPRECIACAO";
    const amount = Number(oldTx.amount);
    const isPaid = oldTx.status === "PAID";

    const txOps = [];

    // Revert budget impact if regular cost
    if (!isInvestment && !isInfoOnly) {
      txOps.push(
        prisma.project.update({
          where: { id: projectId },
          data: {
            budgetConsumed: { decrement: isPaid ? amount : 0 },
            budgetCommitted: { decrement: !isPaid ? amount : 0 },
            budgetAvailable: { increment: amount },
          },
        })
      );
    }

    // Delete transaction
    txOps.push(
      prisma.projectTransaction.delete({
        where: { id: txId },
      })
    );

    await prisma.$transaction(txOps);

    return res.json({ ok: true });
  })
);

projectRoutes.get(
  "/:id/budget/lines",
  requirePermission("obras", "view"),
  enforceOwnProjectScope("id"),
  asyncHandler(async (req, res) => {
    const projectId = String(req.params.id);
    await ensureProjectReadable(req, projectId);

    let version = req.query.version ? Number(req.query.version) : null;
    if (!version || Number.isNaN(version)) {
      const project = await prisma.project.findUnique({
        where: { id: projectId },
        select: { budgetVersion: true },
      });
      version = project?.budgetVersion || 1;
    }

    const items = await prisma.projectBudgetLine.findMany({
      where: { projectId, version },
      include: {
        transactions: {
          select: { amount: true }
        }
      },
      orderBy: { createdAt: "desc" },
      take: 500,
    });
    return res.json({
      version,
      items: items.map((l) => {
        const consumed = l.transactions.reduce((acc, t) => acc + Number(t.amount), 0);
        return {
          ...l,
          quantity: l.quantity === null ? null : String(l.quantity),
          unitPrice: l.unitPrice === null ? null : String(l.unitPrice),
          total: String(l.total),
          consumed: String(consumed),
        };
      }),
    });
  })
);

// GET /projects/:id/budget/versions — Histórico de orçamentos base (uploads)
// O orçamento base é a previsão: depois de carregado não é alterado; um
// novo upload cria uma nova versão em vez de substituir a anterior, para
// preservar a comparação previsto x real ao longo do tempo.
projectRoutes.get(
  "/:id/budget/versions",
  requirePermission("obras", "view"),
  enforceOwnProjectScope("id"),
  asyncHandler(async (req, res) => {
    const projectId = String(req.params.id);
    await ensureProjectReadable(req, projectId);

    const lines = await prisma.projectBudgetLine.groupBy({
      by: ["version"],
      where: { projectId },
      _sum: { total: true },
      _count: { id: true },
      _min: { createdAt: true, sourceFile: true },
      orderBy: { version: "desc" },
    });

    const project = await prisma.project.findUnique({
      where: { id: projectId },
      select: { budgetVersion: true },
    });

    return res.json({
      currentVersion: project?.budgetVersion || 1,
      versions: lines.map((v) => ({
        version: v.version,
        lineCount: v._count.id,
        total: String(v._sum.total || 0),
        sourceFile: v._min.sourceFile,
        createdAt: v._min.createdAt,
      })),
    });
  })
);

projectRoutes.post(
  "/:id/budget/upload",
  requireRole(["admin", "operador"]),
  upload.single("file"),
  asyncHandler(async (req, res) => {
    const projectId = String(req.params.id);
    await ensureProjectReadable(req, projectId);
    const file = req.file;
    if (!file) return res.status(400).json({ error: "MISSING_FILE" });

    const name = String(file.originalname || "budget.xlsx");
    const lower = name.toLowerCase();
    if (!lower.endsWith(".xlsx") && !lower.endsWith(".xls") && !lower.endsWith(".csv")) {
      return res.status(400).json({ error: "UNSUPPORTED_FILE_TYPE" });
    }

    const { lines, warnings } = parseBudgetSheet(file.buffer, name);
    if (!lines.length) {
      return res.status(400).json({ error: "NO_LINES_IMPORTED", warnings });
    }

    // O orçamento base é a previsão da obra: uma vez carregado, não é
    // alterado. Um novo upload cria uma NOVA VERSÃO em vez de substituir as
    // linhas anteriores, preservando o histórico para comparação previsto x
    // real (o preço real de mercado é tratado à parte, no Orçamento Geral).
    const total = lines.reduce((acc, l) => acc + (Number(l.total) || 0), 0);

    await prisma.$transaction(async (tx) => {
      const [project, existingLineCount] = await Promise.all([
        tx.project.findUnique({
          where: { id: projectId },
          select: { budgetConsumed: true, budgetVersion: true },
        }),
        tx.projectBudgetLine.count({ where: { projectId } }),
      ]);
      const nextVersion = existingLineCount === 0 ? 1 : (project?.budgetVersion || 1) + 1;
      const consumed = Number(project?.budgetConsumed || 0);

      await tx.projectBudgetLine.createMany({
        data: lines.map((l) => ({
          projectId,
          version: nextVersion,
          rowNumber: l.rowNumber,
          sourceFile: l.sourceFile,
          category: l.category,
          description: l.description,
          unit: l.unit,
          quantity: l.quantity === null ? null : String(l.quantity),
          unitPrice: l.unitPrice === null ? null : String(l.unitPrice),
          total: String(l.total),
        })),
      });

      await tx.project.update({
        where: { id: projectId },
        data: {
          budgetVersion: nextVersion,
          budgetAllocated: String(total),
          budgetTotal: String(total),
          budgetAvailable: String(total - consumed),
        },
      });
    });

    return res.json({
      imported: lines.length,
      total: String(total.toFixed(5)),
      warnings,
    });
  })
);

// -----------------------------------------------------------------------------
// FILE MANAGEMENT
// -----------------------------------------------------------------------------

projectRoutes.get(
  "/:id/files",
  requirePermissionOrLegacyRole("obras", "view", ["cliente"]),
  enforceOwnProjectScope("id"),
  asyncHandler(async (req, res) => {
    const { id } = req.params;
    const { folderId } = req.query;
    await ensureProjectReadable(req, id);

    const files = await prisma.projectFile.findMany({
      where: {
        projectId: id,
        folderId: folderId === "root" ? null : (folderId || undefined),
      },
      orderBy: { createdAt: "desc" },
    });

    res.json({ items: files });
  })
);

projectRoutes.post(
  "/:id/files",
  // O portal do cliente é de leitura: só a equipa interna carrega documentos.
  requireRole(["admin", "operador"]),
  fileUpload.single("file"),
  asyncHandler(async (req, res) => {
    const { id } = req.params;
    if (!req.file) throw new Error("FILE_REQUIRED");
    await ensureProjectReadable(req, id);

    const folderId = req.body.folderId || null;
    if (folderId) {
      const folder = await prisma.projectFolder.findFirst({
        where: { id: String(folderId), projectId: id },
        select: { id: true },
      });
      if (!folder) return res.status(400).json({ error: "INVALID_FOLDER" });
    }

    const safeName = safeStorageFileName(req.file.originalname);
    const storagePath = `projects/${id}/files/${Date.now()}-${safeName}`;

    const publicUrl = await uploadToSupabase(storagePath, req.file.buffer, req.file.mimetype);

    const fileRecord = await prisma.projectFile.create({
      data: {
        projectId: id,
        originalName: req.file.originalname,
        mimeType: req.file.mimetype,
        size: req.file.size,
        path: publicUrl,
        category: String(req.body.category || "OUTROS").slice(0, 60),
        folderId,
      },
    });

    res.status(201).json(fileRecord);
  })
);

// PATCH — renomear ficheiro ou mover para outra pasta
projectRoutes.patch(
  "/:id/files/:fileId",
  requireRole(["admin", "operador", "supervisor"]),
  asyncHandler(async (req, res) => {
    const { id, fileId } = req.params;
    const body = z.object({
      originalName: z.string().min(1).optional(),
      folderId: z.string().nullable().optional(),
      category: z.string().optional(),
    }).parse(req.body);

    const file = await prisma.projectFile.findUnique({ where: { id: fileId } });
    if (!file || file.projectId !== id) {
      return res.status(404).json({ error: "FILE_NOT_FOUND" });
    }

    if (body.folderId) {
      const targetFolder = await prisma.projectFolder.findUnique({ where: { id: body.folderId } });
      if (!targetFolder || targetFolder.projectId !== id) {
        return res.status(400).json({ error: "INVALID_FOLDER" });
      }
    }

    const updated = await prisma.projectFile.update({
      where: { id: fileId },
      data: {
        ...(body.originalName !== undefined ? { originalName: body.originalName } : {}),
        ...(body.folderId !== undefined ? { folderId: body.folderId } : {}),
        ...(body.category !== undefined ? { category: body.category } : {}),
      },
    });

    res.json(updated);
  })
);

projectRoutes.delete(
  "/:id/files/:fileId",
  requireRole(["admin", "operador"]),
  asyncHandler(async (req, res) => {
    const { id, fileId } = req.params;

    const file = await prisma.projectFile.findUnique({ where: { id: fileId } });
    if (!file || file.projectId !== id) {
      return res.status(404).json({ error: "FILE_NOT_FOUND" });
    }

    await prisma.projectFile.delete({ where: { id: fileId } });
    if (fs.existsSync(file.path)) fs.unlinkSync(file.path);

    res.json({ ok: true });
  })
);

// -----------------------------------------------------------------------------
// FOLDERS
// -----------------------------------------------------------------------------

// Helper: apagar pasta e todos os seus descendentes recursivamente
async function deleteFolderRecursive(folderId, projectId) {
  const folder = await prisma.projectFolder.findUnique({
    where: { id: folderId },
    include: {
      files: true,
      children: true,
    },
  });
  if (!folder || folder.projectId !== projectId) return;

  // Recursivamente apagar subpastas
  for (const child of folder.children) {
    await deleteFolderRecursive(child.id, projectId);
  }

  // Apagar ficheiros físicos desta pasta
  for (const f of folder.files) {
    if (fs.existsSync(f.path)) fs.unlinkSync(f.path);
  }

  // Apagar pasta (files apagados em cascata pelo DB)
  await prisma.projectFolder.delete({ where: { id: folderId } });
}

async function folderIsDescendantOf(folderId, ancestorId) {
  if (!folderId || !ancestorId) return false;
  if (folderId === ancestorId) return true;
  let current = await prisma.projectFolder.findUnique({
    where: { id: folderId },
    select: { parentId: true },
  });
  while (current?.parentId) {
    if (current.parentId === ancestorId) return true;
    current = await prisma.projectFolder.findUnique({
      where: { id: current.parentId },
      select: { parentId: true },
    });
  }
  return false;
}

// GET — listar pastas de um nível (raiz ou dentro de outra pasta)
projectRoutes.get(
  "/:id/folders",
  requirePermissionOrLegacyRole("obras", "view", ["cliente"]),
  enforceOwnProjectScope("id"),
  asyncHandler(async (req, res) => {
    const { id } = req.params;
    const { parentId, all } = req.query;
    await ensureProjectReadable(req, id);

    if (all === "1" || all === "true") {
      const folders = await prisma.projectFolder.findMany({
        where: { projectId: id },
        orderBy: { name: "asc" },
      });
      return res.json({ items: folders });
    }

    const folders = await prisma.projectFolder.findMany({
      where: {
        projectId: id,
        parentId: parentId === "root" || !parentId ? null : parentId,
      },
      orderBy: { name: "asc" },
    });

    res.json({ items: folders });
  })
);

// POST — criar pasta (com parentId opcional para subpastas)
projectRoutes.post(
  "/:id/folders",
  requireRole(["admin", "operador", "supervisor", "cliente"]),
  asyncHandler(async (req, res) => {
    const { id } = req.params;
    const body = z.object({
      name: z.string().min(1),
      parentId: z.string().nullable().optional(),
    }).parse(req.body);

    await ensureProjectReadable(req, id);

    // Validar que o parentId existe e pertence ao projeto
    if (body.parentId) {
      const parent = await prisma.projectFolder.findUnique({ where: { id: body.parentId } });
      if (!parent || parent.projectId !== id) {
        return res.status(400).json({ error: "INVALID_PARENT_FOLDER" });
      }
    }

    const folder = await prisma.projectFolder.create({
      data: {
        projectId: id,
        name: body.name,
        parentId: body.parentId || null,
      },
    });

    res.status(201).json(folder);
  })
);

// PATCH — renomear ou mover pasta
projectRoutes.patch(
  "/:id/folders/:folderId",
  requireRole(["admin", "operador", "supervisor"]),
  asyncHandler(async (req, res) => {
    const { id, folderId } = req.params;
    const body = z
      .object({
        name: z.string().min(1).optional(),
        parentId: z.string().nullable().optional(),
      })
      .refine((b) => b.name !== undefined || b.parentId !== undefined, {
        message: "EMPTY_UPDATE",
      })
      .parse(req.body);

    const folder = await prisma.projectFolder.findUnique({ where: { id: folderId } });
    if (!folder || folder.projectId !== id) {
      return res.status(404).json({ error: "FOLDER_NOT_FOUND" });
    }

    if (body.parentId !== undefined) {
      if (body.parentId === folderId) {
        return res.status(400).json({ error: "INVALID_PARENT_FOLDER" });
      }
      if (body.parentId) {
        const parent = await prisma.projectFolder.findUnique({ where: { id: body.parentId } });
        if (!parent || parent.projectId !== id) {
          return res.status(400).json({ error: "INVALID_PARENT_FOLDER" });
        }
        const nested = await folderIsDescendantOf(body.parentId, folderId);
        if (nested) {
          return res.status(400).json({ error: "FOLDER_MOVE_INTO_DESCENDANT" });
        }
      }
    }

    const updated = await prisma.projectFolder.update({
      where: { id: folderId },
      data: {
        ...(body.name !== undefined ? { name: body.name } : {}),
        ...(body.parentId !== undefined ? { parentId: body.parentId } : {}),
      },
    });

    res.json(updated);
  })
);

// DELETE — apagar pasta e subpastas/ficheiros em cascata
projectRoutes.delete(
  "/:id/folders/:folderId",
  requireRole(["admin", "operador"]),
  asyncHandler(async (req, res) => {
    const { id, folderId } = req.params;

    const folder = await prisma.projectFolder.findUnique({ where: { id: folderId } });
    if (!folder || folder.projectId !== id) {
      return res.status(404).json({ error: "FOLDER_NOT_FOUND" });
    }

    await deleteFolderRecursive(folderId, id);

    res.json({ ok: true });
  })
);

// -----------------------------------------------------------------------------
// PAGAMENTOS DO CLIENTE
// -----------------------------------------------------------------------------

// GET — lista de pagamentos + resumo financeiro
projectRoutes.get(
  "/:id/payments",
  requirePermission("obras", "view"),
  enforceOwnProjectScope("id"),
  asyncHandler(async (req, res) => {
    const projectId = String(req.params.id);
    await ensureProjectReadable(req, projectId);

    const status = req.query.status ? String(req.query.status) : "";

    const where = {
      projectId,
      ...(status ? { status } : {}),
    };

    const [items, agg] = await Promise.all([
      prisma.projectPayment.findMany({
        where,
        orderBy: { dataPagamento: "desc" },
      }),
      prisma.projectPayment.aggregate({
        where: { projectId, status: "CONFIRMADO" },
        _sum: { valor: true },
        _count: { id: true },
      }),
    ]);

    const project = await prisma.project.findUnique({
      where: { id: projectId },
      select: { budgetTotal: true },
    });

    const totalPago = Number(agg._sum.valor || 0);
    const budgetTotal = Number(project?.budgetTotal || 0);
    const divida = budgetTotal - totalPago;
    const percentualPago = budgetTotal > 0
      ? Math.round((totalPago / budgetTotal) * 100)
      : 0;

    return res.json({
      items: items.map((p) => ({ ...p, valor: String(p.valor) })),
      totalPago,
      divida,
      percentualPago,
      totalConfirmados: agg._count?.id || 0,
    });
  })
);

// POST — registar novo pagamento
projectRoutes.post(
  "/:id/payments",
  requireRole(["admin", "operador"]),
  fileUpload.single("comprovativo"),
  asyncHandler(async (req, res) => {
    const projectId = String(req.params.id);
    await ensureProjectReadable(req, projectId);

    const body = z.object({
      valor: z.union([z.number(), z.string()]),
      dataPagamento: z.string().datetime(),
      metodo: z.string().optional().nullable(),
      referencia: z.string().optional().nullable(),
      status: z.enum(["CONFIRMADO", "PENDENTE"]).optional(),
    }).parse(req.body);

    const valor = Number(body.valor);
    if (valor <= 0) {
      return res.status(400).json({ error: "VALOR_INVALIDO" });
    }

    let publicUrl = null;
    if (req.file) {
      const extension = path.extname(req.file.originalname).toLowerCase();
      const storagePath = `projects/${projectId}/payments/${Date.now()}${extension}`;
      publicUrl = await uploadToSupabase(storagePath, req.file.buffer, req.file.mimetype);
    }

    const payment = await prisma.projectPayment.create({
      data: {
        projectId,
        valor: String(valor),
        dataPagamento: new Date(body.dataPagamento),
        metodo: body.metodo || null,
        referencia: body.referencia || null,
        comprovativoPath: publicUrl,
        criadoPor: req.user?.email || null,
        status: body.status || "PENDENTE",
      },
    });

    return res.status(201).json({ ...payment, valor: String(payment.valor) });
  })
);

// PATCH — actualizar pagamento (confirmar exige admin)
projectRoutes.patch(
  "/:id/payments/:pid",
  requireRole(["admin", "operador"]),
  asyncHandler(async (req, res) => {
    const projectId = String(req.params.id);
    const pid = String(req.params.pid);

    const body = z.object({
      valor: z.union([z.number(), z.string()]).optional(),
      dataPagamento: z.string().datetime().optional(),
      metodo: z.string().optional().nullable(),
      referencia: z.string().optional().nullable(),
      status: z.enum(["CONFIRMADO", "PENDENTE"]).optional(),
    }).parse(req.body);
    // Apenas admin pode confirmar pagamento
    const userRole = (req.user?.role || "").toLowerCase();
    if (body.status === "CONFIRMADO" && userRole !== "admin") {
      return res.status(403).json({ error: "APENAS_ADMIN_PODE_CONFIRMAR" });
    }

    if (body.valor !== undefined && Number(body.valor) <= 0) {
      return res.status(400).json({ error: "VALOR_INVALIDO" });
    }

    const existing = await prisma.projectPayment.findUnique({ where: { id: pid } });
    if (!existing || existing.projectId !== projectId) {
      return res.status(404).json({ error: "PAYMENT_NOT_FOUND" });
    }

    const updated = await prisma.projectPayment.update({
      where: { id: pid },
      data: {
        ...(body.valor !== undefined ? { valor: String(Number(body.valor)) } : {}),
        ...(body.dataPagamento !== undefined ? { dataPagamento: new Date(body.dataPagamento) } : {}),
        ...(body.metodo !== undefined ? { metodo: body.metodo } : {}),
        ...(body.referencia !== undefined ? { referencia: body.referencia } : {}),
        ...(body.status !== undefined ? { status: body.status } : {}),
      },
    });

    return res.json({ ...updated, valor: String(updated.valor) });
  })
);

// DELETE — apagar pagamento (apenas admin)
projectRoutes.delete(
  "/:id/payments/:pid",
  requireRole(["admin"]),
  asyncHandler(async (req, res) => {
    const projectId = String(req.params.id);
    const pid = String(req.params.pid);

    const existing = await prisma.projectPayment.findUnique({ where: { id: pid } });
    if (!existing || existing.projectId !== projectId) {
      return res.status(404).json({ error: "PAYMENT_NOT_FOUND" });
    }

    await prisma.projectPayment.delete({ where: { id: pid } });
    return res.json({ ok: true });
  })
);
projectRoutes.get(
  "/:id/photos",
  requirePermissionOrLegacyRole("obras", "view", ["cliente"]),
  enforceOwnProjectScope("id"),
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    await ensureProjectReadable(req, id);
    const photos = await prisma.projectPhoto.findMany({
      where: { projectId: id },
      orderBy: { createdAt: "desc" },
      include: {
        movement: {
          include: { product: true }
        }
      }
    });
    // A análise da IA (riscos de segurança incluídos) é interna: não vai para o portal do cliente.
    if (String(req.user?.role || "").toLowerCase() === "cliente") {
      return res.json({ items: photos.map(({ aiAnalysis, aiAnalyzedAt, ...p }) => p) });
    }
    return res.json({ items: photos });
  })
);

projectRoutes.get(
  "/:id/photos/:photoId/download",
  requireGalleryDownload,
  enforceOwnProjectScope("id"),
  asyncHandler(async (req, res) => {
    const { id, photoId } = req.params;
    await ensureProjectReadable(req, id);

    const photo = await prisma.projectPhoto.findFirst({
      where: { id: photoId, projectId: id },
    });
    if (!photo) {
      return res.status(404).json({ error: "PHOTO_NOT_FOUND" });
    }

    let asset;
    try {
      asset = await loadProjectPhotoAsset(photo.path);
    } catch (err) {
      return res.status(err.status || 500).json({ error: err.message || "PHOTO_LOAD_FAILED" });
    }

    const { fullName, asciiName } = resolvePhotoDownloadFilename(photo.description, asset.ext);

    res.setHeader(
      "Content-Disposition",
      `attachment; filename="${asciiName}"; filename*=UTF-8''${encodeURIComponent(fullName)}`
    );
    res.setHeader("Content-Type", asset.contentType);
    return res.send(asset.buffer);
  })
);

projectRoutes.post(
  "/:id/photos",
  requireRole(["admin", "operador"]),
  fileUpload.single("photo"),
  asyncHandler(async (req, res) => {
    const { id } = req.params;
    const { description, date } = req.body;

    if (!req.file) {
      return res.status(400).json({ error: "NO_FILE_UPLOADED" });
    }

    const extension = path.extname(req.file.originalname).toLowerCase().replace(/[^.a-z0-9]/g, "");
    const storagePath = `projects/${id}/photos/${Date.now()}${extension || ".jpg"}`;

    const publicUrl = await uploadToSupabase(storagePath, req.file.buffer, req.file.mimetype);

    const photo = await prisma.projectPhoto.create({
      data: {
        projectId: id,
        path: publicUrl,
        description: description || null,
        createdAt: date ? new Date(date) : undefined
      }
    });

    return res.status(201).json(photo);
  })
);

projectRoutes.delete(
  "/:id/photos/:photoId",
  requireRole(["admin", "operador"]),
  asyncHandler(async (req, res) => {
    const { id, photoId } = req.params;

    const photo = await prisma.projectPhoto.findFirst({
      where: { id: photoId, projectId: id }
    });

    if (!photo) {
      return res.status(404).json({ error: "PHOTO_NOT_FOUND" });
    }

    await prisma.projectPhoto.delete({ where: { id: photoId } });

    // Apagar ficheiro físico (opcional, mas recomendado)
    if (fs.existsSync(photo.path)) {
      fs.unlinkSync(photo.path);
    }

    return res.json({ success: true });
  })
);

module.exports = { projectRoutes, recalculateTaskRollup, loadProjectPhotoAsset };

// -----------------------------------------------------------------------------
// PROGRESS TASKS HELPERS
// -----------------------------------------------------------------------------

async function recalculateTaskRollup(parentId, projectId) {
  if (!parentId) return;

  // Buscar todos os filhos
  const children = await prisma.projectProgressTask.findMany({
    where: { parentId, projectId },
  });

  let sumExp = 0;
  let sumExe = 0;
  let sumTotal = 0;
  let sumMatCost = 0;
  let sumSerCost = 0;

  children.forEach(c => {
    const exp = Number(c.expectedQty || 0);
    const exe = Number(c.executedQty || 0);
    const uvM = Number(c.unitValueMaterial || 0);
    const uvS = Number(c.unitValueService || 0);

    sumExp += exp;
    sumExe += exe;
    sumTotal += Number(c.totalValue || 0);
    sumMatCost += (uvM * exp);
    sumSerCost += (uvS * exp);
  });

  // Novos unitValues para o pai (baseado na soma total / soma exp)
  // Se sumExp for 0, mantemos os unitValues como estão ou 0
  let newUvM = 0;
  let newUvS = 0;
  let newUv = 0;

  if (sumExp > 0) {
    newUvM = sumMatCost / sumExp;
    newUvS = sumSerCost / sumExp;
    newUv = sumTotal / sumExp;
  }

  // Atualizar o pai
  const parent = await prisma.projectProgressTask.update({
    where: { id: parentId },
    data: {
      expectedQty: sumExp,
      executedQty: sumExe,
      totalValue: sumTotal,
      unitValueMaterial: newUvM,
      unitValueService: newUvS,
      unitValue: newUv,
    }
  });

  // Subir na hierarquia se o pai também tiver um pai
  if (parent.parentId) {
    await recalculateTaskRollup(parent.parentId, projectId);
  }
}

// Progress Tasks Routes
projectRoutes.get(
  "/:id/progress-tasks",
  requirePermissionOrLegacyRole("obras", "view", ["cliente"]),
  enforceOwnProjectScope("id"),
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    await ensureProjectReadable(req, id);
    const tasks = await prisma.projectProgressTask.findMany({
      where: { projectId: id },
      orderBy: { order: "asc" },
    });
    return res.json({ tasks });
  })
);

projectRoutes.post(
  "/:id/progress-tasks",
  requireRole(["admin", "operador"]),
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    await ensureProjectReadable(req, id);
    const body = z
      .object({
        itemGroup: z.string().optional().nullable(),
        description: z.string().min(1),
        expectedQty: z.union([z.number(), z.string()]),
        executedQty: z.union([z.number(), z.string()]).optional(),
        unit: z.string(),
        unitValue: z.union([z.number(), z.string()]).optional().nullable(),
        unitValueMaterial: z.union([z.number(), z.string()]).optional().nullable(),
        unitValueService: z.union([z.number(), z.string()]).optional().nullable(),
        totalValue: z.union([z.number(), z.string()]).optional().nullable(),
        currency: z.string().optional().nullable(),
        parentId: z.string().optional().nullable(),
        wbsCode: z.string().optional().nullable(),
      })
      .parse(req.body);

    const task = await prisma.projectProgressTask.create({
      data: {
        projectId: id,
        itemGroup: body.itemGroup || null,
        wbsCode: body.wbsCode || null,
        description: body.description,
        expectedQty: body.expectedQty,
        executedQty: body.executedQty || 0,
        unit: (body.unit || "un").toLowerCase().trim(),
        unitValue: body.unitValue !== null && body.unitValue !== undefined ? Number(body.unitValue) : null,
        unitValueMaterial: body.unitValueMaterial !== null && body.unitValueMaterial !== undefined ? Number(body.unitValueMaterial) : null,
        unitValueService: body.unitValueService !== null && body.unitValueService !== undefined ? Number(body.unitValueService) : null,
        totalValue: body.totalValue !== null && body.totalValue !== undefined ? Number(body.totalValue) : null,
        currency: body.currency || "AOA",
        parentId: body.parentId || null
      },
    });

    if (task.parentId) {
      await recalculateTaskRollup(task.parentId, id);
      // Recarregar para devolver o estado atualizado do pai (se necessário) ou apenas a task
    }

    return res.status(201).json({ task });
  })
);

projectRoutes.patch(
  "/:id/progress-tasks/:taskId",
  requireRole(["admin", "operador"]),
  asyncHandler(async (req, res) => {
    const { id, taskId } = req.params;
    await ensureProjectReadable(req, id);
    const body = z
      .object({
        executedQty: z.union([z.number(), z.string()]).optional(),
        expectedQty: z.union([z.number(), z.string()]).optional(),
        unit: z.string().optional(),
        unitValue: z.union([z.number(), z.string()]).optional().nullable(),
        unitValueMaterial: z.union([z.number(), z.string()]).optional().nullable(),
        unitValueService: z.union([z.number(), z.string()]).optional().nullable(),
        totalValue: z.union([z.number(), z.string()]).optional().nullable(),
        currency: z.string().optional().nullable(),
        wbsCode: z.string().optional().nullable(),
        description: z.string().min(1).optional(),
        itemGroup: z.string().optional().nullable(),
      })
      .parse(req.body);

    const data = {};
    let oldTask = null;
    if (body.executedQty !== undefined) {
      oldTask = await prisma.projectProgressTask.findUnique({ where: { id: taskId } });
      data.executedQty = body.executedQty;
    }
    if (body.expectedQty !== undefined) data.expectedQty = body.expectedQty;
    if (body.unit !== undefined) data.unit = body.unit.toLowerCase().trim();
    if (body.unitValue !== undefined) data.unitValue = body.unitValue !== null ? Number(body.unitValue) : null;
    if (body.unitValueMaterial !== undefined) data.unitValueMaterial = body.unitValueMaterial !== null ? Number(body.unitValueMaterial) : null;
    if (body.unitValueService !== undefined) data.unitValueService = body.unitValueService !== null ? Number(body.unitValueService) : null;
    if (body.totalValue !== undefined) data.totalValue = body.totalValue !== null ? Number(body.totalValue) : null;
    if (body.currency !== undefined) data.currency = body.currency || "AOA";
    if (body.wbsCode !== undefined) data.wbsCode = body.wbsCode || null;
    if (body.description !== undefined) data.description = body.description;
    if (body.itemGroup !== undefined) data.itemGroup = body.itemGroup || null;

    const task = await prisma.projectProgressTask.update({
      where: { id: taskId, projectId: id },
      data,
    });

    if (oldTask && Number(data.executedQty) !== Number(oldTask.executedQty)) {
      const diff = Number(data.executedQty) - Number(oldTask.executedQty);
      if (diff !== 0) {
        await prisma.projectProgressHistory.create({
          data: {
            projectId: id,
            taskId: taskId,
            executedQty: diff,
            accumulatedQty: data.executedQty,
            technicianName: req.user?.name || req.user?.email || null,
          }
        });
      }
    }

    if (task.parentId) {
      await recalculateTaskRollup(task.parentId, id);
    }

    return res.json({ task });
  })
);

projectRoutes.get(
  "/:id/progress-history",
  requirePermissionOrLegacyRole("obras", "view", ["cliente"]),
  enforceOwnProjectScope("id"),
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    await ensureProjectReadable(req, id);

    const history = await prisma.projectProgressHistory.findMany({
      where: { projectId: id },
      orderBy: { date: "desc" },
      include: {
        task: {
          select: {
            description: true,
            unit: true,
            itemGroup: true
          }
        }
      }
    });

    return res.json({ items: history });
  })
);

projectRoutes.post(
  "/:id/progress-tasks/import-template",
  requireRole(["admin", "operador"]),
  asyncHandler(async (req, res) => {
    const { id } = req.params;
    await ensureProjectReadable(req, id);
    const { templateType } = z.object({ templateType: z.string() }).parse(req.body);

    const { projectTemplates, getTemplateForProjectType } = require("../utils/projectTemplates");
    const template = getTemplateForProjectType(templateType);

    if (!template || template.length === 0) {
      return res.status(400).json({ error: "Modelo não encontrado ou vazio" });
    }

    // Get current max order to append
    const lastTask = await prisma.projectProgressTask.findFirst({
      where: { projectId: id },
      orderBy: { order: "desc" },
    });
    let currentOrder = (lastTask?.order || 0) + 1;

    async function createRecursive(items, pId = null, group = null) {
      let count = 0;
      for (const t of items) {
        const created = await prisma.projectProgressTask.create({
          data: {
            projectId: id,
            itemGroup: group || templateType.toUpperCase(),
            description: t.description,
            expectedQty: t.expectedQty || 0,
            executedQty: 0,
            unit: t.unit || "un",
            order: currentOrder++,
            parentId: pId
          }
        });
        count++;
        if (t.subItems && t.subItems.length > 0) {
          count += await createRecursive(t.subItems, created.id, group || templateType.toUpperCase());
        }
      }
      return count;
    }

    const totalCreated = await createRecursive(template);

    return res.json({ success: true, count: totalCreated });
  })
);

projectRoutes.post(
  "/:id/progress-tasks/upload-excel",
  requireRole(["admin", "operador"]),
  upload.single("file"),
  asyncHandler(async (req, res) => {
    const projectId = String(req.params.id);
    await ensureProjectReadable(req, projectId);
    
    const file = req.file;
    if (!file) return res.status(400).json({ error: "MISSING_FILE" });

    const name = String(file.originalname || "tarefas.xlsx");
    const lower = name.toLowerCase();
    if (!lower.endsWith(".xlsx") && !lower.endsWith(".xls") && !lower.endsWith(".csv")) {
      return res.status(400).json({ error: "UNSUPPORTED_FILE_TYPE" });
    }

    const { tasks, warnings } = parseTaskSheet(file.buffer, name);
    if (!tasks.length) {
      return res.status(400).json({ error: "NO_LINES_IMPORTED", warnings });
    }

    const project = await prisma.project.findUnique({ where: { id: projectId }, select: { currency: true }});
    const currency = project?.currency || "AOA";

    // Get current max order to append
    const lastTask = await prisma.projectProgressTask.findFirst({
      where: { projectId: projectId },
      orderBy: { order: "desc" },
    });
    let currentOrder = (lastTask?.order || 0) + 1;

    async function createRecursive(items, pId = null) {
      let count = 0;
      for (const t of items) {
        const created = await prisma.projectProgressTask.create({
          data: {
            projectId,
            itemGroup: t.itemGroup,
            order: currentOrder++,
            description: t.description,
            expectedQty: t.expectedQty,
            executedQty: 0,
            unit: t.unit,
            unitValue: t.unitValue,
            unitValueMaterial: t.unitValueMaterial || 0,
            unitValueService: t.unitValueService || 0,
            currency,
            wbsCode: t.wbsCode || t.itemCode || null,
            parentId: pId
          }
        });
        count++;
        if (t.subItems && t.subItems.length > 0) {
          count += await createRecursive(t.subItems, created.id);
        }
      }
      return count;
    }

    const importedCount = await createRecursive(tasks);

    return res.json({ ok: true, imported: importedCount, warnings });
  })
);

projectRoutes.post(
  "/:id/progress-tasks/preview-excel",
  requireRole(["admin", "operador"]),
  upload.single("file"),
  asyncHandler(async (req, res) => {
    const projectId = String(req.params.id);
    await ensureProjectReadable(req, projectId);
    
    const file = req.file;
    if (!file) return res.status(400).json({ error: "MISSING_FILE" });

    const name = String(file.originalname || "tarefas.xlsx");
    const { tasks, warnings } = parseTaskSheet(file.buffer, name);
    
    return res.json({ tasks, warnings });
  })
);

const { buildMeasurementSnapshot, getNextReportNumber } = require("../utils/measurementReport");

projectRoutes.get(
  "/:id/measurement-reports",
  requirePermission("obras", "view"),
  enforceOwnProjectScope("id"),
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    await ensureProjectReadable(req, id);
    const reports = await prisma.measurementReport.findMany({
      where: { projectId: id },
      orderBy: { reportDate: "desc" },
    });
    return res.json({
      reports,
      nextReportNumber: getNextReportNumber(reports),
    });
  })
);

/**
 * A data do último auto até à data do novo (AAAA-MM-DD), ou `null` se for o
 * primeiro. Exportada para os testes.
 */
function previousReportDate(reports, reportDate) {
  const ate = String(reportDate || "").slice(0, 10);
  const datas = (reports || [])
    .map((r) => (r.reportDate ? new Date(r.reportDate).toISOString().slice(0, 10) : null))
    .filter((d) => d && (!ate || d <= ate))
    .sort();
  return datas.length ? datas[datas.length - 1] : null;
}
projectRoutes.previousReportDate = previousReportDate;

projectRoutes.post(
  "/:id/measurement-reports",
  requireRole(["admin", "operador"]),
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    await ensureProjectReadable(req, id);
    const body = z.object({
      reportNumber: z.string().min(1).optional(),
      reportDate: z.string(),
      prevDate: z.string().optional().nullable(),
      notes: z.string().optional().nullable(),
      filterGroup: z.string().optional().default("all"),
    }).parse(req.body);

    const existingReports = await prisma.measurementReport.findMany({
      where: { projectId: id },
      select: { reportNumber: true, reportDate: true },
    });
    const reportNumber = body.reportNumber?.trim() || getNextReportNumber(existingReports);

    // Um auto mede o período desde o auto anterior. Sem «anterior até», o auto
    // media desde o início da obra e, somado aos outros, contava tudo outra vez:
    // na obra do Sumbe os quatro autos chegaram a 204,6% do contrato. Quando a
    // data não vem, vale a do último auto até à data deste.
    const prevDate = body.prevDate || previousReportDate(existingReports, body.reportDate);

    const duplicate = await prisma.measurementReport.findFirst({
      where: { projectId: id, reportNumber },
    });
    if (duplicate) {
      return res.status(409).json({
        error: "DUPLICATE_REPORT_NUMBER",
        message: `Já existe um auto com o número ${reportNumber} nesta obra.`,
        nextReportNumber: getNextReportNumber(existingReports),
      });
    }

    const [project, tasks, history] = await Promise.all([
      prisma.project.findUnique({ where: { id }, select: { name: true, currency: true } }),
      prisma.projectProgressTask.findMany({ where: { projectId: id }, orderBy: { order: "asc" } }),
      prisma.projectProgressHistory.findMany({ where: { projectId: id }, orderBy: { date: "desc" } }),
    ]);

    const snapshot = buildMeasurementSnapshot(tasks, history, {
      filterGroup: body.filterGroup || "all",
      currentDate: body.reportDate,
      prevDate,
      reportNumber,
      projectName: project?.name || "Obra",
      currency: project?.currency === "USD" ? "USD" : "Kz",
    });

    const report = await prisma.measurementReport.create({
      data: {
        projectId: id,
        reportNumber,
        reportDate: new Date(body.reportDate),
        prevDate: prevDate ? new Date(prevDate) : null,
        notes: body.notes || null,
        status: "DRAFT",
        snapshotData: snapshot,
        periodQtyTotal: snapshot.periodQtyTotal,
        periodValTotal: snapshot.periodValTotal,
        createdBy: req.user?.name || req.user?.email || null,
      },
    });

    return res.status(201).json({ report });
  })
);

projectRoutes.patch(
  "/:id/measurement-reports/:reportId",
  requireRole(["admin", "operador"]),
  asyncHandler(async (req, res) => {
    const { id, reportId } = req.params;
    await ensureProjectReadable(req, id);
    const body = z.object({
      status: z.enum(["DRAFT", "APPROVED"]).optional(),
      notes: z.string().optional().nullable(),
    }).parse(req.body);

    const existing = await prisma.measurementReport.findFirst({
      where: { id: reportId, projectId: id },
    });
    if (!existing) return res.status(404).json({ error: "NOT_FOUND" });
    if (existing.status === "APPROVED" && body.status === "DRAFT") {
      return res.status(400).json({ error: "CANNOT_REVERT_APPROVED" });
    }

    const data = {};
    if (body.notes !== undefined) data.notes = body.notes;
    if (body.status === "APPROVED") {
      data.status = "APPROVED";
      data.approvedBy = req.user?.name || req.user?.email || null;
      data.approvedAt = new Date();
    }

    const report = await prisma.measurementReport.update({
      where: { id: reportId },
      data,
    });
    return res.json({ report });
  })
);

projectRoutes.get(
  "/:id/measurement-reports/:reportId",
  requirePermission("obras", "view"),
  enforceOwnProjectScope("id"),
  asyncHandler(async (req, res) => {
    const { id, reportId } = req.params;
    await ensureProjectReadable(req, id);
    const report = await prisma.measurementReport.findFirst({
      where: { id: reportId, projectId: id },
    });
    if (!report) return res.status(404).json({ error: "NOT_FOUND" });
    return res.json({ report });
  })
);

projectRoutes.delete(
  "/:id/measurement-reports/:reportId",
  requireRole(["admin", "operador"]),
  asyncHandler(async (req, res) => {
    const { id, reportId } = req.params;
    await ensureProjectReadable(req, id);

    const existing = await prisma.measurementReport.findFirst({
      where: { id: reportId, projectId: id },
    });
    if (!existing) return res.status(404).json({ error: "NOT_FOUND" });

    await prisma.measurementReport.delete({
      where: { id: reportId },
    });

    return res.json({ success: true });
  })
);

projectRoutes.delete(
  "/:id/progress-tasks/:taskId",
  requireRole(["admin", "operador"]),
  asyncHandler(async (req, res) => {
    const { id, taskId } = req.params;
    await ensureProjectReadable(req, id);
    const existing = await prisma.projectProgressTask.findUnique({
      where: { id: taskId, projectId: id }
    });

    await prisma.projectProgressTask.delete({
      where: { id: taskId, projectId: id },
    });

    if (existing && existing.parentId) {
      await recalculateTaskRollup(existing.parentId, id);
    }

    return res.json({ success: true });
  })
);
