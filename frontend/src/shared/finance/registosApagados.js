/**
 * RG10 Registos Apagados (protótipo `V.fapag`): tudo o que foi apagado no último ano,
 * por pessoas e pelo sistema. Só leitura (`GET /finance/deleted-records`).
 */

import { apiRequest } from "../../services/api.js";
import { esc, fmt, vazio, erro, seg } from "./f2Ui.js";

const root = () => document.getElementById("financeRoot");
const S = { L: null, erro: null, origem: "", q: "" };
const norm = (v) =>
  String(v || "")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase();
const fmtDH = (d) => {
  if (!d) return "";
  const x = new Date(d);
  return `${x.toLocaleDateString("pt-PT")} ${x.toLocaleTimeString("pt-PT", { hour: "2-digit", minute: "2-digit" })}`;
};

function desenhar(foco) {
  const el = root();
  if (S.erro) return (el.innerHTML = erro(S.erro));
  if (!S.L) return (el.innerHTML = vazio("A carregar…"));
  const q = norm(S.q).trim();
  const L = S.L.filter((x) => (!S.origem || x.origem === S.origem) && (!q || norm([x.ref, x.tipo, x.terceiro, x.pessoa, x.motivo].join(" ")).includes(q)));
  const n = (o) => S.L.filter((x) => !o || x.origem === o).length;
  el.innerHTML = `
    <div class="fcal-filtros">
      ${seg("rap", "origem", S.origem, [
        ["", `Por pessoas e pelo sistema (${n("")})`],
        ["pessoa", `Só apagados por pessoas (${n("pessoa")})`],
        ["sistema", `Só automáticos do sistema (${n("sistema")})`],
      ])}
      <input type="search" class="finance-input" data-rapq placeholder="Procurar n.º, terceiro, pessoa, motivo…" value="${esc(S.q)}" style="min-width:260px">
      <span class="fx2-mut">${L.length} registo(s)</span>
    </div>
    <section class="fx2-blk"><div class="fx2-tw"><table class="fx2-t">
      <thead><tr><th>Quando</th><th>O que era</th><th>N.º / referência</th><th>Terceiro</th><th class="r">Valor</th><th>Apagado por</th><th>Motivo</th></tr></thead>
      <tbody>${
        L.map(
          (x) => `<tr><td style="white-space:nowrap">${esc(fmtDH(x.quando))}</td><td>${esc(x.tipo)}</td><td class="fx2-mut">${esc(x.ref || "—")}</td><td>${esc(x.terceiro || "—")}</td>
          <td class="r">${x.valor != null ? `${fmt(x.valor)} ${esc(x.moeda || "")}` : "—"}</td>
          <td>${x.origem === "sistema" ? '<span class="fx2-mut">sistema</span>' : esc(x.pessoa || "—")}</td><td class="fx2-mut">${esc(x.motivo || "—")}</td></tr>`
        ).join("") || `<tr><td colspan="7" class="fx2-mut">Sem registos apagados${S.q || S.origem ? " com estes filtros" : ""}.</td></tr>`
      }</tbody></table></div></section>
    <p class="fcal-nota">Pedidos de pagamento eliminados (com o motivo) e tudo o que foi apagado no último ano segundo o registo de auditoria. Os dados que estavam no registo não se mostram aqui.</p>`;
  if (foco != null) {
    const i = el.querySelector("[data-rapq]");
    i?.focus();
    i?.setSelectionRange(foco, foco);
  }
}

export async function render() {
  const el = root();
  el.addEventListener("click", (e) => {
    const b = e.target.closest("[data-rap]");
    if (!b) return;
    const [k, v] = b.dataset.rap.split("|");
    S[k] = v;
    desenhar();
  });
  let tq = null;
  el.addEventListener("input", (e) => {
    if (e.target.dataset.rapq === undefined) return;
    S.q = e.target.value;
    clearTimeout(tq);
    const pos = e.target.selectionStart;
    tq = setTimeout(() => desenhar(pos), 200);
  });
  desenhar();
  try {
    S.L = (await apiRequest("/finance/deleted-records")).items || [];
    S.erro = null;
  } catch (er) {
    S.erro = er.message;
  }
  desenhar();
}
