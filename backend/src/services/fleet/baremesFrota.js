/**
 * Plano v746 Frota fase 2 (protótipo v656 «Baremes da Frota»): o custo de cada viatura por dia
 * (ou por hora, nas máquinas e equipamentos), calculado pelos custos reais, ao lado do barem em vigor.
 *
 *   parado        = (amortização anual + seguro anual + taxas dos últimos 12 meses) ÷ dias de trabalho
 *   em movimento  = parado + manutenção dos últimos 12 meses ÷ dias + combustível por dia
 *   combustível/dia = consumo (L/100 km; L/h nas máquinas) × km (ou horas) por dia × preço do litro
 *   amortização anual = valor × (1 − residual) ÷ vida útil
 * Máquinas e equipamentos: por hora (÷ 8).
 *
 * Estado do barem: sem barem aprovado · variação > 10 % (rever) · revisão semestral em atraso (> 182 dias) · em dia.
 * Guarda-se na ficha da viatura: `details.cont` (dados contabilísticos) e `details.barem`
 * ({ custo, parado, un, d, por, hist }).
 */

const VIDA = { VIATURA: 5, TRACTOR: 6, TRAILER: 10, MAQUINA: 8, EQUIPAMENTO: 6 };
const DIAS = 264;
const N = (v) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};
const r2 = (v) => Math.round(N(v) * 100) / 100;
const dia = (d) => (d ? new Date(d).toISOString().slice(0, 10) : "");

const porHora = (v) => ["MAQUINA", "EQUIPAMENTO"].includes(String(v.tipologia || "").toUpperCase()) || /HORA/i.test(v.unit || "");

/** Anos entre duas datas (AAAA-MM-DD). */
function anos(de, ate) {
  if (!de) return 0;
  return Math.max(0, (new Date(`${ate}T00:00:00Z`) - new Date(`${String(de).slice(0, 10)}T00:00:00Z`)) / (365.25 * 86400000));
}

/** Consumo médio pelos abastecimentos de depósito cheio a depósito cheio (L/100 km; L/h se por hora). */
function consumoMedio(abast, hora) {
  const L = (abast || []).filter((a) => N(a.odometer) > 0 && N(a.liters) > 0).sort((a, b) => N(a.odometer) - N(b.odometer));
  let last = null;
  let acc = 0;
  let lt = 0;
  let km = 0;
  L.forEach((a) => {
    const cheio = a.fullTank !== false;
    if (last) {
      acc += N(a.liters);
      if (cheio) {
        const d = N(a.odometer) - N(last.odometer);
        if (d > 0 && d < 20000) {
          lt += acc;
          km += d;
        }
        acc = 0;
        last = a;
      }
    } else if (cheio) last = a;
  });
  if (!(km > 0)) return 0;
  return hora ? lt / km : (lt / km) * 100;
}

/**
 * O barem calculado de uma viatura. `v` = FleetVehicle; `d` = { abastecimentos, intervencoes, documentos,
 * seguros } (só os desta viatura); `hoje` = AAAA-MM-DD.
 */
function calcular(v, d, hoje) {
  const c = (v.details && typeof v.details === "object" && v.details.cont) || {};
  const tip = String(v.tipologia || "VIATURA").toUpperCase();
  const hora = porHora(v);
  const desde = new Date(`${hoje}T00:00:00Z`);
  desde.setUTCFullYear(desde.getUTCFullYear() - 1);
  const ini12 = desde.toISOString().slice(0, 10);
  const nos12 = (x) => dia(x) >= ini12 && dia(x) <= hoje;

  const valor = N(v.acquisitionValue);
  const vida = N(c.vida) || VIDA[tip] || 5;
  const resid = c.resid !== undefined && c.resid !== null && c.resid !== "" ? N(c.resid) : 10;
  const amA = valor ? (valor * (1 - resid / 100)) / vida : 0;
  const nAnos = anos(c.dataAquisicao, hoje);
  const amAc = Math.min(valor * (1 - resid / 100), amA * nAnos);

  const manut = (d.intervencoes || []).filter((i) => nos12(i.date)).reduce((s, i) => s + N(i.laborCost) + N(i.partsCost) + N(i.otherCost), 0);
  const taxas = (d.documentos || []).filter((x) => nos12(x.issueDate)).reduce((s, x) => s + N(x.cost), 0);
  const seguro = (d.seguros || [])
    .filter((s) => dia(s.endDate) >= hoje)
    .reduce((s, x) => s + N(x.premium) / Math.max(1, (x.vehicleIds || []).length || 1) * (x.periodicity === "MENSAL" ? 12 : x.periodicity === "TRIMESTRAL" ? 4 : x.periodicity === "SEMESTRAL" ? 2 : 1), 0);
  const dias = N(c.dias) || DIAS;
  const kmDia = N(c.kmDia) || (hora ? 8 : 100);
  const ultimo = (d.abastecimentos || []).filter((a) => N(a.pricePerLiter) > 0).sort((a, b) => dia(b.date).localeCompare(dia(a.date)))[0];
  const precoL = N(c.precoL) || N(ultimo?.pricePerLiter) || 400;
  const consumo = N(v.refConsumption) || consumoMedio(d.abastecimentos, hora);
  const combDia = hora ? consumo * kmDia * precoL : (consumo / 100) * kmDia * precoL;
  const parado = (amA + seguro + taxas) / dias;
  const mov = parado + manut / dias + combDia;
  const falta = [!valor && "valor de aquisição", !consumo && "consumo", !c.dataAquisicao && valor && "data de aquisição"].filter(Boolean);
  return {
    un: hora ? "Hora" : "Dia",
    custo: r2(hora ? mov / 8 : mov),
    parado: r2(hora ? parado / 8 : parado),
    detalhe: { valor, vida, resid, amortAnual: r2(amA), amortAcum: r2(amAc), valorLiquido: r2(valor - amAc), seguro: r2(seguro), taxas: r2(taxas), manutencao: r2(manut), dias, kmDia, precoL: r2(precoL), consumo: Math.round(consumo * 10) / 10, combDia: r2(combDia) },
    falta,
  };
}

/** O estado do barem em vigor face ao calculado. */
function estado(vigor, calc, hoje) {
  if (!vigor || !N(vigor.custo)) return { k: "sem", l: "Sem barem aprovado", c: "warn", dif: null };
  const dif = calc && N(calc.custo) ? (N(calc.custo) - N(vigor.custo)) / N(vigor.custo) : 0;
  if (Math.abs(dif) > 0.1) return { k: "var", l: `Variação de ${dif > 0 ? "+" : ""}${Math.round(dif * 100)}% — rever`, c: "bad", dif };
  const idade = vigor.d ? (new Date(`${hoje}T00:00:00Z`) - new Date(`${String(vigor.d).slice(0, 10)}T00:00:00Z`)) / 86400000 : 999;
  if (idade > 182) return { k: "sem6", l: "Revisão semestral em atraso", c: "warn", dif };
  return { k: "ok", l: "Em dia", c: "good", dif };
}

/** Aprova o calculado como barem em vigor (com histórico). Devolve o novo `details.barem`. */
function aprovar(atual, calc, por, nota) {
  const b = atual && typeof atual === "object" ? atual : {};
  const agora = new Date().toISOString();
  const t = `Barem aprovado: ${calc.custo.toFixed(2)}/${calc.un} em movimento, ${calc.parado.toFixed(2)} parado${b.custo ? ` (antes ${N(b.custo).toFixed(2)})` : ""}${nota ? ` — ${nota}` : ""}`;
  return { custo: calc.custo, parado: calc.parado, un: calc.un, d: agora, por: por || "", hist: [...(Array.isArray(b.hist) ? b.hist : []), { d: agora, por: por || "", t }].slice(-50) };
}

module.exports = { VIDA, DIAS, porHora, consumoMedio, calcular, estado, aprovar };
