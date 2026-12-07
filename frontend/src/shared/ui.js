import { resolveProductImageUrl } from "../services/api.js";

export function setText(el, text) {
  if (!el) return;
  el.textContent = text ?? "";
}

/**
 * Toggles a loading spinner on a button.
 * Requires shared-ui.css for .btn-loading class.
 */
export function setButtonLoading(btn, isLoading) {
  if (!btn) return;
  if (isLoading) {
    btn.classList.add("btn-loading");
    btn.disabled = true;
  } else {
    btn.classList.remove("btn-loading");
    btn.disabled = false;
  }
}

/**
 * Returns a template for a loading table row.
 * Requires shared-ui.css for .skeleton class.
 */
export function renderLoadingRow(colspan = 6) {
  return `
    <tr>
      <td colspan="${colspan}" class="px-6 py-12">
        <div class="flex flex-col gap-4 w-full">
          <div class="h-4 w-3/4 skeleton opacity-50"></div>
          <div class="h-4 w-1/2 skeleton opacity-30"></div>
          <div class="h-4 w-2/3 skeleton opacity-40"></div>
        </div>
      </td>
    </tr>
  `;
}

function dismissToastElement(el, root, onClose) {
  el.classList.add("opacity-0");
  el.style.transform = el.dataset.dismissTransform || "translateY(-8px)";
  el.addEventListener(
    "transitionend",
    () => {
      el.remove();
      onClose?.();
      if (root?.childElementCount === 0) root.remove();
    },
    { once: true }
  );
}

function showPersistentNotification(message, { type = "info", link = null, onClose = null } = {}) {
  const rootId = "InfoCliente-notification-root";
  let root = document.getElementById(rootId);
  if (!root) {
    root = document.createElement("div");
    root.id = rootId;
    root.className = "fixed top-0 inset-x-0 z-[9999] flex flex-col pointer-events-none";
    document.body.appendChild(root);
  }

  const styles =
    type === "error"
      ? {
          bar: "bg-red-600 text-white border-red-700/30",
          icon: "error",
          linkBtn: "bg-white/15 hover:bg-white/25 text-white",
          closeBtn: "text-white/80 hover:text-white hover:bg-white/15",
        }
      : type === "success"
        ? {
            bar: "bg-emerald-600 text-white border-emerald-700/30",
            icon: "payments",
            linkBtn: "bg-white/15 hover:bg-white/25 text-white",
            closeBtn: "text-white/80 hover:text-white hover:bg-white/15",
          }
        : {
            bar: "bg-slate-900 text-white border-slate-800/30",
            icon: "info",
            linkBtn: "bg-white/15 hover:bg-white/25 text-white",
            closeBtn: "text-white/80 hover:text-white hover:bg-white/15",
          };

  const el = document.createElement("div");
  el.dataset.dismissTransform = "-translate-y-full";
  el.className = `pointer-events-auto border-b ${styles.bar} flex items-start gap-3 px-4 py-3.5 sm:px-6 shadow-lg transform -translate-y-full opacity-0 transition-all duration-300 ease-out`;

  const icon = document.createElement("span");
  icon.className = "material-symbols-outlined text-[20.5px] shrink-0 mt-0.5";
  icon.textContent = styles.icon;

  const body = document.createElement("div");
  body.className = "flex-1 min-w-0";

  const text = document.createElement("p");
  text.className = "font-semibold text-sm leading-snug";
  text.textContent = message;
  body.appendChild(text);

  const actions = document.createElement("div");
  actions.className = "flex items-center gap-2 shrink-0";

  if (link) {
    const openBtn = document.createElement("button");
    openBtn.type = "button";
    openBtn.className = `h-8 px-3 rounded-lg text-xs font-bold uppercase tracking-wide transition-colors ${styles.linkBtn}`;
    openBtn.textContent = "Abrir";
    openBtn.addEventListener("click", () => {
      window.location.href = link.startsWith("/") ? link : `/${link}`;
    });
    actions.appendChild(openBtn);
  }

  const closeBtn = document.createElement("button");
  closeBtn.type = "button";
  closeBtn.setAttribute("aria-label", "Fechar notificação");
  closeBtn.className = `w-8 h-8 rounded-lg flex items-center justify-center transition-colors ${styles.closeBtn}`;
  closeBtn.innerHTML = `<span class="material-symbols-outlined text-[19px]">close</span>`;
  closeBtn.addEventListener("click", () => dismissToastElement(el, root, onClose));
  actions.appendChild(closeBtn);

  el.append(icon, body, actions);
  root.prepend(el);

  requestAnimationFrame(() => {
    el.classList.remove("-translate-y-full", "opacity-0");
  });

  return {
    close: () => dismissToastElement(el, root, onClose),
  };
}

/**
 * @param {string} message
 * @param {{ type?: string, timeoutMs?: number|null, persist?: boolean, link?: string|null, onClose?: (() => void)|null }} [options]
 * - `persist: true` (ou `timeoutMs: 0`) — banner fixo no topo até o utilizador fechar.
 */
export function toast(message, { type = "info", timeoutMs = 3000, persist = false, link = null, onClose = null } = {}) {
  const isPersistent = persist || timeoutMs === 0 || timeoutMs === null;
  if (isPersistent) {
    return showPersistentNotification(message, { type, link, onClose });
  }

  const rootId = "InfoCliente-toast-root";
  let root = document.getElementById(rootId);
  if (!root) {
    root = document.createElement("div");
    root.id = rootId;
    root.className = "fixed top-6 right-6 z-[9999] flex flex-col gap-2 pointer-events-none";
    document.body.appendChild(root);
  }

  const el = document.createElement("div");
  const bg =
    type === "error"
      ? "bg-red-50 text-red-800 border-red-100"
      : type === "success"
        ? "bg-emerald-50 text-emerald-800 border-emerald-100"
        : "bg-white text-slate-800 border-slate-100";

  el.dataset.dismissTransform = "translateY(-20px)";
  el.className = `pointer-events-auto border ${bg} flex items-center gap-3 px-4 py-3 rounded-xl shadow-lg shadow-black/5 min-w-[320px] transform translate-y-[-20px] opacity-0 transition-all duration-300 ease-out`;
  el.innerHTML = `
    <span class="material-symbols-outlined text-[19px] ${type === "error" ? "text-red-500" : type === "success" ? "text-emerald-500" : "text-blue-500"}">
      ${type === "error" ? "error" : type === "success" ? "check_circle" : "info"}
    </span>
    <span class="font-medium text-sm">${message}</span>
  `;
  root.appendChild(el);

  requestAnimationFrame(() => {
    el.classList.remove("translate-y-[-20px]", "opacity-0");
  });

  window.setTimeout(() => {
    dismissToastElement(el, root);
  }, timeoutMs);
}

const modalDismissState = new WeakMap();
const trackedOpenOverlays = new WeakSet();

function controlSnapshotValue(el) {
  if (el.type === "checkbox" || el.type === "radio") return el.checked ? "1" : "0";
  if (el.type === "file") {
    return Array.from(el.files || []).map((file) => `${file.name}:${file.size}`).join(",");
  }
  return el.value ?? "";
}

function isDismissTrackedControl(el) {
  if (!el || el.disabled) return false;
  if (el.type === "hidden" || el.hidden) return false;
  return true;
}

/** Assinatura dos campos visíveis, para saber se o utilizador alterou o formulário. */
function modalFormSignature(root) {
  const chunks = [];
  root.querySelectorAll("input, select, textarea").forEach((el) => {
    if (!isDismissTrackedControl(el)) return;
    chunks.push([el.id, el.name, el.type, controlSnapshotValue(el)].join("\u0000"));
  });
  return chunks.join("\n");
}

function nudgeModal(panel) {
  if (!panel) return;
  panel.classList.remove("modal-keep-open");
  void panel.offsetWidth;
  panel.classList.add("modal-keep-open");
}

function pauseModalDismissGuard(root) {
  const state = modalDismissState.get(root);
  if (!state) return;
  cancelAnimationFrame(state.raf);
  state.userEdited = false;
}

/**
 * Enquanto o modal está aberto, a base é actualizada até ao primeiro input do utilizador.
 * Preenchimento feito pelo código (valores por omissão, dados carregados) não conta como edição.
 */
function ensureModalDismissGuard(root) {
  let state = modalDismissState.get(root);
  if (!state) {
    state = { baseline: "", userEdited: false, raf: 0 };
    const onEdit = (event) => {
      if (!event.isTrusted) return;
      const field = event.target;
      if (!(field instanceof Element) || !isDismissTrackedControl(field)) return;
      state.userEdited = true;
      cancelAnimationFrame(state.raf);
    };
    root.addEventListener("input", onEdit, true);
    root.addEventListener("change", onEdit, true);
    modalDismissState.set(root, state);
  }

  state.userEdited = false;
  state.baseline = modalFormSignature(root);
  cancelAnimationFrame(state.raf);

  const tick = () => {
    if (state.userEdited || !root.isConnected) return;
    if (root.classList.contains("modal-overlay") && !root.classList.contains("open")) return;
    state.baseline = modalFormSignature(root);
    state.raf = requestAnimationFrame(tick);
  };
  state.raf = requestAnimationFrame(tick);
}

function modalDismissBlocked(root) {
  const state = modalDismissState.get(root);
  if (!state?.userEdited) return false;
  return modalFormSignature(root) !== state.baseline;
}

function syncOverlayDismissGuard(el) {
  if (!(el instanceof Element) || !el.classList.contains("modal-overlay")) return;
  const open = el.classList.contains("open");
  const tracked = trackedOpenOverlays.has(el);
  if (open && !tracked) {
    trackedOpenOverlays.add(el);
    ensureModalDismissGuard(el);
  } else if (!open && tracked) {
    trackedOpenOverlays.delete(el);
    pauseModalDismissGuard(el);
  }
}

function installModalOutsideClickGuard() {
  if (typeof document === "undefined" || document.documentElement.dataset.modalDismissGuard === "1") return;
  document.documentElement.dataset.modalDismissGuard = "1";

  const observer = new MutationObserver((mutations) => {
    for (const mutation of mutations) {
      if (mutation.type === "attributes") syncOverlayDismissGuard(mutation.target);
      if (mutation.type !== "childList") continue;
      mutation.addedNodes.forEach((node) => {
        if (!(node instanceof Element)) return;
        syncOverlayDismissGuard(node);
        node.querySelectorAll?.(".modal-overlay").forEach(syncOverlayDismissGuard);
      });
    }
  });
  observer.observe(document.documentElement, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ["class"],
  });
  document.querySelectorAll(".modal-overlay").forEach(syncOverlayDismissGuard);

  document.addEventListener("click", (event) => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    if (!target.classList.contains("modal-overlay") || !target.classList.contains("open")) return;
    if (!modalDismissBlocked(target)) return;
    event.preventDefault();
    event.stopPropagation();
    nudgeModal(target.querySelector(".modal-box") || target.firstElementChild);
  }, true);
}

installModalOutsideClickGuard();

export function openModal({
  title,
  contentHtml,
  primaryLabel = "Salvar",
  onPrimary,
  secondaryLabel = "Cancelar",
  onSecondary,
  onRender,
  width = null,
}) {
  const overlay = document.createElement("div");
  overlay.setAttribute("data-app-modal", "");
  overlay.className =
    "fixed inset-0 z-[9998] flex items-center justify-center bg-slate-900/40 backdrop-blur-sm p-4 transition-opacity duration-300 ease-out opacity-0";

  const panel = document.createElement("div");
  panel.className =
    "relative flex max-h-[90vh] w-full max-w-[640px] flex-col overflow-hidden rounded-[24px] bg-white shadow-[0_20px_50px_rgba(0,0,0,0.1)] transform scale-95 transition-transform duration-300 ease-out";

  panel.innerHTML = `
    <div class="flex shrink-0 items-center justify-between px-8 py-6">
      <h3 class="text-xl font-bold text-slate-900">${title || ""}</h3>
      <button type="button" data-close class="flex h-10 w-10 items-center justify-center rounded-full text-slate-400 hover:bg-slate-50 hover:text-slate-900 transition-colors">
        <span class="material-symbols-outlined">close</span>
      </button>
    </div>
    <div class="overflow-y-auto px-8 pb-8" data-body>${contentHtml || ""}</div>
    <div class="flex shrink-0 justify-end gap-3 bg-slate-50/50 px-8 py-6">
      ${secondaryLabel ? `<button type="button" data-secondary class="h-11 px-6 rounded-xl text-slate-600 font-semibold hover:bg-slate-100 transition-colors">${secondaryLabel}</button>` : ""}
      ${primaryLabel ? `<button type="button" data-primary class="h-11 px-6 rounded-xl bg-slate-900 text-white font-semibold hover:bg-slate-800 transition-all active:scale-95">${primaryLabel}</button>` : ""}
    </div>
  `;

  // Largura opcional para formulários extensos (por omissão continua 640px).
  if (width) panel.style.maxWidth = typeof width === "number" ? `${width}px` : width;

  overlay.appendChild(panel);
  document.body.appendChild(overlay);

  // Trigger animations
  requestAnimationFrame(() => {
    overlay.classList.remove("opacity-0");
    panel.classList.remove("scale-95");
  });

  function close() {
    pauseModalDismissGuard(overlay);
    overlay.classList.add("opacity-0");
    panel.classList.add("scale-95");
    // Fallback: remove after 400ms even if transitionend never fires
    // (can happen with prefers-reduced-motion or interrupted animations)
    const cleanup = () => overlay.remove();
    overlay.addEventListener("transitionend", cleanup, { once: true });
    setTimeout(cleanup, 400);
  }

  overlay.addEventListener("click", (e) => {
    if (e.target !== overlay) return;
    if (modalDismissBlocked(overlay)) {
      nudgeModal(panel);
      return;
    }
    close();
  });
  panel.querySelector("[data-close]")?.addEventListener("click", close);
  panel.querySelector("[data-secondary]")?.addEventListener("click", async () => {
    if (onSecondary) {
      const body = panel.querySelector("[data-body]");
      await onSecondary({ close, panel, body });
    } else {
      close();
    }
  });
  panel.querySelector("[data-primary]")?.addEventListener("click", async () => {
    if (onPrimary) {
      const body = panel.querySelector("[data-body]");
      const inputs = Array.from(body.querySelectorAll("input:required, select:required, textarea:required"));
      const firstInvalid = inputs.find((el) => !el.checkValidity());
      if (firstInvalid) {
        firstInvalid.reportValidity();
        return;
      }
      const btn = panel.querySelector("[data-primary]");
      await onPrimary({ btn, close, panel, body });
    } else {
      close();
    }
  });

  if (onRender) {
    onRender({ close, overlay, panel });
  }
  ensureModalDismissGuard(overlay);

  return { close, overlay, panel };
}

/**
 * Initializes mobile menu toggle for the navbar.
 * Expected HTML structure:
 * <button id="mobileMenuBtn">...</button>
 * <div id="navMenu">...</div>
 */
export function initMobileMenu() {
  const btn = document.getElementById("mobileMenuBtn");
  const menu = document.getElementById("navMenu");
  
  // Also handle button text length for mobile optimization
  handleLongButtonText();

  if (!btn || !menu) return;

  btn.addEventListener("click", () => {
    const isExpanded = btn.getAttribute("aria-expanded") === "true";
    btn.setAttribute("aria-expanded", !isExpanded);

    if (!isExpanded) {
      menu.classList.remove("hidden");
      // Pequeno delay para permitir animação se houver
      requestAnimationFrame(() => {
        menu.classList.add("flex");
      });
    } else {
      menu.classList.add("hidden");
      menu.classList.remove("flex");
    }
  });
}

/**
 * Automatically wraps button text in a span with class 'btn-text-long'
 * if the text is longer than 5 characters and the button has an icon.
 * Now uses a MutationObserver to handle dynamic content.
 */
export function handleLongButtonText() {
  const processButton = (btn) => {
    // Only target buttons that have an icon
    const hasIcon = btn.querySelector(".material-symbols-outlined");
    if (!hasIcon) return;

    btn.childNodes.forEach((node) => {
      if (node.nodeType === Node.TEXT_NODE) {
        const text = node.textContent.trim();
        if (text.length >= 5) {
          const span = document.createElement("span");
          span.className = "btn-text-long";
          span.textContent = node.textContent;
          node.replaceWith(span);
          btn.classList.add("btn-with-long-text");
        }
      }
    });
  };

  // Run once for existing buttons
  document.querySelectorAll("button").forEach(processButton);

  // Set up observer for future buttons
  const observer = new MutationObserver((mutations) => {
    mutations.forEach((mutation) => {
      mutation.addedNodes.forEach((node) => {
        if (node.nodeType === Node.ELEMENT_NODE) {
          if (node.tagName === "BUTTON") {
            processButton(node);
          }
          node.querySelectorAll?.("button").forEach(processButton);
        }
      });
    });
  });

  observer.observe(document.body, { childList: true, subtree: true });
}


export function escapeHtml(unsafe) {
  if (!unsafe) return "";
  return String(unsafe)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

/** Miniatura de produto para tabelas de stock (com lightbox se tiver imagem). */
export function renderProductImageThumb(product, { sizeClass = "w-11 h-11" } = {}) {
  const name = product?.name || "Produto";
  const url = resolveProductImageUrl(product);
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0])
    .join("")
    .toUpperCase()
    .slice(0, 2) || "?";

  const fallback = `
    <div data-img-fallback class="w-full h-full flex items-center justify-center bg-gradient-to-br from-slate-100 to-slate-200 text-[10px] font-black text-slate-500 uppercase tracking-tighter">
      ${escapeHtml(initials)}
    </div>`;

  const boxClass = `${sizeClass} mx-auto rounded-xl border border-slate-200 overflow-hidden shrink-0 bg-slate-50`;

  if (!url) {
    return `<div class="${boxClass}" title="Sem imagem">${fallback}</div>`;
  }

  return `
    <button type="button"
      data-preview-url="${escapeHtml(url)}"
      data-preview-title="${escapeHtml(name)}"
      class="${boxClass} cursor-pointer hover:ring-2 hover:ring-[#2afc8d] hover:scale-105 transition-all block"
      title="Ver imagem do produto">
      <img src="${escapeHtml(url)}" alt="${escapeHtml(name)}" class="w-full h-full object-cover" loading="lazy"
        onerror="this.classList.add('hidden');const f=this.parentElement?.querySelector('[data-img-fallback]');if(f){f.classList.remove('hidden');}this.parentElement?.removeAttribute('data-preview-url');" />
      <div data-img-fallback class="hidden w-full h-full">${fallback}</div>
    </button>`;
}
