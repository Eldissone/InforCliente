/**
 * Configurações de Compras (protótipo `V.cpcfg`; plano v746 Fase C item 18).
 *
 * Escalões de aprovação pelo valor sem IVA (quem aprova e o mínimo de cotações), pesos do mapa
 * comparativo (Normal e Urgente), custo financeiro do crédito (% ao mês) e IVA das notas de
 * encomenda, com o histórico. Só o administrador e a direção alteram.
 * Servidor: `GET / PUT /compras/pedidos/config`.
 */

import { apiRequest } from "../../services/api.js";
import { toast } from "../ui.js";
import { esc, fmt, vazio, erro, root } from "./ui.js";

const S = { c: null, erro: null, e: null };
const AP = [
  ["comp", "Compras"],
  ["obr", "Obras / área"],
  ["dir", "Direção"],
];
const W = [
  ["preco", "Preço"],
  ["prazo", "Prazo de entrega"],
  ["cred", "Crédito / condições"],
  ["qual", "Qualidade"],
];

function desenhar() {
  const el = root();
  if (S.erro) return (el.innerHTML = erro(S.erro));
  if (!S.c) return (el.innerHTML = vazio("A carregar…"));
  const e = S.e;
  const ed = S.c.podeEditar;
  const dis = ed ? "" : " disabled";
  const soma = (k) => W.reduce((s, [w]) => s + (Number(e[k][w]) || 0), 0);
  el.innerHTML = `
    <section class="fx2-blk"><h3 class="f0-h3">Escalões de Aprovação <span class="fx2-mut t3-small">(valor sem IVA)</span></h3>
      <div class="fx2-tw"><table class="fx2-t"><thead><tr><th>Até</th><th>Aprovam</th><th class="r">Mín. cotações</th><th></th></tr></thead><tbody>${e.esc
        .map(
          (x, i) => `<tr><td>${i === e.esc.length - 1 ? '<b>acima</b>' : `<input class="finance-input" type="number" min="0" step="1000" data-esc="${i}|ate" value="${esc(x.ate)}" style="width:150px;text-align:right"${dis}>`}</td>
            <td>${AP.map(([k, l]) => `<label style="margin-right:10px"><input type="checkbox" data-escap="${i}|${k}"${x.ap.includes(k) ? " checked" : ""}${dis}> ${l}</label>`).join("")}</td>
            <td class="r"><input class="finance-input" type="number" min="1" step="1" data-esc="${i}|min" value="${esc(x.min)}" style="width:70px;text-align:right"${dis}></td>
            <td>${ed && e.esc.length > 1 ? `<button type="button" class="t2-mini" data-escdel="${i}">×</button>` : ""}</td></tr>`
        )
        .join("")}</tbody></table></div>
      ${ed ? '<button type="button" class="finance-btn finance-btn--sm" data-escadd style="margin-top:6px">＋ Escalão</button>' : ""}
      <p class="fcal-nota">As Compras submetem o mapa (conta como a aprovação delas). Segue-se sempre a validação do mapa pelo responsável das obras, coordenador
        ou diretor de produção. A Direção só entra nos escalões em que está marcada. Abaixo do mínimo de cotações pede-se justificação para avançar.</p></section>
    <section class="fx2-blk"><h3 class="f0-h3">Pesos do Mapa Comparativo</h3>
      <div class="fx2-tw"><table class="fx2-t"><thead><tr><th></th>${W.map(([, l]) => `<th class="r">${l}</th>`).join("")}<th class="r">Soma</th></tr></thead><tbody>${[
        ["pesos", "Normal"],
        ["urg", "Urgente (o prazo pesa mais)"],
      ]
        .map(
          ([k, l]) => `<tr><td><b>${l}</b></td>${W.map(([w]) => `<td class="r"><input class="finance-input" type="number" min="0" max="100" step="1" data-peso="${k}|${w}" value="${esc(e[k][w])}" style="width:70px;text-align:right"${dis}> %</td>`).join("")}
            <td class="r${Math.abs(soma(k) - 100) > 0.01 ? " f0-neg" : ""}"><b>${fmt(soma(k)).replace(/,00$/, "")} %</b></td></tr>`
        )
        .join("")}</tbody></table></div></section>
    <section class="fx2-blk"><div style="display:flex;gap:16px;flex-wrap:wrap;align-items:end">
      <label class="t3-small" style="display:flex;flex-direction:column;gap:2px">Custo financeiro do crédito (% ao mês)<input class="finance-input" type="number" min="0" max="20" step="0.1" data-k="taxaMes" value="${esc(e.taxaMes)}" style="width:120px"${dis}></label>
      <label class="t3-small" style="display:flex;flex-direction:column;gap:2px">IVA das notas de encomenda (%)<input class="finance-input" type="number" min="0" max="100" step="1" data-k="iva" value="${esc(e.iva)}" style="width:120px"${dis}></label>
      ${ed ? '<button type="button" class="finance-btn finance-btn--primary" data-cfgok style="margin-left:auto">Gravar Configurações</button>' : '<span class="fx2-mut t3-small">Só o administrador e a direção alteram as configurações.</span>'}
    </div><p class="fcal-nota">O crédito conta como «preço efetivo» no mapa: desconta-se a taxa ao mês pelos dias de crédito.</p></section>
    ${S.c.hist?.length ? `<details class="fx2-blk t3-small"><summary><b>Histórico de alterações (${S.c.hist.length})</b></summary><ul style="margin:4px 0 0 16px">${S.c.hist.map((h) => `<li>${esc(String(h.d).slice(0, 16).replace("T", " "))} · ${esc(h.por || "")} — ${esc(h.t)}</li>`).join("")}</ul></details>` : ""}`;
}

async function carregar() {
  try {
    S.c = await apiRequest("/compras/pedidos/config");
    S.e = JSON.parse(JSON.stringify({ esc: S.c.esc, pesos: S.c.pesos, urg: S.c.urg, taxaMes: S.c.taxaMes, iva: S.c.iva }));
  } catch (e) {
    S.erro = e.data?.message || e.message;
  }
  desenhar();
}

export async function render() {
  const el = root();
  el.addEventListener("change", (ev) => {
    const t = ev.target;
    const e = S.e;
    if (t.dataset.esc) {
      const [i, k] = t.dataset.esc.split("|");
      e.esc[+i][k] = Number(t.value);
    } else if (t.dataset.escap) {
      const [i, k] = t.dataset.escap.split("|");
      const L = new Set(e.esc[+i].ap);
      if (t.checked) L.add(k);
      else L.delete(k);
      e.esc[+i].ap = AP.map(([x]) => x).filter((x) => L.has(x));
    } else if (t.dataset.peso) {
      const [k, w] = t.dataset.peso.split("|");
      e[k][w] = Number(t.value);
    } else if (t.dataset.k) e[t.dataset.k] = Number(t.value);
    desenhar();
  });
  el.addEventListener("click", async (ev) => {
    const t = ev.target;
    if (t.closest("[data-escadd]")) {
      const L = S.e.esc;
      L.splice(L.length - 1, 0, { ate: (Number(L[L.length - 2]?.ate) || 0) + 500000, ap: ["comp"], min: 1 });
      return desenhar();
    }
    const d = t.closest("[data-escdel]");
    if (d) {
      S.e.esc.splice(+d.dataset.escdel, 1);
      return desenhar();
    }
    if (t.closest("[data-cfgok]")) {
      try {
        await apiRequest("/compras/pedidos/config", { method: "PUT", body: S.e });
        toast("Configurações gravadas.", { type: "success" });
        await carregar();
      } catch (er) {
        toast(er.data?.message || er.message || "Não foi possível gravar.", { type: "error" });
      }
    }
  });
  desenhar();
  await carregar();
}
