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
