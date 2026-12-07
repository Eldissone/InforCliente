/**
 * P6 › «Registo de Despesas» (protótipo v689 `FXDRAW.dscf` e a lista do `V.fdsc`).
 *
 * Lista Por Tratar / Ligadas / Todas, pesquisa, e o formulário da despesa:
 *  - data, quem fez a despesa, obra (ou Sede / geral), observações;
 *  - produtos (catálogo), quantidade, valor unitário real, observação, e a linha do
 *    pedido de pagamento a que corresponde — ou «Não houve pedido (imprevisto)»;
 *  - foto / nota opcional.
 * Ao gravar, cada linha liga-se à linha do pedido: o pedido mantém o valor previsto e
 * fica com o custo real ao lado (sem aprovação). As linhas sem pedido ganham pedido
 * em «Criar Pedido de Pagamento», que segue a aprovação normal.
 *
 * Servidor: `/finance/despesas-sc` (lista, candidatas, gravar, anexo, ligar-pedido).
 */

import { apiRequest, apiUpload } from "../../services/api.js";
import { getSessionUser } from "../../services/auth.js";
import { toast } from "../ui.js";
import { abrirLateral } from "./janelaLateral.js";
import { can } from "../permissions.js";
import { esc, fmt, vazio, erro } from "./f2Ui.js";

const R2 = (x) => Math.round((Number(x) || 0) * 100) / 100;
const totLinha = (l) => R2((Number(l.qty) || 1) * (Number(l.unitPrice) || 0));
const norm = (v) =>
  String(v || "")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase();
const fmtD = (d) => (d ? String(d).slice(0, 10).split("-").reverse().join("/") : "");
const hoje = () => new Date().toISOString().slice(0, 10);
/** Ícone da fonte Material Symbols (em vez de emojis). */
const ic = (n) => `<span class="material-symbols-outlined fx-ic" aria-hidden="true">${n}</span>`;

const EST = { ok: ["Ligada ao pedido", "good"], novo: ["Falta criar o pedido", "bad"], falta: ["Falta ligar ao pedido", "bad"] };
const estLinha = (l) => (l.link === "novo" ? (l.purchaseOrderItemId ? "ok" : "novo") : l.purchaseOrderItemId ? "ok" : "falta");

export const R = { L: null, erro: null, f: "todas", q: "", cand: null, prods: null, obras: null };
export const podeRegistar = () => can("pedidosExtras", "create") || can("financeiro", "edit");

export async function carregarRegisto() {
  try {
    R.L = (await apiRequest("/finance/despesas-sc")).items || [];
    R.erro = null;
  } catch (e) {
    R.erro = e.status === 503 ? e.data?.message || e.message : e.message;
  }
}

/** HTML do separador «Registo de Despesas». */
export function htmlRegisto() {
  if (R.erro) return erro(R.erro);
  if (!R.L) return vazio("A carregar…");
  const porConc = (d) => d.conciliacao?.k === "por" || d.conciliacao?.k === "parc";
  const ks = { pend: (d) => d.estado !== "ok", ok: (d) => d.estado === "ok", conc: porConc, todas: () => true };
  const q = norm(R.q).trim();
  const L = R.L.filter((d) => ks[R.f](d) && (!q || norm([d.number, d.responsible, d.project?.code, d.project?.name, d.notes, (d.lines || []).map((l) => `${l.description} ${l.obs || ""}`).join(" ")].join(" ")).includes(q)));
  const chip = (k, l) => {
    const X = R.L.filter(ks[k]);
    return `<button type="button" class="fx2-chip${R.f === k ? " on" : ""}" data-dsrf="${k}">${esc(l)} <b>${X.length}</b> <span class="fx2-mut">${fmt(X.reduce((s, d) => s + d.total, 0))}</span></button>`;
  };
  return `
    <p class="fx2-mut t3-small" style="margin:0 0 8px">Cada produto da despesa fica ligado à linha do pedido de pagamento a que corresponde: o pedido mantém o valor previsto e fica com o custo real ao lado (sem aprovação); sem pedido, cria-se o pedido a partir da despesa.</p>
    <div class="fcal-filtros">${chip("pend", "Por Tratar")}${chip("ok", "Ligadas")}${chip("conc", "Por Conciliar")}${chip("todas", "Todas")}
      <input type="search" class="fcal-q" data-dsrq placeholder="Pesquisar n.º, produto, responsável, obra…" value="${esc(R.q)}"></div>
    ${
      L.length
        ? `<div class="fx2-tw"><table class="fx2-t"><thead><tr><th>N.º</th><th>Data</th><th>Quem fez</th><th>Obra</th><th>Produtos</th><th class="r">Total</th><th>Ligada CP</th><th>Estado</th><th>Conciliação</th></tr></thead><tbody>${L.map((d) => {
            const ped = [...new Set((d.lines || []).map((l) => l.purchaseOrderNumber).filter(Boolean))];
            return `<tr class="fx2-k-row" data-dsropen="${esc(d.id)}" style="cursor:pointer" title="Abrir a despesa">
              <td><b>${esc(d.number)}</b></td><td>${esc(fmtD(d.date))}</td><td>${esc(d.responsible)}</td><td class="fx2-mut">${esc(d.project ? `${d.project.code}` : "Sede / geral")}</td>
              <td class="fx2-mut">${esc((d.lines || []).map((l) => l.description).join(" · "))}</td><td class="r"><b>${fmt(d.total)}</b></td>
              <td class="fx2-mut">${ped.length ? esc(ped.join(", ")) : (d.lines || []).some((l) => l.purchaseOrderItemId) ? "sim" : "—"}</td>
              <td><span class="fcal-pill fcal-pill--${EST[d.estado][1]}">${esc(EST[d.estado][0])}</span></td>
              <td title="${esc(movsTitulo(d.movimentos))}">${concHtml(d.conciliacao)}</td></tr>`;
          }).join("")}</tbody></table></div>`
        : vazio(R.L.length ? "Sem despesas nesta seleção." : "Ainda não há despesas registadas. Use «+ Nova Despesa sem Comprovante».")
    }`;
}

async function apoio() {
  const [obras, prods] = await Promise.all([
    R.obras || apiRequest("/finance/options/projects").then((r) => r.items || []).catch(() => []),
    R.prods || apiRequest("/products").then((r) => (r.items || r || []).filter((p) => p.active !== false)).catch(() => []),
  ]);
  R.obras = obras;
  R.prods = prods;
}

/** v740 (ponto 4): os movimentos bancários com que a despesa foi conciliada. */
const movLinha = (x) => `${fmtD(String(x.data || "").slice(0, 10))} · ${x.conta || "banco"} · ${fmt(x.valor)}${x.descricao ? ` · ${x.descricao}` : ""}`;
function movsTitulo(M) {
  return Array.isArray(M) && M.length ? `Conciliada com: ${M.map(movLinha).join(" | ")}` : "";
}
function movsSecao(M) {
  if (!Array.isArray(M) || !M.length) return "";
  return `<section class="dsr-sec"><h3 class="f0-h3">Movimentos Bancários Conciliados (${M.length})</h3>
    <ul class="t3-small" style="margin:0;padding-left:18px">${M.map((x) => `<li>${esc(movLinha(x))}</li>`).join("")}</ul></section>`;
}

/** v705: estado da conciliação dos pedidos ligados à despesa. */
function concHtml(c) {
  if (!c || c.k === "na") return '<span class="fx2-mut">—</span>';
  if (c.k === "ok") return `<span class="fcal-pill fcal-pill--good">${ic("check")} Conciliada</span>`;
  if (c.k === "parc") return `<span class="fcal-pill fcal-pill--warn">Conciliada em parte</span><div class="fx2-mut t3-small">${c.n} de ${c.de}</div>`;
  return '<span class="fcal-pill fcal-pill--blue">Por conciliar</span>';
}

/**
 * Abre o formulário (nova despesa ou existente). `onSaved` recarrega a lista.
 * `movimento` (v712, vindo da conciliação bancária): a saída do banco que pagou a despesa —
 * a despesa começa com a data e o valor dela, as linhas «sem pedido», e ao gravar cria-se o
 * pedido já pago e conciliado com essa saída (`onConciliado` é chamado no fim).
 */
export async function abrirDespesa(d0, { onSaved, movimento = null, onConciliado } = {}) {
  await apoio();
  const eu = getSessionUser() || {};
  const valorMov = movimento ? Math.abs(Number(movimento.amount) || 0) : 0;
  const o = d0
    ? JSON.parse(JSON.stringify(d0))
    : {
        date: movimento ? String(movimento.movementDate || hoje()).slice(0, 10) : hoje(),
        responsible: eu.name || "",
        projectId: movimento?.project?.id || movimento?.projectId || "",
        notes: movimento ? `Saída do banco: ${movimento.description || ""}`.trim() : "",
        lines: [{ qty: 1, unitPrice: movimento ? valorMov : "", link: movimento ? "novo" : "pedido" }],
      };
  if (!o.lines?.length) o.lines = [{ qty: 1, unitPrice: "", link: "pedido" }];
  let cand = [];
  try {
    cand = (await apiRequest(`/finance/despesas-sc/candidatas${o.id ? `?despesa=${encodeURIComponent(o.id)}` : ""}`)).items || [];
  } catch {
    cand = [];
  }
  const candDe = (id) => cand.find((c) => c.itemId === id);
  const PK = { i: -1, q: "" };
  const podeEd = podeRegistar();
  let painel = null;
  let ficheiro = null;

  const pkLista = (l) => {
    const Q = norm(PK.q).split(/\s+/).filter(Boolean);
    const mesmo = (c) => norm(c.description) === norm(l.description);
    let A = cand.filter((c) => {
      const s = norm([c.number, c.description, c.code, c.project?.code, c.supplierName, fmtD(c.date), c.previsto.toFixed(2), fmt(c.previsto)].join(" "));
      return Q.every((w) => s.includes(w));
    });
    A.sort((a, b) => (mesmo(b) - mesmo(a)) || ((b.projectId === o.projectId) - (a.projectId === o.projectId)) || String(b.date).localeCompare(String(a.date)));
    const tot = A.length;
    A = A.slice(0, 60);
    return `<button type="button" class="dsr-pk${l.link === "novo" ? " on" : ""}" data-dsrpks="novo"><b>${ic("add_circle")} Não houve pedido (imprevisto)</b><span class="fx2-mut">criar um pedido de pagamento novo a partir desta despesa</span></button>${A.map(
      (c) => `<button type="button" class="dsr-pk${c.itemId === l.purchaseOrderItemId ? " on" : ""}" data-dsrpks="${esc(c.itemId)}"><b>${esc(c.number)}</b> · ${esc(fmtD(c.date))} · <b>${esc(c.project?.code || "Sede")}</b>${mesmo(c) ? ' <span class="fcal-pill fcal-pill--good">mesmo produto</span>' : ""} <span class="dsr-pkv">previsto ${fmt(c.previsto)}</span><span class="fx2-mut">${esc(c.description)}${c.supplierName ? ` · ${esc(c.supplierName)}` : ""}</span></button>`
    ).join("")}${tot > 60 ? `<div class="fx2-mut t3-small">A mostrar 60 de ${tot} — escreva mais para afinar.</div>` : ""}${!tot ? '<div class="fx2-mut t3-small" style="padding:6px">Nenhuma linha de pedido encontrada.</div>' : ""}`;
  };

  const linhaHtml = (l, i) => {
    const c = l.purchaseOrderItemId ? candDe(l.purchaseOrderItemId) : null;
    const dif = c ? R2(totLinha(l) - c.previsto) : 0;
    const est = c ? (Math.abs(dif) < 0.005 ? '<span class="fcal-pill fcal-pill--good">valor igual ao pedido</span>' : `<span class="fcal-pill fcal-pill--${dif < 0 ? "good" : "warn"}" title="O pedido mantém o previsto (${fmt(c.previsto)}); o custo real fica registado">custo real ${fmt(totLinha(l))} · ${dif < 0 ? "menos" : "mais"} ${fmt(Math.abs(dif))}</span>`) : "";
    const box = c
      ? `<b>${esc(c.number)}</b> · ${esc(fmtD(c.date))} · <b>${esc(c.project?.code || "Sede")}</b><span class="fx2-mut">${esc(c.description)} · previsto ${fmt(c.previsto)}</span> ${est}`
      : l.link === "novo"
        ? `<b>${ic("add_circle")} Não houve pedido (imprevisto)</b><span class="fx2-mut">${l.purchaseOrderItemId ? "ligada ao pedido criado" : "vai num pedido de pagamento novo, criado a partir desta despesa"}</span>`
        : `<span class="fx2-mut">${ic("search")} Escolher a linha do pedido de pagamento… (produto, n.º do pedido, valor, obra ou data)</span>`;
    const prod = R.prods.find((p) => p.id === l.productId);
    return `<div class="dsr-l">
      <div class="dsr-l1"><span class="dsr-n">${i + 1}</span>
        <label class="dsr-p"><input class="finance-input" list="dsrPL" data-dsrp="${i}" value="${esc(l.description || "")}" placeholder="Escreva e escolha o produto do catálogo…"${podeEd ? "" : " disabled"}>
          <span class="fx2-mut t3-small">${prod ? esc([prod.sku, prod.unit].filter(Boolean).join(" · ")) : l.description ? `${ic("warning")} fora do catálogo` : ""}</span></label>
        <input class="finance-input r" type="number" step="any" min="0" data-dsrqt="${i}" value="${esc(l.qty ?? 1)}" title="Quantidade"${podeEd ? "" : " disabled"}>
        <input class="finance-input r" type="number" step="any" min="0" data-dsru="${i}" value="${esc(l.unitPrice ?? "")}" placeholder="0,00" title="Valor unitário real"${podeEd ? "" : " disabled"}>
        <b class="r">${fmt(totLinha(l))}</b>
        ${podeEd ? `<button type="button" class="t2-mini" data-dsrrm="${i}" title="Retirar linha">${ic("close")}</button>` : "<span></span>"}</div>
      <div class="dsr-l2"><label><span class="fx2-mut t3-small">Observação</span><input class="finance-input" data-dsro="${i}" value="${esc(l.obs || "")}" placeholder="ex.: tomate 1 kg a 1 500"${podeEd ? "" : " disabled"}></label>
        <div><span class="fx2-mut t3-small">Pedido de Pagamento</span><button type="button" class="dsr-box${PK.i === i ? " on" : ""}${!c && l.link !== "novo" ? " vazio" : ""}" data-dsrpk="${i}"${podeEd ? "" : " disabled"}>${box}</button>
          ${PK.i === i ? `<div class="dsr-pan"><input class="finance-input" type="search" data-dsrpkq value="${esc(PK.q)}" placeholder="Pesquisar: produto, n.º do pedido, valor, obra, data…" autocomplete="off"><div class="dsr-pklist">${pkLista(l)}</div></div>` : ""}</div></div>
    </div>`;
  };

  const desenhar = () => {
    if (!painel) return;
    const tot = R2(o.lines.reduce((s, l) => s + totLinha(l), 0));
    const semPedido = o.id && o.lines.some((l) => l.link === "novo" && !l.purchaseOrderItemId);
    painel.querySelector("[data-dsrbody]").innerHTML = `
      <datalist id="dsrPL">${R.prods.map((p) => `<option value="${esc(p.name)}">${esc(p.sku || "")}</option>`).join("")}</datalist>
      ${
        movimento
          ? `<div class="dsr-aviso" style="background:#eff6ff;border-color:#bfdbfe;color:#1e3a8a">${ic("account_balance")} Saída do banco de <b>${fmt(valorMov)}</b> em ${esc(fmtD(movimento.movementDate))}${movimento.description ? ` — ${esc(movimento.description)}` : ""}. Ao gravar, cria-se o pedido de pagamento <b>já pago e conciliado</b> com esta saída. O total das linhas «sem pedido» tem de ser igual ao valor da saída.</div>`
          : ""
      }
      <section class="dsr-sec"><div class="dsr-g">
        <label><span>Data da despesa *</span><input class="finance-input" type="date" data-dsrf2="date" value="${esc(o.date || "")}"${podeEd ? "" : " disabled"}></label>
        <label><span>Quem fez a despesa *</span><input class="finance-input" data-dsrf2="responsible" value="${esc(o.responsible || "")}"${podeEd ? "" : " disabled"}></label>
        <label><span>Obra</span><select class="finance-input" data-dsrf2="projectId"${podeEd ? "" : " disabled"}><option value="">— Sede / geral —</option>${R.obras.map((p) => `<option value="${esc(p.id)}"${o.projectId === p.id ? " selected" : ""}>${esc([p.referencia || p.code, p.name].filter(Boolean).join(" · "))}</option>`).join("")}</select></label>
        <label class="dsr-w2"><span>Observações</span><input class="finance-input" data-dsrf2="notes" value="${esc(o.notes || "")}"${podeEd ? "" : " disabled"}></label>
      </div></section>
      <section class="dsr-sec"><h3 class="f0-h3">Produtos / Serviços</h3>
        <div class="dsr-l1 dsr-h"><span></span><span>Produto / Serviço (catálogo)</span><span class="r">Qtd.</span><span class="r">V. Unit. Real</span><span class="r">Total</span><span></span></div>
        ${o.lines.map(linhaHtml).join("")}
        <div style="display:flex;justify-content:space-between;align-items:center;margin-top:6px">${podeEd ? `<button type="button" class="finance-btn finance-btn--sm" data-dsradd>${ic("add")} Adicionar produto</button>` : "<span></span>"}<span>Total gasto: <b>${fmt(tot)}</b></span></div>
      </section>
      <section class="dsr-sec"><label><span>Foto / nota (opcional)</span> ${
        o.attachmentUrl
          ? `<a class="t3-lnk" href="${esc(o.attachmentUrl)}" target="_blank" rel="noopener">${esc(o.attachmentName || "anexo")}</a> ${podeEd ? '<button type="button" class="t2-mini" data-dsrax>Retirar</button>' : ""}`
          : ficheiro
            ? `<span>${esc(ficheiro.name)}</span> <button type="button" class="t2-mini" data-dsrax>Retirar</button>`
            : podeEd
              ? '<input type="file" data-dsran accept="image/*,application/pdf">'
              : '<span class="fx2-mut">—</span>'
      }</label></section>
      ${semPedido ? `<div class="dsr-aviso">${ic("warning")} Há linhas sem pedido. Carregue em <b>«Criar Pedido de Pagamento»</b> — cria o pedido já preenchido e, como a despesa já foi paga, fica aprovado e pago (por conciliar com a saída do cartão).</div>` : ""}
      ${movsSecao(o.movimentos)}
      ${o.history?.length ? `<section class="dsr-sec"><h3 class="f0-h3">Histórico</h3><ul class="t3-small" style="margin:0;padding-left:18px">${o.history.slice().reverse().map((h) => `<li>${esc(fmtD(h.d))} — ${esc(h.por || "")}: ${esc(h.t || "")}</li>`).join("")}</ul></section>` : ""}
      <p class="dsr-err" data-dsrerr></p>
      <div class="dsr-foot">
        <button type="button" class="finance-btn" data-jlx>Fechar</button>
        ${podeEd ? '<button type="button" class="finance-btn finance-btn--primary" data-dsrsave>Gravar</button>' : ""}
        ${semPedido && podeEd ? `<button type="button" class="finance-btn" data-dsrnrp>${ic("add")} Criar Pedido de Pagamento</button>` : ""}
        ${o.id && podeEd ? '<button type="button" class="finance-btn" data-dsrdel style="color:#b91c1c;margin-left:auto">Eliminar</button>' : ""}
      </div>`;
    if (PK.i >= 0) setTimeout(() => painel.querySelector("[data-dsrpkq]")?.focus(), 20);
  };

  const corpo = () => ({
    date: o.date,
    responsible: o.responsible,
    projectId: o.projectId || null,
    notes: o.notes || null,
    lines: o.lines,
  });

  const gravar = async (btn) => {
    o.lines = o.lines.filter((l) => String(l.description || "").trim() || Number(l.unitPrice));
    if (!o.lines.length) o.lines.push({ qty: 1, unitPrice: "", link: "pedido" });
    btn.disabled = true;
    try {
      const r = o.id ? await apiRequest(`/finance/despesas-sc/${o.id}`, { method: "PUT", body: corpo() }) : await apiRequest("/finance/despesas-sc", { method: "POST", body: corpo() });
      if (ficheiro) {
        const fd = new FormData();
        fd.append("file", ficheiro);
        await apiUpload(`/finance/despesas-sc/${r.id}/anexo`, fd);
        ficheiro = null;
      }
      Object.assign(o, await apiRequest(`/finance/despesas-sc/${r.id}`));
      mudarTitulo(o.number || "Despesa");
      onSaved?.();
      toast(`Despesa ${o.number} gravada.`, { type: "success" });
      const faltaPedido = o.lines.some((l) => l.link === "novo" && !l.purchaseOrderItemId);
      if (faltaPedido && movimento) return criarPedido();
      if (faltaPedido && window.confirm(`Despesa ${o.number} gravada.\n\nHá linha(s) sem pedido de pagamento. Criar agora o pedido, já preenchido com estes dados?\n\nA despesa já foi paga: o pedido fica aprovado e pago, por conciliar com a saída do cartão.`)) return criarPedido();
      desenhar();
    } catch (e) {
      const el = painel.querySelector("[data-dsrerr]");
      if (el) el.textContent = e.data?.message || e.message || "Não foi possível gravar.";
    } finally {
      btn.disabled = false;
    }
  };

  const criarPedido = async () => {
    if (!o.lines.some((l) => l.link === "novo" && !l.purchaseOrderItemId)) return;
    try {
      const r = await apiRequest(`/finance/despesas-sc/${o.id}/criar-pedido`, { method: "POST", body: movimento ? { movementId: movimento.id } : {} });
      Object.assign(o, r.despesa);
      cand = (await apiRequest(`/finance/despesas-sc/candidatas?despesa=${encodeURIComponent(o.id)}`)).items || cand;
      onSaved?.();
      const p = r.pedido;
      toast(`Pedido ${p.number} criado ${p.conciliado ? "pago e conciliado" : p.pago ? "e pago (por conciliar)" : "(por aprovar — sem permissão para registar pagamentos)"} e ligado à despesa ${o.number}.`, { type: "success" });
      if (p.conciliado) {
        onConciliado?.(p);
        return fecharJanela?.();
      }
      desenhar();
    } catch (e) {
      toast(e.data?.message || e.message || "Não foi possível criar o pedido.", { type: "error" });
    }
  };

  let mudarTitulo = () => {};
  let fecharJanela = null;
  abrirLateral({
    kicker: movimento ? "Despesa sem comprovante · conciliar" : "Despesa sem comprovante",
    titulo: o.number || "Nova",
    subtitulo: "Escolha os produtos do catálogo, o valor real gasto e a linha do pedido de pagamento a que corresponde. O pedido mantém o valor previsto; o custo real fica registado ao lado.",
    corpo: "<div data-dsrbody></div>",
    onRender: ({ panel, close, setTitulo }) => {
      painel = panel;
      mudarTitulo = setTitulo;
      fecharJanela = close;
      desenhar();
      const B = panel.querySelector("[data-dsrbody]");
      B.addEventListener("input", (e) => {
        const t = e.target;
        if (t.dataset.dsrpkq !== undefined) {
          PK.q = t.value;
          const lst = B.querySelector(".dsr-pklist");
          if (lst) lst.innerHTML = pkLista(o.lines[PK.i]);
        }
      });
      B.addEventListener("change", (e) => {
        const t = e.target;
        const d = t.dataset;
        if (d.dsrf2) o[d.dsrf2] = t.value;
        else if (d.dsrp != null) {
          const l = o.lines[+d.dsrp];
          const p = R.prods.find((x) => x.name === t.value || x.sku === t.value) || R.prods.find((x) => norm(x.name) === norm(t.value));
          l.productId = p?.id || null;
          l.code = p?.sku || null;
          l.unit = p?.unit || l.unit || "UN";
          l.description = p ? p.name : t.value;
          // escolhe logo a linha do pedido com o mesmo produto, se houver
          if (!l.purchaseOrderItemId && l.link !== "novo" && p) {
            const c = cand.find((x) => norm(x.description) === norm(p.name) && !o.lines.some((y) => y.purchaseOrderItemId === x.itemId));
            if (c) {
              l.purchaseOrderItemId = c.itemId;
              l.purchaseOrderId = c.orderId;
              if (!Number(l.unitPrice)) l.unitPrice = R2(c.previsto / (Number(l.qty) || 1));
            }
          }
        } else if (d.dsrqt != null) o.lines[+d.dsrqt].qty = t.value;
        else if (d.dsru != null) o.lines[+d.dsru].unitPrice = t.value;
        else if (d.dsro != null) return (o.lines[+d.dsro].obs = t.value);
        else if (d.dsran !== undefined) ficheiro = t.files?.[0] || null;
        else return;
        desenhar();
      });
      B.addEventListener("click", async (e) => {
        const t = e.target;
        let b;
        if ((b = t.closest("[data-dsrpk]"))) {
          const i = +b.dataset.dsrpk;
          PK.i = PK.i === i ? -1 : i;
          PK.q = "";
          return desenhar();
        }
        if ((b = t.closest("[data-dsrpks]"))) {
          const l = o.lines[PK.i];
          const v = b.dataset.dsrpks;
          if (v === "novo") Object.assign(l, { link: "novo", purchaseOrderItemId: null, purchaseOrderId: null });
          else {
            if (o.lines.some((y, j) => j !== PK.i && y.purchaseOrderItemId === v)) return toast("Essa linha do pedido já está noutra linha desta despesa.", { type: "error" });
            const c = candDe(v);
            Object.assign(l, { link: "pedido", purchaseOrderItemId: v, purchaseOrderId: c?.orderId || null });
            if (!Number(l.unitPrice) && c) l.unitPrice = R2(c.previsto / (Number(l.qty) || 1));
            if (!l.description && c) l.description = c.description;
          }
          PK.i = -1;
          PK.q = "";
          return desenhar();
        }
        if (t.closest("[data-dsradd]")) {
          o.lines.push({ qty: 1, unitPrice: "", link: "pedido" });
          return desenhar();
        }
        if ((b = t.closest("[data-dsrrm]"))) {
          o.lines.splice(+b.dataset.dsrrm, 1);
          if (!o.lines.length) o.lines.push({ qty: 1, unitPrice: "", link: "pedido" });
          return desenhar();
        }
        if (t.closest("[data-dsrax]")) {
          if (ficheiro) ficheiro = null;
          else if (o.id) {
            try {
              Object.assign(o, await apiRequest(`/finance/despesas-sc/${o.id}/anexo`, { method: "DELETE" }));
              onSaved?.();
            } catch (er) {
              toast(er.message || "Não foi possível retirar.", { type: "error" });
            }
          }
          return desenhar();
        }
        if ((b = t.closest("[data-dsrsave]"))) return gravar(b);
        if (t.closest("[data-dsrnrp]")) return criarPedido();
        if (t.closest("[data-dsrdel]")) {
          if (!window.confirm(`Eliminar a despesa ${o.number}?\n\nAs linhas dos pedidos ligadas a ela voltam como estavam (o valor previsto nunca mudou).`)) return;
          try {
            await apiRequest(`/finance/despesas-sc/${o.id}`, { method: "DELETE" });
            toast("Despesa eliminada.", { type: "success" });
            onSaved?.();
            close();
          } catch (er) {
            toast(er.message || "Não foi possível eliminar.", { type: "error" });
          }
        }
      });
    },
  });
}
