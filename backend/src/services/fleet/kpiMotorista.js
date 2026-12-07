/**
 * Plano v746 Frota fase 2 (protótipo v656 «Receção na Oficina» e «KPI do Motorista»).
 *
 *  - Receção da viatura na oficina (na OT, `workOrder.rec`): data, km, combustível, o motorista
 *    que a entregou, a higienização interior e exterior (1–5), a lista de verificação (OK, Falta,
 *    Danificado, N/A), o que se encontrou e o que faltava, e fotografias.
 *  - KPI de Conservação do motorista (0–100): parte de 100; a higiene média soma ou tira
 *    ((média − 3,5) × 12); tiram-se 15 por acidente, 10 por multa, 8 por uso indevido / danos,
 *    5 por consumo fora do normal e 2 por cada falta ou dano na receção.
 *    ≥ 80 «Conserva bem» · ≥ 60 «Atenção» · abaixo «Não conserva»; sem registos, sem KPI.
 */

const CHECKLIST = [
  ["pneus", "Pneus (estado / pressão)"],
  ["supl", "Pneu suplente"],
  ["luzes", "Luzes e piscas"],
  ["vidros", "Vidros e espelhos"],
  ["carro", "Carroçaria"],
  ["bancos", "Bancos e estofos"],
  ["tapetes", "Tapetes"],
  ["docs", "Documentos a bordo"],
  ["kit", "Kit de segurança (triângulo, colete, extintor)"],
  ["macaco", "Macaco e chave de rodas"],
  ["radio", "Rádio / acessórios"],
  ["carga", "Caixa de carga"],
];
const ESTADOS_CHK = ["", "OK", "Falta", "Danificado", "N/A"];
const NOTAS = [["5", "5 — Muito limpo"], ["4", "4 — Limpo"], ["3", "3 — Aceitável"], ["2", "2 — Sujo"], ["1", "1 — Muito sujo / descuidado"]];
const COMBUSTIVEL = ["Reserva", "¼", "½", "¾", "Cheio"];

const N = (v) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};
const txt = (v, max = 500) => String(v ?? "").trim().slice(0, max);
const iso = (d) => (d ? (d instanceof Date ? d.toISOString() : String(d)).slice(0, 10) : "");

/** Limpa o bloco da receção vindo do ecrã. */
function limparRececao(r, atual = {}) {
  const x = r && typeof r === "object" ? r : {};
  const nota = (v) => (["1", "2", "3", "4", "5"].includes(String(v)) ? String(v) : "");
  const chk = {};
  CHECKLIST.forEach(([k]) => {
    const v = x.chk?.[k];
    if (v && ESTADOS_CHK.includes(v)) chk[k] = v;
  });
  return {
    d: txt(x.d, 16),
    km: x.km === "" || x.km == null ? "" : String(N(x.km)),
    comb: COMBUSTIVEL.includes(x.comb) ? x.comb : "",
    motId: txt(x.motId, 60),
    hInt: nota(x.hInt),
    hExt: nota(x.hExt),
    chk,
    enc: txt(x.enc, 1000),
    falta: txt(x.falta, 1000),
    fotos: Array.isArray(atual.fotos) ? atual.fotos : [],
  };
}

const RE_ACIDENTE = /acidente|colis|sinistro/i;
const RE_MULTA = /multa|infra[cç]|excesso|velocid/i;
const RE_USO = /uso indevido|dano|vandal/i;

/**
 * O KPI de um motorista. `dados` = { intervencoes, ocorrencias, abastecimentos }; `consumo` =
 * Map(id do abastecimento → { an: [[tom, texto]] }) do `calcularAbastecimentos`.
 */
function kpi(mid, { intervencoes = [], ocorrencias = [], abastecimentos = [] }, consumo = new Map()) {
  const I = intervencoes.filter((x) => x.workOrder?.rec?.motId === mid && (N(x.workOrder.rec.hInt) || N(x.workOrder.rec.hExt)));
  const media = (k) => {
    const L = I.map((x) => N(x.workOrder.rec[k])).filter(Boolean);
    return L.length ? L.reduce((s, v) => s + v, 0) / L.length : 0;
  };
  const hi = media("hInt");
  const he = media("hExt");
  const O = ocorrencias.filter((o) => o.driverId === mid);
  const ac = O.filter((o) => RE_ACIDENTE.test(o.type || "")).length;
  const mu = O.filter((o) => RE_MULTA.test(o.type || "")).length;
  const uso = O.filter((o) => RE_USO.test(o.type || "")).length;
  const ca = abastecimentos.filter((a) => a.driverId === mid && (consumo.get(a.id)?.an || []).some(([, t]) => /^Consumo/.test(t))).length;
  const fal = I.reduce((s, x) => s + Object.values(x.workOrder.rec.chk || {}).filter((v) => v === "Falta" || v === "Danificado").length, 0);
  let sc = 100;
  const H = [hi, he].filter(Boolean);
  if (H.length) sc += (H.reduce((s, v) => s + v, 0) / H.length - 3.5) * 12;
  sc -= ac * 15 + mu * 10 + uso * 8 + ca * 5 + fal * 2;
  sc = Math.max(0, Math.min(100, Math.round(sc)));
  const n = I.length + O.length + ca;
  const r1 = (v) => Math.round(v * 10) / 10;
  return {
    sc: n ? sc : null,
    hi: hi ? r1(hi) : null,
    he: he ? r1(he) : null,
    ac,
    mu,
    uso,
    ca,
    fal,
    nI: I.length,
    cls: !n ? "" : sc >= 80 ? "Conserva bem" : sc >= 60 ? "Atenção" : "Não conserva",
    tom: !n ? "neu" : sc >= 80 ? "good" : sc >= 60 ? "warn" : "bad",
  };
}

/** O histórico do motorista: receções, ocorrências e os últimos 10 abastecimentos (25 no máximo). */
function historico(mid, { intervencoes = [], ocorrencias = [], abastecimentos = [] }) {
  const L = [
    ...intervencoes
      .filter((x) => x.workOrder?.rec?.motId === mid && (N(x.workOrder.rec.hInt) || N(x.workOrder.rec.hExt)))
      .map((x) => ({ d: iso(x.workOrder.rec.d || x.date), vehicleId: x.vehicleId, tipo: "Receção na oficina", det: `${x.code} · higiene ${x.workOrder.rec.hInt || "—"}/${x.workOrder.rec.hExt || "—"}${x.workOrder.rec.enc ? ` · ${x.workOrder.rec.enc}` : ""}`, abre: ["ot", x.id] })),
    ...ocorrencias.filter((o) => o.driverId === mid).map((o) => ({ d: iso(o.date), vehicleId: o.vehicleId, tipo: o.type || "Ocorrência", det: [o.code, o.description].filter(Boolean).join(" · "), abre: ["frocr", o.id] })),
    ...abastecimentos
      .filter((a) => a.driverId === mid)
      .sort((a, b) => iso(b.date).localeCompare(iso(a.date)))
      .slice(0, 10)
      .map((a) => ({ d: iso(a.date), vehicleId: a.vehicleId, tipo: "Abastecimento", det: `${N(a.liters).toLocaleString("pt-PT")} L · ${N(a.amount).toLocaleString("pt-PT", { minimumFractionDigits: 2 })}`, abre: ["frab", a.id] })),
  ];
  return L.sort((a, b) => b.d.localeCompare(a.d)).slice(0, 25);
}

module.exports = { CHECKLIST, ESTADOS_CHK, NOTAS, COMBUSTIVEL, limparRececao, kpi, historico };
