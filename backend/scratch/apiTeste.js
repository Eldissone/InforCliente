/**
 * API de teste para os fluxos do Financeiro: a mesma app (src/server.js), mas
 *  - ligada à base de teste (scratch/.teste-db-url, criada por baseTeste.js criar);
 *  - na porta 4100;
 *  - sem tarefas automáticas (cópias de segurança, resumos e alertas de IA,
 *    aviso de pagamentos) e sem envio de e-mails — tudo substituído por nada.
 *
 *   node scratch/apiTeste.js
 */
const fs = require("fs");
const path = require("path");
const Module = require("module");

const url = fs.readFileSync(path.join(__dirname, ".teste-db-url"), "utf8").trim();
if (!/inforcliente_teste_fin/.test(url)) throw new Error("A ligação não é a da base de teste — paro aqui.");
process.env.DATABASE_URL = url;
process.env.PORT = "4100";

const src = path.join(__dirname, "..", "src");
const nada = async () => {};
const falsos = {
  [path.join(src, "services/backup/service.js")]: { startBackupScheduler: () => {} },
  [path.join(src, "services/ai/digests/service.js")]: { startDigestScheduler: () => {} },
  [path.join(src, "services/ai/alerts/service.js")]: { startAlertScheduler: () => {} },
  [path.join(src, "services/paymentNotificationService.js")]: new Proxy({ scanDueAndOverduePayments: nada }, { get: (o, k) => o[k] || nada }),
};
// nodemailer: nunca envia nada
const nodemailerFalso = { createTransport: () => ({ sendMail: async () => ({ messageId: "teste" }), verify: async () => true }) };

const carregar = Module._load;
Module._load = function (pedido, pai, ...resto) {
  if (pedido === "nodemailer") return nodemailerFalso;
  try {
    const f = Module._resolveFilename(pedido, pai, ...resto);
    if (falsos[f]) return falsos[f];
  } catch {
    /* segue o caminho normal */
  }
  return carregar.call(this, pedido, pai, ...resto);
};

require(path.join(src, "server.js"));
