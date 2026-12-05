/**
 * Protótipo v734 — devolução (entrada) ligada a uma ou **várias saídas**.
 *
 * - Picam-se as saídas a que a devolução corresponde; o valor reparte-se por elas, pela
 *   ordem das datas, até ao que cada uma ainda tem por devolver (o que outras devoluções
 *   já cobriram não conta).
 * - Devolução **maior** do que as saídas: a diferença («devolvido a mais») fica registada
 *   e precisa de justificação (ex.: «Ficou no cartão de fundo de maneio»).
 * - Devolução **menor**: fica por devolver o resto (justifica-se depois com faturas).
 *
 * Só documenta a ligação (e a conciliação da entrada): não mexe nos custos.
 */

const r2 = (v) => Math.round((Number(v) || 0) * 100) / 100;
const dia = (d) => (d ? new Date(d).toISOString().slice(0, 10) : "");

/** Quanto de uma saída já foi devolvido por outras entradas (exceto `semId`). `entradas` = [{ id, refundLink }]. */
function jaDevolvido(saidaId, entradas, semId = null) {
  return r2(
    (entradas || [])
      .filter((e) => e.id !== semId && e.refundLink && Array.isArray(e.refundLink.saidas))
      .reduce((s, e) => s + e.refundLink.saidas.filter((x) => x.id === saidaId).reduce((a, x) => a + (Number(x.valor) || 0), 0), 0)
  );
}

/**
 * Reparte a devolução pelas saídas picadas. `entrada` = { id, amount }, `saidas` = [{ id, amount, movementDate }],
 * `entradas` = as outras devoluções (para o que já foi devolvido). Devolve { A: [{ id, resto, valor }], total, excesso }.
 */
function repartir(entrada, saidas, entradas = []) {
  let rem = r2(Math.abs(Number(entrada.amount) || 0));
  const A = (saidas || [])
    .slice()
    .sort((a, b) => dia(a.movementDate).localeCompare(dia(b.movementDate)))
    .map((s) => {
      const resto = Math.max(0, r2(Math.abs(Number(s.amount) || 0) - jaDevolvido(s.id, entradas, entrada.id)));
      const valor = r2(Math.min(resto, Math.max(0, rem)));
      rem = r2(rem - valor);
      return { id: s.id, resto, valor };
    });
  const totalSaidas = r2(A.reduce((s, x) => s + x.resto, 0));
  return { A, totalSaidas, excesso: r2(Math.abs(Number(entrada.amount) || 0) - totalSaidas) };
}

const erro = (message) => Object.assign(new Error(message), { status: 400 });

/**
 * Valida e monta a ligação a gravar na entrada. Lança erro com `message`.
 * `entrada` e `saidas` com { id, direction, amount, movementDate }.
 */
function ligacao(entrada, saidas, entradas, { nota = "", por = "" } = {}) {
  if (!entrada || entrada.direction !== "ENTRADA") throw erro("Só uma entrada é uma devolução.");
  if (!saidas.length) throw erro("Pique a(s) saída(s) a que esta devolução corresponde.");
  if (saidas.some((s) => s.direction !== "SAIDA")) throw erro("A devolução liga-se a saídas.");
  if (saidas.some((s) => dia(s.movementDate) > dia(entrada.movementDate))) throw erro("Uma saída escolhida é posterior à devolução.");
  const c = repartir(entrada, saidas, entradas);
  const U = c.A.filter((x) => x.valor > 0.005);
  if (!U.length) throw erro("As saídas escolhidas já estão devolvidas por inteiro.");
  if (U.length < c.A.length) throw erro("A devolução não chega a todas as saídas picadas — tire as que não correspondem.");
  if (c.excesso > 0.5 && !String(nota || "").trim()) throw erro(`Escreva a justificação da diferença de ${c.excesso.toFixed(2)}.`);
  return {
    saidas: U.map((x) => ({ id: x.id, valor: x.valor })),
    excesso: c.excesso > 0.5 ? c.excesso : 0,
    falta: c.excesso < -0.5 ? r2(-c.excesso) : 0,
    nota: c.excesso > 0.5 ? String(nota).trim() : String(nota || "").trim() || null,
    por: por || null,
    em: new Date().toISOString(),
  };
}

module.exports = { jaDevolvido, repartir, ligacao };
