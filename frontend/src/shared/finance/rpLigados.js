// Protótipo v741 — os pedidos ligados a um movimento num só botão «RP».
// Com vários pedidos, o botão mostra «RP» e o número de pedidos; ao clicar abre a
// lista dos pedidos ligados (cada um abre o pedido) e, no fim, «Ver a conciliação».

import { esc, fmt } from "./f2Ui.js";

const POP_ID = "rp741pop";

const norm = (v) =>
  String(v ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();

/** O botão compacto. `pedidos` = [{ id, number, supplierName, amount }]. */
export function rpBotao(movId, pedidos, { ok = true } = {}) {
  const nums = pedidos.map((p) => p.number).join(", ");
  return `<button type="button" class="t2-pill ${ok ? "t2-ok" : "t2-warnp"} t2-ver" data-t2rp="${esc(movId)}" title="${esc(
    `${pedidos.length} pedidos ligados: ${nums} — clique para ver`
  )}">RP<sup style="font-size:9px;font-weight:700;margin-left:2px">${pedidos.length}</sup></button>`;
}

export function fecharRpLista() {
  document.getElementById(POP_ID)?.remove();
}

/**
 * Abre a lista por baixo do botão.
 * `returnTo` — para onde volta o pedido ao gravar; `onVer` — abre a conciliação do movimento.
 */
export function abrirRpLista(btn, m, { returnTo = location.pathname + location.search, onVer } = {}) {
  fecharRpLista();
  const pedidos = m?.reparticao?.pedidos || [];
  if (!pedidos.length) return;
  if (pedidos.length === 1) {
    location.href = urlPedido(pedidos[0].id, returnTo);
    return;
  }
  const total = pedidos.reduce((s, p) => s + (Number(p.amount) || 0), 0);
  const pop = document.createElement("div");
  pop.id = POP_ID;
  pop.setAttribute("role", "dialog");
  pop.style.cssText =
    "position:absolute;z-index:96;background:var(--pt-surface,#fff);border:1px solid var(--pt-line,#d9dfe7);border-radius:10px;box-shadow:0 10px 28px rgba(0,0,0,.18);padding:6px;min-width:360px;max-width:520px;font-size:12px";
  pop.innerHTML = `
    <div style="display:flex;gap:8px;align-items:center;padding:4px 8px 6px">
      <b>${pedidos.length} Pedidos Ligados</b>
      <span class="fx2-mut">${esc(String(m.movementDate || "").slice(0, 10).split("-").reverse().join("/"))} · ${fmt(Math.abs(Number(m.amount) || 0))}</span>
      <input type="search" class="finance-input" placeholder="Pesquisar…" data-rp741q style="margin-left:auto;width:140px;height:26px">
    </div>
    <div style="max-height:340px;overflow:auto">
      ${pedidos
        .map(
          (p) => `<a href="${esc(urlPedido(p.id, returnTo))}" data-rp741i title="Abrir o pedido ${esc(p.number)}"
            style="display:grid;grid-template-columns:120px 1fr auto;gap:8px;align-items:center;padding:5px 8px;border-radius:6px;color:inherit;text-decoration:none">
            <b>${esc(p.number)}</b>
            <span style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(p.supplierName || "")}</span>
            <b style="text-align:right">${fmt(p.amount)}</b>
          </a>`
        )
        .join("")}
    </div>
    <div style="display:flex;align-items:center;gap:8px;padding:6px 8px 2px;border-top:1px solid var(--pt-line,#d9dfe7)">
      <span>Total</span><b>${fmt(total)}</b>
      ${onVer ? `<button type="button" class="finance-btn finance-btn--sm" data-rp741ver style="margin-left:auto">Ver a conciliação e as faturas</button>` : ""}
    </div>`;
  document.body.appendChild(pop);
  const rc = btn.getBoundingClientRect();
  pop.style.top = `${window.scrollY + rc.bottom + 4}px`;
  pop.style.left = `${Math.max(8, Math.min(window.scrollX + rc.left, window.scrollX + document.documentElement.clientWidth - pop.offsetWidth - 12))}px`;
  pop.querySelectorAll("[data-rp741i]").forEach((a) => {
    a.addEventListener("mouseenter", () => (a.style.background = "var(--pt-soft,#eef5f1)"));
    a.addEventListener("mouseleave", () => (a.style.background = ""));
  });
  pop.querySelector("[data-rp741ver]")?.addEventListener("click", () => {
    fecharRpLista();
    onVer();
  });
  const q = pop.querySelector("[data-rp741q]");
  q.addEventListener("input", () => {
    const t = norm(q.value);
    pop.querySelectorAll("[data-rp741i]").forEach((l) => (l.style.display = !t || norm(l.innerText).includes(t) ? "" : "none"));
  });
  q.focus();
}

function urlPedido(id, returnTo) {
  return `/Financeiro/novoPedido?id=${encodeURIComponent(id)}&returnTo=${encodeURIComponent(returnTo)}`;
}

// Fecha ao clicar fora ou com Escape (uma vez por página).
if (!window.__rp741) {
  window.__rp741 = true;
  document.addEventListener("click", (e) => {
    if (!e.target.closest?.(`#${POP_ID}`) && !e.target.closest?.("[data-t2rp]")) fecharRpLista();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") fecharRpLista();
  });
}
