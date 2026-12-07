/**
 * Oficina — o grupo «Oficina» da área Frota no protótipo (v660/v667):
 *   oficina     Calendário (dia / semana / mês, arrastar para reagendar) e listas laterais
 *   ordens      Ordens de Trabalho, com o ponto de situação
 *   material    Material entregue pela empresa a cada ordem
 *   indicadores Horas por técnico, tempo de reparação, trabalhos no prazo
 *
 * Uma ordem de trabalho é uma intervenção da frota com estado de oficina
 * (`GET /fleet/workshop`). Permissões: `oficina` ou `frota`.
 */

import { apiRequest, apiUpload } from "../../services/api.js";
import { toast } from "../ui.js";
import { abrirPainel } from "./painel.js";
import { can } from "../permissions.js";
import { esc, fmt, fmtData, kpis, vazio, erro } from "../finance/f2Ui.js";
import { norm, pesquisa } from "../compras/ui.js";

const root = () => document.getElementById("financeRoot");
const S = { vista: "oficina", d: null, erro: null, q: "", f: "", md: "sem", dia: "" };

const podeCriar = () => can("oficina", "create") || can("frota", "create");
const podeEditar = () => can("oficina", "edit") || can("frota", "edit");

const COR = { Pedido: "#7a8580", Marcado: "#3a6ea5", Recebida: "#8a5cc2", "Em Trabalho": "#d98a00", "Concluído": "#1f7a42", Entregue: "#2b2f2d", Cancelado: "#b8372b" };
const DS = ["Seg", "Ter", "Qua", "Qui", "Sex", "Sáb", "Dom"];
const MS = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"];
const pill = (t, tom) => `<span class="fcal-pill fcal-pill--${tom === "neu" ? "slate" : tom}">${esc(t)}</span>`;
const estPill = (e) => `<span class="of-est" style="--c:${COR[e] || "#7a8580"}">● ${esc(e)}</span>`;

const addD = (d, k) => new Date(Date.parse(`${d}T12:00:00Z`) + k * 864e5).toISOString().slice(0, 10);
const wk0 = (d) => addD(d, -((new Date(`${d}T12:00:00Z`).getUTCDay() + 6) % 7));

const vById = (id) => S.d?.viaturas.find((v) => v.id === id);
const vDe = (x) => (x.vehicleId ? vById(x.vehicleId) : null);
const matDe = (x) => vDe(x)?.plate || x.workOrder?.ext?.mat || "—";
const nomeV = (x) => {
  const v = vDe(x);
  if (v) return [v.brand, v.model].filter(Boolean).join(" ");
  const e = x.workOrder?.ext;
  return e ? `${e.cli}${e.viat ? ` · ${e.viat}` : ""}` : "";
};
const otById = (id) => S.d?.ots.find((x) => x.id === id);
const ativos = () => S.d.ots.filter((x) => x.workOrderStatus !== "Cancelado");
const filtroQ = (x) => {
  const q = norm(S.q).trim();
  return !q || norm([matDe(x), nomeV(x), x.code, x.type, x.description, x.workshop].join(" ")).includes(q);
};

// ─── Calendário ───────────────────────────────────────────────────────────────

function cartao(x, grande) {
  const e = x.workOrderStatus;
  const wo = x.workOrder;
  const matP = wo.mat.filter((m) => m.est === "Por entregar" || m.est === "Não recebido").length;
  return `<div class="of-card${grande ? " of-card--g" : ""}${x._atrasada ? " is-atr" : ""}${e === "Pedido" ? " is-ped" : ""}" draggable="${podeEditar()}" data-ofot="${esc(x.id)}" style="--c:${COR[e]}" title="${esc(`${x.code} · ${x.type} · ${e}`)}">
    <div class="of-ct">${x._hora ? `<span>${esc(x._hora)}</span>` : ""}<b>${esc(matDe(x))}</b>${wo.prio !== "Normal" ? `<i title="${esc(wo.prio)}" class="material-symbols-outlined">priority_high</i>` : ""}${wo.ext ? `<i title="Cliente externo" class="material-symbols-outlined">person</i>` : ""}</div>
    <div class="of-cs">${esc(x.type)}</div>
    ${grande ? `<div class="of-cs">${esc(String(x.description || "").split("\n")[0].slice(0, 80))}</div>` : ""}
    <div class="of-cf">${estPill(e)}${matP ? `<span title="Material por receber" class="material-symbols-outlined of-mat">inventory_2</span>` : ""}</div>
  </div>`;
}

function vistaCalendario() {
  const hoje = S.d.hoje;
  const d = S.dia || hoje;
  const A = ativos().filter(filtroQ);
  const noDia = (dd) => A.filter((x) => x._dia === dd).sort((a, b) => String(a._hora).localeCompare(String(b._hora)));
  let ini;
  let tit;
  let grelha;
  if (S.md === "dia") {
    tit = `${DS[(new Date(`${d}T12:00:00Z`).getUTCDay() + 6) % 7]}, ${fmtData(d)}`;
    const L = noDia(d);
    grelha = `<div class="of-day of-day--d" data-ofdrop="${d}">${L.map((x) => cartao(x, true)).join("") || `<p class="fx2-mut" style="padding:1.25rem;text-align:center">Nada marcado para este dia.</p>`}${podeCriar() ? `<button type="button" class="of-add" data-ofnovo="${d}">+ Novo trabalho neste dia</button>` : ""}</div>`;
  } else if (S.md === "mes") {
    ini = wk0(`${d.slice(0, 7)}-01`);
    tit = `${MS[Number(d.slice(5, 7)) - 1]} ${d.slice(0, 4)}`;
    let g = "";
    for (let i = 0; i < 42; i++) {
      const dd = addD(ini, i);
      const L = noDia(dd);
      g += `<div class="of-day of-day--m${dd.slice(0, 7) !== d.slice(0, 7) ? " is-out" : ""}${dd === hoje ? " is-hoje" : ""}" data-ofdrop="${dd}"><button type="button" class="of-dn" data-ofgo="dia|${dd}">${Number(dd.slice(8))}</button>${L.slice(0, 3).map((x) => cartao(x)).join("")}${L.length > 3 ? `<button type="button" class="of-mais" data-ofgo="dia|${dd}">+${L.length - 3} mais</button>` : ""}</div>`;
    }
    grelha = `<div class="of-grid of-grid--m">${DS.map((x) => `<div class="of-dh">${x}</div>`).join("")}${g}</div>`;
  } else {
    ini = wk0(d);
    tit = `Semana de ${fmtData(ini)} a ${fmtData(addD(ini, 6))}`;
    let g = "";
    for (let i = 0; i < 7; i++) {
      const dd = addD(ini, i);
      const L = noDia(dd);
      g += `<div class="of-day of-day--w${dd === hoje ? " is-hoje" : ""}" data-ofdrop="${dd}"><button type="button" class="of-dh2" data-ofgo="dia|${dd}"><b>${DS[i]}</b> ${dd.slice(8)}/${dd.slice(5, 7)}<span>${L.length || ""}</span></button>${L.map((x) => cartao(x)).join("")}${podeCriar() ? `<button type="button" class="of-add" data-ofnovo="${dd}" title="Novo trabalho neste dia">+</button>` : ""}</div>`;
    }
    grelha = `<div class="of-grid of-grid--w">${g}</div>`;
  }
  const passo = (s) => {
    if (S.md === "mes") {
      const x = new Date(`${d.slice(0, 7)}-15T12:00:00Z`);
      x.setUTCMonth(x.getUTCMonth() + s);
      return x.toISOString().slice(0, 10);
    }
    return addD(d, s * (S.md === "dia" ? 1 : 7));
  };
  const K = S.d.calendario.kpis;
  const L = S.d.calendario.listas;
  const lado = (titulo, ids, vazioTxt, det) => {
    const X = ids.map(otById).filter(Boolean);
    return `<section class="fx2-blk of-side"><h3>${esc(titulo)} ${pill(String(X.length), X.length ? "warn" : "good")}</h3>${
      X.length ? X.map((x) => `<div class="of-sr" data-ofot="${esc(x.id)}"><b>${esc(matDe(x))}</b> <span>${esc(x.type)}</span><div class="fx2-mut">${det(x)}</div></div>`).join("") : `<p class="fx2-mut">${esc(vazioTxt)}</p>`
    }</section>`;
  };
  return `
    ${kpis([
      { tom: K.pedidos ? "warn" : "good", titulo: "Pedidos por Aceitar", valor: String(K.pedidos), nota: "da frota" },
      { tom: "neu", titulo: "Para Hoje", valor: String(K.hoje), nota: fmtData(hoje) },
      { tom: "blue", titulo: "Viaturas na Oficina", valor: String(K.dentro), nota: "recebidas / em trabalho" },
      { tom: K.material ? "warn" : "good", titulo: "Material por Receber", valor: String(K.material), nota: "ordens à espera" },
      { tom: K.atrasados ? "bad" : "good", titulo: "Atrasados", valor: String(K.atrasados), nota: "passou a data" },
    ])}
    <div class="of-wrap">
      <section class="fx2-blk of-cal">
        <div class="of-bar">
          <button type="button" class="finance-btn" data-ofgo="nav|${passo(-1)}">‹</button>
          <button type="button" class="finance-btn" data-ofgo="nav|${hoje}">Hoje</button>
          <button type="button" class="finance-btn" data-ofgo="nav|${passo(1)}">›</button>
          <b class="of-tit">${esc(tit)}</b>
          <span class="finance-seg" style="margin-left:auto">${[["dia", "Dia"], ["sem", "Semana"], ["mes", "Mês"]].map(([k, l]) => `<button type="button" class="${S.md === k ? "active" : ""}" data-ofgo="md|${k}">${l}</button>`).join("")}</span>
          ${pesquisa(S, "Procurar…")}
        </div>
        <div class="of-leg">${S.d.listas.estados.filter((e) => e !== "Cancelado").map((e) => `<span><i style="background:${COR[e]}"></i>${esc(e)}</span>`).join("")}${podeEditar() ? `<span class="fx2-mut">· arraste um cartão para outro dia para reagendar</span>` : ""}</div>
        ${grelha}
      </section>
      <div class="of-col">
        ${lado("Pedidos Novos por Aceitar", L.pedidos, "Sem pedidos novos.", (x) => `pretendido ${fmtData(x.workOrder.pedido?.dp)} ${esc(x.workOrder.pedido?.hp || "")} · ${esc(x.workOrder.pedido?.por || "")}`)}
        ${lado("Preparar Amanhã", L.amanha, "Nada marcado para amanhã.", (x) => `${esc(x._hora || "")} ${esc(x.workshop || "")}`)}
        ${lado("Na Oficina Agora", L.dentro, "Nenhuma viatura dentro da oficina.", (x) => esc(x._sit[0]))}
        ${L.material.length ? lado("Material por Receber", L.material, "", (x) => esc(x.workOrder.mat.filter((m) => m.est === "Por entregar" || m.est === "Não recebido").map((m) => m.desc).join(", "))) : ""}
      </div>
    </div>`;
}

// ─── Ordens de Trabalho ───────────────────────────────────────────────────────

function vistaOrdens() {
  const A = S.d.ots.filter(filtroQ);
  // em aberto também as entregues com a compra por conciliar (como no protótipo)
  const aberta = (x) => !["Entregue", "Cancelado"].includes(x.workOrderStatus) || (x.workOrderStatus === "Entregue" && x._ped && !x.workOrder.conc);
  const F = [
    ["", "Em aberto", A.filter(aberta)],
    ["Pedido", "Por aceitar", A.filter((x) => x.workOrderStatus === "Pedido")],
    ["cur", "Em curso", A.filter((x) => ["Marcado", "Recebida", "Em Trabalho"].includes(x.workOrderStatus))],
    ["Concluído", "Prontas", A.filter((x) => x.workOrderStatus === "Concluído")],
    ["conc", "A conciliar", A.filter((x) => x._aConc)],
    ["Entregue", "Entregues", A.filter((x) => x.workOrderStatus === "Entregue")],
    ["all", "Todas", A],
  ];
  const sel = F.find((x) => x[0] === S.f) || F[0];
  const L = sel[2].slice().sort((a, b) => String(b._dia).localeCompare(String(a._dia)));
  return `
    <div class="fcal-filtros">${pesquisa(S, "matrícula, n.º, serviço…")}
      <div class="fx2-chips">${F.map(([k, l, x]) => `<button type="button" class="fx2-chip${sel[0] === k ? " on" : ""}" data-oft="${k}"><span>${esc(l)}</span><b>${x.length}</b></button>`).join("")}</div></div>
    ${
      L.length
        ? `<div class="fx2-tw"><table class="fx2-t"><thead><tr><th>N.º</th><th>Viatura</th><th>Serviço</th><th>Oficina</th><th>Data</th><th>Entrega</th><th>Estado</th><th>Ponto de Situação</th><th class="r">Custo</th></tr></thead><tbody>${L.map(
            (x) => `<tr data-ofot="${esc(x.id)}" style="cursor:pointer"><td><b>${esc(x.code)}</b></td><td><b>${esc(matDe(x))}</b> <span class="fx2-mut">${esc(nomeV(x))}</span></td><td class="fx2-mut">${esc(x.type)}${x.workOrder.prio !== "Normal" ? ` ${pill(x.workOrder.prio, "bad")}` : ""}</td><td class="fx2-mut">${esc(x.workshop || "")}</td><td>${fmtData(x._dia)}${x._hora ? ` <span class="fx2-mut">${esc(x._hora)}</span>` : ""}</td><td>${x.workOrder.de ? fmtData(x.workOrder.de) : "—"}</td><td>${estPill(x.workOrderStatus)}</td><td>${pill(x._sit[0], x._sit[1])}</td><td class="r">${fmt((x.laborCost || 0) + (x.partsCost || 0) + (x.otherCost || 0))}</td></tr>`
          ).join("")}</tbody></table></div>`
        : vazio(S.d.ots.length ? "Nenhuma ordem com estes filtros." : "Ainda não há ordens de trabalho. Crie a primeira em «+ Novo Trabalho» ou peça à oficina a partir da frota.")
    }`;
}

// ─── Material ─────────────────────────────────────────────────────────────────

function vistaMaterial() {
  const R = S.d.materiais.filter((m) => {
    const x = otById(m.otId);
    return x && filtroQ(x);
  });
  const P = (m) => m.est === "Por entregar" || m.est === "Não recebido";
  const F = [
    ["", "Por receber", R.filter(P)],
    ["Recebido", "Recebido", R.filter((m) => m.est === "Recebido")],
    ["Aplicado", "Aplicado", R.filter((m) => m.est === "Aplicado")],
    ["Devolvido", "Devolvido", R.filter((m) => m.est === "Devolvido")],
    ["all", "Todo", R],
  ];
  const sel = F.find((x) => x[0] === S.f) || F[0];
  return `
    <div class="fcal-filtros">${pesquisa(S, "matrícula, n.º…")}
      <div class="fx2-chips">${F.map(([k, l, x]) => `<button type="button" class="fx2-chip${sel[0] === k ? " on" : ""}" data-oft="${k}"><span>${esc(l)}</span><b>${x.length}</b></button>`).join("")}</div></div>
    ${
      sel[2].length
        ? `<div class="fx2-tw"><table class="fx2-t"><thead><tr><th>Ordem</th><th>Viatura</th><th>Material</th><th class="r">Enviado</th><th class="r">Recebido</th><th class="r">Aplicado</th><th>Un.</th><th>Estado</th><th>Data</th></tr></thead><tbody>${sel[2]
            .map((m) => {
              const x = otById(m.otId);
              return `<tr data-ofot="${esc(m.otId)}" style="cursor:pointer"><td><b>${esc(m.code)}</b></td><td>${esc(matDe(x))}</td><td>${esc(m.desc)}</td><td class="r">${esc(m.q || "")}</td><td class="r">${esc(m.qR || "")}</td><td class="r">${esc(m.qA || "")}</td><td class="fx2-mut">${esc(m.un || "")}</td><td>${pill(m.est, P(m) ? "warn" : m.est === "Aplicado" ? "good" : "slate")}</td><td>${fmtData(m.dia)}</td></tr>`;
            })
            .join("")}</tbody></table></div>`
        : vazio("Sem material.")
    }
    <p class="fcal-nota">Material que a empresa entrega à oficina para cada ordem de trabalho. A oficina confirma o que recebeu e o que aplicou, na ficha da ordem.</p>`;
}

// ─── Indicadores ──────────────────────────────────────────────────────────────

function vistaIndicadores() {
  const K = S.d.indicadores;
  const mx = Math.max(1, ...K.porTecnico.map((t) => t.horas));
  const estados = S.d.listas.estados.filter((e) => K.porEstado[e]);
  return `
    ${kpis([
      { tom: "blue", titulo: "Ordens de Trabalho", valor: String(K.total), nota: `${K.porAceitar} por aceitar` },
      { tom: "neu", titulo: "Concluídas / Entregues", valor: String(K.feitas), nota: "&nbsp;" },
      { tom: "neu", titulo: "Tempo Médio de Reparação", valor: K.tempoMedio === null ? "—" : `${K.tempoMedio.toLocaleString("pt-PT", { maximumFractionDigits: 1 })} dias`, nota: "da entrada à saída" },
      { tom: K.pctPrazo === null ? "neu" : K.pctPrazo < 0.8 ? "warn" : "good", titulo: "No Prazo", valor: K.pctPrazo === null ? "—" : `${Math.round(K.pctPrazo * 100)} %`, nota: K.comPrazo ? `${K.noPrazo} de ${K.comPrazo} com entrega prevista` : "sem entregas previstas" },
      { tom: "neu", titulo: "Horas Registadas", valor: `${K.horas.toLocaleString("pt-PT", { maximumFractionDigits: 1 })} h`, nota: "&nbsp;" },
      { tom: "neu", titulo: "Mão de Obra", valor: fmt(K.maoDeObra), nota: "Kz, nas ordens" },
    ])}
    <div class="fx2-cols">
      <section class="fx2-blk"><h3>Horas por Técnico</h3>${
        K.porTecnico.length
          ? K.porTecnico.map((t) => `<div class="fx2-lin"><span>${esc(t.tec)}</span><b>${t.horas.toLocaleString("pt-PT", { maximumFractionDigits: 1 })} h</b></div><span class="fx2-bar"><i class="fx2-bar--en" style="width:${((t.horas / mx) * 100).toFixed(1)}%"></i></span>`).join("")
          : `<p class="fx2-mut">Ainda sem horas registadas nas ordens de trabalho.</p>`
      }</section>
      <section class="fx2-blk"><h3>Ordens por Estado</h3>${
        estados.length
          ? estados.map((e) => `<div class="fx2-lin"><span>${estPill(e)}</span><b>${K.porEstado[e]}</b></div><span class="fx2-bar"><i style="width:${((K.porEstado[e] / Math.max(1, K.total)) * 100).toFixed(1)}%;background:${COR[e]}"></i></span>`).join("")
          : `<p class="fx2-mut">—</p>`
      }</section>
    </div>`;
}

// ─── Ficha da ordem / novo pedido ─────────────────────────────────────────────

const linhasHtml = (k, L, cols) =>
  `<div data-ofl="${k}">${L.map(
    (r) => `<div class="of-ln">${cols
      .map(([f, ph, w, tipo, opts]) =>
        tipo === "sel"
          ? `<select class="finance-input" data-c="${f}" style="flex:${w}">${opts.map((o) => `<option${o === (r[f] || "") ? " selected" : ""}>${esc(o)}</option>`).join("")}</select>`
          : `<input class="finance-input" data-c="${f}" style="flex:${w}" ${tipo ? `type="${tipo}"` : ""} placeholder="${esc(ph)}" value="${esc(r[f] ?? "")}">`
      )
      .join("")}<button type="button" class="finance-btn" data-ofrm title="Remover">✕</button></div>`
  ).join("")}</div><button type="button" class="finance-btn" data-ofadd="${k}">+ Linha</button>`;

const lerLinhas = (panel, k) =>
  [...panel.querySelectorAll(`[data-ofl="${k}"] .of-ln`)].map((ln) => Object.fromEntries([...ln.querySelectorAll("[data-c]")].map((el) => [el.dataset.c, el.value.trim()])));

const COLS = () => ({
  trab: [["desc", "trabalho pedido (ex.: mudar óleo e filtros)", 1]],
  trabE: [["desc", "trabalho", 5], ["est", "", 2, "sel", S.d.listas.estadosTrabalho], ["nota", "motivo / nota", 3]],
  mat: [["desc", "material (ex.: filtro de óleo)", 4], ["q", "qtd.", 1], ["un", "un.", 1]],
  matE: [["desc", "material", 4], ["q", "enviado", 1], ["est", "", 2, "sel", S.d.listas.estadosMaterial], ["qR", "recebido", 1], ["qA", "aplicado", 1], ["un", "un.", 1]],
  horas: [["tec", "técnico", 3], ["d", "", 2, "date"], ["ini", "", 1.4, "time"], ["fim", "", 1.4, "time"]],
  pec: [["desc", "peça / material", 5], ["ref", "referência", 2.5], ["q", "qtd.", 1], ["un", "un.", 1]],
  cot: [["desc", "peça / material", 4], ["q", "qtd.", 1], ["forn", "fornecedor", 3], ["pu", "preço unit. c/ IVA", 2, "number"]],
});

function ligarLinhas(panel) {
  panel.addEventListener("click", (e) => {
    const rm = e.target.closest("[data-ofrm]");
    if (rm) return rm.closest(".of-ln").remove();
    const ad = e.target.closest("[data-ofadd]");
    if (!ad) return;
    const k = ad.dataset.ofadd;
    const def = k === "horas" ? { d: S.d.hoje } : k === "matE" ? { est: "Por entregar" } : {};
    const tmp = document.createElement("div");
    tmp.innerHTML = linhasHtml(k, [def], COLS()[k]);
    panel.querySelector(`[data-ofl="${k}"]`).appendChild(tmp.querySelector(".of-ln"));
  });
}

function formNovo({ dia = "", modo = "of", vehicleId = "" } = {}) {
  const daOficina = modo === "of";
  const optsV = S.d.viaturas.filter((v) => v.active !== false).map((v) => `<option value="${esc(v.id)}"${v.id === vehicleId ? " selected" : ""}>${esc(`${v.plate} · ${[v.brand, v.model].filter(Boolean).join(" ")}`)}</option>`).join("");
  const sel = (id, opts, val) => `<select id="${id}" class="finance-input">${opts.map(([v, l]) => `<option value="${esc(v)}"${v === val ? " selected" : ""}>${esc(l)}</option>`).join("")}</select>`;
  const campo = (l, html, cls = "") => `<div class="finance-field ${cls}"><label class="finance-label">${esc(l)}</label>${html}</div>`;
  abrirPainel({
    title: daOficina ? "Novo Trabalho na Oficina" : "Pedido à Oficina",
    width: 780,
    primaryLabel: daOficina ? "Criar Trabalho" : "Validar e Enviar",
    contentHtml: `<div class="finance-form-grid finance-form-grid--2">
      ${daOficina ? campo("Para quem", sel("ofPara", [["MBT", "Viatura da empresa"], ["EXT", "Cliente externo"]], "MBT")) : ""}
      ${campo("Viatura / equipamento *", `<select id="ofV" class="finance-input"><option value="">—</option>${optsV}</select>`, "of-mbt")}
      ${daOficina ? campo("Cliente *", `<input id="ofEc" class="finance-input">`, "of-ext") + campo("Matrícula", `<input id="ofEm" class="finance-input">`, "of-ext") + campo("Viatura (marca / modelo)", `<input id="ofEv" class="finance-input">`, "of-ext") + campo("Telefone", `<input id="ofEt" class="finance-input">`, "of-ext") : ""}
      ${campo("Tipo de serviço *", sel("ofTs", S.d.listas.tiposServico.map((t) => [t, t]), "Manutenção programada"))}
      ${campo("Prioridade", sel("ofPr", S.d.listas.prioridades.map((t) => [t, t]), "Normal"))}
      ${daOficina ? "" : campo("Oficina", sel("ofOf", [["", `${S.d.listas.oficinaPropria} (própria)`], ...S.d.oficinas.map((f) => [f.id, f.name])], ""))}
      ${campo(daOficina ? "Data marcada" : "Data pretendida", `<input id="ofDp" type="date" class="finance-input" value="${esc(dia || (daOficina ? S.d.hoje : addD(S.d.hoje, 1)))}">`)}
      ${campo("Hora", `<input id="ofHp" type="time" class="finance-input" value="08:00">`)}
      ${daOficina ? campo("Entrega prevista", `<input id="ofDe" type="date" class="finance-input">`) + campo("Técnico responsável", `<input id="ofTec" class="finance-input">`) : ""}
    </div>
    <section class="fx2-blk" style="margin-top:1rem"><h3>O Que Queremos Feito *</h3>${linhasHtml("trab", [{}], COLS().trab)}</section>
    <section class="fx2-blk"><h3>Material</h3>${sel("ofMm", [["NA", "Não precisa de material"], ["Sim", "A empresa entrega o material"], ["Não", "A oficina fornece (pedir cotação)"]], "NA")}<div id="ofMat" style="margin-top:.5rem;display:none">${linhasHtml("mat", [{}], COLS().mat)}</div></section>
    <div class="finance-field finance-field--full"><label class="finance-label">Observações para a oficina</label><textarea id="ofObs" class="finance-input" rows="2"></textarea></div>`,
    onRender: ({ panel }) => {
      ligarLinhas(panel);
      const para = panel.querySelector("#ofPara");
      const mostra = () => {
        const ext = para?.value === "EXT";
        panel.querySelectorAll(".of-ext").forEach((e) => (e.style.display = ext ? "" : "none"));
        panel.querySelectorAll(".of-mbt").forEach((e) => (e.style.display = ext ? "none" : ""));
      };
      para?.addEventListener("change", mostra);
      mostra();
      const mm = panel.querySelector("#ofMm");
      mm.addEventListener("change", () => (panel.querySelector("#ofMat").style.display = mm.value === "Sim" ? "" : "none"));
    },
    onPrimary: async ({ panel, close }) => {
      const $ = (id) => panel.querySelector(id)?.value.trim() || "";
      const ext = $("#ofPara") === "EXT";
      const body = {
        modo,
        vehicleId: ext ? "" : $("#ofV"),
        ext: ext ? { cli: $("#ofEc"), mat: $("#ofEm"), viat: $("#ofEv"), tel: $("#ofEt") } : null,
        tipoServ: $("#ofTs"),
        prio: $("#ofPr"),
        supplierId: $("#ofOf") || null,
        dp: $("#ofDp"),
        hp: $("#ofHp"),
        de: $("#ofDe"),
        tec: $("#ofTec"),
        trab: lerLinhas(panel, "trab"),
        matMBT: $("#ofMm"),
        mat: lerLinhas(panel, "mat"),
        obs: $("#ofObs"),
      };
      if (ext ? !body.ext.cli : !body.vehicleId) return toast(ext ? "Indique o cliente." : "Escolha a viatura.", { type: "error" });
      if (!body.trab.some((t) => t.desc)) return toast("Escreva pelo menos um trabalho pedido.", { type: "error" });
      try {
        const r = await apiRequest("/fleet/workshop", { method: "POST", body });
        close();
        toast(daOficina ? `Trabalho ${r.code} criado.` : `Pedido ${r.code} enviado à oficina.`);
        carregar();
      } catch (e) {
        toast(e.message || "Não foi possível guardar.", { type: "error" });
      }
    },
  });
}

// ─── Diagnóstico, Orçamento e Compra (protótipo v663) ─────────────────────────

const Nn = (v) => Number(v) || 0;
const dgTot = (g) => Nn(g?.tec) * Nn(g?.hT) * Nn(g?.ch);
const cotTot = (c) => (c?.lin || []).reduce((s, l) => s + Nn(l.q) * Nn(l.pu), 0);

const tabelaLinhas = (L, cols) =>
  `<div class="fx2-tw"><table class="fx2-t"><thead><tr>${cols.map(([, l, r]) => `<th${r ? ' class="r"' : ""}>${esc(l)}</th>`).join("")}</tr></thead><tbody>${
    L.length ? L.map((r) => `<tr>${cols.map(([f, , dir, fn]) => `<td${dir ? ' class="r"' : ""}>${fn ? fn(r) : esc(String(r[f] ?? ""))}</td>`).join("")}</tr>`).join("") : `<tr><td colspan="${cols.length}" class="fx2-mut">Sem linhas.</td></tr>`
  }</tbody></table></div>`;

/** O pedido de pagamento a gerar: as linhas da cotação (preços c/ IVA; confirma-se o IVA no pedido). */
function urlRequisicao(x) {
  const v = vDe(x);
  const wo = x.workOrder;
  const linhas = (wo.cot?.lin || []).map((l) => ({ name: String(l.desc || "").toUpperCase(), quantity: Nn(l.q) || 1, unitPrice: Nn(l.pu), unit: l.un || "UN", vatPercent: 0, lineSupplierName: l.forn || "" }));
  const forn = [...new Set((wo.cot?.lin || []).map((l) => l.forn).filter(Boolean))];
  const q = new URLSearchParams({
    type: "FROTA",
    lockType: "1",
    viatura: v?.plate || "",
    natureza: /program|preventiv|revis/i.test(x.type || "") ? "Manutenção Preventiva" : "Manutenção Corretiva",
    ot: x.id,
    otCode: x.code,
    linhas: JSON.stringify(linhas),
    obs: `Compra da ordem de trabalho ${x.code} — ${String(wo.diag?.av || "").slice(0, 80)}${forn.length > 1 ? ` · fornecedores: ${forn.join(", ")}` : ""} · preços c/ IVA da cotação: confirme o IVA`,
    returnTo: `/frota/ordens?ot=${x.id}`,
  });
  return `/Financeiro/novoPedido?${q.toString()}`;
}

function secaoCompra(x) {
  const wo = x.workOrder;
  const P = S.d.papel || {};
  const g = wo.diag || { av: "", causa: "", pec: [], tec: "", hT: "", dias: "", ch: "" };
  if (!wo.diag && !P.oficina) return `<section class="cp-box"><h4 class="of-h">Diagnóstico, Orçamento e Compra</h4><p class="fx2-mut">A oficina ainda não fez o diagnóstico.</p></section>`;
  const t = wo;
  const edG = P.oficina && !g.env;
  const campo = (id, l, v, tipo = "") => `<div class="finance-field"><label class="finance-label">${esc(l)}</label><input id="${id}" class="finance-input" ${tipo ? `type="${tipo}" min="0" step="any"` : ""} value="${esc(v ?? "")}"></div>`;
  const btn = (a, l, pri) => `<button type="button" class="finance-btn${pri ? " finance-btn--primary" : ""}" data-cpa="${a}">${l}</button>`;
  const mo = dgTot(g);
  const pc = cotTot(t.cot);
  let h = `<section class="cp-box"><h4 class="of-h">Diagnóstico, Orçamento e Compra ${x._cp ? pill(x._cp[0], x._cp[1]) : ""}</h4>`;

  // 1. Diagnóstico
  h += `<h5 class="cp-h">1. Diagnóstico da Oficina ${g.env ? `<span class="fx2-mut">— enviado por ${esc(g.env.por)} em ${fmtData(g.env.d)}</span>` : ""}</h5>`;
  if (edG) {
    h += `<div class="finance-form-grid finance-form-grid--2">
        <div class="finance-field"><label class="finance-label">Avaria encontrada *</label><textarea id="cpAv" class="finance-input" rows="2">${esc(g.av || "")}</textarea></div>
        ${campo("cpCausa", "Causa provável", g.causa)}</div>
      <div class="fx2-mut" style="margin:.4rem 0 .2rem">Peças e material necessários</div>${linhasHtml("pec", g.pec?.length ? g.pec : [{}], COLS().pec)}
      <div class="cp-g4" style="margin-top:.4rem">${campo("cpTec", "N.º de técnicos *", g.tec, "number")}${campo("cpHt", "Horas por técnico *", g.hT, "number")}${campo("cpDias", "Dias para resolver", g.dias, "number")}${campo("cpCh", "Custo por hora (Kz)", g.ch, "number")}</div>
      <div class="cp-acts">${btn("diag", "Guardar Diagnóstico")}${btn("envDiag", "<span class='material-symbols-outlined fx-ic' aria-hidden='true'>send</span>Enviar Diagnóstico à Frota", true)}</div>`;
  } else {
    h += `<p style="margin:.2rem 0"><b>Avaria:</b> ${esc(g.av || "—")}${g.causa ? `<br><b>Causa:</b> ${esc(g.causa)}` : ""}</p>
      ${tabelaLinhas(g.pec || [], [["desc", "Peça / material"], ["ref", "Referência"], ["q", "Qtd.", 1], ["un", "Un."]])}
      <p class="fx2-mut" style="margin:.3rem 0">${esc(g.tec || "—")} técnico(s) × ${esc(g.hT || "—")} h · ${esc(g.dias || "—")} dia(s) · ${Nn(g.ch) ? `${fmt(g.ch)}/h` : "—"}</p>
      ${g.env && P.oficina && !t.cot?.pedida ? `<div class="cp-acts">${btn("reabrir", "✎ Corrigir Diagnóstico")}</div>` : ""}`;
  }
  h += `<div class="cp-sum"><span>Mão de obra prevista</span><b>${fmt(mo)}</b><span class="fx2-mut">${Nn(g.tec) && Nn(g.hT) ? `${(Nn(g.tec) * Nn(g.hT)).toLocaleString("pt-PT")} h no total` : ""}</span></div>`;

  // 2. Cotação
  if (g.env) {
    h += `<h5 class="cp-h">2. Cotação das Compras ${t.cot?.pedida ? `<span class="fx2-mut">— pedida por ${esc(t.cot.pedida.por)} em ${fmtData(t.cot.pedida.d)}</span>` : ""}</h5>`;
    if (!t.cot?.pedida) h += P.frota ? `<div class="cp-acts">${btn("pedeCot", "🛒 Solicitar Cotação às Compras", true)} <span class="fx2-mut">as Compras indicam o fornecedor e o preço de cada peça do diagnóstico</span></div>` : `<p class="fx2-mut">À espera que a frota peça a cotação às compras.</p>`;
    else {
      const edC = P.compras && !t.cot.resp;
      h += edC
        ? linhasHtml("cot", t.cot.lin?.length ? t.cot.lin : [{}], COLS().cot)
        : tabelaLinhas(t.cot.lin || [], [["desc", "Peça / material"], ["q", "Qtd.", 1], ["forn", "Fornecedor"], ["pu", "Preço unit. (c/ IVA)", 1, (r) => fmt(r.pu)], ["_t", "Total", 1, (r) => fmt(Nn(r.q) * Nn(r.pu))]]);
      h += `<div class="cp-acts">${t.cot.mapa?.url ? `<a class="finance-btn" href="${esc(t.cot.mapa.url)}" target="_blank" rel="noopener">📄 Mapa comparativo</a>` : ""}${
        edC
          ? `<label class="finance-btn">⤒ Anexar Mapa Comparativo<input type="file" data-cpmapa hidden accept="application/pdf,image/*,.xlsx,.xls"></label>${btn("cot", "Guardar")}${btn("envCot", "<span class='material-symbols-outlined fx-ic' aria-hidden='true'>send</span>Enviar Preços à Frota", true)}`
          : t.cot.resp
            ? `<span class="fx2-mut">Preços enviados por ${esc(t.cot.resp.por)} em ${fmtData(t.cot.resp.d)} · total ${fmt(pc)}</span>`
            : `<span class="fx2-mut">À espera dos preços das compras.</span>`
      }</div>`;
    }
  }

  // 3. Validação
  if (t.cot?.resp) {
    const V = t.val || {};
    h += `<h5 class="cp-h">3. Validação do Material e do Fornecedor</h5><div class="cp-val">
      <span>${V.fr ? `✅ Gestor da frota: <b>${esc(V.fr.por)}</b> · ${fmtData(V.fr.d)}` : P.frota ? btn("valFr", "✓ Validar (Gestor da Frota)", true) : "⏳ Gestor da frota"}</span>
      <span>${V.of ? `✅ Responsável da oficina: <b>${esc(V.of.por)}</b> · ${fmtData(V.of.d)}` : V.fr && P.oficina ? btn("valOf", "✓ Validar (Responsável da Oficina)", true) : `⏳ Responsável da oficina${V.fr ? "" : " — depois da frota"}`}</span>
      ${!V.of && P.frota ? btn("devCot", "↩ Devolver às Compras") : ""}</div>`;
  }

  // 4. Requisição de compra
  if (t.val?.fr && t.val?.of) {
    h += `<h5 class="cp-h">4. Requisição de Compra ao Financeiro</h5>`;
    const p = x._ped;
    if (!p)
      h += P.frota
        ? `<div class="cp-acts"><a class="finance-btn finance-btn--primary" href="${esc(urlRequisicao(x))}">💳 Gerar Requisição de Compra</a> <span class="fx2-mut">abre o pedido de pagamento já preenchido; confirme o IVA e grave</span></div>
           <div class="cp-acts"><select class="finance-input" data-cpped style="max-width:26rem"><option value="">… ou ligar um pedido já feito</option></select>${btn("ligar", "Ligar")}</div>`
        : `<p class="fx2-mut">À espera que a frota gere a requisição.</p>`;
    else
      h += `<p style="margin:.2rem 0">Pedido <b>${esc(p.number)}</b> · ${esc(p.estado || "")} · total ${fmt(p.total)} · pago ${fmt(p.pago)} ${
        p.validado ? pill("fatura e pagamento ✓", "good") : `<span class="fx2-mut">à espera do pagamento e da fatura do Financeiro</span>`
      }${P.frota && !t.conc && t.comp?.rpId ? ` ${btn("desligar", "Desligar")}` : ""}</p>`;
  }

  // Resumo
  h += `<div class="cp-res"><div><span>Previsto</span><b>${fmt(mo + pc)}</b><small>peças ${fmt(pc)} · mão de obra ${fmt(mo)}</small></div>${
    t.conc
      ? `<div><span>Final (conciliado)</span><b>${fmt(Nn(t.conc.valor) + mo)}</b><small>peças ${fmt(t.conc.valor)} · diferença ${fmt(Nn(t.conc.valor) - pc)}</small></div>${P.frota ? `<div>${btn("desconc", "Desfazer conciliação")}</div>` : ""}`
      : x._aConc && P.frota
        ? `<div>${btn("conc", "⇄ Conciliar com o Pagamento", true)}</div>`
        : ""
  }</div></section>`;
  return h;
}

/** Os dados do passo, lidos do painel. */
function dadosCompra(panel, acao) {
  const v = (id) => panel.querySelector(id)?.value.trim() ?? "";
  if (acao === "diag" || acao === "envDiag") return { av: v("#cpAv"), causa: v("#cpCausa"), pec: lerLinhas(panel, "pec"), tec: v("#cpTec"), hT: v("#cpHt"), dias: v("#cpDias"), ch: v("#cpCh") };
  if (acao === "cot" || acao === "envCot") return { lin: lerLinhas(panel, "cot") };
  if (acao === "ligar") return { purchaseOrderId: panel.querySelector("[data-cpped]")?.value || "" };
  return {};
}

// ─── Receção da viatura na oficina (protótipo v656) ───────────────────────────

function secaoRececao(x) {
  const wo = x.workOrder;
  const L = S.d.listas.rececao;
  const r = wo.rec || { motId: vDe(x)?.driverId || "", chk: {} };
  const sel = (id, opts, v) => `<select id="${id}" class="finance-input">${opts.map(([val, l]) => `<option value="${esc(val)}"${String(val) === String(v ?? "") ? " selected" : ""}>${esc(l)}</option>`).join("")}</select>`;
  const campo = (l, html) => `<div class="finance-field"><label class="finance-label">${esc(l)}</label>${html}</div>`;
  const mot = (S.d.motoristas || []).filter((m) => m.status !== "Inativo" || m.id === r.motId);
  return `<h4 class="of-h">Receção da Viatura na Oficina <span class="fx2-mut">— estado à chegada; conta para o KPI do motorista</span></h4>
    <div class="cp-g4">
      ${campo("Data / hora de entrada", `<input id="rcD" type="datetime-local" class="finance-input" value="${esc(r.d || "")}">`)}
      ${campo("Km / horas à chegada", `<input id="rcKm" type="number" min="0" class="finance-input" value="${esc(r.km ?? "")}">`)}
      ${campo("Combustível no depósito", sel("rcComb", [["", ""], ...L.combustivel.map((c) => [c, c])], r.comb))}
      ${campo("Motorista que entregou", sel("rcMot", [["", ""], ...mot.map((m) => [m.id, m.name])], r.motId))}
      ${campo("Higienização — interior", sel("rcHi", [["", ""], ...L.notas], r.hInt))}
      ${campo("Higienização — exterior", sel("rcHe", [["", ""], ...L.notas], r.hExt))}
    </div>
    <div class="rc-chk">${L.checklist
      .map(([k, l]) => `<label><span>${esc(l)}</span><select class="finance-input" data-rcchk="${k}">${L.estados.map((e) => `<option${(r.chk?.[k] || "") === e ? " selected" : ""}>${esc(e)}</option>`).join("")}</select></label>`)
      .join("")}</div>
    <div class="finance-form-grid finance-form-grid--2" style="margin-top:.5rem">
      <div class="finance-field"><label class="finance-label">O que se encontrou (estado geral, objetos, danos novos…)</label><textarea id="rcEnc" class="finance-input" rows="2">${esc(r.enc || "")}</textarea></div>
      <div class="finance-field"><label class="finance-label">O que não se encontrou / faltava</label><textarea id="rcFalta" class="finance-input" rows="2">${esc(r.falta || "")}</textarea></div>
    </div>
    <div class="cp-acts">${(r.fotos || []).map((f) => `<a href="${esc(f.url)}" target="_blank" rel="noopener" class="rc-foto"><img src="${esc(f.url)}" alt=""></a>`).join("")}${podeEditar() ? `<label class="finance-btn"><span class="material-symbols-outlined fx-ic" aria-hidden="true">photo_camera</span>Fotografias da chegada<input type="file" accept="image/*" hidden data-rcfoto></label>` : ""}</div>`;
}

function dadosRececao(panel) {
  const v = (id) => panel.querySelector(id)?.value.trim() ?? "";
  return {
    d: v("#rcD"),
    km: v("#rcKm"),
    comb: v("#rcComb"),
    motId: v("#rcMot"),
    hInt: v("#rcHi"),
    hExt: v("#rcHe"),
    chk: Object.fromEntries([...panel.querySelectorAll("[data-rcchk]")].map((el) => [el.dataset.rcchk, el.value]).filter(([, e]) => e)),
    enc: v("#rcEnc"),
    falta: v("#rcFalta"),
  };
}

function fichaOT(x) {
  const wo = x.workOrder;
  const ed = podeEditar();
  const passos = S.d.listas.estados.filter((e) => e !== "Cancelado");
  const v = vDe(x);
  abrirPainel({
    title: `Ordem de Trabalho ${x.code} · ${matDe(x)}`,
    width: 900,
    primaryLabel: ed ? "Guardar" : "",
    secondaryLabel: ed ? "Cancelar" : "Fechar",
    contentHtml: `
      <p class="fx2-mut" style="margin:0 0 .5rem">${esc(x.workshop || "")}${wo.prio !== "Normal" ? ` · <b style="color:#b8372b">${esc(wo.prio)}</b>` : ""} · ${esc(x.type)}${v ? ` · ${esc(nomeV(x))}` : ""}</p>
      ${wo.ext ? `<p style="margin:0 0 .5rem">Cliente externo: <b>${esc(wo.ext.cli)}</b> · ${esc(wo.ext.mat || "")} ${esc(wo.ext.viat || "")} ${wo.ext.tel ? `· ${esc(wo.ext.tel)}` : ""}</p>` : ""}
      <div class="of-steps">${passos.map((e) => `<button type="button" class="of-step${x.workOrderStatus === e ? " on" : ""}" style="--c:${COR[e]}" data-ofst="${e}"${ed ? "" : " disabled"}>${esc(e)}</button>`).join("<span>›</span>")}
        <button type="button" class="of-step${x.workOrderStatus === "Cancelado" ? " on" : ""}" style="--c:${COR.Cancelado};margin-left:auto" data-ofst="Cancelado"${ed ? "" : " disabled"}>Cancelar ordem</button></div>
      ${wo.pedido ? `<p class="fx2-mut" style="margin:.5rem 0">Pedido por <b>${esc(wo.pedido.por || "")}</b> em ${fmtData(wo.pedido.d)} · pretendido ${fmtData(wo.pedido.dp)} ${esc(wo.pedido.hp || "")}${wo.pedido.obs ? ` · ${esc(wo.pedido.obs)}` : ""}</p>` : ""}
      <div class="finance-form-grid finance-form-grid--3" style="margin-top:.5rem">
        <div class="finance-field"><label class="finance-label">Data marcada</label><input id="otDm" type="date" class="finance-input" value="${esc(wo.dm || "")}"></div>
        <div class="finance-field"><label class="finance-label">Hora</label><input id="otHm" type="time" class="finance-input" value="${esc(wo.hm || "")}"></div>
        <div class="finance-field"><label class="finance-label">Entrega prevista</label><input id="otDe" type="date" class="finance-input" value="${esc(wo.de || "")}"></div>
        <div class="finance-field"><label class="finance-label">Técnico responsável</label><input id="otTec" class="finance-input" value="${esc(wo.tec || "")}"></div>
        <div class="finance-field"><label class="finance-label">${v ? `Km / horas (${v.unit === "HORAS" ? "h" : "km"})` : "Km / horas"}</label><input id="otKm" type="number" min="0" class="finance-input" value="${esc(x.odometer ?? "")}"></div>
        <div class="finance-field"><label class="finance-label">Prioridade</label><select id="otPr" class="finance-input">${S.d.listas.prioridades.map((p) => `<option${p === wo.prio ? " selected" : ""}>${esc(p)}</option>`).join("")}</select></div>
      </div>
      ${x.vehicleId ? secaoRececao(x) : ""}
      <h4 class="of-h">Trabalhos Pedidos</h4>${linhasHtml("trabE", wo.trab, COLS().trabE)}
      <h4 class="of-h">Material Entregue pela Empresa <span class="fx2-mut">— a oficina confirma o que recebeu e o que aplicou</span></h4>${linhasHtml("matE", wo.mat, COLS().matE)}
      <h4 class="of-h">Horas de Trabalho <span class="fx2-mut">— total ${x._horas.toLocaleString("pt-PT", { maximumFractionDigits: 2 })} h</span></h4>${linhasHtml("horas", wo.horas, COLS().horas)}
      <h4 class="of-h">Custos (Kz)</h4>
      <div class="finance-form-grid finance-form-grid--3">
        <div class="finance-field"><label class="finance-label">Mão de obra</label><input id="otMo" type="number" min="0" step="any" class="finance-input" value="${esc(x.laborCost ?? "")}"></div>
        <div class="finance-field"><label class="finance-label">Peças</label><input id="otPc" type="number" min="0" step="any" class="finance-input" value="${esc(x.partsCost ?? "")}"></div>
        <div class="finance-field"><label class="finance-label">Outros</label><input id="otOu" type="number" min="0" step="any" class="finance-input" value="${esc(x.otherCost ?? "")}"></div>
      </div>
      <h4 class="of-h">Conversa deste Pedido</h4>
      <div class="of-chat">${wo.chat.map((c) => `<div class="of-msg"><b>${esc(c.por || "")}</b> <span class="fx2-mut">${fmtData(c.d)} ${esc(String(c.d || "").slice(11, 16))}</span><div>${esc(c.t || "")}</div></div>`).join("") || `<p class="fx2-mut">Sem mensagens.</p>`}</div>
      <div style="display:flex;gap:.4rem;margin-top:.4rem"><input id="otMsg" class="finance-input" style="flex:1" placeholder="Escrever mensagem…"><button type="button" class="finance-btn finance-btn--primary" data-ofmsg>Enviar</button></div>
      ${x.vehicleId ? secaoCompra(x) : ""}`,
    onRender: ({ panel, close }) => {
      ligarLinhas(panel);
      if (!ed) panel.querySelectorAll("input:not(#otMsg), select, [data-ofadd], [data-ofrm]").forEach((el) => !el.closest(".cp-box") && (el.disabled = true));
      const reabrir = async (msg) => {
        if (msg) toast(msg, { type: "success" });
        close();
        await carregar();
        const y = otById(x.id);
        if (y) fichaOT(y);
      };
      const sel = panel.querySelector("[data-cpped]");
      if (sel)
        apiRequest(`/fleet/workshop/${x.id}/pedidos`)
          .then((r) => sel.insertAdjacentHTML("beforeend", (r.items || []).map((p) => `<option value="${esc(p.id)}">${esc(`${p.number} · ${p.data} · ${fmt(p.total)} Kz${p.fornecedor ? ` · ${p.fornecedor}` : ""}`)}</option>`).join("")))
          .catch(() => {});
      panel.querySelector("[data-rcfoto]")?.addEventListener("change", async (e) => {
        const f = e.target.files?.[0];
        if (!f) return;
        try {
          // grava primeiro o que está escrito na receção, para não se perder
          await apiRequest(`/fleet/workshop/${x.id}`, { method: "PATCH", body: { rec: dadosRececao(panel) } });
          await apiUpload(`/fleet/workshop/${x.id}/rec/foto`, { file: f, fieldName: "file" });
          reabrir("Fotografia da chegada anexada.");
        } catch (er) {
          toast(er.message || "Não foi possível anexar.", { type: "error" });
        }
      });
      panel.querySelector("[data-cpmapa]")?.addEventListener("change", async (e) => {
        const f = e.target.files?.[0];
        if (!f) return;
        try {
          await apiRequest(`/fleet/workshop/${x.id}/compra`, { method: "POST", body: { acao: "cot", ...dadosCompra(panel, "cot") } });
          await apiUpload(`/fleet/workshop/${x.id}/compra/mapa`, { file: f, fieldName: "file" });
          reabrir("Mapa comparativo anexado.");
        } catch (er) {
          toast(er.message || "Não foi possível anexar.", { type: "error" });
        }
      });
      const MSG = { diag: "Diagnóstico guardado.", envDiag: "Diagnóstico enviado à frota.", reabrir: "Diagnóstico reaberto.", pedeCot: "Cotação pedida às compras.", cot: "Cotação guardada.", envCot: "Preços enviados à frota.", devCot: "Cotação devolvida às compras.", valFr: "Validado. Falta a oficina.", valOf: "Validado pela oficina.", ligar: "Pedido ligado.", desligar: "Pedido desligado.", conc: "Conciliado.", desconc: "Conciliação desfeita." };
      panel.addEventListener("click", async (e) => {
        const cpa = e.target.closest("[data-cpa]");
        if (cpa) {
          const acao = cpa.dataset.cpa;
          const body = { acao, ...dadosCompra(panel, acao) };
          if (acao === "devCot") {
            const m = prompt("O que as compras devem rever?", "");
            if (m === null) return;
            body.motivo = m;
          }
          if (acao === "ligar" && !body.purchaseOrderId) return toast("Escolha o pedido de pagamento.", { type: "error" });
          if (acao === "desconc" && !confirm("Desfazer a conciliação desta ordem?")) return;
          cpa.disabled = true;
          try {
            const r = await apiRequest(`/fleet/workshop/${x.id}/compra`, { method: "POST", body });
            reabrir(acao === "conc" ? `Conciliado — valor final das peças ${fmt(r.workOrder?.conc?.valor)}.` : MSG[acao]);
          } catch (er) {
            cpa.disabled = false;
            toast(er.message || "Não foi possível gravar.", { type: "error" });
          }
          return;
        }
        const st = e.target.closest("[data-ofst]");
        if (st && ed) {
          const novo = st.dataset.ofst;
          if (novo === x.workOrderStatus) return;
          if (novo === "Cancelado" && !confirm(`Cancelar a ordem ${x.code}?`)) return;
          try {
            await apiRequest(`/fleet/workshop/${x.id}/state`, { method: "POST", body: { estado: novo } });
            toast(`${x.code}: ${novo}.`);
            close();
            await carregar();
            const y = otById(x.id);
            if (y) fichaOT(y);
          } catch (er) {
            toast(er.message || "Não foi possível mudar o estado.", { type: "error" });
          }
          return;
        }
        if (e.target.closest("[data-ofmsg]")) {
          const t = panel.querySelector("#otMsg").value.trim();
          if (!t) return;
          try {
            await apiRequest(`/fleet/workshop/${x.id}/messages`, { method: "POST", body: { t } });
            const box = panel.querySelector(".of-chat");
            box.insertAdjacentHTML("beforeend", `<div class="of-msg"><b>Eu</b> <span class="fx2-mut">agora</span><div>${esc(t)}</div></div>`);
            panel.querySelector("#otMsg").value = "";
          } catch (er) {
            toast(er.message || "Não foi possível enviar.", { type: "error" });
          }
        }
      });
    },
    onPrimary: async ({ panel, close }) => {
      const $ = (id) => panel.querySelector(id)?.value.trim() ?? "";
      const body = {
        dm: $("#otDm"),
        hm: $("#otHm"),
        de: $("#otDe"),
        tec: $("#otTec"),
        prio: $("#otPr"),
        odometer: $("#otKm"),
        trab: lerLinhas(panel, "trabE"),
        mat: lerLinhas(panel, "matE"),
        horas: lerLinhas(panel, "horas"),
        laborCost: $("#otMo"),
        partsCost: $("#otPc"),
        otherCost: $("#otOu"),
        ...(x.vehicleId ? { rec: dadosRececao(panel) } : {}),
      };
      try {
        await apiRequest(`/fleet/workshop/${x.id}`, { method: "PATCH", body });
        close();
        toast(`${x.code} gravada.`);
        carregar();
      } catch (e) {
        toast(e.message || "Não foi possível guardar.", { type: "error" });
      }
    },
  });
}

// ─── Arranque ─────────────────────────────────────────────────────────────────

const VISTAS = { oficina: vistaCalendario, ordens: vistaOrdens, material: vistaMaterial, indicadores: vistaIndicadores };

function desenhar() {
  const el = root();
  if (S.erro) return (el.innerHTML = erro(S.erro));
  if (!S.d) return (el.innerHTML = vazio("A carregar…"));
  const foco = document.activeElement?.dataset?.q !== undefined ? document.activeElement.selectionStart : null;
  el.innerHTML = VISTAS[S.vista]();
  if (foco !== null) {
    const n = el.querySelector("[data-q]");
    n?.focus();
    n?.setSelectionRange(foco, foco);
  }
}

async function carregar() {
  try {
    S.d = await apiRequest("/fleet/workshop");
    S.erro = null;
  } catch (e) {
    S.erro = e.message;
  }
  desenhar();
}

async function reagendar(id, dm) {
  const x = otById(id);
  if (!x || x._dia === dm) return;
  try {
    await apiRequest(`/fleet/workshop/${id}/reschedule`, { method: "POST", body: { dm } });
    toast(`${x.code} passa para ${fmtData(dm)}.`);
    carregar();
  } catch (e) {
    toast(e.message || "Não foi possível reagendar.", { type: "error" });
  }
}

export async function render(meta) {
  S.vista = meta?.vista || "oficina";
  S.dia = "";
  const acts = document.getElementById("financePageActions");
  if (acts && podeCriar()) {
    acts.innerHTML = `<button type="button" class="finance-btn" id="ofPedido">Pedido à Oficina</button> <button type="button" class="finance-btn finance-btn--primary" id="ofNovo">+ Novo Trabalho</button>`;
    document.getElementById("ofNovo").onclick = () => S.d && formNovo({ modo: "of" });
    document.getElementById("ofPedido").onclick = () => S.d && formNovo({ modo: "frota" });
  }
  const el = root();
  el.addEventListener("input", (e) => {
    if (e.target.dataset.q === undefined) return;
    S.q = e.target.value;
    desenhar();
  });
  el.addEventListener("click", (e) => {
    const t = e.target;
    const go = t.closest("[data-ofgo]");
    if (go) {
      const [k, v] = go.dataset.ofgo.split("|");
      if (k === "md") S.md = v;
      if (k === "nav") S.dia = v;
      if (k === "dia") {
        S.md = "dia";
        S.dia = v;
      }
      return desenhar();
    }
    const f = t.closest("[data-oft]");
    if (f) {
      S.f = f.dataset.oft;
      return desenhar();
    }
    const nv = t.closest("[data-ofnovo]");
    if (nv) return formNovo({ dia: nv.dataset.ofnovo, modo: "of" });
    const ot = t.closest("[data-ofot]");
    if (ot) {
      const x = otById(ot.dataset.ofot);
      if (x) fichaOT(x);
    }
  });
  // arrastar um cartão para outro dia reagenda (como no protótipo)
  el.addEventListener("dragstart", (e) => {
    const c = e.target.closest?.(".of-card[data-ofot]");
    if (!c || !podeEditar()) return;
    e.dataTransfer.setData("text/plain", c.dataset.ofot);
    e.dataTransfer.effectAllowed = "move";
  });
  el.addEventListener("dragover", (e) => {
    const d = e.target.closest?.("[data-ofdrop]");
    if (!d) return;
    e.preventDefault();
    d.classList.add("is-drop");
  });
  el.addEventListener("dragleave", (e) => e.target.closest?.("[data-ofdrop]")?.classList.remove("is-drop"));
  el.addEventListener("drop", (e) => {
    const d = e.target.closest?.("[data-ofdrop]");
    if (!d) return;
    e.preventDefault();
    d.classList.remove("is-drop");
    const id = e.dataTransfer.getData("text/plain");
    if (id) reagendar(id, d.dataset.ofdrop);
  });
  desenhar();
  await carregar();
  // «Oficina» na página da viatura: abre o pedido à oficina já com a viatura
  const pedido = new URLSearchParams(window.location.search).get("pedido");
  if (pedido && podeCriar()) formNovo({ modo: "frota", vehicleId: pedido });
  const id = new URLSearchParams(window.location.search).get("ot");
  if (id && otById(id)) fichaOT(otById(id));
}
