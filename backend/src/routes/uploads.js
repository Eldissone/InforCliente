const express = require("express");
const { asyncHandler } = require("../utils/http");
const { authRequiredAllowQuery } = require("../middlewares/auth");
const { streamStoredFile } = require("../utils/storage");
const { prisma } = require("../db");
const { getAccessibleProjectWhere } = require("../services/scopeService");

const uploadsRoutes = express.Router();
uploadsRoutes.use(authRequiredAllowQuery);

/**
 * Ficheiros guardados em `projects/<projectId>/...` herdam o escopo da obra.
 * Sem isto, qualquer sessão autenticada que conhecesse o caminho podia ler
 * documentos de outra obra/cliente (IDOR em ficheiros estáticos).
 */
async function canReadStoredAsset(req) {
  let pathname = String(req.path || "");
  try {
    pathname = decodeURIComponent(pathname);
  } catch {
    return false;
  }

  const match = pathname.match(/^\/?projects\/([^/]+)\//);
  if (!match) return true;

  const condition = getAccessibleProjectWhere(req);
  if (!condition) return true; // staff com permissão global

  const project = await prisma.project.findFirst({
    where: { AND: [{ id: match[1] }, condition] },
    select: { id: true },
  });
  return Boolean(project);
}

uploadsRoutes.use(
  asyncHandler(async (req, res, next) => {
    if (req.method !== "GET" && req.method !== "HEAD") return next();
    if (!(await canReadStoredAsset(req))) {
      return res.status(404).json({ error: "FILE_NOT_FOUND" });
    }
    const remainder = String(req.path || "").replace(/^\/+/, "");
    await streamStoredFile(res, remainder);
  })
);

module.exports = { uploadsRoutes };
