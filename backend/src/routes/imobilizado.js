/**
 * S4 / RG7 Imobilizado (protótipo v451) — `/finance/imobilizado`.
 *
 * Registo dos bens, classes e valor mínimo (CompanySetting «finance.imobilizado_cfg»),
 * plano de amortização de cada bem e Mapa de Amortizações por ano. As contas estão em
 * `services/finance/imobilizado.js`. Ver: `financeiro:view`; gravar: `financeiro:edit`.
 */

const express = require("express");
const { z } = require("zod");
const { prisma } = require("../db");
const { authRequired, requirePermission } = require("../middlewares/auth");
const { asyncHandler } = require("../utils/http");
const IM = require("../services/finance/imobilizado");

const router = express.Router();
router.use(authRequired);
const ver = requirePermission("financeiro", "view");
const editar = requirePermission("financeiro", "edit");

// O cliente Prisma só conhece a tabela depois de `prisma generate` (com o servidor parado).
router.use((req, res, next) => {
  if (!prisma.fixedAsset) return res.status(503).json({ error: "PRISMA_DESATUALIZADO", message: "Reinicie o servidor (prisma generate) para usar o Imobilizado." });
  next();
});

const quem = (req) => req.user?.name || req.user?.email || "";
const dia = (d) => (d ? new Date(d).toISOString().slice(0, 10) : null);
const hist = (b, t, req) => [...(Array.isArray(b?.history) ? b.history : []), { d: new Date().toISOString(), por: quem(req), t }];

async function lerCfg() {
  const s = await prisma.companySetting.findUnique({ where: { key: IM.CFG_KEY } });
  return s?.value ? IM.limparCfg({ ...IM.CFG_DEF, ...s.value }) : IM.CFG_DEF;
}

function mapa(b, P = new Map(), V = new Map()) {
  const x = { ...b, value: Number(b.value) || 0, usefulLifeYears: Number(b.usefulLifeYears) || 0, saleValue: b.saleValue != null ? Number(b.saleValue) : null };
  return {
    ...x,
    acquisitionDate: dia(b.acquisitionDate),
    inServiceDate: dia(b.inServiceDate),
    exitDate: dia(b.exitDate),
    amortizacao: IM.amortizacao(x),
    saida: IM.saida(x),
    project: b.projectId ? P.get(b.projectId) || null : null,
    vehicle: b.vehicleId ? V.get(b.vehicleId) || null : null,
    centroCusto: b.allocation === "OBRA" ? P.get(b.projectId)?.code || "Obra" : b.allocation === "FROTA" ? "CC-FROTA" : "CC-SEDE",
  };
}

async function apoio(bens) {
  const pids = [...new Set(bens.map((b) => b.projectId).filter(Boolean))];
  const vids = [...new Set(bens.map((b) => b.vehicleId).filter(Boolean))];
  const [P, V] = await Promise.all([
    pids.length ? prisma.project.findMany({ where: { id: { in: pids } }, select: { id: true, code: true, name: true } }) : [],
    vids.length && prisma.fleetVehicle ? prisma.fleetVehicle.findMany({ where: { id: { in: vids } }, select: { id: true, plate: true, brand: true, model: true } }).catch(() => []) : [],
  ]);
  return [new Map(P.map((p) => [p.id, p])), new Map(V.map((v) => [v.id, v]))];
}

// ─── Configuração: classes, vidas úteis e valor mínimo ───────────────────────
router.get("/cfg", ver, asyncHandler(async (_req, res) => res.json(await lerCfg())));

router.put(
  "/cfg",
  editar,
  asyncHandler(async (req, res) => {
    const value = IM.limparCfg(req.body);
    await prisma.companySetting.upsert({
      where: { key: IM.CFG_KEY },
      create: { key: IM.CFG_KEY, value, label: "Imobilizado — classes e valor mínimo", updatedById: req.user?.sub || null },
      update: { value, updatedById: req.user?.sub || null },
    });
    res.json(value);
  })
);

// ─── Lista e mapa anual ──────────────────────────────────────────────────────
router.get(
  "/",
  ver,
  asyncHandler(async (_req, res) => {
    const L = await prisma.fixedAsset.findMany({ where: { deletedAt: null }, orderBy: { code: "asc" } });
    const [P, V] = await apoio(L);
    res.json({ items: L.map((b) => mapa(b, P, V)), cfg: await lerCfg() });
  })
);

router.get(
  "/mapa",
  ver,
  asyncHandler(async (req, res) => {
    const ano = /^\d{4}$/.test(String(req.query.ano || "")) ? String(req.query.ano) : String(new Date().getFullYear());
    const L = (await prisma.fixedAsset.findMany({ where: { deletedAt: null } })).map((b) => ({ ...b, value: Number(b.value), usefulLifeYears: Number(b.usefulLifeYears) }));
    res.json(IM.mapaAnual(L, ano));
  })
);

router.get(
  "/:id",
  ver,
  asyncHandler(async (req, res) => {
    const b = await prisma.fixedAsset.findUnique({ where: { id: String(req.params.id) } });
    if (!b || b.deletedAt) return res.status(404).json({ error: "NOT_FOUND" });
    const [P, V] = await apoio([b]);
    const x = mapa(b, P, V);
    res.json({ ...x, plano: IM.plano(x) });
  })
);

// ─── Gravar ──────────────────────────────────────────────────────────────────
const data = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const corpo = z.object({
  description: z.string().trim().min(2, "Designação do bem"),
  assetClass: z.string().trim().min(1, "Classe"),
  acquisitionDate: data,
  inServiceDate: data.optional().nullable().or(z.literal("")),
  value: z.coerce.number().positive("Valor de aquisição"),
  usefulLifeYears: z.coerce.number().positive().optional().nullable(),
  allocation: z.enum(["SEDE", "FROTA", "OBRA"]).default("SEDE"),
  projectId: z.string().optional().nullable(),
  vehicleId: z.string().optional().nullable(),
  supplierId: z.string().optional().nullable(),
  supplierName: z.string().optional().nullable(),
  invoiceNumber: z.string().optional().nullable(),
  purchaseOrderId: z.string().optional().nullable(),
  serial: z.string().optional().nullable(),
  location: z.string().optional().nullable(),
  responsible: z.string().optional().nullable(),
  status: z.enum(["EM_USO", "VENDIDO", "ABATIDO"]).default("EM_USO"),
  exitDate: data.optional().nullable().or(z.literal("")),
  saleValue: z.coerce.number().min(0).optional().nullable(),
  exitReason: z.string().optional().nullable(),
  notes: z.string().optional().nullable(),
  additions: z.array(z.object({ d: data, desc: z.string().optional().nullable(), valor: z.coerce.number().positive() })).max(100).default([]),
});

async function gravar(req, res, atual) {
  const p = corpo.safeParse(req.body);
  if (!p.success) return res.status(400).json({ error: "VALIDACAO", message: `Falta: ${p.error.issues.map((i) => i.message).join(" · ")}` });
  const b = p.data;
  const cfg = await lerCfg();
  const cl = cfg.classes.find((k) => k.nome === b.assetClass.toUpperCase());
  if (!cl) return res.status(400).json({ error: "CLASSE", message: "Escolha uma classe da lista (Classes e regras)." });
  if (b.allocation === "OBRA" && !b.projectId) return res.status(400).json({ error: "OBRA", message: "Escolha a obra a que o bem está afeto." });
  if (b.status !== "EM_USO" && !b.exitDate) return res.status(400).json({ error: "SAIDA", message: `Indique a data de ${b.status === "VENDIDO" ? "venda" : "abate"}.` });
  const up = (v) => (v ? String(v).trim().toUpperCase() : null);
  const dados = {
    description: up(b.description),
    assetClass: cl.nome,
    assetGroup: cl.g,
    acquisitionDate: new Date(`${b.acquisitionDate}T00:00:00Z`),
    inServiceDate: b.inServiceDate ? new Date(`${b.inServiceDate}T00:00:00Z`) : null,
    value: b.value,
    usefulLifeYears: b.usefulLifeYears || cl.anos,
    allocation: b.allocation,
    projectId: b.allocation === "OBRA" ? b.projectId : null,
    vehicleId: b.vehicleId || null,
    supplierId: b.supplierId || null,
    supplierName: b.supplierName || null,
    invoiceNumber: up(b.invoiceNumber),
    purchaseOrderId: b.purchaseOrderId || null,
    serial: up(b.serial),
    location: b.location || null,
    responsible: b.responsible || null,
    status: b.status,
    exitDate: b.status !== "EM_USO" && b.exitDate ? new Date(`${b.exitDate}T00:00:00Z`) : null,
    saleValue: b.status === "VENDIDO" ? b.saleValue ?? null : null,
    exitReason: b.status !== "EM_USO" ? b.exitReason || null : null,
    notes: up(b.notes),
    additions: b.additions,
  };
  let r;
  if (atual) {
    const mudou = atual.status !== dados.status ? ` · estado ${atual.status} → ${dados.status}` : "";
    r = await prisma.fixedAsset.update({ where: { id: atual.id }, data: { ...dados, history: hist(atual, `Ficha atualizada${mudou}`, req) } });
  } else {
    const codes = (await prisma.fixedAsset.findMany({ select: { code: true } })).map((x) => x.code);
    r = await prisma.fixedAsset.create({
      data: { ...dados, code: IM.proximoCodigo(codes), createdById: req.user?.sub || null, createdByName: quem(req) || null, history: hist(null, `Registado — ${Number(b.value).toFixed(2)} · ${cl.nome}`, req) },
    });
  }
  const [P, V] = await apoio([r]);
  const x = mapa(r, P, V);
  res.status(atual ? 200 : 201).json({ ...x, plano: IM.plano(x), abaixoDoMinimo: Number(b.value) < cfg.minimo });
}

router.post("/", editar, asyncHandler((req, res) => gravar(req, res, null)));
router.put(
  "/:id",
  editar,
  asyncHandler(async (req, res) => {
    const atual = await prisma.fixedAsset.findUnique({ where: { id: String(req.params.id) } });
    if (!atual || atual.deletedAt) return res.status(404).json({ error: "NOT_FOUND" });
    return gravar(req, res, atual);
  })
);

router.delete(
  "/:id",
  editar,
  asyncHandler(async (req, res) => {
    const b = await prisma.fixedAsset.findUnique({ where: { id: String(req.params.id) } });
    if (!b || b.deletedAt) return res.status(404).json({ error: "NOT_FOUND" });
    await prisma.fixedAsset.update({ where: { id: b.id }, data: { deletedAt: new Date(), history: hist(b, "Apagado (registado por engano)", req) } });
    res.json({ ok: true });
  })
);

module.exports = { imobilizadoRoutes: router };
