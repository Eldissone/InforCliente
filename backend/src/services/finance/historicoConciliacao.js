/**
 * Protótipo v740 (ponto 2): histórico de conciliação de cada movimento bancário —
 * quem conciliou, desconciliou ou alterou a conciliação, quando e com quê.
 *
 * Cada registo: { d (ISO), por, a (ação), t (ligação, até 160 caracteres), v (valor) }.
 * Guardam-se os 40 mais recentes em `BankMovement.reconciliationLog`.
 */

const MAX = 40;

const ACOES = ["Conciliado", "Desconciliado", "Conciliação alterada", "Classificação alterada", "Comprovativo anexado", "Comprovativo retirado"];

function entrada({ a, t = "", v = null, por = "", d = new Date() } = {}) {
  if (!ACOES.includes(a)) throw new Error(`Ação de conciliação desconhecida: ${a}`);
  const valor = Number(v);
  return {
    d: (d instanceof Date ? d : new Date(d)).toISOString(),
    por: String(por || "").slice(0, 120),
    a,
    t: String(t || "").replace(/\s+/g, " ").trim().slice(0, 160),
    v: Number.isFinite(valor) ? Math.round(Math.abs(valor) * 100) / 100 : null,
  };
}

/** Junta um registo à lista (sem repetir o mesmo instante + ação) e corta aos 40 mais recentes. */
function juntar(lista, e) {
  const L = Array.isArray(lista) ? lista.filter((x) => x && typeof x === "object") : [];
  if (L.some((x) => x.d === e.d && x.a === e.a && x.t === e.t)) return L.slice(-MAX);
  return [...L, e].slice(-MAX);
}

/** Quem fez, a partir do pedido HTTP. */
const quem = (req) => req?.user?.name || req?.user?.email || "";

/**
 * Regista no movimento (dentro da transação, se houver). Nunca rebenta a
 * operação principal: se falhar, só avisa na consola.
 */
async function registar(db, movementId, dados) {
  if (!movementId) return;
  try {
    const m = await db.bankMovement.findUnique({ where: { id: movementId }, select: { reconciliationLog: true } });
    if (!m) return;
    await db.bankMovement.update({ where: { id: movementId }, data: { reconciliationLog: juntar(m.reconciliationLog, entrada(dados)) } });
  } catch (err) {
    console.warn("historicoConciliacao:", err?.message || err);
  }
}

module.exports = { MAX, ACOES, entrada, juntar, quem, registar };
