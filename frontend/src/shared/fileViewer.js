import { getAssetUrl } from "../services/api.js";
import { formatDateBR } from "./format.js";

/**
 * Visualizador de ficheiros em painel lateral (à direita).
 *
 * É o painel da «Gestão de Arquivos» da obra (projectView), extraído para ser
 * usado também no Financeiro: título do ficheiro, linha «tamanho · data ·
 * categoria», botões de download e fechar, e o PDF/imagem embutido. Ficheiros
 * que o browser não mostra (.dwg, .xlsx, …) ficam com o nome, a indicação de
 * que não há pré-visualização e o botão de download.
 *
 * Uso direto:
 *   openFileViewer({ url, name, size, date, category, mimeType })
 *
 * Uso em HTML gerado: qualquer `<a data-file-view href="…">` abre aqui em vez
 * de num separador novo (Ctrl/⌘/clique do meio continuam a abrir à parte).
 * Atributos opcionais: data-file-name, data-file-size, data-file-date,
 * data-file-category, data-file-mime.
 */

const IMAGE_EXT = ["png", "jpg", "jpeg", "gif", "webp", "bmp", "svg", "avif"];
const PDF_EXT = ["pdf"];

const STYLE_ID = "fileViewerStyles";
const STYLES = `
  #fileViewerBackdrop { position: fixed; inset: 0; z-index: 10050; opacity: 0; pointer-events: none; transition: opacity 0.3s ease; }
  #fileViewerBackdrop.open { opacity: 1; pointer-events: auto; }
  #fileViewerPanel { position: fixed; top: 0; right: 0; height: 100vh; width: 100%; z-index: 10060; display: flex; flex-direction: column;
    transform: translateX(100%); transition: transform 0.4s cubic-bezier(0.4, 0, 0.2, 1); }
  #fileViewerPanel.open { transform: translateX(0); }
  @media (min-width: 768px) { #fileViewerPanel { width: 600px; } }
  @media (min-width: 1024px) { #fileViewerPanel { width: 800px; } }
  #fileViewerBody iframe { width: 100%; height: 100%; min-height: 70vh; }
`;

let lastFocus = null;

function el(id) {
  return document.getElementById(id);
}

export function formatFileSize(bytes, decimals = 2) {
  const n = Number(bytes);
  if (!Number.isFinite(n) || n <= 0) return "";
  const k = 1024;
  const sizes = ["Bytes", "KB", "MB", "GB", "TB"];
  const i = Math.min(Math.floor(Math.log(n) / Math.log(k)), sizes.length - 1);
  return `${parseFloat((n / Math.pow(k, i)).toFixed(decimals < 0 ? 0 : decimals))} ${sizes[i]}`;
}

function formatDate(value) {
  if (value == null || value === "") return "";
  if (typeof value === "string" && /^\d{2}\/\d{2}\/\d{4}$/.test(value.trim())) return value.trim();
  const out = formatDateBR(value);
  return out === "-" ? "" : out;
}

function extensionOf(value) {
  if (!value) return "";
  let path = String(value);
  try {
    path = new URL(path, window.location.origin).pathname;
  } catch {
    path = path.split(/[?#]/)[0];
  }
  const last = path.split("/").pop() || "";
  const dot = last.lastIndexOf(".");
  return dot > 0 ? last.slice(dot + 1).toLowerCase() : "";
}

function fileNameFromUrl(value) {
  if (!value) return "";
  let path = String(value);
  try {
    path = new URL(path, window.location.origin).pathname;
  } catch {
    path = path.split(/[?#]/)[0];
  }
  const last = path.split("/").pop() || "";
  try {
    return decodeURIComponent(last);
  } catch {
    return last;
  }
}

/** "image" | "pdf" | "none" | "unknown" */
function previewKind({ mimeType, name, url }) {
  const mime = String(mimeType || "").toLowerCase();
  if (mime && mime !== "application/octet-stream" && mime !== "binary/octet-stream") {
    if (mime.startsWith("image/")) return "image";
    if (mime.includes("pdf")) return "pdf";
    return "none";
  }
  const ext = extensionOf(name) || extensionOf(url);
  if (!ext) return "unknown";
  if (IMAGE_EXT.includes(ext)) return "image";
  if (PDF_EXT.includes(ext)) return "pdf";
  return "none";
}

function resolveUrl(url, resolved = false) {
  if (!url) return null;
  const s = String(url).trim();
  if (!s) return null;
  // blob:/data: e links já resolvidos (href de um <a>) servem tal como estão.
  if (resolved || /^(blob:|data:)/i.test(s)) return s;
  return getAssetUrl(s);
}

function ensureShell() {
  if (!el(STYLE_ID)) {
    const style = document.createElement("style");
    style.id = STYLE_ID;
    style.textContent = STYLES;
    document.head.appendChild(style);
  }
  if (el("fileViewerPanel")) return;

  const backdrop = document.createElement("div");
  backdrop.id = "fileViewerBackdrop";
  backdrop.className = "bg-slate-900/60 backdrop-blur-sm";
  backdrop.addEventListener("click", () => closeFileViewer());

  const panel = document.createElement("aside");
  panel.id = "fileViewerPanel";
  panel.className = "bg-white shadow-2xl";
  panel.setAttribute("role", "dialog");
  panel.setAttribute("aria-modal", "true");
  panel.setAttribute("aria-labelledby", "fileViewerName");
  panel.innerHTML = `
    <div class="px-8 py-8 border-b border-slate-50 flex justify-between items-center gap-4 bg-slate-50/30">
      <div class="min-w-0">
        <h3 id="fileViewerName" class="text-xl font-bold text-slate-900 truncate max-w-[400px]">Ficheiro</h3>
        <p id="fileViewerMeta" class="text-[10px] font-black uppercase tracking-widest text-slate-400 mt-1">---</p>
      </div>
      <div class="flex items-center gap-4 shrink-0">
        <a id="fileViewerDownloadBtn" href="#" download title="Descarregar" aria-label="Descarregar ficheiro"
          class="w-10 h-10 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center hover:bg-blue-600 hover:text-white transition-all"><span
            class="material-symbols-outlined text-xl">download</span></a>
        <button type="button" id="fileViewerCloseBtn" title="Fechar" aria-label="Fechar"
          class="w-10 h-10 rounded-xl bg-red-50 text-red-600 flex items-center justify-center hover:bg-red-600 hover:text-white transition-all"><span
            class="material-symbols-outlined text-xl">close</span></button>
      </div>
    </div>
    <div id="fileViewerBody" class="flex-1 overflow-auto bg-slate-50 flex items-center justify-center p-10"></div>`;

  panel.querySelector("#fileViewerCloseBtn").addEventListener("click", () => closeFileViewer());
  panel.querySelector("#fileViewerDownloadBtn").addEventListener("click", onDownloadClick);

  document.body.appendChild(backdrop);
  document.body.appendChild(panel);

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && isFileViewerOpen()) {
      e.stopPropagation();
      closeFileViewer();
    }
  }, true);
}

/**
 * O atributo `download` é ignorado quando o ficheiro vem de outra origem
 * (API/armazenamento): tenta descarregar via blob e, se não der, deixa o
 * link seguir (abre o ficheiro à parte).
 */
/**
 * Protótipo: o ficheiro descarregado leva sempre a extensão certa. Quando o
 * nome mostrado é só uma etiqueta («Comprovativo», «NL»), junta-se a extensão
 * pelo tipo do ficheiro ou pelo endereço; tira-se o que o nome não pode ter.
 */
const EXT_DE_TIPO = {
  "application/pdf": "pdf",
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "xlsx",
  "application/vnd.ms-excel": "xls",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
  "text/csv": "csv",
};
function nomeComExtensao(name, type, href) {
  let fn = String(name || "ficheiro").replace(/[\\/:*?"<>|]/g, "-").trim() || "ficheiro";
  if (/\.[a-z0-9]{2,5}$/i.test(fn)) return fn;
  const ext = EXT_DE_TIPO[String(type || "").split(";")[0].trim().toLowerCase()] || extensionOf(fileNameFromUrl(href) || "");
  return ext ? `${fn}.${String(ext).replace(/^\./, "").toLowerCase()}` : fn;
}

async function onDownloadClick(e) {
  const a = e.currentTarget;
  const href = a.getAttribute("href");
  if (!href || href === "#") {
    e.preventDefault();
    return;
  }
  let sameOrigin = false;
  try {
    sameOrigin = new URL(href, window.location.href).origin === window.location.origin;
  } catch { /* ignora */ }
  if (sameOrigin || href.startsWith("blob:") || href.startsWith("data:")) return;

  e.preventDefault();
  const name = a.getAttribute("download") || fileNameFromUrl(href) || "ficheiro";
  try {
    const res = await fetch(href);
    if (!res.ok) throw new Error(String(res.status));
    const blob = await res.blob();
    const objectUrl = URL.createObjectURL(blob);
    const tmp = document.createElement("a");
    tmp.href = objectUrl;
    tmp.download = nomeComExtensao(name, blob.type, href);
    document.body.appendChild(tmp);
    tmp.click();
    tmp.remove();
    setTimeout(() => URL.revokeObjectURL(objectUrl), 10000);
  } catch {
    window.open(href, "_blank", "noopener,noreferrer");
  }
}

function renderNoPreview(body, { fileUrl, name }) {
  const wrap = document.createElement("div");
  wrap.className = "text-center";
  wrap.innerHTML = `
    <span class="material-symbols-outlined text-7xl text-on-surface-variant/20 mb-6">description</span>
    <p data-fv-name class="text-slate-700 font-bold mb-2 text-sm break-all"></p>
    <p class="text-on-surface-variant font-bold mb-4 text-sm">Este ficheiro não suporta pré-visualização direta.</p>
    <a data-fv-download class="inline-flex items-center gap-2 bg-primary text-white px-8 py-3 rounded-xl font-bold hover:brightness-110 transition-all">
      <span class="material-symbols-outlined">download</span> Descarregar ficheiro
    </a>`;
  wrap.querySelector("[data-fv-name]").textContent = name;
  const a = wrap.querySelector("[data-fv-download]");
  a.href = fileUrl;
  a.setAttribute("download", nomeComExtensao(name, "", fileUrl));
  a.addEventListener("click", onDownloadClick);
  body.appendChild(wrap);
}

/**
 * Abre o painel lateral com o ficheiro.
 * `url` é o caminho guardado (passa por getAssetUrl); com `resolved: true`
 * usa-se tal como vem (ex.: o href de um link já resolvido).
 * @param {{url:string, resolved?:boolean, name?:string, size?:number, date?:string|Date, category?:string, mimeType?:string}} file
 */
export function openFileViewer(file = {}) {
  const fileUrl = resolveUrl(file.url, file.resolved);
  if (!fileUrl) return false;
  ensureShell();

  const name = String(file.name || "").trim() || fileNameFromUrl(file.url) || "Ficheiro";
  const kind = previewKind({ mimeType: file.mimeType, name: file.name, url: file.url });

  const metaParts = [formatFileSize(file.size), formatDate(file.date), file.category ? String(file.category) : ""]
    .filter(Boolean);
  if (!metaParts.length) {
    const ext = extensionOf(file.name) || extensionOf(file.url);
    if (ext) metaParts.push(ext.toUpperCase());
  }

  const nameEl = el("fileViewerName");
  nameEl.textContent = name;
  nameEl.title = name;
  el("fileViewerMeta").textContent = metaParts.join(" · ") || "—";
  const dl = el("fileViewerDownloadBtn");
  dl.href = fileUrl;
  dl.setAttribute("download", nomeComExtensao(name, file.mimeType, fileUrl));

  const body = el("fileViewerBody");
  body.innerHTML = "";

  if (kind === "image") {
    const img = document.createElement("img");
    img.src = fileUrl;
    img.alt = name;
    img.className = "max-w-full max-h-full rounded-lg shadow-lg object-contain";
    body.appendChild(img);
  } else if (kind === "pdf" || kind === "unknown") {
    const frame = document.createElement("iframe");
    frame.src = fileUrl;
    frame.title = name;
    frame.className = "w-full h-full rounded-lg border-0 bg-white";
    body.appendChild(frame);
  } else {
    renderNoPreview(body, { fileUrl, name });
  }

  lastFocus = document.activeElement;
  document.body.classList.add("file-viewer-open");
  el("fileViewerPanel").classList.add("open");
  el("fileViewerBackdrop").classList.add("open");
  el("fileViewerCloseBtn")?.focus({ preventScroll: true });
  return true;
}

export function closeFileViewer() {
  const panel = el("fileViewerPanel");
  if (!panel) return;
  panel.classList.remove("open");
  el("fileViewerBackdrop")?.classList.remove("open");
  document.body.classList.remove("file-viewer-open");
  // Liberta o PDF/imagem depois da animação de saída.
  setTimeout(() => {
    if (!panel.classList.contains("open")) {
      const body = el("fileViewerBody");
      if (body) body.innerHTML = "";
    }
  }, 400);
  if (lastFocus && typeof lastFocus.focus === "function") {
    try { lastFocus.focus({ preventScroll: true }); } catch { /* ignora */ }
  }
  lastFocus = null;
}

export function isFileViewerOpen() {
  return Boolean(el("fileViewerPanel")?.classList.contains("open"));
}

function onDocumentClick(e) {
  if (e.defaultPrevented || e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
  const a = e.target.closest?.("a[data-file-view]");
  if (!a) return;
  const raw = a.getAttribute("data-file-url");
  const href = a.getAttribute("href");
  const url = raw || href;
  if (!url || url === "#") return;
  e.preventDefault();
  e.stopPropagation();
  openFileViewer({
    url,
    resolved: !raw,
    name: a.getAttribute("data-file-name") || "",
    size: a.getAttribute("data-file-size") || undefined,
    date: a.getAttribute("data-file-date") || undefined,
    category: a.getAttribute("data-file-category") || "",
    mimeType: a.getAttribute("data-file-mime") || "",
  });
}

if (typeof window !== "undefined" && typeof document !== "undefined" && !window.__fileViewerLinksWired) {
  window.__fileViewerLinksWired = true;
  // Fase de captura: corre antes dos cliques de linha (tabelas) que abrem detalhes.
  document.addEventListener("click", onDocumentClick, true);
  window.openFileViewer = openFileViewer;
  window.closeFileViewer = closeFileViewer;
}
