/**
 * Documentação › D2 Transferências Internas (mensal) e D3 Encargos Bancários (mensal)
 * — os mapas mensais do protótipo (`V.fdti`, `V.fdenc`) para entregar à contabilidade.
 *
 * Só leitura, sobre os movimentos bancários que já existem (`/finance/bank-movements`):
 *  - D2: os movimentos do tipo «Transferência interna», mês a mês, com a conta de
 *    origem e a de destino (a indicada no movimento ou o movimento oposto na outra
 *    conta, com o mesmo valor e a mesma data); «Sem Conta Identificada» quando não
 *    se sabe a outra conta.
 *  - D3: as saídas que são encargos do banco (comissões, manutenção de conta,
 *    imposto de selo, taxas…), reconhecidas pela descrição do extrato. O sistema
 *    não tem um tipo próprio para encargos: a lista é indicativa.
 * Uma moeda de cada vez; nunca se somam moedas.
 */

import { apiRequest } from "../../services/api.js";
import { esc, fmt, vazio, erro, seg } from "./f2Ui.js";

const root = () => document.getElementById("financeRoot");
const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const S = { vista: "D2", d: null, cards: [], erro: null, ano: "", moeda: "AOA", conta: "", abertos: new Set() };
const ENCARGO = /comiss|encargo|manuten[cç][aã]o (de )?conta|imposto (de )?selo|\bselo\b|\btaxa\b|tarifa|despesas? banc|\bswift\b|custo (de )?transf|anuidade|\bcom\.|\bcomis\b/i;

const dia = (m) => String(m.movementDate || "").slice(0, 10);
const cardId = (m) => m.card?.id || m.cardId || "";
const contaCod = (c) => (c ? [c.bank, c.label].filter(Boolean).join(" ") + (c.lastDigits ? ` •${c.lastDigits}` : "") : "Sem conta");
const fmtD = (d) => (d ? d.split("-").reverse().join("/") : "");
const moedaDe = (m) => String(m.currency || m.card?.currency || "AOA").toUpperCase();

/** D2: para cada transferência, a outra conta (indicada à mão ou o movimento oposto). */
function transferencias(M) {
  const T = M.filter((m) => m.movementType === "TRANSFERENCIA_INTERNA");
  const usados = new Set();
  const conta = (id) => S.cards.find((c) => c.id === id) || null;
  const L = [];
  for (const m of T.filter((x) => x.direction === "SAIDA")) {
    let destino = m.transferCardId ? conta(m.transferCardId) : null;
    let par = null;
    if (!destino) {
      par = T.find((x) => !usados.has(x.id) && x.direction === "ENTRADA" && cardId(x) !== cardId(m) && dia(x) === dia(m) && Math.abs(Math.abs(Number(x.amount)) - Math.abs(Number(m.amount))) < 0.01);
      if (par) {
        usados.add(par.id);
        destino = par.card || conta(cardId(par));
      }
    }
    L.push({ data: dia(m), origem: m.card || conta(cardId(m)), destino, valor: Math.abs(Number(m.amount) || 0), moeda: moedaDe(m), desc: m.description || "", extrato: m.statement?.name || "" });
  }
  // Entradas sem saída correspondente (a outra conta não está no sistema ou não foi importada).
  for (const m of T.filter((x) => x.direction === "ENTRADA" && !usados.has(x.id))) {
    const origem = m.transferCardId ? conta(m.transferCardId) : null;
    if (origem && L.some((t) => t.origem?.id === origem.id && t.data === dia(m) && Math.abs(t.valor - Math.abs(Number(m.amount))) < 0.01)) continue;
    L.push({ data: dia(m), origem, destino: m.card || conta(cardId(m)), valor: Math.abs(Number(m.amount) || 0), moeda: moedaDe(m), desc: m.description || "", extrato: m.statement?.name || "" });
  }
  return L;
}

/** D3: saídas reconhecidas como encargos bancários pela descrição. */
function encargos(M) {
  return M.filter((m) => m.direction === "SAIDA" && m.movementType !== "TRANSFERENCIA_INTERNA" && m.movementType !== "OPERACAO_ANULADA" && !m.purchaseOrderId && ENCARGO.test(`${m.description || ""} ${m.notes || ""}`)).map((m) => ({
    data: dia(m),
    conta: m.card || S.cards.find((c) => c.id === cardId(m)) || null,
    valor: Math.abs(Number(m.amount) || 0),
    moeda: moedaDe(m),
    desc: m.description || "",
    extrato: m.statement?.name || "",
  }));
}

function desenhar() {
  const el = root();
  if (S.erro) return (el.innerHTML = erro(S.erro));
  if (!S.d) return (el.innerHTML = vazio("A carregar…"));
  const base = S.vista === "D2" ? transferencias(S.d) : encargos(S.d);
  const anos = [...new Set(base.map((x) => x.data.slice(0, 4)).filter(Boolean))].sort().reverse();
  if (!S.ano) S.ano = anos[0] || new Date().toISOString().slice(0, 4);
  const moedas = [...new Set(base.map((x) => x.moeda))].sort((a, b) => (a === "AOA" ? -1 : b === "AOA" ? 1 : a.localeCompare(b)));
  if (moedas.length && !moedas.includes(S.moeda)) S.moeda = moedas[0];
  const contas = S.cards.filter((c) => c.active !== false);
  const naConta = (x) => !S.conta || (S.vista === "D2" ? x.origem?.id === S.conta || x.destino?.id === S.conta : x.conta?.id === S.conta);
  const L = base.filter((x) => x.data.startsWith(S.ano) && x.moeda === S.moeda && naConta(x)).sort((a, b) => (a.data < b.data ? -1 : 1));
  const meses = Array.from({ length: 12 }, (_, i) => `${S.ano}-${String(i + 1).padStart(2, "0")}`).map((k) => ({ k, L: L.filter((x) => x.data.startsWith(k)) })).filter((g) => g.L.length);
  const total = L.reduce((s, x) => s + x.valor, 0);
  const semConta = S.vista === "D2" ? L.filter((x) => !x.origem || !x.destino).length : 0;

  const cab =
    S.vista === "D2"
      ? "<th>Data</th><th>Conta de origem</th><th>Conta de destino</th><th>Descrição</th><th>Extrato do Mês</th><th class=\"r\">Valor</th>"
      : "<th>Data</th><th>Conta</th><th>Descrição</th><th>Extrato do Mês</th><th>Fatura do Banco</th><th class=\"r\">Valor</th>";
  const linha = (x) =>
    S.vista === "D2"
      ? `<tr><td>${esc(fmtD(x.data))}</td><td>${x.origem ? esc(contaCod(x.origem)) : '<span class="t2-pill t2-warnp">Sem Conta Identificada</span>'}</td><td>${x.destino ? esc(contaCod(x.destino)) : '<span class="t2-pill t2-warnp">Sem Conta Identificada</span>'}</td><td class="fx2-mut">${esc(x.desc)}</td><td class="fx2-mut">${esc(x.extrato || "—")}</td><td class="r">${fmt(x.valor)}</td></tr>`
      : `<tr><td>${esc(fmtD(x.data))}</td><td>${esc(contaCod(x.conta))}</td><td class="fx2-mut">${esc(x.desc)}</td><td class="fx2-mut">${esc(x.extrato || "—")}</td><td class="fx2-mut">—</td><td class="r">${fmt(x.valor)}</td></tr>`;

  el.innerHTML = `
    <div class="fcal-filtros">
      ${seg("dm", "vista", S.vista, [["D2", "Transferências Internas (mensal)"], ["D3", "Encargos Bancários (mensal)"]])}
      ${anos.length ? seg("dm", "ano", S.ano, anos.map((a) => [a, a])) : ""}
      ${moedas.length > 1 ? seg("dm", "moeda", S.moeda, moedas.map((m) => [m, m])) : ""}
      <select class="finance-input" data-dmconta><option value="">Todas as contas</option>${contas.map((c) => `<option value="${esc(c.id)}"${S.conta === c.id ? " selected" : ""}>${esc(contaCod(c))}</option>`).join("")}</select>
      <button type="button" class="finance-btn finance-btn--sm" data-dmtudo>${S.abertos.size ? "Fechar tudo" : "Abrir todos os meses"}</button>
    </div>
    <div class="p4-kpis" style="grid-template-columns:repeat(3,minmax(0,1fr))">
      <div class="p4-kpi"><span>${S.vista === "D2" ? "Transferências" : "Encargos"} em ${esc(S.ano)}</span><b>${L.length} · ${fmt(total)} ${esc(S.moeda)}</b></div>
      <div class="p4-kpi"><span>Meses com movimentos</span><b>${meses.length}</b></div>
      ${S.vista === "D2" ? `<div class="p4-kpi${semConta ? " p4-kpi--bad" : ""}"><span>Sem Conta Identificada</span><b>${semConta}</b></div>` : `<div class="p4-kpi"><span>Média por mês</span><b>${fmt(meses.length ? total / meses.length : 0)}</b></div>`}
    </div>
    ${
      meses.length
        ? meses
            .map((g) => {
              const ab = S.abertos.has(g.k);
              const sub = g.L.reduce((s, x) => s + x.valor, 0);
              return `<section class="fx2-blk"><h3 class="f0-h3 fx2-k-row" data-dmmes="${g.k}" style="cursor:pointer">${ab ? "▾" : "▸"} ${esc(MESES[Number(g.k.slice(5, 7)) - 1])} ${esc(g.k.slice(0, 4))} · ${g.L.length} ${S.vista === "D2" ? "transferência(s)" : "encargo(s)"} · <b>${fmt(sub)} ${esc(S.moeda)}</b></h3>${
                ab ? `<div class="fx2-tw"><table class="fx2-t"><thead><tr>${cab}</tr></thead><tbody>${g.L.map(linha).join("")}</tbody><tfoot><tr class="f0-tot"><td colspan="5">Total do mês</td><td class="r">${fmt(sub)}</td></tr></tfoot></table></div>` : ""
              }</section>`;
            })
            .join("")
        : vazio(S.vista === "D2" ? "Sem transferências internas neste ano." : "Sem encargos bancários com estes filtros.")
    }
    <p class="fcal-nota">${
      S.vista === "D2"
        ? "Movimentos classificados como «Transferência interna» na Conciliação Bancária. A conta de destino é a indicada no movimento ou o movimento oposto na outra conta (mesma data e valor)."
        : "Saídas do banco reconhecidas como encargos pela descrição do extrato (comissões, manutenção de conta, imposto de selo, taxas). Lista indicativa: confirme no extrato antes de enviar à contabilidade."
    }</p>`;
}

async function carregar() {
  try {
    const [mv, cards] = await Promise.all([apiRequest("/finance/bank-movements?limit=20000"), apiRequest("/finance/options/cards").catch(() => ({ items: [] }))]);
    S.d = mv.items || [];
    S.cards = cards.items || cards || [];
    S.erro = null;
  } catch (e) {
    S.erro = e.message;
  }
  desenhar();
}

export async function render(meta) {
  S.vista = meta?.vista === "D3" || new URLSearchParams(location.search).get("ver") === "encargos" ? "D3" : "D2";
  const el = root();
  el.addEventListener("click", (e) => {
    const t = e.target;
    const b = t.closest("[data-dm]");
    if (b) {
      const [k, v] = b.dataset.dm.split("|");
      S[k] = v;
      if (k === "vista") {
        S.ano = "";
        S.abertos.clear();
        const u = new URL(location.href);
        u.searchParams.set("ver", v === "D3" ? "encargos" : "transferencias");
        history.replaceState(null, "", u);
      }
      return desenhar();
    }
    const mes = t.closest("[data-dmmes]");
    if (mes) {
      const k = mes.dataset.dmmes;
      if (S.abertos.has(k)) S.abertos.delete(k);
      else S.abertos.add(k);
      return desenhar();
    }
    if (t.closest("[data-dmtudo]")) {
      if (S.abertos.size) S.abertos.clear();
      else root().querySelectorAll("[data-dmmes]").forEach((h) => S.abertos.add(h.dataset.dmmes));
      desenhar();
    }
  });
  el.addEventListener("change", (e) => {
    if (e.target.dataset.dmconta === undefined) return;
    S.conta = e.target.value;
    desenhar();
  });
  desenhar();
  await carregar();
}
