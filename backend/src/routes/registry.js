/**
 * Cadastros persistentes — contactos, setores e pessoal (Fase 1, D-002/D-012).
 *
 * Substitui os registos que viviam em localStorage no Frontend. Contrato em
 * docs/agents/CONTRACTS.md ("Cadastros persistentes"). Os três recursos partilham
 * a mesma forma de API; as diferenças (campos, filtros, validações) estão nas
 * definições abaixo.
 */
const express = require("express");
const multer = require("multer");
const { z } = require("zod");
const { prisma } = require("../db");
const { authRequired, requirePermission } = require("../middlewares/auth");
const { asyncHandler } = require("../utils/http");
const { createLog } = require("../services/logService");
const {
  PERSONNEL_PROJECT_INCLUDE,
  normalizePersonnelProjectIds,
  assignmentCreate,
  assignmentReplace,
  assertProjectsExist,
  serializePersonnelProjects,
  takePersonnelProjectFields,
} = require("../services/personnelProjects");
const {
  MAX_PHOTO_BYTES,
  PHOTO_MIME_EXT,
  normalizeNameKey,
  cleanText,
  decodePhotoDataUrl,
  storeRegistryPhoto,
  extFromMime,
} = require("../services/registryImport");

const MODULE = "cadastros";
const MAX_IMPORT_ITEMS = 500;

// `undefined` tem de continuar `undefined` para o PATCH não anular campos omitidos.
const emptyToNull = (v) => (v === undefined ? undefined : v === null ? null : String(v).trim() || null);

const optionalText = (max = 200) => z.preprocess(emptyToNull, z.string().max(max).nullable().optional());

const optionalEmail = z.preprocess(emptyToNull, z.string().email().max(200).nullable().optional());

const legacyIdSchema = optionalText(120);

/** Data opcional em ISO (YYYY-MM-DD ou completa); vazio → null. */
const optionalDate = z.preprocess(emptyToNull, z.string().nullable().optional()).transform((v) => {
  if (v === null || v === undefined) return v;
  const d = new Date(String(v).length <= 10 ? `${v}T00:00:00Z` : v);
  if (Number.isNaN(d.getTime())) throw new Error("DATA_INVALIDA");
  return d;
});

/** Campos da ficha de funcionário (Comercial › Base › Funcionários). */
const PERSONNEL_ROLE = z
  .string()
  .trim()
  .max(200)
  .refine((v) => v === "" || v.length >= 2, "O cargo tem de ter pelo menos 2 letras.");

const PERSONNEL_FICHA_FIELDS = {
  department: optionalText(120),
  contractType: optionalText(60),
  admissionDate: optionalDate,
  idNumber: optionalText(60),
  taxNumber: optionalText(60),
  emergencyContact: optionalText(120),
  emergencyPhone: optionalText(60),
  notes: optionalText(2000),
  // RH-1 — dados não sensíveis da ficha (os de salário ficam na API do RH, abaixo)
  phone2: optionalText(60),
  address: optionalText(300),
  costCenter: optionalText(60),
  // v622 (protótipo): nível profissional e subcontratação
  professionalLevel: optionalText(40),
  subcontractLevel: optionalText(80),
  subcontractVia: optionalText(20),
  intermediaryCompany: optionalText(200),
};

const photoUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_PHOTO_BYTES },
  fileFilter: (_req, file, cb) => {
    if (PHOTO_MIME_EXT[String(file.mimetype || "").toLowerCase()]) return cb(null, true);
    const err = new Error("INVALID_IMAGE_TYPE");
    err.code = "INVALID_IMAGE_TYPE";
    return cb(err);
  },
});

function handlePhotoUpload(req, res, next) {
  photoUpload.single("photo")(req, res, (err) => {
    if (!err) return next();
    if (err.code === "LIMIT_FILE_SIZE") return res.status(400).json({ error: "IMAGE_TOO_LARGE" });
    if (err.code === "INVALID_IMAGE_TYPE") return res.status(400).json({ error: "INVALID_IMAGE_TYPE" });
    return next(err);
  });
}

async function logRegistry(req, action, details) {
  const u = req.user || {};
  await createLog({
    userId: u.sub || null,
    userName: u.name || null,
    userEmail: u.email || null,
    action,
    module: MODULE,
    status: "success",
    ipAddress: req.ip || null,
    userAgent: String(req.headers["user-agent"] || ""),
    details: details || null,
  });
}

function parsePagination(query) {
  const page = Math.max(1, Number.parseInt(query.page, 10) || 1);
  const pageSize = Math.min(200, Math.max(1, Number.parseInt(query.pageSize, 10) || 20));
  return { page, pageSize, skip: (page - 1) * pageSize, take: pageSize };
}

function activeWhere(query) {
  const raw = String(query.active ?? "true").toLowerCase();
  if (raw === "all") return {};
  if (raw === "false") return { active: false };
  return { active: true };
}

async function projectExists(projectId) {
  if (!projectId) return false;
  const found = await prisma.project.findUnique({ where: { id: projectId }, select: { id: true } });
  return Boolean(found);
}

const optionalProjectIds = z.preprocess((value) => {
  if (value === undefined) return undefined;
  const list = value == null ? [] : Array.isArray(value) ? value : [value];
  return list.map((item) => String(item ?? "").trim()).filter(Boolean);
}, z.array(z.string().min(1).max(120)).max(80).optional());

// ─── Definições por recurso ──────────────────────────────────────────────────

const USER_CONTACT_PREFIX = "user:";
const USER_ROLE_LABEL = {
  admin: "Administrador",
  operador: "Operador",
  financeiro: "Financeiro",
  tecnico: "Técnico",
  supervisor: "Supervisor",
  leitura: "Leitura",
};

/**
 * Os utilizadores que não são clientes também são contactos: cada um tem uma linha em Contact
 * (legacyId "user:<id>") para poder ser associado às obras como qualquer outro contacto.
 */
async function syncUserContacts() {
  const users = await prisma.user.findMany({
    where: { role: { not: "cliente" } },
    select: { id: true, name: true, email: true, role: true, profilePic: true, profile: { select: { phone: true, jobTitle: true } } },
  });
  if (!users.length) return;
  const existing = await prisma.contact.findMany({
    where: { legacyId: { startsWith: USER_CONTACT_PREFIX } },
  });
  const byLegacy = new Map(existing.map((c) => [c.legacyId, c]));
  const toCreate = [];
  for (const u of users) {
    const legacyId = `${USER_CONTACT_PREFIX}${u.id}`;
    const name = (u.name || "").trim() || u.email.split("@")[0];
    const role = (u.profile?.jobTitle || "").trim() || USER_ROLE_LABEL[u.role] || "Utilizador";
    const phone = u.profile?.phone || null;
    const found = byLegacy.get(legacyId);
    if (!found) {
      toCreate.push({ legacyId, name, role, phone, email: u.email, photoUrl: u.profilePic || null });
      continue;
    }
    const next = { name, role, phone, email: u.email, photoUrl: u.profilePic || found.photoUrl };
    if (Object.keys(next).some((k) => (found[k] ?? null) !== (next[k] ?? null))) {
      await prisma.contact.update({ where: { id: found.id }, data: next });
    }
  }
  if (toCreate.length) await prisma.contact.createMany({ data: toCreate, skipDuplicates: true });
}

const contactDef = {
  resource: "CONTACTS",
  beforeList: syncUserContacts,
  model: "contact",
  logPrefix: "CONTACT",
  photoDir: "contacts",
  hasPhoto: true,
  include: undefined,
  orderBy: [{ name: "asc" }],
  createSchema: z.object({
    name: z.string().trim().min(2).max(200),
    role: z.string().trim().min(2).max(200),
    phone: optionalText(60),
    email: optionalEmail,
    legacyId: legacyIdSchema,
  }),
  patchSchema: z.object({
    name: z.string().trim().min(2).max(200).optional(),
    role: z.string().trim().min(2).max(200).optional(),
    phone: optionalText(60),
    email: optionalEmail,
    active: z.boolean().optional(),
  }),
  searchWhere(q) {
    return {
      OR: [
        { name: { contains: q, mode: "insensitive" } },
        { role: { contains: q, mode: "insensitive" } },
        { email: { contains: q, mode: "insensitive" } },
        { phone: { contains: q, mode: "insensitive" } },
      ],
    };
  },
  extraWhere() {
    return {};
  },
  async toCreateData(body) {
    return { data: { ...body }, warnings: [] };
  },
  async toPatchData(body) {
    return { data: { ...body } };
  },
  /** Registo local do browser → payload da API. */
  fromLegacy(item) {
    return {
      body: {
        name: cleanText(item.nome ?? item.name, { max: 200 }) || "",
        role: cleanText(item.funcao ?? item.role, { max: 200 }) || "",
        phone: cleanText(item.telefone ?? item.phone, { max: 60 }),
        email: cleanText(item.email, { max: 200 }),
        legacyId: cleanText(item.id ?? item.legacyId, { max: 120 }),
      },
      photoDataUrl: item.foto || item.photoDataUrl || null,
    };
  },
  serialize(row) {
    return {
      id: row.id,
      name: row.name,
      role: row.role,
      phone: row.phone,
      email: row.email,
      photoUrl: row.photoUrl,
      active: row.active,
      legacyId: row.legacyId,
      isUser: String(row.legacyId || "").startsWith(USER_CONTACT_PREFIX),
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
  },
};

const sectorDef = {
  resource: "SECTORS",
  model: "sector",
  logPrefix: "SECTOR",
  hasPhoto: false,
  include: undefined,
  orderBy: [{ name: "asc" }],
  createSchema: z.object({
    name: z.string().trim().min(2).max(120),
    legacyId: legacyIdSchema,
  }),
  patchSchema: z.object({
    name: z.string().trim().min(2).max(120).optional(),
    active: z.boolean().optional(),
  }),
  searchWhere(q) {
    return { name: { contains: q, mode: "insensitive" } };
  },
  extraWhere() {
    return {};
  },
  async toCreateData(body) {
    const nameKey = normalizeNameKey(body.name);
    const existing = await prisma.sector.findUnique({ where: { nameKey } });
    if (existing) {
      const err = new Error("SECTOR_ALREADY_EXISTS");
      err.status = 409;
      err.payload = { error: "SECTOR_ALREADY_EXISTS", existing: sectorDef.serialize(existing) };
      throw err;
    }
    return { data: { ...body, nameKey }, warnings: [] };
  },
  async toPatchData(body, { id }) {
    const data = { ...body };
    if (body.name !== undefined) {
      const nameKey = normalizeNameKey(body.name);
      const existing = await prisma.sector.findUnique({ where: { nameKey } });
      if (existing && existing.id !== id) {
        const err = new Error("SECTOR_ALREADY_EXISTS");
        err.status = 409;
        err.payload = { error: "SECTOR_ALREADY_EXISTS", existing: sectorDef.serialize(existing) };
        throw err;
      }
      data.nameKey = nameKey;
    }
    return { data };
  },
  fromLegacy(item) {
    return {
      body: {
        name: cleanText(item.nome ?? item.name, { max: 120 }) || "",
        legacyId: cleanText(item.id ?? item.legacyId, { max: 120 }),
      },
      photoDataUrl: null,
    };
  },
  serialize(row) {
    return {
      id: row.id,
      name: row.name,
      active: row.active,
      legacyId: row.legacyId,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
  },
};

const PERSONNEL_TYPES = ["INTERNO", "SUBCONTRATADO"];
const LEGACY_PERSONNEL_TYPE = { interno: "INTERNO", subcontratado: "SUBCONTRATADO" };

function normalizePersonnelType(value) {
  if (value === undefined) return undefined;
  if (value == null || value === "") return null;
  const raw = String(value).trim();
  if (!raw) return null;
  const mapped = LEGACY_PERSONNEL_TYPE[raw.toLowerCase()];
  if (mapped) return mapped;
  return raw.toUpperCase();
}

/**
 * Os utilizadores que não são clientes também são pessoal interno: cada um tem uma linha em
 * Personnel (legacyId "user:<id>"), com as obras que lhe estão atribuídas em Gestão.
 */
async function syncUserPersonnel() {
  const users = await prisma.user.findMany({
    where: { role: { not: "cliente" } },
    select: {
      id: true, name: true, email: true, role: true, profilePic: true,
      profile: { select: { phone: true, jobTitle: true } },
      assignedProjects: { select: { id: true } },
    },
  });
  if (!users.length) return;
  const existing = await prisma.personnel.findMany({
    where: { legacyId: { startsWith: USER_CONTACT_PREFIX } },
    include: { projectAssignments: { select: { projectId: true } } },
  });
  const byLegacy = new Map(existing.map((p) => [p.legacyId, p]));
  for (const u of users) {
    const legacyId = `${USER_CONTACT_PREFIX}${u.id}`;
    const full = ((u.name || "").trim() || u.email.split("@")[0]).split(/\s+/);
    const firstName = full[0];
    const lastName = full.slice(1).join(" ") || null;
    const role = (u.profile?.jobTitle || "").trim() || USER_ROLE_LABEL[u.role] || "Utilizador";
    const phone = u.profile?.phone || null;
    const projectIds = u.assignedProjects.map((p) => p.id);
    const found = byLegacy.get(legacyId);
    try {
      if (!found) {
        await prisma.personnel.create({
          data: {
            legacyId, firstName, lastName, email: u.email, phone, role, type: "INTERNO",
            photoUrl: u.profilePic || null,
            projectId: projectIds[0] || null,
            projectAssignments: assignmentCreate(projectIds),
          },
        });
        continue;
      }
      const next = { firstName, lastName, email: u.email, phone, role, photoUrl: u.profilePic || found.photoUrl };
      const currentIds = found.projectAssignments.map((a) => a.projectId);
      const sameProjects = currentIds.length === projectIds.length && projectIds.every((id) => currentIds.includes(id));
      const sameData = Object.keys(next).every((k) => (found[k] ?? null) === (next[k] ?? null));
      if (sameData && sameProjects) continue;
      await prisma.personnel.update({
        where: { id: found.id },
        data: sameProjects
          ? next
          : { ...next, projectId: projectIds[0] || null, projectAssignments: assignmentReplace(projectIds) },
      });
    } catch (err) {
      if (err.code !== "P2002") throw err; // pedidos em paralelo: o outro já criou
    }
  }
}

const personnelDef = {
  resource: "PERSONNEL",
  beforeList: syncUserPersonnel,
  model: "personnel",
  logPrefix: "PERSONNEL",
  photoDir: "personnel",
  hasPhoto: true,
  include: PERSONNEL_PROJECT_INCLUDE,
  orderBy: [{ firstName: "asc" }, { lastName: "asc" }],
  createSchema: z.object({
    firstName: z.string().trim().min(2).max(120),
    lastName: optionalText(120),
    email: optionalEmail,
    phone: optionalText(60),
    type: z.preprocess(normalizePersonnelType, z.enum(PERSONNEL_TYPES).nullable().optional()),
    // RH-1: o cargo é opcional (o RH preenche-o se quiser); vazio ou com pelo menos 2 letras.
    role: PERSONNEL_ROLE.optional().default(""),
    projectId: optionalText(120),
    projectIds: optionalProjectIds,
    employeeCode: optionalText(60),
    category: optionalText(120),
    legacyId: legacyIdSchema,
    ...PERSONNEL_FICHA_FIELDS,
  }),
  patchSchema: z.object({
    firstName: z.string().trim().min(2).max(120).optional(),
    lastName: optionalText(120),
    email: optionalEmail,
    phone: optionalText(60),
    type: z.preprocess(normalizePersonnelType, z.enum(PERSONNEL_TYPES).nullable().optional()),
    role: PERSONNEL_ROLE.optional(),
    projectId: optionalText(120),
    projectIds: optionalProjectIds,
    employeeCode: optionalText(60),
    category: optionalText(120),
    active: z.boolean().optional(),
    ...PERSONNEL_FICHA_FIELDS,
  }),
  searchWhere(q) {
    return {
      OR: [
        { firstName: { contains: q, mode: "insensitive" } },
        { lastName: { contains: q, mode: "insensitive" } },
        { email: { contains: q, mode: "insensitive" } },
        { phone: { contains: q, mode: "insensitive" } },
        { role: { contains: q, mode: "insensitive" } },
        { employeeCode: { contains: q, mode: "insensitive" } },
        { category: { contains: q, mode: "insensitive" } },
        { department: { contains: q, mode: "insensitive" } },
        { project: { name: { contains: q, mode: "insensitive" } } },
        { projectAssignments: { some: { project: { name: { contains: q, mode: "insensitive" } } } } },
      ],
    };
  },
  extraWhere(query) {
    const where = {};
    const type = String(query.type || "").toUpperCase();
    if (PERSONNEL_TYPES.includes(type)) where.type = type;
    if (query.department) where.department = String(query.department);
    if (query.projectId) {
      const projectId = String(query.projectId);
      where.AND = [
        {
          OR: [
            { projectId },
            { projectAssignments: { some: { projectId } } },
          ],
        },
      ];
    }
    return where;
  },
  async toCreateData(body) {
    const { rest, projectId, projectIds } = takePersonnelProjectFields(body);
    const { ids, primaryId } = normalizePersonnelProjectIds({
      type: rest.type,
      projectId,
      projectIds,
    });
    await assertProjectsExist(ids);
    return {
      data: {
        ...rest,
        projectId: primaryId,
        projectAssignments: assignmentCreate(ids),
      },
      warnings: [],
    };
  },
  async toPatchData(body, { id }) {
    const { rest, projectId, projectIds, hasProjectIds, hasProjectId } = takePersonnelProjectFields(body);
    const typeChangingToSub = rest.type !== undefined && String(rest.type).toUpperCase() === "SUBCONTRATADO";
    if (!hasProjectIds && !hasProjectId && !typeChangingToSub) {
      return { data: rest };
    }

    const existing = await prisma.personnel.findUnique({
      where: { id },
      include: { projectAssignments: { select: { projectId: true }, orderBy: { createdAt: "asc" } } },
    });
    const existingIds = (existing?.projectAssignments || []).map((row) => row.projectId);
    if (!existingIds.length && existing?.projectId) existingIds.push(existing.projectId);

    const { ids, primaryId } = normalizePersonnelProjectIds({
      type: rest.type !== undefined ? rest.type : existing?.type,
      projectId: hasProjectId ? projectId : undefined,
      projectIds: hasProjectIds ? projectIds : undefined,
      existingIds: !hasProjectIds && !hasProjectId ? existingIds : undefined,
    });
    await assertProjectsExist(ids);
    return {
      data: {
        ...rest,
        projectId: primaryId,
        projectAssignments: assignmentReplace(ids),
      },
    };
  },
  fromLegacy(item) {
    const rawType = String(item.tipo ?? item.type ?? "").trim().toLowerCase();
    const type = LEGACY_PERSONNEL_TYPE[rawType] || (PERSONNEL_TYPES.includes(rawType.toUpperCase()) ? rawType.toUpperCase() : null);
    return {
      body: {
        firstName: cleanText(item.nome ?? item.firstName, { max: 120 }) || "",
        lastName: cleanText(item.apelido ?? item.lastName, { max: 120 }),
        email: cleanText(item.email, { max: 200 }),
        phone: cleanText(item.telefone ?? item.phone, { max: 60 }),
        type,
        role: cleanText(item.funcao ?? item.role, { max: 200 }) || "",
        projectId: cleanText(item.obraId ?? item.projectId, { max: 120 }),
        employeeCode: cleanText(item.idFuncionario ?? item.employeeCode, { max: 60 }),
        category: cleanText(item.categoria ?? item.category, { max: 120 }),
        legacyId: cleanText(item.id ?? item.legacyId, { max: 120 }),
      },
      photoDataUrl: item.foto || item.photoDataUrl || null,
    };
  },
  /** Na importação, obra inexistente não bloqueia: fica null e é reportada. */
  async relaxLegacy(body, warnings) {
    if (body.projectId && !(await projectExists(body.projectId))) {
      warnings.push(`Obra "${body.projectId}" não existe; registo importado sem obra alocada.`);
      return { ...body, projectId: null };
    }
    return body;
  },
  serialize(row) {
    const projects = serializePersonnelProjects(row);
    return {
      id: row.id,
      firstName: row.firstName,
      lastName: row.lastName,
      email: row.email,
      phone: row.phone,
      type: row.type,
      role: row.role,
      employeeCode: row.employeeCode,
      category: row.category,
      photoUrl: row.photoUrl,
      active: row.active,
      department: row.department,
      contractType: row.contractType,
      admissionDate: row.admissionDate,
      idNumber: row.idNumber,
      taxNumber: row.taxNumber,
      emergencyContact: row.emergencyContact,
      emergencyPhone: row.emergencyPhone,
      notes: row.notes,
      phone2: row.phone2 ?? null,
      address: row.address ?? null,
      costCenter: row.costCenter ?? null,
      professionalLevel: row.professionalLevel ?? null,
      subcontractLevel: row.subcontractLevel ?? null,
      subcontractVia: row.subcontractVia ?? null,
      intermediaryCompany: row.intermediaryCompany ?? null,
      legacyId: row.legacyId,
      isUser: String(row.legacyId || "").startsWith(USER_CONTACT_PREFIX),
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
      ...projects,
    };
  },
};

// ─── Fábrica de router ───────────────────────────────────────────────────────

function sendKnownError(res, err) {
  if (err && err.payload && typeof err.status === "number") {
    res.status(err.status).json(err.payload);
    return true;
  }
  return false;
}

function createRegistryRouter(def) {
  const router = express.Router();
  const delegate = () => prisma[def.model];
  router.use(authRequired);

  const importBodySchema = z.object({
    sourceKey: z.string().trim().min(1).max(200),
    deviceLabel: optionalText(200),
    items: z.array(z.record(z.string(), z.any())).min(1).max(MAX_IMPORT_ITEMS),
  });

  // Rotas fixas antes de /:id.

  router.get(
    "/",
    requirePermission(MODULE, "view"),
    asyncHandler(async (req, res) => {
      if (def.beforeList) await def.beforeList().catch(() => {});
      const { page, pageSize, skip, take } = parsePagination(req.query);
      const q = String(req.query.q || "").trim();
      const where = {
        ...activeWhere(req.query),
        ...def.extraWhere(req.query),
        ...(q ? def.searchWhere(q) : {}),
      };
      const [total, rows] = await Promise.all([
        delegate().count({ where }),
        delegate().findMany({ where, skip, take, orderBy: def.orderBy, include: def.include }),
      ]);
      res.json({ page, pageSize, total, items: rows.map(def.serialize) });
    })
  );

  router.post(
    "/",
    requirePermission(MODULE, "create"),
    asyncHandler(async (req, res) => {
      const body = def.createSchema.parse(req.body || {});
      let prepared;
      try {
        prepared = await def.toCreateData(body);
      } catch (err) {
        if (sendKnownError(res, err)) return;
        throw err;
      }
      if (prepared.data.legacyId) {
        const dup = await delegate().findUnique({ where: { legacyId: prepared.data.legacyId } });
        if (dup) {
          return res.status(409).json({ error: "LEGACY_ID_ALREADY_IMPORTED", existing: def.serialize(dup) });
        }
      }
      const created = await delegate().create({
        data: { ...prepared.data, createdById: req.user.sub },
        include: def.include,
      });
      await logRegistry(req, `${def.logPrefix}_CREATE`, { id: created.id });
      res.status(201).json(def.serialize(created));
    })
  );

  router.post(
    "/import",
    requirePermission(MODULE, "manage"),
    asyncHandler(async (req, res) => {
      const body = importBodySchema.parse(req.body || {});
      const batch = await prisma.registryImportBatch.create({
        data: {
          resource: def.resource,
          sourceKey: body.sourceKey,
          deviceLabel: body.deviceLabel || null,
          requested: body.items.length,
          created: 0,
          skipped: 0,
          failed: 0,
          createdById: req.user.sub,
        },
      });

      const result = { created: 0, skipped: 0, failed: 0, warnings: [], errors: [] };

      for (const item of body.items) {
        const { body: mapped, photoDataUrl } = def.fromLegacy(item || {});
        const legacyId = mapped.legacyId;
        if (!legacyId) {
          result.failed += 1;
          result.errors.push({ legacyId: null, message: "Registo local sem id; não é possível importar de forma idempotente." });
          continue;
        }

        const existing = await delegate().findUnique({ where: { legacyId } });
        if (existing) {
          result.skipped += 1;
          continue;
        }

        const parsed = def.createSchema.safeParse(mapped);
        if (!parsed.success) {
          result.failed += 1;
          result.errors.push({
            legacyId,
            message: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "),
          });
          continue;
        }

        const itemWarnings = [];
        let payload = parsed.data;
        if (def.relaxLegacy) payload = await def.relaxLegacy(payload, itemWarnings);

        let prepared;
        try {
          prepared = await def.toCreateData(payload);
        } catch (err) {
          if (err.payload?.error === "SECTOR_ALREADY_EXISTS") {
            result.skipped += 1;
            result.warnings.push({ legacyId, message: `Já existe um setor com o nome "${payload.name}"; registo local ignorado.` });
            continue;
          }
          result.failed += 1;
          result.errors.push({ legacyId, message: err.payload?.error || err.message || "Falha ao preparar registo." });
          continue;
        }

        let created;
        try {
          created = await delegate().create({
            data: { ...prepared.data, importBatchId: batch.id, createdById: req.user.sub },
          });
        } catch (err) {
          result.failed += 1;
          result.errors.push({ legacyId, message: err.code === "P2002" ? "Registo duplicado." : "Falha ao gravar registo." });
          continue;
        }
        result.created += 1;

        if (def.hasPhoto && photoDataUrl) {
          try {
            const { buffer, ext } = decodePhotoDataUrl(photoDataUrl);
            const photoUrl = await storeRegistryPhoto(def.photoDir, created.id, buffer, ext);
            await delegate().update({ where: { id: created.id }, data: { photoUrl } });
          } catch (err) {
            itemWarnings.push(
              err.code === "IMAGE_TOO_LARGE"
                ? "Foto excede 2 MB; registo importado sem foto."
                : "Foto inválida; registo importado sem foto."
            );
          }
        }
        for (const message of itemWarnings) result.warnings.push({ legacyId, message });
      }

      await prisma.registryImportBatch.update({
        where: { id: batch.id },
        data: {
          created: result.created,
          skipped: result.skipped,
          failed: result.failed,
          details: { warnings: result.warnings, errors: result.errors },
        },
      });
      await logRegistry(req, "REGISTRY_IMPORT", {
        batchId: batch.id,
        resource: def.resource,
        sourceKey: body.sourceKey,
        requested: body.items.length,
        ...result,
        warnings: result.warnings.length,
        errors: result.errors.length,
      });

      res.status(201).json({
        batchId: batch.id,
        requested: body.items.length,
        created: result.created,
        skipped: result.skipped,
        failed: result.failed,
        warnings: result.warnings,
        errors: result.errors,
      });
    })
  );

  router.get(
    "/import/:batchId",
    requirePermission(MODULE, "manage"),
    asyncHandler(async (req, res) => {
      const batch = await prisma.registryImportBatch.findFirst({
        where: { id: String(req.params.batchId), resource: def.resource },
      });
      if (!batch) return res.status(404).json({ error: "IMPORT_BATCH_NOT_FOUND" });
      res.json(batch);
    })
  );

  router.post(
    "/import/:batchId/rollback",
    requirePermission(MODULE, "manage"),
    asyncHandler(async (req, res) => {
      const batch = await prisma.registryImportBatch.findFirst({
        where: { id: String(req.params.batchId), resource: def.resource },
      });
      if (!batch) return res.status(404).json({ error: "IMPORT_BATCH_NOT_FOUND" });
      if (batch.rolledBackAt) return res.status(409).json({ error: "IMPORT_ALREADY_ROLLED_BACK" });

      const removed = await prisma.$transaction(async (tx) => {
        const deleted = await tx[def.model].deleteMany({ where: { importBatchId: batch.id } });
        await tx.registryImportBatch.update({
          where: { id: batch.id },
          data: { rolledBackAt: new Date() },
        });
        return deleted.count;
      });
      await logRegistry(req, "REGISTRY_IMPORT_ROLLBACK", { batchId: batch.id, resource: def.resource, removed });
      res.json({ ok: true, removed });
    })
  );

  router.get(
    "/:id",
    requirePermission(MODULE, "view"),
    asyncHandler(async (req, res) => {
      const row = await delegate().findUnique({ where: { id: String(req.params.id) }, include: def.include });
      if (!row) return res.status(404).json({ error: "NOT_FOUND" });
      res.json(def.serialize(row));
    })
  );

  router.patch(
    "/:id",
    requirePermission(MODULE, "edit"),
    asyncHandler(async (req, res) => {
      const id = String(req.params.id);
      const body = def.patchSchema.parse(req.body || {});
      const existing = await delegate().findUnique({ where: { id } });
      if (!existing) return res.status(404).json({ error: "NOT_FOUND" });
      let prepared;
      try {
        prepared = await def.toPatchData(body, { id });
      } catch (err) {
        if (sendKnownError(res, err)) return;
        throw err;
      }
      const updated = await delegate().update({ where: { id }, data: prepared.data, include: def.include });
      await logRegistry(req, `${def.logPrefix}_UPDATE`, { id, fields: Object.keys(prepared.data) });
      res.json(def.serialize(updated));
    })
  );

  router.delete(
    "/:id",
    requirePermission(MODULE, "delete"),
    asyncHandler(async (req, res) => {
      const id = String(req.params.id);
      const existing = await delegate().findUnique({ where: { id } });
      if (!existing) return res.status(404).json({ error: "NOT_FOUND" });
      await delegate().update({ where: { id }, data: { active: false } });
      await logRegistry(req, `${def.logPrefix}_ARCHIVE`, { id });
      res.json({ ok: true, archived: true });
    })
  );

  if (def.hasPhoto) {
    router.post(
      "/:id/photo",
      requirePermission(MODULE, "edit"),
      handlePhotoUpload,
      asyncHandler(async (req, res) => {
        const id = String(req.params.id);
        if (!req.file) return res.status(400).json({ error: "NO_FILE_UPLOADED" });
        const existing = await delegate().findUnique({ where: { id } });
        if (!existing) return res.status(404).json({ error: "NOT_FOUND" });
        const ext = extFromMime(req.file.mimetype);
        const photoUrl = await storeRegistryPhoto(def.photoDir, id, req.file.buffer, ext);
        await delegate().update({ where: { id }, data: { photoUrl } });
        await logRegistry(req, `${def.logPrefix}_PHOTO`, { id });
        res.json({ id, photoUrl });
      })
    );
  }

  return router;
}

const contactRoutes = createRegistryRouter(contactDef);
const sectorRoutes = createRegistryRouter(sectorDef);
const personnelRoutes = createRegistryRouter(personnelDef);

// ─── RH-1: salário, custo/hora e conta do funcionário ────────────────────────
// Fora da API geral de Pessoal: só sai e só se grava com rh:ver_salarios (e
// rh:edit para gravar). Assim nenhum outro ecrã, exportação ou o assistente de
// IA recebe estes dados por engano.
const RH_SAL_SELECT = { id: true, salaryLevel: true, salaryCurrency: true, salaryExchangeRate: true, hourlyCost: true, bankName: true, iban: true, workerOrigin: true, holidayPayMonth: true, christmasPayMonth: true, split13th: true };
const rhSalSerialize = (r) => ({
  id: r.id,
  salaryLevel: r.salaryLevel == null ? null : Number(r.salaryLevel),
  salaryCurrency: r.salaryCurrency || "AOA",
  salaryExchangeRate: r.salaryExchangeRate == null ? null : Number(r.salaryExchangeRate),
  hourlyCost: r.hourlyCost == null ? null : Number(r.hourlyCost),
  salaryBankName: r.bankName || null,
  salaryIban: r.iban || null,
  // Plano v746 RH — Condição Salarial (vazio = Nacional; férias em agosto; Natal em dezembro; 13.º repartido)
  workerOrigin: r.workerOrigin === "Estrangeiro" ? "Estrangeiro" : "Nacional",
  holidayPayMonth: r.holidayPayMonth || 8,
  christmasPayMonth: r.christmasPayMonth || 12,
  split13th: r.split13th !== false,
});

personnelRoutes.get(
  "/rh/salarios",
  requirePermission("rh", "ver_salarios"),
  asyncHandler(async (_req, res) => {
    // Os utilizadores do sistema (copiados para o pessoal, legacyId «user:…») não são funcionários do RH.
    const rows = await prisma.personnel.findMany({
      where: { OR: [{ legacyId: null }, { NOT: { legacyId: { startsWith: USER_CONTACT_PREFIX } } }] },
      select: RH_SAL_SELECT,
    });
    res.json({ items: rows.map(rhSalSerialize) });
  })
);

const rhSalPatch = z.object({
  salaryLevel: z.coerce.number().min(0).max(1e12).nullable().optional(),
  salaryCurrency: z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/).nullable().optional(),
  hourlyCost: z.coerce.number().min(0).max(1e9).nullable().optional(),
  salaryExchangeRate: z.coerce.number().positive().max(1e7).nullable().optional(),
  workerOrigin: z.enum(["Nacional", "Estrangeiro"]).nullable().optional(),
  holidayPayMonth: z.coerce.number().int().min(1).max(12).nullable().optional(),
  christmasPayMonth: z.coerce.number().int().min(1).max(12).nullable().optional(),
  split13th: z.boolean().nullable().optional(),
  salaryBankName: optionalText(120),
  salaryIban: z.preprocess(
    (v) => (v == null || String(v).trim() === "" ? null : String(v).replace(/\s+/g, "").toUpperCase()),
    z.string().regex(/^[A-Z]{2}[0-9A-Z]{10,32}$/, "IBAN inválido").nullable().optional()
  ),
});

personnelRoutes.patch(
  "/:id/rh",
  requirePermission("rh", "ver_salarios"),
  requirePermission("rh", "edit"),
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    const b = rhSalPatch.parse(req.body || {});
    const exists = await prisma.personnel.findUnique({ where: { id }, select: { id: true } });
    if (!exists) return res.status(404).json({ error: "NOT_FOUND" });
    const data = {};
    if (b.salaryLevel !== undefined) data.salaryLevel = b.salaryLevel;
    if (b.salaryCurrency !== undefined) data.salaryCurrency = b.salaryCurrency;
    if (b.hourlyCost !== undefined) data.hourlyCost = b.hourlyCost;
    if (b.salaryExchangeRate !== undefined) data.salaryExchangeRate = b.salaryExchangeRate;
    if (b.salaryBankName !== undefined) data.bankName = b.salaryBankName;
    if (b.salaryIban !== undefined) data.iban = b.salaryIban;
    ["workerOrigin", "holidayPayMonth", "christmasPayMonth", "split13th"].forEach((k) => b[k] !== undefined && (data[k] = b[k]));
    const row = await prisma.personnel.update({ where: { id }, data, select: RH_SAL_SELECT });
    // Só os nomes dos campos — nunca os valores.
    await logRegistry(req, "PERSONNEL_RH_UPDATE", { id, fields: Object.keys(data) });
    res.json(rhSalSerialize(row));
  })
);

module.exports = { contactRoutes, sectorRoutes, personnelRoutes };
