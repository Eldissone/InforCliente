/**
 * D1 Gestão Documental (X-Soft) e D4 Arquivo de Documentos (protótipo `V.fxs`, `V.fdoc`).
 *
 * D1 — as faturas, autofaturações, comprovativos de pagamento e faturas emitidas, com o
 * que já foi enviado à contabilidade (X-Soft), o que falta e o que não se envia. Cada
 * documento segue num email próprio: «Enviar» abre o documento e um email já endereçado,
 * e depois marca-se como enviado. Seleção múltipla: enviados / não enviar / repor.
 * D4 — todos os documentos financeiros num só lugar (pedidos, faturação, impostos,
 * despesas sem comprovante e o arquivo carregado à mão), com o que falta e o que expira.
 * Servidor: `/finance/documentos`.
 */

import { apiRequest, apiUpload, getAssetUrl } from "../../services/api.js";
import { toast } from "../ui.js";
import { can } from "../permissions.js";
import { esc, fmt, fmtData, vazio, erro, seg } from "./f2Ui.js";
import { abrirLateral } from "./janelaLateral.js";
import { isIncoming, isReceiptLinked, needsCostAssignment } from "./movementsShared.js";

const root = () => document.getElementById("financeRoot");
const ic = (n) => `<span class="material-symbols-outlined fx-ic" aria-hidden="true">${n}</span>`;
const norm = (v) =>
  String(v || "")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase();
const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const TOM = { Fatura: "good", Autofaturação: "warn", "Comprovativo de Pagamento": "blue", "Comprovativo de Recebimento": "blue", "Fatura Emitida": "good" };
const S = { vista: "D1", d: null, erro: null, est: "pend", tipo: "", mes: "", q: "", sel: new Set(), verFalta: false, origem: "", tipoA: "", aba: "lista", movs: null, cf: { c: "", m: "", v: "prob" } };
const podeEditar = () => can("financeiro", "edit");
const url = (d) => (/^https?:/i.test(d.url) ? d.url : getAssetUrl(d.url));

async function carregar() {
  try {
    S.d = await apiRequest("/finance/documentos");
    S.erro = null;
  } catch (e) {
    S.erro = e.data?.message || e.message;
  }
  desenhar();
}

const desenhar = () => (S.vista === "D1" ? desenharD1() : desenharD4());

// ─── D1 Gestão Documental (X-Soft) ───────────────────────────────────────────
function filtrar(docs, { est, tipo, mes, q }) {
  const Q = norm(q).trim();
  return docs.filter((d) => {
    const ok = est === "pend" ? !d.xs : est === "env" ? d.xs?.estado === "ENVIADO" : est === "nao" ? d.xs?.estado === "NAO_ENVIAR" : est === "pronto" ? !d.xs && d.pronto : true;
    return ok && (!tipo || d.tipo === tipo) && (!mes || String(d.data || "").startsWith(mes)) && (!Q || norm([d.ref, d.terceiro, d.nome, d.tipo, d.valor].join(" ")).includes(Q));
  });
}

// ─── D1 › Conferência com o Banco (protótipo v751) ───────────────────────────
// Por conta e mês, cada movimento do extrato ao lado do comprovativo que vai para
// o X-Soft. Os movimentos não guardam anexos: o comprovativo de uma saída é o do
// pedido com que foi conciliada. Quando um pedido foi pago por várias saídas e tem
// menos comprovativos do que saídas, falta o de uma delas («Comprovativo Repetido»).

const TRF = "TRANSFERENCIA_INTERNA";
const contaCod = (c) => (c ? [c.bank, c.label].filter(Boolean).join(" ") + (c.lastDigits ? ` •${c.lastDigits}` : "") : "Sem conta");
const ENCARGO = /encargo|comiss|despesas? banc|imposto (do )?selo|manuten[cç][aã]o de conta|juro/i;

/** Conciliado, pelas mesmas regras da Conciliação Bancária (sem as transferências internas). */
export function movConciliado(m) {
  if (!isIncoming(m) && m.reparticao?.partial) return false;
  if (!isIncoming(m) && m.purchaseOrderId) return true;
  if (isIncoming(m)) {
    if (m.refundLink) return true; // v734: devolução ligada às saídas
    if (m.movementType === "OUTRO") return false;
    if (m.movementType === "RECEBIMENTO_CLIENTE") return isReceiptLinked(m);
    return true;
  }
  if (m.isMerchandise || m.costAssigned) return true;
  return !needsCostAssignment(m);
}

/** Os pedidos de uma saída: o principal e os da repartição. */
const pedidosDoMov = (m) => [...new Set([m.purchaseOrderId, ...((m.reparticao?.pedidos || []).map((p) => p.id))].filter(Boolean))];

/**
 * A situação de cada movimento. `movs` = todos os movimentos (para contar as saídas
 * de cada pedido); `docs` = os documentos do D1.
 * Devolve [{ m, ok, comps, pedidos, prob, xs }].
 */
export function conferencia(movs, docs, { conta, mes }, pares = {}) {
  const compsPorPedido = new Map();
  const doMov = new Map();
  const porKey = new Map();
  (docs || []).forEach((d) => {
    porKey.set(d.key, d);
    if (d.movId) doMov.set(d.movId, [...(doMov.get(d.movId) || []), d]);
    if (d.pedidoId && d.tipo === "Comprovativo de Pagamento") compsPorPedido.set(d.pedidoId, [...(compsPorPedido.get(d.pedidoId) || []), d]);
  });
  // v732/v752: o comprovativo de cada movimento — o seu, o emparelhado, ou (só com uma saída) o do pedido
  const saidasPorPedido = new Map();
  (movs || []).forEach((m) => {
    if (m.movementType === TRF || isIncoming(m)) return;
    pedidosDoMov(m).forEach((id) => saidasPorPedido.set(id, (saidasPorPedido.get(id) || 0) + 1));
  });
  const compsDe = (m) => {
    const proprios = doMov.get(m.id) || [];
    if (proprios.length) return { comps: proprios, de: "mov" };
    if (pares[m.id] && porKey.get(pares[m.id])) return { comps: [porKey.get(pares[m.id])], de: "par" };
    const P = pedidosDoMov(m);
    const C = [];
    P.forEach((id) => (compsPorPedido.get(id) || []).forEach((d) => !C.some((x) => x.key === d.key) && C.push(d)));
    return { comps: C, de: C.length ? "pedido" : "" };
  };
  // quantos movimentos usam cada ficheiro (para o «Comprovativo Repetido»)
  const uso = new Map();
  const R0 = (movs || []).filter((m) => m.movementType !== TRF).map((m) => ({ m, ...compsDe(m) }));
  R0.forEach((x) => x.comps.forEach((d) => uso.set(d.key, (uso.get(d.key) || 0) + 1)));
  return R0
    .filter((x) => x.m.cardId === conta && String(x.m.movementDate || "").slice(0, 7) === mes)
    .sort((a, b) => String(a.m.movementDate).localeCompare(String(b.m.movementDate)))
    .map(({ m, comps, de }) => {
      const ok = movConciliado(m);
      const P = pedidosDoMov(m);
      // com o comprovativo do pedido (sem o seu), há repetição quando o pedido teve mais saídas do que comprovativos
      const rep =
        de === "pedido"
          ? P.some((id) => (saidasPorPedido.get(id) || 0) > (compsPorPedido.get(id) || []).length)
          : comps.some((d) => (uso.get(d.key) || 0) > 1);
      const encargo = !isIncoming(m) && !P.length && ENCARGO.test(`${m.description || ""} ${(m.costSummary?.items || []).map((c) => c.description).join(" ")}`);
      let prob = "";
      let nota = "";
      if (!ok) prob = "Por Conciliar";
      else if (m.movementType === "OPERACAO_ANULADA") nota = "Operação anulada";
      else if (encargo && !comps.length) nota = "Encargo bancário";
      else if (!comps.length) prob = "Sem Comprovativo";
      else if (rep) prob = "Comprovativo Repetido";
      const env = comps.length > 0 && comps.every((d) => d.xs && d.xs.estado === "ENVIADO");
      const nao = comps.some((d) => d.xs?.estado === "NAO_ENVIAR");
      const fora = comps.some((d) => !d.tipo || !["Comprovativo de Pagamento", "Comprovativo de Recebimento"].includes(d.tipo));
      return { m, ok, comps, de, pedidos: P, prob, nota, env, nao, fora };
    });
}

function desenharConferencia(el) {
  const movs = S.movs || [];
  const contas = [...new Map(movs.filter((m) => m.movementType !== TRF && m.cardId).map((m) => [m.cardId, m.card || { id: m.cardId }])).values()].sort((a, b) =>
    contaCod(a).localeCompare(contaCod(b), "pt", { numeric: true })
  );
  if (!S.cf.c || !contas.some((c) => c.id === S.cf.c)) S.cf.c = contas[0]?.id || "";
  const meses = [...new Set(movs.filter((m) => m.cardId === S.cf.c && m.movementType !== TRF).map((m) => String(m.movementDate || "").slice(0, 7)).filter(Boolean))].sort().reverse();
  if (!S.cf.m || !meses.includes(S.cf.m)) S.cf.m = meses[0] || "";
  const R = conferencia(movs, S.d.docs, { conta: S.cf.c, mes: S.cf.m }, S.d.pares || {});
  const n = (f) => R.filter(f).length;
  const U = new Set(R.flatMap((x) => x.comps.map((d) => d.key)));
  const nEnv = [...U].filter((k) => S.d.docs.find((d) => d.key === k)?.xs?.estado === "ENVIADO").length;
  const nProb = n((x) => x.prob);
  const L = S.cf.v === "prob" ? R.filter((x) => x.prob) : R;
  const pill = (x) =>
    x.prob
      ? `<span class="fcal-pill fcal-pill--${x.prob === "Por Conciliar" ? "warn" : "bad"}">${esc(x.prob)}</span>`
      : x.nota
        ? `<span class="fcal-pill fcal-pill--slate">${esc(x.nota)}</span>`
        : '<span class="fcal-pill fcal-pill--good">OK</span>';
  const kp = (t, v, tom, nota) => `<div class="fx2-k fx2-k--${tom || "neu"}"><span class="fx2-kt">${t}</span><b class="fx2-kv">${v}</b><span class="fx2-kn">${nota || "&nbsp;"}</span></div>`;
  return `
    <div class="fcal-filtros">
      <label class="t3-small">Conta <select class="finance-input" data-cfk="c">${contas.map((c) => `<option value="${esc(c.id)}"${S.cf.c === c.id ? " selected" : ""}>${esc(contaCod(c))}</option>`).join("")}</select></label>
      <label class="t3-small">Mês <select class="finance-input" data-cfk="m">${meses.map((k) => `<option value="${k}"${S.cf.m === k ? " selected" : ""}>${MESES[Number(k.slice(5, 7)) - 1]} ${k.slice(0, 4)}</option>`).join("")}</select></label>
      ${seg("cfv", "v", S.cf.v, [["prob", `Só com Problemas (${nProb})`], ["todos", `Todos (${R.length})`]])}
    </div>
    <div class="fx2-kpis">
      ${kp("Movimentos", R.length)}
      ${kp("Conciliados", n((x) => x.ok), "good")}
      ${kp("Por Conciliar", n((x) => !x.ok), n((x) => !x.ok) ? "warn" : "good")}
      ${kp("Comprovativos Diferentes", U.size, "neu", "ficheiros que vão para o X-Soft")}
      ${kp("Comprovativo Repetido", n((x) => x.prob === "Comprovativo Repetido"), n((x) => x.prob === "Comprovativo Repetido") ? "bad" : "good", "pedido pago por mais saídas do que comprovativos")}
      ${kp("Conciliados sem Comprovativo", n((x) => x.prob === "Sem Comprovativo"), n((x) => x.prob === "Sem Comprovativo") ? "bad" : "good")}
      ${kp("Enviados ao X-Soft", `${nEnv} / ${U.size}`, U.size && nEnv === U.size ? "good" : "neu")}
    </div>
    ${
      L.length
        ? `<div class="fx2-tw"><table class="fx2-t"><thead><tr><th>Data</th><th>Tipo</th><th>Descrição</th><th class="r">Valor</th><th>Pedido</th><th>Comprovativo</th><th>X-Soft</th><th>Situação</th></tr></thead><tbody>${L.map(
            (x) => `<tr><td>${fmtData(x.m.movementDate)}</td><td class="t3-small">${isIncoming(x.m) ? "Entrada" : "Saída"}</td>
              <td title="${esc(x.m.description || "")}">${esc(String(x.m.description || "").slice(0, 70))}</td>
              <td class="r${isIncoming(x.m) ? "" : " f0-neg"}">${isIncoming(x.m) ? "" : "−"}${fmt(x.m.amount)}</td>
              <td>${x.pedidos.length ? x.pedidos.map((id) => `<a class="t3-lnk" href="/Financeiro/novoPedido?id=${encodeURIComponent(id)}" target="_blank" rel="noopener">${esc(id === x.m.purchaseOrderId ? x.m.pedido?.number || "pedido" : (x.m.reparticao?.pedidos || []).find((p) => p.id === id)?.number || "pedido")}</a>`).join(" · ") : '<span class="fx2-mut">—</span>'}</td>
              <td>${x.comps.length ? x.comps.map((d) => `<a class="t3-lnk" href="${esc(url(d))}" target="_blank" rel="noopener" title="${esc(d.nome || "")}">${ic("description")}</a>`).join(" ") + ` <span class="fx2-mut t3-small">${x.de === "mov" ? "do movimento" : x.de === "par" ? "emparelhado" : "do pedido"}</span>` : '<span class="fx2-mut">—</span>'}</td>
              <td>${!x.comps.length ? '<span class="fx2-mut">—</span>' : x.env ? '<span class="fcal-pill fcal-pill--good">Enviado</span>' : x.nao ? '<span class="fcal-pill fcal-pill--slate">Não enviar</span>' : '<span class="fcal-pill fcal-pill--warn">Por enviar</span>'}</td>
              <td>${pill(x)}</td></tr>`
          ).join("")}</tbody></table></div>`
        : vazio(S.cf.v === "prob" ? "Nenhum problema: cada movimento conciliado tem o seu comprovativo na Gestão Documental." : "Sem movimentos neste mês.")
    }
    <p class="fcal-nota">O comprovativo de cada movimento é o que lhe foi anexado (botão «CP» na Conciliação); sem ele, o emparelhado entre os do pedido
      (data e valor no nome, descrição, tranche, ordem) ou, havendo uma só saída, o do pedido. «Comprovativo Repetido»: o pedido foi pago por mais saídas do que os comprovativos que tem —
      normalmente falta o comprovativo de uma das transferências (ex.: tranches). «Sem Comprovativo»: a saída está conciliada mas o pedido não tem comprovativo.
      As entradas levam o Comprovativo de Recebimento; os encargos bancários sem comprovativo aparecem a cinzento.</p>`;
}

async function carregarMovimentos() {
  try {
    const r = await apiRequest("/finance/bank-movements?limit=20000");
    S.movs = r.items || [];
  } catch (e) {
    S.movs = [];
    toast(e.data?.message || e.message || "Não foi possível ler os movimentos.", { type: "error" });
  }
  desenhar();
}

function desenharD1() {
  const el = root();
  if (S.erro) return (el.innerHTML = erro(S.erro));
  if (!S.d) return (el.innerHTML = vazio("A carregar…"));
  const abas = `<div style="display:flex;gap:6px;margin:0 0 10px">${seg("dxaba", "aba", S.aba, [["lista", "Documentos para o X-Soft"], ["conf", "✓ Conferência com o Banco"]])}</div>`;
  if (S.aba === "conf") {
    el.innerHTML = abas + (S.movs ? desenharConferencia(el) : vazio("A carregar os movimentos…"));
    if (!S.movs) carregarMovimentos();
    return;
  }
  const X = S.d.docs.filter((d) => S.d.xsoftTipos.includes(d.tipo));
  const n = (est) => filtrar(X, { est, tipo: "", mes: "", q: "" }).length;
  const meses = [...new Set(X.map((d) => String(d.data || "").slice(0, 7)).filter(Boolean))].sort().reverse();
  const L = filtrar(X, S);
  const ed = podeEditar();
  const email = S.d.cfg?.email || "";
  const card = (k, t, v, nota, tom) => `<button type="button" class="fx2-k fx2-k--${tom}${S.est === k ? " on" : ""}" data-dxest="${k}" style="text-align:left;cursor:pointer"><span class="fx2-kt">${t}</span><b class="fx2-kv">${v}</b><span class="fx2-kn">${nota}</span></button>`;
  const porTipo = (t) => filtrar(X, { ...S, tipo: t, q: "" }).length;
  el.innerHTML = `${abas}
    <div class="fx2-kpis">
      ${card("pronto", "Prontos a Enviar", n("pronto"), "pedidos fechados (pago, fatura e comprovativo)", n("pronto") ? "warn" : "good")}
      ${card("pend", "Por Enviar", n("pend"), "faturas, autofaturações e comprovativos", n("pend") ? "neu" : "good")}
      ${card("env", "Enviados", n("env"), n("nao") ? `+ ${n("nao")} «não enviar»` : "&nbsp;", "good")}
      ${card("nao", "Não Enviar", n("nao"), "afastados, com o motivo", "neu")}
      ${card("todos", "Todos", X.length, "&nbsp;", "neu")}
    </div>
    <details class="fx2-blk" style="padding:8px 12px;margin-bottom:8px"${email ? "" : " open"}><summary class="t3-small">${ic("settings")} Email do X-Soft ${email ? `· <b>${esc(email)}</b>` : '· <span class="f0-neg">por configurar</span>'}</summary>
      <div style="display:flex;gap:6px;align-items:center;margin-top:6px"><input class="finance-input" id="dxMail" value="${esc(email)}" placeholder="ex.: documentos@…" style="min-width:280px"${ed ? "" : " disabled"}>${ed ? `<button type="button" class="finance-btn finance-btn--sm" data-dxcfg>Gravar</button>` : ""}</div>
      <p class="fx2-mut t3-small" style="margin:6px 0 0">«Enviar» abre o documento e um email já endereçado, com o assunto preenchido: anexe o ficheiro e envie; depois confirme para o marcar como enviado.</p></details>
    <div class="fcal-filtros">
      ${seg("dxt", "tipo", S.tipo, [["", `Todos (${porTipo("")})`], ...S.d.xsoftTipos.map((t) => [t, `${t === "Comprovativo de Pagamento" ? "Comprovativos" : t === "Comprovativo de Recebimento" ? "Recebimentos" : t === "Fatura" ? "Faturas" : t === "Fatura Emitida" ? "Faturas Emitidas" : t} (${porTipo(t)})`])])}
      <select class="finance-input" data-dxmes><option value="">Todos os meses</option>${meses.map((k) => `<option value="${k}"${S.mes === k ? " selected" : ""}>${MESES[Number(k.slice(5, 7)) - 1]} ${k.slice(0, 4)}</option>`).join("")}</select>
      <input type="search" class="finance-input" data-dxq placeholder="Pesquisar: requisição, terceiro, valor, ficheiro…" value="${esc(S.q)}" style="min-width:260px">
      <button type="button" class="finance-btn finance-btn--sm${S.verFalta ? " finance-btn--primary" : ""}" data-dxfalta>${ic("report")} Documentos em Falta (${S.d.falta.length})</button>
    </div>
    ${
      S.verFalta
        ? `<section class="fx2-blk"><h3 class="f0-h3">Pedidos pagos com documentos em falta</h3>${
            S.d.falta.length
              ? `<div class="fx2-tw"><table class="fx2-t"><thead><tr><th>Pedido</th><th>Terceiro</th><th class="r">Valor</th><th>Falta</th></tr></thead><tbody>${S.d.falta.map((p) => `<tr><td><a class="t3-lnk" href="/Financeiro/novoPedido?id=${encodeURIComponent(p.id)}" target="_blank" rel="noopener">${esc(p.number)}</a></td><td>${esc(p.terceiro)}</td><td class="r">${fmt(p.total)}</td><td>${p.falta.map((f) => `<span class="fcal-pill fcal-pill--bad">${esc(f)}</span>`).join(" ")}</td></tr>`).join("")}</tbody></table></div>`
              : '<p class="fx2-mut">Não há pedidos pagos com documentos em falta.</p>'
          }</section>`
        : ""
    }
    ${
      ed && S.sel.size
        ? `<div class="dsr-aviso" style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;background:#eff6ff;border-color:#bfdbfe;color:#1e3a8a">${S.sel.size} selecionado(s):
            <button type="button" class="finance-btn finance-btn--sm" data-dxacao="enviado">${ic("mark_email_read")} Marcar como enviados</button>
            <button type="button" class="finance-btn finance-btn--sm" data-dxacao="nao">${ic("block")} Não enviar</button>
            <button type="button" class="finance-btn finance-btn--sm" data-dxacao="repor">${ic("undo")} Repor (por enviar)</button>
            <button type="button" class="t2-mini" data-dxclr>limpar</button></div>`
        : ""
    }
    ${
      L.length
        ? `<div class="fx2-tw"><table class="fx2-t"><thead><tr>${ed ? `<th><input type="checkbox" data-dxall${L.every((d) => S.sel.has(d.key)) ? " checked" : ""}></th>` : ""}<th>Data</th><th>Documento</th><th>Referência</th><th>Terceiro</th><th class="r">Valor</th><th>Ficheiro</th><th>X-Soft</th><th></th></tr></thead><tbody>${L.slice(0, 500)
            .map(
              (d) => `<tr${d.xs?.estado === "NAO_ENVIAR" ? ' style="opacity:.65"' : ""}>
              ${ed ? `<td><input type="checkbox" data-dxsel="${esc(d.key)}"${S.sel.has(d.key) ? " checked" : ""}></td>` : ""}
              <td>${fmtData(d.data)}</td><td><span class="fcal-pill fcal-pill--${TOM[d.tipo] || "slate"}">${esc(d.tipo)}</span></td>
              <td>${d.pedidoId ? `<a class="t3-lnk" href="/Financeiro/novoPedido?id=${encodeURIComponent(d.pedidoId)}" target="_blank" rel="noopener"><b>${esc(d.ref)}</b></a>` : esc(d.ref)}</td>
              <td>${esc(d.terceiro || "")}</td><td class="r">${d.valor != null ? fmt(d.valor) : ""}</td>
              <td><a class="t3-lnk" href="${esc(url(d))}" target="_blank" rel="noopener" title="${esc(d.nome || "")}">${ic("description")} Ver</a></td>
              <td>${
                d.xs?.estado === "NAO_ENVIAR"
                  ? `<span class="fcal-pill fcal-pill--slate">não enviar</span> <span class="fx2-mut t3-small">${esc(d.xs.motivo || "")}</span>`
                  : d.xs
                    ? `<span class="fcal-pill fcal-pill--good">enviado</span> <span class="fx2-mut t3-small">${esc(fmtData(d.xs.em))}${d.xs.por ? ` · ${esc(d.xs.por)}` : ""}</span>`
                    : `<span class="fcal-pill fcal-pill--warn">por enviar</span>${d.pronto ? ' <span class="fx2-mut t3-small">pronto</span>' : ""}`
              }</td>
              <td style="white-space:nowrap">${ed ? (d.xs ? `<button type="button" class="t2-mini" data-dxun="${esc(d.key)}" title="Repor como por enviar">${ic("undo")}</button>` : `<button type="button" class="finance-btn finance-btn--sm" data-dxsend="${esc(d.key)}">${ic("send")} Enviar</button>`) : ""}</td></tr>`
            )
            .join("")}</tbody></table></div>${L.length > 500 ? `<p class="fx2-mut t3-small">A mostrar 500 de ${L.length}. Use os filtros.</p>` : ""}`
        : vazio(X.length ? "Nada com estes filtros." : "Ainda não há faturas nem comprovativos.")
    }`;
}

async function marcar(keys, acao) {
  let motivo = "";
  if (acao === "nao") {
    motivo = window.prompt("Porque não se envia? (ex.: duplicado, documento interno)", "") || "";
    if (!motivo.trim()) return;
  }
  try {
    await apiRequest("/finance/documentos/xsoft", { method: "POST", body: { keys, acao, motivo } });
    toast(acao === "enviado" ? "Marcado como enviado." : acao === "nao" ? "Marcado «não enviar»." : "Reposto como por enviar.", { type: "success" });
    S.sel.clear();
    await carregar();
  } catch (e) {
    toast(e.data?.message || e.message || "Não foi possível gravar.", { type: "error" });
  }
}

function enviar(key) {
  const d = S.d.docs.find((x) => x.key === key);
  const email = S.d.cfg?.email;
  if (!d) return;
  if (!email) return toast("Indique primeiro o email do X-Soft.", { type: "error" });
  window.open(url(d), "_blank", "noopener");
  const assunto = `${d.tipo} · ${d.ref} · ${d.terceiro || ""} · ${d.valor != null ? fmt(d.valor) : ""}`.replace(/\s·\s$/, "");
  window.location.href = `mailto:${encodeURIComponent(email)}?subject=${encodeURIComponent(assunto)}&body=${encodeURIComponent(`Segue em anexo: ${assunto}\nData: ${fmtData(d.data)}`)}`;
  setTimeout(() => {
    if (window.confirm(`Já enviou «${d.tipo} · ${d.ref}» para o X-Soft?\n\nOK marca-o como enviado.`)) marcar([key], "enviado");
  }, 800);
}

// ─── D4 Arquivo de Documentos ────────────────────────────────────────────────
function desenharD4() {
  const el = root();
  if (S.erro) return (el.innerHTML = erro(S.erro));
  if (!S.d) return (el.innerHTML = vazio("A carregar…"));
  const all = S.d.docs;
  const tipos = [...new Set(all.map((d) => d.tipo))].sort((a, b) => a.localeCompare(b, "pt"));
  const origens = [...new Set(all.map((d) => d.origem))];
  const Q = norm(S.q).trim();
  const L = all.filter((d) => (!S.tipoA || d.tipo === S.tipoA) && (!S.origem || d.origem === S.origem) && (!Q || norm([d.tipo, d.ref, d.terceiro, d.nome].join(" ")).includes(Q)));
  const lim = (() => {
    const x = new Date(`${S.d.hoje}T00:00:00Z`);
    x.setUTCDate(x.getUTCDate() + 30);
    return x.toISOString().slice(0, 10);
  })();
  const ed = podeEditar();
  el.innerHTML = `
    <p class="fcal-nota" style="margin-top:0">Todos os documentos financeiros num só lugar: proformas, faturas, comprovativos, notas de liquidação, contratos, garantias e certidões — com o que está em falta e o que vai expirar.</p>
    <div class="fx2-kpis">
      <div class="fx2-k fx2-k--neu"><span class="fx2-kt">Documentos Arquivados</span><b class="fx2-kv">${all.length}</b><span class="fx2-kn">&nbsp;</span></div>
      <a class="fx2-k fx2-k--${S.d.falta.length ? "bad" : "good"}" href="/Financeiro/gestao-documental?falta=1"><span class="fx2-kt">Requisições com Documentos em Falta</span><b class="fx2-kv">${S.d.falta.length}</b><span class="fx2-kn">ver na Gestão Documental ›</span></a>
      <a class="fx2-k fx2-k--${S.d.dscPorTratar ? "warn" : "good"}" href="/Financeiro/despesas-sem-comprovativo"><span class="fx2-kt">Despesas sem Comprovante por Tratar</span><b class="fx2-kv">${S.d.dscPorTratar}</b><span class="fx2-kn">ver despesas ›</span></a>
      <div class="fx2-k fx2-k--${S.d.aExpirar ? "bad" : "good"}"><span class="fx2-kt">Expiram em 30 Dias</span><b class="fx2-kv">${S.d.aExpirar}</b><span class="fx2-kn">&nbsp;</span></div>
    </div>
    <div class="fcal-filtros">
      <input type="search" class="finance-input" data-dxq placeholder="Pesquisar documento, referência, entidade…" value="${esc(S.q)}" style="min-width:260px">
      <select class="finance-input" data-d4f="tipoA"><option value="">Todos os tipos</option>${tipos.map((t) => `<option${S.tipoA === t ? " selected" : ""}>${esc(t)}</option>`).join("")}</select>
      <select class="finance-input" data-d4f="origem"><option value="">Todas as origens</option>${origens.map((t) => `<option${S.origem === t ? " selected" : ""}>${esc(t)}</option>`).join("")}</select>
      <span class="fx2-mut">${L.length} documento(s)</span>
    </div>
    ${
      L.length
        ? `<div class="fx2-tw"><table class="fx2-t"><thead><tr><th>Data</th><th>Tipo</th><th>Origem</th><th>Referência</th><th>Descrição</th><th>Validade</th><th>Ficheiro</th><th></th></tr></thead><tbody>${L.slice(0, 400)
            .map(
              (d) => `<tr><td>${fmtData(d.data)}</td><td><span class="fcal-pill fcal-pill--${TOM[d.tipo] || "slate"}">${esc(d.tipo)}</span></td><td class="fx2-mut">${esc(d.origem)}</td>
              <td>${d.pedidoId ? `<a class="t3-lnk" href="/Financeiro/novoPedido?id=${encodeURIComponent(d.pedidoId)}" target="_blank" rel="noopener"><b>${esc(d.ref)}</b></a>` : esc(d.ref || "")}</td>
              <td>${esc(d.terceiro || "")}</td><td${d.validade && d.validade <= lim ? ' class="f0-neg" style="font-weight:600"' : ""}>${d.validade ? fmtData(d.validade) : ""}</td>
              <td><a class="t3-lnk" href="${esc(url(d))}" target="_blank" rel="noopener" title="${esc(d.nome || "")}">${ic("description")} Ver</a></td>
              <td>${d.arquivoId && ed ? `<button type="button" class="t2-mini" data-d4del="${esc(d.arquivoId)}" title="Apagar do arquivo">${ic("delete")}</button>` : ""}</td></tr>`
            )
            .join("")}</tbody></table></div>${L.length > 400 ? `<p class="fx2-mut t3-small">A mostrar 400 de ${L.length}. Use a pesquisa.</p>` : ""}`
        : vazio("Sem documentos.")
    }`;
}

function carregarDocumento() {
  const o = { docType: S.d.arquivoTipos[0], name: "", entity: "", reference: "", date: S.d.hoje, expiresAt: "", notes: "" };
  let ficheiro = null;
  abrirLateral({
    kicker: "Arquivo de documentos",
    titulo: "Carregar documento",
    subtitulo: "Contratos, certidões, licenças, seguros, extratos…",
    largura: "min(760px, 60vw)",
    corpo: `<div data-d4body>
      <section class="dsr-sec"><div class="dsr-g">
        <label><span>Tipo</span><select class="finance-input" data-d4k="docType">${S.d.arquivoTipos.map((t) => `<option>${esc(t)}</option>`).join("")}</select></label>
        <label class="dsr-w2" style="grid-column:span 2"><span>Designação *</span><input class="finance-input" data-d4k="name"></label>
        <label><span>Entidade</span><input class="finance-input" data-d4k="entity"></label>
        <label><span>Referência / n.º</span><input class="finance-input" data-d4k="reference"></label>
        <label><span>Data</span><input class="finance-input" type="date" data-d4k="date" value="${esc(o.date)}"></label>
        <label><span>Validade</span><input class="finance-input" type="date" data-d4k="expiresAt"></label>
        <label class="dsr-w2" style="grid-column:span 2"><span>Ficheiro *</span><input type="file" data-d4file accept="application/pdf,image/*,.doc,.docx,.xls,.xlsx"></label>
        <label class="dsr-w2"><span>Observações</span><input class="finance-input" data-d4k="notes"></label>
      </div></section>
      <p class="dsr-err" data-d4err></p>
      <div class="dsr-foot"><button type="button" class="finance-btn" data-jlx>Fechar</button><button type="button" class="finance-btn finance-btn--primary" data-d4save>Gravar</button></div></div>`,
    onRender: ({ panel, close }) => {
      panel.addEventListener("change", (e) => {
        const t = e.target;
        if (t.dataset.d4k) o[t.dataset.d4k] = t.value;
        if (t.dataset.d4file !== undefined) ficheiro = t.files?.[0] || null;
      });
      panel.addEventListener("click", async (e) => {
        const b = e.target.closest("[data-d4save]");
        if (!b) return;
        const err = panel.querySelector("[data-d4err]");
        if (!o.name.trim() || !ficheiro) return (err.textContent = "Falta a designação e o ficheiro.");
        b.disabled = true;
        try {
          const fd = new FormData();
          Object.entries(o).forEach(([k, v]) => v && fd.append(k, v));
          fd.append("file", ficheiro);
          await apiUpload("/finance/documentos/arquivo", fd);
          toast("Documento arquivado.", { type: "success" });
          close();
          await carregar();
        } catch (er) {
          err.textContent = er.data?.message || er.message || "Não foi possível gravar.";
          b.disabled = false;
        }
      });
    },
  });
}

export async function render(meta) {
  S.vista = meta?.vista === "D4" ? "D4" : "D1";
  if (new URLSearchParams(location.search).get("falta") === "1") S.verFalta = true;
  if (new URLSearchParams(location.search).get("conf") === "1") S.aba = "conf";
  const acts = document.getElementById("financePageActions");
  if (acts && S.vista === "D4" && podeEditar()) {
    acts.innerHTML = `<button type="button" class="finance-btn finance-btn--primary" data-d4novo>${ic("upload_file")} Carregar documento</button>`;
    acts.querySelector("[data-d4novo]").onclick = () => (S.d ? carregarDocumento() : toast(S.erro || "Ainda a carregar — tente daqui a um instante.", { type: "error" }));
  }
  const el = root();
  el.addEventListener("click", async (e) => {
    const t = e.target;
    let b;
    if ((b = t.closest("[data-dxaba]"))) {
      S.aba = b.dataset.dxaba.split("|")[1];
      return desenhar();
    }
    if ((b = t.closest("[data-cfv]"))) {
      S.cf.v = b.dataset.cfv.split("|")[1];
      return desenhar();
    }
    if ((b = t.closest("[data-dxest]"))) {
      S.est = b.dataset.dxest;
      S.sel.clear();
      return desenhar();
    }
    if ((b = t.closest("[data-dxt]"))) {
      S.tipo = b.dataset.dxt.split("|")[1];
      return desenhar();
    }
    if (t.closest("[data-dxfalta]")) {
      S.verFalta = !S.verFalta;
      return desenhar();
    }
    if (t.closest("[data-dxcfg]")) {
      try {
        S.d.cfg = await apiRequest("/finance/documentos/cfg", { method: "PUT", body: { email: root().querySelector("#dxMail").value } });
        toast("Email do X-Soft gravado.", { type: "success" });
        desenhar();
      } catch (er) {
        toast(er.data?.message || er.message || "Não foi possível gravar.", { type: "error" });
      }
      return;
    }
    if ((b = t.closest("[data-dxsend]"))) return enviar(b.dataset.dxsend);
    if ((b = t.closest("[data-dxun]"))) return marcar([b.dataset.dxun], "repor");
    if ((b = t.closest("[data-dxacao]"))) return marcar([...S.sel], b.dataset.dxacao);
    if (t.closest("[data-dxclr]")) {
      S.sel.clear();
      return desenhar();
    }
    if ((b = t.closest("[data-d4del]"))) {
      if (!window.confirm("Apagar este documento do arquivo?")) return;
      try {
        await apiRequest(`/finance/documentos/arquivo/${b.dataset.d4del}`, { method: "DELETE" });
        toast("Documento apagado.", { type: "success" });
        await carregar();
      } catch (er) {
        toast(er.message || "Não foi possível apagar.", { type: "error" });
      }
    }
  });
  el.addEventListener("change", (e) => {
    const t = e.target;
    if (t.dataset.dxsel) {
      if (t.checked) S.sel.add(t.dataset.dxsel);
      else S.sel.delete(t.dataset.dxsel);
      return desenhar();
    }
    if (t.dataset.dxall !== undefined) {
      const X = filtrar(S.d.docs.filter((d) => S.d.xsoftTipos.includes(d.tipo)), S).slice(0, 500);
      X.forEach((d) => (t.checked ? S.sel.add(d.key) : S.sel.delete(d.key)));
      return desenhar();
    }
    if (t.dataset.cfk) {
      S.cf[t.dataset.cfk] = t.value;
      if (t.dataset.cfk === "c") S.cf.m = "";
      return desenhar();
    }
    if (t.dataset.dxmes !== undefined) {
      S.mes = t.value;
      return desenhar();
    }
    if (t.dataset.d4f) {
      S[t.dataset.d4f] = t.value;
      desenhar();
    }
  });
  let tq = null;
  el.addEventListener("input", (e) => {
    if (e.target.dataset.dxq === undefined) return;
    S.q = e.target.value;
    clearTimeout(tq);
    const pos = e.target.selectionStart;
    tq = setTimeout(() => {
      desenhar();
      const n = root().querySelector("[data-dxq]");
      n?.focus();
      n?.setSelectionRange(pos, pos);
    }, 200);
  });
  desenhar();
  await carregar();
}
