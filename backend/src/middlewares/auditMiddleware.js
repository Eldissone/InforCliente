const { createLog } = require("../services/logService");

const auditMiddleware = (moduleName) => {
  return async (req, res, next) => {
    // Registar modificações, logins/logouts explícitos e acessos a dados (GET)
    const isModifying = ["POST", "PUT", "PATCH", "DELETE"].includes(req.method);
    const isLogin = req.path.includes("login") || req.path.includes("logout");
    const isGet = req.method === "GET";
    
    // Ignorar endpoints internos ou de alta frequência para evitar spam
    const excludedGets = ["/health", "/logs", "/uploads", "/permissions/me", "/backups/jobs"];
    const isExcludedGet = isGet && excludedGets.some(route => req.path.startsWith(route));
    
    if (!isModifying && !isLogin && (!isGet || isExcludedGet)) {
      return next();
    }

    const originalSend = res.send;
    
    res.send = function (body) {
      res.send = originalSend;
      
      // Operação assíncrona para não bloquear a resposta original
      setImmediate(() => {
        try {
          const status = res.statusCode >= 200 && res.statusCode < 400 ? "SUCCESS" : "ERROR";
          let action = req.method;
          
          if (isLogin) {
            action = req.path.includes("logout") ? "LOGOUT" : "LOGIN";
          } else {
            switch (req.method) {
              case "POST": action = "CREATE"; break;
              case "PUT":
              case "PATCH": action = "UPDATE"; break;
              case "DELETE": action = "DELETE"; break;
              case "GET": action = "ACCESS"; break;
            }
          }

          const sensitiveKeys = new Set([
            "password",
            "newpassword",
            "passphrase",
            "passphraseconfirm",
            "secretaccesskey",
            "privatekey",
            "sftppassword",
            // RH (salário e conta do funcionário) — nunca em claro no registo de auditoria
            "salarylevel",
            "hourlycost",
            "salaryiban",
            "salarybankname",
            "salaryexchangerate",
          ]);
          const redactBody = (value, depth = 0) => {
            if (!value || typeof value !== "object" || depth > 6) return value;
            if (Array.isArray(value)) return value.map((item) => redactBody(item, depth + 1));
            const copy = {};
            for (const [key, item] of Object.entries(value)) {
              copy[key] = sensitiveKeys.has(String(key).toLowerCase()) ? "[redacted]" : redactBody(item, depth + 1);
            }
            return copy;
          };

          let safeBody = undefined;
          if (action !== "LOGIN" && req.body && typeof req.body === "object") {
              safeBody = redactBody(req.body);
          }

          const extractedModule = req.baseUrl ? req.baseUrl.split('/')[1]?.toUpperCase() : null;
          
          const forwarded = req.headers['x-forwarded-for'];
          const realIp = req.headers['x-real-ip'];
          const cfIp = req.headers['cf-connecting-ip']; // Muito usado se tiver Cloudflare
          const clusterIp = req.headers['x-cluster-client-ip'];
          
          const clientIp = cfIp || clusterIp || (forwarded ? forwarded.split(',')[0].trim() : null) || realIp || req.ip || req.socket?.remoteAddress || "Desconhecido";
          
          const logData = {
            userId: req.user?.sub || req.user?.id || null,
            userName: req.user?.name || null,
            userEmail: req.user?.email || req.body?.email || null,
            action,
            module: moduleName || extractedModule || "GENERAL",
            status,
            ipAddress: clientIp,
            userAgent: req.headers['user-agent'],
            details: {
              path: req.originalUrl,
              method: req.method,
              statusCode: res.statusCode,
              body: safeBody 
            }
          };

          createLog(logData);
        } catch (e) {
          console.error("Audit Middleware Error:", e);
        }
      });
      
      return res.send(body);
    };

    next();
  };
};

module.exports = { auditMiddleware };
