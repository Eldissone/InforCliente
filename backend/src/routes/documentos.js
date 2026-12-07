/**
 * D1 Gestão Documental (X-Soft) e D4 Arquivo de Documentos — `/finance/documentos`.
 *
 * Junta os documentos que o sistema já guarda (anexos dos pedidos de pagamento, faturas
 * emitidas, notas de liquidação, fotos das despesas sem comprovante) com o arquivo
 * carregado à mão. O D1 marca o que já foi enviado à contabilidade (X-Soft) ou que não
 * se envia; nada é enviado sozinho — o envio é por email, documento a documento.
 * Ver: `financeiro:view`; marcar envios, email e arquivo: `financeiro:edit`.
 */

const express = require("express");
const multer = require("multer");
const { prisma } = require("../db");
const { authRequired, requirePermission } = require("../middlewares/auth");
const { asyncHandler } = require("../utils/http");
const { uploadToSupabase } = require("../utils/storage");
const PT = require("../services/purchase/purchaseTotals");
const D = require("../services/finance/documentos");
const CPM = require("../services/finance/comprovativosMovimento");

const router = express.Router();
router.use(authRequired);
const ver = requirePermission("financeiro", "view");
const editar = requirePermission("financeiro", "edit");
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 25 * 1024 * 1024 } });

router.use((req, res, next) => {
  if (!prisma.archiveDocument || !prisma.documentDelivery) return res.status(503).json({ error: "PRISMA_DESATUALIZADO", message: "Reinicie o servidor (prisma generate) para usar a Gestão Documental." });
  next();
});

const quem = (req) => req.user?.name || req.user?.email || "";
const dia = (d) => (d ? new Date(d).toISOString().slice(0, 10) : null);
const hojeKey = () => new Date().toISOString().slice(0, 10);

/** Todos os documentos, numa só lista: { key, url, nome, tipo, origem, ref, pedidoId, terceiro, valor, data, validade, pronto, arquivoId }. */
async function todosOsDocumentos() {
  const docs = [];
  const falta = [];
  const add = (d) => d.url && docs.push({ key: d.url, ...d });

  // 1. Pedidos de pagamento: proforma, fatura, autofaturação, comprovativo
  const pedidos = await prisma.purchaseOrder.findMany({
    where: { deletedAt: null, status: { notIn: ["CANCELADO", "NAO_APROVADO", "RASCUNHO"] } },
    include: { items: { select: { docException: true } }, paymentPlan: { include: { installments: true } }, requisition: { include: { attachments: true } } },
    orderBy: { createdAt: "desc" },
    take: 5000,
  });
  const ids = pedidos.map((o) => o.id);
  const conc = new Set(ids.length ? (await prisma.bankMovement.findMany({ where: { purchaseOrderId: { in: ids } }, select: { purchaseOrderId: true } })).map((m) => m.purchaseOrderId) : []);
  for (const o of pedidos) {
    const meta = new Map((Array.isArray(o.typeData?.faturas) ? o.typeData.faturas : []).map((f) => [f.attId, f]));
    const atts = (o.requisition?.attachments || []).map((a) => ({ a, tipo: D.tipoDoAnexo(a.fileName, meta.get(a.id)), m: meta.get(a.id) }));
    const terceiro = o.supplierName || o.typeData?.benefNome || o.typeData?.por || "—";
    const total = PT.orderTotals(o).total;
    const p = {
      status: o.status,
      items: o.items,
      temFatura: atts.some((x) => x.tipo === "Fatura" || x.tipo === "Autofaturação"),
      temComprovativo: atts.some((x) => x.tipo === "Comprovativo de Pagamento"),
      conciliado: conc.has(o.id),
    };
    const pronto = D.pedidoPronto(p);
    const f = D.documentosEmFalta(p);
    if (f.length) falta.push({ id: o.id, number: o.number, terceiro, total, falta: f });
    for (const x of atts) {
      add({
        url: x.a.url,
        nome: x.a.fileName,
        tipo: x.tipo,
        origem: "Contas a pagar",
        ref: `${o.number}${x.m?.num ? ` · ${x.m.tipo || "FT"} ${x.m.num}` : ""}`,
        pedidoId: o.id,
        terceiro,
        valor: total,
        data: x.m?.data || dia(x.a.createdAt),
        pronto,
      });
    }
  }

  // 1b. v732/v750: comprovativos guardados nos movimentos bancários (pagamento ou recebimento)
  const movs = await prisma.bankMovement.findMany({
    where: { OR: [{ purchaseOrderId: { not: null } }, { NOT: { attachments: { equals: [] } } }] },
    select: {
      id: true, direction: true, movementType: true, amount: true, movementDate: true, effectiveDate: true, description: true, purchaseOrderId: true, attachments: true,
      supplier: { select: { name: true } },
      receipts: { select: { invoice: { select: { docNumber: true, client: { select: { name: true } }, project: { select: { client: { select: { name: true } } } } } } } },
    },
  });
  const porUrl = new Map(docs.map((d) => [d.key, d]));
  const numPedido = new Map(pedidos.map((o) => [o.id, o.number]));
  for (const m of movs) {
    for (const a of CPM.anexosDe(m)) {
      const ja = porUrl.get(a.url);
      if (ja) {
        ja.movId = m.id;
        continue;
      }
      const entrada = m.direction === "ENTRADA";
      const clientes = [...new Set((m.receipts || []).map((r) => r.invoice?.client?.name || r.invoice?.project?.client?.name).filter(Boolean))];
      const faturas = (m.receipts || []).map((r) => r.invoice?.docNumber).filter(Boolean);
      const d = {
        key: a.url,
        url: a.url,
        nome: a.nome,
        tipo: a.tipo || (entrada ? CPM.TIPO_REC : CPM.TIPO_PAG),
        origem: "Banco",
        ref: m.purchaseOrderId ? numPedido.get(m.purchaseOrderId) || "Pedido" : faturas.length ? `Recebimento ${faturas.join(", ")}` : String(m.description || "").slice(0, 60),
        pedidoId: m.purchaseOrderId || null,
        movId: m.id,
        terceiro: clientes.join(", ") || m.supplier?.name || String(m.description || "").slice(0, 60),
        valor: Math.abs(Number(m.amount) || 0),
        data: dia(m.effectiveDate || m.movementDate),
        pronto: true,
      };
      docs.push(d);
      porUrl.set(d.key, d);
    }
  }
  // v752: pedidos pagos por várias saídas — cada saída sem comprovativo próprio fica com o seu
  const pares = {};
  const porPedido = new Map();
  movs.filter((m) => m.purchaseOrderId && m.direction === "SAIDA").forEach((m) => porPedido.set(m.purchaseOrderId, [...(porPedido.get(m.purchaseOrderId) || []), m]));
  for (const [pid, L] of porPedido) {
    if (L.length < 2) continue;
    const usados = new Set(L.flatMap((m) => CPM.anexosDe(m).map((a) => a.url)));
    const livres = L.filter((m) => !CPM.anexosDe(m).length);
    const comps = docs.filter((d) => d.pedidoId === pid && d.tipo === CPM.TIPO_PAG && !usados.has(d.key)).map((d) => ({ url: d.key, nome: d.nome }));
    if (!livres.length || !comps.length) continue;
    CPM.emparelhar(livres, comps).forEach((a, movId) => (pares[movId] = a.url));
  }

  // 2. Faturas emitidas (Centro de Recebimentos)
  const faturas = await prisma.invoice.findMany({
    where: { documentPath: { not: null } },
    select: { id: true, docNumber: true, docDate: true, grossAmount: true, documentPath: true, documentName: true, project: { select: { code: true, name: true } }, client: { select: { name: true } } },
  });
  for (const i of faturas) {
    add({ url: i.documentPath, nome: i.documentName || "fatura", tipo: "Fatura Emitida", origem: "Faturação", ref: i.docNumber || "—", terceiro: i.project ? [i.project.code, i.project.name].filter(Boolean).join(" · ") : i.client?.name || "", valor: Number(i.grossAmount) || 0, data: dia(i.docDate), pronto: true });
  }

  // 3. Notas de liquidação dos impostos (só arquivo)
  const impostos = await prisma.taxObligation.findMany({ where: { docPath: { not: null } }, select: { type: true, referenceMonth: true, rupe: true, docPath: true, docName: true, dueDate: true, amount: true } });
  for (const t of impostos) {
    add({ url: t.docPath, nome: t.docName || "nota", tipo: "Nota de liquidação", origem: "Impostos", ref: t.rupe || "", terceiro: `${t.type} ${t.referenceMonth}`, valor: Number(t.amount) || 0, data: dia(t.dueDate) });
  }

  // 4. Despesas sem comprovante: foto / nota (só arquivo; não vai para o X-Soft)
  let dscPorTratar = 0;
  if (prisma.expenseNoReceipt) {
    const dsc = await prisma.expenseNoReceipt.findMany({ where: { deletedAt: null }, select: { number: true, date: true, total: true, responsible: true, attachmentUrl: true, attachmentName: true, lines: true } });
    const DS = require("../services/finance/despesasSemComprovante");
    for (const d of dsc) {
      if (DS.estadoDespesa(d) !== "ok") dscPorTratar++;
      if (d.attachmentUrl) add({ url: d.attachmentUrl, nome: d.attachmentName || "foto", tipo: "Foto / nota de despesa", origem: "Despesas sem comprovante", ref: d.number, terceiro: d.responsible, valor: Number(d.total) || 0, data: dia(d.date) });
    }
  }

  // 5. Arquivo carregado à mão
  const arq = prisma.archiveDocument ? await prisma.archiveDocument.findMany({ where: { deletedAt: null }, orderBy: { createdAt: "desc" } }) : [];
  for (const a of arq) {
    add({ url: a.url, nome: a.fileName || a.name, tipo: a.docType, origem: "Arquivo", ref: a.reference || "", terceiro: [a.name, a.entity].filter(Boolean).join(" · "), valor: null, data: dia(a.date) || dia(a.createdAt), validade: dia(a.expiresAt), arquivoId: a.id });
  }

  // o mesmo ficheiro conta uma vez (o primeiro que aparece)
  const vistos = new Set();
  const unicos = docs.filter((d) => (vistos.has(d.key) ? false : vistos.add(d.key)));
  unicos.sort((a, b) => String(b.data || "").localeCompare(String(a.data || "")));
  return { docs: unicos, falta, dscPorTratar, pares };
}

async function lerCfg() {
  const s = await prisma.companySetting.findUnique({ where: { key: D.XSOFT_KEY } });
  return { email: s?.value?.email || "" };
}

router.get(
  "/",
  ver,
  asyncHandler(async (_req, res) => {
    const { docs, falta, dscPorTratar, pares } = await todosOsDocumentos();
    const entregas = await prisma.documentDelivery.findMany();
    const L = D.comEstado(docs, entregas);
    res.json({
      hoje: hojeKey(),
      docs: L,
      xsoftTipos: D.TIPOS_XSOFT,
      arquivoTipos: D.TIPOS_ARQUIVO,
      falta,
      dscPorTratar,
      pares,
      aExpirar: D.aExpirar(L, hojeKey()).length,
      cfg: await lerCfg(),
    });
  })
);

router.put(
  "/cfg",
  editar,
  asyncHandler(async (req, res) => {
    const email = String(req.body?.email || "").trim();
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({ error: "EMAIL", message: "Email inválido." });
    await prisma.companySetting.upsert({
      where: { key: D.XSOFT_KEY },
      create: { key: D.XSOFT_KEY, value: { email }, label: "Gestão Documental — email do X-Soft", updatedById: req.user?.sub || null },
      update: { value: { email }, updatedById: req.user?.sub || null },
    });
    res.json({ email });
  })
);

/** Marcar documentos: { keys: [...], acao: "enviado" | "nao" | "repor", motivo } */
router.post(
  "/xsoft",
  editar,
  asyncHandler(async (req, res) => {
    const keys = [...new Set((Array.isArray(req.body?.keys) ? req.body.keys : []).map(String).filter(Boolean))].slice(0, 2000);
    const acao = String(req.body?.acao || "");
    if (!keys.length || !["enviado", "nao", "repor"].includes(acao)) return res.status(400).json({ error: "VALIDACAO", message: "Escolha os documentos e a ação." });
    if (acao === "nao" && !String(req.body?.motivo || "").trim()) return res.status(400).json({ error: "MOTIVO", message: "Diga porque não se envia." });
    if (acao === "repor") {
      await prisma.documentDelivery.deleteMany({ where: { key: { in: keys } } });
    } else {
      const status = acao === "enviado" ? "ENVIADO" : "NAO_ENVIAR";
      const reason = acao === "nao" ? String(req.body.motivo).trim() : null;
      await prisma.$transaction(
        keys.map((key) =>
          prisma.documentDelivery.upsert({ where: { key }, create: { key, status, reason, byName: quem(req) || null }, update: { status, reason, byName: quem(req) || null, at: new Date() } })
        )
      );
    }
    res.json({ ok: true, n: keys.length });
  })
);

// ─── D4: arquivo carregado à mão ─────────────────────────────────────────────
router.post(
  "/arquivo",
  editar,
  upload.single("file"),
  asyncHandler(async (req, res) => {
    const b = req.body || {};
    if (!req.file) return res.status(400).json({ error: "FALTA_FICHEIRO", message: "Escolha o ficheiro." });
    if (!String(b.name || "").trim()) return res.status(400).json({ error: "VALIDACAO", message: "Falta a designação do documento." });
    const okD = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v || "")) ? new Date(`${v}T00:00:00Z`) : null);
    const ext = (req.file.originalname || "doc").split(".").pop();
    const url = await uploadToSupabase(`arquivo/${Date.now()}-${Math.random().toString(36).slice(2, 7)}.${ext}`, req.file.buffer, req.file.mimetype);
    const a = await prisma.archiveDocument.create({
      data: {
        docType: D.TIPOS_ARQUIVO.includes(b.docType) ? b.docType : "Outro",
        name: String(b.name).trim(),
        entity: b.entity ? String(b.entity).trim() : null,
        reference: b.reference ? String(b.reference).trim() : null,
        date: okD(b.date),
        expiresAt: okD(b.expiresAt),
        notes: b.notes ? String(b.notes).trim() : null,
        url,
        fileName: req.file.originalname || null,
        mimeType: req.file.mimetype || null,
        createdById: req.user?.sub || null,
        createdByName: quem(req) || null,
      },
    });
    res.status(201).json(a);
  })
);

router.delete(
  "/arquivo/:id",
  editar,
  asyncHandler(async (req, res) => {
    const a = await prisma.archiveDocument.findUnique({ where: { id: String(req.params.id) } });
    if (!a || a.deletedAt) return res.status(404).json({ error: "NOT_FOUND" });
    await prisma.archiveDocument.update({ where: { id: a.id }, data: { deletedAt: new Date() } });
    res.json({ ok: true });
  })
);

module.exports = { documentosRoutes: router, __test: { todosOsDocumentos } };
