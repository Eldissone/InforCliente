/**
 * Frota — a área «frota» do protótipo (NAV_FROTA):
 *   GET  /fleet/bootstrap            todos os registos + listas (os ecrãs filtram no browser)
 *   GET  /fleet/overview             V1 Painel e V2 Alertas
 *   GET  /fleet/costs?de=&ate=&viatura=   V13 Custos por Viatura
 *   CRUD /fleet/:colecao[/:id]       vehicles, drivers, fuel, interventions, incidents, documents, insurances
 *   /fleet/workshop…                 Oficina: Calendário, Ordens de Trabalho, Material, Indicadores
 *
 * Permissões: módulo `frota` (view / create / edit / delete). O menu tem `navlinks:nav_frota`.
 * A Oficina aceita `oficina` ou `frota` (quem gere a frota faz pedidos à oficina).
 */

const express = require("express");
const { prisma } = require("../db");
const { Prisma } = require("@prisma/client");
const { asyncHandler } = require("../utils/http");
const { authRequired, requirePermission, requireAnyPermission } = require("../middlewares/auth");
const F = require("../services/fleet/fleetCore");
const W = require("../services/fleet/workshopCore");
const KM = require("../services/fleet/kpiMotorista");
const IMF = require("../services/fleet/imobilizadoFrota");
const IM = require("../services/finance/imobilizado");

/** Cria o bem do Imobilizado da viatura, se ainda não houver (devolve o bem ou null). */
async function registarNoImobilizado(tx, v, por = "") {
  if (!tx.fixedAsset) return null;
  const ja = await tx.fixedAsset.findFirst({ where: { vehicleId: v.id, deletedAt: null } });
  if (ja) return ja;
  const s = await tx.companySetting.findUnique({ where: { key: IM.CFG_KEY } });
  const cfg = s?.value ? IM.limparCfg({ ...IM.CFG_DEF, ...s.value }) : IM.CFG_DEF;
  const dados = IMF.bemDaViatura(v, cfg, hojeIso());
  if (!dados) return null;
  const codes = (await tx.fixedAsset.findMany({ select: { code: true } })).map((x) => x.code);
  return tx.fixedAsset.create({
    data: { ...dados, code: IM.proximoCodigo(codes), createdByName: por || null, history: [{ d: new Date().toISOString(), por, t: `Registado pela Frota (${v.plate}) — ${Number(dados.value).toFixed(2)} · ${dados.assetClass}` }] },
  });
}
const PN = require("../services/fleet/pneusFrota");
const PF = require("../services/fleet/pecasFrota");
const OPS = require("../services/stock/operacoes");

const fleetRoutes = express.Router();
fleetRoutes.use(authRequired);

const T = { s: "str", i: "int", d: "dec", t: "date", b: "bool", j: "json", a: "arr", o: "obj" };

/** Campos aceites por colecção: nome → tipo. `req`: obrigatórios na criação. */
const COLECOES = {
  vehicles: {
    model: "fleetVehicle",
    prefixo: "FR",
    porAno: false,
    campos: {
      plate: T.s, kind: T.s, brand: T.s, model: T.s, year: T.i, unit: T.s, fuel: T.s, tankCapacity: T.d, refConsumption: T.d,
      odometer: T.d, acquisitionValue: T.d, ownership: T.s, assignedTo: T.s, projectId: T.s, driverId: T.s, status: T.s,
      active: T.b, notes: T.s, maintenancePlans: T.j, tipologia: T.s, company: T.s, details: T.o,
    },
    req: [["plate", "matrícula"], ["kind", "tipo"], ["brand", "marca"], ["model", "modelo"]],
    ordem: [{ plate: "asc" }],
  },
  drivers: {
    model: "fleetDriver",
    prefixo: "MOT",
    porAno: false,
    campos: { name: T.s, licenseNumber: T.s, licenseCategory: T.s, licenseExpiry: T.t, phone: T.s, status: T.s, department: T.s, projectId: T.s, personnelId: T.s, notes: T.s },
    req: [["name", "nome"]],
    ordem: [{ name: "asc" }],
  },
  fuel: {
    model: "fleetFuel",
    prefixo: "AB",
    porAno: true,
    campos: {
      date: T.t, vehicleId: T.s, driverId: T.s, odometer: T.d, liters: T.d, pricePerLiter: T.d, amount: T.d, fuelType: T.s, fullTank: T.b,
      station: T.s, paymentMethod: T.s, receipt: T.s, projectId: T.s, justification: T.s, notes: T.s, time: T.s, purchaseOrderId: T.s,
    },
    req: [["date", "data"], ["vehicleId", "viatura"], ["odometer", "km"], ["liters", "litros"]],
    ordem: [{ date: "desc" }, { createdAt: "desc" }],
  },
  interventions: {
    model: "fleetIntervention",
    prefixo: "OS",
    porAno: true,
    campos: {
      date: T.t, vehicleId: T.s, odometer: T.d, type: T.s, system: T.s, description: T.s, supplierId: T.s, workshop: T.s, technician: T.s,
      entryDate: T.t, exitDate: T.t, status: T.s, laborCost: T.d, partsCost: T.d, otherCost: T.d, warranty: T.s, nextAction: T.s,
      nextDate: T.t, nextOdometer: T.d, planIds: T.a, incidentId: T.s, notes: T.s, parts: T.j,
    },
    req: [["date", "data"], ["vehicleId", "viatura"], ["type", "tipo"], ["description", "descrição"]],
    ordem: [{ date: "desc" }, { createdAt: "desc" }],
  },
  incidents: {
    model: "fleetIncident",
    prefixo: "OC",
    porAno: true,
    campos: {
      date: T.t, vehicleId: T.s, driverId: T.s, type: T.s, severity: T.s, location: T.s, description: T.s, action: T.s, responsible: T.s,
      deadline: T.t, status: T.s, closedAt: T.t, estimatedCost: T.d, cost: T.d, insuranceClaim: T.b, injuries: T.b, notes: T.s,
      time: T.s, immobilizes: T.b, reference: T.s, claimRef: T.s, thirdParties: T.s,
    },
    req: [["date", "data"], ["vehicleId", "viatura"], ["type", "tipo"], ["description", "descrição"]],
    ordem: [{ date: "desc" }, { createdAt: "desc" }],
  },
  documents: {
    model: "fleetDocument",
    prefixo: null,
    campos: { vehicleId: T.s, type: T.s, number: T.s, entity: T.s, issueDate: T.t, expiryDate: T.t, cost: T.d, situation: T.s, notes: T.s },
    req: [["vehicleId", "viatura"], ["type", "tipo"]],
    ordem: [{ expiryDate: "desc" }],
  },
  tyres: {
    model: "fleetTyre",
    prefixo: "PN",
    porAno: true,
    campos: {
      vehicleId: T.s, pos: T.s, brand: T.s, size: T.s, installDate: T.t, installOdometer: T.d, cost: T.d, supplierId: T.s, treadInitial: T.d, lifeKm: T.d,
      treadCurrent: T.d, measureDate: T.t, status: T.s, removalDate: T.t, removalOdometer: T.d, mountReason: T.s, removalReason: T.s, notes: T.s, attachments: T.j,
    },
    req: [["vehicleId", "viatura"], ["installDate", "data de instalação"]],
    ordem: [{ installDate: "desc" }, { createdAt: "desc" }],
  },
  insurances: {
    model: "fleetInsurance",
    prefixo: "SEG",
    porAno: false,
    campos: { insurer: T.s, supplierId: T.s, policyNumber: T.s, coverages: T.a, vehicleIds: T.a, startDate: T.t, endDate: T.t, premium: T.d, periodicity: T.s, notes: T.s },
    req: [["insurer", "seguradora"], ["policyNumber", "n.º da apólice"], ["startDate", "início"], ["endDate", "fim"]],
    ordem: [{ endDate: "asc" }],
  },
};

function erro(status, mensagem) {
  return Object.assign(new Error(mensagem), { status, publicMessage: mensagem });
}

function converter(tipo, v) {
  if (v === undefined) return undefined;
  if (v === null || v === "") return tipo === T.a ? [] : tipo === T.b ? false : tipo === T.j ? [] : tipo === T.o ? {} : null;
  switch (tipo) {
    case T.s: return String(v).trim() || null;
    case T.i: { const x = parseInt(v, 10); return Number.isFinite(x) ? x : null; }
    case T.d: { const x = Number(String(v).replace(",", ".")); return Number.isFinite(x) ? x : null; }
    case T.t: { const s = String(v).slice(0, 10); if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) throw erro(400, `Data inválida: ${v}`); return new Date(`${s}T00:00:00Z`); }
    case T.b: return v === true || v === "true" || v === "1" || v === 1 || v === "Sim";
    case T.j: return Array.isArray(v) || typeof v === "object" ? v : [];
    case T.o: return v && typeof v === "object" && !Array.isArray(v) ? v : {};
    case T.a: return (Array.isArray(v) ? v : [v]).map((x) => String(x).trim()).filter(Boolean);
    default: return v;
  }
}

function lerCorpo(cfg, body, { criar }) {
  const data = {};
  for (const [k, tipo] of Object.entries(cfg.campos)) {
    const v = converter(tipo, body?.[k]);
    if (v !== undefined) data[k] = v;
  }
  if (criar) {
    const falta = cfg.req.filter(([k]) => data[k] === null || data[k] === undefined || data[k] === "").map(([, l]) => l);
    if (falta.length) throw erro(400, `Falta preencher: ${falta.join(", ")}.`);
  } else {
    const limpo = cfg.req.filter(([k]) => k in data && (data[k] === null || data[k] === "")).map(([, l]) => l);
    if (limpo.length) throw erro(400, `Não pode ficar vazio: ${limpo.join(", ")}.`);
  }
  return data;
}

/** Decimal → Number, Date → `YYYY-MM-DD` (as datas da frota são dias, não instantes). */
function plano(x) {
  if (Array.isArray(x)) return x.map(plano);
  if (!x || typeof x !== "object") return x;
  if (x instanceof Date) return x.toISOString().slice(0, 10);
  if (typeof x.toNumber === "function" && x.constructor?.name === "Decimal") return x.toNumber();
  const o = {};
  for (const [k, v] of Object.entries(x)) {
    if (v instanceof Date) o[k] = k === "createdAt" || k === "updatedAt" ? v.toISOString() : v.toISOString().slice(0, 10);
    else if (v && typeof v === "object" && typeof v.toNumber === "function") o[k] = v.toNumber();
    else o[k] = v;
  }
  return o;
}

async function proximoCodigo(cfg) {
  const ano = cfg.porAno ? new Date().getUTCFullYear() : null;
  const base = ano ? `${cfg.prefixo}-${ano}-` : `${cfg.prefixo}-`;
  const rows = await prisma[cfg.model].findMany({ where: { code: { startsWith: base } }, select: { code: true } });
  return F.proximoCodigo(cfg.prefixo, rows.map((r) => r.code), { ano });
}

async function carregarTudo() {
  const [viaturas, motoristas, abastecimentos, intervencoes, ocorrencias, documentos, seguros, pneus] = await Promise.all([
    prisma.fleetVehicle.findMany({ orderBy: COLECOES.vehicles.ordem }),
    prisma.fleetDriver.findMany({ orderBy: COLECOES.drivers.ordem }),
    prisma.fleetFuel.findMany({ orderBy: COLECOES.fuel.ordem }),
    prisma.fleetIntervention.findMany({ orderBy: COLECOES.interventions.ordem }),
    prisma.fleetIncident.findMany({ orderBy: COLECOES.incidents.ordem }),
    prisma.fleetDocument.findMany({ orderBy: COLECOES.documents.ordem }),
    prisma.fleetInsurance.findMany({ orderBy: COLECOES.insurances.ordem }),
    prisma.fleetTyre.findMany({ orderBy: COLECOES.tyres.ordem }),
  ]);
  return {
    viaturas: plano(viaturas),
    motoristas: plano(motoristas),
    abastecimentos: plano(abastecimentos),
    intervencoes: plano(intervencoes),
    ocorrencias: plano(ocorrencias),
    documentos: plano(documentos),
    seguros: plano(seguros),
    pneus: plano(pneus),
  };
}

const hojeIso = () => new Date().toISOString().slice(0, 10);

/** Uma leitura de km/horas maior do que a da viatura atualiza a viatura. */
async function atualizarConta(tx, vehicleId, odometer, date) {
  if (!vehicleId || odometer === null || odometer === undefined) return;
  const v = await tx.fleetVehicle.findUnique({ where: { id: vehicleId }, select: { odometer: true } });
  if (!v) return;
  if (v.odometer === null || Number(odometer) >= Number(v.odometer)) {
    await tx.fleetVehicle.update({ where: { id: vehicleId }, data: { odometer, odometerAt: date || new Date() } });
  }
}

/** Intervenção concluída que cumpre planos preventivos: a última execução passa a ser esta. */
async function cumprirPlanos(tx, intervencao) {
  if (!intervencao.vehicleId || !intervencao.planIds?.length || intervencao.status !== "Concluída") return;
  const v = await tx.fleetVehicle.findUnique({ where: { id: intervencao.vehicleId }, select: { maintenancePlans: true } });
  if (!v || !Array.isArray(v.maintenancePlans)) return;
  const data = F.iso(intervencao.date);
  const planos = v.maintenancePlans.map((p) =>
    intervencao.planIds.includes(p.id) ? { ...p, ultData: data, ultKm: intervencao.odometer !== null ? Number(intervencao.odometer) : p.ultKm } : p
  );
  await tx.fleetVehicle.update({ where: { id: intervencao.vehicleId }, data: { maintenancePlans: planos } });
}

function normalizarPlanos(planos) {
  return (Array.isArray(planos) ? planos : [])
    .filter((p) => String(p?.nome || "").trim() || Number(p?.km) || Number(p?.meses))
    .map((p, i) => ({
      id: String(p.id || `p${Date.now().toString(36)}${i}`),
      nome: String(p.nome || "MANUTENÇÃO").trim().toUpperCase(),
      km: Number(p.km) || null,
      meses: Number(p.meses) || null,
      ultKm: p.ultKm === "" || p.ultKm === null || p.ultKm === undefined ? null : Number(p.ultKm),
      ultData: p.ultData ? String(p.ultData).slice(0, 10) : null,
    }));
}

/** Regras próprias de cada colecção, antes de gravar. */
async function preparar(colecao, data, { atual = null } = {}) {
  if (colecao === "vehicles") {
    if (data.plate) {
      data.plate = data.plate.toUpperCase().replace(/\s+/g, "-");
      const outra = await prisma.fleetVehicle.findFirst({ where: { plate: data.plate, ...(atual ? { NOT: { id: atual.id } } : {}) } });
      if (outra) throw erro(409, `Já existe uma viatura com a matrícula ${data.plate} (${outra.code}).`);
    }
    ["kind", "brand", "model", "company"].forEach((k) => data[k] && (data[k] = data[k].toUpperCase()));
    if (data.tipologia !== undefined) {
      data.tipologia = F.TIPOLOGIAS.some(([k]) => k === data.tipologia) ? data.tipologia : "VIATURA";
      // Máquinas e equipamentos contam horas (como no protótipo), salvo indicação em contrário
      if (!atual && !data.unit && ["MAQUINA", "EQUIPAMENTO"].includes(data.tipologia)) data.unit = "HORAS";
    }
    if (data.details !== undefined) data.details = F.limparFicha(data.details);
    if ("maintenancePlans" in data) data.maintenancePlans = normalizarPlanos(data.maintenancePlans);
    if ("odometer" in data && data.odometer !== null && (!atual || Number(atual.odometer) !== data.odometer)) data.odometerAt = new Date();
    if (data.status && ["Vendida", "Abatida"].includes(data.status)) data.active = false;
  }
  if (colecao === "tyres") {
    // Plano v746 Frota fase 2: a posição tem de existir no esquema da viatura
    const vid = data.vehicleId || atual?.vehicleId;
    const v = vid ? await prisma.fleetVehicle.findUnique({ where: { id: vid } }) : null;
    const status = data.status || atual?.status || "Montado";
    if (!["Montado", "Removido"].includes(status)) throw erro(400, "Estado do pneu inválido.");
    data.status = status;
    const pos = data.pos !== undefined ? data.pos : atual?.pos;
    try {
      PN.validar({ pos, status }, v);
    } catch (e) {
      throw erro(400, e.message);
    }
    if (pos) data.position = PN.rotulo(v, pos);
    ["brand", "size", "notes"].forEach((k) => data[k] && (data[k] = data[k].toUpperCase()));
    if (!atual) {
      if (data.treadInitial === undefined || data.treadInitial === null) data.treadInitial = PN.PISO_NOVO;
      if (data.lifeKm === undefined || data.lifeKm === null) data.lifeKm = PN.VIDA_KM;
    }
    if (status === "Removido" && !data.removalDate && !atual?.removalDate) data.removalDate = new Date(`${hojeIso()}T00:00:00Z`);
    if (status === "Montado") Object.assign(data, { removalDate: null, removalOdometer: null });
  }
  if (colecao === "fuel") {
    if ((data.amount === null || data.amount === undefined) && data.liters && data.pricePerLiter) data.amount = Math.round(data.liters * data.pricePerLiter * 100) / 100;
    if (!atual && (data.amount === null || data.amount === undefined)) throw erro(400, "Indique o valor ou o preço por litro.");
    if (data.amount === null) throw erro(400, "Indique o valor ou o preço por litro.");
    if (data.time !== undefined && data.time && !/^\d{1,2}:\d{2}$/.test(data.time)) data.time = null;
    // Km abaixo do abastecimento anterior: só passa com justificação (como no protótipo)
    const vid = data.vehicleId ?? atual?.vehicleId;
    const km = data.odometer !== undefined ? data.odometer : atual?.odometer;
    const dia = F.iso(data.date ?? atual?.date);
    if (vid && km !== null && km !== undefined) {
      const anteriores = await prisma.fleetFuel.findMany({
        where: { vehicleId: vid, odometer: { not: null }, date: { lte: new Date(`${dia}T00:00:00Z`) }, ...(atual ? { NOT: { id: atual.id } } : {}) },
        orderBy: [{ date: "desc" }, { odometer: "desc" }],
        take: 1,
      });
      const prev = anteriores[0];
      const just = String(data.justification ?? atual?.justification ?? "").trim();
      if (prev && Number(km) < Number(prev.odometer) && !just) {
        throw erro(400, `Os km (${km}) são inferiores aos do abastecimento anterior (${Number(prev.odometer)} em ${F.iso(prev.date)}). Escreva a justificação.`);
      }
    }
  }
  if (colecao === "interventions" && data.parts !== undefined) {
    data.parts = F.limparPecas(data.parts);
    // Plano v746 Frota fase 2: as peças do Armazém da Frota sem preço levam o custo médio do armazém
    const semPreco = data.parts.filter((l) => l.produtoId && !(l.pu > 0));
    if (semPreco.length) {
      const arm = await armazemDaFrota();
      if (arm) {
        const st = await prisma.warehouseStock.findMany({ where: { warehouseId: arm, productId: { in: semPreco.map((l) => l.produtoId) } }, select: { productId: true, avgCost: true } });
        const m = new Map(st.map((x) => [x.productId, Number(x.avgCost || 0)]));
        semPreco.forEach((l) => (l.pu = Math.round((m.get(l.produtoId) || 0) * 100) / 100));
      }
    }
    if (data.parts.length) data.partsCost = F.totalPecas(data.parts);
  }
  if (colecao === "incidents" && data.time !== undefined && data.time && !/^\d{1,2}:\d{2}$/.test(data.time)) data.time = null;
  if (colecao === "incidents") {
    const est = data.status ?? atual?.status;
    if (F.OCORRENCIA_FECHADA.includes(est) && !data.closedAt && !atual?.closedAt) data.closedAt = new Date(`${hojeIso()}T00:00:00Z`);
  }
  if (colecao === "insurances") {
    const ini = data.startDate ?? atual?.startDate;
    const fim = data.endDate ?? atual?.endDate;
    if (ini && fim && fim < ini) throw erro(400, "O fim da apólice é anterior ao início.");
    const viats = data.vehicleIds ?? atual?.vehicleIds ?? [];
    if (!viats.length) throw erro(400, "Escolha pelo menos uma viatura coberta.");
  }
  return data;
}

/**
 * Estado da viatura segundo as intervenções e ocorrências (o `after` dos
 * formulários do protótipo): intervenção por concluir → «Em manutenção»;
 * ocorrência aberta que imobiliza → «Avariada» / «Acidentada»; quando nada
 * a prende, volta a «Operacional».
 */
async function sincronizarEstadoViatura(tx, vehicleId) {
  if (!vehicleId) return;
  const v = await tx.fleetVehicle.findUnique({ where: { id: vehicleId }, select: { status: true, active: true } });
  if (!v || v.active === false || ["Vendida", "Abatida"].includes(v.status)) return;
  const [ints, ocs] = await Promise.all([
    tx.fleetIntervention.findMany({ where: { vehicleId }, select: { status: true, workOrderStatus: true } }),
    tx.fleetIncident.findMany({ where: { vehicleId, immobilizes: true }, select: { status: true, type: true } }),
  ]);
  const novo = F.estadoPelosRegistos(v.status, { intervencoes: ints, ocorrencias: ocs });
  if (novo && novo !== v.status) await tx.fleetVehicle.update({ where: { id: vehicleId }, data: { status: novo } });
}

/** O Armazém da Frota (Frota › Peças e Stock), ou o primeiro com «frota» / «oficina» no nome. */
async function armazemDaFrota(client = prisma) {
  const [cfg, arms] = await Promise.all([client.companySetting.findUnique({ where: { key: PF.KEY } }), client.warehouse.findMany({ where: { active: true }, select: { id: true, name: true }, orderBy: { name: "asc" } })]);
  return PF.armazemPorDefeito(cfg?.value || {}, arms);
}

/** Acerta o stock com as peças da intervenção (só as linhas ligadas a um produto). */
async function sincronizarPecas(tx, interv, userId, { apagar = false } = {}) {
  const ref = `Frota ${interv.code}`;
  const movimentos = await tx.stockMovement.findMany({ where: { reference: ref, type: { in: ["EXIT", "RETURN"] } }, select: { type: true, warehouseId: true, productId: true, quantity: true } });
  const linhas = apagar ? [] : Array.isArray(interv.parts) ? interv.parts : [];
  if (!movimentos.length && !linhas.some((l) => l.produtoId)) return { avisos: [] };
  const v = await tx.fleetVehicle.findUnique({ where: { id: interv.vehicleId }, select: { plate: true } });
  const plano = PF.acerto({ code: ref, linhas, armazemId: linhas.some((l) => l.produtoId) ? await armazemDaFrota(tx) : null, movimentos, matricula: v?.plate });
  if (!plano.length) return { avisos: [] };
  return OPS.executar(tx, plano, userId);
}

async function depois(tx, colecao, row, { atual = null, por = "", userId = null } = {}) {
  // Plano v746 Frota fase 2: viatura própria com valor de aquisição → bem do Imobilizado (como no protótipo)
  if (colecao === "vehicles" && Number(row.acquisitionValue) > 0) await registarNoImobilizado(tx, row, por);
  if (colecao === "interventions" && userId) await sincronizarPecas(tx, row, userId);
  if (colecao === "fuel" || colecao === "interventions") await atualizarConta(tx, row.vehicleId, row.odometer, row.date);
  if (colecao === "tyres") {
    // troca (o pneu que lá estava fica Removido) ou rotação (os dois trocam de posição)
    const v = await tx.fleetVehicle.findUnique({ where: { id: row.vehicleId } });
    const montados = await tx.fleetTyre.findMany({ where: { vehicleId: row.vehicleId, status: { not: "Removido" }, NOT: { id: row.id } } });
    for (const e of PN.efeitos(row, atual, montados, v, por)) await tx.fleetTyre.update({ where: { id: e.id }, data: e.data });
    if (row.installOdometer !== null && !atual) await atualizarConta(tx, row.vehicleId, row.installOdometer, row.installDate);
  }
  if (colecao === "interventions") await cumprirPlanos(tx, row);
  if (colecao === "interventions" || colecao === "incidents") await sincronizarEstadoViatura(tx, row.vehicleId);
}

const verFrota = requirePermission("frota", "view");

fleetRoutes.get(
  "/bootstrap",
  verFrota,
  asyncHandler(async (_req, res) => {
    const [dados, obras] = await Promise.all([
      carregarTudo(),
      prisma.project.findMany({ where: { active: true }, select: { id: true, code: true, name: true }, orderBy: { code: "asc" } }),
    ]);
    const hoje = hojeIso();
    const segs = dados.seguros;
    dados.viaturas = dados.viaturas.map((v) => ({
      ...v,
      _planos: F.estadoPlanos(v, hoje),
      _seguro: F.estadoSeguroViatura(v.id, segs, hoje),
      _planosDet: (v.maintenancePlans || []).map((p) => ({ ...p, ...F.estadoPlano(v, p, hoje) })),
    }));
    dados.motoristas = dados.motoristas.map((m) => ({ ...m, _carta: F.estadoCarta(m, hoje) }));
    dados.documentos = dados.documentos.map((d) => ({ ...d, _estado: F.estadoDocumento(d, hoje) }));
    // Plano v746 Frota fase 2: o desgaste e as posições de cada pneu
    const odo = new Map(dados.viaturas.map((v) => [v.id, v.odometer]));
    dados.pneus = dados.pneus.map((p) => ({ ...p, _calc: PN.calcular(p, odo.get(p.vehicleId)) }));
    // Plano v746 Frota fase 2: o bem do Imobilizado de cada viatura
    const bens = prisma.fixedAsset ? await prisma.fixedAsset.findMany({ where: { vehicleId: { not: null }, deletedAt: null } }) : [];
    const bemDe = new Map(bens.map((b) => [b.vehicleId, b]));
    dados.viaturas = dados.viaturas.map((v) => {
      const b = bemDe.get(v.id);
      const x = b ? { ...b, value: Number(b.value), usefulLifeYears: Number(b.usefulLifeYears) } : null;
      return { ...v, _eixos: PN.eixosDe(v), _posicoes: PN.posicoes(v), _imob: x ? IMF.resumoBem(x, IM.amortizacao(x)) : null, _imobClasse: IMF.classeDaViatura(v), _imobFora: IMF.deTerceiros(v) };
    });
    dados.pneusCfg = { pisoNovo: PN.PISO_NOVO, pisoMin: PN.PISO_MIN, vidaKm: PN.VIDA_KM, motivosMontagem: PN.MOTIVOS_MONTAGEM, motivosRemocao: PN.MOTIVOS_REMOCAO };
    dados.seguros = dados.seguros.map((s) => ({ ...s, _estado: F.estadoSeguro(s, hoje) }));
    const C = F.calcularAbastecimentos(dados.abastecimentos, dados.viaturas);
    dados.abastecimentos = dados.abastecimentos.map((a) => ({ ...a, _calc: C.get(a.id) || null }));
    dados.intervencoes = dados.intervencoes.map((i) => ({ ...i, _total: F.totalIntervencao(i) }));
    // Plano v746 Frota fase 2: KPI de Conservação e histórico de cada motorista
    dados.motoristas = dados.motoristas.map((m) => ({ ...m, _kpi: KM.kpi(m.id, dados, C), _hist: KM.historico(m.id, dados) }));
    res.json({ hoje, listas: F.LISTAS, obras, ...dados });
  })
);

/**
 * Configurações da Frota (o `V.frcfg` do protótipo): oficinas e fornecedores
 * da frota, e quem a gere — pelo perfil (`role_permissions`) ou por exceção
 * no utilizador (`user_permissions`) no módulo `frota`.
 */
const RE_OFICINA = /oficin|lavag|mec[aâ]nic|auto|pneu|reboq|bate|chapa|pintura/i;

fleetRoutes.get(
  "/config",
  verFrota,
  asyncHandler(async (_req, res) => {
    const [fornecedores, oficinasUsadas, rolePerms, users, overrides] = await Promise.all([
      prisma.supplier.findMany({ where: { active: true }, select: { id: true, code: true, name: true, nif: true, category: true, type: true }, orderBy: { name: "asc" } }),
      prisma.fleetIntervention.groupBy({ by: ["workshop"], where: { workshop: { not: null } }, _count: true, _max: { date: true } }),
      prisma.rolePermission.findMany({ where: { OR: [{ module: "frota" }, { module: "navlinks", action: "nav_frota" }] } }),
      prisma.user.findMany({ select: { id: true, name: true, email: true, role: true }, orderBy: { name: "asc" } }),
      prisma.userPermission.findMany({ where: { OR: [{ module: "frota" }, { module: "navlinks", action: "nav_frota" }] } }),
    ]);
    const nivel = (map) => {
      const ok = (a) => ["true", "own"].includes(map[a]);
      if (map.full_access === "true" || (ok("create") && ok("edit") && ok("delete"))) return "gere";
      if (ok("create") || ok("edit")) return "regista";
      if (["true", "own", "view"].includes(map.view)) return "consulta";
      return "sem";
    };
    const porPerfil = {};
    rolePerms.forEach((r) => ((porPerfil[r.role] = porPerfil[r.role] || {})[r.action] = r.allowed));
    const exc = {};
    overrides.forEach((o) => ((exc[o.userId] = exc[o.userId] || {})[o.action] = o.allowed));
    const perfis = Object.entries(porPerfil).map(([role, map]) => ({ role, nivel: role === "admin" ? "gere" : nivel(map), menu: role === "admin" || map.nav_frota === "true" }));
    const responsaveis = users
      .map((u) => {
        const base = porPerfil[u.role] || {};
        const map = { ...base, ...(exc[u.id] || {}) };
        return { id: u.id, nome: u.name || u.email, perfil: u.role, nivel: u.role === "admin" ? "gere" : nivel(map), excecao: Boolean(exc[u.id]) };
      })
      .filter((u) => u.nivel === "gere" || u.nivel === "regista");
    res.json({
      oficinas: fornecedores.filter((f) => RE_OFICINA.test(`${f.category || ""} ${f.name}`)),
      oficinasUsadas: oficinasUsadas.map((o) => ({ nome: o.workshop, intervencoes: o._count, ultima: o._max.date ? o._max.date.toISOString().slice(0, 10) : null })).sort((a, b) => b.intervencoes - a.intervencoes),
      perfis: perfis.sort((a, b) => ["gere", "regista", "consulta", "sem"].indexOf(a.nivel) - ["gere", "regista", "consulta", "sem"].indexOf(b.nivel)),
      responsaveis,
    });
  })
);

// ─── Oficina (protótipo v660/v667) ────────────────────────────────────────────

const verOficina = requireAnyPermission([["oficina", "view"], ["frota", "view"]]);
const criarOficina = requireAnyPermission([["oficina", "create"], ["frota", "create"]]);
const editarOficina = requireAnyPermission([["oficina", "edit"], ["frota", "edit"]]);

const nomeDe = (req) => req.user?.name || req.user?.email || "—";
const txt = (v, max = 500) => String(v ?? "").trim().slice(0, max);
const dataOk = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v || "").slice(0, 10)) ? String(v).slice(0, 10) : "");
const horaOk = (v) => (/^\d{1,2}:\d{2}$/.test(String(v || "")) ? String(v) : "");

function limparLinhas(L, campos, max = 60) {
  return (Array.isArray(L) ? L : []).slice(0, max).map((r) => Object.fromEntries(campos.map((c) => [c, txt(r?.[c], 300)])));
}

async function ordensDeTrabalho() {
  return plano(await prisma.fleetIntervention.findMany({ where: { workOrderStatus: { not: null } }, orderBy: [{ date: "desc" }, { createdAt: "desc" }] }));
}

fleetRoutes.get(
  "/workshop",
  verOficina,
  asyncHandler(async (req, res) => {
    const hoje = hojeIso();
    const [ots, viaturas, fornecedores, pedidos, papel] = await Promise.all([
      ordensDeTrabalho(),
      prisma.fleetVehicle.findMany({ select: { id: true, code: true, plate: true, brand: true, model: true, kind: true, status: true, active: true, odometer: true, unit: true, driverId: true }, orderBy: { plate: "asc" } }),
      prisma.supplier.findMany({ where: { active: true }, select: { id: true, name: true, category: true }, orderBy: { name: "asc" } }),
      pedidosFrota(),
      papelOficina(req),
    ]);
    const lista = ots.map((x) => {
      const cp = compraDaOT(x, pedidos);
      // a fase da compra passa à frente no ponto de situação (o `sitOT` do protótipo)
      const sit = cp._cp && !["Pedido", "Cancelado"].includes(x.workOrderStatus) ? cp._cp : W.situacao(x, hoje);
      return { ...x, ...cp, _sit: sit };
    }).map((x) => ({
      ...x,
      workOrder: W.blocoOT(x.workOrder),
      _dia: W.diaOT(x),
      _hora: W.horaOT(x),
      _horas: W.horasOT(x.workOrder),
      _atrasada: W.atrasada(x, hoje),
    }));
    res.json({
      hoje,
      listas: { estados: W.ESTADOS, tiposServico: W.TIPOS_SERVICO, prioridades: W.PRIORIDADES, estadosTrabalho: W.ESTADOS_TRABALHO, estadosMaterial: W.ESTADOS_MATERIAL, oficinaPropria: W.OFICINA_PROPRIA, rececao: { checklist: KM.CHECKLIST, estados: KM.ESTADOS_CHK, notas: KM.NOTAS, combustivel: KM.COMBUSTIVEL } },
      motoristas: await prisma.fleetDriver.findMany({ select: { id: true, name: true, status: true }, orderBy: { name: "asc" } }),
      ots: lista,
      papel,
      viaturas: plano(viaturas),
      oficinas: fornecedores.filter((f) => RE_OFICINA.test(`${f.category || ""} ${f.name}`)),
      calendario: W.calendario(lista, hoje),
      indicadores: W.indicadores(lista),
      materiais: W.materiais(lista),
    });
  })
);

/** Novo pedido à oficina (da frota) ou novo trabalho (da própria oficina, já marcado). */
fleetRoutes.post(
  "/workshop",
  criarOficina,
  asyncHandler(async (req, res) => {
    const b = req.body || {};
    const daOficina = b.modo === "of";
    const ext = daOficina && b.ext && txt(b.ext.cli) ? { cli: txt(b.ext.cli, 120), mat: txt(b.ext.mat, 40), viat: txt(b.ext.viat, 120), tel: txt(b.ext.tel, 40) } : null;
    const vehicleId = ext ? null : txt(b.vehicleId, 60) || null;
    if (!ext && !vehicleId) throw erro(400, "Escolha a viatura (ou indique o cliente externo).");
    const v = vehicleId ? await prisma.fleetVehicle.findUnique({ where: { id: vehicleId } }) : null;
    if (vehicleId && !v) throw erro(400, "Viatura não encontrada.");
    const trab = limparLinhas(b.trab, ["desc"]).filter((t) => t.desc).map((t) => ({ desc: t.desc, est: "", nota: "" }));
    if (!trab.length) throw erro(400, "Escreva pelo menos um trabalho pedido.");
    const tipo = W.TIPOS_SERVICO.includes(b.tipoServ) ? b.tipoServ : "Reparação";
    const dp = dataOk(b.dp) || hojeIso();
    const hp = horaOk(b.hp);
    let oficina = W.OFICINA_PROPRIA;
    let supplierId = null;
    if (!daOficina && b.supplierId) {
      const f = await prisma.supplier.findUnique({ where: { id: String(b.supplierId) }, select: { id: true, name: true } });
      if (!f) throw erro(400, "Fornecedor (oficina) não encontrado.");
      oficina = f.name;
      supplierId = f.id;
    }
    const now = new Date().toISOString();
    const matMBT = ["Sim", "Não", "NA"].includes(b.matMBT) ? b.matMBT : "NA";
    const workOrder = W.blocoOT({
      origem: daOficina ? "of" : "fr",
      prio: W.PRIORIDADES.includes(b.prio) ? b.prio : "Normal",
      dm: daOficina ? dp : "",
      hm: daOficina ? hp : "",
      de: dataOk(b.de),
      tec: txt(b.tec, 120),
      pedido: { d: now, por: nomeDe(req), porId: req.user.sub, dp, hp, obs: txt(b.obs, 1000) },
      trab,
      matMBT,
      mat: matMBT === "Sim" ? limparLinhas(b.mat, ["desc", "q", "un"]).filter((m) => m.desc).map((m) => ({ ...m, est: "Por entregar", qR: "", qA: "" })) : [],
      chat: [{ d: now, por: nomeDe(req), t: daOficina ? "Trabalho criado pela oficina" : `Pedido enviado à oficina${b.obs ? `: ${txt(b.obs, 300)}` : ""}` }],
      ext,
    });
    const ano = new Date().getUTCFullYear();
    const rows = await prisma.fleetIntervention.findMany({ where: { code: { startsWith: `OT-${ano}-` } }, select: { code: true } });
    const row = await prisma.fleetIntervention.create({
      data: {
        code: F.proximoCodigo("OT", rows.map((r) => r.code), { ano }),
        date: new Date(`${dp}T00:00:00Z`),
        vehicleId,
        odometer: v?.odometer ?? null,
        type: tipo,
        description: trab.map((t) => t.desc).join("\n"),
        workshop: oficina,
        supplierId,
        technician: workOrder.tec || null,
        status: "Em curso",
        workOrderStatus: daOficina ? "Marcado" : "Pedido",
        workOrder,
        createdById: req.user.sub,
      },
    });
    res.status(201).json(plano(row));
  })
);

async function otOu404(id) {
  const x = await prisma.fleetIntervention.findUnique({ where: { id } });
  if (!x || !x.workOrderStatus) throw erro(404, "Ordem de trabalho não encontrada.");
  return x;
}

/** Edição da OT: datas, técnico, trabalhos, material, horas e custos. */
fleetRoutes.patch(
  "/workshop/:id",
  editarOficina,
  asyncHandler(async (req, res) => {
    const x = await otOu404(req.params.id);
    const b = req.body || {};
    const wo = W.blocoOT(x.workOrder);
    if ("dm" in b) wo.dm = dataOk(b.dm);
    if ("hm" in b) wo.hm = horaOk(b.hm);
    if ("de" in b) wo.de = dataOk(b.de);
    if ("tec" in b) wo.tec = txt(b.tec, 120);
    if ("prio" in b && W.PRIORIDADES.includes(b.prio)) wo.prio = b.prio;
    if ("trab" in b) wo.trab = limparLinhas(b.trab, ["desc", "est", "nota"]).filter((t) => t.desc);
    if ("mat" in b) wo.mat = limparLinhas(b.mat, ["desc", "q", "un", "est", "qR", "qA"]).filter((m) => m.desc).map((m) => ({ ...m, est: W.ESTADOS_MATERIAL.includes(m.est) ? m.est : "Por entregar" }));
    if ("horas" in b) wo.horas = limparLinhas(b.horas, ["tec", "d", "ini", "fim"]).filter((h) => h.tec || h.ini || h.fim);
    if ("rec" in b) wo.rec = KM.limparRececao(b.rec, wo.rec || {});
    const num = (v) => (v === "" || v === null || v === undefined ? null : Number(v) || 0);
    const data = { workOrder: wo, technician: wo.tec || null };
    if ("laborCost" in b) data.laborCost = num(b.laborCost);
    if ("partsCost" in b) data.partsCost = num(b.partsCost);
    if ("otherCost" in b) data.otherCost = num(b.otherCost);
    if ("odometer" in b) data.odometer = num(b.odometer);
    if (wo.trab.length) data.description = wo.trab.map((t) => t.desc).join("\n");
    if (wo.dm) data.date = new Date(`${wo.dm}T00:00:00Z`);
    const row = await prisma.$transaction(async (tx) => {
      const r = await tx.fleetIntervention.update({ where: { id: x.id }, data });
      await atualizarConta(tx, r.vehicleId, r.odometer, r.date);
      return r;
    });
    res.json(plano(row));
  })
);

fleetRoutes.post(
  "/workshop/:id/state",
  editarOficina,
  asyncHandler(async (req, res) => {
    const x = await otOu404(req.params.id);
    const novo = String(req.body?.estado || "");
    if (novo === x.workOrderStatus) return res.json(plano(x));
    const { data, viatura } = W.mudarEstado(plano(x), novo, { hoje: hojeIso(), por: nomeDe(req) });
    ["entryDate", "exitDate"].forEach((k) => data[k] && (data[k] = new Date(`${data[k]}T00:00:00Z`)));
    const row = await prisma.$transaction(async (tx) => {
      const r = await tx.fleetIntervention.update({ where: { id: x.id }, data });
      if (viatura && r.vehicleId) {
        const v = await tx.fleetVehicle.findUnique({ where: { id: r.vehicleId }, select: { status: true, active: true } });
        if (v && v.active !== false && viatura.so(v.status)) await tx.fleetVehicle.update({ where: { id: r.vehicleId }, data: { status: viatura.status } });
      }
      if (["Concluído", "Entregue"].includes(novo)) await cumprirPlanos(tx, { ...r, status: "Concluída" });
      return r;
    });
    res.json(plano(row));
  })
);

/** Reagendar (arrastar no calendário): um pedido por aceitar passa a marcado. */
fleetRoutes.post(
  "/workshop/:id/reschedule",
  editarOficina,
  asyncHandler(async (req, res) => {
    const x = await otOu404(req.params.id);
    const dm = dataOk(req.body?.dm);
    if (!dm) throw erro(400, "Data inválida.");
    const wo = W.blocoOT(x.workOrder);
    if (wo.dm === dm) return res.json(plano(x));
    wo.dm = dm;
    wo.chat = wo.chat.concat([{ d: new Date().toISOString(), por: nomeDe(req), t: `Reagendado para ${dm}` }]);
    const row = await prisma.fleetIntervention.update({
      where: { id: x.id },
      data: { workOrder: wo, date: new Date(`${dm}T00:00:00Z`), ...(x.workOrderStatus === "Pedido" ? { workOrderStatus: "Marcado" } : {}) },
    });
    res.json(plano(row));
  })
);

// ── Plano v746 Frota fase 2: diagnóstico → cotação → validação → requisição → conciliação (protótipo v663) ──
const CO = require("../services/fleet/compraOficina");

/**
 * O pedido de pagamento da OT: o ligado na OT, senão um pedido gravado a partir da OT
 * (`typeData.otId`). Devolve { _cp (fase), _ped (pedido resumido), _aConc }.
 */
function compraDaOT(x, pedidos) {
  const wo = x.workOrder || {};
  const id = wo.comp?.rpId;
  const p = (id && pedidos.find((q) => q.id === id)) || (!id && wo.diag && pedidos.find((q) => q.otId === x.id)) || null;
  const w = p && !id ? { ...wo, comp: { rpId: p.id, rpNum: p.number, auto: true } } : wo;
  return { _cp: CO.fase(w, p), _ped: p, _aConc: CO.aConciliar(w, p) };
}

/** Os papéis do utilizador no circuito: oficina, frota e Compras (o administrador tem todos). */
async function papelOficina(req) {
  if (String(req.user?.role || "").toLowerCase() === "admin") return { oficina: true, frota: true, compras: true };
  const { checkUserPermission } = require("../services/permissionResolver");
  const pode = async (m, a) => {
    try {
      return (await checkUserPermission(req.user?.sub, req.user?.role, m, a, "GET")).allowed === "true";
    } catch {
      return false;
    }
  };
  const [oficina, frota, logistica, stock] = await Promise.all([pode("oficina", "edit"), pode("frota", "edit"), pode("logistica", "edit"), pode("stock", "manage")]);
  return { oficina, frota, compras: logistica || stock };
}

/** Os pedidos de pagamento da Frota que se podem ligar à OT: os da mesma viatura, ainda não ligados a outra OT. */
fleetRoutes.get(
  "/workshop/:id/pedidos",
  verOficina,
  asyncHandler(async (req, res) => {
    const x = await otOu404(req.params.id);
    const v = x.vehicleId ? await prisma.fleetVehicle.findUnique({ where: { id: x.vehicleId }, select: { plate: true } }) : null;
    const [pedidos, outras] = await Promise.all([pedidosFrota(), prisma.fleetIntervention.findMany({ where: { workOrderStatus: { not: null }, id: { not: x.id } }, select: { workOrder: true } })]);
    const usados = new Set(outras.map((o) => o.workOrder?.comp?.rpId).filter(Boolean));
    const m = v ? CP.norm(v.plate) : "";
    const items = pedidos.filter((p) => !p.comb && !usados.has(p.id) && (p.otId === x.id || (m && p.viaturas.includes(m)))).sort((a, b) => Number(b.otId === x.id) - Number(a.otId === x.id) || b.data.localeCompare(a.data));
    res.json({ items });
  })
);

/** Um passo do circuito de compra da OT. */
fleetRoutes.post(
  "/workshop/:id/compra",
  verOficina,
  asyncHandler(async (req, res) => {
    const x = await otOu404(req.params.id);
    const b = req.body || {};
    const acao = String(b.acao || "");
    const papel = await papelOficina(req);
    let pedido = null;
    let dados = b;
    if (acao === "ligar" || acao === "conc") {
      const pedidos = await pedidosFrota();
      const id = acao === "ligar" ? String(b.purchaseOrderId || "") : x.workOrder?.comp?.rpId || pedidos.find((q) => q.otId === x.id)?.id;
      pedido = pedidos.find((q) => q.id === id) || null;
      if (!pedido) throw erro(400, "Pedido de pagamento não encontrado (ou ainda em rascunho).");
      if (acao === "ligar") {
        const outra = await prisma.fleetIntervention.findFirst({ where: { id: { not: x.id }, workOrder: { path: ["comp", "rpId"], equals: pedido.id } }, select: { code: true } });
        if (outra) throw erro(400, `O pedido ${pedido.number} já está ligado à ${outra.code}.`);
        dados = { purchaseOrderId: pedido.id, number: pedido.number };
      }
    }
    let wo = W.blocoOT(x.workOrder);
    // gravado a partir da OT sem ligação explícita: liga antes de conciliar
    if (acao === "conc" && !wo.comp?.rpId && pedido) wo = { ...wo, comp: { rpId: pedido.id, rpNum: pedido.number, d: new Date().toISOString(), por: nomeDe(req) } };
    const R = CO.aplicar(wo, acao, dados, { por: nomeDe(req), porId: req.user.sub, papel, pedido });
    const data = { workOrder: R.wo };
    if (R.custos) Object.assign(data, R.custos);
    const row = await prisma.fleetIntervention.update({ where: { id: x.id }, data });
    res.json(plano(row));
  })
);

fleetRoutes.post(
  "/workshop/:id/messages",
  verOficina,
  asyncHandler(async (req, res) => {
    const x = await otOu404(req.params.id);
    const t = txt(req.body?.t, 1000);
    if (!t) throw erro(400, "Escreva a mensagem.");
    const wo = W.blocoOT(x.workOrder);
    wo.chat = wo.chat.concat([{ d: new Date().toISOString(), por: nomeDe(req), t }]);
    const row = await prisma.fleetIntervention.update({ where: { id: x.id }, data: { workOrder: wo } });
    res.json(plano(row));
  })
);

fleetRoutes.get(
  "/overview",
  verFrota,
  asyncHandler(async (req, res) => {
    const dados = await carregarTudo();
    const hoje = hojeIso();
    const { mes = "", grupo = "", per = "mes" } = req.query;
    res.json({ hoje, painel: F.painel(dados, hoje), gestao: F.painelGestao(dados, hoje, { mes: String(mes), grupo: String(grupo), per: String(per) }), alertas: F.alertas(dados, hoje) });
  })
);

fleetRoutes.get(
  "/costs",
  verFrota,
  asyncHandler(async (req, res) => {
    const de = String(req.query.de || "").slice(0, 10);
    const ate = String(req.query.ate || "").slice(0, 10);
    const vid = String(req.query.viatura || "");
    const dados = await carregarTudo();
    const out = { de, ate, categorias: F.LISTAS.categoriasCusto, resumo: F.custosResumo(dados, { de, ate }) };
    if (vid) {
      const v = dados.viaturas.find((x) => x.id === vid);
      if (!v) return res.status(404).json({ error: "VIATURA_NAO_ENCONTRADA" });
      out.viatura = { id: v.id, matricula: v.plate, nome: [v.brand, v.model].filter(Boolean).join(" "), ...F.custosViatura(vid, dados, { de, ate }) };
    }
    res.json(out);
  })
);

function cfgDe(req) {
  const cfg = COLECOES[req.params.colecao];
  if (!cfg) throw erro(404, "Colecção desconhecida.");
  return cfg;
}

// ─── Baremes da Frota (plano v746 Frota fase 2; protótipo v656) ───
const BF = require("../services/fleet/baremesFrota");

/** O barem calculado e o em vigor de cada viatura ativa, com o estado. */
async function baremesDaFrota() {
  const dados = await carregarTudo();
  const hoje = hojeIso();
  const de = (lista, vid, campo = "vehicleId") => (lista || []).filter((x) => x[campo] === vid);
  return dados.viaturas
    .filter((v) => v.active !== false)
    .map((v) => {
      const calc = BF.calcular(v, {
        abastecimentos: de(dados.abastecimentos, v.id),
        intervencoes: de(dados.intervencoes, v.id),
        documentos: de(dados.documentos, v.id),
        seguros: (dados.seguros || []).filter((s) => (s.vehicleIds || []).includes(v.id)),
      }, hoje);
      const vigor = (v.details && v.details.barem) || null;
      return { id: v.id, matricula: v.plate, nome: [v.brand, v.model].filter(Boolean).join(" "), tipologia: v.tipologia, estadoViatura: v.status, calc, vigor, estado: BF.estado(vigor, calc, hoje), cont: (v.details && v.details.cont) || {}, acquisitionValue: v.acquisitionValue, refConsumption: v.refConsumption };
    })
    .sort((a, b) => ({ bad: 0, warn: 1, neu: 2, good: 3 }[a.estado.c] - { bad: 0, warn: 1, neu: 2, good: 3 }[b.estado.c]) || String(a.matricula).localeCompare(String(b.matricula)));
}

fleetRoutes.get(
  "/baremes",
  verFrota,
  asyncHandler(async (_req, res) => {
    const L = await baremesDaFrota();
    const n = (k) => L.filter((x) => x.estado.k === k).length;
    res.json({ items: L, contagem: { sem: n("sem"), var: n("var"), sem6: n("sem6"), ok: n("ok") }, vida: BF.VIDA, dias: BF.DIAS });
  })
);

/** Dados contabilísticos da viatura usados no barem: valor, data de aquisição, vida útil, residual, km/dia, dias, preço do litro. */
fleetRoutes.patch(
  "/baremes/:id/dados",
  requirePermission("frota", "edit"),
  asyncHandler(async (req, res) => {
    const v = await prisma.fleetVehicle.findUnique({ where: { id: req.params.id } });
    if (!v) return res.status(404).json({ error: "NOT_FOUND" });
    const b = req.body || {};
    const num = (x, min, max) => (x === "" || x == null ? null : Math.min(max, Math.max(min, Number(x) || 0)));
    const cont = { ...((v.details && v.details.cont) || {}) };
    for (const [k, mn, mx] of [["vida", 1, 50], ["resid", 0, 100], ["kmDia", 0, 5000], ["dias", 1, 366], ["precoL", 0, 100000]]) if (b[k] !== undefined) cont[k] = num(b[k], mn, mx);
    if (b.dataAquisicao !== undefined) cont.dataAquisicao = /^\d{4}-\d{2}-\d{2}$/.test(String(b.dataAquisicao)) ? b.dataAquisicao : null;
    const data = { details: { ...(v.details || {}), cont } };
    if (b.valor !== undefined) data.acquisitionValue = b.valor === "" || b.valor == null ? null : Math.max(0, Number(b.valor) || 0);
    if (b.consumo !== undefined) data.refConsumption = b.consumo === "" || b.consumo == null ? null : Math.max(0, Number(b.consumo) || 0);
    await prisma.fleetVehicle.update({ where: { id: v.id }, data });
    res.json({ ok: true });
  })
);

/** Aprovar o barem calculado (uma viatura, ou `ids` várias). Fica no histórico da viatura. */
fleetRoutes.post(
  "/baremes/aprovar",
  requirePermission("frota", "edit"),
  asyncHandler(async (req, res) => {
    const ids = [...new Set((Array.isArray(req.body?.ids) ? req.body.ids : []).map(String))];
    if (!ids.length) return res.status(400).json({ error: "VALIDACAO", message: "Escolha as viaturas." });
    const L = (await baremesDaFrota()).filter((x) => ids.includes(x.id));
    const quem = req.user?.name || req.user?.email || "";
    let n = 0;
    for (const x of L) {
      if (!(x.calc.custo > 0)) continue;
      const v = await prisma.fleetVehicle.findUnique({ where: { id: x.id }, select: { details: true } });
      await prisma.fleetVehicle.update({ where: { id: x.id }, data: { details: { ...(v.details || {}), barem: BF.aprovar(v.details?.barem, x.calc, quem, String(req.body?.nota || "").trim() || null) } } });
      n++;
    }
    res.json({ ok: true, aprovados: n, semCusto: L.length - n });
  })
);

// ── Plano v746 Frota fase 2: abastecimentos ↔ pedidos de pagamento de combustível ──
const CP = require("../services/fleet/combustivelPagamentos");
const DOCS_FIN = require("../services/finance/documentos");

/** Os pedidos de pagamento da Frota (fora rascunhos, recusados e cancelados), resumidos; `comb` marca os de combustível. */
async function pedidosFrota() {
  const L = await prisma.purchaseOrder.findMany({
    where: { deletedAt: null, requestType: "FROTA", status: { notIn: ["RASCUNHO", "NAO_APROVADO", "CANCELADO"] } },
    select: {
      id: true, number: true, status: true, requestType: true, typeData: true, totalValue: true, supplierName: true, createdAt: true,
      items: { select: { name: true } },
      paymentPlan: { select: { installments: { where: { status: "PAGO" }, select: { paidAt: true, amount: true } } } },
      requisition: { select: { attachments: { select: { id: true, fileName: true } } } },
    },
    orderBy: { createdAt: "desc" },
    take: 3000,
  });
  return L.map((o) => {
    const meta = new Map((Array.isArray(o.typeData?.faturas) ? o.typeData.faturas : []).map((f) => [f.attId, f]));
    return {
      ...CP.resumoPedido({
        ...o,
        pagamentos: o.paymentPlan?.installments || [],
        temFatura: (o.requisition?.attachments || []).some((a) => ["Fatura", "Autofaturação"].includes(DOCS_FIN.tipoDoAnexo(a.fileName, meta.get(a.id)))),
      }),
      comb: CP.eCombustivel(o),
    };
  });
}

/** Os pedidos de pagamento de combustível (Frota), resumidos. */
const pedidosCombustivel = async () => (await pedidosFrota()).filter((p) => p.comb);

const kzFmt = (v) => Number(v || 0).toLocaleString("pt-PT", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

async function quadroCombustivel() {
  const [abastecimentos, viaturas, pedidos] = await Promise.all([
    prisma.fleetFuel.findMany({ select: { id: true, code: true, date: true, vehicleId: true, driverId: true, odometer: true, liters: true, amount: true, purchaseOrderId: true, conciliation: true } }),
    prisma.fleetVehicle.findMany({ select: { id: true, plate: true } }),
    pedidosCombustivel(),
  ]);
  return { ...CP.quadro({ abastecimentos, viaturas, pedidos }), viaturas, abastecimentos, pedidos };
}

/** «Abastecimentos por Conciliar»: o que o motorista registou, ao lado do pagamento do Financeiro. */
fleetRoutes.get(
  "/combustivel",
  verFrota,
  asyncHandler(async (_req, res) => {
    const Q = await quadroCombustivel();
    res.json({ pendentes: Q.pendentes, semRegisto: Q.semRegisto, contagem: Q.contagem });
  })
);

/** Os pedidos de combustível de uma viatura (para ligar no registo do abastecimento). */
fleetRoutes.get(
  "/combustivel/pedidos",
  verFrota,
  asyncHandler(async (req, res) => {
    const v = await prisma.fleetVehicle.findUnique({ where: { id: String(req.query.vehicleId || "") }, select: { plate: true } });
    if (!v) return res.json({ items: [] });
    const [abastecimentos, pedidos] = await Promise.all([
      prisma.fleetFuel.findMany({ where: { conciliation: { not: Prisma.DbNull } }, select: { amount: true, conciliation: true } }),
      pedidosCombustivel(),
    ]);
    const a = { date: dataOk(req.query.date) || hojeIso(), amount: Number(req.query.amount) || 0, purchaseOrderId: req.query.atual || null };
    res.json({ items: CP.candidatos(a, v.plate, pedidos, CP.usadoPorPedido(abastecimentos)) });
  })
);

fleetRoutes.post(
  "/combustivel/:id/conciliar",
  requirePermission("frota", "edit"),
  asyncHandler(async (req, res) => {
    const Q = await quadroCombustivel();
    const a = Q.pendentes.find((x) => x.id === req.params.id);
    if (!a) return res.status(400).json({ error: "VALIDACAO", message: "Este abastecimento já está conciliado (ou não existe)." });
    const c = CP.conciliar(a, String(req.body?.purchaseOrderId || ""), a.candidatos, nomeDe(req));
    if (c.excede && !req.body?.confirmar) return res.status(409).json({ error: "EXCEDE", message: `O pedido ${c.number} só tem ${kzFmt(a.candidatos.find((x) => x.id === c.purchaseOrderId).livre)} por conciliar e o abastecimento é de ${kzFmt(a.amount)}.` });
    await prisma.fleetFuel.update({ where: { id: a.id }, data: { conciliation: c, purchaseOrderId: c.purchaseOrderId } });
    res.json({ ok: true, conciliacao: c });
  })
);

fleetRoutes.post(
  "/combustivel/:id/desconciliar",
  requirePermission("frota", "edit"),
  asyncHandler(async (req, res) => {
    const a = await prisma.fleetFuel.findUnique({ where: { id: req.params.id }, select: { id: true, conciliation: true } });
    if (!a) return res.status(404).json({ error: "NOT_FOUND" });
    await prisma.fleetFuel.update({ where: { id: a.id }, data: { conciliation: Prisma.DbNull } });
    res.json({ ok: true });
  })
);

// ── Plano v746 Frota fase 2: Peças e Stock (o Armazém da Frota) ──
fleetRoutes.get(
  "/pecas",
  verFrota,
  asyncHandler(async (_req, res) => {
    const armazemId = await armazemDaFrota();
    const [armazens, stock, saidas] = await Promise.all([
      prisma.warehouse.findMany({ where: { active: true }, select: { id: true, name: true, type: true }, orderBy: { name: "asc" } }),
      armazemId
        ? prisma.warehouseStock.findMany({ where: { warehouseId: armazemId }, include: { product: { select: { id: true, sku: true, name: true, unit: true, minStock: true, category: true } } } })
        : [],
      prisma.stockMovement.findMany({ where: { reference: { startsWith: "Frota " }, type: { in: ["EXIT", "RETURN"] } }, orderBy: { createdAt: "desc" }, take: 300, include: { product: { select: { sku: true, name: true, unit: true } }, warehouse: { select: { name: true } } } }),
    ]);
    const cons = new Map();
    saidas.forEach((m) => cons.set(m.productId, (cons.get(m.productId) || 0) + (m.type === "EXIT" ? 1 : -1) * Number(m.quantity)));
    res.json({
      armazemId,
      armazens,
      stock: stock
        .map((x) => ({
          productId: x.productId, sku: x.product.sku, name: x.product.name, unit: x.product.unit, category: x.product.category,
          quantity: Number(x.quantity), avgCost: Number(x.avgCost || 0), value: Math.round(Number(x.quantity) * Number(x.avgCost || 0) * 100) / 100,
          minStock: Number(x.product.minStock || 0), consumido: Math.round((cons.get(x.productId) || 0) * 1e4) / 1e4,
          baixo: Number(x.product.minStock || 0) > 0 && Number(x.quantity) < Number(x.product.minStock),
        }))
        .sort((a, b) => Number(b.baixo) - Number(a.baixo) || String(a.name).localeCompare(String(b.name))),
      saidas: saidas.map((m) => ({ id: m.id, data: m.createdAt.toISOString().slice(0, 10), tipo: m.type, os: String(m.reference || "").replace(/^Frota /, ""), sku: m.product?.sku, produto: m.product?.name, un: m.product?.unit, quantidade: Number(m.quantity), custo: Number(m.totalValue || 0), armazem: m.warehouse?.name, notas: m.notes })),
    });
  })
);

fleetRoutes.put(
  "/pecas/config",
  requirePermission("frota", "edit"),
  asyncHandler(async (req, res) => {
    const id = String(req.body?.armazemId || "");
    const w = id ? await prisma.warehouse.findUnique({ where: { id }, select: { id: true, active: true } }) : null;
    if (!w || !w.active) return res.status(400).json({ error: "VALIDACAO", message: "Escolha um armazém ativo." });
    await prisma.companySetting.upsert({ where: { key: PF.KEY }, update: { value: { armazemId: id } }, create: { key: PF.KEY, value: { armazemId: id } } });
    res.json({ ok: true, armazemId: id });
  })
);

// ── Plano v746 Frota fase 2: Relatórios (V14) e Histórico por Viatura (V3B) ──
const RF = require("../services/fleet/relatoriosFrota");
const periodoDe = (q, padraoDe) => {
  const ate = dataOk(q.ate) || hojeIso();
  const de = dataOk(q.de) || padraoDe(ate);
  return de > ate ? { de: ate, ate: de } : { de, ate };
};

fleetRoutes.get(
  "/relatorios",
  verFrota,
  asyncHandler(async (req, res) => {
    const { de, ate } = periodoDe(req.query, (a) => `${a.slice(0, 7)}-01`);
    const grupo = ["v", "c", "o"].includes(req.query.grupo) ? req.query.grupo : "v";
    const [dados, obras] = await Promise.all([carregarTudo(), prisma.project.findMany({ select: { id: true, code: true, name: true } })]);
    res.json(RF.relatorio({ ...dados, obras }, { de, ate, grupo }));
  })
);

fleetRoutes.get(
  "/historico/:id",
  verFrota,
  asyncHandler(async (req, res) => {
    const dados = await carregarTudo();
    const v = dados.viaturas.find((x) => x.id === req.params.id);
    if (!v) return res.status(404).json({ error: "NOT_FOUND" });
    const de = dataOk(req.query.de);
    const ate = dataOk(req.query.ate);
    // os pedidos de pagamento de Frota desta viatura (informativos)
    const ped = await prisma.purchaseOrder.findMany({
      where: { deletedAt: null, requestType: "FROTA", status: { notIn: ["RASCUNHO", "NAO_APROVADO", "CANCELADO"] } },
      select: { number: true, status: true, description: true, supplierName: true, totalValue: true, typeData: true, createdAt: true },
      orderBy: { createdAt: "desc" },
      take: 3000,
    });
    const m = CP.norm(v.plate);
    const pagamentos = ped
      .filter((o) => CP.viaturasDoPedido(o).includes(m))
      .map((o) => ({ number: o.number, data: o.createdAt.toISOString().slice(0, 10), descricao: [o.typeData?.natureza, o.description].filter(Boolean).join(" · "), fornecedor: o.supplierName, valor: Number(o.totalValue || 0), estado: o.status }));
    res.json({ viatura: { id: v.id, plate: v.plate, code: v.code, brand: v.brand, model: v.model, kind: v.kind, odometer: v.odometer, unit: v.unit, status: v.status }, periodo: { de, ate }, ...RF.historico(v, dados, { de, ate, pagamentos }) });
  })
);

const permPara = (acao) => (req, res, next) => (COLECOES[req.params.colecao] ? requirePermission("frota", acao)(req, res, next) : res.status(404).json({ error: "NOT_FOUND" }));

fleetRoutes.get(
  "/:colecao",
  permPara("view"),
  asyncHandler(async (req, res) => {
    const cfg = cfgDe(req);
    const rows = await prisma[cfg.model].findMany({ orderBy: cfg.ordem });
    res.json({ items: plano(rows) });
  })
);

fleetRoutes.post(
  "/:colecao",
  permPara("create"),
  asyncHandler(async (req, res) => {
    const col = req.params.colecao;
    const cfg = cfgDe(req);
    const data = await preparar(col, lerCorpo(cfg, req.body, { criar: true }));
    if (cfg.prefixo) data.code = await proximoCodigo(cfg);
    if (col !== "drivers") data.createdById = req.user.sub;
    const row = await prisma.$transaction(async (tx) => {
      const r = await tx[cfg.model].create({ data });
      await depois(tx, col, r, { por: nomeDe(req), userId: req.user.sub });
      return r;
    });
    res.status(201).json(plano(row));
  })
);

fleetRoutes.patch(
  "/:colecao/:id",
  permPara("edit"),
  asyncHandler(async (req, res) => {
    const col = req.params.colecao;
    const cfg = cfgDe(req);
    const atual = await prisma[cfg.model].findUnique({ where: { id: req.params.id } });
    if (!atual) return res.status(404).json({ error: "NOT_FOUND" });
    const data = await preparar(col, lerCorpo(cfg, req.body, { criar: false }), { atual });
    const row = await prisma.$transaction(async (tx) => {
      const r = await tx[cfg.model].update({ where: { id: atual.id }, data });
      await depois(tx, col, r, { atual, por: nomeDe(req), userId: req.user.sub });
      return r;
    });
    res.json(plano(row));
  })
);

fleetRoutes.delete(
  "/:colecao/:id",
  permPara("delete"),
  asyncHandler(async (req, res) => {
    const cfg = cfgDe(req);
    const atual = await prisma[cfg.model].findUnique({ where: { id: req.params.id } });
    if (!atual) return res.status(404).json({ error: "NOT_FOUND" });
    if (req.params.colecao === "vehicles") {
      const [a, i, o] = await Promise.all([
        prisma.fleetFuel.count({ where: { vehicleId: atual.id } }),
        prisma.fleetIntervention.count({ where: { vehicleId: atual.id } }),
        prisma.fleetIncident.count({ where: { vehicleId: atual.id } }),
      ]);
      if (a + i + o > 0) {
        return res.status(409).json({ error: "VIATURA_COM_REGISTOS", message: "A viatura tem registos (abastecimentos, intervenções ou ocorrências). Marque-a como Vendida / Abatida em vez de a apagar." });
      }
    }
    if (req.params.colecao === "interventions") {
      // as peças que saíram do Armazém da Frota voltam ao armazém
      await prisma.$transaction(async (tx) => {
        await sincronizarPecas(tx, atual, req.user.sub, { apagar: true });
        await tx[cfg.model].delete({ where: { id: atual.id } });
      });
    } else await prisma[cfg.model].delete({ where: { id: atual.id } });
    if (req.params.colecao === "vehicles") {
      const segs = await prisma.fleetInsurance.findMany({ where: { vehicleIds: { has: atual.id } } });
      await Promise.all(segs.map((s) => prisma.fleetInsurance.update({ where: { id: s.id }, data: { vehicleIds: s.vehicleIds.filter((x) => x !== atual.id) } })));
    }
    if (["interventions", "incidents"].includes(req.params.colecao)) await sincronizarEstadoViatura(prisma, atual.vehicleId);
    res.json({ ok: true });
  })
);

// ─── Ficheiros (fotografias da viatura e do motorista, talões, digitalizações, apólices) ───

const multer = require("multer");
const path = require("path");
const { uploadToSupabase } = require("../utils/storage");

const enviar = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } });
const TIPOS_FICHEIRO = /^(image\/(jpeg|png|webp|gif|heic|heif)|application\/pdf)$/i;
const SLOTS_VIATURA = new Set(F.LISTAS.fotos.map(([k]) => k));

/**
 * POST /fleet/:colecao/:id/files  (campo `file`; `slot` opcional)
 *   viatura + slot (tq, frente…) → fotografia dessa posição
 *   motorista + slot=foto        → fotografia do motorista
 *   senão                        → junta aos anexos do registo
 */
fleetRoutes.post(
  "/:colecao/:id/files",
  permPara("edit"),
  enviar.single("file"),
  asyncHandler(async (req, res) => {
    const col = req.params.colecao;
    const cfg = cfgDe(req);
    const atual = await prisma[cfg.model].findUnique({ where: { id: req.params.id } });
    if (!atual) return res.status(404).json({ error: "NOT_FOUND" });
    if (!req.file) throw erro(400, "Escolha o ficheiro.");
    if (!TIPOS_FICHEIRO.test(req.file.mimetype || "")) throw erro(400, "Só imagens (JPG, PNG, WEBP) ou PDF.");
    const ext = (path.extname(req.file.originalname || "").toLowerCase() || (/pdf/i.test(req.file.mimetype) ? ".pdf" : ".jpg")).replace(/[^.a-z0-9]/g, "");
    const slot = String(req.body?.slot || "");
    const url = await uploadToSupabase(`frota/${col}/${atual.id}/${slot || "doc"}-${Date.now()}${ext}`, req.file.buffer, req.file.mimetype);
    let data;
    if (col === "vehicles" && SLOTS_VIATURA.has(slot)) data = { photos: { ...(atual.photos || {}), [slot]: url } };
    else if (col === "drivers" && slot === "foto") data = { photo: url };
    else {
      const nome = String(req.file.originalname || "ficheiro").slice(0, 160);
      data = { attachments: [...(Array.isArray(atual.attachments) ? atual.attachments : []), { nome, url, tipo: req.file.mimetype, d: new Date().toISOString(), por: req.user?.name || req.user?.email || "" }] };
    }
    const row = await prisma[cfg.model].update({ where: { id: atual.id }, data });
    res.json(plano(row));
  })
);

/** DELETE /fleet/:colecao/:id/files  { url } — tira o ficheiro do registo (o ficheiro fica no arquivo). */
fleetRoutes.delete(
  "/:colecao/:id/files",
  permPara("edit"),
  asyncHandler(async (req, res) => {
    const cfg = cfgDe(req);
    const atual = await prisma[cfg.model].findUnique({ where: { id: req.params.id } });
    if (!atual) return res.status(404).json({ error: "NOT_FOUND" });
    const url = String(req.body?.url || req.query.url || "");
    const data = {};
    if (Array.isArray(atual.attachments)) data.attachments = atual.attachments.filter((a) => a.url !== url);
    if (atual.photos && typeof atual.photos === "object") data.photos = Object.fromEntries(Object.entries(atual.photos).filter(([, u]) => u !== url));
    if (atual.photo === url) data.photo = null;
    const row = await prisma[cfg.model].update({ where: { id: atual.id }, data });
    res.json(plano(row));
  })
);

/** Ficha da viatura › «Registar no imobilizado» (para as viaturas gravadas antes da ligação). */
fleetRoutes.post(
  "/vehicles/:id/imobilizado",
  requirePermission("frota", "edit"),
  asyncHandler(async (req, res) => {
    const v = await prisma.fleetVehicle.findUnique({ where: { id: req.params.id } });
    if (!v) throw erro(404, "Viatura não encontrada.");
    if (IMF.deTerceiros(v)) throw erro(400, "Viatura alugada / de terceiros: não entra no imobilizado.");
    if (!(Number(v.acquisitionValue) > 0)) throw erro(400, "Indique primeiro o valor de aquisição na ficha da viatura.");
    const b = await prisma.$transaction((tx) => registarNoImobilizado(tx, v, nomeDe(req)));
    if (!b) throw erro(400, "Não foi possível registar: a classe da viatura não existe nas classes do Imobilizado.");
    res.status(201).json({ id: b.id, code: b.code });
  })
);

/** Oficina › receção da viatura: fotografias da chegada. */
fleetRoutes.post(
  "/workshop/:id/rec/foto",
  editarOficina,
  enviar.single("file"),
  asyncHandler(async (req, res) => {
    const x = await otOu404(req.params.id);
    if (!req.file) throw erro(400, "Escolha a fotografia.");
    if (!/^image\//i.test(req.file.mimetype || "")) throw erro(400, "Só imagens.");
    const ext = (path.extname(req.file.originalname || "").toLowerCase() || ".jpg").replace(/[^.a-z0-9]/g, "");
    const url = await uploadToSupabase(`frota/workshop/${x.id}/rececao-${Date.now()}${ext}`, req.file.buffer, req.file.mimetype);
    const wo = W.blocoOT(x.workOrder);
    const rec = wo.rec || KM.limparRececao({});
    rec.fotos = [...(rec.fotos || []), { url, nome: String(req.file.originalname || "foto").slice(0, 160), d: new Date().toISOString(), por: nomeDe(req) }];
    const row = await prisma.fleetIntervention.update({ where: { id: x.id }, data: { workOrder: { ...wo, rec } } });
    res.json(plano(row));
  })
);

/** Oficina › compra da OT: as Compras anexam o mapa comparativo (PDF, imagem ou folha de cálculo). */
fleetRoutes.post(
  "/workshop/:id/compra/mapa",
  verOficina,
  enviar.single("file"),
  asyncHandler(async (req, res) => {
    const x = await otOu404(req.params.id);
    if (!req.file) throw erro(400, "Escolha o ficheiro.");
    if (!TIPOS_FICHEIRO.test(req.file.mimetype || "") && !/\.(xlsx|xls)$/i.test(req.file.originalname || "")) throw erro(400, "Só PDF, imagem ou folha de cálculo.");
    const ext = (path.extname(req.file.originalname || "").toLowerCase() || ".pdf").replace(/[^.a-z0-9]/g, "");
    const url = await uploadToSupabase(`frota/workshop/${x.id}/mapa-${Date.now()}${ext}`, req.file.buffer, req.file.mimetype);
    const R = CO.aplicar(W.blocoOT(x.workOrder), "cot", { mapa: { nome: req.file.originalname || "mapa", url } }, { por: nomeDe(req), porId: req.user.sub, papel: await papelOficina(req) });
    const row = await prisma.fleetIntervention.update({ where: { id: x.id }, data: { workOrder: R.wo } });
    res.json(plano(row));
  })
);

// Erros com mensagem para o utilizador (validação, matrícula repetida…)
fleetRoutes.use((err, _req, res, next) => {
  if (err?.publicMessage) return res.status(err.status || 400).json({ error: "FLEET_ERROR", message: err.publicMessage });
  return next(err);
});

module.exports = { fleetRoutes, COLECOES };
