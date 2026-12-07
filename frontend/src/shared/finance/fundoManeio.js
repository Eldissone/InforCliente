/**
 * T4 Fundo de Maneio — o `V.ffm` do protótipo: por cartão, o dinheiro que lá
 * entrou, o que se gastou, o que está por gastar (pedidos aprovados ainda por
 * pagar), o saldo e a sobra livre.
 *
 * Protótipo v746: vista «Por Obra» e filtro por obra. Por obra contam só os
 * movimentos de cada cartão **dentro do período de cada alocação** a essa obra
 * (o `/finance/card-allocations` já devolve o carregado e o gasto assim).
 */

import { apiRequest } from "../../services/api.js";
import { esc, fmt, fmtData, codigoNoCabecalho, kpis, vazio, erro, seg } from "./f2Ui.js";

const root = () => document.getElementById("financeRoot");
const S = { d: null, aloc: [], erro: null, v: "c", obra: "", aberta: "" };

const nomeObra = (p) => (p ? [p.code, p.name].filter(Boolean).join(" · ") : "");
const cartaoDe = (c) => (c ? [c.bank, c.label, c.lastDigits ? `•${c.lastDigits}` : ""].filter(Boolean).join(" ") : "—");

/** As obras que têm (ou tiveram) cartões alocados, por nome. */
function obrasComCartoes() {
  const M = new Map();
  S.aloc.forEach((a) => a.project && M.set(a.project.id, nomeObra(a.project)));
  return [...M.entries()].sort((a, b) => a[1].localeCompare(b[1], "pt"));
}

/** Por obra: as alocações, o carregado e o gasto no período de cada uma e o saldo dos cartões que lá estão agora. */
export function resumoPorObra(alocacoes, cartoes, soObra = "") {
  const saldo = new Map((cartoes || []).map((c) => [c.id, c]));
  const G = new Map();
  (alocacoes || []).forEach((a) => {
    if (!a.project || (soObra && a.project.id !== soObra)) return;
    const g = G.get(a.project.id) || { id: a.project.id, obra: nomeObra(a.project), A: [], cartoes: new Set(), carregado: 0, gasto: 0, saldo: 0, emCurso: new Set() };
    g.A.push(a);
    g.cartoes.add(cartaoDe(a.card));
    g.carregado += Number(a.carregado) || 0;
    g.gasto += Number(a.gasto) || 0;
    if (!a.endDate && !g.emCurso.has(a.cardId)) {
      g.emCurso.add(a.cardId);
      const c = saldo.get(a.cardId);
      if (c && c.moeda === "AOA") g.saldo += Number(c.saldo) || 0;
    }
    G.set(a.project.id, g);
  });
  return [...G.values()].sort((a, b) => a.obra.localeCompare(b.obra, "pt"));
}

function barra() {
  const O = obrasComCartoes();
  return `<div class="fx2-flt" style="display:flex;gap:8px;align-items:end;flex-wrap:wrap;margin:0 0 10px">
    ${seg("ffm", "v", S.v, [["c", "Por Cartão"], ["o", "Por Obra"]])}
    <label class="t3-small" style="display:flex;flex-direction:column;gap:2px">Obra
      <select class="finance-input" data-ffm-obra style="min-width:220px"><option value="">Todas</option>${O.map(([id, n]) => `<option value="${esc(id)}"${S.obra === id ? " selected" : ""}>${esc(n)}</option>`).join("")}</select>
    </label>
    ${S.obra || S.aberta ? `<button type="button" class="finance-btn finance-btn--sm" data-ffm="x|1">✕ Limpar</button>` : ""}
  </div>`;
}

function vistaCartoes() {
  // Uma moeda de cada vez: os totais de cima são só dos cartões em kwanzas.
  const naObra = S.obra ? new Set(S.aloc.filter((a) => a.project?.id === S.obra).map((a) => a.cardId)) : null;
  const L = S.d.items.filter((x) => !naObra || naObra.has(x.id));
  const aoa = L.filter((x) => x.moeda === "AOA");
  const soma = (k) => aoa.reduce((s, x) => s + x[k], 0);
  return `
    ${kpis([
      { tom: "neu", titulo: "Transferido", valor: fmt(soma("transferido")), nota: "para os cartões (AOA)" },
      { tom: "warn", titulo: "Gasto", valor: fmt(soma("gasto")), nota: "saídas dos cartões" },
      { tom: "blue", titulo: "Por Gastar", valor: fmt(soma("porGastar")), nota: "pedidos aprovados por pagar" },
      { tom: soma("sobra") < 0 ? "bad" : "good", titulo: "Sobra Livre", valor: fmt(soma("sobra")), nota: `saldo ${fmt(soma("saldo"))} − por gastar` },
    ])}
    ${
      L.length
        ? `<div class="fx2-tw"><table class="fx2-t t746">
      <thead><tr><th>Cartão</th><th>Obra / Local</th><th>Responsável</th><th>Último Movimento</th><th class="r">Transferido</th><th class="r">Gasto</th><th class="r">Por Gastar</th><th class="r">Saldo no Cartão</th><th class="r">Sobra Livre</th></tr></thead>
      <tbody>${L.map(
        (x) => `<tr>
          <td><b>${esc(x.cartao)}</b>${x.fundo ? `<div class="fx2-mut">${esc(x.fundo)}</div>` : ""}</td>
          <td class="fx2-mut">${esc(x.obra)}</td><td>${esc(x.responsavel || "—")}</td>
          <td>${x.ultimo ? fmtData(x.ultimo) : "—"}</td>
          <td class="r">${fmt(x.transferido)}</td><td class="r">${fmt(x.gasto)}</td><td class="r">${fmt(x.porGastar)}</td>
          <td class="r">${fmt(x.saldo)}${x.moeda !== "AOA" ? ` <small class="fx2-mut">${esc(x.moeda)}</small>` : ""}</td>
          <td class="r${x.sobra < 0 ? " f0-neg" : ""}"><b>${fmt(x.sobra)}</b></td></tr>`
      ).join("")}</tbody></table></div>`
        : vazio(S.obra ? "Nenhum cartão foi alocado a esta obra." : "Não há cartões ativos.")
    }
    <p class="fcal-nota">Transferido = carregamentos do fundo e entradas do extrato do cartão. Gasto = utilizações do fundo e saídas do extrato
      (sem operações anuladas). Por gastar = pedidos extra aprovados, a pagar por este cartão (ou pelo seu fundo). Sobra livre = saldo − por gastar.
      ${S.obra ? "Com uma obra escolhida, aparecem os cartões que já lhe foram alocados (os totais são os do cartão todo; o período da obra está na vista «Por Obra»). " : ""}
      Os movimentos tratam-se na <a href="/Financeiro/conciliacao">Conciliação Bancária</a>; a quem está entregue cada cartão em
      <a href="/Financeiro/contas-cartoes">Contas e Cartões</a>.</p>`;
}

function vistaObras() {
  if (S.aberta) return detalheObra(S.aberta);
  const R = resumoPorObra(S.aloc, S.d.items, S.obra);
  const tot = (k) => R.reduce((s, r) => s + r[k], 0);
  return `
    ${
      R.length
        ? `<div class="fx2-tw"><table class="fx2-t t746">
      <thead><tr><th>Obra</th><th>Cartões</th><th class="c">Alocações</th><th class="r">Carregado</th><th class="r">Gasto</th><th class="r">Saldo nos Cartões</th></tr></thead>
      <tbody>${R.map(
        (r) => `<tr data-ffm="ob|${esc(r.id)}" style="cursor:pointer" title="Ver as alocações desta obra">
          <td><b>${esc(r.obra)}</b></td><td class="fx2-mut" title="${esc([...r.cartoes].join(", "))}">${esc([...r.cartoes].join(", "))}</td>
          <td class="c">${r.A.length}</td><td class="r">${fmt(r.carregado)}</td><td class="r">${fmt(r.gasto)}</td><td class="r"><b>${fmt(r.saldo)}</b></td></tr>`
      ).join("")}</tbody>
      <tfoot><tr><td colspan="3"><b>Total</b></td><td class="r"><b>${fmt(tot("carregado"))}</b></td><td class="r"><b>${fmt(tot("gasto"))}</b></td><td class="r"><b>${fmt(tot("saldo"))}</b></td></tr></tfoot></table></div>`
        : vazio("Nenhum cartão alocado a obras.")
    }
    <p class="fcal-nota">Carregado e Gasto contam só os movimentos de cada cartão entre a entrega e a devolução (o período de cada alocação à obra).
      Saldo nos Cartões = o saldo atual dos cartões (em kwanzas) que ainda estão nessa obra.</p>`;
}

function detalheObra(id) {
  const A = S.aloc.filter((a) => a.project?.id === id);
  const nome = nomeObra(A[0]?.project) || "Obra";
  return `<div style="margin:0 0 8px"><button type="button" class="finance-btn finance-btn--sm" data-ffm="ob|">‹ Todas as Obras</button> <b>${esc(nome)}</b></div>
    <div class="fx2-tw"><table class="fx2-t t746">
      <thead><tr><th>Cartão</th><th>Responsável</th><th class="c">Entrega</th><th class="c">Devolução</th><th class="c">Dias</th><th class="r">Carregado</th><th class="r">Gasto</th><th class="c">Estado</th></tr></thead>
      <tbody>${A.map(
        (a) => `<tr><td><b>${esc(cartaoDe(a.card))}</b></td><td>${esc(a.responsible || "—")}</td><td class="c">${fmtData(a.startDate)}</td>
          <td class="c">${a.endDate ? fmtData(a.endDate) : "—"}</td><td class="c">${a.dias ?? "—"}</td>
          <td class="r">${fmt(a.carregado)}</td><td class="r">${fmt(a.gasto)}</td>
          <td class="c">${a.endDate ? '<span class="fcal-pill fcal-pill--slate">Devolvido</span>' : '<span class="fcal-pill fcal-pill--warn">Alocado</span>'}</td></tr>`
      ).join("")}</tbody>
      <tfoot><tr><td colspan="5"><b>Total</b></td><td class="r"><b>${fmt(A.reduce((s, a) => s + (Number(a.carregado) || 0), 0))}</b></td><td class="r"><b>${fmt(A.reduce((s, a) => s + (Number(a.gasto) || 0), 0))}</b></td><td></td></tr></tfoot>
    </table></div>`;
}

function desenhar() {
  const el = root();
  if (S.erro) return (el.innerHTML = erro(S.erro));
  if (!S.d) return (el.innerHTML = vazio("A carregar…"));
  el.innerHTML = barra() + (S.v === "o" ? vistaObras() : vistaCartoes());
}

let ligado = false;
function ligar() {
  if (ligado) return;
  ligado = true;
  const el = root();
  el.addEventListener("click", (e) => {
    const b = e.target.closest("[data-ffm]");
    if (!b) return;
    const [k, v] = String(b.dataset.ffm).split("|");
    if (k === "v") {
      S.v = v;
      S.aberta = "";
    } else if (k === "ob") {
      S.aberta = v || "";
    } else if (k === "x") {
      S.obra = "";
      S.aberta = "";
    }
    desenhar();
  });
  el.addEventListener("change", (e) => {
    const s = e.target.closest("[data-ffm-obra]");
    if (!s) return;
    S.obra = s.value;
    S.aberta = "";
    desenhar();
  });
}

export async function render() {
  codigoNoCabecalho("T4");
  ligar();
  desenhar();
  try {
    const [d, al] = await Promise.all([apiRequest("/finance/working-capital"), apiRequest("/finance/card-allocations").catch(() => ({ items: [] }))]);
    S.d = d;
    S.aloc = al.items || [];
  } catch (e) {
    S.erro = e.message;
  }
  desenhar();
}
