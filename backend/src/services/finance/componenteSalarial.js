/**
 * Plano v746 RH (protótipo `SAL_COMP` / `salCompDesc`): ao conciliar uma saída do banco com um
 * pedido de salários, a componente paga — Salário, Subsídio de Férias, Subsídio de Natal ou
 * Salários em Atraso. Proposta pela descrição do banco; quem concilia pode mudar.
 * Os adiantamentos não têm componente.
 */

const COMPONENTES = ["Salário", "Subsídio de Férias", "Subsídio de Natal", "Salários em Atraso"];

const norm = (v) =>
  String(v ?? "")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase();

/** A componente proposta pela descrição do movimento bancário. */
function proporComponente(desc) {
  const u = norm(desc);
  if (/ferias|sub\.?\s*fer/.test(u)) return "Subsídio de Férias";
  if (/natal|13\s*[ºo°.]?\s*mes/.test(u)) return "Subsídio de Natal";
  if (/atraso|atrasad/.test(u)) return "Salários em Atraso";
  return "Salário";
}

/** O pedido é de salários (pessoal, não adiantamento nem subcontratados)? */
function ePedidoSalario(o) {
  if (!o || o.requestType !== "PESSOAL") return false;
  const sub = norm(o.typeData?.sub);
  return !sub.includes("adiant") && !sub.includes("subcontrat");
}

/** A componente a gravar: a escolhida (se for válida), senão a proposta pela descrição. */
function componenteFinal(escolhida, desc) {
  return COMPONENTES.includes(escolhida) ? escolhida : proporComponente(desc);
}

module.exports = { COMPONENTES, proporComponente, ePedidoSalario, componenteFinal };
