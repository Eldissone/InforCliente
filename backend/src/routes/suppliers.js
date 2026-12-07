const express = require("express");
const { z } = require("zod");
const { prisma } = require("../db");
const { authRequired, requirePermission } = require("../middlewares/auth");
const { asyncHandler } = require("../utils/http");
const { syncSupplierBankAccounts, supplierInclude } = require("../services/supplierBankAccounts");
const { consultarNifAgt, normalizeNif } = require("../services/agtNifLookup");
const { tiposSemPermissao, exigirAlgumTipo, rotaAntigaDeCriacao } = require("../services/terceiros/acesso");
const {
  normalizeSearchKey,
  withUppercaseProductName,
  productSearchWhere,
} = require("../utils/productName");

const bankAccountInput = z.object({
  bankName: z.string().min(1),
  iban: z.string().min(1),
  isPrimary: z.boolean().optional(),
});

const percentSchema = z.coerce.number().min(0).max(100).optional().nullable();

const supplierBodySchema = z.object({
  name: z.string().min(1),
  nif: z.string().optional().nullable(),
  contact: z.string().optional().nullable(),
  phone: z.string().optional().nullable(),
  email: z.preprocess(
    (v) => (v === "" || v == null ? null : v),
    z.string().email().optional().nullable()
  ),
  address: z.string().optional().nullable(),
  category: z.string().optional().nullable(),
  iban: z.string().optional().nullable(),
  paymentTerm: z.string().optional().nullable(),
  vatPercent: percentSchema,
  withholdingPercent: percentSchema,
  discountPercent: percentSchema,
  vatRegime: z.string().optional().nullable(),
  agtStatus: z.string().optional().nullable(),
  agtType: z.string().optional().nullable(),
  type: z.enum(["MATERIAL", "SERVICO", "TRANSPORTADOR"]).optional(),
  bankAccounts: z.array(bankAccountInput).optional(),
});

const nifBodySchema = z.object({
  nif: z.string().min(1),
  type: z.enum(["MATERIAL", "SERVICO", "TRANSPORTADOR"]).optional(),
  iban: z.string().optional().nullable(),
  phone: z.string().optional().nullable(),
  email: z.preprocess(
    (v) => (v === "" || v == null ? null : v),
    z.string().email().optional().nullable()
  ),
});

async function findSupplierByNif(nif) {
  const digits = normalizeNif(nif);
  if (!digits) return null;

  const exact = await prisma.supplier.findFirst({
    where: { nif: digits },
    include: supplierInclude,
    orderBy: { updatedAt: "desc" },
  });
  if (exact) return exact;

  const rows = await prisma.$queryRaw`
    SELECT id FROM "Supplier"
    WHERE nif IS NOT NULL
      AND regexp_replace(nif, '[^0-9]', '', 'g') = ${digits}
    ORDER BY "updatedAt" DESC
    LIMIT 1
  `;
  const id = rows?.[0]?.id;
  if (!id) return null;
  return prisma.supplier.findUnique({
    where: { id },
    include: supplierInclude,
  });
}

function duplicateNifResponse(existing) {
  return {
    error: "Já existe um fornecedor cadastrado com este NIF.",
    existingSupplier: existing,
  };
}

const catalogProductSelect = {
  id: true,
  name: true,
  sku: true,
  unit: true,
  category: true,
  aliases: { select: { id: true, alias: true }, orderBy: { alias: "asc" } },
};

const supplierProductInclude = {
  product: { select: { id: true, name: true, sku: true, unit: true, category: true } },
};

async function ensureCommercialAlias(product, commercialName) {
  const display = String(commercialName || "").replace(/\s+/g, " ").trim();
  if (!display || !product?.id) return;
  const key = normalizeSearchKey(display);
  if (!key || key === normalizeSearchKey(product.name)) return;
  const existing = await prisma.productAlias.findUnique({ where: { normalized: key } });
  if (existing) return;
  try {
    await prisma.productAlias.create({
      data: { productId: product.id, alias: display, normalized: key },
    });
  } catch (err) {
    if (err.code !== "P2002") throw err;
  }
}

function duplicateCatalogOfferResponse(existing) {
  return {
    error: "Este fornecedor já tem uma oferta para este material do catálogo da Logística.",
    existingProduct: existing,
  };
}

const supplierRoutes = express.Router();
supplierRoutes.use(authRequired);

/**
 * v736: os regimes de IVA que **não liquidam** IVA (as linhas do pedido desse fornecedor
 * ficam com IVA 0 %). Lido por quem preenche pedidos, sem precisar do Financeiro.
 */
supplierRoutes.get("/regimes-iva", async (_req, res, next) => {
  try {
    const IVR = require("../services/finance/ivaRegisto");
    const s = await prisma.companySetting.findUnique({ where: { key: IVR.KEY } });
    const r = IVR.registo(s?.value);
    const nomes = [...new Set(["Regime geral (14%)", "Regime simplificado", "Regime de exclusão", "Não sujeito / isento", ...Object.keys(r.regimes)])];
    res.json({ naoLiquida: nomes.filter((n) => !IVR.regimeLiquida(s?.value, n)), taxas: r.taxas.filter((t) => t.ativo !== false) });
  } catch (e) {
    next(e);
  }
});
// GET (listagem) acessível a todos os utilizadores autenticados (dados de referência)
// POST/PUT/DELETE requerem admin ou operador (aplicado em cada rota de escrita)

function resolveBankAccounts(body) {
  if (Array.isArray(body.bankAccounts) && body.bankAccounts.length) {
    return body.bankAccounts;
  }
  if (body.iban?.trim()) {
    return [{ bankName: "Principal", iban: body.iban.trim(), isPrimary: true }];
  }
  return [];
}

// --- RG3 TERCEIROS (protótipo): uma só ficha para cliente / fornecedor / empresa do grupo / sócio ---

const ROLES = ["CLIENTE", "FORNECEDOR", "GRUPO", "SOCIO"];

/** Próximo código livre T0001, T0002… */
async function proximoCodigoTerceiro() {
  const rows = await prisma.$queryRaw`SELECT MAX(CAST(SUBSTRING("code" FROM 2) AS INT)) AS m FROM "Supplier" WHERE "code" ~ '^T[0-9]+$'`;
  return `T${String(Number(rows?.[0]?.m || 0) + 1).padStart(4, "0")}`;
}

const contaSchema = z
  .object({
    iban: z.string().trim().max(40).optional().nullable(),
    accountNumber: z.string().trim().max(40).optional().nullable(),
    bankName: z.string().trim().max(80).optional().nullable(),
    description: z.string().trim().max(160).optional().nullable(),
  })
  .refine((c) => (c.iban || "").replace(/\s/g, "") || (c.accountNumber || "").trim(), { message: "Cada conta precisa do IBAN ou do n.º de conta" });

const contatoSchema = z.object({
  nome: z.string().trim().max(120).optional().nullable(),
  cargo: z.string().trim().max(80).optional().nullable(),
  telefone: z.string().trim().max(40).optional().nullable(),
  email: z.string().trim().max(120).optional().nullable(),
});

const terceiroSchema = z.object({
  code: z.string().trim().max(20).optional().nullable(),
  name: z.string().trim().min(2).max(200),
  nif: z.string().trim().min(5).max(20),
  roles: z.array(z.enum(ROLES)).min(1, "Escolha o tipo de terceiro"),
  country: z.string().trim().min(2).max(60),
  region: z.string().trim().min(2).max(80),
  address: z.string().trim().max(300).optional().nullable(),
  setorCliente: z.string().trim().max(80).optional().nullable(),
  setorFornecedor: z.string().trim().max(80).optional().nullable(),
  cliente: z
    .object({
      cond: z.string().min(1, "Condição de pagamento do cliente"),
      regimeIva: z.string().optional().nullable(),
      seguroConstrucao: z.boolean().optional(),
      seguroGarantia: z.boolean().optional(),
      // v748: as condições do cliente que entram nas faturas emitidas
      ivaCativo: z.boolean().optional(),
      seguroConstrucaoPct: z.number().min(0).max(100).nullable().optional(),
      seguroGarantiaPct: z.number().min(0).max(100).nullable().optional(),
      moeda: z.string().optional().nullable(),
      desconto: z.boolean().nullable().optional(),
    })
    .optional()
    .nullable(),
  fornecedor: z
    .object({
      limiteCredito: z.number().min(0).nullable().optional(),
      cond: z.string().min(1, "Condição de pagamento do fornecedor"),
      regimeIva: z.string().optional().nullable(),
      retencao: z.boolean({ required_error: "Diga se há retenção na fonte" }),
      moeda: z.string().optional().nullable(),
      desconto: z.boolean().nullable().optional(),
    })
    .optional()
    .nullable(),
  contas: z.array(contaSchema).max(20).optional(),
  contatos: z.array(contatoSchema).max(30).optional(),
  /** Cliente já registado (antes da ficha única) que passa a ter esta ficha. */
  clientId: z.string().trim().min(1).max(60).optional().nullable(),
});

/** v729: o terceiro «GENÉRICO» nunca guarda IBAN nem banco (vão em cada pedido, com o beneficiário). */
const eTerceiroGenerico = (nome) => /^\s*(T\d+\s*-\s*)?GEN[EÉ]RICO\b/i.test(String(nome || ""));

/** Regime de IVA → % (o que o resto da app lê em `vatPercent`). */
const ivaDoRegime = (r) => (/geral/i.test(r || "") ? 14 : /simplificado/i.test(r || "") ? 7 : /exclus|isento|sujeito/i.test(r || "") ? 0 : null);

supplierRoutes.get(
  "/terceiro/next-code",
  requirePermission("fornecedores", "view"),
  asyncHandler(async (_req, res) => res.json({ code: await proximoCodigoTerceiro() }))
);

/**
 * GET /suppliers/terceiro/do-cliente/:clientId — a ficha de terceiro de um cliente (Editar
 * cliente abre a mesma ficha). Clientes registados antes da ficha única ainda não a têm:
 * devolve `terceiro: null` e os dados do cliente para a ficha começar preenchida.
 */
supplierRoutes.get(
  "/terceiro/do-cliente/:clientId",
  requirePermission("clientes", "edit"),
  asyncHandler(async (req, res) => {
    const clientId = String(req.params.clientId);
    const cliente = await prisma.client.findUnique({ where: { id: clientId }, select: { id: true, code: true, name: true, region: true, industry: true, status: true, profilePic: true } });
    if (!cliente) return res.status(404).json({ error: "Cliente não encontrado." });
    const ficha = await prisma.supplier.findFirst({ where: { clientId }, select: { id: true }, orderBy: { createdAt: "asc" } });
    const terceiro = ficha ? await prisma.supplier.findUnique({ where: { id: ficha.id }, include: supplierInclude }) : null;
    return res.json({ cliente, terceiro });
  })
);

/** POST /suppliers/terceiro — cria a ficha (e o cliente, se for cliente). */
supplierRoutes.post(
  "/terceiro",
  exigirAlgumTipo(),
  asyncHandler(async (req, res) => {
    const body = terceiroSchema.parse(req.body);
    const roles = [...new Set(body.roles)];
    // Permissão por tipo: Cliente → clientes:create; os outros → fornecedores:create|manage.
    // Ficha para um cliente que já existe (Editar cliente): basta poder editar clientes.
    const clienteExistente = body.clientId && roles.includes("CLIENTE") ? String(body.clientId) : null;
    const semPerm = await tiposSemPermissao(req, roles, { editar: Boolean(clienteExistente) });
    if (semPerm.length) return res.status(403).json({ error: "FORBIDDEN_BY_PERMISSION", errors: [`Sem permissão para registar como ${semPerm.join(", ")}.`] });
    if (clienteExistente) {
      if (!(await prisma.client.findUnique({ where: { id: clienteExistente }, select: { id: true } }))) return res.status(404).json({ error: "Cliente não encontrado." });
      if (await prisma.supplier.findFirst({ where: { clientId: clienteExistente }, select: { id: true } })) return res.status(409).json({ error: "Este cliente já tem ficha de terceiro." });
    }
    if (roles.includes("CLIENTE") && !body.cliente) return res.status(400).json({ error: "Preencha as condições como cliente." });
    if (roles.includes("FORNECEDOR") && !body.fornecedor) return res.status(400).json({ error: "Preencha as condições como fornecedor." });
    const nif = normalizeNif(body.nif);
    const existing = await findSupplierByNif(nif);
    if (existing) return res.status(409).json(duplicateNifResponse(existing));
    const code = body.code && body.code.trim() ? body.code.trim().toUpperCase() : await proximoCodigoTerceiro();
    if (await prisma.supplier.findFirst({ where: { code }, select: { id: true } })) {
      return res.status(409).json({ error: `O código ${code} já está em uso.` });
    }
    const contas = (eTerceiroGenerico(body.name) ? [] : body.contas || []).map((c, i) => ({
      iban: c.iban ? c.iban.replace(/\s+/g, "").toUpperCase() : null,
      accountNumber: c.accountNumber || null,
      bankName: c.bankName || "—",
      description: c.description || null,
      isPrimary: i === 0,
    }));
    const contatos = (body.contatos || []).filter((c) => c.nome || c.telefone || c.email);
    const f = body.fornecedor || null;
    const cl = body.cliente || null;
    const principal = contatos[0] || {};

    const result = await prisma.$transaction(async (tx) => {
      // Cliente: liga-se ao cliente com o mesmo nome, ou cria-se (sem acesso ao portal).
      let clientId = null;
      if (clienteExistente) {
        clientId = clienteExistente;
        await tx.client.update({ where: { id: clientId }, data: { name: body.name, region: body.region, ...(body.setorCliente ? { industry: body.setorCliente } : {}) } });
      } else if (roles.includes("CLIENTE")) {
        const igual = await tx.client.findFirst({ where: { name: { equals: body.name, mode: "insensitive" } }, select: { id: true } });
        if (igual) clientId = igual.id;
        else {
          let cc = code;
          if (await tx.client.findUnique({ where: { code: cc }, select: { id: true } })) cc = `${code}-C`;
          const novo = await tx.client.create({
            data: { code: cc, name: body.name, region: body.region, industry: body.setorCliente || null, ltvTotal: 0, churnRisk: 0, ltvPotential: 0 },
          });
          clientId = novo.id;
        }
      }
      const sup = await tx.supplier.create({
        data: {
          name: body.name,
          nif,
          code,
          roles,
          country: body.country,
          region: body.region,
          address: body.address || null,
          contact: principal.nome || null,
          phone: principal.telefone || null,
          email: principal.email && /@/.test(principal.email) ? principal.email : null,
          paymentTerm: f?.cond || cl?.cond || null,
          vatRegime: f?.regimeIva || cl?.regimeIva || null,
          vatPercent: ivaDoRegime(f?.regimeIva || cl?.regimeIva),
          withholdingPercent: f ? (f.retencao ? 6.5 : 0) : null,
          type: /transport/i.test(body.setorFornecedor || "") ? "TRANSPORTADOR" : /subempreit|presta|servi/i.test(body.setorFornecedor || "") ? "SERVICO" : "MATERIAL",
          category: body.setorFornecedor || null,
          contacts: contatos,
          profile: { cliente: cl, fornecedor: f, setorCliente: body.setorCliente || null },
          clientId,
          iban: contas.find((c) => c.iban)?.iban || null,
        },
      });
      if (contas.length) {
        await tx.supplierBankAccount.createMany({ data: contas.map((c) => ({ supplierId: sup.id, ...c })) });
      }
      return sup;
    });
    const full = await prisma.supplier.findUnique({ where: { id: result.id }, include: supplierInclude });
    return res.status(201).json(full);
  })
);

/**
 * PUT /suppliers/terceiro/:id — edita a ficha com o mesmo formulário do Novo Terceiro.
 * Sendo cliente, liga-se ao cliente com o mesmo nome (ou cria-o); deixando de ser, desliga-se
 * (o registo do cliente fica, com as faturas que tiver).
 */
supplierRoutes.put(
  "/terceiro/:id",
  exigirAlgumTipo({ editar: true }),
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    const atual = await prisma.supplier.findUnique({ where: { id }, select: { id: true, code: true, clientId: true, profile: true, roles: true } });
    if (!atual) return res.status(404).json({ error: "Terceiro não encontrado." });
    const body = terceiroSchema.parse(req.body);
    const roles = [...new Set(body.roles)];
    // Editar pede permissão para os tipos que a ficha passa a ter e para os que tinha.
    const antes = Array.isArray(atual.roles) ? atual.roles : [];
    const semPerm = await tiposSemPermissao(req, [...new Set([...roles, ...antes, ...(atual.clientId ? ["CLIENTE"] : [])])], { editar: true });
    if (semPerm.length) return res.status(403).json({ error: "FORBIDDEN_BY_PERMISSION", errors: [`Sem permissão para alterar terceiros do tipo ${semPerm.join(", ")}.`] });
    if (roles.includes("CLIENTE") && !body.cliente) return res.status(400).json({ error: "Preencha as condições como cliente." });
    if (roles.includes("FORNECEDOR") && !body.fornecedor) return res.status(400).json({ error: "Preencha as condições como fornecedor." });
    const nif = normalizeNif(body.nif);
    const existing = await findSupplierByNif(nif);
    if (existing && existing.id !== id) return res.status(409).json(duplicateNifResponse(existing));
    const code = body.code && body.code.trim() ? body.code.trim().toUpperCase() : atual.code || (await proximoCodigoTerceiro());
    if (await prisma.supplier.findFirst({ where: { code, id: { not: id } }, select: { id: true } })) {
      return res.status(409).json({ error: `O código ${code} já está em uso.` });
    }
    const contas = (eTerceiroGenerico(body.name) ? [] : body.contas || []).map((c, i) => ({
      iban: c.iban ? c.iban.replace(/\s+/g, "").toUpperCase() : null,
      accountNumber: c.accountNumber || null,
      bankName: c.bankName || "—",
      description: c.description || null,
      isPrimary: i === 0,
    }));
    const contatos = (body.contatos || []).filter((c) => c.nome || c.telefone || c.email);
    const f = body.fornecedor || null;
    const cl = body.cliente || null;
    const principal = contatos[0] || {};
    const perfilAnterior = atual.profile && typeof atual.profile === "object" ? atual.profile : {};

    await prisma.$transaction(async (tx) => {
      let clientId = null;
      if (roles.includes("CLIENTE")) {
        clientId = atual.clientId;
        if (!clientId) {
          const ligados = new Set((await tx.supplier.findMany({ where: { clientId: { not: null }, id: { not: id } }, select: { clientId: true } })).map((x) => x.clientId));
          const iguais = await tx.client.findMany({ where: { name: { equals: body.name, mode: "insensitive" } }, select: { id: true } });
          const livre = iguais.find((c) => !ligados.has(c.id));
          if (livre) clientId = livre.id;
          else {
            let cc = code;
            if (await tx.client.findUnique({ where: { code: cc }, select: { id: true } })) cc = `${code}-C`;
            if (await tx.client.findUnique({ where: { code: cc }, select: { id: true } })) cc = `${code}-${Date.now().toString(36).slice(-4).toUpperCase()}`;
            const novo = await tx.client.create({
              data: { code: cc, name: body.name, region: body.region, industry: body.setorCliente || null, ltvTotal: 0, churnRisk: 0, ltvPotential: 0 },
            });
            clientId = novo.id;
          }
        }
      }
      // O cliente ligado acompanha o nome e a região da ficha.
      if (clientId && clientId === atual.clientId) {
        await tx.client.update({ where: { id: clientId }, data: { name: body.name, region: body.region, ...(body.setorCliente ? { industry: body.setorCliente } : {}) } });
      }
      await tx.supplier.update({
        where: { id },
        data: {
          name: body.name,
          nif,
          code,
          roles,
          country: body.country,
          region: body.region,
          address: body.address || null,
          contact: principal.nome || null,
          phone: principal.telefone || null,
          email: principal.email && /@/.test(principal.email) ? principal.email : null,
          paymentTerm: f?.cond || cl?.cond || null,
          vatRegime: f?.regimeIva || cl?.regimeIva || null,
          vatPercent: ivaDoRegime(f?.regimeIva || cl?.regimeIva),
          withholdingPercent: f ? (f.retencao ? 6.5 : 0) : null,
          ...(roles.includes("FORNECEDOR")
            ? { type: /transport/i.test(body.setorFornecedor || "") ? "TRANSPORTADOR" : /subempreit|presta|servi/i.test(body.setorFornecedor || "") ? "SERVICO" : "MATERIAL" }
            : {}),
          category: body.setorFornecedor || null,
          contacts: contatos,
          profile: { ...perfilAnterior, cliente: cl, fornecedor: f, setorCliente: body.setorCliente || null },
          clientId,
          iban: contas.find((c) => c.iban)?.iban || null,
        },
      });
      await tx.supplierBankAccount.deleteMany({ where: { supplierId: id } });
      if (contas.length) await tx.supplierBankAccount.createMany({ data: contas.map((c) => ({ supplierId: id, ...c })) });
    });
    const full = await prisma.supplier.findUnique({ where: { id }, include: supplierInclude });
    return res.json(full);
  })
);

// --- CRUD FORNECEDORES ---

supplierRoutes.get(
  "/",
  requirePermission("fornecedores", "view"),
  asyncHandler(async (req, res) => {
    const type = req.query.type ? String(req.query.type) : "";
    const items = await prisma.supplier.findMany({
      where: {
        ...(type ? { type } : {}),
      },
      orderBy: { name: "asc" },
      include: supplierInclude,
    });
    res.json({ items });
  })
);

supplierRoutes.get(
  "/nomenclature",
  requirePermission("fornecedores", "view"),
  asyncHandler(async (req, res) => {
    const search = req.query.search ? String(req.query.search) : "";
    const take = Math.min(Number(req.query.limit) || (search ? 40 : 200), 300);
    const items = await prisma.product.findMany({
      where: {
        active: true,
        ...productSearchWhere(search),
      },
      select: catalogProductSelect,
      orderBy: { name: "asc" },
      take,
    });
    res.json({ items: items.map(withUppercaseProductName) });
  })
);

supplierRoutes.get(
  "/material-catalog",
  requirePermission("fornecedores", "view"),
  asyncHandler(async (req, res) => {
    const search = req.query.search ? String(req.query.search) : "";
    const items = await prisma.product.findMany({
      where: {
        active: true,
        ...productSearchWhere(search),
      },
      select: {
        ...catalogProductSelect,
        supplierProducts: {
          select: {
            id: true,
            name: true,
            price: true,
            currency: true,
            unit: true,
            validUntil: true,
            supplier: { select: { id: true, name: true, active: true } },
          },
          orderBy: { price: "asc" },
        },
      },
      orderBy: { name: "asc" },
    });

    res.json({
      items: items.map((item) => {
        const offers = item.supplierProducts || [];
        const { supplierProducts, ...product } = item;
        const prices = offers
          .map((o) => Number(o.price))
          .filter((n) => Number.isFinite(n));
        return {
          ...withUppercaseProductName(product),
          offers,
          supplierCount: offers.length,
          bestPrice: prices.length ? Math.min(...prices) : null,
          bestCurrency: offers[0]?.currency || "AOA",
        };
      }),
    });
  })
);

supplierRoutes.post(
  "/",
  // Antigo «Criar Fornecedor»: fechado (só Administrador) — usa-se a ficha Novo Terceiro.
  rotaAntigaDeCriacao(),
  requirePermission("fornecedores", "manage"),
  asyncHandler(async (req, res) => {
    const body = supplierBodySchema.parse(req.body);
    const { bankAccounts, ...supplierData } = body;
    const nif = supplierData.nif ? normalizeNif(supplierData.nif) : null;

    if (nif) {
      const existing = await findSupplierByNif(nif);
      if (existing) {
        return res.status(409).json(duplicateNifResponse(existing));
      }
    }

    const created = await prisma.supplier.create({
      data: {
        ...supplierData,
        nif,
        iban: null,
      },
    });

    await syncSupplierBankAccounts(created.id, resolveBankAccounts(body));

    const full = await prisma.supplier.findUnique({
      where: { id: created.id },
      include: supplierInclude,
    });
    res.status(201).json(full);
  })
);

supplierRoutes.post(
  "/lookup-nif",
  requirePermission("fornecedores", "view"),
  asyncHandler(async (req, res) => {
    const { nif: rawNif } = nifBodySchema.pick({ nif: true }).parse(req.body);
    const nif = normalizeNif(rawNif);
    const existing = await findSupplierByNif(nif);
    const agt = await consultarNifAgt(nif);
    res.json({
      success: true,
      found: Boolean(agt.found),
      alreadyRegistered: Boolean(existing),
      data: agt,
      existingSupplier: existing,
    });
  })
);

supplierRoutes.post(
  "/from-nif",
  // Antigo registo direto pela AGT: fechado (só Administrador) — a consulta de NIF continua em /lookup-nif.
  rotaAntigaDeCriacao(),
  requirePermission("fornecedores", "create"),
  asyncHandler(async (req, res) => {
    const body = nifBodySchema.parse(req.body);
    const nif = normalizeNif(body.nif);
    const existing = await findSupplierByNif(nif);
    let agt;
    try {
      agt = await consultarNifAgt(nif);
    } catch (err) {
      if (existing) {
        return res.json({
          success: true,
          created: false,
          alreadyRegistered: true,
          found: false,
          data: { found: false, nif },
          supplier: existing,
          existingSupplier: existing,
        });
      }
      throw err;
    }

    if (existing) {
      return res.json({
        success: true,
        created: false,
        alreadyRegistered: true,
        found: Boolean(agt.found),
        data: agt,
        supplier: existing,
        existingSupplier: existing,
      });
    }

    if (!agt.found) {
      return res.status(404).json({
        error: "NIF não encontrado no Portal da AGT. Confirme o número e tente novamente.",
        found: false,
        data: agt,
        existingSupplier: null,
      });
    }

    const created = await prisma.supplier.create({
      data: {
        name: agt.nome,
        nif,
        type: body.type || "MATERIAL",
        phone: body.phone || null,
        email: body.email || null,
        vatRegime: agt.regimeIva,
        agtStatus: agt.estado,
        agtType: agt.tipo,
        vatPercent: agt.vatPercent,
        iban: null,
      },
    });

    if (body.iban?.trim()) {
      await syncSupplierBankAccounts(created.id, [
        { bankName: "Principal", iban: body.iban.trim(), isPrimary: true },
      ]);
    }

    const full = await prisma.supplier.findUnique({
      where: { id: created.id },
      include: supplierInclude,
    });

    res.status(201).json({
      success: true,
      created: true,
      data: agt,
      supplier: full,
    });
  })
);

supplierRoutes.get(
  "/:id",
  requirePermission("fornecedores", "view"),
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    const item = await prisma.supplier.findUnique({
      where: { id },
      include: supplierInclude,
    });
    if (!item) return res.status(404).json({ error: "Fornecedor não encontrado." });
    res.json(item);
  })
);

supplierRoutes.patch(
  "/:id",
  requirePermission("fornecedores", "manage"),
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    const body = supplierBodySchema.partial().extend({
      active: z.boolean().optional(),
      // «Também é cliente» (Sim/Não). Sim: liga ao cliente com o mesmo nome, ou cria-o — como ao criar o terceiro.
      tambemCliente: z.boolean().optional(),
    }).parse(req.body);

    const { bankAccounts, tambemCliente, ...supplierData } = body;
    if (tambemCliente !== undefined) {
      const atual = await prisma.supplier.findUnique({ where: { id }, select: { name: true, code: true, region: true, roles: true, clientId: true } });
      if (!atual) return res.status(404).json({ error: "Fornecedor não encontrado." });
      const roles = new Set(atual.roles || []);
      if (tambemCliente) {
        roles.add("CLIENTE");
        if (!atual.clientId) {
          const nome = supplierData.name || atual.name;
          const ligados = new Set((await prisma.supplier.findMany({ where: { clientId: { not: null }, id: { not: id } }, select: { clientId: true } })).map((x) => x.clientId));
          const iguais = await prisma.client.findMany({ where: { name: { equals: nome, mode: "insensitive" } }, select: { id: true } });
          const livre = iguais.find((c) => !ligados.has(c.id));
          if (livre) supplierData.clientId = livre.id;
          else {
            let cc = atual.code || `T-${id.slice(-6).toUpperCase()}`;
            if (await prisma.client.findUnique({ where: { code: cc }, select: { id: true } })) cc = `${cc}-C`;
            if (await prisma.client.findUnique({ where: { code: cc }, select: { id: true } })) cc = `${cc}-${Date.now().toString(36).slice(-4).toUpperCase()}`;
            const novo = await prisma.client.create({ data: { code: cc, name: nome, region: atual.region || null, ltvTotal: 0, churnRisk: 0, ltvPotential: 0 } });
            supplierData.clientId = novo.id;
          }
        }
      } else {
        roles.delete("CLIENTE");
        supplierData.clientId = null;
      }
      if (!roles.size) roles.add("FORNECEDOR");
      supplierData.roles = [...roles];
    }
    if (supplierData.nif != null && supplierData.nif !== "") {
      supplierData.nif = normalizeNif(supplierData.nif);
      const existing = await findSupplierByNif(supplierData.nif);
      if (existing && existing.id !== id) {
        return res.status(409).json(duplicateNifResponse(existing));
      }
    }

    const generico = eTerceiroGenerico(supplierData.name || (await prisma.supplier.findUnique({ where: { id }, select: { name: true } }))?.name);
    if (generico && "iban" in supplierData) supplierData.iban = null;
    if (Object.keys(supplierData).length) {
      await prisma.supplier.update({
        where: { id },
        data: supplierData,
      });
    }

  if (bankAccounts !== undefined) {
      await syncSupplierBankAccounts(id, generico ? [] : bankAccounts);
    }

    const full = await prisma.supplier.findUnique({
      where: { id },
      include: supplierInclude,
    });
    res.json(full);
  })
);

supplierRoutes.delete(
  "/:id",
  requirePermission("fornecedores", "manage"),
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    await prisma.supplier.delete({ where: { id } });
    res.json({ ok: true });
  })
);

// --- CRUD PRODUTOS POR FORNECEDOR ---

supplierRoutes.get(
  "/:id/products",
  requirePermission("fornecedores", "view"),
  asyncHandler(async (req, res) => {
    const supplierId = String(req.params.id);
    const items = await prisma.supplierProduct.findMany({
      where: { supplierId },
      include: supplierProductInclude,
      orderBy: { name: "asc" },
    });
    res.json({ items });
  })
);

supplierRoutes.post(
  "/:id/products",
  requirePermission("fornecedores", "manage"),
  asyncHandler(async (req, res) => {
    const supplierId = String(req.params.id);
    const body = z
      .object({
        productId: z.string().min(1),
        name: z.string().optional().nullable(),
        description: z.string().optional().nullable(),
        unit: z.string().optional().nullable(),
        price: z.coerce.number().min(0),
        currency: z.string().default("AOA"),
        validUntil: z.string().optional().nullable(),
        notes: z.string().optional().nullable(),
        vatPercent: z.coerce.number().min(0).max(100).optional().nullable(),
        withholdingPercent: z.coerce.number().min(0).max(100).optional().nullable(),
        discountPercent: z.coerce.number().min(0).max(100).optional().nullable(),
      })
      .parse(req.body);

    const catalogProduct = await prisma.product.findFirst({
      where: { id: body.productId, active: true },
    });
    if (!catalogProduct) {
      return res.status(400).json({
        error: "Seleccione um material do Catálogo. Se não existir, adicione-o primeiro em Logística → Catálogo.",
      });
    }

    const duplicate = await prisma.supplierProduct.findFirst({
      where: { supplierId, productId: catalogProduct.id },
    });
    if (duplicate) {
      return res.status(409).json(duplicateCatalogOfferResponse(duplicate));
    }

    const commercialName = String(body.name || "").replace(/\s+/g, " ").trim() || catalogProduct.name;

    try {
      const created = await prisma.supplierProduct.create({
        data: {
          supplierId,
          productId: catalogProduct.id,
          name: commercialName,
          description: body.description,
          unit: body.unit || catalogProduct.unit,
          price: body.price,
          currency: body.currency,
          validUntil: body.validUntil ? new Date(body.validUntil) : null,
          notes: body.notes,
          vatPercent: body.vatPercent ?? null,
          withholdingPercent: body.withholdingPercent ?? null,
          discountPercent: body.discountPercent ?? null,
        },
        include: supplierProductInclude,
      });
      await ensureCommercialAlias(catalogProduct, commercialName);
      res.status(201).json(created);
    } catch (err) {
      if (err.code === "P2002") {
        return res.status(409).json(duplicateCatalogOfferResponse(null));
      }
      throw err;
    }
  })
);

supplierRoutes.patch(
  "/:id/products/:productId",
  requirePermission("fornecedores", "manage"),
  asyncHandler(async (req, res) => {
    const supplierId = String(req.params.id);
    const id = String(req.params.productId);
    const body = z
      .object({
        productId: z.string().min(1).optional(),
        name: z.string().min(1).optional(),
        description: z.string().optional().nullable(),
        unit: z.string().optional().nullable(),
        price: z.coerce.number().min(0).optional(),
        currency: z.string().optional(),
        validUntil: z.string().optional().nullable(),
        notes: z.string().optional().nullable(),
        vatPercent: z.coerce.number().min(0).max(100).optional().nullable(),
        withholdingPercent: z.coerce.number().min(0).max(100).optional().nullable(),
        discountPercent: z.coerce.number().min(0).max(100).optional().nullable(),
      })
      .parse(req.body);

    const current = await prisma.supplierProduct.findFirst({
      where: { id, supplierId },
      include: supplierProductInclude,
    });
    if (!current) return res.status(404).json({ error: "Produto do fornecedor não encontrado." });

    const data = { ...body };
    delete data.productId;
    if (body.validUntil !== undefined) {
      data.validUntil = body.validUntil ? new Date(body.validUntil) : null;
    }
    if (body.vatPercent === null) data.vatPercent = null;
    if (body.withholdingPercent === null) data.withholdingPercent = null;
    if (body.discountPercent === null) data.discountPercent = null;

    let catalogProduct = current.product;
    if (body.productId && body.productId !== current.productId) {
      catalogProduct = await prisma.product.findFirst({
        where: { id: body.productId, active: true },
      });
      if (!catalogProduct) {
        return res.status(400).json({
          error: "Seleccione um material do Catálogo.",
        });
      }
      const duplicate = await prisma.supplierProduct.findFirst({
        where: { supplierId, productId: catalogProduct.id, id: { not: id } },
      });
      if (duplicate) {
        return res.status(409).json(duplicateCatalogOfferResponse(duplicate));
      }
      data.productId = catalogProduct.id;
      if (!body.name) data.name = catalogProduct.name;
      if (body.unit === undefined) data.unit = catalogProduct.unit;
    }

    try {
      const updated = await prisma.supplierProduct.update({
        where: { id },
        data,
        include: supplierProductInclude,
      });
      await ensureCommercialAlias(catalogProduct || updated.product, updated.name);
      res.json(updated);
    } catch (err) {
      if (err.code === "P2002") {
        return res.status(409).json(duplicateCatalogOfferResponse(null));
      }
      throw err;
    }
  })
);

supplierRoutes.delete(
  "/:id/products/:productId",
  requirePermission("fornecedores", "manage"),
  asyncHandler(async (req, res) => {
    const id = String(req.params.productId);
    await prisma.supplierProduct.delete({ where: { id } });
    res.json({ ok: true });
  })
);

module.exports = { supplierRoutes };
