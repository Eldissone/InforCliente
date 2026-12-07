/**
 * AU1 Autorizações e AU2 Matriz de Aprovação (protótipo v383) — `/finance/autorizacoes`.
 *
 * AU1: os pedidos de pagamento por aprovar — «À minha espera», «Os meus pedidos» e
 * «Todos» — com o circuito de cada um. Aprovar / recusar usa a rota de sempre
 * (`POST /purchase-orders/:id/approve`), que segue a matriz quando está ligada.
 * AU2: ver e editar a matriz (níveis por valor, passos por perfil ou pessoa, isentos,
 * ligada / desligada). Ver: `financeiro:view` ou `pedidosExtras:approve`;
 * editar a matriz: `financeiro:manage`.
 */

const express = require("express");
const { prisma } = require("../db");
const { authRequired, requirePermission, requireAnyPermission } = require("../middlewares/auth");
const { asyncHandler } = require("../utils/http");
const A = require("../services/finance/aprovacoes");
const C = require("../services/finance/circuitoAprovacao");
const { ROLE_LABELS } = require("../config/permissionsCatalog");

const router = express.Router();
router.use(authRequired);
const ver = requireAnyPermission([
  ["financeiro", "view"],
  ["pedidosExtras", "approve"],
]);
const APROVADORES = ["admin", "financeiro", "supervisor"];

router.get(
  "/",
  ver,
  asyncHandler(async (req, res) => {
    const [M, U] = await Promise.all([C.lerMatriz(), C.utilizadores()]);
    const eu = { id: req.user?.sub, role: String(req.user?.role || "").toLowerCase() };
    const pedidos = await prisma.purchaseOrder.findMany({
      where: { deletedAt: null, status: "PENDENTE_APROVACAO" },
      include: { items: true, project: { select: { code: true, name: true } } },
      orderBy: { createdAt: "asc" },
      take: 1000,
    });
    const itens = pedidos.map((o) => {
      const c = C.circuitoCom(o, M, U);
      const podeDecidir = c.steps.length ? A.podeDecidir(c.steps, c.dec, eu, U) : APROVADORES.includes(eu.role);
      return {
        id: o.id,
        number: o.number,
        data: (o.createdAt || new Date()).toISOString().slice(0, 10),
        tipo: o.requestType,
        terceiro: o.supplierName || o.typeData?.benefNome || o.typeData?.por || "—",
        obra: o.project ? o.project.code : "Sede",
        descricao: o.description || "",
        total: c.total,
        moeda: o.currency || "AOA",
        pedidoPor: o.requestedByName || "",
        meu: o.requestedById === eu.id,
        circuito: c.steps.length ? { passos: c.labels, atual: c.p, decisoes: c.dec.map((d) => ({ passo: d.passo, por: d.por, dec: d.dec, data: d.data, nota: d.nota })) } : null,
        podeDecidir,
      };
    });
    res.json({ on: M.on, itens });
  })
);

router.get(
  "/matriz",
  ver,
  asyncHandler(async (_req, res) => {
    const [M, U] = await Promise.all([C.lerMatriz(), C.utilizadores()]);
    res.json({
      matriz: M,
      tipos: A.TIPOS,
      perfis: Object.entries(ROLE_LABELS).filter(([k]) => k !== "cliente").map(([k, l]) => ({ k, l })),
      utilizadores: U.map((u) => ({ id: u.id, nome: u.name || u.email, role: u.role })),
    });
  })
);

router.put(
  "/matriz",
  requirePermission("financeiro", "manage"),
  asyncHandler(async (req, res) => {
    const value = A.limparMatriz(req.body);
    await prisma.companySetting.upsert({
      where: { key: A.MATRIZ_KEY },
      create: { key: A.MATRIZ_KEY, value, label: "Matriz de Aprovação de pagamentos", updatedById: req.user?.sub || null },
      update: { value, updatedById: req.user?.sub || null },
    });
    res.json(value);
  })
);

module.exports = { autorizacoesRoutes: router };
