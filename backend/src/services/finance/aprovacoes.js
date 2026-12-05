/**
 * AU1 Autorizações e AU2 Matriz de Aprovação (protótipo v383 `amx`, `amxSteps`,
 * `amxPasso`, `amxCan`) — regras sem base de dados.
 *
 * A matriz tem níveis por valor do pedido (em kwanzas; noutra moeda usa o último nível)
 * e cada nível uma sequência de passos: um perfil («um deles» ou «todos») ou uma pessoa.
 * Tipos isentos (por omissão Impostos) não passam pela matriz. Vem DESLIGADA: enquanto
 * estiver desligada, a aprovação é a de sempre (um aprovador basta).
 */

const MATRIZ_KEY = "finance.matriz_aprovacao";
const MATRIZ_DEF = {
  on: false,
  niveis: [
    { ate: 500000, steps: [{ tipo: "perfil", ref: "financeiro", modo: "um" }] },
    {
      ate: 20000000,
      steps: [
        { tipo: "perfil", ref: "financeiro", modo: "um" },
        { tipo: "perfil", ref: "supervisor", modo: "um" },
      ],
    },
    {
      ate: null,
      steps: [
        { tipo: "perfil", ref: "financeiro", modo: "um" },
        { tipo: "perfil", ref: "supervisor", modo: "todos" },
      ],
    },
  ],
  isentos: ["IMPOSTOS"],
};
const TIPOS = ["SEDE", "OBRA", "FROTA", "IMPOSTOS", "PESSOAL", "EMPRESTIMO"];

const N = (x) => Number(x) || 0;

function limparMatriz(o) {
  const niveis = (Array.isArray(o?.niveis) ? o.niveis : [])
    .map((n) => ({
      ate: n?.ate === null || n?.ate === "" || n?.ate === undefined ? null : Math.max(0, N(n.ate)),
      steps: (Array.isArray(n?.steps) ? n.steps : [])
        .filter((s) => s && String(s.ref || "").trim())
        .map((s) => ({ tipo: s.tipo === "user" ? "user" : "perfil", ref: String(s.ref).trim(), modo: s.modo === "todos" ? "todos" : "um" })),
    }))
    .filter((n) => n.steps.length);
  // por ordem crescente; o último fica sempre «acima de» (sem limite)
  niveis.sort((a, b) => (a.ate == null ? 1 : b.ate == null ? -1 : a.ate - b.ate));
  if (niveis.length) niveis[niveis.length - 1].ate = null;
  return {
    on: Boolean(o?.on),
    niveis: niveis.length ? niveis : MATRIZ_DEF.niveis,
    isentos: (Array.isArray(o?.isentos) ? o.isentos : []).filter((t) => TIPOS.includes(t)),
  };
}

/** O nível do pedido: o primeiro cujo limite cobre o valor (outra moeda → o último). */
function nivel(M, total, moeda = "AOA") {
  const L = M.niveis || [];
  if (String(moeda || "AOA").toUpperCase() !== "AOA") return L.length - 1;
  for (let i = 0; i < L.length; i++) if (L[i].ate == null || N(total) <= N(L[i].ate)) return i;
  return L.length - 1;
}

/** Os passos do pedido (vazio = sem circuito: matriz desligada ou tipo isento). */
function passos(M, { requestType, total, moeda }) {
  if (!M?.on) return [];
  if ((M.isentos || []).includes(requestType)) return [];
  return M.niveis?.[nivel(M, total, moeda)]?.steps || [];
}

/** Quem pode decidir num passo. `utilizadores`: [{ id, role }]. */
function quemDecide(step, utilizadores) {
  if (!step) return [];
  if (step.tipo === "user") return utilizadores.filter((u) => u.id === step.ref);
  return utilizadores.filter((u) => String(u.role || "").toLowerCase() === step.ref);
}

/** O passo atual: o primeiro que ainda não está cumprido. `dec`: [{ passo, porId, dec }]. */
function passoAtual(steps, dec, utilizadores) {
  for (let i = 0; i < steps.length; i++) {
    const ok = (dec || []).filter((d) => d.passo === i && d.dec === "APROVADO");
    if (!ok.length) return i;
    // a decisão do administrador fecha o passo (mesmo num passo «todos»)
    if (ok.some((d) => d.admin)) continue;
    if (steps[i].tipo === "perfil" && steps[i].modo === "todos") {
      const ids = quemDecide(steps[i], utilizadores).map((u) => u.id);
      const feitos = new Set(ok.map((d) => d.porId));
      if (!ids.every((x) => feitos.has(x))) return i;
    }
  }
  return steps.length;
}

/** Pode este utilizador decidir agora? O administrador pode sempre (conta no passo atual). */
function podeDecidir(steps, dec, utilizador, utilizadores) {
  if (!utilizador) return false;
  if (String(utilizador.role || "").toLowerCase() === "admin") return true;
  const p = passoAtual(steps, dec, utilizadores);
  const st = steps[p];
  if (!st) return false;
  if ((dec || []).some((d) => d.passo === p && d.porId === utilizador.id)) return false;
  return quemDecide(st, utilizadores).some((u) => u.id === utilizador.id);
}

function rotuloPasso(step, utilizadores, rotulos = {}) {
  if (!step) return "";
  if (step.tipo === "user") return utilizadores.find((u) => u.id === step.ref)?.name || "Pessoa";
  const r = rotulos[step.ref] || step.ref;
  return step.modo === "todos" ? `${r} (todos)` : r;
}

module.exports = { MATRIZ_KEY, MATRIZ_DEF, TIPOS, limparMatriz, nivel, passos, quemDecide, passoAtual, podeDecidir, rotuloPasso };
