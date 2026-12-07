/**
 * Plano v746 Frota fase 2 (protótipo V14 «Relatórios» e V3B «Histórico por Viatura»).
 *
 *  - Relatório: os custos do período comparados com o período anterior de igual duração, o
 *    acumulado do ano e o custo por km — por viatura, por categoria ou por obra; o combustível
 *    por motorista e as ocorrências por tipo.
 *  - Histórico: todo o percurso de uma viatura num só ecrã — abastecimentos (com o consumo),
 *    manutenções, componentes substituídos, ocorrências, pneus montados e removidos, documentos,
 *    seguros e os pagamentos do Centro de Pagamentos (estes só informativos: o custo já está nos
 *    registos da frota).
 */

const F = require("./fleetCore");

const n = (v) => (v === null || v === undefined || v === "" ? 0 : Number(v) || 0);
const iso = (d) => (d ? (d instanceof Date ? d.toISOString() : String(d)).slice(0, 10) : "");
const r2 = (v) => Math.round(n(v) * 100) / 100;
const entre = (d, de, ate) => (!de || d >= de) && (!ate || d <= ate);
const addDias = (d, k) => {
  const x = new Date(`${d}T00:00:00Z`);
  x.setUTCDate(x.getUTCDate() + k);
  return x.toISOString().slice(0, 10);
};

/** Km (ou horas) percorridos no período: a maior leitura menos a menor (abastecimentos e intervenções). */
function kmPeriodo(vid, dados, de, ate) {
  const L = [...(dados.abastecimentos || []), ...(dados.intervencoes || [])].filter((x) => x.vehicleId === vid && x.odometer !== null && x.odometer !== undefined && x.odometer !== "" && entre(iso(x.date), de, ate)).map((x) => n(x.odometer));
  return L.length > 1 ? Math.max(...L) - Math.min(...L) : 0;
}

/**
 * O relatório do período. `grupo`: v (viatura) · c (categoria) · o (obra).
 */
function relatorio(dados, { de, ate, grupo = "v" }) {
  const dd = Math.max(1, Math.round((new Date(`${ate}T00:00:00Z`) - new Date(`${de}T00:00:00Z`)) / 864e5) + 1);
  const pde = addDias(de, -dd);
  const pate = addDias(de, -1);
  const y0 = `${de.slice(0, 4)}-01-01`;
  const L = F.linhasDeCusto(dados);
  const vById = new Map((dados.viaturas || []).map((v) => [v.id, v]));
  const obras = new Map((dados.obras || []).map((o) => [o.id, [o.code, o.name].filter(Boolean).join(" · ")]));
  const chave = (x) => (grupo === "c" ? x.cat : grupo === "o" ? obras.get(vById.get(x.vid)?.projectId) || "Sem obra" : x.vid);
  const P = L.filter((x) => entre(x.d, de, ate));
  const Pp = L.filter((x) => entre(x.d, pde, pate));
  const Y = L.filter((x) => entre(x.d, y0, ate));
  const soma = (A, k) => r2(A.filter((x) => chave(x) === k).reduce((s, x) => s + x.v, 0));
  const K = [...new Set([...P, ...Pp].map(chave))];
  const linhas = K.map((k) => {
    const a = soma(P, k);
    const b = soma(Pp, k);
    const km = grupo === "v" ? kmPeriodo(k, dados, de, ate) : 0;
    const v = grupo === "v" ? vById.get(k) : null;
    return {
      k,
      rotulo: v ? [v.plate, [v.brand, v.model].filter(Boolean).join(" ")].filter(Boolean).join(" · ") : k,
      atual: a,
      anterior: b,
      dif: r2(a - b),
      variacao: b ? Math.round(((a - b) / b) * 1000) / 10 : null,
      ano: soma(Y, k),
      km,
      custoKm: km > 0 && a ? r2(a / km) : null,
      tendencia: a - b > 0.5 ? "sobe" : a - b < -0.5 ? "desce" : "igual",
    };
  }).sort((x, y) => y.atual - x.atual);

  const mot = new Map((dados.motoristas || []).map((m) => [m.id, m.name]));
  const porMot = {};
  (dados.abastecimentos || []).filter((a) => entre(iso(a.date), de, ate)).forEach((a) => {
    const m = mot.get(a.driverId) || "Sem motorista";
    const o = (porMot[m] = porMot[m] || { motorista: m, n: 0, litros: 0, valor: 0 });
    o.n++;
    o.litros = r2(o.litros + n(a.liters));
    o.valor = r2(o.valor + n(a.amount));
  });
  const porTipo = {};
  (dados.ocorrencias || []).filter((o) => entre(iso(o.date), de, ate)).forEach((o) => {
    const t = (porTipo[o.type || "Outra"] = porTipo[o.type || "Outra"] || { tipo: o.type || "Outra", total: 0, abertas: 0, custo: 0 });
    t.total++;
    if (!F.OCORRENCIA_FECHADA.includes(o.status)) t.abertas++;
    t.custo = r2(t.custo + n(o.cost));
  });
  const T = r2(P.reduce((s, x) => s + x.v, 0));
  const Tp = r2(Pp.reduce((s, x) => s + x.v, 0));
  return {
    periodo: { de, ate },
    anterior: { de: pde, ate: pate },
    ano: { de: y0, ate },
    total: T,
    totalAnterior: Tp,
    dif: r2(T - Tp),
    variacao: Tp ? Math.round(((T - Tp) / Tp) * 1000) / 10 : null,
    totalAno: r2(Y.reduce((s, x) => s + x.v, 0)),
    linhas,
    porMotorista: Object.values(porMot).sort((a, b) => b.valor - a.valor),
    porTipo: Object.values(porTipo).sort((a, b) => b.total - a.total),
  };
}

/**
 * O histórico de uma viatura. `pagamentos` = pedidos de Frota desta viatura já resumidos
 * ({ number, data, descricao, fornecedor, valor }).
 */
function historico(v, dados, { de = "", ate = "", pagamentos = [] } = {}) {
  const E = [];
  const add = (d, t, titulo, desc, km, valor, abre = null) => E.push({ d: iso(d), t, titulo, desc, km: km === "" || km === undefined ? null : km, valor: r2(valor), abre });
  const mot = new Map((dados.motoristas || []).map((m) => [m.id, m.name]));
  const C = F.calcularAbastecimentos((dados.abastecimentos || []).filter((a) => a.vehicleId === v.id), [v]);
  (dados.abastecimentos || []).filter((a) => a.vehicleId === v.id).forEach((a) => {
    const c = C.get(a.id) || {};
    add(a.date, "fab", "Abastecimento", [`${r2(a.liters)} L`, a.fuelType, a.station, mot.get(a.driverId), c.cons ? `${c.cons.toFixed(1)} L/100 km` : ""].filter(Boolean).join(" · "), a.odometer, a.amount, ["frab", a.id]);
  });
  (dados.intervencoes || []).filter((i) => i.vehicleId === v.id).forEach((i) => {
    add(i.date, "fint", i.type || "Manutenção", [i.code, i.system, i.description, i.workshop, i.status && i.status !== "Concluída" ? i.status : ""].filter(Boolean).join(" · "), i.odometer, F.totalIntervencao(i), ["frint", i.id]);
    (Array.isArray(i.parts) ? i.parts : []).filter((l) => l.desc || l.cod).forEach((l) => add(i.date, "comp", "Componente substituído", [l.desc || l.cod, n(l.qtd) ? `${n(l.qtd)} un.` : "", i.system, `OS ${i.code}`].filter(Boolean).join(" · "), i.odometer, 0, ["frint", i.id]));
  });
  (dados.ocorrencias || []).filter((o) => o.vehicleId === v.id).forEach((o) => add(o.date, "focr", o.type || "Ocorrência", [o.code, o.severity, o.status, o.description, mot.get(o.driverId)].filter(Boolean).join(" · "), null, o.cost, ["frocr", o.id]));
  (dados.pneus || []).filter((p) => p.vehicleId === v.id).forEach((p) => {
    add(p.installDate, "fpneu", "Pneu montado", [p.position || p.pos, p.brand, p.size, p.mountReason, p.code].filter(Boolean).join(" · "), p.installOdometer, p.cost, ["frpn", p.id]);
    if (p.status === "Removido") add(p.removalDate || p.installDate, "fpneu", "Pneu removido", [p.position || p.pos, p.brand, p.removalReason, p.replacedBy ? `substituído por ${p.replacedBy}` : ""].filter(Boolean).join(" · "), p.removalOdometer, 0, ["frpn", p.id]);
  });
  (dados.documentos || []).filter((d) => d.vehicleId === v.id).forEach((d) => add(d.issueDate || d.expiryDate, "doc", d.type || "Documento", [d.number, d.entity, d.expiryDate ? `válido até ${iso(d.expiryDate)}` : ""].filter(Boolean).join(" · "), null, d.cost, ["frdoc", d.id]));
  (dados.seguros || []).filter((s) => (s.vehicleIds || []).includes(v.id)).forEach((s) => add(s.startDate, "doc", "Seguro (apólice)", [s.insurer, s.policyNumber, `${iso(s.startDate)} – ${iso(s.endDate)}`, (s.coverages || []).join(", ")].filter(Boolean).join(" · "), null, 0, ["frseg", s.id]));
  (pagamentos || []).forEach((p) => add(p.data, "gas", "Pagamento (Centro de Pagamentos)", [p.number, p.descricao, p.fornecedor].filter(Boolean).join(" · "), null, p.valor, null));

  const eventos = E.filter((e) => entre(e.d, de, ate)).sort((a, b) => b.d.localeCompare(a.d) || n(b.km) - n(a.km));
  const cv = F.custosViatura(v.id, dados, { de, ate });
  const cons = [...C.values()].filter((c) => c && c.cons > 0);
  const lt = (dados.abastecimentos || []).filter((a) => a.vehicleId === v.id && entre(iso(a.date), de, ate)).reduce((s, a) => s + n(a.liters), 0);
  const conta = (t) => eventos.filter((e) => e.t === t).length;
  const km = kmPeriodo(v.id, dados, de, ate);
  return {
    eventos,
    contagem: Object.fromEntries(["gas", "fab", "fint", "comp", "focr", "fpneu", "doc"].map((t) => [t, conta(t)])),
    total: r2(cv.total),
    porCategoria: cv.porCategoria.filter((c) => c.valor).map((c) => ({ ...c, valor: r2(c.valor), pct: cv.total ? Math.round((c.valor / cv.total) * 1000) / 10 : 0 })),
    km,
    custoKm: km > 0 ? r2(cv.total / km) : null,
    litros: r2(lt),
    consumoMedio: cons.length ? Math.round((cons.reduce((s, c) => s + c.cons, 0) / cons.length) * 10) / 10 : null,
    pneusMontados: (dados.pneus || []).filter((p) => p.vehicleId === v.id && p.status !== "Removido").length,
  };
}

module.exports = { kmPeriodo, relatorio, historico, addDias };
