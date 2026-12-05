/**
 * P4 Mapa de Obrigações e R4 Mapa de Recebimentos — o `obMapa` do protótipo
 * (`V.fobr` e `V.frmap`).
 *
 * Uma matriz em árvore: nas linhas, o tipo de obrigação › o fornecedor › o
 * documento (a pagar), ou o cliente › a obra › o documento (a receber); nas
 * colunas, os meses do ano (ou de um semestre) ou as semanas. Clica-se numa
 * linha para a abrir. Filtros: o estado (atrasado, em aberto, pago em parte,
 * previsto ou compromisso), o período e «incluir anteriores».
 *
 * Os documentos são os do Calendário Financeiro (`/finance/calendar`): o que
 * está por pagar ou por receber, com o valor em dívida. Uma moeda de cada vez.
 */

import { apiRequest } from "../../services/api.js";
import { esc, fmt, codigoNoCabecalho, seg, vazio, erro } from "./f2Ui.js";
import { addDays, weekOf } from "./calendarioCore.js";
/** Ícone da fonte Material Symbols (em vez de símbolos de texto). */
const ic = (n, t = "") => `<span class="material-symbols-outlined fx-ic" aria-hidden="true"${t ? ` title="${t}"` : ""}>${n}</span>`;


const root = () => document.getElementById("financeRoot");
const MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
const S = { d: null, erro: null, lado: "P", F: null, abertos: new Set(), col: null };

/** v7xx: tipo de obrigação do protótipo (Impostos / Fornecedores / Pessoal), lido da origem da conta. */
function tipoObrig(x) {
  const g = `${x.grupo || ""} ${x.doc || ""}`;
  if (/imposto|\biva\b|\birt\b|\binss\b|\bppp\b|reten[cç][aã]o|\bselo\b|\bagt\b/i.test(g)) return "imp";
  if (/sal[aá]rio|pessoal|\brh\b|subs[ií]dio|ajudas? de custo|funcion[aá]rio/i.test(g)) return "pes";
  return "forn";
}
const norm = (v) => String(v || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

const ESTADOS_P = [
  ["atr", "Atrasado"],
  ["abe", "Em aberto"],
  ["pp", "Pago em parte"],
  ["comp", "Compromisso"],
];
const ESTADOS_R = [
  ["atr", "Atrasado"],
  ["abe", "Em aberto"],
  ["pp", "Recebido em parte"],
  ["prev", "Previsto"],
];

function colunas(F, hoje) {
  if (F.per === "S") {
    let d = addDays(weekOf(hoje), -14);
    return Array.from({ length: 8 }, () => {
      const k = d;
      d = addDays(d, 7);
      return k;
    });
  }
  const m0 = F.sem === "2" ? 7 : 1;
  const n = F.sem ? 6 : 12;
  return Array.from({ length: n }, (_, i) => `${F.ano}-${String(i + m0).padStart(2, "0")}`);
}

const chaveDe = (F, data) => (F.per === "S" ? weekOf(data) : data.slice(0, 7));

function caminho(x, F) {
  if (S.lado === "R") return [x.entidade || "—", x.sub || "Sem obra", x.doc || "—"];
  if (F.by === "forn") return [x.entidade || "—", x.doc || "—"];
  return [x.grupo || "Outros", x.entidade || "—", x.doc || "—"];
}

function desenhar() {
  const el = root();
  if (S.erro) return (el.innerHTML = erro(S.erro));
  if (!S.d) return (el.innerHTML = vazio("A carregar…"));
  const F = S.F;
  const { hoje, itens } = S.d;
  const q = norm(F.q).trim();
  const passaFiltros = (x) =>
    (S.lado !== "P" || !F.tipo || tipoObrig(x) === F.tipo) && (!q || norm([x.entidade, x.doc, x.grupo, x.sub].join(" ")).includes(q));
  const moedas = [...new Set(itens.filter((x) => x.lado === S.lado).map((x) => String(x.moeda || "AOA").toUpperCase()))].sort((a, b) =>
    a === "AOA" ? -1 : b === "AOA" ? 1 : a.localeCompare(b)
  );
  if (!moedas.includes(F.moeda)) F.moeda = moedas.includes("AOA") ? "AOA" : moedas[0] || "AOA";
  const K = colunas(F, hoje);
  const cols = (F.per === "M" && F.inc ? ["ant"] : []).concat(K);
  const estados = S.lado === "R" ? ESTADOS_R : ESTADOS_P;

  // A árvore: cada nó soma por coluna e no total (v633: Em Dívida por omissão, ou Valor Original).
  const valDe = (x) => (S.lado === "P" && F.mo === "orig" ? Number(x.valorOriginal || x.valor) || 0 : Number(x.valor) || 0);
  const T = { v: {}, C: {} };
  for (const x of itens) {
    if (x.lado !== S.lado || String(x.moeda || "AOA").toUpperCase() !== F.moeda || !F.est.includes(x.estado) || !x.data) continue;
    if (S.lado === "P" && /s[óo]cio/i.test(x.grupo || "")) continue; // v611: Mapa de Obrigações sem sócios
    if (!passaFiltros(x)) continue;
    let k = chaveDe(F, x.data);
    if (!K.includes(k)) {
      if (F.per === "M" && F.inc && x.data < `${K[0]}-01`) k = "ant";
      else continue;
    }
    const v = valDe(x);
    const nos = [T];
    let c = T;
    const parts = caminho(x, F);
    for (let idx = 0; idx < parts.length; idx++) {
      const p = parts[idx];
      c = c.C[p] = c.C[p] || { k: p, v: {}, C: {}, fornKey: null };
      if (S.lado === "P" && ((F.by === "forn" && idx === 0) || (F.by !== "forn" && idx === 1))) {
        c.fornKey = x.supplierId ? `id:${x.supplierId}` : `nome:${String(x.entidade || "").trim().toLowerCase()}`;
      }
      nos.push(c);
    }
    for (const n of nos) {
      n.v[k] = (n.v[k] || 0) + v;
      n.v.t = (n.v.t || 0) + v;
    }
  }
  const atual = F.per === "S" ? weekOf(hoje) : hoje.slice(0, 7);
  const rot = (k) => (k === "ant" ? "Anterior" : F.per === "S" ? `${k.slice(8, 10)}/${k.slice(5, 7)}` : MESES[Number(k.slice(5, 7)) - 1]);
  const niveis = S.lado === "P" && F.by === "forn" ? 2 : 3;
  const linhas = (n, id, nv) =>
    Object.values(n.C)
      .sort((a, b) => (b.v.t || 0) - (a.v.t || 0))
      .map((z) => {
        const key = `${id}›${z.k}`;
        const tem = Object.keys(z.C).length && nv < niveis;
        const ab = S.abertos.has(key);
        const ccLink =
          S.lado === "P" && z.fornKey && z.k !== "—" && z.k !== "Sem beneficiário"
            ? ` <a class="t3-lnk" style="font-size:11px;margin-left:6px" href="/compras/conta-corrente-fornecedores?fornecedor=${encodeURIComponent(z.fornKey)}&from=mapa-obrigacoes" data-stop title="Abrir Conta Corrente deste fornecedor">Conta Corrente ${ic("open_in_new")}</a>`
            : "";
        return `<tr class="p4-n${nv}${tem ? " fx2-k-row" : ""}"${tem ? ` data-p4ab="${esc(key)}"` : ""}>
          <td style="padding-left:${6 + (nv - 1) * 16}px">${tem ? (ab ? "▾ " : "▸ ") : ""}${esc(z.k)}${ccLink}</td>
          ${cols.map((k) => `<td class="r">${z.v[k] ? (nv === 1 ? `<b>${fmt(z.v[k])}</b>` : fmt(z.v[k])) : ""}</td>`).join("")}
          <td class="r"><b>${fmt(z.v.t || 0)}</b></td></tr>${tem && ab ? linhas(z, key, nv + 1) : ""}`;
      })
      .join("");
  const anos = [String(Number(hoje.slice(0, 4)) - 1), hoje.slice(0, 4), String(Number(hoje.slice(0, 4)) + 1)];
  const titulo = S.lado === "R" ? "Cliente / Obra" : F.by === "forn" ? "Fornecedor / Documento" : "Tipo de Obrigação";
  const corpo = linhas(T, "r", 1);
  // Cartões do protótipo: Em Dívida · Atrasado · Vence Ainda Este Mês · Próximos 30 Dias (na moeda escolhida, com o tipo e a pesquisa).
  const divida = itens.filter((x) => x.lado === S.lado && String(x.moeda || "AOA").toUpperCase() === F.moeda && x.estado !== "prev" && x.estado !== "comp" && passaFiltros(x));
  const soma = (L) => L.reduce((s, x) => s + (Number(x.valor) || 0), 0);
  const fimMes = `${hoje.slice(0, 7)}-31`;
  const d30 = addDays(hoje, 30);
  const atr = soma(divida.filter((x) => x.estado === "atr"));
  const tot = soma(divida);
  const esteMes = soma(divida.filter((x) => x.estado !== "atr" && x.data && x.data >= hoje && x.data <= fimMes));
  const prox30 = soma(divida.filter((x) => x.estado !== "atr" && x.data && x.data >= hoje && x.data <= d30));
  // Gráfico: uma barra por coluna; clicar mostra os documentos dessa coluna.
  const maxCol = Math.max(1, ...cols.map((k) => T.v[k] || 0));
  const docsCol =
    S.col && cols.includes(S.col)
      ? itens
          .filter((x) => {
            if (x.lado !== S.lado || String(x.moeda || "AOA").toUpperCase() !== F.moeda || !F.est.includes(x.estado) || !x.data || !passaFiltros(x)) return false;
            if (S.lado === "P" && /s[óo]cio/i.test(x.grupo || "")) return false;
            const k = chaveDe(F, x.data);
            return S.col === "ant" ? F.per === "M" && F.inc && x.data < `${K[0]}-01` : k === S.col;
          })
          .sort((a, b) => (a.data < b.data ? -1 : 1))
      : [];

  const periodo = F.per === "S" ? "S" : F.sem ? F.sem : "";
  el.innerHTML = `
    <div class="p4-kpis">
      <div class="p4-kpi"><span>${S.lado === "R" ? "Por Receber" : "Em Dívida"}</span><b>${fmt(tot)}</b></div>
      <div class="p4-kpi p4-kpi--bad"><span>Atrasado</span><b>${fmt(atr)}</b></div>
      <div class="p4-kpi"><span>Vence Ainda Este Mês</span><b>${fmt(esteMes)}</b></div>
      <div class="p4-kpi"><span>Próximos 30 Dias</span><b>${fmt(prox30)}</b></div>
    </div>
    <div class="cp-filtros">
      ${S.lado === "P" ? seg("p4", "tipo", F.tipo, [["", "Todas as obrigações"], ["imp", "Impostos"], ["forn", "Fornecedores"], ["pes", "Pessoal"]]) : ""}
      ${seg("p4", "ano", F.ano, anos.map((a) => [a, a]))}
      ${seg("p4", "periodo", periodo, [["", "Ano completo"], ["1", "1.º Semestre"], ["2", "2.º Semestre"], ["S", "Próximas semanas"]])}
      ${seg("p4", "rapido", F.est.join(","), S.lado === "R" ? [["atr,abe,pp,prev", "Por receber"], ["atr", "Só atrasado"], ["atr,abe,pp", "Sem previstos"]] : [["atr,abe,pp", "Por pagar"], ["atr", "Só atrasado"], ["atr,abe,pp,comp", "Todos"]])}
      <input type="search" class="finance-input p4-q" data-p4q placeholder="Procurar…" value="${esc(F.q || "")}">
    </div>
    <div class="cp-filtros">
      <span class="fx2-mut">Estado</span>
      ${estados.map(([k, l]) => `<button type="button" class="fx2-chip${F.est.includes(k) ? " on" : ""}" data-p4est="${k}">${esc(l)}</button>`).join("")}
      ${S.lado === "P" ? seg("p4", "by", F.by, [["geral", "Por tipo"], ["forn", "Por fornecedor"]]) : ""}
      ${S.lado === "P" ? seg("p4", "mo", F.mo, [["div", "Em Dívida"], ["orig", "Valor Original"]]) : ""}
      ${moedas.length > 1 ? seg("p4", "moeda", F.moeda, moedas.map((m) => [m, m])) : ""}
    </div>
    <div class="cp-filtros">
      ${F.per === "M" ? `<label class="cp-venc"><input type="checkbox" data-p4inc${F.inc ? " checked" : ""}> incluir anteriores</label>` : ""}
      <button type="button" class="finance-btn finance-btn--sm" data-p4tudo>${S.abertos.size ? "Fechar tudo" : "Expandir"}</button>
    </div>
    <section class="fx2-blk p4-graf" aria-label="Valores por ${F.per === "S" ? "semana" : "mês"}">
      ${cols
        .map((k) => {
          const v = T.v[k] || 0;
          return `<button type="button" class="p4-bar${S.col === k ? " on" : ""}${k === atual ? " now" : ""}" data-p4col="${esc(k)}" title="${esc(rot(k))}: ${fmt(v)} — clique para ver os documentos">
            <span class="p4-bar-v" style="height:${v ? Math.max(3, Math.round((v / maxCol) * 100)) : 0}%"></span><span class="p4-bar-l">${esc(rot(k))}</span></button>`;
        })
        .join("")}
    </section>
    ${
      S.col && cols.includes(S.col)
        ? `<section class="fx2-blk"><h3 class="f0-h3">${esc(rot(S.col))} · ${docsCol.length} documento(s) · ${fmt(soma(docsCol))} <button type="button" class="finance-btn finance-btn--sm" data-p4col="${esc(S.col)}">Fechar</button></h3>
            <div class="fx2-tw"><table class="fx2-t"><thead><tr><th>Vencimento</th><th>${S.lado === "R" ? "Cliente" : "Fornecedor / Entidade"}</th><th>Documento</th><th>Tipo</th><th class="r">Em dívida</th></tr></thead>
            <tbody>${docsCol.map((x) => `<tr><td>${esc(x.data.split("-").reverse().join("/"))}</td><td>${esc(x.entidade || "—")}</td><td class="fx2-mut">${esc(x.doc || "—")}</td><td class="fx2-mut">${esc(x.grupo || "")}</td><td class="r">${fmt(x.valor)}</td></tr>`).join("") || `<tr><td colspan="5" class="fx2-mut">Sem documentos.</td></tr>`}</tbody></table></div></section>`
        : ""
    }
    <section class="fx2-blk"><div class="fx2-tw"><table class="fx2-t p4-t">
      <thead><tr><th>${titulo}</th>${cols.map((k) => `<th class="r${k === atual ? " p4-now" : ""}">${rot(k)}</th>`).join("")}<th class="r">Total</th></tr></thead>
      <tbody>${corpo || `<tr><td colspan="${cols.length + 2}" class="fx2-mut">Sem valores com estes filtros.</td></tr>`}</tbody>
      <tfoot><tr class="f0-tot"><td>${S.lado === "R" ? "V. Líq. a Receber" : "Total"}</td>${cols.map((k) => `<td class="r">${T.v[k] ? fmt(T.v[k]) : ""}</td>`).join("")}<td class="r">${fmt(T.v.t || 0)}</td></tr></tfoot>
    </table></div></section>
    <p class="fcal-nota">Cada documento conta na coluna do seu vencimento, pelo valor ainda em dívida. ${
      S.lado === "R"
        ? "Os previstos são autos aprovados ainda sem fatura e autos planeados (R3)."
        : "Os compromissos são encomendas e pedidos ainda por aprovar; os impostos por pagar entram de G1."
    } O dia a dia destes documentos está no <a href="/Financeiro/calendario?ver=${S.lado === "R" ? "receber" : "pagar"}">calendário</a>.</p>`;
}

async function carregar() {
  try {
    S.d = await apiRequest("/finance/calendar");
    S.erro = null;
  } catch (e) {
    S.erro = e.message;
  }
  desenhar();
}

export async function render(meta) {
  S.lado = meta?.lado === "R" ? "R" : "P";
  codigoNoCabecalho(S.lado === "R" ? "R4" : "P4");
  const hoje = new Date().toISOString().slice(0, 10);
  S.F = {
    per: "M",
    ano: hoje.slice(0, 4),
    sem: window.innerWidth < 1600 ? (Number(hoje.slice(5, 7)) <= 6 ? "1" : "2") : "",
    inc: true,
    by: "geral",
    mo: "div",
    moeda: "AOA",
    est: S.lado === "R" ? ["atr", "abe", "pp", "prev"] : ["atr", "abe", "pp"],
    tipo: "",
    q: "",
  };
  const el = root();
  el.addEventListener("click", (e) => {
    const t = e.target;
    if (t.closest("[data-stop]")) return;
    const st = t.closest("[data-p4est]");
    if (st) {
      const k = st.dataset.p4est;
      S.F.est = S.F.est.includes(k) ? S.F.est.filter((x) => x !== k) : [...S.F.est, k];
      return desenhar();
    }
    const col = t.closest("[data-p4col]");
    if (col) {
      S.col = S.col === col.dataset.p4col ? null : col.dataset.p4col;
      return desenhar();
    }
    const b = t.closest("[data-p4]");
    if (b) {
      const [k, v] = b.dataset.p4.split("|");
      if (k === "periodo") {
        // Ano completo / 1.º / 2.º Semestre (mensal) ou Próximas semanas (semanal).
        S.F.per = v === "S" ? "S" : "M";
        S.F.sem = v === "S" ? S.F.sem : v;
      } else if (k === "rapido") S.F.est = v.split(",");
      else S.F[k] = v;
      S.abertos.clear();
      S.col = null;
      return desenhar();
    }
    const ab = t.closest("[data-p4ab]");
    if (ab) {
      const k = ab.dataset.p4ab;
      if (S.abertos.has(k)) S.abertos.delete(k);
      else S.abertos.add(k);
      return desenhar();
    }
    if (t.closest("[data-p4tudo]")) {
      if (S.abertos.size) S.abertos.clear();
      else {
        // Abre nível a nível: as linhas de baixo só existem depois de abrir as de cima.
        for (let i = 0; i < 3; i++) {
          for (const r of root().querySelectorAll("[data-p4ab]")) S.abertos.add(r.dataset.p4ab);
          desenhar();
        }
        return;
      }
      desenhar();
    }
  });
  let tq = null;
  el.addEventListener("input", (e) => {
    if (e.target.dataset.p4q === undefined) return;
    S.F.q = e.target.value;
    clearTimeout(tq);
    tq = setTimeout(() => {
      const pos = e.target.selectionStart;
      desenhar();
      const n = root().querySelector("[data-p4q]");
      if (n) {
        n.focus();
        n.setSelectionRange(pos, pos);
      }
    }, 250);
  });
  el.addEventListener("change", (e) => {
    if (e.target.dataset.p4inc === undefined) return;
    S.F.inc = e.target.checked;
    desenhar();
  });
  desenhar();
  await carregar();
}
