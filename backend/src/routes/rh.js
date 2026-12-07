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
  if (o.requestType === "IMPOSTOS") return String(o.typeData?.tipo || "Imposto").toUpperCase().startsWith("IRT") ? "IRT" : "INSS";
  const sub = norm(o.typeData?.sub);
  if (sub.includes("adiant")) return "Adiantamento";
  if (sub.includes("subcontrat")) return "Subcontratado";
  return "Salário";
}

/** Situação como no protótipo (`estOf`): Por aprovar · Por pagar · Atrasado · Pago · Rejeitado. */
function situacaoDe(codigo) {
  if (["POR_APROVAR", "EM_COTACAO", "RASCUNHO"].includes(codigo)) return "Por aprovar";
  if (codigo === "PAGO") return "Pago";
  if (["REJEITADO", "CANCELADO", "ELIMINADO"].includes(codigo)) return "Rejeitado";
  if (codigo === "ATRASADO") return "Atrasado";
  return "Por pagar";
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

/** Os pedidos do RH já decorados (estado, valor, comprovativos). */
async function pedidosRh(verSal) {
  const rows = await prisma.purchaseOrder.findMany({
    where: { deletedAt: null, requestType: { in: ["PESSOAL", "IMPOSTOS"] } },
    orderBy: [{ createdAt: "desc" }],
    take: 2000,
    include: {
      items: true,
      requisition: { include: { attachments: { select: { fileName: true, url: true } } } },
      paymentPlan: { include: { installments: true } },
      project: { select: { id: true, code: true, name: true } },
    },
  });
  const hoje = new Date();
  return rows.filter(ePedidoRh).map((o) => {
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
      falta: verSal || o.requestType === "IMPOSTOS" ? Math.max(0, dec.outstanding) : null,
      dataLimite: dec.dueDate,
      estado: dec.statusLabel,
      estadoCodigo: dec.status,
      situacao: situacaoDe(dec.status),
      // Plano v746 RH: «Pedido por» e «Obra» (protótipo `pagHtml`)
      data: (o.typeData?.dataPedido || o.createdAt?.toISOString?.() || "").slice(0, 10),
      pedidoPor: o.requestedByName || "",
      pedidoPorId: o.requestedById || null,
      obra: o.project ? { id: o.project.id, code: o.project.code, name: o.project.name } : null,
      comprovativos: comprovativos(o),
      obrigacaoId: o.typeData?.obrigacaoId || null,
      linhas: verSal ? linhas.map((l) => ({ nome: l?.nome || "", valor: Number(l?.valor) || 0, personnelId: l?.personnelId || null })) : undefined,
    };
  });
}

/** GET /rh/pedidos?mes=AAAA-MM — R2 Pedidos de Pagamento do RH. */
rhRoutes.get(
  "/pedidos",
  requirePermission("rh", "view"),
  asyncHandler(async (req, res) => {
    const mes = /^\d{4}-\d{2}$/.test(String(req.query.mes || "")) ? String(req.query.mes) : "";
    const verSal = await podeVerSalarios(req);
    const [pedidos, obrig, sal] = await Promise.all([
      pedidosRh(verSal),
      // Impostos do pessoal registados em Impostos (G1) que ainda não têm pedido de pagamento.
      prisma.taxObligation
        .findMany({ where: { planId: null, purchaseOrderId: null, type: { in: ["IRT", "IRT-B", "INSS"] } }, orderBy: { referenceMonth: "desc" } })
        .catch(() => []),
      verSal ? dadosSalarios() : Promise.resolve(null),
    ]);
    const hojeK = new Date().toISOString().slice(0, 10);
    const obrigacoes = obrig.map((o) => {
      const limite = o.dueDate ? o.dueDate.toISOString().slice(0, 10) : null;
      const pago = Boolean(o.paidAt);
      const codigo = pago ? "PAGO" : limite && limite < hojeK ? "ATRASADO" : "EM_ABERTO";
      return {
        id: `obrig:${o.id}`,
        obrigacao: true,
        number: "",
        tipo: String(o.type).startsWith("IRT") ? "IRT" : "INSS",
        requestType: "IMPOSTOS",
        mes: String(o.referenceMonth || "").slice(0, 7),
        colaboradores: null,
        ligados: null,
        valor: Number(o.amount) || 0,
        pago: pago ? Number(o.amount) || 0 : 0,
        falta: pago ? 0 : Number(o.amount) || 0,
        dataLimite: limite,
        estado: pago ? "Pago" : codigo === "ATRASADO" ? "Atrasado" : "Sem pedido de pagamento",
        estadoCodigo: codigo,
        situacao: pago ? "Pago" : codigo === "ATRASADO" ? "Atrasado" : "Por pagar",
        data: "",
        pedidoPor: "",
        pedidoPorId: null,
        obra: null,
        comprovativos: [],
      };
    });
    const todos = [...pedidos, ...obrigacoes];
    // Adiantamentos por descontar, por pessoa (para o aviso do protótipo).
    const adiantamentos = sal ? F.adiantamentosPorDescontar(sal.linhas).map((a) => ({ nome: a.nome, pendente: a.pendente, pedidos: a.pedidos })) : [];
    const meses = [...new Set(todos.map((p) => p.mes).filter(Boolean))].sort().reverse();
    const items = mes ? todos.filter((p) => p.mes === mes) : todos;
    res.json({ items, meses, verSalarios: verSal, adiantamentos, eu: { id: req.user?.sub || null, nome: req.user?.name || "" } });
  })
);

/**
 * GET /rh/painel — R0 Painel de Recursos Humanos (protótipo `V.frhdash`).
 * Funcionários, pedidos do RH em aberto / por aprovar / atrasados, impostos do RH
 * por pagar, seguros obrigatórios e próximos pagamentos. A massa salarial só com
 * rh:ver_salarios.
 */
const FECHADOS = new Set(["PAGO", "REJEITADO", "CANCELADO", "ELIMINADO", "RASCUNHO"]);
const mesMenos = (m, n) => {
  const d = new Date(`${m}-01T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() - n);
  return d.toISOString().slice(0, 7);
};
const r2 = (v) => Math.round((Number(v) || 0) * 100) / 100;

rhRoutes.get(
  "/painel",
  requirePermission("rh", "view"),
  asyncHandler(async (req, res) => {
    const verSal = await podeVerSalarios(req);
    const SGs = require("../services/rh/seguros");
    const hoje = new Date().toISOString().slice(0, 10);
    const mAnt = mesMenos(hoje.slice(0, 7), 1);
    const meses3 = [mAnt, mesMenos(mAnt, 1), mesMenos(mAnt, 2)];
    const [pedidos, pessoas, seguros, obrig, sal] = await Promise.all([
      pedidosRh(verSal),
      prisma.personnel.findMany({
        where: {
          active: true,
          AND: [
            { OR: [{ type: null }, { type: { not: "SUBCONTRATADO" } }] },
            { OR: [{ legacyId: null }, { NOT: { legacyId: { startsWith: "user:" } } }] },
          ],
        },
        select: { department: true, salaryLevel: true, salaryCurrency: true, salaryExchangeRate: true, workerOrigin: true },
      }),
      prisma.personnelInsurance ? prisma.personnelInsurance.findMany().catch(() => []) : Promise.resolve([]),
      prisma.taxObligation
        .findMany({ where: { planId: null, type: { in: ["IRT", "IRT-B", "INSS"] } }, select: { id: true, type: true, referenceMonth: true, amount: true, paidAt: true, purchaseOrderId: true } })
        .catch(() => []),
      verSal ? dadosSalarios() : Promise.resolve(null),
    ]);

    const abertos = pedidos.filter((p) => !FECHADOS.has(p.estadoCodigo));
    const somaFalta = (L) => r2(L.reduce((s, p) => s + (Number(p.falta) || 0), 0));
    const porDep = {};
    pessoas.forEach((p) => {
      const k = p.department || "Sem departamento";
      porDep[k] = (porDep[k] || 0) + 1;
    });

    // Impostos do pessoal: obrigações (G1) + pedidos de IRT/INSS feitos sem obrigação.
    const pedPorId = new Map(pedidos.map((p) => [p.id, p]));
    const imp = [
      ...obrig.map((o) => ({
        tipo: String(o.type).startsWith("IRT") ? "IRT" : "INSS",
        mes: String(o.referenceMonth || "").slice(0, 7),
        valor: Number(o.amount) || 0,
        pago: Boolean(o.paidAt) || pedPorId.get(o.purchaseOrderId)?.estadoCodigo === "PAGO",
      })),
      ...pedidos
        .filter((p) => p.requestType === "IMPOSTOS" && !p.obrigacaoId)
        .map((p) => ({ tipo: String(p.tipo).startsWith("IRT") ? "IRT" : "INSS", mes: p.mes, valor: Number(p.valor) || 0, pago: p.estadoCodigo === "PAGO" })),
    ];
    const impostosMeses = meses3.map((m) => {
      const L = imp.filter((x) => x.mes === m);
      return {
        mes: m,
        irt: r2(L.filter((x) => x.tipo === "IRT").reduce((s, x) => s + x.valor, 0)),
        inss: r2(L.filter((x) => x.tipo === "INSS").reduce((s, x) => s + x.valor, 0)),
        registos: L.length,
        porPagar: L.filter((x) => !x.pago).length,
      };
    });

    const segLista = seguros
      .map((s) => {
        const [estado, tom] = SGs.estadoSeguro(s, hoje);
        return { id: s.id, tipoNome: SGs.tipoLbl(s.type), seguradora: s.insurer, fim: s.endDate ? s.endDate.toISOString().slice(0, 10) : null, estado, tom };
      })
      .sort((a, b) => String(a.fim || "").localeCompare(String(b.fim || "")));

    res.json({
      hoje,
      mesAnterior: mAnt,
      verSalarios: verSal,
      funcionarios: {
        ativos: pessoas.length,
        // Plano v746 RH: pela Condição Salarial (vazio = nacional)
        nacionais: pessoas.filter((p) => F.origemDe(p) === "Nacional").length,
        expatriados: pessoas.filter((p) => F.origemDe(p) === "Estrangeiro").length,
        porDepartamento: Object.entries(porDep).map(([nome, n]) => ({ nome, n })).sort((a, b) => b.n - a.n),
        semSalario: verSal ? pessoas.filter((p) => !(Number(p.salaryLevel) > 0)).length : null,
        // Em AOA: as fichas noutra moeda convertem-se pelo câmbio (próprio ou da tabela).
        massaSalarial: verSal ? r2(pessoas.reduce((s, p) => s + F.fichaAOA(p, sal?.rates || {}), 0)) : null,
        salariosMesAnterior: sal ? F.salariosDoMes(sal.linhas, mAnt) : null,
      },
      pedidos: {
        abertos: abertos.length,
        porAprovar: abertos.filter((p) => p.estadoCodigo === "POR_APROVAR").length,
        atrasados: abertos.filter((p) => p.estadoCodigo === "ATRASADO").length,
        valorAberto: verSal ? somaFalta(abertos) : somaFalta(abertos.filter((p) => p.requestType === "IMPOSTOS")),
        pagosSemComprovativo: pedidos.filter((p) => p.estadoCodigo === "PAGO" && !p.comprovativos.length).length,
      },
      impostos: {
        mesAnterior: r2(impostosMeses[0].irt + impostosMeses[0].inss),
        porPagar: imp.filter((x) => !x.pago).length,
        meses: impostosMeses,
      },
      seguros: {
        total: segLista.length,
        expirados: segLista.filter((s) => s.tom === "bad").length,
        aExpirar: segLista.filter((s) => s.tom === "warn").length,
        lista: segLista,
        obrigatorios: SGs.resumoObrigatorios(seguros, hoje),
        alertas: SGs.alertasSeguros(seguros, hoje),
      },
      adiantamentos: sal ? F.adiantamentosPorDescontar(sal.linhas).map((a) => ({ nome: a.nome, pendente: a.pendente, pedidos: a.pedidos })) : null,
      proximos: abertos
        .slice()
        .sort((a, b) => String(a.dataLimite || "9").localeCompare(String(b.dataLimite || "9")))
        .slice(0, 10)
        .map((p) => ({ id: p.id, number: p.number, tipo: p.tipo, mes: p.mes, dataLimite: p.dataLimite, estado: p.estado, estadoCodigo: p.estadoCodigo, valor: p.valor })),
    });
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
        salaryExchangeRate: true,
        hourlyCost: true,
        workerOrigin: true,
        holidayPayMonth: true,
        christmasPayMonth: true,
        split13th: true,
      },
    }),
  ]);
  const hoje = new Date();
  const pedidos = rows.map((o) => {
    const dec = PT.decorateOrder(o, hoje);
    return { id: o.id, number: o.number, status: o.status, typeData: o.typeData, dueDate: o.dueDate, createdAt: o.createdAt, total: dec.totals.total, pago: dec.paid, estado: dec.statusLabel, estadoCodigo: dec.status };
  });
  const P = pessoas.map((p) => ({
    ...p,
    salaryLevel: p.salaryLevel == null ? null : Number(p.salaryLevel),
    salaryExchangeRate: p.salaryExchangeRate == null ? null : Number(p.salaryExchangeRate),
    hourlyCost: p.hourlyCost == null ? null : Number(p.hourlyCost),
  }));
  return { linhas: F.linhasPessoal(pedidos, P), pessoas: P, rates: await cambios() };
}

const mesOk = (v) => (/^\d{4}-\d{2}$/.test(String(v || "")) ? String(v) : "");

/** GET /rh/folha?mes=AAAA-MM — R3 Folha de Salários. */
rhRoutes.get(
  "/folha",
  requirePermission("rh", "ver_salarios"),
  asyncHandler(async (req, res) => {
    const { linhas, pessoas, rates } = await dadosSalarios();
    const meses = F.mesesComSalarios(linhas);
    const mes = mesOk(req.query.mes) || meses[0] || new Date().toISOString().slice(0, 7);
    res.json({ ...F.folhaMes(linhas, pessoas, mes, rates), meses });
  })
);

/** GET /rh/salarios-funcionario?chave=f:<id>|n:<nome>&ano=AAAA — R4. */
rhRoutes.get(
  "/salarios-funcionario",
  requirePermission("rh", "ver_salarios"),
  asyncHandler(async (req, res) => {
    const { linhas, pessoas, rates } = await dadosSalarios();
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
      ficha: p
        ? {
            nome: [p.firstName, p.lastName].filter(Boolean).join(" "),
            cargo: p.role,
            departamento: p.department,
            salario: p.salaryLevel,
            moeda: p.salaryCurrency || "AOA",
            salarioAOA: F.fichaAOA(p, rates),
            custoHora: F.valorHora(p, rates),
          }
        : null,
      ...F.salariosFuncionario(linhas, chave, ano),
    });
  })
);

/** GET /rh/custos?mes=AAAA-MM&por=dep|cargo — R6 Custos por Cargo e Departamento. */
rhRoutes.get(
  "/custos",
  requirePermission("rh", "ver_salarios"),
  asyncHandler(async (req, res) => {
    const { linhas, pessoas, rates } = await dadosSalarios();
    const meses = F.mesesComSalarios(linhas);
    const mes = mesOk(req.query.mes) || meses[0] || new Date().toISOString().slice(0, 7);
    res.json({ ...F.custosMes(linhas, pessoas, mes, String(req.query.por || "dep"), rates), meses });
  })
);

// ─── Listas da ficha do funcionário (departamentos, vínculos, funções) ─────────
// As mesmas do Comercial (CompanySetting «budget.lists»), só leitura, para quem tem
// rh:view — o perfil RH não tem acesso aos Parâmetros do Comercial.
const { getBudgetLists, getCurrencies } = require("../services/budget/companySettings");

/** Câmbios da tabela da empresa (Comercial › Parâmetros): { USD: { cambio, data }, … } */
async function cambios() {
  try {
    const { currencies } = await getCurrencies();
    const M = {};
    (currencies || []).forEach((c) => {
      if (c?.moeda && Number(c.cambio) > 0) M[String(c.moeda).toUpperCase()] = { cambio: Number(c.cambio), data: c.data || null };
    });
    M.AOA = { cambio: 1, data: null };
    return M;
  } catch {
    return { AOA: { cambio: 1, data: null } };
  }
}
rhRoutes.get(
  "/listas",
  requirePermission("rh", "view"),
  asyncHandler(async (_req, res) => {
    const [{ lists }, cam] = await Promise.all([getBudgetLists(), cambios()]);
    res.json({ lists: { departamentos: lists?.departamentos || [], vinculos: lists?.vinculos || [], funcoes: lists?.funcoes || [] }, cambios: cam });
  })
);

// ─── RH-4: R5 Seguros Obrigatórios ───────────────────────────────────────────
const { z } = require("zod");
const SG = require("../services/rh/seguros");

const hojeKey = () => new Date().toISOString().slice(0, 10);
const diaOuNull = (v) => (v ? new Date(`${v}T00:00:00Z`) : null);
const seguroOut = (s, hoje) => {
  const [estado, tom] = SG.estadoSeguro(s, hoje);
  return {
    id: s.id,
    codigo: s.code,
    tipo: s.type,
    tipoNome: SG.tipoLbl(s.type),
    seguradora: s.insurer,
    apolice: s.policyNumber,
    inicio: s.startDate ? s.startDate.toISOString().slice(0, 10) : null,
    fim: s.endDate ? s.endDate.toISOString().slice(0, 10) : null,
    datasConfirmadas: s.datesConfirmed !== false,
    premio: s.premium == null ? null : Number(s.premium),
    pagamento: s.paymentMode,
    pedido: s.purchaseOrderRef,
    notas: s.notes,
    documentos: Array.isArray(s.attachments) ? s.attachments : [],
    estado,
    tom,
  };
};

// Enquanto o cliente Prisma não for gerado de novo (npx prisma generate), a tabela
// nova não existe para o servidor: responde-se com uma mensagem clara.
rhRoutes.use("/seguros", (_req, res, next) => {
  if (prisma.personnelInsurance) return next();
  return res.status(503).json({ error: "PRISMA_CLIENT_DESATUALIZADO", errors: ["Os Seguros Obrigatórios precisam de uma atualização do servidor (prisma generate + reiniciar o backend)."] });
});

/** GET /rh/seguros — lista, cartões dos obrigatórios e avisos. */
rhRoutes.get(
  "/seguros",
  requirePermission("rh", "view"),
  asyncHandler(async (_req, res) => {
    const rows = await prisma.personnelInsurance.findMany({ orderBy: [{ endDate: "desc" }, { createdAt: "desc" }] });
    const hoje = hojeKey();
    res.json({
      hoje,
      tipos: SG.TIPOS.map(([id, nome]) => ({ id, nome, obrigatorio: SG.OBRIGATORIOS.includes(id) })),
      obrigatorios: SG.resumoObrigatorios(rows, hoje),
      alertas: SG.alertasSeguros(rows, hoje),
      items: rows.map((s) => seguroOut(s, hoje)),
    });
  })
);

const dataTxt = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional();
const seguroBody = z
  .object({
    tipo: z.enum(["AT", "RC", "OUT"]),
    seguradora: z.string().trim().min(2).max(160),
    apolice: z.string().trim().max(80).nullable().optional(),
    inicio: dataTxt,
    fim: dataTxt,
    datasConfirmadas: z.boolean().optional().default(true),
    premio: z.coerce.number().min(0).max(1e12).nullable().optional(),
    pagamento: z.string().trim().max(30).nullable().optional(),
    pedido: z.string().trim().max(40).nullable().optional(),
    notas: z.string().trim().max(2000).nullable().optional(),
  })
  .refine((b) => !b.inicio || !b.fim || b.fim >= b.inicio, { message: "O fim não pode ser antes do início." });
const seguroData = (b) => ({
  type: b.tipo,
  insurer: b.seguradora,
  policyNumber: b.apolice || null,
  startDate: diaOuNull(b.inicio),
  endDate: diaOuNull(b.fim),
  datesConfirmed: b.datasConfirmadas !== false,
  premium: b.premio ?? null,
  paymentMode: b.pagamento || null,
  purchaseOrderRef: b.pedido || null,
  notes: b.notas || null,
});

rhRoutes.post(
  "/seguros",
  requirePermission("rh", "edit"),
  asyncHandler(async (req, res) => {
    const b = seguroBody.parse(req.body || {});
    const codigos = (await prisma.personnelInsurance.findMany({ select: { code: true } })).map((x) => x.code);
    const s = await prisma.personnelInsurance.create({ data: { ...seguroData(b), code: SG.proximoCodigo(codigos), createdById: req.user?.sub || null } });
    res.status(201).json(seguroOut(s, hojeKey()));
  })
);

rhRoutes.patch(
  "/seguros/:id",
  requirePermission("rh", "edit"),
  asyncHandler(async (req, res) => {
    const b = seguroBody.parse(req.body || {});
    const existe = await prisma.personnelInsurance.findUnique({ where: { id: String(req.params.id) }, select: { id: true } });
    if (!existe) return res.status(404).json({ error: "NOT_FOUND" });
    const s = await prisma.personnelInsurance.update({ where: { id: existe.id }, data: seguroData(b) });
    res.json(seguroOut(s, hojeKey()));
  })
);

rhRoutes.delete(
  "/seguros/:id",
  requirePermission("rh", "edit"),
  asyncHandler(async (req, res) => {
    const existe = await prisma.personnelInsurance.findUnique({ where: { id: String(req.params.id) }, select: { id: true } });
    if (!existe) return res.status(404).json({ error: "NOT_FOUND" });
    await prisma.personnelInsurance.delete({ where: { id: existe.id } });
    res.json({ ok: true });
  })
);

/**
 * PATCH /rh/pedidos/:id/linhas/:i/mes — R4: alocar um adiantamento a um mês de salário
 * (protótipo `data-salmes`). Só em pedidos de adiantamento; grava o mês na linha e fica
 * no histórico do pedido.
 */
rhRoutes.patch(
  "/pedidos/:id/linhas/:i/mes",
  requirePermission("rh", "ver_salarios"),
  requirePermission("rh", "edit"),
  asyncHandler(async (req, res) => {
    const mes = String(req.body?.mes || "");
    if (!/^\d{4}-\d{2}$/.test(mes)) return res.status(400).json({ error: "MES", errors: ["Mês inválido."] });
    const o = await prisma.purchaseOrder.findUnique({ where: { id: String(req.params.id) }, select: { id: true, status: true, requestType: true, typeData: true } });
    if (!o || o.requestType !== "PESSOAL") return res.status(404).json({ error: "NOT_FOUND" });
    if (!norm(o.typeData?.sub).includes("adiant")) return res.status(400).json({ error: "NAO_E_ADIANTAMENTO", errors: ["Só os adiantamentos se alocam a um mês de salário."] });
    const i = Number(req.params.i);
    const linhas = Array.isArray(o.typeData?.linhas) ? o.typeData.linhas.map((l) => ({ ...l })) : [];
    if (!Number.isInteger(i) || !linhas[i]) return res.status(404).json({ error: "LINHA" });
    linhas[i].mes = mes;
    await prisma.purchaseOrder.update({
      where: { id: o.id },
      data: {
        typeData: { ...o.typeData, linhas },
        history: {
          create: {
            action: "ADIANTAMENTO_ALOCADO",
            fromStatus: o.status,
            toStatus: o.status,
            userId: req.user?.sub || null,
            userName: req.user?.name || null,
            notes: `Adiantamento de ${linhas[i].nome || ""} alocado ao salário de ${mes}`,
          },
        },
      },
    });
    res.json({ ok: true, mes });
  })
);

// ─── R5: documentos da apólice (protótipo «Documentos — Apólice, fatura, comprovativo») ───
const multer = require("multer");
const pathMod = require("path");
const { uploadToSupabase, deleteStoredFile } = require("../utils/storage");
const docUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 15 * 1024 * 1024 } });
const DOC_MIME = new Set(["application/pdf", "image/jpeg", "image/jpg", "image/png", "image/webp"]);
const nomeSeguro = (n) => pathMod.basename(String(n || "documento")).replace(/[^\w.\-]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 80) || "documento";

rhRoutes.post(
  "/seguros/:id/documentos",
  requirePermission("rh", "edit"),
  docUpload.single("file"),
  asyncHandler(async (req, res) => {
    if (!req.file) return res.status(400).json({ error: "NO_FILE_UPLOADED", errors: ["Escolha o ficheiro."] });
    const mime = String(req.file.mimetype || "").toLowerCase();
    if (mime && !DOC_MIME.has(mime)) return res.status(415).json({ error: "UNSUPPORTED_FILE_TYPE", errors: ["PDF, JPG, PNG ou WEBP."] });
    const s = await prisma.personnelInsurance.findUnique({ where: { id: String(req.params.id) }, select: { id: true, attachments: true } });
    if (!s) return res.status(404).json({ error: "NOT_FOUND" });
    const ext = pathMod.extname(req.file.originalname || "").toLowerCase() || ".pdf";
    const url = await uploadToSupabase(`rh/seguros/${s.id}/${Date.now()}-${nomeSeguro(req.file.originalname)}`, req.file.buffer, req.file.mimetype || (ext === ".pdf" ? "application/pdf" : undefined));
    const doc = { nome: req.file.originalname || "documento", url, tipo: String(req.body?.tipo || "Documento").slice(0, 40), em: new Date().toISOString(), por: req.user?.name || null };
    const attachments = [...(Array.isArray(s.attachments) ? s.attachments : []), doc];
    await prisma.personnelInsurance.update({ where: { id: s.id }, data: { attachments } });
    res.status(201).json({ attachments });
  })
);

rhRoutes.delete(
  "/seguros/:id/documentos",
  requirePermission("rh", "edit"),
  asyncHandler(async (req, res) => {
    const url = String(req.query.url || "");
    const s = await prisma.personnelInsurance.findUnique({ where: { id: String(req.params.id) }, select: { id: true, attachments: true } });
    if (!s) return res.status(404).json({ error: "NOT_FOUND" });
    const L = Array.isArray(s.attachments) ? s.attachments : [];
    if (!L.some((a) => a?.url === url)) return res.status(404).json({ error: "DOC_NOT_FOUND" });
    const attachments = L.filter((a) => a?.url !== url);
    await prisma.personnelInsurance.update({ where: { id: s.id }, data: { attachments } });
    await deleteStoredFile(url).catch(() => null);
    res.json({ attachments });
  })
);

module.exports = { rhRoutes, __test: { ePedidoRh, tipoDe, mesDe, situacaoDe } };
