/**
 * Protótipo v740 (ponto 2): histórico de conciliação de um movimento bancário —
 * quem conciliou, desconciliou ou alterou, quando e com quê. Vem de
 * `reconciliationLog` (servidor; os 40 registos mais recentes).
 */

import { esc, fmt } from "./f2Ui.js";
import { openModal } from "../ui.js";

const dataHora = (d) => {
  const s = String(d || "");
  return `${s.slice(0, 10).split("-").reverse().join("/")} ${s.slice(11, 16)}`;
};

export const temHistorico = (m) => Array.isArray(m?.reconciliationLog) && m.reconciliationLog.length > 0;

/** Tabela do histórico (do mais recente para o mais antigo). `aberto` abre a secção. */
export function historicoHtml(m, { aberto = false } = {}) {
  const H = Array.isArray(m?.reconciliationLog) ? m.reconciliationLog.slice().reverse() : [];
  if (!H.length) return "";
  return `<details class="fx2-blk" style="margin-top:10px"${aberto ? " open" : ""}>
    <summary><b>Histórico de Conciliação (${H.length})</b></summary>
    <div class="fx2-tw" style="margin-top:6px"><table class="fx2-t t746">
      <thead><tr><th>Data</th><th>Utilizador</th><th>Ação</th><th>Ligação</th><th class="r">Valor</th></tr></thead>
      <tbody>${H.map(
        (x) => `<tr><td>${esc(dataHora(x.d))}</td><td>${esc(x.por || "—")}</td><td><b>${esc(x.a || "")}</b></td>
          <td style="white-space:normal">${esc(x.t || "")}</td><td class="r">${x.v != null ? fmt(x.v) : "—"}</td></tr>`
      ).join("")}</tbody>
    </table></div>
  </details>`;
}

/** Janela só com o histórico (botão «histórico» da coluna Conc.). */
export function abrirHistorico(m) {
  openModal({
    title: `<span class="rg-kick">HISTÓRICO DE CONCILIAÇÃO</span><br>${esc(String(m.movementDate || "").slice(0, 10).split("-").reverse().join("/"))} · ${fmt(Math.abs(Number(m.amount) || 0))}<div class="cs-sub">${esc(m.description || "")}</div>`,
    width: 760,
    contentHtml: historicoHtml(m, { aberto: true }) || '<p class="fx2-mut">Ainda sem registos.</p>',
    primaryLabel: null,
    secondaryLabel: "Fechar",
  });
}
