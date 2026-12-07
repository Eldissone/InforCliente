/**
 * RH-4 — Seguros Obrigatórios do pessoal (protótipo R5 `V.frseg`, `srhEstado`,
 * `alertas`). Funções puras.
 */

const TIPOS = [
  ["AT", "Acidentes de Trabalho"],
  ["RC", "Responsabilidade Civil"],
  ["OUT", "Outro"],
];
/** Os que a empresa tem de ter sempre em vigor. */
const OBRIGATORIOS = ["AT", "RC"];
const tipoLbl = (k) => (TIPOS.find((t) => t[0] === k) || ["", "Seguro"])[1];

const dia = (d) => (d ? new Date(d).toISOString().slice(0, 10) : "");
const diasAte = (fim, hoje) => Math.round((new Date(`${fim}T00:00:00Z`) - new Date(`${hoje}T00:00:00Z`)) / 864e5);

/** [texto, tom]: tom good (válido) · warn (a expirar / datas por confirmar) · bad (expirado). */
function estadoSeguro(s, hoje) {
  const ini = dia(s.startDate),
    fim = dia(s.endDate);
  if (!ini || !fim || s.datesConfirmed === false) return ["Datas por confirmar", "warn"];
  if (fim < hoje) return ["Expirado", "bad"];
  if (ini > hoje) return ["Ainda não começou", "warn"];
  const d = diasAte(fim, hoje);
  if (d <= 30) return [`Expira em ${d} dia${d === 1 ? "" : "s"}`, "warn"];
  return ["Válido", "good"];
}

/** A apólice mais recente de um tipo (a que termina mais tarde). */
function atual(lista, tipo) {
  return (
    lista
      .filter((s) => s.type === tipo && s.endDate)
      .sort((a, b) => dia(b.endDate).localeCompare(dia(a.endDate)))[0] || null
  );
}

/** Avisos: obrigatório sem seguro em vigor; a terminar em ≤30 dias; datas por confirmar. */
function alertasSeguros(lista, hoje) {
  const A = [];
  OBRIGATORIOS.forEach((t) => {
    const s = atual(lista, t);
    if (!s || dia(s.endDate) < hoje) A.push({ grave: true, tipo: t, texto: `${tipoLbl(t)}: sem seguro em vigor` });
    else {
      const d = diasAte(dia(s.endDate), hoje);
      if (d <= 30) A.push({ grave: false, tipo: t, texto: `${tipoLbl(t)}: termina a ${dia(s.endDate).split("-").reverse().join("/")} (${d} dia${d === 1 ? "" : "s"}) — pedir a renovação` });
    }
  });
  lista
    .filter((s) => s.datesConfirmed === false)
    .forEach((s) => A.push({ grave: false, tipo: s.type, texto: `${tipoLbl(s.type)} ${s.insurer || ""}: confirmar as datas do período coberto`.trim() }));
  return A;
}

/** Cartões do topo: um por seguro obrigatório. */
function resumoObrigatorios(lista, hoje) {
  return OBRIGATORIOS.map((t) => {
    const s = atual(lista, t);
    const [texto, tom] = s ? estadoSeguro(s, hoje) : ["Sem seguro", "bad"];
    return { tipo: t, nome: tipoLbl(t), id: s ? s.id : null, fim: s ? dia(s.endDate) : null, seguradora: s ? s.insurer : null, estado: texto, tom };
  });
}

/** Próximo código SRH-NNN. */
function proximoCodigo(codigos) {
  const n = (codigos || []).reduce((m, c) => Math.max(m, Number(String(c).replace(/\D/g, "")) || 0), 0) + 1;
  return `SRH-${String(n).padStart(3, "0")}`;
}

module.exports = { TIPOS, OBRIGATORIOS, tipoLbl, estadoSeguro, alertasSeguros, resumoObrigatorios, proximoCodigo };
