/**
 * S5 Ferramentas e Equipamentos (protótipo; plano v746, Fase B item 16).
 *
 * Cada unidade (ferramenta, equipamento) com o local (armazém ou obra), o responsável, o estado e o
 * histórico. Ações: Transferir (para um armazém ou uma obra, com o responsável), Avaria, Reparada
 * e Baixa (abatida ou perdida / roubada — sempre com o motivo). Filtros Em uso · Avariadas ·
 * Abatidas · Todas. Servidor: `GET /compras-stock/ferramentas`, `POST /compras-stock/ferramentas/:id/acao`.
 * As unidades registam-se na entrada de ferramentas (Stock) — cada uma com o seu código / n.º de série.
 */

import { apiRequest } from "../../services/api.js";
import { toast } from "../ui.js";
import { can } from "../permissions.js";
import { esc, fmtData, vazio, erro, root, chip, norm, pesquisa, ligar, select } from "./ui.js";
import { abrirLateral } from "../finance/janelaLateral.js";

const S = { d: null, erro: null, g: "uso", q: "", local: "" };
const pode = () => can("ferramentas", "edit") || can("stock", "manage");
const TOM = { uso: "good", avariadas: "warn", abatidas: "slate" };

function desenhar() {
  const el = root();
  if (S.erro) return (el.innerHTML = erro(S.erro));
  if (!S.d) return (el.innerHTML = vazio("A carregar…"));
  const { items, contagem } = S.d;
  const q = norm(S.q).trim();
  const locais = [...new Set(items.map((i) => i.local))].sort((a, b) => a.localeCompare(b, "pt"));
  const L = items.filter((i) => (S.g === "todas" || i.grupo === S.g) && (!S.local || i.local === S.local) && (!q || norm([i.codigo, i.serie, i.produto, i.local, i.responsavel].join(" ")).includes(q)));
  const ed = pode();
  el.innerHTML = `
    <div class="fcal-filtros" style="align-items:center">
      ${chip("g", "uso", S.g, "Em uso", contagem.uso)}
      ${chip("g", "avariadas", S.g, "Avariadas", contagem.avariadas)}
      ${chip("g", "abatidas", S.g, "Abatidas", contagem.abatidas)}
      ${chip("g", "todas", S.g, "Todas", contagem.todas)}
      ${pesquisa(S, "código, n.º de série, ferramenta, responsável…")}
      ${select("local", S.local, locais.map((l) => [l, l]), "Todos os locais")}
    </div>
    ${
      L.length
        ? `<div class="fx2-tw"><table class="fx2-t"><thead><tr><th>Código</th><th>Ferramenta / Equipamento</th><th>Local</th><th>Responsável</th><th>Estado</th><th>Desde</th><th>Nota</th><th></th></tr></thead><tbody>${L.map(
            (i) => `<tr${i.grupo === "abatidas" ? ' style="opacity:.6"' : ""}><td class="fx2-mut">${esc(i.codigo || "—")}${i.serie && i.serie !== i.codigo ? `<div class="t3-small">n.º ${esc(i.serie)}</div>` : ""}</td>
              <td><b>${esc(i.produto)}</b></td><td>${esc(i.local)}</td><td>${esc(i.responsavel || "—")}</td>
              <td><span class="fcal-pill fcal-pill--${TOM[i.grupo]}">${esc(i.estadoLbl)}</span></td><td class="t3-small">${fmtData(i.desde)}</td>
              <td class="t3-small fx2-mut" title="${esc(i.nota || "")}">${esc(String(i.nota || "").slice(0, 40))}</td>
              <td style="white-space:nowrap">${i.historico.length ? `<button type="button" class="t2-mini" data-ferh="${esc(i.id)}" title="Histórico">histórico (${i.historico.length})</button> ` : ""}${
                ed && i.grupo !== "abatidas"
                  ? `<button type="button" class="finance-btn finance-btn--sm" data-fer="${esc(i.id)}|TRANSFERIR">⇄ Transferir</button> ${
                      i.grupo === "avariadas" ? `<button type="button" class="finance-btn finance-btn--sm" data-fer="${esc(i.id)}|REPARADA">✓ Reparada</button>` : `<button type="button" class="finance-btn finance-btn--sm" data-fer="${esc(i.id)}|AVARIA">Avaria</button>`
                    } <button type="button" class="finance-btn finance-btn--sm" data-fer="${esc(i.id)}|BAIXA">Baixa</button>`
                  : ""
              }</td></tr>`
          ).join("")}</tbody></table></div>`
        : vazio(items.length ? "Nada com estes filtros." : "Ainda não há unidades registadas (as ferramentas registam-se na entrada, uma a uma).")
    }
    <p class="fcal-nota">Transferências entre o armazém e as obras não são custo. As ferramentas e os equipamentos comprados registam-se também no
      <a href="/Financeiro/imobilizado">Imobilizado</a> quando são bens duradouros. Uma unidade abatida ou perdida não volta a movimentar-se.</p>`;
}

function abrirAcao(item, acao) {
  const T = { TRANSFERIR: "⇄ Transferir", AVARIA: "Registar avaria", REPARADA: "Reparada — volta ao serviço", BAIXA: "Dar baixa" }[acao];
  const o = { destino: "ARM", armazemId: "", obraId: "", responsavel: item.responsavel || "", motivo: "", tipoBaixa: "ABATIDA" };
  abrirLateral({
    kicker: "Ferramentas e Equipamentos",
    titulo: `${T} · ${item.produto}`,
    subtitulo: `${item.codigo ? `${item.codigo} · ` : ""}${item.local}${item.responsavel ? ` · ${item.responsavel}` : ""}`,
    largura: "min(620px, 60vw)",
    corpo: `<div data-ferb></div>`,
    onRender: ({ panel, close }) => {
      const b = panel.querySelector("[data-ferb]");
      const desenharF = () => {
        const arm = S.d.armazens.filter((a) => a.type !== "SITE");
        b.innerHTML = `<section class="dsr-sec"><div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
          ${
            acao === "TRANSFERIR"
              ? `<label><span>Para</span><select class="finance-input" data-fk="destino"><option value="ARM"${o.destino === "ARM" ? " selected" : ""}>Um armazém</option><option value="OBRA"${o.destino === "OBRA" ? " selected" : ""}>Uma obra</option></select></label>
                 ${o.destino === "ARM" ? `<label><span>Armazém *</span><select class="finance-input" data-fk="armazemId"><option value="">— escolher —</option>${arm.map((a) => `<option value="${esc(a.id)}"${o.armazemId === a.id ? " selected" : ""}>${esc(a.name)}</option>`).join("")}</select></label>` : `<label><span>Obra *</span><select class="finance-input" data-fk="obraId"><option value="">— escolher —</option>${S.d.obras.map((x) => `<option value="${esc(x.id)}"${o.obraId === x.id ? " selected" : ""}>${esc(x.referencia || x.code)} · ${esc(x.name)}</option>`).join("")}</select></label>`}
                 <label style="grid-column:1/-1"><span>Responsável</span><input class="finance-input" data-fk="responsavel" value="${esc(o.responsavel)}" placeholder="quem fica com a ferramenta"></label>`
              : ""
          }
          ${acao === "BAIXA" ? `<label><span>Tipo de baixa</span><select class="finance-input" data-fk="tipoBaixa"><option value="ABATIDA">Abatida (fim de vida, sem reparação)</option><option value="PERDIDA"${o.tipoBaixa === "PERDIDA" ? " selected" : ""}>Perdida / roubada</option></select></label>` : ""}
          <label style="grid-column:1/-1"><span>${acao === "AVARIA" ? "Descrição da avaria *" : acao === "BAIXA" ? "Motivo *" : "Observações"}</span><input class="finance-input" data-fk="motivo" value="${esc(o.motivo)}"></label>
          </div></section><p class="dsr-err" data-ferr></p>
          <div class="dsr-foot"><button type="button" class="finance-btn" data-jlx>Fechar</button><button type="button" class="finance-btn finance-btn--primary" data-ferok>Gravar</button></div>`;
      };
      desenharF();
      b.addEventListener("input", (e) => {
        const k = e.target.dataset.fk;
        if (k && e.target.tagName === "INPUT") o[k] = e.target.value;
      });
      b.addEventListener("change", (e) => {
        const k = e.target.dataset.fk;
        if (!k || e.target.tagName === "INPUT") return;
        o[k] = e.target.value;
        desenharF();
      });
      b.addEventListener("click", async (e) => {
        if (!e.target.closest("[data-ferok]")) return;
        try {
          await apiRequest(`/compras-stock/ferramentas/${encodeURIComponent(item.id)}/acao`, {
            method: "POST",
            body: { acao, armazemId: o.destino === "ARM" ? o.armazemId : "", obraId: o.destino === "OBRA" ? o.obraId : "", responsavel: o.responsavel, motivo: o.motivo, tipoBaixa: o.tipoBaixa },
          });
          toast("Gravado.", { type: "success" });
          close();
          await carregar();
        } catch (er) {
          b.querySelector("[data-ferr]").textContent = er.data?.message || er.message || "Não foi possível gravar.";
        }
      });
    },
  });
}

function abrirHistorico(item) {
  abrirLateral({
    kicker: "Ferramentas e Equipamentos",
    titulo: `Histórico · ${item.produto}`,
    largura: "min(620px, 60vw)",
    corpo: `<section class="dsr-sec"><ul style="margin:0;padding-left:16px">${item.historico.map((h) => `<li style="margin-bottom:4px"><b>${esc(h.a)}</b> — ${esc(h.t || "")} <span class="fx2-mut t3-small">${esc(String(h.d).slice(0, 16).replace("T", " "))} · ${esc(h.por || "")}</span></li>`).join("")}</ul></section><div class="dsr-foot"><button type="button" class="finance-btn" data-jlx>Fechar</button></div>`,
  });
}

async function carregar() {
  try {
    S.d = await apiRequest("/compras-stock/ferramentas");
    S.erro = null;
  } catch (e) {
    S.erro = e.data?.message || e.message;
  }
  desenhar();
}

export async function render() {
  ligar(S, desenhar);
  root().addEventListener("click", (e) => {
    const b = e.target.closest("[data-fer]");
    if (b) {
      const [id, acao] = b.dataset.fer.split("|");
      return abrirAcao(S.d.items.find((x) => x.id === id), acao);
    }
    const h = e.target.closest("[data-ferh]");
    if (h) abrirHistorico(S.d.items.find((x) => x.id === h.dataset.ferh));
  });
  desenhar();
  await carregar();
}
