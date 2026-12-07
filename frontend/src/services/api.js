import { getToken, logout } from "./auth.js";
import { config } from "./config.js";

const DEFAULT_BASE_URL = config.API_BASE_URL;

export function getApiBaseUrl() {
  return localStorage.getItem("InfoCliente.apiBaseUrl") || DEFAULT_BASE_URL;
}

export function setApiBaseUrl(url) {
  localStorage.setItem("InfoCliente.apiBaseUrl", url);
}

function getStorageObjectKey(path) {
  if (path == null) return null;
  const trimmed = String(path).trim();
  if (!trimmed || trimmed === "null" || trimmed === "undefined") return null;

  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const u = new URL(trimmed);
      const supabaseMatch = u.pathname.match(
        /\/storage\/v1\/object\/(?:public|sign|authenticated)\/infor-cliente\/(.+)$/i
      );
      if (supabaseMatch) return decodeURIComponent(supabaseMatch[1]);
      const uploadsMatch = u.pathname.match(/\/uploads\/(.+)$/);
      if (uploadsMatch) return decodeURIComponent(uploadsMatch[1]);
    } catch {
      return null;
    }
    return null;
  }

  let rel = trimmed.startsWith("/") ? trimmed.slice(1) : trimmed;
  if (rel.split("/").includes("..")) return null;
  if (rel.startsWith("uploads/")) rel = rel.slice("uploads/".length);
  return rel || null;
}

function encodeStorageKey(key) {
  return String(key)
    .split("/")
    .map((part) => encodeURIComponent(part))
    .join("/");
}

function withAccessToken(url) {
  const token = getToken();
  if (!token || !url) return url;
  if (/[?&](?:token|access_token)=/.test(url)) return url;
  return `${url}${url.includes("?") ? "&" : "?"}token=${encodeURIComponent(token)}`;
}

export function getAssetUrl(path) {
  if (path == null) return null;
  const trimmed = String(path).trim();
  if (!trimmed || trimmed === "null" || trimmed === "undefined") return null;

  const objectKey = getStorageObjectKey(trimmed);
  if (!objectKey) {
    if (/^https?:\/\//i.test(trimmed)) return trimmed;
    return null;
  }

  const rel = `uploads/${encodeStorageKey(objectKey)}`;
  const baseUrl = getApiBaseUrl().replace(/\/$/, "");
  if (typeof window !== "undefined") {
    const origin = window.location.origin.replace(/\/$/, "");
    if (origin === baseUrl || /localhost:5173|127\.0\.0\.1:5173/.test(origin)) {
      return withAccessToken(`/${rel}`);
    }
  }
  return withAccessToken(`${baseUrl}/${rel}`);
}

/** URL da imagem do produto (catálogo, evidência de movimento ou item). */
export function resolveProductImageUrl(productOrPath) {
  if (!productOrPath) return null;
  const raw = (
    typeof productOrPath === "string"
      ? productOrPath
      : productOrPath?.image || productOrPath?.imageUrl || productOrPath?.evidenceUrl || ""
  )
    .toString()
    .trim();
  if (!raw || raw === "null" || raw === "undefined") return null;
  return getAssetUrl(raw);
}

async function parseJsonSafe(res) {
  const text = await res.text();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return { raw: text };
  }
}

const API_ERROR_MESSAGES = {
  // Permissões (segurança do Painel Administrativo)
  UNKNOWN_PERMISSION_KEYS: "Há permissões que não existem no catálogo. Recarregue a página e tente de novo.",
  ONLY_ADMIN_CAN_EDIT_ADMIN_ROLE: "Só um administrador pode alterar as permissões do perfil Admin.",
  ONLY_ADMIN_CAN_EDIT_ADMIN_USER: "Só um administrador pode alterar as permissões de um administrador.",
  ONLY_ADMIN_CAN_GRANT_ADMIN: "Só um administrador pode dar o perfil Admin a outro utilizador.",
  CANNOT_EDIT_OWN_PERMISSIONS: "Não pode alterar as suas próprias permissões. Peça a um administrador.",
  PRICE_EXCEEDS_PREVISTO: "O preço realizado excede o previsto. Indique uma justificação de excepção para continuar.",
  COMPROVATIVO_REQUIRED: "Comprovativo de pagamento é obrigatório para liquidar.",
  FINANCEIRO_ONLY: "Liquidação apenas no Perfil Financeiro.",
  PAYMENT_NOT_FOUND: "Lançamento não encontrado.",
  NEED_PAID_LOCKED: "Item pago — alteração apenas com permissão de gestão de obras.",
  NEED_NOT_IN_ANALYSIS: "Só é possível aprovar análise de itens com estado «Em Análise».",
  PROPOSAL_REQUIRED: "Carregue a proforma de todos os fornecedores antes de continuar.",
  QUOTE_ID_REQUIRED: "Seleccione o fornecedor ao definir parcelas.",
  INSTALLMENTS_ALREADY_DEFINED: "Este fornecedor já tem parcelas definidas.",
  INSTALLMENT_TOTAL_MISMATCH: "A soma das parcelas deve corresponder ao total do fornecedor.",
  INSUFFICIENT_STOCK: "Stock insuficiente no armazém desta obra.",
  PAUSE_REQUIRED: "Indique o período de pausa da obra.",
  PAUSE_END_BEFORE_START: "A data de fim da pausa não pode ser anterior ao início.",
  ACTUAL_END_DATE_REQUIRED: "Indique a data de conclusão efetiva.",
  INVALID_DATE: "Data inválida.",
  CONTACT_NOT_FOUND: "Um ou mais contactos da obra não existem ou estão inativos.",
};

function resolveApiErrorMessage(data, status) {
  if (data?.message) return data.message;
  /*
   * A frase que o servidor escreveu para este caso.
   *
   * Quase todas as rotas respondem `{ error: "CODIGO", errors: ["frase"] }`, e
   * a frase era deitada fora: o utilizador via «AI_FEATURE_DISABLED» em vez de
   * «Esta funcionalidade de IA está desligada na Gestão do Sistema». Vem logo a
   * seguir à `message` e antes do dicionário de códigos, porque é escrita para
   * a situação concreta e o dicionário é genérico.
   */
  const doServidor = Array.isArray(data?.errors) ? data.errors.filter((x) => typeof x === "string" && x.trim()) : [];
  if (doServidor.length) return doServidor.join(" ");
  if (data?.error && API_ERROR_MESSAGES[data.error]) return API_ERROR_MESSAGES[data.error];
  if (data?.code && API_ERROR_MESSAGES[data.code]) return API_ERROR_MESSAGES[data.code];
  if (status === 403 || String(data?.error || "").includes("FORBIDDEN")) {
    return "Acesso negado: você não tem permissão para realizar esta ação.";
  }
  return data?.error || data?.code || `HTTP_${status}`;
}

export async function apiRequest(path, { method = "GET", body, headers } = {}) {
  const token = getToken();
  const baseUrl = getApiBaseUrl();
  const url = `${baseUrl}${path.startsWith("/") ? path : `/${path}`}`;

  const res = await fetch(url, {
    method,
    headers: {
      ...(body ? { "Content-Type": "application/json" } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(headers || {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });

  const requestPath = path.split(/[?#]/, 1)[0].replace(/\/+$/, "");
  const isLoginRequest = requestPath === "/auth/login";
  if (res.status === 401 && !isLoginRequest) {
    console.error("apiRequest: 401 Unauthorized em", path, { hasToken: !!token });
    logout();
    const here = window.location.pathname.split("/").slice(-2).join("/");
    const loginUrl = `/auth/login?next=${encodeURIComponent(here)}`;
    window.location.href = loginUrl;
    throw new Error("UNAUTHORIZED");
  }

  const data = await parseJsonSafe(res);
  if (!res.ok) {
    const errorMsg = resolveApiErrorMessage(data, res.status);
    const err = new Error(errorMsg);
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}

export async function apiUpload(path, dataOrOptions, method = "POST") {
  const token = getToken();
  const baseUrl = getApiBaseUrl();
  const url = `${baseUrl}${path.startsWith("/") ? path : `/${path}`}`;

  let form;
  let finalMethod = method;

  if (dataOrOptions instanceof FormData) {
    form = dataOrOptions;
  } else {
    const { file, fieldName = "file", extraFields, method: optionsMethod } = dataOrOptions || {};
    if (optionsMethod) finalMethod = optionsMethod;

    form = new FormData();
    if (file) form.append(fieldName, file);
    if (extraFields) {
      Object.entries(extraFields).forEach(([k, v]) => form.append(k, String(v)));
    }
  }

  const res = await fetch(url, {
    method: finalMethod,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: form,
  });

  if (res.status === 401) {
    logout();
    const here = window.location.pathname.split("/").slice(-2).join("/");
    const loginUrl = `/auth/login?next=${encodeURIComponent(here)}`;
    window.location.href = loginUrl;
    throw new Error("UNAUTHORIZED");
  }

  const data = await parseJsonSafe(res);
  if (!res.ok) {
    const errorMsg = resolveApiErrorMessage(data, res.status);
    const err = new Error(errorMsg);
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}
