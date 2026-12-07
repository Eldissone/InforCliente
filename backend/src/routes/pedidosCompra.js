/**
 * Plano v746 Fase C — Pedido de Compra (porta de entrada de todas as compras), Painel de Compras
 * e Configurações de Compras (ver services/compras/processoCompra.js).
 *
 *   GET    /compras/pedidos                lista (+ alertas do painel)
 *   GET    /compras/pedidos/:id            um pedido (com as necessidades e as respostas da cotação)
 *   POST   /compras/pedidos                criar (qualquer utilizador — é a porta de entrada)
 *   PATCH  /compras/pedidos/:id            alterar (só na fase Pedido: quem pediu ou as Compras)
 *   POST   /compras/pedidos/:id/acao       cotar · cancelar · entrega · entregue
 *   POST   /compras/pedidos/:id/mensagem   conversa
 *   GET    /compras/pedidos/config         configurações
 *   PUT    /compras/pedidos/config         (administrador ou quem edita o Financeiro)
 *
 * «Pedir Cotação» cria as necessidades (WorkNeed, em cotação) ligadas ao pedido: aparecem nas
 * Cotações, onde se pedem e registam as propostas dos fornecedores.
 */

const express = require("express");
const { prisma } = require("../db");
const { asyncHandler } = require("../utils/http");
const { authRequired } = require("../middlewares/auth");
const { checkUserPermission } = require("../services/permissionResolver");
const PC = require("../services/compras/processoCompra");
const MP = require("../services/compras/mapaPonderado");
const PT = require("../services/purchase/purchaseTotals");

const router = express.Router();
router.use(authRequired);
// Os clientes (portal) não fazem nem veem pedidos de compra da empresa.
router.use((req, res, next) => {
  if (String(req.user?.role || "").toLowerCase() === "cliente") {
    return res.status(403).json({ error: "FORBIDDEN", message: "Os pedidos de compra são internos da empresa." });
  }
  next();
});

const quem = (req) => req.user?.name || req.user?.email || "";
const isAdmin = (req) => String(req.user?.role || "").toLowerCase() === "admin";
async function pode(req, modulo, acao) {
  if (isAdmin(req)) return true;
  try {
    const { allowed } = await checkUserPermission(req.user?.sub, req.user?.role, modulo, acao, "GET");
    return allowed === "true";
  } catch {
    return false;
  }
}
/** As Compras: quem gere stock / logística. */
const isCompras = async (req) => (await pode(req, "logistica", "edit")) || (await pode(req, "stock", "manage"));
const veTodos = async (req) => (await isCompras(req)) || (await pode(req, "logistica", "view")) || (await pode(req, "stock", "view")) || (await pode(req, "financeiro", "view"));
const podeConfig = async (req) => isAdmin(req) || (await pode(req, "financeiro", "edit"));
/** Quem pode aprovar cada passo: Compras · validação do mapa (Obras / Coordenação / Dir. Produção) · Direção. */
async function podeAprovar(req, passo) {
  if (isAdmin(req)) return true;
  if (passo === "comp") return isCompras(req);
  if (passo === "val") return pode(req, "obras", "approve");
  if (passo === "dir") return pode(req, "financeiro", "approve");
  return false;
}

const hojeKey = () => new Date().toISOString().slice(0, 10);
const registo = (hist, t, req) => [...(Array.isArray(hist) ? hist : []), { d: new Date().toISOString(), por: quem(req), t }].slice(-300);

async function lerConfig() {
  const s = await prisma.companySetting.findUnique({ where: { key: PC.CONFIG_KEY } });
  return s?.value || null;
}

const INCLUDE = {
  project: { select: { id: true, code: true, referencia: true, name: true } },
  needs: { select: { id: true, description: true, status: true, quotes: { select: { id: true, supplierId: true } } } },
};

function mapear(p) {
  const respostas = (p.needs || []).reduce((s, n) => s + (n.quotes || []).length, 0);
  const fornecedores = new Set((p.needs || []).flatMap((n) => (n.quotes || []).map((q) => q.supplierId))).size;
  return {
    ...p,
    fase: PC.FASES.find(([k]) => k === p.phase)?.[1] || p.phase,
    cor: PC.FASES.find(([k]) => k === p.phase)?.[2] || "#7a8580",
    obra: p.project ? [p.project.referencia || p.project.code, p.project.name].filter(Boolean).join(" · ") : null,
    respostas,
    fornecedores,
    mensagemPorResponder: PC.mensagemPorResponder(p),
  };
}

// ─── Configurações ──────────────────────────────────────────────────────────
router.get(
  "/config",
  asyncHandler(async (req, res) => {
    const c = PC.config(await lerConfig());
    return res.json({ ...c, hist: c.hist.slice(-40).reverse(), aprovadores: PC.APROVADORES, podeEditar: await podeConfig(req) });
  })
);

router.put(
  "/config",
  asyncHandler(async (req, res) => {
    if (!(await podeConfig(req))) return res.status(403).json({ error: "FORBIDDEN", message: "Só o administrador e a direção alteram as configurações de compras." });
    let value;
    try {
      value = PC.alterarConfig(await lerConfig(), req.body || {}, quem(req));
    } catch (e) {
      return res.status(e.status || 400).json({ error: "VALIDACAO", message: e.message });
    }
    await prisma.companySetting.upsert({ where: { key: PC.CONFIG_KEY }, create: { key: PC.CONFIG_KEY, value, label: "Compras — Configurações" }, update: { value } });
    return res.json({ ok: true });
  })
);

// ─── Pedidos ────────────────────────────────────────────────────────────────
router.get(
  "/",
  asyncHandler(async (req, res) => {
    const todos = await veTodos(req);
    const rows = await prisma.purchaseRequest.findMany({
      where: todos ? {} : { requestedById: req.user?.sub || "__nenhum__" },
      include: INCLUDE,
      orderBy: { createdAt: "desc" },
      take: 2000,
    });
    const items = rows.map(mapear);
    return res.json({
      items,
      fases: PC.FASES.map(([k, l, c]) => ({ k, l, c, n: items.filter((p) => p.phase === k).length })),
      areas: PC.AREAS.map(([k, l]) => ({ k, l })),
      alertas: PC.alertas(items, hojeKey()),
      compras: await isCompras(req),
      todos,
    });
  })
);

router.get(
  "/:id",
  asyncHandler(async (req, res) => {
    const p = await prisma.purchaseRequest.findUnique({ where: { id: req.params.id }, include: INCLUDE });
    if (!p) return res.status(404).json({ error: "NOT_FOUND" });
    if (!(await veTodos(req)) && p.requestedById !== req.user?.sub) return res.status(403).json({ error: "FORBIDDEN" });
    return res.json({ pedido: mapear(p), compras: await isCompras(req) });
  })
);

router.post(
  "/",
  asyncHandler(async (req, res) => {
    let d;
    try {
      d = PC.validarPedido(req.body || {});
    } catch (e) {
      return res.status(e.status || 400).json({ error: "VALIDACAO", message: e.message });
    }
    const ano = hojeKey().slice(0, 4);
    const p = await prisma.$transaction(async (tx) => {
      const nums = (await tx.purchaseRequest.findMany({ where: { number: { startsWith: `CP-${ano}-` } }, select: { number: true } })).map((x) => x.number);
      return tx.purchaseRequest.create({
        data: {
          ...d,
          number: PC.proximoNumero(nums, ano),
          requisitionId: req.body?.requisitionId || null,
          requestedById: req.user?.sub || null,
          requestedByName: quem(req) || null,
          history: registo([], `Pedido criado${d.urgent ? " (URGENTE)" : ""} — ${d.items.length} artigo(s)`, req),
        },
        include: INCLUDE,
      });
    });
    return res.status(201).json({ pedido: mapear(p) });
  })
);

router.patch(
  "/:id",
  asyncHandler(async (req, res) => {
    const p = await prisma.purchaseRequest.findUnique({ where: { id: req.params.id } });
    if (!p) return res.status(404).json({ error: "NOT_FOUND" });
    if (p.phase !== "PEDIDO") return res.status(409).json({ error: "FASE", message: "Só se altera um pedido na fase «Pedido»." });
    if (p.requestedById !== req.user?.sub && !(await isCompras(req))) return res.status(403).json({ error: "FORBIDDEN" });
    let d;
    try {
      d = PC.validarPedido(req.body || {});
    } catch (e) {
      return res.status(e.status || 400).json({ error: "VALIDACAO", message: e.message });
    }
    const r = await prisma.purchaseRequest.update({ where: { id: p.id }, data: { ...d, history: registo(p.history, "Pedido alterado", req) }, include: INCLUDE });
    return res.json({ pedido: mapear(r) });
  })
);

router.post(
  "/:id/acao",
  asyncHandler(async (req, res) => {
    const acao = String(req.body?.acao || "");
    const p = await prisma.purchaseRequest.findUnique({ where: { id: req.params.id } });
    if (!p) return res.status(404).json({ error: "NOT_FOUND" });
    const comp = await isCompras(req);
    const dono = p.requestedById === req.user?.sub;
    if (acao === "cancelar" ? !(comp || dono) : !comp) return res.status(403).json({ error: "FORBIDDEN", message: acao === "cancelar" ? "Só quem pediu ou as Compras cancelam." : "Só as Compras fazem esta ação." });
    let fase;
    try {
      fase = PC.transicao(p.phase, acao);
    } catch (e) {
      return res.status(e.status || 400).json({ error: "VALIDACAO", message: e.message });
    }
    const motivo = String(req.body?.motivo || "").trim();
    if (acao === "cancelar" && !motivo) return res.status(400).json({ error: "VALIDACAO", message: "Diga o motivo do cancelamento." });
    const r = await prisma.$transaction(async (tx) => {
      let nota = { cotar: "Enviado para cotação", cancelar: `Pedido cancelado: ${motivo}`, entrega: "Em entrega", entregue: "Entregue" }[acao];
      if (acao === "cotar") {
        // as necessidades da cotação, uma por artigo, ligadas a este pedido
        const items = Array.isArray(p.items) ? p.items : [];
        for (const it of items) {
          await tx.workNeed.create({
            data: {
              projectId: p.projectId || null,
              description: it.desc,
              quantity: String(it.q || 1),
              unit: it.un || "UN",
              status: "IN_QUOTATION",
              priority: p.urgent ? "ALTA" : "MEDIA",
              responsible: p.requestedByName || null,
              notes: [`Pedido de compra ${p.number}`, p.area !== "OBRA" ? PC.AREAS.find(([k]) => k === p.area)?.[1] : null, p.vehicle, it.obs].filter(Boolean).join(" · "),
              purchaseRequestId: p.id,
            },
          });
        }
        nota = `Enviado para cotação — ${items.length} necessidade(s) nas Cotações`;
      }
      return tx.purchaseRequest.update({ where: { id: p.id }, data: { phase: fase, history: registo(p.history, nota, req) }, include: INCLUDE });
    });
    return res.json({ pedido: mapear(r) });
  })
);

router.post(
  "/:id/mensagem",
  asyncHandler(async (req, res) => {
    const t = String(req.body?.texto || "").trim();
    if (!t) return res.status(400).json({ error: "VALIDACAO", message: "Escreva a mensagem." });
    const p = await prisma.purchaseRequest.findUnique({ where: { id: req.params.id } });
    if (!p) return res.status(404).json({ error: "NOT_FOUND" });
    const comp = await isCompras(req);
    const dono = p.requestedById === req.user?.sub;
    if (!comp && !dono && !(await veTodos(req))) return res.status(403).json({ error: "FORBIDDEN" });
    const lado = comp && !dono ? "comp" : "req";
    const chat = [...(Array.isArray(p.chat) ? p.chat : []), { d: new Date().toISOString(), por: quem(req), porId: req.user?.sub || null, t: t.slice(0, 2000), lado }].slice(-300);
    const r = await prisma.purchaseRequest.update({ where: { id: p.id }, data: { chat }, include: INCLUDE });
    return res.json({ pedido: mapear(r) });
  })
);

// ─── Fase C · parte 2: mapa com pesos, escolha, aprovação por escalões, notas de encomenda ───
const NEEDS_MAPA = {
  needs: {
    select: {
      id: true,
      description: true,
      unit: true,
      quantity: true,
      quotes: {
        select: { id: true, supplierId: true, quotedPrice: true, creditTermDays: true, deliveryDays: true, channel: true, writtenConfirmed: true, notes: true, supplier: { select: { name: true } } },
      },
    },
    orderBy: { createdAt: "asc" },
  },
};
const paraMapa = (p) =>
  (p.needs || []).map((n) => ({
    id: n.id,
    description: n.description,
    unit: n.unit,
    quantity: Number(n.quantity) || 1,
    quotes: (n.quotes || []).map((q) => ({
      id: q.id,
      supplierId: q.supplierId,
      supplierName: q.supplier?.name || "Fornecedor",
      unitPrice: Number(q.quotedPrice) || 0,
      creditDays: q.creditTermDays || 0,
      deliveryDays: q.deliveryDays,
      channel: q.channel,
      written: q.writtenConfirmed,
      notes: q.notes,
    })),
  }));

async function carregarParaMapa(id) {
  return prisma.purchaseRequest.findUnique({ where: { id }, include: { ...NEEDS_MAPA, project: { select: { id: true, code: true, referencia: true, name: true } } } });
}

router.get(
  "/:id/mapa",
  asyncHandler(async (req, res) => {
    const p = await carregarParaMapa(req.params.id);
    if (!p) return res.status(404).json({ error: "NOT_FOUND" });
    if (!(await veTodos(req)) && p.requestedById !== req.user?.sub) return res.status(403).json({ error: "FORBIDDEN" });
    const cfg = await lerConfig();
    const M = MP.mapa(paraMapa(p), cfg, p.urgent);
    const total = p.choice?.total || 0;
    const prox = p.phase === "POR_APROVAR" ? MP.proximo(total, p.approvals, cfg) : null;
    return res.json({
      mapa: M,
      canais: MP.CANAIS,
      passos: total ? MP.passos(total, cfg).map((k) => ({ k, l: PC.APROVADORES[k], feito: p.approvals?.[k] || null })) : [],
      proximo: prox,
      possoAprovar: prox ? await podeAprovar(req, prox) : false,
      compras: await isCompras(req),
      escalao: total ? PC.escalao(total, cfg) : null,
    });
  })
);

/** Prazo de entrega, canal e confirmação escrita das propostas de um fornecedor neste pedido. */
router.patch(
  "/:id/fornecedor/:supplierId",
  asyncHandler(async (req, res) => {
    if (!(await isCompras(req))) return res.status(403).json({ error: "FORBIDDEN" });
    const p = await carregarParaMapa(req.params.id);
    if (!p) return res.status(404).json({ error: "NOT_FOUND" });
    if (!["EM_COTACAO"].includes(p.phase)) return res.status(409).json({ error: "FASE", message: "Só se alteram as propostas com o pedido em cotação." });
    const b = req.body || {};
    if (b.channel && !MP.CANAIS.includes(b.channel)) return res.status(400).json({ error: "VALIDACAO", message: "Canal inválido." });
    const ids = (p.needs || []).flatMap((n) => n.quotes.filter((q) => q.supplierId === req.params.supplierId).map((q) => q.id));
    if (!ids.length) return res.status(404).json({ error: "NOT_FOUND", message: "Este fornecedor não tem propostas neste pedido." });
    await prisma.needQuote.updateMany({
      where: { id: { in: ids } },
      data: {
        ...(b.deliveryDays !== undefined ? { deliveryDays: b.deliveryDays === "" || b.deliveryDays == null ? null : Math.max(0, Math.round(Number(b.deliveryDays) || 0)) } : {}),
        ...(b.channel !== undefined ? { channel: b.channel || null } : {}),
        ...(b.written !== undefined ? { writtenConfirmed: Boolean(b.written) } : {}),
      },
    });
    return res.json({ ok: true, propostas: ids.length });
  })
);

/** As Compras submetem a escolha (conta como a aprovação delas) → Por Aprovar. */
router.post(
  "/:id/escolha",
  asyncHandler(async (req, res) => {
    if (!(await isCompras(req))) return res.status(403).json({ error: "FORBIDDEN", message: "Só as Compras submetem o mapa." });
    const p = await carregarParaMapa(req.params.id);
    if (!p) return res.status(404).json({ error: "NOT_FOUND" });
    if (p.phase !== "EM_COTACAO") return res.status(409).json({ error: "FASE", message: "O pedido não está em cotação." });
    const cfg = await lerConfig();
    let e;
    try {
      e = MP.escolher(MP.mapa(paraMapa(p), cfg, p.urgent), req.body || {}, cfg);
    } catch (er) {
      return res.status(er.status || 400).json({ error: "VALIDACAO", message: er.message });
    }
    const agora = new Date().toISOString();
    const approvals = { comp: { d: agora, por: quem(req), porId: req.user?.sub || null, auto: true } };
    const choice = { ...e, d: agora, por: quem(req) };
    const r = await prisma.purchaseRequest.update({
      where: { id: p.id },
      data: {
        phase: "POR_APROVAR",
        choice,
        approvals,
        history: registo(p.history, `Mapa submetido: ${e.grupos.map((g) => g.forn).join(", ")} · ${e.total.toFixed(2)} (escalão ${e.escalao})${e.justMin ? ` · abaixo do mínimo de cotações: ${e.justMin}` : ""}`, req),
      },
      include: INCLUDE,
    });
    return res.json({ pedido: mapear(r), proximo: MP.proximo(e.total, approvals, cfg) });
  })
);

/** Aprovar o passo que está por aprovar. No último passo: Encomendado e as notas de encomenda. */
router.post(
  "/:id/aprovar",
  asyncHandler(async (req, res) => {
    const p = await prisma.purchaseRequest.findUnique({ where: { id: req.params.id } });
    if (!p) return res.status(404).json({ error: "NOT_FOUND" });
    if (p.phase !== "POR_APROVAR" || !p.choice) return res.status(409).json({ error: "FASE", message: "O pedido não está à espera de aprovação." });
    const cfg = await lerConfig();
    const passo = MP.proximo(p.choice.total, p.approvals, cfg);
    if (!passo) return res.status(409).json({ error: "FASE", message: "Já está tudo aprovado." });
    if (!(await podeAprovar(req, passo))) return res.status(403).json({ error: "NAO_E_A_SUA_VEZ", message: `Este passo é de: ${PC.APROVADORES[passo]}.` });
    const approvals = { ...(p.approvals || {}), [passo]: { d: new Date().toISOString(), por: quem(req), porId: req.user?.sub || null, nota: String(req.body?.nota || "").trim() || null } };
    const seguinte = MP.proximo(p.choice.total, approvals, cfg);
    const r = await prisma.$transaction(async (tx) => {
      if (seguinte) {
        return tx.purchaseRequest.update({ where: { id: p.id }, data: { approvals, history: registo(p.history, `${passo === "val" ? "Mapa validado" : `Aprovado (${PC.APROVADORES[passo]})`} — falta ${PC.APROVADORES[seguinte]}`, req) }, include: INCLUDE });
      }
      // tudo aprovado: notas de encomenda, uma por fornecedor; as propostas escolhidas ficam adjudicadas
      const ano = new Date().toISOString().slice(0, 4);
      const todas = (await tx.purchaseRequest.findMany({ select: { orderNotes: true } })).flatMap((x) => (Array.isArray(x.orderNotes) ? x.orderNotes.map((n) => n.num) : []));
      const nums = MP.proximaNE(todas, ano, p.choice.grupos.length);
      const agora = new Date().toISOString();
      const notas = p.choice.grupos.map((g, i) => ({ num: nums[i], d: agora, por: quem(req), supplierId: g.supplierId, forn: g.forn, linhas: g.linhas, total: g.total, creditDays: g.creditDays, deliveryDays: g.deliveryDays, iva: PC.config(cfg).iva, rpId: null, rpNum: null }));
      const ids = p.choice.grupos.flatMap((g) => g.linhas.map((l) => l.quoteId));
      if (ids.length) await tx.needQuote.updateMany({ where: { id: { in: ids } }, data: { selected: true } });
      return tx.purchaseRequest.update({
        where: { id: p.id },
        data: { approvals, phase: "ENCOMENDADO", orderNotes: notas, history: registo(p.history, `Aprovado (${PC.APROVADORES[passo]}) — notas de encomenda ${nums.join(", ")}`, req) },
        include: INCLUDE,
      });
    });
    return res.json({ pedido: mapear(r), proximo: seguinte });
  })
);

/** Devolver à cotação (quem aprova não concorda): a escolha e as aprovações apagam-se. */
router.post(
  "/:id/devolver",
  asyncHandler(async (req, res) => {
    const motivo = String(req.body?.motivo || "").trim();
    if (!motivo) return res.status(400).json({ error: "VALIDACAO", message: "Diga porque volta à cotação." });
    const p = await prisma.purchaseRequest.findUnique({ where: { id: req.params.id } });
    if (!p) return res.status(404).json({ error: "NOT_FOUND" });
    if (p.phase !== "POR_APROVAR") return res.status(409).json({ error: "FASE", message: "Só se devolve um pedido à espera de aprovação." });
    const cfg = await lerConfig();
    const passo = MP.proximo(p.choice?.total || 0, p.approvals, cfg);
    if (!(await isCompras(req)) && !(passo && (await podeAprovar(req, passo)))) return res.status(403).json({ error: "FORBIDDEN" });
    const r = await prisma.purchaseRequest.update({ where: { id: p.id }, data: { phase: "EM_COTACAO", choice: null, approvals: {}, history: registo(p.history, `Devolvido à cotação: ${motivo}`, req) }, include: INCLUDE });
    return res.json({ pedido: mapear(r) });
  })
);

/**
 * Da nota de encomenda nasce a requisição de pagamento (Centro de Pagamentos), já preenchida.
 * Decisão da direção: duas aprovações — a requisição segue a Matriz de Aprovação dos pagamentos.
 */
router.post(
  "/:id/ne/:num/requisicao",
  asyncHandler(async (req, res) => {
    if (!(await isCompras(req))) return res.status(403).json({ error: "FORBIDDEN", message: "Só as Compras criam a requisição de pagamento." });
    const p = await prisma.purchaseRequest.findUnique({ where: { id: req.params.id }, include: { project: { select: { id: true, code: true } } } });
    if (!p) return res.status(404).json({ error: "NOT_FOUND" });
    const notas = Array.isArray(p.orderNotes) ? p.orderNotes : [];
    const i = notas.findIndex((n) => n.num === req.params.num);
    if (i < 0) return res.status(404).json({ error: "NOT_FOUND", message: "Nota de encomenda não encontrada." });
    const n = notas[i];
    if (n.rpId) return res.status(409).json({ error: "JA_TEM", message: `Esta nota de encomenda já tem a requisição ${n.rpNum}.` });
    const { generateOrderNumber, notifyOrderForApproval } = require("./purchaseOrders");
    const sup = await prisma.supplier.findUnique({ where: { id: n.supplierId }, select: { id: true, name: true } });
    const credito = Number(n.creditDays) > 0;
    const hoje = new Date();
    const venc = new Date(hoje.getTime() + (credito ? Number(n.creditDays) : 0) * 86400000);
    const tipo = p.area === "OBRA" ? "OBRA" : p.area === "FROTA" || p.area === "OFICINA" ? "FROTA" : "SEDE";
    const items = (n.linhas || []).map((l, k) => PT.itemRowForDb({ name: String(l.desc || "").toUpperCase(), quantity: Number(l.q) || 1, unit: l.un || "UN", unitPrice: Number(l.pu) || 0, vatPercent: Number(n.iva) || 0, withholdingPercent: 0, notes: null }, k));
    const total = Math.round((n.total * (1 + (Number(n.iva) || 0) / 100)) * 100) / 100;
    const order = await prisma.purchaseOrder.create({
      data: {
        number: await generateOrderNumber(),
        type: "PEDIDO",
        status: "PENDENTE_APROVACAO",
        priority: p.urgent ? "URGENTE" : "NORMAL",
        requestedByName: p.requestedByName || quem(req) || "—",
        requestedById: p.requestedById || req.user?.sub || null,
        description: `Nota de Encomenda ${n.num} · Pedido de compra ${p.number}${p.title ? ` · ${p.title}` : ""}`,
        justification: p.justification || null,
        requiresQuote: false,
        projectId: p.projectId || null,
        currency: "AOA",
        totalValue: total,
        requestType: tipo,
        paymentMode: "FORN",
        paymentTerm: credito ? "CREDITO" : "PRONTO",
        supplierId: sup?.id || null,
        supplierName: sup?.name || n.forn,
        dueDate: venc,
        typeData: { neNum: n.num, cpId: p.id, cpNum: p.number, dataPedido: hoje.toISOString().slice(0, 10), ...(tipo === "FROTA" ? { viatura: p.vehicle || "", natureza: "Outros Custos" } : {}), ...(credito ? { diasCredito: Number(n.creditDays) } : {}) },
        items: { create: items },
        history: { create: { action: "CRIADO", toStatus: "PENDENTE_APROVACAO", userId: req.user?.sub || null, userName: quem(req) || null, notes: `Criado a partir da nota de encomenda ${n.num} (pedido de compra ${p.number}, compra já aprovada) — segue a aprovação do pagamento` } },
      },
    });
    notas[i] = { ...n, rpId: order.id, rpNum: order.number };
    await prisma.purchaseRequest.update({ where: { id: p.id }, data: { orderNotes: notas, history: registo(p.history, `Requisição de pagamento ${order.number} criada a partir de ${n.num}`, req) } });
    try {
      notifyOrderForApproval(req, order);
    } catch {
      /* a notificação não impede a requisição */
    }
    return res.status(201).json({ requisicao: { id: order.id, number: order.number } });
  })
);

module.exports = { pedidosCompraRoutes: router };
