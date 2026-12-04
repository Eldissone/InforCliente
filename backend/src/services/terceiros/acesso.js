/**
 * Terceiros num só formulário (protótipo `FXDRAW.terc`) — regras de acesso.
 *
 *  - Permissões por tipo de terceiro: Cliente pede `clientes:create` (editar:
 *    `clientes:edit`); Fornecedor, Empresa do grupo e Sócio pedem
 *    `fornecedores:create` ou `fornecedores:manage` (editar: `fornecedores:edit`
 *    ou `manage`). O Administrador pode tudo.
 *  - As rotas antigas de criação (fora da ficha Novo Terceiro) ficam fechadas
 *    para todos menos o Administrador (manutenção, importações), com uma
 *    resposta 410 que diz onde se faz agora.
 */

const { checkUserPermission } = require("../permissionResolver");

const NOME_TIPO = { CLIENTE: "Cliente", FORNECEDOR: "Fornecedor", GRUPO: "Empresa do grupo", SOCIO: "Sócio" };

const eAdmin = (req) => String(req.user?.role || "").toLowerCase() === "admin";

async function pode(req, modulo, acao) {
  if (eAdmin(req)) return true;
  try {
    const { allowed } = await checkUserPermission(req.user?.sub, req.user?.role, modulo, acao, "POST");
    return allowed === "true";
  } catch {
    return false;
  }
}

/** Ações que dão direito a cada tipo (basta uma). */
function acoesDoTipo(tipo, editar) {
  if (tipo === "CLIENTE") return editar ? [["clientes", "create"], ["clientes", "edit"]] : [["clientes", "create"]];
  return editar
    ? [["fornecedores", "create"], ["fornecedores", "manage"], ["fornecedores", "edit"]]
    : [["fornecedores", "create"], ["fornecedores", "manage"]];
}

/** Devolve os tipos (nomes) para os quais o utilizador NÃO tem permissão. */
async function tiposSemPermissao(req, roles, { editar = false } = {}) {
  const falta = [];
  for (const tipo of [...new Set(roles || [])]) {
    let ok = false;
    for (const [m, a] of acoesDoTipo(tipo, editar)) {
      if (await pode(req, m, a)) {
        ok = true;
        break;
      }
    }
    if (!ok) falta.push(NOME_TIPO[tipo] || tipo);
  }
  return falta;
}

/** Guarda de rota: deixa passar quem pode criar (ou editar) pelo menos um tipo de terceiro. */
function exigirAlgumTipo({ editar = false } = {}) {
  return async (req, res, next) => {
    if (!req.user?.sub) return res.status(401).json({ error: "UNAUTHORIZED" });
    const falta = await tiposSemPermissao(req, Object.keys(NOME_TIPO), { editar });
    if (falta.length < Object.keys(NOME_TIPO).length) return next();
    return res.status(403).json({ error: "FORBIDDEN_BY_PERMISSION", errors: ["Sem permissão para registar terceiros."] });
  };
}

/** Rota antiga de criação: só o Administrador; os outros são enviados para a ficha Novo Terceiro. */
function rotaAntigaDeCriacao(onde = "Registos › Terceiros › Novo Terceiro") {
  return (req, res, next) => {
    if (eAdmin(req)) {
      res.set("Deprecation", "true");
      res.set("Link", '</registos/terceiros>; rel="successor-version"');
      return next();
    }
    return res.status(410).json({
      error: "USE_NOVO_TERCEIRO",
      errors: [`Clientes e fornecedores registam-se na ficha única de terceiros (${onde}).`],
    });
  };
}

module.exports = { NOME_TIPO, tiposSemPermissao, exigirAlgumTipo, rotaAntigaDeCriacao, __test: { acoesDoTipo } };
