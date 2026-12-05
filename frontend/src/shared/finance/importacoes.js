/**
 * I1 Importações (protótipo `V.fimp` / `FXDRAW.imp`, v451 + v467).
 *
 * Cartões: Processos em Aberto · Pago · Documentado · Por Regularizar (pago − documentado)
 * · Documentos em Falta / Inválidos. Filtro Todos / Em curso / Desalfandegado /
 * Regularizado e pesquisa (DU, RF, fornecedor, fatura, motivo). Clicar abre o processo
 * na janela lateral: dados, pedidos do Centro de Pagamentos ligados (ligar / desligar),
 * registos manuais de pagamentos e documentos, e os totais.
 * Servidor: `/finance/importacoes`.
 */

import { apiRequest, apiUpload } from "../../services/api.js";
import { toast } from "../ui.js";
import { can } from "../permissions.js";
import { esc, fmt, fmtData, kpis, vazio, erro, seg } from "./f2Ui.js";
import { abrirLateral } from "./janelaLateral.js";

const root = () => document.getElementById("financeRoot");
const ic = (n) => `<span class="material-symbols-outlined fx-ic" aria-hidden="true">${n}</span>`;
const norm = (v) =>
  String(v || "")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase();
const hoje = () => new Date().toISOString().slice(0, 10);
const EST = { EM_CURSO: ["Em curso", "warn"], DESALFANDEGADO: ["Desalfandegado", "blue"], REGULARIZADO: ["Regularizado", "good"] };
const DOC_EST = [
  ["OK", "Válido"],
  ["FALTA", "Falta documento"],
  ["INV", "Não válido"],
];
const S = { L: null, custos: [], e: "", q: "", erro: null, obras: null };
const podeEditar = () => can("financeiro", "edit");

async function carregar() {
  try {
    const r = await apiRequest("/finance/importacoes");
    S.L = r.items || [];
    S.custos = r.custos || [];
    S.erro = null;
  } catch (e) {
    S.erro = e.data?.message || e.message;
  }
  desenhar();
}

function desenhar() {
  const el = root();
  if (S.erro) return (el.innerHTML = erro(S.erro));
  if (!S.L) return (el.innerHTML = vazio("A carregar…"));
  const abertos = S.L.filter((p) => p.status !== "REGULARIZADO");
  const soma = (k) => abertos.reduce((s, p) => s + (Number(p.totais[k]) || 0), 0);
  const nPend = S.L.reduce((s, p) => s + p.totais.nPend, 0);
  const q = norm(S.q).trim();
  const L = S.L.filter((p) => (!S.e || p.status === S.e) && (!q || norm([p.du, p.rf, p.supplierName, p.invoice, p.reason, p.broker, p.bl].join(" ")).includes(q)));
  const n = (k) => S.L.filter((p) => !k || p.status === k).length;
  el.innerHTML = `
    ${kpis([
      { tom: "neu", titulo: "Processos em Aberto", valor: String(abertos.length), nota: `de ${S.L.length}` },
      { tom: "neu", titulo: "Pago", valor: fmt(soma("pag")), nota: "fundos ao despachante e pagamentos diretos" },
      { tom: "good", titulo: "Documentado", valor: fmt(soma("doc")), nota: "documentos válidos" },
      { tom: Math.abs(soma("saldo")) > 0.5 ? "warn" : "good", titulo: "Por Regularizar", valor: fmt(soma("saldo")), nota: "pago − documentado" },
      { tom: nPend ? "bad" : "good", titulo: "Documentos em Falta / Inválidos", valor: String(nPend), nota: fmt(S.L.reduce((s, p) => s + p.totais.pendV, 0)) },
    ])}
    <div class="fcal-filtros">
      ${seg("ime", "e", S.e, [["", `Todos (${n("")})`], ["EM_CURSO", `Em curso (${n("EM_CURSO")})`], ["DESALFANDEGADO", `Desalfandegado (${n("DESALFANDEGADO")})`], ["REGULARIZADO", `Regularizado (${n("REGULARIZADO")})`]])}
      <input type="search" class="finance-input" data-impq placeholder="DU, RF, fornecedor, fatura, motivo…" value="${esc(S.q)}" style="min-width:260px">
    </div>
    ${
      L.length
        ? `<div class="fx2-tw"><table class="fx2-t"><thead><tr><th>DU</th><th>RF</th><th>Fornecedor / Fatura</th><th>Motivo</th><th class="r">Pago</th><th class="r">Documentado</th><th class="r">Por Regularizar</th><th>Pendências</th><th>Estado</th></tr></thead><tbody>${L.map((p) => {
            const t = p.totais;
            return `<tr class="fx2-k-row" data-impopen="${esc(p.id)}" style="cursor:pointer" title="Abrir o processo">
              <td><b>${esc(p.du || "—")}</b></td><td class="fx2-mut">${esc(p.rf || "")}</td>
              <td>${esc(p.supplierName || "")}<div class="fx2-mut t3-small">${esc(p.invoice || "")}</div></td>
              <td class="fx2-mut">${esc(p.reason || "")}${p.project ? ` · ${esc(p.project.code)}` : ""}</td>
              <td class="r">${fmt(t.pag)}${t.porPagar > 0.5 ? `<div class="fx2-mut t3-small">+ ${fmt(t.porPagar)} por pagar</div>` : ""}</td>
              <td class="r">${fmt(t.doc)}</td>
              <td class="r"><b class="${Math.abs(t.saldo) > 0.5 ? "f0-neg" : "fcal-in"}">${Math.abs(t.saldo) > 0.5 ? fmt(t.saldo) : ic("check")}</b></td>
              <td>${t.nPend ? `<span class="fcal-pill fcal-pill--bad">${t.nPend} documento(s)</span>` : '<span class="fx2-mut">—</span>'}</td>
              <td><span class="fcal-pill fcal-pill--${EST[p.status]?.[1] || "slate"}">${esc(EST[p.status]?.[0] || p.status)}</span></td></tr>`;
          }).join("")}</tbody></table></div>`
        : vazio(S.L.length ? "Nada com estes filtros." : "Ainda não há processos de importação. Crie o primeiro em «+ Novo Processo».")
    }`;
}

// ─── Processo (janela lateral) ────────────────────────────────────────────────
async function abrirProcesso(p0) {
  if (!S.obras) S.obras = await apiRequest("/finance/options/projects").then((r) => r.items || []).catch(() => []);
  const o = p0 ? JSON.parse(JSON.stringify(p0)) : { du: "", rf: "", broker: "", bl: "", supplierName: "", invoice: "", reason: "", projectId: "", status: "EM_CURSO", notes: "", purchaseOrderIds: [], pedidos: [], lines: [], history: [] };
  const ed = podeEditar();
  const dis = ed ? "" : " disabled";
  const pk = { aberto: false, q: "", L: [] };
  let painel = null;
  let fechar = null;
  let mudarTitulo = () => {};

  const tot = () => {
    // os totais do ecrã enquanto se edita (o servidor recalcula ao gravar)
    const L = o.lines || [];
    const N = (x) => Number(x) || 0;
    const pag = L.filter((l) => l.k === "PAG").reduce((s, l) => s + N(l.valor), 0) + (o.pedidos || []).reduce((s, x) => s + N(x.pago), 0);
    const doc = L.filter((l) => l.k === "DOC" && (l.est || "OK") === "OK").reduce((s, l) => s + N(l.valor), 0) + (o.pedidos || []).filter((x) => x.temFatura).reduce((s, x) => s + N(x.total), 0);
    const pend = L.filter((l) => l.k === "DOC" && (l.est || "OK") !== "OK");
    return { pag, doc, saldo: pag - doc, porPagar: (o.pedidos || []).reduce((s, x) => s + Math.max(0, N(x.total) - N(x.pago)), 0), nPend: pend.length, pendV: pend.reduce((s, l) => s + N(l.valor), 0) };
  };
  const campo = (k, l, ph = "", extra = "") => `<label${extra}><span>${l}</span><input class="finance-input" data-ipk="${k}" value="${esc(o[k] ?? "")}" placeholder="${esc(ph)}"${dis}></label>`;
  const linha = (l, i) => `<div class="imp-l">
      <input class="finance-input" type="date" data-ipl="${i}|data" value="${esc(l.data || "")}"${dis}>
      <select class="finance-input" data-ipl="${i}|k"${dis}><option value="PAG"${l.k === "PAG" ? " selected" : ""}>Pagamento</option><option value="DOC"${l.k !== "PAG" ? " selected" : ""}>Documento</option></select>
      <input class="finance-input" data-ipl="${i}|ent" value="${esc(l.ent || "")}" placeholder="${l.k === "PAG" ? "pago a / por" : "fornecedor do documento"}"${dis}>
      <input class="finance-input" list="impCus" data-ipl="${i}|desc" value="${esc(l.desc || "")}" placeholder="tipo de custo"${dis}>
      <input class="finance-input r" type="number" step="any" min="0" data-ipl="${i}|valor" value="${esc(l.valor ?? "")}" placeholder="0,00"${dis}>
      <input class="finance-input" data-ipl="${i}|ref" value="${esc(l.ref || "")}" placeholder="${l.k === "PAG" ? "ref. / RF / banco" : "FR 27, RC…"}"${dis}>
      ${
        l.k === "PAG"
          ? `<select class="finance-input" data-ipl="${i}|pp"${dis}><option value="DESP"${l.pp !== "MBT" ? " selected" : ""}>Fundos ao despachante</option><option value="MBT"${l.pp === "MBT" ? " selected" : ""}>Pago pela MBT</option></select>`
          : `<select class="finance-input" data-ipl="${i}|est"${dis}>${DOC_EST.map(([k, lb]) => `<option value="${k}"${(l.est || "OK") === k ? " selected" : ""}>${lb}</option>`).join("")}</select>`
      }
      <span class="imp-act">${
        l.anexo?.url
          ? `<a class="t2-mini" href="${esc(l.anexo.url)}" target="_blank" rel="noopener" title="${esc(l.anexo.nome || "documento")}">${ic("description")}</a>`
          : ed && o.id
            ? `<label class="t2-mini" title="Anexar documento">${ic("attach_file")}<input type="file" hidden accept="image/*,application/pdf" data-ipfile="${i}"></label>`
            : ""
      }${ed ? `<button type="button" class="t2-mini" data-iplrm="${i}" title="Retirar linha">${ic("close")}</button>` : ""}</span></div>`;

  const desenharP = () => {
    const t = tot();
    painel.innerHTML = `
      <section class="dsr-sec"><div class="dsr-g">
        ${campo("du", "N.º do DU", "R 41737")}${campo("rf", "Requisição(ões) de fundos", "2025/19 e 46")}${campo("broker", "Despachante")}
        ${campo("bl", "BL / AWB")}${campo("supplierName", "Fornecedor da mercadoria")}${campo("invoice", "Fatura do fornecedor", "FT 804")}
        ${campo("reason", "Motivo da importação", "ex.: UPS — Hospital Zango", ' class="dsr-w2"')}
        <label><span>Obra</span><select class="finance-input" data-ipk="projectId"${dis}><option value="">— sem obra (sede) —</option>${S.obras.map((p) => `<option value="${esc(p.id)}"${o.projectId === p.id ? " selected" : ""}>${esc([p.referencia || p.code, p.name].filter(Boolean).join(" · "))}</option>`).join("")}</select></label>
        <label><span>Estado</span><select class="finance-input" data-ipk="status"${dis}>${Object.entries(EST).map(([k, [l]]) => `<option value="${k}"${o.status === k ? " selected" : ""}>${l}</option>`).join("")}</select></label>
      </div></section>
      <section class="dsr-sec"><h3 class="f0-h3">Pedidos no Centro de Pagamentos <span class="fx2-mut t3-small" style="font-weight:400">(fundos ao despachante, fornecedores, serviços)</span></h3>
        ${
          o.pedidos?.length
            ? `<div class="fx2-tw"><table class="fx2-t"><thead><tr><th>Data</th><th>Pedido</th><th>Beneficiário</th><th>Descrição</th><th class="r">Valor</th><th class="r">Pago</th><th>Fatura</th><th>Banco</th><th></th></tr></thead><tbody>${o.pedidos
                .map(
                  (x) => `<tr><td>${fmtData(x.date)}</td><td><a class="t3-lnk" href="/Financeiro/novoPedido?id=${encodeURIComponent(x.id)}" target="_blank" rel="noopener">${esc(x.number)}</a></td><td>${esc(x.beneficiario)}</td><td class="fx2-mut">${esc(x.descricao)}</td>
                  <td class="r">${fmt(x.total)}</td><td class="r">${fmt(x.pago)}</td><td>${x.temFatura ? ic("check") : '<span class="fx2-mut">—</span>'}</td>
                  <td>${x.pago > 0.5 ? (x.conciliado ? '<span class="fcal-pill fcal-pill--good">Conciliado</span>' : '<span class="fcal-pill fcal-pill--warn">Por conciliar</span>') : '<span class="fcal-pill fcal-pill--blue">Por pagar</span>'}</td>
                  <td>${ed ? `<button type="button" class="t2-mini" data-ipunlink="${esc(x.id)}" title="Desligar deste processo">${ic("link_off")}</button>` : ""}</td></tr>`
                )
                .join("")}</tbody></table></div>`
            : '<p class="fx2-mut t3-small" style="margin:0 0 6px">Nenhum pedido ligado a este processo.</p>'
        }
        ${
          ed
            ? `<div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:6px"><button type="button" class="finance-btn finance-btn--sm" data-ippk>${ic("link")} Ligar pedido existente</button>
               <a class="finance-btn finance-btn--sm" href="/Financeiro/novoPedido" target="_blank" rel="noopener">${ic("add")} Novo pedido no Centro de Pagamentos</a></div>
               ${
                 pk.aberto
                   ? `<div class="dsr-pan"><input class="finance-input" type="search" data-ippkq value="${esc(pk.q)}" placeholder="Pesquisar: n.º do pedido, beneficiário, descrição…" autocomplete="off"><div class="dsr-pklist">${
                       pk.L.filter((x) => !(o.purchaseOrderIds || []).includes(x.id))
                         .map((x) => `<button type="button" class="dsr-pk" data-ippks="${esc(x.id)}"><b>${esc(x.number)}</b> · ${esc(fmtData(x.date))} · ${esc(x.beneficiario)} <span class="dsr-pkv">${fmt(x.total)}</span><span class="fx2-mut">${esc(x.descricao)}</span></button>`)
                         .join("") || '<div class="fx2-mut t3-small" style="padding:6px">Escreva para procurar.</div>'
                     }</div></div>`
                   : ""
               }`
            : ""
        }</section>
      <section class="dsr-sec"><h3 class="f0-h3">Registos Manuais <span class="fx2-mut t3-small" style="font-weight:400">(opcional — pagamentos feitos fora do Centro de Pagamentos e os documentos que os regularizam)</span></h3>
        ${(o.lines || []).length ? `<div class="imp-l imp-h"><span>Data</span><span>Tipo</span><span>Entidade</span><span>Descrição</span><span class="r">Valor</span><span>Doc. / Ref.</span><span>Pago por / Estado</span><span></span></div>${o.lines.map(linha).join("")}` : ""}
        ${ed ? `<div style="display:flex;gap:6px;margin-top:6px"><button type="button" class="finance-btn finance-btn--sm" data-ipadd="PAG">${ic("add")} Pagamento</button><button type="button" class="finance-btn finance-btn--sm" data-ipadd="DOC">${ic("add")} Documento</button></div>` : ""}
        ${o.id ? "" : '<p class="fx2-mut t3-small">Grave o processo para poder anexar documentos às linhas.</p>'}
        <datalist id="impCus">${S.custos.map((c) => `<option value="${esc(c)}">`).join("")}</datalist></section>
      <section class="dsr-sec"><div class="imp-tot">
        <span>Pago <b>${fmt(t.pag)}</b>${t.porPagar > 0.5 ? ` <span class="fx2-mut">(+ ${fmt(t.porPagar)} por pagar)</span>` : ""}</span>
        <span>Documentos válidos <b>${fmt(t.doc)}</b></span>
        ${t.nPend ? `<span class="f0-neg">Em falta / inválidos <b>${fmt(t.pendV)}</b> (${t.nPend})</span>` : ""}
        <span>Por regularizar <b class="${Math.abs(t.saldo) > 0.5 ? "f0-neg" : "fcal-in"}">${fmt(t.saldo)}</b>${t.saldo > 0.5 ? ' <span class="fx2-mut">pago a mais do que documentado</span>' : t.saldo < -0.5 ? ' <span class="fx2-mut">documentos acima do pago</span>' : ""}</span>
      </div>
      <label style="display:flex;flex-direction:column;gap:3px;margin-top:8px"><span class="t3-small">Observações</span><textarea class="finance-input" rows="2" data-ipk="notes"${dis}>${esc(o.notes || "")}</textarea></label></section>
      ${o.history?.length ? `<section class="dsr-sec"><h3 class="f0-h3">Histórico</h3><ul class="t3-small" style="margin:0;padding-left:18px">${o.history.slice().reverse().map((h) => `<li>${esc(fmtData(h.d))} — ${esc(h.por || "")}: ${esc(h.t || "")}</li>`).join("")}</ul></section>` : ""}
      <p class="dsr-err" data-iperr></p>
      <div class="dsr-foot">
        <button type="button" class="finance-btn" data-jlx>Fechar</button>
        ${ed ? '<button type="button" class="finance-btn finance-btn--primary" data-ipsave>Gravar</button>' : ""}
        ${ed && o.id ? '<button type="button" class="finance-btn" data-ipdel style="color:#b91c1c;margin-left:auto">Apagar processo</button>' : ""}
      </div>`;
    if (pk.aberto) setTimeout(() => painel.querySelector("[data-ippkq]")?.focus(), 20);
  };

  const procurarPedidos = async () => {
    try {
      pk.L = (await apiRequest(`/finance/importacoes/pedidos?q=${encodeURIComponent(pk.q)}`)).items || [];
    } catch {
      pk.L = [];
    }
    const lst = painel.querySelector(".dsr-pklist");
    if (lst) desenharP();
  };

  const gravar = async (btn) => {
    btn.disabled = true;
    try {
      const body = { ...o, purchaseOrderIds: (o.pedidos || []).map((x) => x.id) };
      const r = o.id ? await apiRequest(`/finance/importacoes/${o.id}`, { method: "PUT", body }) : await apiRequest("/finance/importacoes", { method: "POST", body });
      Object.assign(o, r);
      mudarTitulo(`DU ${o.du || "—"}${o.rf ? ` · RF ${o.rf}` : ""}`);
      toast("Processo gravado.", { type: "success" });
      await carregar();
      desenharP();
    } catch (e) {
      const el = painel.querySelector("[data-iperr]");
      if (el) el.textContent = e.data?.message || e.message || "Não foi possível gravar.";
    } finally {
      btn.disabled = false;
    }
  };

  abrirLateral({
    kicker: "Processo de importação",
    titulo: o.id ? `DU ${o.du || "—"}${o.rf ? ` · RF ${o.rf}` : ""}` : "Novo Processo",
    subtitulo: [o.supplierName, o.invoice, o.reason].filter(Boolean).join(" · ") || "Indique o DU ou o motivo; o resto pode ser completado depois.",
    corpo: "<div data-ipbody></div>",
    onRender: ({ panel, close, setTitulo }) => {
      painel = panel.querySelector("[data-ipbody]");
      fechar = close;
      mudarTitulo = setTitulo;
      desenharP();
      painel.addEventListener("change", async (e) => {
        const t = e.target;
        if (t.dataset.ipk) {
          o[t.dataset.ipk] = t.value;
          return;
        }
        if (t.dataset.ipl) {
          const [i, k] = t.dataset.ipl.split("|");
          o.lines[Number(i)][k] = t.value;
          if (["k", "valor", "est"].includes(k)) desenharP();
          return;
        }
        if (t.dataset.ipfile != null) {
          const f = t.files?.[0];
          if (!f || !o.id) return;
          const fd = new FormData();
          fd.append("file", f);
          try {
            o.lines[Number(t.dataset.ipfile)].anexo = await apiUpload(`/finance/importacoes/${o.id}/documento`, fd);
            toast("Documento anexado — grave o processo.", { type: "success" });
          } catch (er) {
            toast(er.message || "Não foi possível anexar.", { type: "error" });
          }
          desenharP();
        }
      });
      let tq = null;
      painel.addEventListener("input", (e) => {
        if (e.target.dataset.ippkq === undefined) return;
        pk.q = e.target.value;
        clearTimeout(tq);
        tq = setTimeout(procurarPedidos, 250);
      });
      painel.addEventListener("click", async (e) => {
        const t = e.target;
        let b;
        if (t.closest("[data-ippk]")) {
          pk.aberto = !pk.aberto;
          if (pk.aberto && !pk.L.length) await procurarPedidos();
          return desenharP();
        }
        if ((b = t.closest("[data-ippks]"))) {
          const x = pk.L.find((y) => y.id === b.dataset.ippks);
          if (x) o.pedidos = [...(o.pedidos || []), x];
          pk.aberto = false;
          toast("Pedido ligado — grave o processo.", { type: "success" });
          return desenharP();
        }
        if ((b = t.closest("[data-ipunlink]"))) {
          o.pedidos = (o.pedidos || []).filter((x) => x.id !== b.dataset.ipunlink);
          return desenharP();
        }
        if ((b = t.closest("[data-ipadd]"))) {
          o.lines = [...(o.lines || []), { data: hoje(), k: b.dataset.ipadd, ent: "", desc: "", valor: "", ref: "", pp: "DESP", est: "OK" }];
          return desenharP();
        }
        if ((b = t.closest("[data-iplrm]"))) {
          o.lines.splice(Number(b.dataset.iplrm), 1);
          return desenharP();
        }
        if ((b = t.closest("[data-ipsave]"))) return gravar(b);
        if (t.closest("[data-ipdel]")) {
          if (!window.confirm("Apagar este processo de importação? Os pedidos de pagamento ligados não são apagados.")) return;
          try {
            await apiRequest(`/finance/importacoes/${o.id}`, { method: "DELETE" });
            toast("Processo apagado.", { type: "success" });
            await carregar();
            fechar?.();
          } catch (er) {
            toast(er.message || "Não foi possível apagar.", { type: "error" });
          }
        }
      });
    },
  });
}

export async function render() {
  const acts = document.getElementById("financePageActions");
  if (acts && podeEditar()) {
    acts.innerHTML = `<button type="button" class="finance-btn finance-btn--primary" data-impnovo>${ic("add")} Novo Processo</button>`;
    acts.querySelector("[data-impnovo]").onclick = () => (S.L ? abrirProcesso(null) : toast(S.erro || "Ainda a carregar — tente daqui a um instante.", { type: "error" }));
  }
  const el = root();
  el.addEventListener("click", (e) => {
    const b = e.target.closest("[data-ime]");
    if (b) {
      S.e = b.dataset.ime.split("|")[1];
      return desenhar();
    }
    const op = e.target.closest("[data-impopen]");
    if (op) {
      const p = S.L.find((x) => x.id === op.dataset.impopen);
      if (p) abrirProcesso(p);
    }
  });
  let tq = null;
  el.addEventListener("input", (e) => {
    if (e.target.dataset.impq === undefined) return;
    S.q = e.target.value;
    clearTimeout(tq);
    const pos = e.target.selectionStart;
    tq = setTimeout(() => {
      desenhar();
      const n = root().querySelector("[data-impq]");
      n?.focus();
      n?.setSelectionRange(pos, pos);
    }, 200);
  });
  desenhar();
  await carregar();
}
