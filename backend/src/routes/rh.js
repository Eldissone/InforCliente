/**
 * Área RH — protótipo R2 «Pedidos de Pagamento» (v702 / v712).
 *
 * Só leitura: os pedidos de pagamento do RH — pessoal (salários, adiantamentos,
 * subcontratados) e impostos do RH (IRT, IRT-B, INSS) — com o comprovativo de
 * pagamento à vista. Não mexe em nada do Centro de Pagamentos: aprovar e pagar
 * continua lá, com as permissões do Financeiro.
 *
 * Os valores por colaborador só saem com `rh:ver_salarios`.
 */

const express = require("express");
const { prisma } = require("../db");
const { authRequired, requirePermission } = require("../middlewares/auth");
const { checkUserPermission } = require("../services/permissionResolver");
const { asyncHandler } = require("../utils/http");
const PT = require("../services/purchase/purchaseTotals");

const rhRoutes = express.Router();
rhRoutes.use(authRequired);

const RH_IMPOSTOS = /^(IRT|INSS)/i;
const ePedidoRh = (o) =>
  o.requestType === "PESSOAL" || (o.requestType === "IMPOSTOS" && RH_IMPOSTOS.test(String(o.typeData?.tipo || "")));

const norm = (v) =>
  String(v ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();

/** Tipo curto como no protótipo: SL, AD SL, SUB, ou o imposto. */
function tipoDe(o) {
  if (o.requestType === "IMPOSTOS") return String(o.typeData?.tipo || "Imposto");
  const sub = norm(o.typeData?.sub);
  if (sub.includes("adiant")) return "Adiantamento";
  if (sub.includes("subcontrat")) return "Subcontratados";
  return "Salários";
}

/** Mês de referência: o do pedido, senão o do vencimento / criação. */
function mesDe(o) {
  const m = String(o.typeData?.mes || "").slice(0, 7);
  if (/^\d{4}-\d{2}$/.test(m)) return m;
  const d = o.dueDate || o.createdAt;
  return d ? new Date(d).toISOString().slice(0, 7) : "";
}

/** Comprovativos de pagamento do pedido (anexos «comprovativo-…»). */
const comprovativos = (o) =>
  (o.requisition?.attachments || [])
    .filter((a) => a?.url && /comprovativo/i.test(a.fileName || ""))
    .map((a) => ({ url: a.url, nome: a.fileName }));

async function podeVerSalarios(req) {
  try {
    const { allowed } = await checkUserPermission(req.user?.sub, req.user?.role, "rh", "ver_salarios", "GET");
    return allowed === "true";
  } catch {
    return false;
  }
}

/** GET /rh/pedidos?mes=AAAA-MM — R2 Pedidos de Pagamento do RH. */
rhRoutes.get(
  "/pedidos",
  requirePermission("rh", "view"),
  asyncHandler(async (req, res) => {
    const mes = /^\d{4}-\d{2}$/.test(String(req.query.mes || "")) ? String(req.query.mes) : "";
    const verSal = await podeVerSalarios(req);
    const rows = await prisma.purchaseOrder.findMany({
      where: { deletedAt: null, requestType: { in: ["PESSOAL", "IMPOSTOS"] } },
      orderBy: [{ createdAt: "desc" }],
      take: 2000,
      include: {
        items: true,
        requisition: { include: { attachments: { select: { fileName: true, url: true } } } },
        paymentPlan: { include: { installments: true } },
      },
    });
    const hoje = new Date();
    const todos = rows.filter(ePedidoRh).map((o) => {
      const dec = PT.decorateOrder(o, hoje);
      const linhas = Array.isArray(o.typeData?.linhas) ? o.typeData.linhas : [];
      return {
        id: o.id,
        number: o.number,
        tipo: tipoDe(o),
        requestType: o.requestType,
        mes: mesDe(o),
        colaboradores: o.requestType === "PESSOAL" ? linhas.length : null,
        ligados: o.requestType === "PESSOAL" ? linhas.filter((l) => l && l.personnelId).length : null,
        valor: verSal || o.requestType === "IMPOSTOS" ? dec.totals.total : null,
        pago: verSal || o.requestType === "IMPOSTOS" ? dec.paid : null,
        dataLimite: dec.dueDate,
        estado: dec.statusLabel,
        estadoCodigo: dec.status,
        comprovativos: comprovativos(o),
        linhas: verSal
          ? linhas.map((l) => ({ nome: l?.nome || "", valor: Number(l?.valor) || 0, personnelId: l?.personnelId || null }))
          : undefined,
      };
    });
    const meses = [...new Set(todos.map((p) => p.mes).filter(Boolean))].sort().reverse();
    const items = mes ? todos.filter((p) => p.mes === mes) : todos;
    res.json({ items, meses, verSalarios: verSal });
  })
);

// ─── RH-3: Salários (R3 Folha · R4 Por Funcionário · R6 Custos) ─────────────
// Tudo isto são salários: só com rh:ver_salarios. Só leitura.
const F = require("../services/rh/folha");

/** Pedidos de pessoal já com total, pago e estado; e as fichas com o salário. */
async function dadosSalarios() {
  const [rows, pessoas] = await Promise.all([
    prisma.purchaseOrder.findMany({
      where: { deletedAt: null, requestType: "PESSOAL" },
      include: { items: true, paymentPlan: { include: { installments: true } } },
      take: 5000,
    }),
    prisma.personnel.findMany({
      // Só funcionários: fora os subcontratados e os utilizadores do sistema copiados
      // para o pessoal (legacyId «user:…»), que não são fichas do RH.
      where: {
        AND: [
          { OR: [{ type: null }, { type: { not: "SUBCONTRATADO" } }] },
          { OR: [{ legacyId: null }, { NOT: { legacyId: { startsWith: "user:" } } }] },
        ],
      },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        role: true,
        department: true,
        contractType: true,
        active: true,
        salaryLevel: true,
        salaryCurrency: true,
        hourlyCost: true,
      },
    }),
  ]);
  const hoje = new Date();
  const pedidos = rows.map((o) => {
    const dec = PT.decorateOrder(o, hoje);
    return { id: o.id, number: o.number, status: o.status, typeData: o.typeData, dueDate: o.dueDate, createdAt: o.createdAt, total: dec.totals.total, pago: dec.paid, estado: dec.statusLabel };
  });
  const P = pessoas.map((p) => ({ ...p, salaryLevel: p.salaryLevel == null ? null : Number(p.salaryLevel), hourlyCost: p.hourlyCost == null ? null : Number(p.hourlyCost) }));
  return { linhas: F.linhasPessoal(pedidos, P), pessoas: P };
}

const mesOk = (v) => (/^\d{4}-\d{2}$/.test(String(v || "")) ? String(v) : "");

/** GET /rh/folha?mes=AAAA-MM — R3 Folha de Salários. */
rhRoutes.get(
  "/folha",
  requirePermission("rh", "ver_salarios"),
  asyncHandler(async (req, res) => {
    const { linhas, pessoas } = await dadosSalarios();
    const meses = F.mesesComSalarios(linhas);
    const mes = mesOk(req.query.mes) || meses[0] || new Date().toISOString().slice(0, 7);
    res.json({ ...F.folhaMes(linhas, pessoas, mes), meses });
  })
);

/** GET /rh/salarios-funcionario?chave=f:<id>|n:<nome>&ano=AAAA — R4. */
rhRoutes.get(
  "/salarios-funcionario",
  requirePermission("rh", "ver_salarios"),
  asyncHandler(async (req, res) => {
    const { linhas, pessoas } = await dadosSalarios();
    const lista = F.pessoasComSalarios(linhas, pessoas);
    const chave = String(req.query.chave || "") || lista[0]?.chave || "";
    const ano = /^\d{4}$/.test(String(req.query.ano || "")) ? String(req.query.ano) : "";
    const anos = [...new Set(linhas.filter((l) => l.chave === chave).map((l) => String(l.mes).slice(0, 4)).filter(Boolean))].sort().reverse();
    const p = chave.startsWith("f:") ? pessoas.find((x) => `f:${x.id}` === chave) : null;
    res.json({
      pessoas: lista,
      chave,
      ano,
      anos,
      ficha: p ? { nome: [p.firstName, p.lastName].filter(Boolean).join(" "), cargo: p.role, departamento: p.department, salario: p.salaryLevel, moeda: p.salaryCurrency || "AOA", custoHora: p.hourlyCost } : null,
      ...F.salariosFuncionario(linhas, chave, ano),
    });
  })
);

/** GET /rh/custos?mes=AAAA-MM&por=dep|cargo — R6 Custos por Cargo e Departamento. */
rhRoutes.get(
  "/custos",
  requirePermission("rh", "ver_salarios"),
  asyncHandler(async (req, res) => {
    const { linhas, pessoas } = await dadosSalarios();
    const meses = F.mesesComSalarios(linhas);
    const mes = mesOk(req.query.mes) || meses[0] || new Date().toISOString().slice(0, 7);
    res.json({ ...F.custosMes(linhas, pessoas, mes, String(req.query.por || "dep")), meses });
  })
);

module.exports = { rhRoutes, __test: { ePedidoRh, tipoDe, mesDe } };
