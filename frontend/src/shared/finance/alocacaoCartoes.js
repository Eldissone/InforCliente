/**
 * T6 Alocação de Cartões — igual ao `V.faloc` do protótipo (v364 + v531 + v536):
 *  · separadores Todos os cartões / Fundo de Maneio / Cartão de Crédito;
 *  · filtros Pesquisar · Estado · Obra, com a contagem alocados/disponíveis;
 *  · uma linha por cartão: Cartão · Validade · Responsável · Obra / Localização ·
 *    Desde · Estado · Devolução / Alocar (clicar na linha abre a alocação);
 *  · Histórico de Alocações (todas, atuais e anteriores) com Dias, Carregado e
 *    Gasto, e filtro por cartão;
 *  · o painel lateral «Alocação de Cartão / Conta» para criar e editar.
 *  · v725–v727: estado do cartão (bom / estragado) editável numa alocação já
 *    devolvida; cartão disponível que voltou estragado aparece «Estragado»;
 *    histórico numa secção fechada, com filtro por datas.
 */

import { apiRequest } from "../../services/api.js";
import { toast } from "../ui.js";
import { can } from "../permissions.js";
import { esc, fmtData, codigoNoCabecalho, seg, vazio, erro } from "./f2Ui.js";
import { abrirGerirCartao, pillEstado } from "./gerirCartao.js";

const root = () => document.getElementById("financeRoot");
const S = { al: null, cards: null, obras: [], pessoas: [], erro: null, t: "", est: "", obra: "", hc: "", q: "", hDe: "", hAte: "", hOpen: false, k: "" };

// Protótipo v742: barra «Estado dos Cartões» (só os estados que há)
const EST_CHIPS = [["caducado", "⚠ Caducados"], ["breve", "Caducam em ≤ 2 Meses"], ["semval", "Sem Validade"], ["pedido", "Novo Cartão Pedido"], ["anulado", "Anulados"], ["semcartao", "Conta Sem Cartão"]];
const norm = (v) =>
  String(v ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .trim();
const fmt = (v) => (Number(v) || 0).toLocaleString("pt-PT", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const nomeCartao = (c) => [c?.bank, c?.label].filter(Boolean).join(" ") || "?";
const podeEditar = () => can("financeiro", "edit");
const hojeIso = () => new Date().toISOString().slice(0, 10);
const iso = (d) => (d ? String(d).slice(0, 10) : "");
const nomeObra = (o) => [o?.code || o?.referencia, o?.name].filter(Boolean).join(" · ");

/** Alocação em curso de um cartão (sem devolução, ou devolução ainda no futuro). */
function alocAtual(cardId) {
  const hoje = hojeIso();
  return (S.al || [])
    .filter((a) => a.cardId === cardId && (!a.endDate || iso(a.endDate) >= hoje) && iso(a.startDate) <= hoje)
    .sort((a, b) => iso(b.startDate).localeCompare(iso(a.startDate)))[0] || null;
}

/** Última alocação já devolvida de um cartão (para saber se voltou estragado — protótipo v726/v727). */
function ultimaDevolvida(cardId) {
  return (S.al || [])
    .filter((a) => a.cardId === cardId && a.endDate)
    .sort((a, b) => iso(b.endDate).localeCompare(iso(a.endDate)) || iso(b.startDate).localeCompare(iso(a.startDate)))[0] || null;
}

/** «Estragado por X — obs» (como o servidor grava) → { por, obs }. */
function lerEstrago(notas) {
  const t = String(notas || "");
  const m = t.match(/^Estragado por (.+?)(?: — ([\s\S]*))?$/);
  return m ? { por: m[1], obs: m[2] || "" } : { por: "", obs: t };
}

const localDe = (a) => (a?.project ? nomeObra(a.project) : a?.location || "");

/** Funcionário? (lista do RH). Sem lista disponível, não se avisa. */
function tipoPessoa(nome) {
  const n = norm(nome);
  if (!n || !S.pessoas.length) return "";
  if (n === "financeiro") return "Área";
  return S.pessoas.some((p) => norm(p) === n) ? "Funcionário" : "externo";
}

function cartoesDaLista() {
  const ativos = (S.cards || []).filter((c) => c.active !== false);
  const distrib = ativos.filter((c) => c.type === "PREPAGO" || c.type === "CREDITO");
  return (distrib.length ? distrib : ativos).sort((a, b) => nomeCartao(a).localeCompare(nomeCartao(b), "pt", { numeric: true }));
}

function desenhar() {
  const el = root();
  if (S.erro) return (el.innerHTML = erro(S.erro));
  if (!S.al) return (el.innerHTML = vazio("A carregar…"));
  const hoje = hojeIso();
  const q = norm(S.q);

  // ── Cartões: uma linha por cartão ──
  const CT = cartoesDaLista().filter((c) => !S.t || c.type === S.t);
  const linhas = CT.map((c) => {
    const a = alocAtual(c.id);
    const val = c.validade || (c.expiresAt ? String(c.expiresAt).slice(0, 7) : "");
    // v727: cartão disponível que voltou estragado → só «Estragado».
    const ud = a ? null : ultimaDevolvida(c.id);
    const estrago = ud && ud.returnState === "ESTRAGADO" ? ud : null;
    return { c, a, val, venc: Boolean(val && val < hoje.slice(0, 7)), est: a ? "Alocado" : estrago ? "Estragado" : "Disponível", estrago, ec: c.estado || null };
  }).filter(
    (x) =>
      (!S.k || x.ec?.k === S.k) &&
      (!S.est || x.est === S.est) &&
      (!S.obra || (S.obra === "__sem" ? x.a && !x.a.projectId : x.a?.projectId === S.obra)) &&
      (!q || norm([nomeCartao(x.c), x.c.lastDigits, x.a?.responsible, localDe(x.a), x.a?.notes].join(" ")).includes(q))
  );
  const nAloc = CT.filter((c) => alocAtual(c.id)).length;
  const nEstr = CT.filter((c) => !alocAtual(c.id) && ultimaDevolvida(c.id)?.returnState === "ESTRAGADO").length;
  const obrasComAloc = (S.obras || []).filter((o) => (S.al || []).some((a) => a.projectId === o.id));
  const nK = (k) => CT.filter((c) => c.estado?.k === k).length;
  const chips = EST_CHIPS.filter(([k]) => nK(k));
  const barra = chips.length
    ? `<div class="b742" style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;margin:0 0 8px"><span class="fx2-mut">Estado dos Cartões:</span>${chips
        .map(([k, t]) => `<button type="button" class="fx2-chip${S.k === k ? " on" : ""}" data-t6k="${k}"><span>${t}</span><b>${nK(k)}</b></button>`)
        .join("")}${S.k ? `<button type="button" class="finance-btn finance-btn--sm" data-t6k="">✕ Ver Todos</button>` : ""}</div>`
    : "";

  // ── Histórico ──
  const cardsComHist = [...new Map((S.al || []).filter((a) => a.card).map((a) => [a.cardId, a.card])).values()].sort((a, b) =>
    nomeCartao(a).localeCompare(nomeCartao(b), "pt", { numeric: true })
  );
  const H0 = (S.al || []).filter((a) => (!S.hc || a.cardId === S.hc) && (!q || norm([nomeCartao(a.card), a.responsible, localDe(a), a.notes, a.returnNotes].join(" ")).includes(q)));
  // v725: filtro por datas — alocações que tocam o intervalo De … Até.
  const H = H0.filter((a) => (!S.hDe || (iso(a.endDate) || "9999") >= S.hDe) && (!S.hAte || iso(a.startDate) <= S.hAte)).sort((a, b) =>
    iso(b.startDate).localeCompare(iso(a.startDate))
  );
  const hAberto = S.hOpen || Boolean(S.hc || S.hDe || S.hAte);

  el.innerHTML = `
    <div class="t6-tabs">${seg("t6", "t", S.t, [["", "Todos os cartões"], ["PREPAGO", "Fundo de Maneio"], ["CREDITO", "Cartão de Crédito"]])}</div>
    ${barra}
    <div class="t6-flt">
      <label>Pesquisar<input type="search" class="finance-input" data-t6q placeholder="cartão, responsável, obra…" value="${esc(S.q)}"></label>
      <label>Estado<select class="finance-input" data-t6sel="est">
        <option value=""${!S.est ? " selected" : ""}>Todos (${CT.length})</option>
        <option value="Alocado"${S.est === "Alocado" ? " selected" : ""}>Alocado</option>
        <option value="Disponível"${S.est === "Disponível" ? " selected" : ""}>Disponível</option>
        <option value="Estragado"${S.est === "Estragado" ? " selected" : ""}>Estragado</option>
      </select></label>
      <label>Obra<select class="finance-input" data-t6sel="obra">
        <option value="">Todas</option>
        <option value="__sem"${S.obra === "__sem" ? " selected" : ""}>Sem obra (sede / outra localização)</option>
        ${obrasComAloc.map((o) => `<option value="${esc(o.id)}"${S.obra === o.id ? " selected" : ""}>${esc(nomeObra(o))}</option>`).join("")}
      </select></label>
      ${S.q || S.est || S.obra ? `<button type="button" class="finance-btn finance-btn--sm" data-t6clear>✕ Limpar filtros</button>` : ""}
      <span class="fx2-mut t6-cnt">${nAloc} alocado(s) · ${CT.length - nAloc - nEstr} disponível(eis)${nEstr ? ` · ${nEstr} estragado(s)` : ""}</span>
    </div>

    <section class="fx2-blk t6-blk">
      ${
        linhas.length
          ? `<div class="fx2-tw"><table class="fx2-t t6-t t746">
        <colgroup><col style="width:14%"><col style="width:9%"><col style="width:22%"><col><col style="width:10%"><col style="width:10%"><col style="width:13%"></colgroup>
        <thead><tr><th>Cartão</th><th>Validade</th><th>Responsável</th><th>Obra / Localização</th><th>Desde</th><th>Estado</th><th></th></tr></thead>
        <tbody>${linhas
          .map(({ c, a, val, venc, est, estrago, ec }) => {
            const bloq = !a && ec?.bloq;
            const tp = a ? tipoPessoa(a.responsible) : "";
            return `<tr${a && podeEditar() ? ` class="t6-r" data-t6edit="${esc(a.id)}" title="Clique para editar"` : ""}>
              <td><b>${esc(nomeCartao(c))}</b>${c.lastDigits ? ` <span class="fx2-mut">•••• ${esc(c.lastDigits)}</span>` : ""}</td>
              <td${venc ? ' class="t6-venc"' : ""} data-t6gc="${esc(c.id)}" title="Gerir o cartão" style="cursor:pointer">${val ? esc(val.split("-").reverse().join("/")) : ec?.k === "semval" ? '<span style="color:var(--pt-warn)">Sem data</span>' : "—"}</td>
              <td style="white-space:normal">${a ? `<b>${esc(a.responsible)}</b>${tp === "externo" ? `<div class="t6-ext">não é funcionário</div>` : ""}` : '<span class="fx2-mut">—</span>'}</td>
              <td style="white-space:normal">${a ? `${esc(localDe(a) || "N/A")}${a.notes ? `<div class="fx2-mut">${esc(a.notes)}</div>` : ""}` : '<span class="fx2-mut">Área Financeira</span>'}</td>
              <td>${a ? fmtData(a.startDate) : "—"}</td>
              <td>${bloq ? pillEstado(ec) : `<span class="fcal-pill ${a ? "fcal-pill--warn" : estrago ? "fcal-pill--bad" : "fcal-pill--good"}"${estrago ? ` title="${esc(`Devolvido estragado em ${fmtData(estrago.endDate)}${estrago.returnNotes ? ` · ${estrago.returnNotes}` : ""}`)}"` : ""}>${est}</span>`}</td>
              <td class="r">${
                podeEditar()
                  ? a
                    ? `<button type="button" class="finance-btn finance-btn--sm" data-t6dev="${esc(a.id)}">Devolução</button>`
                    : bloq
                      ? `<button type="button" class="finance-btn finance-btn--sm" data-t6gc="${esc(c.id)}" title="${esc(`Não se pode alocar: ${ec.bloq}`)}">Gerir Cartão</button>`
                      : `<button type="button" class="finance-btn finance-btn--sm finance-btn--primary" data-t6aloc="${esc(c.id)}">Alocar</button>`
                  : ""
              }</td>
            </tr>`;
          })
          .join("")}</tbody></table></div>`
          : `<p class="fx2-mut t6-vazio">${CT.length ? "Nenhum cartão com estes filtros." : "Ainda não há cartões de fundo de maneio. Crie-os em Contas e Cartões."}</p>`
      }
    </section>

    <details class="fx2-blk t6-blk t6-hist" data-t6hist${hAberto ? " open" : ""}>
      <summary class="t6-hsum"><b>Histórico de Alocações</b> <span class="fx2-mut">(${H.length}${H.length !== (S.al || []).length ? ` de ${(S.al || []).length}` : ""})</span></summary>
      <div class="t6-hh">
        <span class="fx2-mut">cada entrega e devolução fica registada; o carregado e o gasto são os movimentos do cartão nesse período</span>
        <span class="t6-sp"></span>
        <label>Cartão <select class="finance-input" data-t6sel="hc">
          <option value="">Todos</option>
          ${cardsComHist.map((c) => `<option value="${esc(c.id)}"${S.hc === c.id ? " selected" : ""}>${esc(nomeCartao(c))}</option>`).join("")}
        </select></label>
        <label>De <input type="date" class="finance-input" data-t6sel="hDe" value="${esc(S.hDe)}"></label>
        <label>Até <input type="date" class="finance-input" data-t6sel="hAte" value="${esc(S.hAte)}"></label>
        ${S.hc || S.hDe || S.hAte ? `<button type="button" class="finance-btn finance-btn--sm" data-t6hclear>limpar</button>` : ""}
      </div>
      ${
        H.length
          ? `<div class="fx2-tw"><table class="fx2-t t6-t t746">
        <colgroup><col style="width:12%"><col style="width:18%"><col><col style="width:9%"><col style="width:11%"><col style="width:6%"><col style="width:12%"><col style="width:12%"></colgroup>
        <thead><tr><th>Cartão</th><th>Responsável</th><th>Obra / Localização</th><th class="c">Entrega</th><th class="c">Devolução</th><th class="r">Dias</th><th class="r">Carregado</th><th class="r">Gasto</th></tr></thead>
        <tbody>${H.map((a) => {
          const atual = !a.endDate || iso(a.endDate) >= hoje;
          const dias = a.dias ?? Math.max(0, Math.round((new Date(iso(a.endDate) || hoje) - new Date(iso(a.startDate))) / 86400000));
          return `<tr${podeEditar() ? ` class="t6-r" data-t6edit="${esc(a.id)}"` : ""}${a.notes ? ` title="${esc(a.notes)}"` : ""}>
            <td><b>${esc(nomeCartao(a.card))}</b>${a.returnState === "ESTRAGADO" ? ` <span class="fcal-pill fcal-pill--bad"${a.returnNotes ? ` title="${esc(a.returnNotes)}"` : ""}>estragado</span>` : ""}</td>
            <td>${esc(a.responsible)}</td>
            <td>${esc(localDe(a) || "N/A")}</td>
            <td class="c">${fmtData(a.startDate)}</td>
            <td class="c">${a.endDate ? fmtData(a.endDate) : ""}${atual ? ' <span class="fcal-pill fcal-pill--warn">atual</span>' : ""}</td>
            <td class="r">${dias}</td>
            <td class="r">${a.carregado > 0 ? fmt(a.carregado) : "—"}</td>
            <td class="r">${a.gasto > 0 ? fmt(a.gasto) : "—"}</td>
          </tr>`;
        }).join("")}</tbody></table></div>`
          : `<p class="fx2-mut t6-vazio">${(S.al || []).length ? "Nenhuma alocação com estes filtros." : "Sem alocações."}</p>`
      }
    </details>`;
}

async function carregar() {
  try {
    const [al, cards, obras] = await Promise.all([
      apiRequest("/finance/card-allocations"),
      apiRequest("/finance/cards"),
      apiRequest("/finance/options/projects"),
    ]);
    S.al = al.items || [];
    S.cards = cards.items || [];
    S.obras = obras.items || [];
    S.erro = null;
  } catch (e) {
    S.erro = e.message;
  }
  desenhar();
}

/** Funcionários do RH, para sugerir e avisar «pessoa externa». Sem acesso, segue sem lista. */
async function carregarPessoas() {
  try {
    const r = await apiRequest("/personnel?pageSize=200");
    S.pessoas = (r.items || [])
      .filter((p) => p.active !== false)
      .map((p) => [p.firstName, p.lastName].filter(Boolean).join(" ").trim())
      .filter(Boolean);
  } catch {
    S.pessoas = [];
  }
}

// ───────────── Painel lateral «Alocação de Cartão / Conta» (como o fxOpen do protótipo) ─────────────

function fecharPainel() {
  document.querySelector(".t6d-ov")?.remove();
  document.querySelector(".t6d")?.remove();
  document.removeEventListener("keydown", escFecha);
}
function escFecha(e) {
  if (e.key === "Escape") fecharPainel();
}

/** a = alocação a editar (ou null); pre = valores iniciais para uma nova (ex.: cartão escolhido). */
function abrirPainel(a = null, pre = {}) {
  fecharPainel();
  const o = {
    cardId: a?.cardId || pre.cardId || "",
    ini: iso(a?.startDate) || hojeIso(),
    fim: iso(a?.endDate),
    obraId: a?.projectId || "",
    local: a?.location || "",
    resp: a?.responsible || "",
    obs: a?.notes || "",
    // v725: estado do cartão na devolução (só numa alocação que já existe).
    estado: a?.returnState === "ESTRAGADO" ? "ESTRAGADO" : "BOM",
    ...(() => {
      const e = a?.returnState === "ESTRAGADO" ? lerEstrago(a.returnNotes) : { por: "", obs: "" };
      return { estrPor: e.por, estrObs: e.obs };
    })(),
  };
  const cartoes = (S.cards || []).filter((c) => c.active !== false || c.id === o.cardId);
  const emUso = new Map((S.al || []).filter((x) => !x.endDate && x.id !== a?.id).map((x) => [x.cardId, x]));

  const ov = document.createElement("div");
  ov.className = "t6d-ov";
  const p = document.createElement("aside");
  p.className = "t6d";
  p.setAttribute("role", "dialog");
  p.setAttribute("aria-modal", "true");
  p.innerHTML = `
    <div class="t6d-h">
      <div>
        <div class="t6d-k">${a ? "ALOCAÇÃO" : "NOVA ALOCAÇÃO"}</div>
        <h2>Alocação de Cartão / Conta</h2>
        <p>Indique quem fica com o cartão, onde, e de quando a quando. Ao entregar um cartão a outra pessoa, a alocação anterior fecha-se sozinha na data de entrega.</p>
      </div>
      <button type="button" class="t6d-x" data-t6d="close">Fechar</button>
    </div>
    <section class="fxsec t6d-sec">
      <div class="fxg">
        <label><span>Cartão / conta <b class="t6d-rq">*</b></span>
          <select class="finance-input" data-f="cardId"><option value="">— escolher —</option>${cartoes
            .map((c) => {
              const ou = emUso.get(c.id);
              // v742: cartões caducados, anulados, sem cartão ou à espera de novo não se escolhem
              const bl = c.estado?.bloq && c.id !== o.cardId;
              return `<option value="${esc(c.id)}"${c.id === o.cardId ? " selected" : ""}${bl ? " disabled" : ""}>${esc(nomeCartao(c))}${c.lastDigits ? ` · •••• ${esc(c.lastDigits)}` : ""}${ou ? ` (com ${esc(ou.responsible)})` : ""}${bl ? ` — ${esc(c.estado.t)}` : c.estado?.k === "semval" ? " — sem validade" : ""}</option>`;
            })
            .join("")}</select></label>
        <label><span>Data de entrega <b class="t6d-rq">*</b></span><input type="date" class="finance-input" data-f="ini" value="${esc(o.ini)}"></label>
        <label><span>Data de devolução</span><input type="date" class="finance-input" data-f="fim" value="${esc(o.fim)}"><small>vazio = ainda está com a pessoa</small></label>
        <label><span>Obra</span><select class="finance-input" data-f="obraId"><option value="">— não está em obra (N/A) —</option>${(S.obras || [])
          .map((x) => `<option value="${esc(x.id)}"${x.id === o.obraId ? " selected" : ""}>${esc(nomeObra(x))}</option>`)
          .join("")}</select></label>
        <label data-t6d-local${o.obraId ? " hidden" : ""}><span>Localização (se não for obra)</span><input class="finance-input" data-f="local" value="${esc(o.local)}" placeholder="ex.: SNG - R. Sul · Viagem ao Cunene"></label>
        <label><span>Responsável <b class="t6d-rq">*</b></span><input class="finance-input" data-f="resp" list="t6dResp" value="${esc(o.resp)}" placeholder="escolha da lista ou escreva o nome">
          <datalist id="t6dResp">${S.pessoas.map((n) => `<option value="${esc(n)}">Funcionário</option>`).join("")}<option value="Financeiro">Área</option></datalist>
          <small data-t6d-tp></small></label>
        <label class="w2"><span>Observações</span><input class="finance-input" data-f="obs" value="${esc(o.obs)}"></label>
      </div>
    </section>
    ${
      a
        ? `<section class="fxsec t6d-sec" data-t6d-estsec${o.fim ? "" : " hidden"}>
      <h3 class="t6d-sub">Estado do Cartão na Devolução</h3>
      <div class="t6d-seg" role="group">
        <button type="button" data-t6d-est="BOM"${o.estado === "BOM" ? ' class="on"' : ""}>Em bom estado</button>
        <button type="button" data-t6d-est="ESTRAGADO"${o.estado === "ESTRAGADO" ? ' class="on"' : ""}>Estragado / danificado</button>
      </div>
      <div class="fxg" data-t6d-estr${o.estado === "ESTRAGADO" ? "" : " hidden"} style="margin-top:8px">
        <label><span>Estragado por <b class="t6d-rq">*</b></span><input class="finance-input" data-f="estrPor" list="t6dResp" value="${esc(o.estrPor || o.resp)}"></label>
        <label class="w2"><span>O que aconteceu</span><input class="finance-input" data-f="estrObs" value="${esc(o.estrObs)}" placeholder="ex.: cartão partido, chip danificado"></label>
      </div>
    </section>`
        : ""
    }
    <div class="t6d-ft">
      <span class="t6d-st" data-t6d-st></span>
      ${a ? `<button type="button" class="finance-btn t6d-del" data-t6d="del">Apagar</button>` : ""}
      <button type="button" class="finance-btn" data-t6d="close">Cancelar</button>
      <button type="button" class="finance-btn finance-btn--primary t6d-ok" data-t6d="save">Gravar</button>
    </div>`;
  document.body.appendChild(ov);
  document.body.appendChild(p);
  requestAnimationFrame(() => {
    ov.classList.add("open");
    p.classList.add("open");
  });
  document.addEventListener("keydown", escFecha);
  ov.addEventListener("click", fecharPainel);

  const f = (k) => p.querySelector(`[data-f="${k}"]`);
  const tpEl = p.querySelector("[data-t6d-tp]");
  const avisoResp = () => {
    const tp = tipoPessoa(f("resp").value);
    tpEl.className = tp === "externo" ? "t6d-bad" : tp ? "t6d-good" : "";
    tpEl.textContent = tp === "externo" ? "Pessoa externa à empresa (não é funcionário)" : tp ? `✓ ${tp}` : "";
  };
  avisoResp();
  f("resp").addEventListener("input", avisoResp);
  f("obraId").addEventListener("change", () => {
    p.querySelector("[data-t6d-local]").hidden = Boolean(f("obraId").value);
  });
  // A secção do estado do cartão só aparece quando há data de devolução.
  const estSec = p.querySelector("[data-t6d-estsec]");
  if (estSec) f("fim").addEventListener("input", () => (estSec.hidden = !f("fim").value));

  p.addEventListener("click", async (e) => {
    const eb = e.target.closest("[data-t6d-est]");
    if (eb) {
      o.estado = eb.dataset.t6dEst;
      p.querySelectorAll("[data-t6d-est]").forEach((x) => x.classList.toggle("on", x === eb));
      p.querySelector("[data-t6d-estr]").hidden = o.estado !== "ESTRAGADO";
      if (o.estado === "ESTRAGADO" && !f("estrPor").value.trim()) f("estrPor").value = f("resp").value;
      return;
    }
    const b = e.target.closest("[data-t6d]");
    if (!b) return;
    const acao = b.dataset.t6d;
    if (acao === "close") return fecharPainel();
    const st = p.querySelector("[data-t6d-st]");

    if (acao === "del") {
      if (!confirm("Apagar esta alocação (registada por engano)? Não se pode desfazer.")) return;
      try {
        await apiRequest(`/finance/card-allocations/${a.id}`, { method: "DELETE" });
        fecharPainel();
        toast("Alocação apagada.");
        carregar();
      } catch (err) {
        st.textContent = err.message || "Não foi possível apagar.";
      }
      return;
    }

    // Gravar
    const v = {
      cardId: f("cardId").value,
      ini: f("ini").value,
      fim: f("fim").value,
      obraId: f("obraId").value,
      local: f("local").value.trim(),
      resp: f("resp").value.trim(),
      obs: f("obs").value.trim(),
    };
    const falta = [];
    if (!v.cardId) falta.push("cartão / conta");
    if (!v.ini) falta.push("data de entrega");
    if (v.resp.length < 2) falta.push("responsável");
    if (v.fim && v.ini && v.fim < v.ini) falta.push("a devolução é anterior à entrega");
    const comEstado = Boolean(a && v.fim);
    if (comEstado && o.estado === "ESTRAGADO" && f("estrPor").value.trim().length < 2) falta.push("quem estragou o cartão");
    if (falta.length) {
      st.textContent = `Falta preencher: ${falta.join(", ")}.`;
      return;
    }
    const body = { cardId: v.cardId, responsavel: v.resp, obraId: v.obraId || null, local: v.obraId ? null : v.local || null, inicio: v.ini, fim: v.fim || null, notas: v.obs || null };
    if (comEstado) {
      // Só se envia quando mudou — sem mudança o servidor deixa tudo como estava.
      const antes = a.returnState === "ESTRAGADO" ? { e: "ESTRAGADO", ...lerEstrago(a.returnNotes) } : { e: "BOM", por: "", obs: "" };
      const agora = o.estado === "ESTRAGADO" ? { e: "ESTRAGADO", por: f("estrPor").value.trim(), obs: f("estrObs").value.trim() } : { e: "BOM", por: "", obs: "" };
      if (agora.e !== antes.e || agora.por !== antes.por || agora.obs !== antes.obs) {
        body.estado = agora.e;
        if (agora.e === "ESTRAGADO") Object.assign(body, { estragadoPor: agora.por, estadoObs: agora.obs || null });
      }
    }
    b.disabled = true;
    try {
      if (a) await apiRequest(`/finance/card-allocations/${a.id}`, { method: "PATCH", body });
      else await apiRequest("/finance/card-allocations", { method: "POST", body });
      fecharPainel();
      toast("Alocação gravada.");
      carregar();
    } catch (err) {
      b.disabled = false;
      st.textContent = err?.data?.errors?.[0] || err.message || "Não foi possível gravar.";
    }
  });
}

/** Devolução: abre a alocação com a data de devolução preenchida com hoje. */
function devolver(a) {
  abrirPainel(a);
  const fim = document.querySelector('.t6d [data-f="fim"]');
  if (fim && !fim.value) {
    fim.value = hojeIso();
    fim.focus();
  }
}

export async function render() {
  codigoNoCabecalho("T6");
  const params = new URLSearchParams(window.location.search);
  if (params.get("q")) S.q = params.get("q");
  if (params.get("t")) S.t = params.get("t");
  const acts = document.getElementById("financePageActions");
  if (acts && podeEditar()) {
    acts.innerHTML = `<button type="button" class="finance-btn finance-btn--primary" id="t6Nova">+ Nova Alocação</button>`;
    document.getElementById("t6Nova").onclick = () => S.al && abrirPainel();
  }
  const el = root();
  el.addEventListener("click", (e) => {
    const t = e.target;
    const b = t.closest("[data-t6]");
    if (b) {
      const [k, v] = b.dataset.t6.split("|");
      S[k] = v;
      return desenhar();
    }
    if (t.closest("[data-t6clear]")) {
      S.q = S.est = S.obra = "";
      return desenhar();
    }
    if (t.closest("[data-t6hclear]")) {
      S.hc = S.hDe = S.hAte = "";
      S.hOpen = true;
      return desenhar();
    }
    const kb = t.closest("[data-t6k]");
    if (kb) {
      S.k = kb.dataset.t6k;
      return desenhar();
    }
    const gc = t.closest("[data-t6gc]");
    if (gc) {
      const conta = (S.cards || []).find((c) => c.id === gc.dataset.t6gc);
      if (conta) abrirGerirCartao({ ...conta, allocation: conta.allocation }, { onSaved: carregar });
      return;
    }
    const alBtn = t.closest("[data-t6aloc]");
    if (alBtn) return abrirPainel(null, { cardId: alBtn.dataset.t6aloc });
    const dv = t.closest("[data-t6dev]");
    if (dv) return devolver(S.al.find((a) => a.id === dv.dataset.t6dev));
    const row = t.closest("[data-t6edit]");
    if (row && !t.closest("button,a,select,input")) return abrirPainel(S.al.find((a) => a.id === row.dataset.t6edit));
  });
  el.addEventListener("change", (e) => {
    const sel = e.target.closest("[data-t6sel]");
    if (!sel) return;
    S[sel.dataset.t6sel] = sel.value;
    desenhar();
  });
  // Lembrar se o histórico está aberto ou fechado entre redesenhos.
  el.addEventListener(
    "toggle",
    (e) => {
      if (e.target?.matches?.("[data-t6hist]")) S.hOpen = e.target.open;
    },
    true
  );
  el.addEventListener("input", (e) => {
    if (e.target.dataset.t6q === undefined) return;
    S.q = e.target.value;
    const pos = e.target.selectionStart;
    desenhar();
    const n = root().querySelector("[data-t6q]");
    if (n) {
      n.focus();
      n.setSelectionRange(pos, pos);
    }
  });
  desenhar();
  await Promise.all([carregar(), carregarPessoas()]);
  desenhar();
}
