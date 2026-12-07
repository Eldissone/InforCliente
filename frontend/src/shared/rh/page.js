/**
 * Bootstrap comum aos ecrãs de salários do RH (R3, R4, R6) e utilitários.
 * Os três ecrãs mostram salários: pedem `rh:ver_salarios` (além de `rh:view`).
 */

import { checkAuth } from "/services/auth.js";
import { guardPageAccess, initPermissionLayer, can } from "/shared/permissions.js";
import { wireLogout, wireUsersNav } from "/shared/session.js";
import { initMobileMenu, escapeHtml } from "/shared/ui.js";

checkAuth();

export const el = (id) => document.getElementById(id);
export const esc = (v) => escapeHtml(String(v ?? ""));
export const norm = (v) =>
  String(v ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();
const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
export const mesLbl = (m) => (m ? `${MESES[Number(String(m).slice(5, 7)) - 1] || ""} ${String(m).slice(0, 4)}` : "—");
export const fmt = (v) =>
  v == null || v === "" ? "—" : Number(v).toLocaleString("pt-PT", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Abre o ecrã: sessão, acesso à área RH e permissão de ver salários. */
export async function initRhSalarios(onReady) {
  const ok = await guardPageAccess("rh", "view");
  if (!ok) return;
  initMobileMenu();
  wireLogout();
  wireUsersNav();
  await initPermissionLayer();
  if (!can("rh", "ver_salarios")) {
    el("cmContent").innerHTML = `<div class="cm-note is-warn">Este ecrã mostra salários: precisa da permissão «RH › Ver salários e IBAN».</div>`;
    return;
  }
  await onReady();
}

/**
 * Cartão de indicador (o mesmo em todos os ecrãs do RH).
 * tom: good · warn · bad · blue · "" (neutro). Com `href` é um link; com `data`
 * (ex.: 'data-so="pp"') é um botão de filtro; `on` marca o filtro ativo.
 */
export function kpi({ titulo, valor, nota = "", tom = "", href = "", data = "", on = false, disabled = false }) {
  const corpo = `<span>${esc(titulo)}</span><b>${valor}</b>${nota ? `<small>${nota}</small>` : ""}`;
  const cls = `rh-kpi${tom ? ` ${tom}` : ""}${on ? " on" : ""}`;
  if (href) return `<a class="${cls}" href="${href}">${corpo}</a>`;
  if (data) return `<button type="button" class="${cls}" ${data}${disabled ? " disabled" : ""}>${corpo}</button>`;
  return `<div class="${cls}">${corpo}</div>`;
}
export const kpis = (lista) => `<div class="rh-kpis">${lista.filter(Boolean).join("")}</div>`;

// ── Componentes do protótipo (os mesmos do Financeiro: fx2-k, fx2-t, fx2-blk) ──
export const fmtD = (v) => (v ? String(v).slice(0, 10).split("-").reverse().join("/") : "—");
/** Cartão `fxk` do protótipo. tom: neu · good · warn · bad. */
export function fxk(tom, titulo, valor, nota = "", href = "") {
  const inner = `<span class="fx2-kt">${esc(titulo)}</span><b class="fx2-kv">${valor}</b><span class="fx2-kn">${nota || "&nbsp;"}</span>`;
  return href ? `<a class="fx2-k fx2-k--${tom}" href="${href}">${inner}</a>` : `<div class="fx2-k fx2-k--${tom}">${inner}</div>`;
}
/** Botão-filtro do protótipo («Todos (3)»): ativo a verde, desativado sem resultados. */
export function chip(on, label, n, data, desligar = false) {
  return `<button type="button" class="finance-btn finance-btn--sm${on ? " finance-btn--primary" : ""}" ${data}${desligar ? ' disabled style="opacity:.45"' : ""}>${esc(label)}${n != null ? ` (${n})` : ""}</button>`;
}
const PILL = { good: "good", warn: "warn", bad: "bad", neu: "slate", blue: "blue" };
export const pill = (txt, tom = "neu") => `<span class="fcal-pill fcal-pill--${PILL[tom] || "slate"}">${esc(txt)}</span>`;
/** Estado de um pedido (código do servidor) → cor do protótipo. */
export const pillPedido = (codigo, txt) =>
  pill(txt, codigo === "PAGO" ? "good" : ["ATRASADO", "REJEITADO", "CANCELADO"].includes(codigo) ? "bad" : ["POR_APROVAR", "PAGO_PARCIAL", "EM_COTACAO"].includes(codigo) ? "warn" : "neu");
