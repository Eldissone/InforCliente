/**
 * Protótipo v732 / v750 — comprovativos guardados no próprio movimento bancário.
 *
 * Botão «CP» na Conciliação: cada saída tem o seu Comprovativo de Pagamento e cada
 * entrada (exceto transferências internas) o seu Comprovativo de Recebimento.
 * A janela mostra os comprovativos do movimento, deixa anexar mais e retirar.
 * Servidor: `POST / DELETE /finance/bank-movements/:id/comprovativos`.
 */

import { apiRequest, apiUpload, getAssetUrl } from "../../services/api.js";
import { toast } from "../ui.js";
import { esc, fmt, fmtData } from "./f2Ui.js";
import { abrirLateral } from "./janelaLateral.js";

const ic = (n) => `<span class="material-symbols-outlined fx-ic" aria-hidden="true">${n}</span>`;
const url = (a) => (/^https?:/i.test(a.url) ? a.url : getAssetUrl(a.url));

export const anexosDoMov = (m) => (Array.isArray(m?.attachments) ? m.attachments : []).filter((a) => a && a.url);
export const tipoDoMov = (m) => (!m || m.movementType === "TRANSFERENCIA_INTERNA" ? null : m.direction === "ENTRADA" ? "Comprovativo de Recebimento" : "Comprovativo de Pagamento");

/** O botão «CP» da linha (vazio nas transferências internas). */
export function cpBotao(m, ed) {
  if (!tipoDoMov(m)) return "";
  const n = anexosDoMov(m).length;
  if (!n && !ed) return "";
  const tit = n ? `${n} comprovativo(s) deste movimento — ver ou anexar` : `Anexar o ${tipoDoMov(m).toLowerCase()} deste movimento`;
  return `<button type="button" class="t2-mini${n ? " t2-cpon" : ""}" data-t2cp="${esc(m.id)}" title="${esc(tit)}">${n ? `CP${n > 1 ? ` ${n}` : ""}` : `${ic("attach_file")}`}</button>`;
}

/** A janela com os comprovativos do movimento. `onChange(attachments)` depois de anexar ou retirar. */
export function abrirComprovativos(m, { ed = false, onChange } = {}) {
  const tipo = tipoDoMov(m);
  let L = anexosDoMov(m);
  abrirLateral({
    kicker: tipo || "Comprovativos",
    titulo: `${m.direction === "ENTRADA" ? "Entrada" : "Saída"} de ${fmt(m.amount)} · ${fmtData(m.movementDate)}`,
    subtitulo: m.description || "",
    largura: "min(720px, 60vw)",
    corpo: `<div data-cpbody></div>`,
    onRender: ({ panel }) => {
      const body = panel.querySelector("[data-cpbody]");
      const desenhar = () => {
        body.innerHTML = `
          <section class="dsr-sec">
            ${
              L.length
                ? `<div class="fx2-tw"><table class="fx2-t"><thead><tr><th>Ficheiro</th><th>Tipo</th><th>Anexado</th><th></th></tr></thead><tbody>${L.map(
                    (a) => `<tr><td><a class="t3-lnk" href="${esc(url(a))}" target="_blank" rel="noopener">${ic("description")} ${esc(a.nome || "comprovativo")}</a></td>
                      <td class="t3-small">${esc(a.tipo || tipo || "")}</td>
                      <td class="t3-small fx2-mut">${a.em ? esc(fmtData(a.em)) : ""}${a.por ? ` · ${esc(a.por)}` : ""}</td>
                      <td>${ed ? `<button type="button" class="t2-mini" data-cprm="${esc(a.url)}" title="Retirar do movimento">${ic("delete")}</button>` : ""}</td></tr>`
                  ).join("")}</tbody></table></div>`
                : `<p class="fx2-mut">Este movimento ainda não tem ${esc((tipo || "comprovativo").toLowerCase())}.</p>`
            }
            ${
              ed
                ? `<div style="display:flex;gap:8px;align-items:center;margin-top:10px;flex-wrap:wrap">
                    <input type="file" data-cpfile multiple accept="application/pdf,image/*">
                    <button type="button" class="finance-btn finance-btn--sm finance-btn--primary" data-cpup>${ic("upload_file")} Anexar</button></div>`
                : ""
            }
            <p class="fcal-nota">Cada ${m.direction === "ENTRADA" ? "entrada fica com o seu comprovativo de recebimento" : "saída fica com o seu comprovativo de pagamento"}; é o que segue para o X-Soft
              (Gestão Documental). O mesmo ficheiro não se anexa duas vezes.</p>
          </section>
          <div class="dsr-foot"><button type="button" class="finance-btn" data-jlx>Fechar</button></div>`;
      };
      desenhar();
      body.addEventListener("click", async (e) => {
        const up = e.target.closest("[data-cpup]");
        const rm = e.target.closest("[data-cprm]");
        if (up) {
          const files = [...(body.querySelector("[data-cpfile]")?.files || [])];
          if (!files.length) return toast("Escolha o ficheiro.", { type: "error" });
          up.disabled = true;
          try {
            const fd = new FormData();
            files.forEach((f) => fd.append("comprovativo", f));
            const r = await apiUpload(`/finance/bank-movements/${encodeURIComponent(m.id)}/comprovativos`, fd);
            L = r.attachments || L;
            m.attachments = L;
            toast(r.repetidos ? `Anexado (${r.repetidos} já estava(m) no movimento).` : "Comprovativo anexado.", { type: "success" });
            onChange?.(L);
            desenhar();
          } catch (er) {
            toast(er.data?.message || er.message || "Não foi possível anexar.", { type: "error" });
            up.disabled = false;
          }
        } else if (rm) {
          if (!window.confirm("Retirar este comprovativo do movimento?")) return;
          try {
            const r = await apiRequest(`/finance/bank-movements/${encodeURIComponent(m.id)}/comprovativos`, { method: "DELETE", body: { url: rm.dataset.cprm } });
            L = r.attachments || [];
            m.attachments = L;
            toast("Comprovativo retirado.", { type: "success" });
            onChange?.(L);
            desenhar();
          } catch (er) {
            toast(er.data?.message || er.message || "Não foi possível retirar.", { type: "error" });
          }
        }
      });
    },
  });
}
