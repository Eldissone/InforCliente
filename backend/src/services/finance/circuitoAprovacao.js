/**
 * O circuito de aprovação de um pedido de pagamento, com a base de dados: a matriz
 * gravada (CompanySetting «finance.matriz_aprovacao»), os utilizadores por perfil e as
 * decisões já tomadas no pedido (`typeData.apv.dec`). As regras estão em `aprovacoes.js`.
 */

const { prisma } = require("../../db");
const PT = require("../purchase/purchaseTotals");
const A = require("./aprovacoes");
const { ROLE_LABELS } = require("../../config/permissionsCatalog");

async function lerMatriz() {
  const s = await prisma.companySetting.findUnique({ where: { key: A.MATRIZ_KEY } });
  return s?.value ? A.limparMatriz({ ...A.MATRIZ_DEF, ...s.value }) : A.MATRIZ_DEF;
}

async function utilizadores() {
  return prisma.user.findMany({ where: { role: { notIn: ["cliente"] } }, select: { id: true, name: true, email: true, role: true } });
}

/** Circuito de um pedido (precisa de `items` para o total). */
function circuitoCom(order, M, U) {
  const total = PT.orderTotals(order).total;
  const steps = A.passos(M, { requestType: order.requestType, total, moeda: order.currency });
  const dec = Array.isArray(order.typeData?.apv?.dec) ? order.typeData.apv.dec : [];
  const p = A.passoAtual(steps, dec, U);
  const rot = (s) => A.rotuloPasso(s, U, ROLE_LABELS);
  return { total, steps, dec, p, labels: steps.map(rot), atual: steps[p] ? rot(steps[p]) : null, U };
}

async function circuito(order) {
  const [M, U] = await Promise.all([lerMatriz(), utilizadores()]);
  return circuitoCom(order, M, U);
}

module.exports = { lerMatriz, utilizadores, circuito, circuitoCom };
