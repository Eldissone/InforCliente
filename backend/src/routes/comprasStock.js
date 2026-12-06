/**
 * Área Compras e Stock — os ecrãs do `NAV_COMP` do protótipo que a app ainda
 * não tinha:
 *   GET /compras-stock/comparisons        C2 Mapas Comparativos
 *   GET /compras-stock/prices             C3 Base de Preços
 *   GET /compras-stock/commitments        C5 Compromissos Pendentes
 *   GET /compras-stock/supplier-accounts  C6 Conta Corrente de Fornecedores
 *        (?fornecedor=<chave> devolve o extrato desse fornecedor)
 *   GET /compras-stock/stock              S3 Stock por Armazém
 *   GET /compras-stock/movements          S4 Movimentos de Armazém
 *
 * Os restantes (cotações, fornecedores, requisições, entregas, armazéns,
 * ferramentas) já têm ecrã e API próprios.
 */

const express = require("express");
const { prisma } = require("../db");
const { asyncHandler } = require("../utils/http");
const { authRequired, requireAnyPermission } = require("../middlewares/auth");
const {
  buildPayables,
  loadGeneralPurchasePayables,
  loadGeneralExtraPayables,
  loadRecentPayments,
} = require("./finance");
const { z } = require("zod");
const PT = require("../services/purchase/purchaseTotals");
const A = require("../services/compras/aggregates");

const SUPPLIER_NOTES_KEY = "fornecedores.notas_saldos";

async function readSupplierNotes() {
  const row = await prisma.companySetting.findUnique({ where: { key: SUPPLIER_NOTES_KEY } }).catch(() => null);
  return Array.isArray(row?.value) ? row.value : [];
}

async function writeSupplierNotes(list) {
  await prisma.companySetting.upsert({
    where: { key: SUPPLIER_NOTES_KEY },
    create: { key: SUPPLIER_NOTES_KEY, value: list, label: "Conta Corrente Fornecedores — Notas e Saldos Iniciais" },
    update: { value: list },
  });
}

const comprasStockRoutes = express.Router();
comprasStockRoutes.use(authRequired);

const viewStock = requireAnyPermission([
  ["stock", "view"],
  ["logistica", "view"],
  ["financeiro", "view"],
]);
const viewPurchases = requireAnyPermission([
  ["stock", "view"],
  ["logistica", "view"],
  ["financeiro", "view"],
]);

async function allPayables() {
  const [p, gp, ge] = await Promise.all([buildPayables(), loadGeneralPurchasePayables(), loadGeneralExtraPayables()]);
  return [...p, ...gp, ...ge];
}

comprasStockRoutes.get(
  "/comparisons",
  viewPurchases,
  asyncHandler(async (req, res) => {
    const desde = new Date();
    desde.setMonth(desde.getMonth() - Math.min(36, Math.max(1, Number(req.query.meses) || 12)));
    const needs = await prisma.workNeed.findMany({
      where: { quotes: { some: {} }, status: { not: "REJECTED" }, date: { gte: desde } },
      orderBy: { date: "desc" },
      take: 500,
      select: {
        id: true,
        description: true,
        quantity: true,
        unit: true,
        status: true,
        date: true,
        createdAt: true,
        project: { select: { code: true, name: true } },
        costCenter: { select: { name: true } },
        quotes: {
          select: {
            id: true,
            supplierId: true,
            quotedPrice: true,
            quantity: true,
            totalValue: true,
            netTotal: true,
            currency: true,
            creditTermDays: true,
            expectedReceiptDate: true,
            selected: true,
            proformaUrl: true,
            supplier: { select: { name: true } },
          },
        },
      },
    });
    return res.json(A.buildComparisons(needs));
  })
);

comprasStockRoutes.get(
  "/prices",
  viewPurchases,
  asyncHandler(async (_req, res) => {
    const [supplierProducts, quotes] = await Promise.all([
      prisma.supplierProduct.findMany({
        include: {
          supplier: { select: { id: true, name: true } },
          product: { select: { sku: true, name: true, unit: true, category: true } },
        },
      }),
      prisma.needQuote.findMany({
        where: { selected: true },
        orderBy: { updatedAt: "desc" },
        take: 2000,
        select: {
          id: true,
          supplierId: true,
          quotedPrice: true,
          quantity: true,
          totalValue: true,
          currency: true,
          vatPercent: true,
          creditTermDays: true,
          createdAt: true,
          updatedAt: true,
          supplier: { select: { id: true, name: true } },
          supplierProduct: { select: { name: true, unit: true } },
          need: {
            select: { description: true, unit: true, quantity: true, project: { select: { code: true } } },
          },
        },
      }),
    ]);
    return res.json(A.buildPriceBase({ supplierProducts, quotes }));
  })
);

comprasStockRoutes.get(
  "/commitments",
  viewPurchases,
  asyncHandler(async (_req, res) => {
    const [requisitions, payables] = await Promise.all([
      prisma.materialRequisition.findMany({
        where: { status: { in: ["SUBMETIDA", "APROVADA", "PARCIAL"] }, purchaseOrderId: null },
        select: {
          id: true,
          number: true,
          status: true,
          createdAt: true,
          projectId: true,
          justification: true,
          purchaseOrderId: true,
          project: { select: { code: true, name: true } },
          items: {
            select: { description: true, quantity: true, fulfilledQuantity: true, estimatedUnitPrice: true },
          },
        },
      }),
      allPayables(),
    ]);
    return res.json(A.buildCommitments({ requisitions, payables }));
  })
);

const editFinance = requireAnyPermission([
  ["financeiro", "edit"],
  ["fornecedores", "edit"],
]);

comprasStockRoutes.get(
  "/supplier-accounts",
  viewPurchases,
  asyncHandler(async (req, res) => {
    const moeda = String(req.query.moeda || "AOA").toUpperCase();
    const [payables, payments, suppliers, rawOrders, notes] = await Promise.all([
      allPayables(),
      loadRecentPayments(365),
      prisma.supplier.findMany({ select: { id: true, name: true, nif: true, profile: true } }),
      prisma.purchaseOrder.findMany({
        where: { deletedAt: null, type: "PEDIDO", status: { in: ["APROVADO", "EM_PAGAMENTO", "CONCLUIDO"] } },
        select: {
          id: true,
          number: true,
          description: true,
          currency: true,
          supplierId: true,
          supplierName: true,
          requestType: true,
          typeData: true,
          createdAt: true,
          dueDate: true,
          items: true,
          project: { select: { code: true, name: true } },
          requisition: { select: { quotedValue: true, attachments: { select: { fileName: true, url: true } } } },
          paymentPlan: { select: { installments: { select: { id: true, amount: true, paidAt: true, status: true, notes: true } } } },
        },
      }),
      readSupplierNotes(),
    ]);
    const orders = rawOrders.map((o) => {
      const t = PT.orderTotals(o);
      return {
        ...o,
        base: t.base,
        vat: t.vat,
        withheld: t.withheld,
        total: t.total,
        installments: o.paymentPlan?.installments || [],
      };
    });
    const input = { payables, payments, suppliers, orders, notes };
    if (req.query.fornecedor) {
      const ext = A.supplierStatement(input, String(req.query.fornecedor), moeda);
      if (!ext) return res.status(404).json({ error: "FORNECEDOR_SEM_MOVIMENTOS" });
      return res.json(ext);
    }
    return res.json({ ...A.buildSupplierAccounts(input, moeda), suppliers: suppliers.map((s) => ({ id: s.id, name: s.name, nif: s.nif })) });
  })
);

comprasStockRoutes.post(
  "/supplier-notes",
  editFinance,
  asyncHandler(async (req, res) => {
    const body = z
      .object({
        tipo: z.enum(["NC", "ND", "SI"]),
        sentido: z.enum(["DIVIDA_FORN", "CREDITO_NOSSO"]).optional(),
        fornecedorId: z.string().nullable().optional(),
        fornecedor: z.string().trim().min(1),
        num: z.string().trim().nullable().optional(),
        data: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        venc: z.string().nullable().optional(),
        valor: z.number().positive(),
        moeda: z.string().default("AOA"),
        motivo: z.string().trim().nullable().optional(),
        pedidoNum: z.string().trim().nullable().optional(),
      })
      .parse(req.body);
    const list = await readSupplierNotes();
    const item = {
      id: `ncf_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      ...body,
      moeda: String(body.moeda || "AOA").toUpperCase(),
      createdAt: new Date().toISOString(),
      createdBy: req.user?.name || req.user?.email || null,
    };
    list.push(item);
    await writeSupplierNotes(list);
    return res.status(201).json({ item });
  })
);

comprasStockRoutes.delete(
  "/supplier-notes/:id",
  editFinance,
  asyncHandler(async (req, res) => {
    const list = await readSupplierNotes();
    const next = list.filter((x) => x.id !== req.params.id);
    await writeSupplierNotes(next);
    return res.json({ ok: true });
  })
);

comprasStockRoutes.get(
  "/stock",
  viewStock,
  asyncHandler(async (_req, res) => {
    const [rows, warehouses] = await Promise.all([
      prisma.warehouseStock.findMany({
        where: { quantity: { gt: 0 } },
        include: {
          product: { select: { sku: true, name: true, category: true, unit: true, minStock: true } },
          warehouse: { select: { id: true, name: true, type: true, active: true, project: { select: { code: true } } } },
        },
      }),
      prisma.warehouse.findMany({
        where: { active: true },
        select: { id: true, name: true, type: true },
        orderBy: { name: "asc" },
      }),
    ]);
    return res.json({ ...A.buildStockByWarehouse(rows), armazens: warehouses });
  })
);

// Stock › Armazéns (protótipo `V.sarmg`): cartões por armazém, ativos e inativos. Só leitura.
comprasStockRoutes.get(
  "/armazens",
  viewStock,
  asyncHandler(async (_req, res) => {
    const agora = new Date();
    const inicioMes = new Date(agora.getFullYear(), agora.getMonth(), 1);
    const inicioDia = new Date(agora.getFullYear(), agora.getMonth(), agora.getDate());
    const [rows, warehouses, mes, hoje] = await Promise.all([
      prisma.warehouseStock.findMany({
        where: { quantity: { gt: 0 } },
        include: { product: { select: { sku: true, name: true, category: true, unit: true, minStock: true } } },
      }),
      prisma.warehouse.findMany({
        select: { id: true, name: true, type: true, active: true, location: true, responsible: true, project: { select: { code: true, name: true } } },
      }),
      prisma.stockMovement.groupBy({ by: ["warehouseId"], where: { createdAt: { gte: inicioMes } }, _count: { _all: true } }),
      prisma.stockMovement.groupBy({ by: ["warehouseId"], where: { createdAt: { gte: inicioDia } }, _count: { _all: true } }),
    ]);
    const conta = (g) => new Map(g.map((x) => [x.warehouseId, x._count._all]));
    const { items } = A.buildStockByWarehouse(rows);
    return res.json(A.buildWarehouseCards(warehouses, items, conta(mes), conta(hoje)));
  })
);

const MOVE_TYPES = ["ENTRY", "EXIT", "TRANSFER_IN", "TRANSFER_OUT", "ADJUSTMENT", "LOSS", "ALLOCATION", "RETURN"];

comprasStockRoutes.get(
  "/movements",
  viewStock,
  asyncHandler(async (req, res) => {
    const where = {};
    const tipo = String(req.query.tipo || "").toUpperCase();
    if (MOVE_TYPES.includes(tipo)) where.type = tipo;
    if (req.query.armazem) where.warehouseId = String(req.query.armazem);
    const mes = String(req.query.mes || "");
    if (/^\d{4}-\d{2}$/.test(mes)) {
      const [y, m] = mes.split("-").map(Number);
      where.createdAt = { gte: new Date(y, m - 1, 1), lt: new Date(y, m, 1) };
    }
    const q = String(req.query.q || "").trim();
    if (q) {
      where.OR = [
        { product: { name: { contains: q, mode: "insensitive" } } },
        { product: { sku: { contains: q, mode: "insensitive" } } },
        { reference: { contains: q, mode: "insensitive" } },
        { notes: { contains: q, mode: "insensitive" } },
        { costDocNumber: { contains: q, mode: "insensitive" } },
      ];
    }
    const limit = Math.min(1000, Math.max(50, Number(req.query.limit) || 300));
    const [rows, warehouses] = await Promise.all([
      prisma.stockMovement.findMany({
        where,
        orderBy: { createdAt: "desc" },
        take: limit + 1,
        select: {
          id: true,
          type: true,
          quantity: true,
          notes: true,
          reference: true,
          createdAt: true,
          unitCost: true,
          totalValue: true,
          costDocNumber: true,
          userId: true,
          ownerId: true,
          product: { select: { sku: true, name: true, unit: true } },
          warehouse: { select: { id: true, name: true, type: true } },
          project: { select: { code: true, name: true } },
          requisition: { select: { number: true } },
        },
      }),
      prisma.warehouse.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } }),
    ]);
    const more = rows.length > limit;
    const list = rows.slice(0, limit);
    const userIds = [...new Set(list.map((m) => m.userId).filter(Boolean))];
    const users = userIds.length
      ? await prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, name: true, email: true } })
      : [];
    const userName = new Map(users.map((u) => [u.id, u.name || u.email]));
    const items = list.map((m) => {
      const q = Number(m.quantity || 0);
      const v = m.totalValue != null ? Number(m.totalValue) : m.unitCost != null ? q * Number(m.unitCost) : null;
      return {
        id: m.id,
        data: m.createdAt,
        tipo: m.type,
        produto: m.product?.name || "—",
        codigo: m.product?.sku || null,
        un: m.product?.unit ? String(m.product.unit).toLowerCase() : "",
        quantidade: q,
        armazem: m.warehouse?.name || "—",
        armazemId: m.warehouse?.id || null,
        obra: m.project?.code || null,
        referencia: m.reference || m.requisition?.number || m.costDocNumber || null,
        notas: m.notes || null,
        valor: v != null ? Math.round(v * 100) / 100 : null,
        por: userName.get(m.userId) || null,
      };
    });
    return res.json({ items, mais: more, limite: limit, armazens: warehouses });
  })
);

// ─── Operações de armazém: Entrada / Inventário Inicial, Transferência, Saída / Consumo, Devolução, Inventário ───
const OP = require("../services/stock/operacoes");
const gereStock = requireAnyPermission([
  ["stock", "manage"],
  ["logistica", "edit"],
]);

/** As listas do formulário: armazéns ativos, produtos (não serviços) e obras ativas. `?armazem=` traz o stock desse armazém. */
comprasStockRoutes.get(
  "/operacoes/opcoes",
  viewStock,
  asyncHandler(async (req, res) => {
    const [armazens, produtos, obras, stock] = await Promise.all([
      prisma.warehouse.findMany({ where: { active: true }, select: { id: true, name: true, type: true, project: { select: { code: true } } }, orderBy: { name: "asc" } }),
      prisma.product.findMany({ where: { active: true, kind: { not: "SERVICO" } }, select: { id: true, sku: true, name: true, unit: true }, orderBy: { name: "asc" }, take: 5000 }),
      prisma.project.findMany({ where: { active: true }, select: { id: true, code: true, name: true }, orderBy: { code: "asc" } }),
      req.query.armazem
        ? prisma.warehouseStock.findMany({ where: { warehouseId: String(req.query.armazem), ownerId: null }, select: { productId: true, quantity: true, avgCost: true } })
        : [],
    ]);
    return res.json({
      armazens,
      produtos,
      obras,
      stock: stock.map((x) => ({ produtoId: x.productId, quantidade: Number(x.quantity), custoMedio: x.avgCost === null ? null : Number(x.avgCost) })),
      tipos: OP.TIPOS,
    });
  })
);

comprasStockRoutes.post(
  "/operacoes",
  gereStock,
  asyncHandler(async (req, res) => {
    const b = req.body || {};
    let plano;
    try {
      let atual = new Map();
      if (b.tipo === "INVENTARIO" && b.armazemId) {
        const st = await prisma.warehouseStock.findMany({ where: { warehouseId: String(b.armazemId), ownerId: null }, select: { productId: true, quantity: true } });
        atual = new Map(st.map((x) => [x.productId, Number(x.quantity)]));
      }
      plano = OP.planear(b, { atual });
    } catch (e) {
      return res.status(e.status || 400).json({ error: "VALIDACAO", message: e.message });
    }
    if (!plano.length) return res.json({ ok: true, movimentos: 0, avisos: ["A contagem é igual ao que o sistema tem: não há nada a acertar."] });
    const ids = [...new Set(plano.map((p) => p.warehouseId))];
    const ativos = await prisma.warehouse.count({ where: { id: { in: ids }, active: true } });
    if (ativos !== ids.length) return res.status(400).json({ error: "ARMAZEM", message: "Um dos armazéns não existe ou está inativo." });
    const r = await prisma.$transaction((tx) => OP.executar(tx, plano, req.user.sub));
    return res.status(201).json({ ok: true, movimentos: r.movimentos.length, avisos: r.avisos });
  })
);

// ─── S6 Armazéns e Categorias: que categorias entram em stock e a data de arranque ───
const SC = require("../services/stock/stockConfig");

comprasStockRoutes.get(
  "/config",
  viewStock,
  asyncHandler(async (_req, res) => {
    const [s, cats, armazens, nProd] = await Promise.all([
      prisma.companySetting.findUnique({ where: { key: SC.KEY } }),
      prisma.catalogCategory.findMany({ where: { active: true, parentId: null, kind: "PRODUTO" }, select: { id: true, name: true }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }] }),
      prisma.warehouse.findMany({ where: { active: true }, select: { id: true, name: true, type: true, location: true, responsible: true, project: { select: { code: true } } }, orderBy: { name: "asc" } }),
      prisma.product.groupBy({ by: ["catalogCategoryId"], where: { active: true }, _count: { _all: true } }),
    ]);
    const c = SC.config(s?.value);
    const np = new Map(nProd.map((x) => [x.catalogCategoryId, x._count._all]));
    // Sem categorias no catálogo (RG2), servem as categorias de base dos produtos
    let lista = cats.map((k) => ({ id: k.id, nome: k.name, produtos: np.get(k.id) || 0 }));
    if (!lista.length) {
      const base = await prisma.product.groupBy({ by: ["category"], where: { active: true, kind: { not: "SERVICO" } }, _count: { _all: true } });
      const nb = new Map(base.map((x) => [x.category, x._count._all]));
      lista = Object.entries(SC.CATEGORIAS_BASE).map(([k, nome]) => ({ id: `BASE:${k}`, nome, produtos: nb.get(k) || 0, base: true }));
    }
    return res.json({
      desde: c.desde,
      tipos: SC.TIPOS,
      armazens,
      categoriasDoCatalogo: cats.length > 0,
      categorias: lista.map((k) => ({ ...k, tipo: c.cats[k.id]?.tipo || "", armazemId: c.cats[k.id]?.armazemId || "" })),
      sugestoes: Object.fromEntries(SC.TIPOS.map((t) => [t.k, SC.armazemSugerido(t.k, armazens)])),
      hist: c.hist.slice(-30).reverse(),
    });
  })
);

comprasStockRoutes.put(
  "/config",
  gereStock,
  asyncHandler(async (req, res) => {
    const s = await prisma.companySetting.findUnique({ where: { key: SC.KEY } });
    const ids = Object.keys(req.body?.cats || {});
    const nomes = {
      ...Object.fromEntries(Object.entries(SC.CATEGORIAS_BASE).map(([k, n]) => [`BASE:${k}`, n])),
      ...Object.fromEntries((ids.length ? await prisma.catalogCategory.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } }) : []).map((k) => [k.id, k.name])),
    };
    let value;
    try {
      value = SC.alterar(s?.value, { desde: req.body?.desde, cats: req.body?.cats }, req.user?.name || req.user?.email || "", nomes);
    } catch (e) {
      return res.status(e.status || 400).json({ error: "VALIDACAO", message: e.message });
    }
    await prisma.companySetting.upsert({ where: { key: SC.KEY }, create: { key: SC.KEY, value, label: "Stock — Armazéns e Categorias" }, update: { value } });
    return res.json({ ok: true });
  })
);

// ─── S5 Ferramentas e Equipamentos: cada unidade — local, responsável, transferências, avarias, baixas ───
const FER = require("../services/stock/ferramentas");
const viewTools = requireAnyPermission([
  ["ferramentas", "view"],
  ["stock", "view"],
]);
const editTools = requireAnyPermission([
  ["ferramentas", "edit"],
  ["stock", "manage"],
]);

comprasStockRoutes.get(
  "/ferramentas",
  viewTools,
  asyncHandler(async (_req, res) => {
    const [items, armazens, obras] = await Promise.all([
      prisma.item.findMany({
        include: {
          product: { select: { id: true, name: true, sku: true, category: true } },
          warehouse: { select: { id: true, name: true, type: true, project: { select: { id: true, code: true, referencia: true, name: true } } } },
          responsible: { select: { name: true } },
        },
        orderBy: { updatedAt: "desc" },
        take: 5000,
      }),
      prisma.warehouse.findMany({ where: { active: true }, select: { id: true, name: true, type: true, projectId: true }, orderBy: { name: "asc" } }),
      prisma.project.findMany({ where: { active: true }, select: { id: true, code: true, referencia: true, name: true }, orderBy: { code: "asc" } }),
    ]);
    const L = items.map((i) => ({
      id: i.id,
      codigo: i.internalTag || i.serialNumber || i.product?.sku || "",
      serie: i.serialNumber || null,
      produto: i.product?.name || "—",
      categoria: i.product?.category || null,
      estado: i.status,
      estadoLbl: FER.ESTADO[i.status] || i.status,
      grupo: FER.grupo(i.status),
      armazemId: i.warehouseId,
      local: i.warehouse ? (i.warehouse.project ? `Obra ${i.warehouse.project.referencia || i.warehouse.project.code}` : i.warehouse.name) : "—",
      obraId: i.projectId || i.warehouse?.project?.id || null,
      responsavel: i.responsibleName || i.responsible?.name || null,
      // as marcas internas (ex.: «dailyPlan:<id>») não são notas para ler
      nota: i.lastStatusNote && !/^[a-zA-Z]+:[a-z0-9]{10,}$/.test(i.lastStatusNote) ? i.lastStatusNote : null,
      desde: i.assignedAt || i.updatedAt,
      historico: Array.isArray(i.history) ? i.history.slice().reverse() : [],
    }));
    const n = (g) => L.filter((x) => x.grupo === g).length;
    return res.json({ items: L, contagem: { uso: n("uso"), avariadas: n("avariadas"), abatidas: n("abatidas"), todas: L.length }, armazens, obras });
  })
);

comprasStockRoutes.post(
  "/ferramentas/:id/acao",
  editTools,
  asyncHandler(async (req, res) => {
    const item = await prisma.item.findUnique({ where: { id: req.params.id }, include: { warehouse: { select: { name: true, project: { select: { code: true, referencia: true } } } } } });
    if (!item) return res.status(404).json({ error: "NOT_FOUND" });
    const b = req.body || {};
    let armazemDaObra = null;
    let destinoNome = "";
    if (b.obraId) {
      const w = await prisma.warehouse.findFirst({ where: { projectId: String(b.obraId), active: true }, select: { id: true, project: { select: { code: true, referencia: true } } } });
      armazemDaObra = w?.id || null;
      destinoNome = w ? `Obra ${w.project?.referencia || w.project?.code || ""}`.trim() : "";
    } else if (b.armazemId) {
      const w = await prisma.warehouse.findUnique({ where: { id: String(b.armazemId) }, select: { name: true, active: true } });
      if (!w || !w.active) return res.status(400).json({ error: "ARMAZEM", message: "O armazém não existe ou está inativo." });
      destinoNome = w.name;
    }
    const origem = item.warehouse ? (item.warehouse.project ? `Obra ${item.warehouse.project.referencia || item.warehouse.project.code}` : item.warehouse.name) : "—";
    let r;
    try {
      r = FER.aplicar(item, { ...b, armazemDaObra }, { origem, destino: destinoNome });
    } catch (e) {
      return res.status(e.status || 400).json({ error: "VALIDACAO", message: e.message });
    }
    const quem = req.user?.name || req.user?.email || "";
    await prisma.item.update({ where: { id: item.id }, data: { ...r.data, history: FER.juntar(item.history, r.registo, quem) } });
    return res.json({ ok: true, estado: r.data.status || item.status });
  })
);

// ─── Receções / Entradas por Confirmar (plano v746 Fase D) ───
const RC = require("../services/stock/rececoes");
const DOCS = require("../services/finance/documentos");
const { applyMovement } = require("../services/stock/stockCost");

/** Os pedidos de compra pagos, com o que é preciso para as receções. */
async function dadosRececoes(soPedidoId = null) {
  const [cfgRow, pedidos, produtos, armObras] = await Promise.all([
    prisma.companySetting.findUnique({ where: { key: SC.KEY } }),
    prisma.purchaseOrder.findMany({
      where: { deletedAt: null, status: { in: RC.PAGOS }, requestType: { in: RC.TIPOS_COMPRA }, ...(soPedidoId ? { id: soPedidoId } : {}) },
      include: { items: true, paymentPlan: { include: { installments: { where: { status: "PAGO" }, select: { paidAt: true } } } }, requisition: { include: { attachments: { select: { id: true, fileName: true } } } } },
      orderBy: { createdAt: "desc" },
      take: soPedidoId ? 1 : 3000,
    }),
    prisma.product.findMany({ where: { active: true, kind: { not: "SERVICO" } }, select: { id: true, sku: true, name: true, unit: true, category: true, catalogCategoryId: true } }),
    prisma.warehouse.findMany({ where: { active: true, projectId: { not: null } }, select: { id: true, projectId: true } }),
  ]);
  const porCodigo = new Map(produtos.filter((p) => p.sku).map((p) => [RC.norm(p.sku), p]));
  const porNome = new Map(produtos.map((p) => [RC.norm(p.name), p]));
  const arm = new Map(armObras.map((w) => [w.projectId, w.id]));
  const P = pedidos.map((o) => {
    const meta = new Map((Array.isArray(o.typeData?.faturas) ? o.typeData.faturas : []).map((f) => [f.attId, f]));
    const pagos = (o.paymentPlan?.installments || []).map((i) => (i.paidAt ? i.paidAt.toISOString().slice(0, 10) : null)).filter(Boolean).sort();
    return {
      id: o.id,
      number: o.number,
      status: o.status,
      requestType: o.requestType,
      projectId: o.projectId,
      supplierName: o.supplierName,
      pagoEm: pagos[0] || null,
      temFatura: (o.requisition?.attachments || []).some((a) => ["Fatura", "Autofaturação"].includes(DOCS.tipoDoAnexo(a.fileName, meta.get(a.id)))),
      items: o.items.map((i) => ({ ...i, quantity: Number(i.quantity), unitPrice: Number(i.unitPrice || 0), discountPercent: Number(i.discountPercent || 0), receivedQuantity: Number(i.receivedQuantity || 0) })),
    };
  });
  return { cfg: cfgRow?.value || null, pedidos: P, porCodigo, porNome, armazemDaObra: (id) => arm.get(id) || null, produtos };
}

comprasStockRoutes.get(
  "/rececoes",
  viewStock,
  asyncHandler(async (_req, res) => {
    const D = await dadosRececoes();
    const linhas = RC.pendentes(D.pedidos, D);
    const armazens = await prisma.warehouse.findMany({ where: { active: true }, select: { id: true, name: true, type: true, project: { select: { code: true, referencia: true } } }, orderBy: { name: "asc" } });
    return res.json({
      desde: SC.config(D.cfg).desde,
      linhas,
      armazens,
      produtos: D.produtos.map((p) => ({ id: p.id, sku: p.sku, name: p.name, unit: p.unit })),
      contagem: { comProduto: linhas.filter((l) => l.produtoId).length, porLigar: linhas.filter((l) => !l.produtoId).length, semFatura: linhas.filter((l) => l.precisaFatura).length },
    });
  })
);

comprasStockRoutes.post(
  "/rececoes/:itemId/entrada",
  gereStock,
  asyncHandler(async (req, res) => {
    const it = await prisma.purchaseOrderItem.findUnique({ where: { id: req.params.itemId }, select: { id: true, purchaseOrderId: true, receptions: true, receivedQuantity: true } });
    if (!it) return res.status(404).json({ error: "NOT_FOUND" });
    const D = await dadosRececoes(it.purchaseOrderId);
    const linha = RC.pendentes(D.pedidos, D).find((l) => l.itemId === it.id);
    let e;
    try {
      e = RC.validarEntrada(linha, req.body || {});
    } catch (er) {
      return res.status(er.status || 400).json({ error: "VALIDACAO", message: er.message });
    }
    const w = await prisma.warehouse.findUnique({ where: { id: e.armazemId }, select: { id: true, name: true, active: true, projectId: true } });
    if (!w || !w.active) return res.status(400).json({ error: "ARMAZEM", message: "O armazém não existe ou está inativo." });
    const quem = req.user?.name || req.user?.email || "";
    const r = await prisma.$transaction(async (tx) => {
      const mv = await applyMovement({ warehouseId: w.id, productId: e.produtoId, type: "ENTRY", quantity: e.quantidade, unitCost: linha.custo, client: tx });
      const mov = await tx.stockMovement.create({
        data: {
          type: "ENTRY",
          quantity: e.quantidade,
          productId: e.produtoId,
          warehouseId: w.id,
          projectId: w.projectId || linha.projectId || null,
          userId: req.user.sub,
          reference: linha.pedido,
          notes: [`Receção do pedido ${linha.pedido}`, linha.fornecedor, e.guia ? `guia ${e.guia}` : null].filter(Boolean).join(" · "),
          unitCost: mv.unitCost,
          totalValue: mv.totalValue,
          ...(e.data ? { createdAt: new Date(`${e.data}T12:00:00Z`) } : {}),
        },
      });
      const recs = [...(Array.isArray(it.receptions) ? it.receptions : []), { d: new Date().toISOString(), q: e.quantidade, armazemId: w.id, armazem: w.name, movId: mov.id, guia: e.guia, por: quem }];
      await tx.purchaseOrderItem.update({ where: { id: it.id }, data: { receivedQuantity: Number(it.receivedQuantity) + e.quantidade, receptions: recs } });
      return { mov, aviso: mv.warning };
    });
    return res.status(201).json({ ok: true, movimento: r.mov.id, aviso: r.aviso || null });
  })
);

comprasStockRoutes.post(
  "/rececoes/:itemId/nao-entra",
  gereStock,
  asyncHandler(async (req, res) => {
    const motivo = String(req.body?.motivo || "").trim();
    if (!motivo) return res.status(400).json({ error: "VALIDACAO", message: "Diga porque não entra em stock (ex.: consumido logo, devolvido ao fornecedor)." });
    const it = await prisma.purchaseOrderItem.findUnique({ where: { id: req.params.itemId }, select: { id: true } });
    if (!it) return res.status(404).json({ error: "NOT_FOUND" });
    await prisma.purchaseOrderItem.update({ where: { id: it.id }, data: { receptionSkip: `${motivo} (${req.user?.name || ""}, ${new Date().toISOString().slice(0, 10)})` } });
    return res.json({ ok: true });
  })
);

module.exports = { comprasStockRoutes };
