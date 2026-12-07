/**
 * Plano v746 Frota fase 2 (protótipo v656 «Baremes da Frota»): o custo de cada viatura por dia
 * (ou por hora, nas máquinas e equipamentos), calculado pelos custos reais dos últimos 12 meses,
 * ao lado do barem em vigor. Revisão semestral; alerta quando o calculado varia mais de 10 %.
 *
 *   parado       = (amortização + seguro + taxas) ÷ dias de trabalho
 *   em movimento = parado + manutenção ÷ dias + combustível por dia
 */

import { apiRequest } from "../../services/api.js";
import { toast } from "../ui.js";
import { abrirPainel } from "./painel.js";
import { can } from "../permissions.js";
import { esc, fmt, fmtData, kpis, vazio, erro } from "../finance/f2Ui.js";
import { norm } from "../compras/ui.js";

const S = { d: null, f: "todas", q: "", sel: new Set() };
const root = () => document.getElementById("financeRoot");
const pill = (t, tom) => `<span class="fcal-pill fcal-pill--${tom === "neu" ? "slate" : tom}">${esc(t)}</span>`;
const podeEditar = () => can("frota", "edit");
const TIP = { VIATURA: "Viatura", TRACTOR: "Tractor", TRAILER: "Trailer", MAQUINA: "Máquina", EQUIPAMENTO: "Equipamento" };
const FILTROS = [
  ["todas", "Todas"],
  ["var", "Variação > 10 %"],
  ["sem", "Sem barem"],
  ["sem6", "Revisão em atraso"],
  ["ok", "Em dia"],
];

async function carregar() {
  try {
    S.d = await apiRequest("/fleet/baremes");
    const ids = new Set(S.d.items.map((x) => x.id));
    S.sel = new Set([...S.sel].filter((i) => ids.has(i)));
  } catch (e) {
    S.d = null;
    root().innerHTML = erro(e.message || "erro");
    return;
  }
  desenhar();
}

function lista() {
  const q = norm(S.q);
  return (S.d?.items || []).filter((x) => (S.f === "todas" || x.estado.k === S.f) && (!q || norm(`${x.matricula} ${x.nome} ${TIP[x.tipologia] || ""}`).includes(q)));
}

function linha(x) {
  const c = x.calc;
  const v = x.vigor;
  const dif = x.estado.dif;
  const ed = podeEditar();
  return `<tr>
    ${ed ? `<td><input type="checkbox" data-bmsel="${esc(x.id)}" ${S.sel.has(x.id) ? "checked" : ""} ${c.custo > 0 ? "" : "disabled"}></td>` : ""}
    <td><a href="/frota/viatura?id=${esc(x.id)}"><b>${esc(x.matricula || "—")}</b></a><div class="fx2-mut">${esc(x.nome || "")} · ${esc(TIP[x.tipologia] || x.tipologia || "")}</div></td>
    <td class="r">${v?.custo ? `${fmt(v.custo)}<div class="fx2-mut">/${esc(v.un || c.un)} · parado ${fmt(v.parado)}</div>` : "—"}</td>
    <td class="r"><b>${c.custo > 0 ? fmt(c.custo) : "—"}</b><div class="fx2-mut">/${esc(c.un)} · parado ${fmt(c.parado)}</div>${c.falta.length ? `<div class="fx2-mut" style="color:var(--fx-bad,#b42318)">falta: ${esc(c.falta.join(", "))}</div>` : ""}</td>
    <td class="r">${dif === null || dif === undefined ? "—" : `${dif > 0 ? "+" : ""}${Math.round(dif * 100)}%`}</td>
    <td>${v?.d ? `${fmtData(v.d)}<div class="fx2-mut">${esc(v.por || "")}</div>` : "—"}</td>
    <td>${pill(x.estado.l, x.estado.c)}</td>
    <td class="r"><button type="button" class="finance-btn" data-bmver="${esc(x.id)}">Detalhe</button>${ed && c.custo > 0 ? ` <button type="button" class="finance-btn finance-btn--primary" data-bmapr="${esc(x.id)}">Aprovar</button>` : ""}</td>
  </tr>`;
}

function desenhar() {
  const el = root();
  if (!S.d) {
    el.innerHTML = vazio("A carregar…");
    return;
  }
  const n = S.d.contagem;
  const L = lista();
  const ed = podeEditar();
  el.innerHTML = `
    ${kpis([
      { tom: "bad", titulo: "Variação > 10 %", valor: n.var, nota: "rever o barem" },
      { tom: "warn", titulo: "Sem barem aprovado", valor: n.sem, nota: "aprovar o calculado" },
      { tom: "warn", titulo: "Revisão em atraso", valor: n.sem6, nota: "mais de 6 meses" },
      { tom: "good", titulo: "Em dia", valor: n.ok, nota: `${S.d.items.length} viatura(s) ativas` },
    ])}
    <section class="fx2-blk">
      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:10px">
        <span class="finance-seg">${FILTROS.map(([k, l]) => `<button type="button" class="${S.f === k ? "active" : ""}" data-bmf="${k}">${esc(l)}</button>`).join("")}</span>
        <input type="search" class="finance-input" data-q placeholder="Pesquisar matrícula ou modelo" value="${esc(S.q)}" style="max-width:260px">
        <span style="flex:1"></span>
        <button type="button" class="finance-btn" data-bmrec>↻ Recalcular</button>
        ${ed ? `<button type="button" class="finance-btn finance-btn--primary" data-bmaprsel ${S.sel.size ? "" : "disabled"}>Aprovar o calculado${S.sel.size ? ` (${S.sel.size})` : ""}</button>` : ""}
      </div>
      <p class="fx2-mut" style="margin:0 0 10px">Calculado com os custos dos últimos 12 meses: amortização, seguro e taxas (parado) mais manutenção e combustível (em movimento). Máquinas e equipamentos por hora (8 h por dia). Valores sem IVA.</p>
      ${
        L.length
          ? `<div class="fx2-tw"><table class="fx2-t"><thead><tr>${ed ? `<th><input type="checkbox" data-bmtodas></th>` : ""}<th>Viatura</th><th class="r">Em vigor</th><th class="r">Calculado</th><th class="r">Dif.</th><th>Última revisão</th><th>Estado</th><th></th></tr></thead><tbody>${L.map(linha).join("")}</tbody></table></div>`
          : vazio(S.d.items.length ? "Nenhuma viatura neste filtro." : "Ainda não há viaturas ativas.")
      }
    </section>`;
}

function detalhe(id) {
  const x = S.d.items.find((i) => i.id === id);
  if (!x) return;
  const c = x.calc;
  const d = c.detalhe;
  const cont = x.cont || {};
  const ed = podeEditar();
  const kv = (l, v) => `<tr><td class="fx2-mut">${esc(l)}</td><td class="r">${v}</td></tr>`;
  const campo = (k, l, val, tipo = "number", extra = "") => `<label class="finance-field"><span>${esc(l)}</span><input class="finance-input" type="${tipo}" data-bmc="${k}" value="${esc(val ?? "")}" ${extra} ${ed ? "" : "disabled"}></label>`;
  const hist = (x.vigor?.hist || []).slice().reverse();
  abrirPainel({
    title: `Barem — ${x.matricula || ""}`,
    subtitle: `${x.nome || ""} · ${TIP[x.tipologia] || x.tipologia || ""} · por ${c.un.toLowerCase()}`,
    width: 720,
    primaryLabel: ed ? "Guardar dados" : "",
    contentHtml: `
      ${c.falta.length ? `<div class="fr-al fr-al--warn" style="margin-bottom:10px">Dados em falta para o cálculo: <b>${esc(c.falta.join(", "))}</b>.</div>` : ""}
      <h4>Cálculo (últimos 12 meses)</h4>
      <table class="fx2-t"><tbody>
        ${kv("Amortização anual", `${fmt(d.amortAnual)} <span class="fx2-mut">(${fmt(d.valor)} × ${100 - d.resid}% ÷ ${d.vida} anos)</span>`)}
        ${kv("Amortização acumulada / valor líquido", `${fmt(d.amortAcum)} / ${fmt(d.valorLiquido)}`)}
        ${kv("Seguro anual", fmt(d.seguro))}
        ${kv("Taxas e documentos", fmt(d.taxas))}
        ${kv("Manutenção", fmt(d.manutencao))}
        ${kv("Combustível por dia", `${fmt(d.combDia)} <span class="fx2-mut">(${d.consumo} ${c.un === "Hora" ? "L/h" : "L/100 km"} × ${d.kmDia} ${c.un === "Hora" ? "h" : "km"} × ${fmt(d.precoL)}/L)</span>`)}
        ${kv("Dias de trabalho por ano", d.dias)}
        ${kv(`Parado / ${c.un.toLowerCase()}`, fmt(c.parado))}
        ${kv(`Em movimento / ${c.un.toLowerCase()}`, `<b>${fmt(c.custo)}</b>`)}
        ${kv("Em vigor", x.vigor?.custo ? `${fmt(x.vigor.custo)} (parado ${fmt(x.vigor.parado)}) desde ${fmtData(x.vigor.d)}` : "—")}
      </tbody></table>
      <h4>Dados contabilísticos</h4>
      <div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px">
        ${campo("valor", "Valor de aquisição (sem IVA)", x.acquisitionValue, "number", 'min="0" step="0.01"')}
        ${campo("dataAquisicao", "Data de aquisição", cont.dataAquisicao, "date")}
        ${campo("vida", `Vida útil (anos) — por defeito ${S.d.vida[x.tipologia] || 5}`, cont.vida, "number", 'min="1" max="50"')}
        ${campo("resid", "Valor residual (%) — por defeito 10", cont.resid, "number", 'min="0" max="100"')}
        ${campo("consumo", c.un === "Hora" ? "Consumo de referência (L/h)" : "Consumo de referência (L/100 km)", x.refConsumption, "number", 'min="0" step="0.1"')}
        ${campo("kmDia", c.un === "Hora" ? "Horas por dia — por defeito 8" : "Km por dia — por defeito 100", cont.kmDia, "number", 'min="0"')}
        ${campo("dias", `Dias de trabalho por ano — por defeito ${S.d.dias}`, cont.dias, "number", 'min="1" max="366"')}
        ${campo("precoL", "Preço do litro — por defeito o último abastecimento", cont.precoL, "number", 'min="0" step="0.01"')}
      </div>
      <p class="fx2-mut">Sem consumo de referência, usa o consumo médio dos abastecimentos (de depósito cheio a depósito cheio).</p>
      ${hist.length ? `<h4>Histórico</h4><ul class="fx2-mut" style="padding-left:18px;margin:0">${hist.map((h) => `<li>${fmtData(h.d)} · ${esc(h.por || "")} — ${esc(h.t)}</li>`).join("")}</ul>` : ""}`,
    onPrimary: async ({ panel, close }) => {
      const body = {};
      panel.querySelectorAll("[data-bmc]").forEach((i) => (body[i.dataset.bmc] = i.value));
      try {
        await apiRequest(`/fleet/baremes/${encodeURIComponent(x.id)}/dados`, { method: "PATCH", body });
        toast("Dados guardados. O barem calculado foi atualizado.", { type: "success" });
        close();
        await carregar();
      } catch (e) {
        toast(e.message || "Não foi possível guardar.", { type: "error" });
      }
    },
  });
}

function aprovar(ids) {
  const L = S.d.items.filter((x) => ids.includes(x.id) && x.calc.custo > 0);
  if (!L.length) return toast("Nenhuma viatura com barem calculado.", { type: "error" });
  abrirPainel({
    title: L.length === 1 ? `Aprovar o barem — ${L[0].matricula}` : `Aprovar o barem de ${L.length} viaturas`,
    subtitle: "O calculado passa a ser o barem em vigor; o anterior fica no histórico da viatura.",
    width: 560,
    primaryLabel: "Aprovar",
    contentHtml: `
      <div class="fx2-tw"><table class="fx2-t"><thead><tr><th>Viatura</th><th class="r">Em vigor</th><th class="r">Novo</th></tr></thead><tbody>${L.map((x) => `<tr><td>${esc(x.matricula)}</td><td class="r">${x.vigor?.custo ? fmt(x.vigor.custo) : "—"}</td><td class="r"><b>${fmt(x.calc.custo)}</b>/${esc(x.calc.un)}</td></tr>`).join("")}</tbody></table></div>
      <label class="finance-field" style="margin-top:10px"><span>Nota (opcional)</span><input class="finance-input" data-bmnota placeholder="Ex.: revisão semestral"></label>`,
    onPrimary: async ({ panel, close }) => {
      try {
        const r = await apiRequest("/fleet/baremes/aprovar", { method: "POST", body: { ids: L.map((x) => x.id), nota: panel.querySelector("[data-bmnota]").value } });
        toast(`${r.aprovados} barem(ns) aprovado(s).`, { type: "success" });
        S.sel.clear();
        close();
        await carregar();
      } catch (e) {
        toast(e.message || "Não foi possível aprovar.", { type: "error" });
      }
    },
  });
}

export async function render() {
  const el = root();
  el.addEventListener("input", (e) => {
    if (e.target.dataset.q === undefined) return;
    S.q = e.target.value;
    const pos = e.target.selectionStart;
    desenhar();
    const i = root().querySelector("[data-q]");
    i?.focus();
    i?.setSelectionRange(pos, pos);
  });
  el.addEventListener("change", (e) => {
    const t = e.target;
    if (t.dataset.bmsel) {
      t.checked ? S.sel.add(t.dataset.bmsel) : S.sel.delete(t.dataset.bmsel);
      return desenhar();
    }
    if (t.dataset.bmtodas !== undefined) {
      lista().filter((x) => x.calc.custo > 0).forEach((x) => (t.checked ? S.sel.add(x.id) : S.sel.delete(x.id)));
      desenhar();
    }
  });
  el.addEventListener("click", (e) => {
    const t = e.target;
    const f = t.closest("[data-bmf]");
    if (f) {
      S.f = f.dataset.bmf;
      return desenhar();
    }
    if (t.closest("[data-bmrec]")) return carregar().then(() => toast("Baremes recalculados.", { type: "success" }));
    if (t.closest("[data-bmaprsel]")) return aprovar([...S.sel]);
    const a = t.closest("[data-bmapr]");
    if (a) return aprovar([a.dataset.bmapr]);
    const v = t.closest("[data-bmver]");
    if (v) return detalhe(v.dataset.bmver);
  });
  desenhar();
  await carregar();
}
