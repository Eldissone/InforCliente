const express = require("express");
const { z } = require("zod");
const path = require("path");
const multer = require("multer");
const { prisma } = require("../db");
const { asyncHandler } = require("../utils/http");
const { authRequired, requirePermission, requirePermissionOrLegacyRole } = require("../middlewares/auth");
const { uploadToSupabase } = require("../utils/storage");
const {
  normalizeProductName,
  normalizeSearchKey,
  withUppercaseProductName,
  productSearchWhere,
} = require("../utils/productName");

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
});

const productRoutes = express.Router();

/** As unidades do protótipo (UN, M, M², M³, KG, TON, L, H, DIA, MÊS) e as que já havia (CX, PAR). */
const PRODUCT_UNITS = ["UN", "KG", "M", "L", "CX", "PAR", "MT2", "MT3", "TON", "H", "DIA", "MES"];

/** A ficha RG1 do protótipo: tipo, condição, IVA, retenção, categoria, observações. */
const fichaSchema = {
  kind: z.enum(["PRODUTO", "SERVICO"]).optional(),
  conditions: z.array(z.string().trim().min(1).max(40)).max(10).optional(),
  vatPercent: z.number().min(0).max(100).nullable().optional(),
  withholdingPercent: z.number().min(0).max(100).nullable().optional(),
  notes: z.string().max(2000).nullable().optional(),
  catalogCategoryId: z.string().nullable().optional(),
  catalogSubcategoryId: z.string().nullable().optional(),
  active: z.boolean().optional(),
};

/** Próximo código livre: o maior código só com algarismos + 1, com 8 algarismos (ex.: 00000958). */
async function proximoCodigo() {
  const rows = await prisma.$queryRaw`SELECT MAX(CAST("sku" AS BIGINT)) AS m FROM "Product" WHERE "sku" ~ '^[0-9]{1,15}$'`;
  const m = Number(rows?.[0]?.m || 0);
  return String(m + 1).padStart(8, "0");
}

/** A categoria e a subcategoria têm de existir e a subcategoria tem de ser dessa categoria. */
async function validarCategorias(body) {
  if (body.catalogSubcategoryId) {
    const sub = await prisma.catalogCategory.findUnique({ where: { id: body.catalogSubcategoryId }, select: { parentId: true } });
    if (!sub) return "A subcategoria não existe.";
    if (body.catalogCategoryId && sub.parentId !== body.catalogCategoryId) return "A subcategoria não é desta categoria.";
    if (!body.catalogCategoryId) body.catalogCategoryId = sub.parentId;
  }
  if (body.catalogCategoryId) {
    const cat = await prisma.catalogCategory.findUnique({ where: { id: body.catalogCategoryId }, select: { id: true } });
    if (!cat) return "A categoria não existe.";
  }
  return null;
}

/** O que a lista e a ficha mostram de cada produto. */
const productListInclude = {
  aliases: { select: { id: true, alias: true, normalized: true }, orderBy: { alias: "asc" } },
  catalogCategory: { select: { id: true, name: true } },
  catalogSubcategory: { select: { id: true, name: true } },
  supplierProducts: {
    select: { price: true, currency: true, updatedAt: true, supplier: { select: { name: true } } },
    orderBy: { updatedAt: "desc" },
    take: 1,
  },
};

/** Preço de referência: o último preço de fornecedor registado para o produto. */
function withRef(p) {
  const sp = p.supplierProducts?.[0];
  const { supplierProducts, ...rest } = p;
  return {
    ...withUppercaseProductName(rest),
    precoRef: sp ? { valor: Number(sp.price), moeda: sp.currency, fornecedor: sp.supplier?.name || null, data: sp.updatedAt } : null,
  };
}
productRoutes.use(authRequired);

async function findNomenclatureConflict(name, excludeProductId = null) {
  const displayName = normalizeProductName(name);
  const key = normalizeSearchKey(name);
  if (!key) return null;

  const byName = await prisma.product.findFirst({
    where: {
      name: { equals: displayName, mode: "insensitive" },
      ...(excludeProductId ? { id: { not: excludeProductId } } : {}),
    },
    select: { id: true, name: true, sku: true },
  });
  if (byName) return byName;

  const alias = await prisma.productAlias.findUnique({
    where: { normalized: key },
    include: { product: { select: { id: true, name: true, sku: true } } },
  });
  if (alias?.product && alias.product.id !== excludeProductId) {
    return alias.product;
  }
  return null;
}

function nomenclatureConflictResponse(existing) {
  return {
    error: `Já existe este material no catálogo da Logística: ${existing.name}${existing.sku ? ` (${existing.sku})` : ""}.`,
    existingProduct: existing,
  };
}

const productAliasSelect = {
  id: true,
  alias: true,
  normalized: true,
};

// GET - Listar catálogo de produtos/materiais
productRoutes.get(
  "/",
  requirePermission("materiais", "view"),
  asyncHandler(async (req, res) => {
    const { category, search, includeInactive } = req.query;
    const showAll = String(includeInactive || "").toLowerCase() === "true";
    const items = await prisma.product.findMany({
      where: {
        ...(showAll ? {} : { active: true }),
        ...(category && { category }),
        ...productSearchWhere(search),
      },
      include: productListInclude,
      orderBy: { name: "asc" },
    });
    return res.json({ items: items.map(withRef) });
  })
);

productRoutes.get(
  "/tools",
  requirePermission("ferramentas", "view"),
  asyncHandler(async (_req, res) => {
    const items = await prisma.product.findMany({
      where: {
        active: true,
        category: { in: ["TOOL", "EQUIPMENT"] },
      },
      select: { id: true, name: true, sku: true, category: true, unit: true },
      orderBy: { name: "asc" },
    });
    return res.json({ items: items.map(withUppercaseProductName) });
  })
);

const ensureToolLocks = new Map();

function normalizeToolName(value) {
  return String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

function mapProductUnit(raw) {
  const t = String(raw || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
  if (!t) return "UN";
  if (t.startsWith("kg")) return "KG";
  if (t.startsWith("cx") || t.includes("caixa")) return "CX";
  if (t.startsWith("lt") || t === "l" || t.startsWith("litro")) return "L";
  if (t.startsWith("mt2") || t.includes("m2")) return "MT2";
  if (t.startsWith("mt3") || t.includes("m3")) return "MT3";
  if (t.startsWith("par")) return "PAR";
  if (t === "h" || t.startsWith("hora")) return "H";
  if (t.startsWith("dia")) return "DIA";
  if (t.startsWith("mes") || t.startsWith("mês")) return "MES";
  if (t.startsWith("ton") || t === "t") return "TON";
  if (t === "m" || t.startsWith("metro")) return "M";
  if (PRODUCT_UNITS.includes(t.toUpperCase())) return t.toUpperCase();
  return "UN";
}

async function findExistingTool(name) {
  const key = normalizeToolName(name);
  if (!key) return null;
  const items = await prisma.product.findMany({
    where: { category: { in: ["TOOL", "EQUIPMENT"] } },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
  });
  return items.find((p) => normalizeToolName(p.name) === key) || null;
}

function withEnsureToolLock(key, fn) {
  const prev = ensureToolLocks.get(key) || Promise.resolve();
  const run = prev.then(fn, fn).finally(() => {
    if (ensureToolLocks.get(key) === run) ensureToolLocks.delete(key);
  });
  ensureToolLocks.set(key, run);
  return run;
}

productRoutes.post(
  "/ensure-tool",
  requirePermissionOrLegacyRole("ferramentas", "manage", ["admin", "operador", "supervisor", "tecnico"]),
  asyncHandler(async (req, res) => {
    const body = z.object({
      name: z.string().trim().min(2),
      unit: z.string().optional().nullable(),
    }).parse(req.body);

    const name = normalizeProductName(body.name);
    const key = normalizeToolName(name);
    if (!key) {
      return res.status(400).json({ error: "Indique um nome de ferramenta válido." });
    }

    const result = await withEnsureToolLock(key, async () => {
      const existing = await findExistingTool(name);
      if (existing) {
        if (!existing.active) {
          const revived = await prisma.product.update({
            where: { id: existing.id },
            data: { active: true },
          });
          return { product: revived, created: false, revived: true };
        }
        return { product: existing, created: false, revived: false };
      }

      const created = await prisma.product.create({
        data: {
          name,
          category: "TOOL",
          unit: mapProductUnit(body.unit),
          minStock: 0,
        },
      });
      return { product: created, created: true, revived: false };
    });

    return res.status(result.created ? 201 : 200).json({
      ...withUppercaseProductName(result.product),
      created: result.created,
      revived: result.revived,
    });
  })
);

// ─── RG1 (protótipo v675): provisórios «Por Validar» e «Possíveis Duplicados» ───
const PV = require("../services/produtosValidacao");
const { requireAnyPermission } = require("../middlewares/auth");
/** O cliente Prisma só conhece os campos novos depois de `prisma generate`. */
const temProvisorio = () => Boolean(prisma.product?.fields?.provisional);
const semCampos = (res) => res.status(503).json({ error: "PRISMA_DESATUALIZADO", message: "Reinicie o servidor (prisma generate) para validar produtos." });
const quemE = (req) => req.user?.name || req.user?.email || "";

/** Produto novo criado num pedido por quem não gere o catálogo: fica provisório (PROV-0001…). */
productRoutes.post(
  "/provisorio",
  requireAnyPermission([
    ["pedidosExtras", "create"],
    ["materiais", "manage"],
  ]),
  asyncHandler(async (req, res) => {
    if (!temProvisorio()) return semCampos(res);
    const body = z
      .object({
        name: z.string().trim().min(2),
        unit: z.enum(PRODUCT_UNITS).default("UN"),
        kind: z.enum(["PRODUTO", "SERVICO"]).optional(),
        category: z.enum(["MATERIAL", "TOOL", "EQUIPMENT", "CONSUMABLE"]).optional(),
      })
      .parse(req.body);
    const name = normalizeProductName(body.name);
    const conflict = await findNomenclatureConflict(name);
    if (conflict) return res.status(409).json(nomenclatureConflictResponse(conflict));
    const codigos = (await prisma.product.findMany({ where: { sku: { startsWith: "PROV-" } }, select: { sku: true } })).map((x) => x.sku);
    const kind = body.kind || (body.category === "CONSUMABLE" ? "SERVICO" : "PRODUTO");
    const product = await prisma.product.create({
      data: {
        sku: PV.proximoProvisorio(codigos),
        name,
        unit: body.unit,
        kind,
        category: body.category || (kind === "SERVICO" ? "CONSUMABLE" : "MATERIAL"),
        minStock: 0,
        provisional: true,
        provisionalBy: quemE(req) || null,
        provisionalAt: new Date(),
        notes: `Criado num pedido por ${quemE(req) || "—"} — por validar pelas Compras.`,
      },
    });
    return res.status(201).json(product);
  })
);

/** Validar: deixa de ser provisório (pode receber o código definitivo). */
productRoutes.post(
  "/:id/validar",
  requirePermission("materiais", "manage"),
  asyncHandler(async (req, res) => {
    if (!temProvisorio()) return semCampos(res);
    const p = await prisma.product.findUnique({ where: { id: String(req.params.id) } });
    if (!p) return res.status(404).json({ error: "NOT_FOUND" });
    let sku = p.sku;
    if (/^PROV-/.test(sku || "")) sku = req.body?.sku ? String(req.body.sku).trim() : await proximoCodigo();
    try {
      const r = await prisma.product.update({ where: { id: p.id }, data: { provisional: false, sku, notes: [p.notes, `Validado por ${quemE(req) || "—"} em ${new Date().toISOString().slice(0, 10)}.`].filter(Boolean).join(" ") } });
      return res.json(r);
    } catch (error) {
      if (error.code === "P2002") return res.status(400).json({ error: "Esse código já está em uso." });
      throw error;
    }
  })
);

/** Recusar: o provisório fica inativo (os pedidos que o usam não mudam). */
productRoutes.post(
  "/:id/recusar",
  requirePermission("materiais", "manage"),
  asyncHandler(async (req, res) => {
    if (!temProvisorio()) return semCampos(res);
    const p = await prisma.product.findUnique({ where: { id: String(req.params.id) } });
    if (!p) return res.status(404).json({ error: "NOT_FOUND" });
    const motivo = String(req.body?.motivo || "").trim();
    const r = await prisma.product.update({ where: { id: p.id }, data: { active: false, provisional: false, notes: [p.notes, `Recusado por ${quemE(req) || "—"}${motivo ? `: ${motivo}` : ""}.`].filter(Boolean).join(" ") } });
    return res.json(r);
  })
);

/** Possíveis duplicados (pares com nomes parecidos ou o mesmo código). */
productRoutes.get(
  "/duplicados",
  requirePermission("materiais", "view"),
  asyncHandler(async (_req, res) => {
    const [L, s] = await Promise.all([
      prisma.product.findMany({ where: { active: true }, select: { id: true, sku: true, name: true, kind: true, unit: true, active: true } }),
      prisma.companySetting.findUnique({ where: { key: PV.IGNORAR_KEY } }),
    ]);
    const ign = Array.isArray(s?.value?.pares) ? s.value.pares : [];
    return res.json({ items: PV.duplicados(L, ign) });
  })
);

/** «Não são duplicados»: o par deixa de aparecer. */
productRoutes.post(
  "/duplicados/ignorar",
  requirePermission("materiais", "manage"),
  asyncHandler(async (req, res) => {
    const a = String(req.body?.a || "");
    const b = String(req.body?.b || "");
    if (!a || !b) return res.status(400).json({ error: "VALIDACAO" });
    const s = await prisma.companySetting.findUnique({ where: { key: PV.IGNORAR_KEY } });
    const pares = [...new Set([...(Array.isArray(s?.value?.pares) ? s.value.pares : []), PV.chavePar(a, b)])];
    await prisma.companySetting.upsert({
      where: { key: PV.IGNORAR_KEY },
      create: { key: PV.IGNORAR_KEY, value: { pares }, label: "Produtos — pares que não são duplicados", updatedById: req.user?.sub || null },
      update: { value: { pares }, updatedById: req.user?.sub || null },
    });
    return res.json({ ok: true });
  })
);

// GET - Ficha de um produto
productRoutes.get(
  "/:id",
  requirePermission("materiais", "view"),
  asyncHandler(async (req, res) => {
    if (["tools"].includes(req.params.id)) return res.status(404).json({ error: "Produto não encontrado." });
    const p = await prisma.product.findUnique({ where: { id: req.params.id }, include: productListInclude });
    if (!p) return res.status(404).json({ error: "Produto não encontrado." });
    return res.json(withRef(p));
  })
);

// POST - Criar produto
productRoutes.post(
  "/",
  requirePermission("materiais", "manage"),
  asyncHandler(async (req, res) => {
    const body = z.object({
      sku: z.string().trim().optional().nullable().transform(v => v === "" ? null : v),
      barcode: z.string().trim().optional().nullable().transform(v => v === "" ? null : v),
      name: z.string().min(2),
      description: z.string().optional().nullable(),
      category: z.enum(["MATERIAL", "TOOL", "EQUIPMENT", "CONSUMABLE"]).optional(),
      unit: z.enum(PRODUCT_UNITS),
      minStock: z.number().default(0),
      ...fichaSchema,
    }).parse(req.body);

    body.name = normalizeProductName(body.name);
    // Um serviço não entra em stock: fica na categoria de stock «consumível».
    if (!body.category) body.category = body.kind === "SERVICO" ? "CONSUMABLE" : "MATERIAL";
    if (!body.sku) body.sku = await proximoCodigo();
    const errCat = await validarCategorias(body);
    if (errCat) return res.status(400).json({ error: errCat });

    const conflict = await findNomenclatureConflict(body.name);
    if (conflict) {
      return res.status(409).json(nomenclatureConflictResponse(conflict));
    }

    try {
      const product = await prisma.product.create({
        data: body,
      });
      return res.status(201).json(product);
    } catch (error) {
      if (error.code === 'P2002') {
        const target = error.meta?.target || [];
        if (target.includes('sku')) {
          return res.status(400).json({ error: "O SKU inserido já está em uso." });
        }
        if (target.includes('barcode')) {
          return res.status(400).json({ error: "O código de barras inserido já está em uso." });
        }
        return res.status(400).json({ error: "O SKU ou Código de Barras inserido já está em uso." });
      }
      throw error;
    }
  })
);

// PATCH - Editar produto
productRoutes.patch(
  "/:id",
  requirePermission("materiais", "manage"),
  asyncHandler(async (req, res) => {
    const { id } = req.params;
    const body = z.object({
      sku: z.string().trim().optional().nullable().transform(v => v === "" ? null : v),
      barcode: z.string().trim().optional().nullable().transform(v => v === "" ? null : v),
      name: z.string().optional(),
      description: z.string().optional().nullable(),
      category: z.enum(["MATERIAL", "TOOL", "EQUIPMENT", "CONSUMABLE"]).optional(),
      unit: z.enum(PRODUCT_UNITS).optional(),
      minStock: z.number().optional(),
      image: z.string().optional().nullable(),
      ...fichaSchema,
    }).parse(req.body);
    const errCat = await validarCategorias(body);
    if (errCat) return res.status(400).json({ error: errCat });

    if (body.name != null) {
      body.name = normalizeProductName(body.name);
      const conflict = await findNomenclatureConflict(body.name, id);
      if (conflict) {
        return res.status(409).json(nomenclatureConflictResponse(conflict));
      }
    }

    try {
      const updated = await prisma.product.update({
        where: { id },
        data: body,
      });
      return res.json(updated);
    } catch (error) {
      if (error.code === 'P2002') {
        const target = error.meta?.target || [];
        if (target.includes('sku')) {
          return res.status(400).json({ error: "O SKU inserido já está em uso." });
        }
        if (target.includes('barcode')) {
          return res.status(400).json({ error: "O código de barras inserido já está em uso." });
        }
        return res.status(400).json({ error: "O SKU ou Código de Barras inserido já está em uso." });
      }
      throw error;
    }
  })
);

// POST - Upload de imagem do produto
productRoutes.post(
  "/:id/photo",
  requirePermission("stock", "manage"),
  upload.single("photo"),
  asyncHandler(async (req, res) => {
    const { id } = req.params;
    if (!req.file) return res.status(400).json({ error: "NO_FILE_UPLOADED" });

    const product = await prisma.product.findUnique({ where: { id } });
    if (!product) return res.status(404).json({ error: "Produto não encontrado." });

    const extension = path.extname(req.file.originalname).toLowerCase() || ".jpg";
    const storagePath = `products/${id}/photo-${Date.now()}${extension}`;
    const storedPath = await uploadToSupabase(storagePath, req.file.buffer, req.file.mimetype);

    const updated = await prisma.product.update({
      where: { id },
      data: { image: storedPath },
      select: { id: true, name: true, image: true },
    });

    return res.json(updated);
  })
);

productRoutes.post(
  "/:id/aliases",
  requirePermission("materiais", "manage"),
  asyncHandler(async (req, res) => {
    const { id } = req.params;
    const { alias } = z.object({ alias: z.string().trim().min(2) }).parse(req.body);
    const product = await prisma.product.findUnique({ where: { id }, select: { id: true, name: true } });
    if (!product) return res.status(404).json({ error: "Produto não encontrado." });

    const displayAlias = String(alias).replace(/\s+/g, " ").trim();
    const normalized = normalizeSearchKey(displayAlias);
    if (!normalized) {
      return res.status(400).json({ error: "Indique um nome comercial válido." });
    }
    if (normalizeSearchKey(product.name) === normalized) {
      return res.status(400).json({ error: "Este nome já é a nomenclatura do catálogo." });
    }

    const conflict = await findNomenclatureConflict(displayAlias, id);
    if (conflict) {
      return res.status(409).json(nomenclatureConflictResponse(conflict));
    }

    const created = await prisma.productAlias.create({
      data: { productId: id, alias: displayAlias, normalized },
    });
    return res.status(201).json(created);
  })
);

productRoutes.delete(
  "/:id/aliases/:aliasId",
  requirePermission("materiais", "manage"),
  asyncHandler(async (req, res) => {
    const { id, aliasId } = req.params;
    const existing = await prisma.productAlias.findFirst({
      where: { id: String(aliasId), productId: String(id) },
    });
    if (!existing) return res.status(404).json({ error: "Nome comercial não encontrado." });
    await prisma.productAlias.delete({ where: { id: existing.id } });
    return res.json({ ok: true });
  })
);

// DELETE - Eliminar produto (ou arquivar se tiver hist?rico de movimentos)
productRoutes.delete(
  "/:id",
  requirePermission("materiais", "manage"),
  asyncHandler(async (req, res) => {
    const { id } = req.params;

    const product = await prisma.product.findUnique({
      where: { id },
      include: {
        _count: {
          select: {
            items: true,
            movements: true,
            dailyPlanMaterials: true,
            projectPlans: true,
          },
        },
        stock: { select: { id: true, quantity: true } },
      },
    });

    if (!product) {
      return res.status(404).json({ error: "Produto não encontrado." });
    }

    const { items, movements, dailyPlanMaterials, projectPlans } = product._count;
    const stockWithQty = product.stock.filter((s) => Number(s.quantity || 0) > 0);
    const reasons = {};

    if (items > 0) reasons.items = items;
    if (stockWithQty.length > 0) reasons.stockPositive = stockWithQty.length;
    if (movements > 0) reasons.movements = movements;

    if (items > 0 || stockWithQty.length > 0) {
      const parts = [];
      if (items > 0) parts.push(`${items} ativo(s) vinculado(s)`);
      if (stockWithQty.length > 0) {
        parts.push(`stock positivo em ${stockWithQty.length} armazém(ns)`);
      }
      return res.status(400).json({
        error: `Não pode eliminar: ${parts.join("; ")}.`,
        reasons,
      });
    }

    const result = await prisma.$transaction(async (tx) => {
      await tx.warehouseStock.deleteMany({ where: { productId: id } });
      if (dailyPlanMaterials > 0) {
        await tx.dailyPlanMaterial.deleteMany({ where: { productId: id } });
      }
      if (projectPlans > 0) {
        await tx.projectMaterialPlan.deleteMany({ where: { productId: id } });
      }

      if (movements > 0) {
        await tx.product.update({
          where: { id },
          data: { active: false },
        });
        return { archived: true };
      }

      await tx.product.delete({ where: { id } });
      return { archived: false };
    });

    if (result.archived) {
      return res.json({
        success: true,
        archived: true,
        message:
          "Produto arquivado (mantém histórico de movimentos). Deixou de aparecer no catálogo.",
      });
    }

    return res.json({ success: true, archived: false });
  })
);

module.exports = { productRoutes };
