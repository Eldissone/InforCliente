/**
 * Plano v746 Fase C (protótipo v669): Painel de Compras e Pedidos de Compra.
 *
 * O Pedido de Compra é a porta de entrada de todas as compras (Obras, Frota / Oficina, Sede).
 * Fases: Pedido → Em Cotação → Por Aprovar → Encomendado → Em Entrega → Entregue (ou Cancelado).
 * Cada pedido tem a barra das fases, os artigos, a conversa e o histórico.
 * «Pedir Cotação» (Compras) cria as necessidades nas Cotações, ligadas ao pedido.
 * Servidor: `/compras/pedidos`.
 */

import { apiRequest } from "../../services/api.js";
import { toast } from "../ui.js";
import { esc, fmtData, vazio, erro, root, chip, norm, pesquisa, ligar } from "./ui.js";
import { abrirLateral } from "../finance/janelaLateral.js";
import { getSessionUser } from "../../services/auth.js";

const S = { d: null, erro: null, vista: "painel", f: "", q: "", alerta: "", obras: null };
const ATIVAS = ["PEDIDO", "EM_COTACAO", "POR_APROVAR", "ENCOMENDADO", "EM_ENTREGA"];
const hoje = () => new Date().toISOString().slice(0, 10);
const dias = (d) => Math.max(0, Math.round((Date.now() - new Date(d).getTime()) / 86400000));
const destino = (p) => (p.area === "OBRA" ? p.obra || "Obra" : `${({ FROTA: "Frota", OFICINA: "Oficina", SEDE: "Sede" })[p.area] || p.area}${p.vehicle ? ` · ${p.vehicle}` : ""}`);

async function carregar() {
  try {
    S.d = await apiRequest("/compras/pedidos");
    S.erro = null;
  } catch (e) {
    S.erro = e.data?.message || e.message;
  }
  desenhar();
}

function desenhar() {
  const el = root();
  if (S.erro) return (el.innerHTML = erro(S.erro));
  if (!S.d) return (el.innerHTML = vazio("A carregar…"));
  el.innerHTML = S.vista === "painel" ? painel() : lista();
}

const pesquisar = (L) => {
  const q = norm(S.q).trim();
  return q ? L.filter((p) => norm([p.number, p.title, p.requestedByName, destino(p), (p.items || []).map((i) => i.desc).join(" ")].join(" ")).includes(q)) : L;
};

// ── Painel ──
function cartao(p) {
  const atr = p.neededBy && String(p.neededBy).slice(0, 10) < hoje() && ATIVAS.includes(p.phase);
  return `<button type="button" class="cp-card${atr ? " cp-atr" : ""}" data-cpopen="${esc(p.id)}" style="--c:${esc(p.cor)}">
    <div class="cp-ct"><b>${esc(p.number)}</b>${p.urgent ? '<i title="Urgente">❗</i>' : ""}${p.mensagemPorResponder ? '<i title="Mensagem por responder">💬</i>' : ""}<span>${dias(p.createdAt)}d</span></div>
    <div class="cp-cs">${esc(String(p.title || "").slice(0, 60))}</div>
    <div class="cp-cs fx2-mut">${esc(destino(p))}</div>
    <div class="cp-cf">${p.phase === "EM_COTACAO" ? `<span>${p.respostas} resposta(s)</span>` : ""}${p.neededBy ? `<span class="${atr ? "f0-neg" : "fx2-mut"}">até ${fmtData(p.neededBy)}</span>` : ""}</div>
  </button>`;
}

function painel() {
  const A = S.d.alertas;
  const L = pesquisar(S.d.items.filter((p) => ATIVAS.includes(p.phase)));
  const filtro = S.alerta ? new Set(A[S.alerta] || []) : null;
  const ch = (k, t, tom) => ((A[k] || []).length ? `<button type="button" class="cp-al cp-al--${tom}${S.alerta === k ? " on" : ""}" data-cpal="${k}">${t} <b>${A[k].length}</b></button>` : "");
  const alertas = [
    ch("mensagens", "💬 mensagens por responder", "bad"),
    ch("novos", "🆕 pedidos novos", "warn"),
    ch("respostas", "📨 cotações com respostas", "warn"),
    ch("semResposta", "⌛ cotações sem resposta há mais de 3 dias", "warn"),
    ch("aprovacaoParada", "⏳ aprovações paradas", "bad"),
    ch("encomendados", "🧾 encomendados por receber", "neu"),
    ch("atrasados", "⏰ fora do prazo pedido", "bad"),
  ].join("");
  const cols = S.d.fases
    .filter((f) => ATIVAS.includes(f.k))
    .map((f) => {
      const C = L.filter((p) => p.phase === f.k && (!filtro || filtro.has(p.id))).sort((a, b) => Number(b.urgent) - Number(a.urgent) || String(a.createdAt).localeCompare(String(b.createdAt)));
      return `<div class="cp-col"><div class="cp-ch" style="--c:${esc(f.c)}"><b>${esc(f.l)}</b><span>${C.length}</span></div>${C.map(cartao).join("") || '<p class="fx2-mut t3-small" style="padding:6px">—</p>'}</div>`;
    })
    .join("");
  return `<div class="fcal-filtros" style="align-items:center">${pesquisa(S, "pedido, artigo, requisitante…")}${S.alerta ? '<button type="button" class="finance-btn finance-btn--sm" data-cpal="">✕ Limpar filtro</button>' : ""}
      <button type="button" class="finance-btn finance-btn--primary" data-cpnovo style="margin-left:auto">＋ Novo Pedido de Compra</button></div>
    <div class="cp-als">${alertas || '<span class="fx2-mut t3-small">✓ Sem alertas nas compras.</span>'}</div>
    <div class="cp-kan">${cols}</div>
    <p class="fcal-nota">${S.d.todos ? "Todos os pedidos de compra em curso." : "Os seus pedidos de compra."} Os entregues e os cancelados estão em <a href="/compras/pedidos">Pedidos</a>.</p>`;
}

// ── Lista ──
function lista() {
  const L = pesquisar(S.d.items.filter((p) => !S.f || p.phase === S.f));
  return `<div class="fcal-filtros" style="align-items:center">
      ${chip("f", "", S.f, "Todos", S.d.items.length)}${S.d.fases.map((f) => chip("f", f.k, S.f, f.l, f.n)).join("")}
      ${pesquisa(S, "pedido, artigo, requisitante…")}
      <button type="button" class="finance-btn finance-btn--primary" data-cpnovo style="margin-left:auto">＋ Novo Pedido</button></div>
    ${
      L.length
        ? `<div class="fx2-tw"><table class="fx2-t"><thead><tr><th>N.º</th><th>Pedido</th><th>Para</th><th>Requisitante</th><th>Data</th><th>Preciso até</th><th>Fase</th><th class="r">Artigos</th></tr></thead><tbody>${L.map(
            (p) => `<tr data-cpopen="${esc(p.id)}" style="cursor:pointer"><td><b>${esc(p.number)}</b>${p.urgent ? ' <span class="fcal-pill fcal-pill--bad">urgente</span>' : ""}</td>
              <td>${esc(p.title)}${p.mensagemPorResponder ? " 💬" : ""}</td><td class="t3-small">${esc(destino(p))}</td><td class="t3-small">${esc(p.requestedByName || "")}</td>
              <td>${fmtData(p.createdAt)}</td><td>${p.neededBy ? fmtData(p.neededBy) : "—"}</td>
              <td><span class="cp-fase" style="--c:${esc(p.cor)}">${esc(p.fase)}</span></td><td class="r">${(p.items || []).length}</td></tr>`
          ).join("")}</tbody></table></div>`
        : vazio(S.d.items.length ? "Nada com estes filtros." : "Ainda não há pedidos de compra.")
    }`;
}

// ── Janela do pedido ──
async function obras() {
  if (!S.obras) {
    try {
      S.obras = (await apiRequest("/compras-stock/operacoes/opcoes")).obras || [];
    } catch {
      S.obras = [];
    }
  }
  return S.obras;
}

function barraFases(p) {
  const F = S.d.fases.filter((f) => f.k !== "CANCELADO");
  const i = F.findIndex((f) => f.k === p.phase);
  if (p.phase === "CANCELADO") return '<div class="cp-step"><span class="on" style="--c:#b8372b">Cancelado</span></div>';
  return `<div class="cp-step">${F.map((f, k) => `<span class="${k < i ? "feito" : k === i ? "on" : ""}" style="--c:${esc(f.c)}">${esc(f.l)}</span>`).join("")}</div>`;
}

const fmtV = (v) => Number(v || 0).toLocaleString("pt-PT", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const CANAL_L = { email: "E-mail", telefone: "Telefone", presencial: "Presencial", whatsapp: "WhatsApp", portal: "Portal" };

/** O mapa comparativo com pesos, a escolha e as aprovações (Fase C · parte 2). */
export function secMapa(p, m, sel) {
  if (!m) return "";
  const M = m.mapa;
  const F = M.fornecedores;
  const escolhe = m.compras && p.phase === "EM_COTACAO";
  if (!F.length) return `<section class="dsr-sec"><h4 style="margin:0 0 6px">Mapa Comparativo</h4><p class="t3-small fx2-mut" style="margin:0">Ainda não há propostas. Registe-as nas <a href="/Projectos/Cotacao" target="_blank" rel="noopener">Cotações</a> (${(p.needs || []).length} necessidade(s) deste pedido).</p></section>`;
  const prop = (l, fid) => l.propostas.find((x) => x.supplierId === fid);
  const meta = (fid) => M.linhas.flatMap((l) => l.propostas).find((x) => x.supplierId === fid) || {};
  const escolhido = (l) => sel.adj[l.need.id] || (p.choice?.grupos || []).flatMap((g) => g.linhas).find((x) => x.needId === l.need.id)?.quoteId || "";
  const totF = (fid) => M.linhas.reduce((s, l) => s + (escolhido(l) && prop(l, fid)?.id === escolhido(l) ? prop(l, fid).total : 0), 0);
  const tabela = `<div class="fx2-tw"><table class="fx2-t"><thead><tr><th>Artigo</th>${F.map((f) => {
    const q = meta(f.id);
    return `<th class="r">${esc(f.nome)}<div class="t3-small" style="font-weight:400">${
      escolhe
        ? `prazo <input class="finance-input" type="number" min="0" data-mpf="${esc(f.id)}|deliveryDays" value="${esc(q.deliveryDays ?? "")}" style="width:56px;padding:1px 4px"> d ·
           <select class="finance-input" data-mpf="${esc(f.id)}|channel" style="width:auto;padding:1px 4px"><option value="">canal</option>${m.canais.map((c) => `<option value="${c}"${q.channel === c ? " selected" : ""}>${CANAL_L[c]}</option>`).join("")}</select>
           ${q.channel === "telefone" ? `<label><input type="checkbox" data-mpf="${esc(f.id)}|written"${q.written ? " checked" : ""}> confirmado por escrito</label>` : ""}`
        : `${q.deliveryDays != null ? `${esc(q.deliveryDays)} d` : "prazo —"} · ${esc(CANAL_L[q.channel] || "canal —")}${q.creditDays ? ` · ${esc(q.creditDays)} d crédito` : ""}`
    }</div></th>`;
  }).join("")}</tr></thead><tbody>${M.linhas
    .map((l) => {
      const ch = escolhido(l);
      return `<tr><td>${esc(l.need.description)} <span class="t3-small fx2-mut">${esc(l.need.quantity)} ${esc(l.need.unit || "")}</span>${
        escolhe && ch && l.recomendada && ch !== l.recomendada
          ? `<div><input class="finance-input" data-mpjust="${esc(l.need.id)}" value="${esc(sel.just[l.need.id] || "")}" placeholder="Justificação: não é o recomendado *" style="width:100%;margin-top:3px"></div>`
          : ""
      }</td>${F.map((f) => {
        const x = prop(l, f.id);
        if (!x) return '<td class="r fx2-mut">—</td>';
        const on = ch === x.id;
        return `<td class="r" style="${on ? "background:#ecfdf5;" : ""}">${escolhe ? `<label style="cursor:pointer"><input type="radio" name="mp_${esc(l.need.id)}" data-mpadj="${esc(l.need.id)}|${esc(x.id)}"${on ? " checked" : ""}> ` : ""}<b>${fmtV(x.total)}</b>${escolhe ? "</label>" : ""}
          <div class="t3-small fx2-mut">${x.pontos} pts${l.recomendada === x.id ? " ★" : ""} · ef. ${fmtV(x.efetivo)}</div></td>`;
      }).join("")}</tr>`;
    })
    .join("")}</tbody><tfoot><tr><td><b>Adjudicado</b></td>${F.map((f) => `<td class="r"><b>${totF(f.id) ? fmtV(totF(f.id)) : "—"}</b></td>`).join("")}</tr></tfoot></table></div>`;
  const total = M.linhas.reduce((s, l) => s + (l.propostas.find((x) => x.id === escolhido(l))?.total || 0), 0);
  const apr = p.phase === "POR_APROVAR"
    ? `<div class="cp-step" style="margin-top:8px">${m.passos.map((x) => `<span class="${x.feito ? "feito" : x.k === m.proximo ? "on" : ""}" style="--c:#d98a00">${x.feito ? "✓ " : x.k === m.proximo ? "⏳ " : ""}${esc(x.l)}${x.feito ? ` · ${esc(x.feito.por)}` : ""}</span>`).join("")}</div>
       <div style="display:flex;gap:6px;margin-top:8px">${m.possoAprovar ? `<button type="button" class="finance-btn finance-btn--primary" data-mpaprovar>✓ Aprovar${m.proximo === "val" ? " (validar o mapa)" : ""}</button>` : `<span class="t3-small fx2-mut">À espera de: ${esc(m.passos.find((x) => x.k === m.proximo)?.l || "")}</span>`}
       ${m.possoAprovar || m.compras ? '<button type="button" class="finance-btn" data-mpdevolver>↩ Devolver à cotação</button>' : ""}</div>`
    : "";
  return `<section class="dsr-sec"><div style="display:flex;justify-content:space-between;align-items:baseline;gap:8px;flex-wrap:wrap"><h4 style="margin:0">Mapa Comparativo</h4>
      <span class="t3-small fx2-mut">${M.urgente ? "Modo Urgente" : "Normal"} · preço ${M.pesos.preco}% · prazo ${M.pesos.prazo}% · crédito ${M.pesos.cred}% · qualidade ${M.pesos.qual}% · ★ recomendado</span></div>
    ${tabela}
    <p class="t3-small fx2-mut" style="margin:4px 0 0">O crédito conta como «preço efetivo» (desconta ${fmtV(M.taxaMes)} % ao mês pelos dias de crédito).${p.choice ? ` Escolha: <b>${fmtV(p.choice.total)}</b> sem IVA · escalão ${p.choice.escalao} · ${p.choice.cotacoes} cotação(ões) de ${p.choice.minCotacoes} mínimo${p.choice.justMin ? ` — ${esc(p.choice.justMin)}` : ""}.` : ""}</p>
    ${
      escolhe
        ? `<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-top:8px"><span class="t3-small">Total escolhido: <b>${fmtV(total)}</b> (sem IVA)</span>
            <input class="finance-input" data-mpjustmin value="${esc(sel.justMin)}" placeholder="Justificação (se houver menos cotações do que o mínimo do escalão)" style="flex:1;min-width:260px">
            <button type="button" class="finance-btn finance-btn--sm" data-mprec>★ Escolher os recomendados</button>
            <button type="button" class="finance-btn finance-btn--primary" data-mpsub>Submeter para Aprovação</button></div>`
        : ""
    }${apr}</section>`;
}

export function secNotas(p, m) {
  const N = p.orderNotes || [];
  if (!N.length) return "";
  return `<section class="dsr-sec"><h4 style="margin:0 0 6px">Notas de Encomenda</h4>${N.map(
    (n) => `<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;padding:4px 0;border-bottom:1px solid #eef2f7"><b>${esc(n.num)}</b><span>${esc(n.forn)}</span><span class="t3-small">${fmtV(n.total)} (s/ IVA)</span>
      <button type="button" class="finance-btn finance-btn--sm" data-neprint="${esc(n.num)}">🖨 Nota de Encomenda</button>
      ${n.rpId ? `<a class="t3-lnk" href="/Financeiro/novoPedido?id=${encodeURIComponent(n.rpId)}" target="_blank" rel="noopener">Requisição de pagamento ${esc(n.rpNum)}</a>` : m?.compras ? `<button type="button" class="finance-btn finance-btn--sm finance-btn--primary" data-nerp="${esc(n.num)}">Criar Requisição de Pagamento</button>` : ""}</div>`
  ).join("")}<p class="t3-small fx2-mut" style="margin:6px 0 0">A requisição de pagamento segue a Matriz de Aprovação dos pagamentos — a compra e o pagamento são duas aprovações.</p></section>`;
}

/** A nota de encomenda para imprimir (ou guardar em PDF pelo navegador). */
function imprimirNE(p, n) {
  const iva = Number(n.iva) || 0;
  const w = window.open("", "_blank");
  if (!w) return toast("O navegador bloqueou a janela de impressão.", { type: "error" });
  const sub = n.total;
  w.document.write(`<!doctype html><html lang="pt"><head><meta charset="utf-8"><title>${esc(n.num)}</title><style>body{font:13px Inter,Arial,sans-serif;margin:32px;color:#1e293b}h1{font-size:18px;margin:0}table{width:100%;border-collapse:collapse;margin-top:12px}th,td{padding:5px 6px;border-bottom:1px solid #e2e8f0;text-align:left}td.r,th.r{text-align:right}.top{display:flex;justify-content:space-between;border-bottom:2px solid #1f7a42;padding-bottom:8px}.m{color:#64748b;font-size:12px}tfoot td{font-weight:700}</style></head><body>
    <div class="top"><div><b>MBT ENERGIA, LDA</b><div class="m">Compras</div></div><div style="text-align:right"><h1>NOTA DE ENCOMENDA</h1><b>${esc(n.num)}</b><div class="m">Data ${esc(String(n.d).slice(0, 10).split("-").reverse().join("/"))} · Pedido ${esc(p.number)}</div></div></div>
    <table><tbody><tr><th style="width:180px">Fornecedor</th><td>${esc(n.forn)}</td></tr><tr><th>Entregar em</th><td>${esc(destino(p))}</td></tr>
      <tr><th>Prazo de entrega</th><td>${n.deliveryDays != null ? `${esc(n.deliveryDays)} dias` : p.neededBy ? `Até ${esc(fmtData(p.neededBy))}` : "—"}</td></tr><tr><th>Condições de pagamento</th><td>${Number(n.creditDays) > 0 ? `Crédito a ${esc(n.creditDays)} dias` : "Pronto pagamento"}</td></tr></tbody></table>
    <table><thead><tr><th>#</th><th>Descrição</th><th>Un.</th><th class="r">Qtd.</th><th class="r">Preço unit.</th><th class="r">Total</th></tr></thead><tbody>${(n.linhas || []).map((l, i) => `<tr><td>${i + 1}</td><td>${esc(l.desc)}</td><td>${esc(l.un)}</td><td class="r">${esc(l.q)}</td><td class="r">${fmtV(l.pu)}</td><td class="r">${fmtV(l.total)}</td></tr>`).join("")}</tbody>
      <tfoot><tr><td colspan="5" class="r">Subtotal</td><td class="r">${fmtV(sub)}</td></tr><tr><td colspan="5" class="r">IVA ${iva}%</td><td class="r">${fmtV((sub * iva) / 100)}</td></tr><tr><td colspan="5" class="r">Total</td><td class="r">${fmtV(sub * (1 + iva / 100))}</td></tr></tfoot></table>
    <p class="m" style="margin-top:16px"><b>Aprovações:</b> ${Object.entries(p.approvals || {}).map(([k, a]) => `${esc({ comp: "Compras", val: "Validação do mapa", dir: "Direção" }[k] || k)}: ${esc(a.por)} (${esc(String(a.d).slice(0, 10).split("-").reverse().join("/"))})`).join(" · ")}</p>
    <p class="m">Mencionar o número desta nota de encomenda na fatura e na guia de remessa. Só são aceites entregas conformes com esta encomenda.</p>
    <script>window.print()<\/script></body></html>`);
  w.document.close();
}

export async function abrirPedido(id = null) {
  const O = await obras();
  let p = id ? (await apiRequest(`/compras/pedidos/${encodeURIComponent(id)}`)).pedido : null;
  const novo = !p;
  let m = null;
  const sel = { adj: {}, just: {}, justMin: "" };
  const lerMapa = async () => {
    m = p && !["PEDIDO", "CANCELADO"].includes(p.phase) ? await apiRequest(`/compras/pedidos/${encodeURIComponent(p.id)}/mapa`).catch(() => null) : null;
  };
  await lerMapa();
  const f = {
    title: p?.title || "",
    area: p?.area || "OBRA",
    projectId: p?.projectId || "",
    vehicle: p?.vehicle || "",
    urgent: Boolean(p?.urgent),
    neededBy: p?.neededBy ? String(p.neededBy).slice(0, 10) : new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10),
    justification: p?.justification || "",
    items: p?.items?.length ? p.items.map((i) => ({ ...i })) : [{ desc: "", un: "UN", q: 1, obs: "" }],
  };
  abrirLateral({
    kicker: novo ? "COMPRAS · NOVO" : `COMPRAS · ${p.number}`,
    titulo: novo ? "Novo Pedido de Compra" : p.title,
    subtitulo: novo ? "O que é preciso comprar, para onde e para quando" : `pedido por ${p.requestedByName || "—"} em ${fmtData(p.createdAt)}${p.urgent ? " · URGENTE" : ""}`,
    largura: "min(980px, 72vw)",
    corpo: `<div data-cpb></div>`,
    onRender: ({ panel, close }) => {
      const b = panel.querySelector("[data-cpb]");
      const desenharP = () => {
        const comp = S.d?.compras;
        const eu = getSessionUser() || {};
        const ed = novo || (p.phase === "PEDIDO" && (comp || p.requestedById === (eu.id || eu.sub)));
        const fld = (lbl, html, span) => `<label style="display:flex;flex-direction:column;gap:3px${span ? ";grid-column:span 2" : ""}"><span class="t3-small">${lbl}</span>${html}</label>`;
        b.innerHTML = `
          ${novo ? "" : `<section class="dsr-sec">${barraFases(p)}</section>`}
          <section class="dsr-sec"><h4 style="margin:0 0 6px">Pedido</h4>
            <div style="display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px">
              ${fld("O que é preciso (resumo)", `<input class="finance-input" data-cpk="title" value="${esc(f.title)}"${ed ? "" : " disabled"}>`, true)}
              ${fld("Para *", `<select class="finance-input" data-cpk="area"${ed ? "" : " disabled"}>${(S.d?.areas || []).map((a) => `<option value="${a.k}"${f.area === a.k ? " selected" : ""}>${esc(a.l)}</option>`).join("")}</select>`)}
              ${
                f.area === "OBRA"
                  ? fld("Obra *", `<select class="finance-input" data-cpk="projectId"${ed ? "" : " disabled"}><option value="">— escolher —</option>${O.map((o) => `<option value="${esc(o.id)}"${f.projectId === o.id ? " selected" : ""}>${esc(o.code)} · ${esc(String(o.name || "").slice(0, 40))}</option>`).join("")}</select>`)
                  : f.area === "SEDE"
                    ? "<span></span>"
                    : fld("Viatura / equipamento *", `<input class="finance-input" data-cpk="vehicle" value="${esc(f.vehicle)}" placeholder="matrícula"${ed ? "" : " disabled"}>`)
              }
              ${fld("Preciso até", `<input type="date" class="finance-input" data-cpk="neededBy" value="${esc(f.neededBy)}"${ed ? "" : " disabled"}>`)}
              ${fld("Urgente?", `<select class="finance-input" data-cpk="urgent"${ed ? "" : " disabled"}><option value="">Não</option><option value="1"${f.urgent ? " selected" : ""}>Sim — o prazo pesa mais no mapa</option></select>`)}
              ${fld("Justificação", `<input class="finance-input" data-cpk="justification" value="${esc(f.justification)}"${ed ? "" : " disabled"}>`, true)}
            </div>
            <h4 style="margin:10px 0 6px">Artigos</h4>
            <div class="fx2-tw"><table class="fx2-t"><thead><tr><th style="width:50%">Descrição</th><th>Un.</th><th class="r">Qtd.</th><th>Observação</th><th></th></tr></thead><tbody>${f.items
              .map((it, i) =>
                ed
                  ? `<tr><td><input class="finance-input" data-cpi="${i}|desc" value="${esc(it.desc)}" style="width:100%"></td><td><input class="finance-input" data-cpi="${i}|un" value="${esc(it.un)}" style="width:70px"></td>
                     <td><input class="finance-input" type="number" min="0" step="any" data-cpi="${i}|q" value="${esc(it.q)}" style="width:90px;text-align:right"></td><td><input class="finance-input" data-cpi="${i}|obs" value="${esc(it.obs || "")}"></td>
                     <td><button type="button" class="t2-mini" data-cpdel="${i}">×</button></td></tr>`
                  : `<tr><td>${esc(it.desc)}</td><td>${esc(it.un)}</td><td class="r">${esc(it.q)}</td><td class="t3-small">${esc(it.obs || "")}</td><td></td></tr>`
              )
              .join("")}</tbody></table></div>
            ${ed ? '<button type="button" class="finance-btn finance-btn--sm" data-cpadd style="margin-top:6px">＋ Artigo</button>' : ""}
          </section>
          ${!novo && p.phase !== "PEDIDO" ? secMapa(p, m, sel) + secNotas(p, m) : ""}
          ${
            novo
              ? ""
              : `<section class="dsr-sec"><h4 style="margin:0 0 6px">Conversa sobre este Pedido</h4>
              <div class="cp-chat">${(p.chat || []).map((c) => `<div class="cp-msg${c.lado === "comp" ? " comp" : ""}"><b>${esc(c.por || "")}</b> <span class="fx2-mut t3-small">${esc(String(c.d).slice(0, 16).replace("T", " "))}</span><div>${esc(c.t)}</div></div>`).join("") || '<p class="fx2-mut t3-small">Sem mensagens.</p>'}</div>
              <div style="display:flex;gap:6px;margin-top:6px"><input class="finance-input" data-cpmsg placeholder="Escreva uma mensagem…" style="flex:1"><button type="button" class="finance-btn finance-btn--sm" data-cpenv>Enviar</button></div></section>
            <details class="dsr-sec t3-small"><summary><b>Histórico (${(p.history || []).length})</b></summary><ul style="margin:4px 0 0 16px">${(p.history || []).slice().reverse().map((h) => `<li>${esc(String(h.d).slice(0, 16).replace("T", " "))} · ${esc(h.por || "")} — ${esc(h.t)}</li>`).join("")}</ul></details>`
          }
          <p class="dsr-err" data-cperr></p>
          <div class="dsr-foot">
            ${!novo && ["PEDIDO", "EM_COTACAO", "POR_APROVAR"].includes(p.phase) ? '<button type="button" class="finance-btn" data-cpacao="cancelar" style="margin-right:auto">Cancelar o Pedido</button>' : ""}
            <button type="button" class="finance-btn" data-jlx>Fechar</button>
            ${ed ? `<button type="button" class="finance-btn${novo ? " finance-btn--primary" : ""}" data-cpgravar>${novo ? "Enviar às Compras" : "Gravar"}</button>` : ""}
            ${!novo && comp && p.phase === "PEDIDO" ? '<button type="button" class="finance-btn finance-btn--primary" data-cpacao="cotar">💬 Pedir Cotação</button>' : ""}
            ${!novo && comp && p.phase === "ENCOMENDADO" ? '<button type="button" class="finance-btn" data-cpacao="entrega">🚚 Em Entrega</button>' : ""}
            ${!novo && comp && ["ENCOMENDADO", "EM_ENTREGA"].includes(p.phase) ? '<button type="button" class="finance-btn finance-btn--primary" data-cpacao="entregue">✓ Entregue</button>' : ""}
          </div>`;
      };
      desenharP();
      const erroP = (m) => (b.querySelector("[data-cperr]").textContent = m);
      b.addEventListener("input", (e) => {
        const t = e.target;
        if (t.dataset.mpjust) return (sel.just[t.dataset.mpjust] = t.value);
        if (t.dataset.mpjustmin !== undefined) return (sel.justMin = t.value);
        if (t.dataset.cpi) {
          const [i, k] = t.dataset.cpi.split("|");
          f.items[+i][k] = t.value;
        } else if (t.dataset.cpk && t.tagName === "INPUT") f[t.dataset.cpk] = t.value;
      });
      b.addEventListener("change", async (e) => {
        const t = e.target;
        if (t.dataset.mpadj) {
          const [nid, qid] = t.dataset.mpadj.split("|");
          sel.adj[nid] = qid;
          return desenharP();
        }
        if (t.dataset.mpf) {
          const [fid, k] = t.dataset.mpf.split("|");
          try {
            await apiRequest(`/compras/pedidos/${encodeURIComponent(p.id)}/fornecedor/${encodeURIComponent(fid)}`, { method: "PATCH", body: { [k]: k === "written" ? t.checked : t.value } });
            await lerMapa();
            desenharP();
          } catch (er) {
            erroP(er.data?.message || er.message);
          }
          return;
        }
        if (!t.dataset.cpk || t.tagName !== "SELECT") return;
        f[t.dataset.cpk] = t.dataset.cpk === "urgent" ? t.value === "1" : t.value;
        if (t.dataset.cpk === "area") desenharP();
      });
      b.addEventListener("click", async (e) => {
        const t = e.target;
        if (t.closest("[data-cpadd]")) {
          f.items.push({ desc: "", un: "UN", q: 1, obs: "" });
          return desenharP();
        }
        const dl = t.closest("[data-cpdel]");
        if (dl) {
          f.items.splice(+dl.dataset.cpdel, 1);
          if (!f.items.length) f.items.push({ desc: "", un: "UN", q: 1, obs: "" });
          return desenharP();
        }
        try {
          if (t.closest("[data-mprec]")) {
            m.mapa.linhas.forEach((l) => l.recomendada && (sel.adj[l.need.id] = l.recomendada));
            return desenharP();
          }
          if (t.closest("[data-mpsub]")) {
            const r = await apiRequest(`/compras/pedidos/${encodeURIComponent(p.id)}/escolha`, { method: "POST", body: sel });
            p = r.pedido;
            toast("Mapa submetido para aprovação.", { type: "success" });
            await lerMapa();
            await carregar();
            return desenharP();
          }
          if (t.closest("[data-mpaprovar]")) {
            const r = await apiRequest(`/compras/pedidos/${encodeURIComponent(p.id)}/aprovar`, { method: "POST", body: {} });
            p = r.pedido;
            toast(r.proximo ? "Aprovado — segue para o passo seguinte." : "Aprovado: notas de encomenda geradas.", { type: "success" });
            await lerMapa();
            await carregar();
            return desenharP();
          }
          if (t.closest("[data-mpdevolver]")) {
            const motivo = window.prompt("Porque volta à cotação?", "") || "";
            if (!motivo.trim()) return;
            p = (await apiRequest(`/compras/pedidos/${encodeURIComponent(p.id)}/devolver`, { method: "POST", body: { motivo } })).pedido;
            sel.adj = {};
            await lerMapa();
            await carregar();
            return desenharP();
          }
          const np = t.closest("[data-neprint]");
          if (np) return imprimirNE(p, (p.orderNotes || []).find((n) => n.num === np.dataset.neprint));
          const nr = t.closest("[data-nerp]");
          if (nr) {
            const r = await apiRequest(`/compras/pedidos/${encodeURIComponent(p.id)}/ne/${encodeURIComponent(nr.dataset.nerp)}/requisicao`, { method: "POST", body: {} });
            toast(`Requisição de pagamento ${r.requisicao.number} criada — segue a aprovação do pagamento.`, { type: "success" });
            p = (await apiRequest(`/compras/pedidos/${encodeURIComponent(p.id)}`)).pedido;
            await carregar();
            return desenharP();
          }
          if (t.closest("[data-cpgravar]")) {
            const r = novo ? await apiRequest("/compras/pedidos", { method: "POST", body: f }) : await apiRequest(`/compras/pedidos/${encodeURIComponent(p.id)}`, { method: "PATCH", body: f });
            toast(novo ? `Pedido ${r.pedido.number} enviado às Compras.` : "Gravado.", { type: "success" });
            close();
            await carregar();
            if (novo) abrirPedido(r.pedido.id);
            return;
          }
          const ac = t.closest("[data-cpacao]");
          if (ac) {
            const acao = ac.dataset.cpacao;
            let motivo = "";
            if (acao === "cancelar") {
              motivo = window.prompt("Motivo do cancelamento:", "") || "";
              if (!motivo.trim()) return;
            }
            const r = await apiRequest(`/compras/pedidos/${encodeURIComponent(p.id)}/acao`, { method: "POST", body: { acao, motivo } });
            p = r.pedido;
            await lerMapa();
            toast({ cotar: "Enviado para cotação: as necessidades estão nas Cotações.", cancelar: "Pedido cancelado.", entrega: "Em entrega.", entregue: "Entregue." }[acao], { type: "success" });
            await carregar();
            return desenharP();
          }
          if (t.closest("[data-cpenv]")) {
            const i = b.querySelector("[data-cpmsg]");
            if (!i.value.trim()) return;
            p = (await apiRequest(`/compras/pedidos/${encodeURIComponent(p.id)}/mensagem`, { method: "POST", body: { texto: i.value } })).pedido;
            await carregar();
            return desenharP();
          }
        } catch (er) {
          erroP(er.data?.message || er.message || "Não foi possível gravar.");
        }
      });
    },
  });
}

export async function render(meta) {
  S.vista = meta?.vista === "lista" ? "lista" : "painel";
  ligar(S, desenhar);
  root().addEventListener("click", (e) => {
    const t = e.target;
    if (t.closest("[data-cpnovo]")) return abrirPedido();
    const o = t.closest("[data-cpopen]");
    if (o) return abrirPedido(o.dataset.cpopen);
    const a = t.closest("[data-cpal]");
    if (a) {
      S.alerta = S.alerta === a.dataset.cpal ? "" : a.dataset.cpal;
      desenhar();
    }
  });
  desenhar();
  await carregar();
  const abrir = new URLSearchParams(location.search).get("pedido");
  if (abrir) abrirPedido(abrir);
}
