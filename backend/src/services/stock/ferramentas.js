/**
 * Plano v746 (protótipo S5 «Ferramentas e Equipamentos»): cada unidade tem um local (armazém ou
 * obra), um responsável e o histórico do que lhe aconteceu.
 *
 *  - TRANSFERIR: para um armazém ou para uma obra (o armazém da obra), com o responsável.
 *  - AVARIA: fica «Avariada», com o motivo.
 *  - REPARADA: volta a «Disponível» (ou «Em uso», se estiver numa obra / com alguém).
 *  - BAIXA: abatida (fim de vida) ou perdida / roubada — sempre com o motivo; deixa de contar.
 *
 * Filtros: Em uso · Avariadas · Abatidas · Todas.
 */

const ACOES = ["TRANSFERIR", "AVARIA", "REPARADA", "BAIXA"];
const EM_USO = ["AVAILABLE", "ASSIGNED", "PENDING_RECEIPT", "PENDING_RETURN"];
const AVARIADAS = ["BROKEN", "MAINTENANCE"];
const ABATIDAS = ["RETIRED", "LOST"];
const ESTADO = { AVAILABLE: "Disponível", ASSIGNED: "Em uso", PENDING_RECEIPT: "A caminho", PENDING_RETURN: "A devolver", MAINTENANCE: "Em reparação", BROKEN: "Avariada", LOST: "Perdida / Roubada", RETIRED: "Abatida" };
const erro = (m) => Object.assign(new Error(m), { status: 400 });

/** O filtro do ecrã a que o estado pertence. */
function grupo(status) {
  if (ABATIDAS.includes(status)) return "abatidas";
  if (AVARIADAS.includes(status)) return "avariadas";
  return "uso";
}

/**
 * O que a ação muda na unidade. `item` = { status, warehouseId, projectId, responsibleName },
 * `b` = { acao, armazemId?, obraId?, armazemDaObra?, responsavel?, motivo?, tipoBaixa? }.
 * Devolve { data: {...campos}, registo: { a, t } }.
 */
function aplicar(item, b, nomes = {}) {
  const acao = String(b?.acao || "");
  if (!ACOES.includes(acao)) throw erro("Escolha a ação.");
  if (ABATIDAS.includes(item.status)) throw erro("Esta unidade já foi abatida: não se movimenta mais.");
  const motivo = String(b.motivo || "").trim();
  const resp = String(b.responsavel || "").trim() || null;
  if (acao === "TRANSFERIR") {
    if (!b.armazemId && !b.obraId) throw erro("Escolha o armazém ou a obra de destino.");
    if (b.obraId && !b.armazemDaObra) throw erro("A obra escolhida não tem armazém: crie-o em Configurar Armazéns.");
    if (AVARIADAS.includes(item.status)) throw erro("A unidade está avariada: registe a reparação antes de a transferir.");
    const destino = b.obraId ? b.armazemDaObra : b.armazemId;
    if (destino === item.warehouseId && (resp || null) === (item.responsibleName || null)) throw erro("A unidade já está neste local com este responsável.");
    return {
      data: { warehouseId: destino, projectId: b.obraId || null, responsibleName: resp, status: b.obraId || resp ? "ASSIGNED" : "AVAILABLE", assignedAt: new Date() },
      registo: { a: "Transferida", t: `${nomes.origem || "—"} → ${nomes.destino || "—"}${resp ? ` · responsável ${resp}` : ""}${motivo ? ` · ${motivo}` : ""}` },
    };
  }
  if (acao === "AVARIA") {
    if (!motivo) throw erro("Descreva a avaria.");
    if (AVARIADAS.includes(item.status)) throw erro("A unidade já está avariada.");
    return { data: { status: "BROKEN", lastStatusNote: motivo }, registo: { a: "Avaria", t: motivo } };
  }
  if (acao === "REPARADA") {
    if (!AVARIADAS.includes(item.status)) throw erro("A unidade não está avariada.");
    return { data: { status: item.projectId || item.responsibleName ? "ASSIGNED" : "AVAILABLE", lastStatusNote: motivo || "Reparada" }, registo: { a: "Reparada", t: motivo || "Volta ao serviço" } };
  }
  // BAIXA
  if (!motivo) throw erro("Diga o motivo da baixa.");
  const perdida = b.tipoBaixa === "PERDIDA";
  return {
    data: { status: perdida ? "LOST" : "RETIRED", lastStatusNote: motivo, returnedAt: new Date() },
    registo: { a: perdida ? "Baixa — perdida / roubada" : "Baixa — abatida", t: motivo },
  };
}

function juntar(hist, registo, por) {
  return [...(Array.isArray(hist) ? hist : []), { d: new Date().toISOString(), por: por || "", ...registo }].slice(-100);
}

module.exports = { ACOES, ESTADO, EM_USO, AVARIADAS, ABATIDAS, grupo, aplicar, juntar };
