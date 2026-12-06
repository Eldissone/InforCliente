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

export async function abrirPedido(id = null) {
  const O = await obras();
  let p = id ? (await apiRequest(`/compras/pedidos/${encodeURIComponent(id)}`)).pedido : null;
  const novo = !p;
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
          ${
            !novo && p.phase !== "PEDIDO"
              ? `<section class="dsr-sec"><h4 style="margin:0 0 6px">Cotação</h4><p class="t3-small" style="margin:0">${(p.needs || []).length} necessidade(s) nas <a href="/Projectos/Cotacao" target="_blank" rel="noopener">Cotações</a> · ${p.respostas} proposta(s) de ${p.fornecedores} fornecedor(es).
                 A escolha no mapa comparativo com pesos e a aprovação por escalões são o passo seguinte deste processo.</p></section>`
              : ""
          }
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
        if (t.dataset.cpi) {
          const [i, k] = t.dataset.cpi.split("|");
          f.items[+i][k] = t.value;
        } else if (t.dataset.cpk && t.tagName === "INPUT") f[t.dataset.cpk] = t.value;
      });
      b.addEventListener("change", (e) => {
        const t = e.target;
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
