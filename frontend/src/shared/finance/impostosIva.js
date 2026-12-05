/**
 * G3 IVA e Retenções — o `V.fret` do protótipo.
 *
 * Apuramento indicativo, mês a mês (12 meses): IVA liquidado nas faturas
 * emitidas, IVA suportado nos pedidos de pagamento a fornecedores, retenções
 * na fonte feitas pela MBT (a entregar ao Estado) e sofridas (retidas pelos
 * clientes). Clicar num mês mostra as retenções feitas nesse mês.
 */

import { apiRequest } from "../../services/api.js";
import { esc, fmt, codigoNoCabecalho, vazio, erro, seg } from "./f2Ui.js";
import { monthLabel } from "./fluxosCore.js";
import { toast } from "../ui.js";
import { can } from "../permissions.js";

const root = () => document.getElementById("financeRoot");
const S = { d: null, erro: null, mes: "", emp: null, tab: "apur", cfg: null, T: null, q: "", so: "", dedMud: {}, regMud: {} };
const DED_L = { S: "Sim", N: "Não", C: "A confirmar" };

/** v736: IVA — Taxas e Regimes (registo único, só a parte fiscal altera). */
async function lerCfg() {
  try {
    S.cfg = await apiRequest("/finance/iva-cfg");
    S.T = S.cfg.taxas.map((t) => ({ ...t }));
    S.dedMud = {};
    S.regMud = {};
  } catch (e) {
    S.cfg = { erro: e.message };
  }
  desenhar();
}

async function gravarCfg(body, msg) {
  try {
    await apiRequest("/finance/iva-cfg", { method: "PUT", body });
    toast(msg, { type: "success" });
    await lerCfg();
  } catch (er) {
    toast(er.data?.message || er.message || "Não foi possível gravar.", { type: "error" });
  }
}

function secTaxas(ed) {
  return `<section class="fx2-blk"><p class="fx2-mut t3-small" style="margin:0 0 6px">A taxa de cada produto vem desta tabela. Uma taxa em uso não se apaga: desativa-se (deixa de aparecer para escolher, mas os produtos mantêm-na).</p>
    <div class="fx2-tw"><table class="fx2-t"><thead><tr><th>Descrição</th><th class="r" style="width:90px">%</th><th style="width:70px">Isento</th><th>Motivo de isenção (base legal)</th><th class="r" style="width:80px">Produtos</th><th style="width:90px">Estado</th><th style="width:110px"></th></tr></thead><tbody>${S.T.map(
      (t, i) => `<tr${t.ativo === false ? ' style="opacity:.55"' : ""}><td><input class="finance-input" data-ivt="${i}|desc" value="${esc(t.desc || "")}"${ed ? "" : " disabled"}></td>
        <td><input class="finance-input" type="number" step="any" data-ivt="${i}|pct" value="${t.isento ? 0 : esc(t.pct)}"${ed && !t.isento ? "" : " disabled"} style="text-align:right"></td>
        <td><input type="checkbox" data-ivt="${i}|isento"${t.isento ? " checked" : ""}${ed ? "" : " disabled"}></td>
        <td><input class="finance-input" data-ivt="${i}|motivo" value="${esc(t.motivo || "")}"${ed && t.isento ? "" : " disabled"}></td>
        <td class="r">${t.produtos || "—"}</td><td>${t.ativo === false ? '<span class="fcal-pill fcal-pill--slate">Inativa</span>' : '<span class="fcal-pill fcal-pill--good">Ativa</span>'}</td>
        <td>${ed ? `<button type="button" class="t2-mini" data-ivx="tog|${i}">${t.ativo === false ? "Ativar" : "Desativar"}</button>${!t.produtos ? ` <button type="button" class="t2-mini" data-ivx="del|${i}">Apagar</button>` : ""}` : ""}</td></tr>`
    ).join("")}</tbody></table></div>
    ${ed ? `<div style="display:flex;gap:8px;margin-top:8px"><button type="button" class="finance-btn finance-btn--sm" data-ivx="new">+ Nova Taxa</button><span style="margin-left:auto"></span><button type="button" class="finance-btn finance-btn--sm finance-btn--primary" data-ivx="savetx">Gravar Alterações</button></div>` : '<p class="fx2-mut t3-small">Só a Contabilidade ou o Administrador alteram as taxas.</p>'}</section>`;
}

function secRegimes(ed) {
  const R = S.cfg.regimes;
  return `<section class="fx2-blk"><p class="fx2-mut t3-small" style="margin:0 0 6px"><b>Regra:</b> o regime do fornecedor prevalece sobre o produto. Se o regime <b>não liquida IVA</b>,
    as linhas dos pedidos desse fornecedor ficam com IVA 0 %, seja qual for o produto (só as faturas de fornecedores do regime geral dão direito a dedução).</p>
    <div class="fx2-tw"><table class="fx2-t"><thead><tr><th>Regime de IVA</th><th style="width:240px">Liquida IVA nas faturas?</th><th class="r" style="width:110px">Fornecedores</th></tr></thead><tbody>${R.map((r) => {
      const v = S.regMud[r.nome] ?? r.liquida;
      return `<tr><td>${esc(r.nome)}</td><td>${ed ? `<select class="finance-input" data-ivreg="${esc(r.nome)}"><option value="1"${v ? " selected" : ""}>Sim — usa a taxa do produto</option><option value="0"${!v ? " selected" : ""}>Não — IVA 0 %</option></select>` : v ? "Sim" : "Não"}</td><td class="r">${r.fornecedores || "—"}</td></tr>`;
    }).join("")}<tr><td class="fx2-mut">Sem regime indicado</td><td class="fx2-mut t3-small">Usa a taxa do produto</td><td class="r">${S.cfg.semRegime || "—"}</td></tr></tbody></table></div>
    ${ed && Object.keys(S.regMud).length ? `<div style="margin-top:8px;text-align:right"><button type="button" class="finance-btn finance-btn--sm finance-btn--primary" data-ivx="savereg">Gravar Regimes</button></div>` : ""}</section>`;
}

function secDedutivel(ed) {
  const q = S.q.trim().toLowerCase();
  const val = (x) => S.dedMud[x.id] ?? x.ded;
  const pend = (x) => x.sugestao && val(x) !== x.sugestao;
  const L = S.cfg.subcategorias.filter((x) => (!q || `${x.cat} ${x.sub}`.toLowerCase().includes(q)) && (!S.so || (S.so === "sug" ? pend(x) : val(x) === S.so)));
  const nSug = S.cfg.subcategorias.filter(pend).length;
  return `<section class="fx2-blk"><p class="fx2-mut t3-small" style="margin:0 0 6px">O IVA dedutível decide-se aqui, uma vez por subcategoria de custo. <b>Não</b> = o IVA entra no custo (alojamento, alimentação, bebidas, receções, tabaco).
    <b>A confirmar</b> = tratado como não dedutível até a Contabilidade decidir.</p>
    <div class="fcal-filtros"><input type="search" class="finance-input" data-ivq placeholder="Procurar categoria ou subcategoria…" value="${esc(S.q)}" style="min-width:240px">
      <select class="finance-input" data-ivso>${[["", "Todas"], ["N", "Só não dedutíveis"], ["C", "Só a confirmar"], ["sug", `Sugestões por aplicar (${nSug})`]].map(([k, l]) => `<option value="${k}"${S.so === k ? " selected" : ""}>${l}</option>`).join("")}</select>
      ${ed && nSug ? `<button type="button" class="finance-btn finance-btn--sm" data-ivx="sug">Aplicar as ${nSug} sugestões</button>` : ""}
      ${ed && Object.keys(S.dedMud).length ? `<button type="button" class="finance-btn finance-btn--sm finance-btn--primary" data-ivx="saveded">Gravar (${Object.keys(S.dedMud).length})</button>` : ""}
      <span class="fx2-mut">${L.length} subcategoria(s)</span></div>
    <div class="fx2-tw" style="max-height:58vh;overflow:auto"><table class="fx2-t"><thead><tr><th>Categoria</th><th>Subcategoria</th><th>Sugestão</th><th style="width:170px">IVA Dedutível</th></tr></thead><tbody>${L.map(
      (x) => `<tr><td class="t3-small">${esc(x.cat)}</td><td>${esc(x.sub)}</td><td>${pend(x) ? '<span class="fcal-pill fcal-pill--warn">Não dedutível?</span>' : ""}</td>
        <td>${ed ? `<select class="finance-input" data-ivded="${x.id}">${["S", "N", "C"].map((k) => `<option value="${k}"${val(x) === k ? " selected" : ""}>${DED_L[k]}</option>`).join("")}</select>` : DED_L[val(x)]}</td></tr>`
    ).join("") || '<tr><td colspan="4" class="fx2-mut">Nada com estes filtros.</td></tr>'}</tbody></table></div></section>`;
}

function secRegisto() {
  if (!S.cfg) return vazio("A carregar…");
  if (S.cfg.erro) return erro(S.cfg.erro);
  const ed = can("financeiro", "edit");
  const corpo = S.tab === "tx" ? secTaxas(ed) : S.tab === "reg" ? secRegimes(ed) : secDedutivel(ed);
  const H = S.cfg.hist || [];
  return `${corpo}${H.length ? `<details class="fx2-blk t3-small"><summary><b>Histórico de alterações (${H.length})</b></summary><ul style="margin:4px 0 0 16px">${H.map((h) => `<li>${esc(String(h.d || "").slice(0, 16).replace("T", " "))} · ${esc(h.por || "")} — ${esc(h.t)}</li>`).join("")}</ul></details>` : ""}`;
}

/** v748: Dados da Empresa — o regime do IVA e a taxa que a empresa liquida nas faturas emitidas. */
function secEmpresa() {
  const e = S.emp;
  if (!e) return "";
  const ed = can("financeiro", "edit");
  return `<section class="fx2-blk"><h3>Dados da Empresa</h3>
    <div style="display:flex;gap:10px;align-items:end;flex-wrap:wrap">
      <label class="t3-small" style="display:flex;flex-direction:column;gap:2px">Regime do IVA
        <select class="finance-input" data-g3emp="regime"${ed ? "" : " disabled"}>${e.regimes.map((r) => `<option${e.regime === r ? " selected" : ""}>${esc(r)}</option>`).join("")}</select></label>
      <label class="t3-small" style="display:flex;flex-direction:column;gap:2px">IVA nas Faturas Emitidas
        <select class="finance-input" data-g3emp="iva"${ed ? "" : " disabled"}>${e.taxas.map((t) => `<option value="${t}"${Number(e.iva) === t ? " selected" : ""}>${t} %</option>`).join("")}</select></label>
      ${ed ? '<button type="button" class="finance-btn finance-btn--sm finance-btn--primary" data-g3empsave>Gravar Dados da Empresa</button>' : ""}
      <span class="fx2-mut t3-small">Nas faturas novas: <b>${fmt(e.faturas).replace(/,00$/, "")} %</b></span>
    </div>
    <p class="fx2-mut t3-small" style="margin:6px 0 0">É o IVA que a empresa liquida nas suas faturas (fora do Regime Geral não se liquida IVA). O cliente não define o IVA;
      define só se tem IVA cativo, seguro de construção ou garantia (na ficha do cliente).</p>
    ${e.hist?.length ? `<details class="t3-small" style="margin-top:6px"><summary>Histórico (${e.hist.length})</summary><ul style="margin:4px 0 0 16px">${e.hist.map((h) => `<li>${esc(String(h.d || "").slice(0, 10).split("-").reverse().join("/"))} · ${esc(h.por || "")} — ${esc(h.t)}</li>`).join("")}</ul></details>` : ""}
  </section>`;
}

function desenhar() {
  const el = root();
  if (S.erro) return (el.innerHTML = erro(S.erro));
  if (!S.d) return (el.innerHTML = vazio("A carregar…"));
  const abas = `<div style="margin:0 0 10px">${seg("g3tab", "tab", S.tab, [["apur", "Apuramento"], ["emp", "Dados da Empresa"], ["tx", "Taxas de IVA"], ["reg", "Regimes do Fornecedor"], ["sub", "IVA Dedutível por Subcategoria"]])}</div>`;
  if (S.tab === "emp") return (el.innerHTML = abas + (secEmpresa() || vazio("A carregar…")));
  if (S.tab !== "apur") {
    el.innerHTML = abas + secRegisto();
    if (!S.cfg) lerCfg();
    return;
  }
  const { meses, sel, retencoes } = S.d;
  el.innerHTML = `${abas}
    <p class="fx2-lead">Apuramento indicativo, mês a mês: IVA liquidado nas faturas emitidas, IVA suportado nos pedidos de pagamento a
      fornecedores, retenções na fonte feitas pela MBT (a entregar ao Estado) e sofridas (retidas pelos clientes). Valores em AOA.</p>
    <div class="cm-note is-warn g3-nota">Valores de apoio à preparação das declarações; a declaração oficial é feita no Portal do Contribuinte
      da AGT e deve ser validada pela contabilidade. O IVA suportado só é dedutível com fatura válida.</div>
    <section class="fx2-blk"><div class="fx2-tw"><table class="fx2-t">
      <thead><tr><th>Mês</th><th class="r">IVA liquidado</th><th class="r">IVA suportado</th><th class="r">IVA a entregar (estimativa)</th><th class="r">Retenções feitas (a entregar)</th><th class="r">Retenções sofridas</th></tr></thead>
      <tbody>${meses
        .map((m) => {
          const cred = m.aEntregar < 0;
          return `<tr class="fx2-k-row${m.k === sel ? " t4-on" : ""}" data-g3mes="${m.k}"><td><b>${esc(monthLabel(m.k))}</b></td>
            <td class="r">${fmt(m.liq)}</td><td class="r">${fmt(m.ded)}</td>
            <td class="r${cred ? " fcal-in" : ""}">${fmt(m.aEntregar)}${cred ? ' <small>(crédito)</small>' : ""}</td>
            <td class="r">${fmt(m.rfE)}</td><td class="r">${fmt(m.rfS)}</td></tr>`;
        })
        .join("")}</tbody></table></div></section>
    <section class="fx2-blk"><h3>Retenções feitas em ${esc(monthLabel(sel))}</h3>${
      retencoes.length
        ? `<div class="fx2-tw"><table class="fx2-t"><thead><tr><th>Pedido</th><th>Fornecedor</th><th>NIF</th><th class="r">Base</th><th class="r">Retenção</th></tr></thead><tbody>${retencoes
            .map(
              (r) => `<tr><td><a href="/Financeiro/centro-pagamentos"><b>${esc(r.numero)}</b></a></td><td>${esc(r.fornecedor)}</td><td class="fx2-mut">${esc(r.nif || "")}</td>
                <td class="r">${fmt(r.base)}</td><td class="r">${fmt(r.retencao)}</td></tr>`
            )
            .join("")}</tbody><tfoot><tr class="f0-tot"><td colspan="4">Total</td><td class="r">${fmt(retencoes.reduce((s, r) => s + r.retencao, 0))}</td></tr></tfoot></table></div>`
        : `<p class="fx2-mut">Sem retenções neste mês.</p>`
    }</section>`;
}

async function carregar() {
  try {
    S.d = await apiRequest(`/finance/taxes/vat${S.mes ? `?mes=${S.mes}` : ""}`);
    S.erro = null;
  } catch (e) {
    S.erro = e.message;
  }
  desenhar();
}

export async function render() {
  codigoNoCabecalho("G3");
  root().addEventListener("change", (e) => {
    const t = e.target;
    if (t.dataset.ivt) {
      const [i, k] = t.dataset.ivt.split("|");
      const x = S.T[+i];
      if (k === "isento") {
        x.isento = t.checked;
        if (x.isento) x.pct = 0;
      } else x[k] = t.value;
      return desenhar();
    }
    if (t.dataset.ivreg) {
      S.regMud[t.dataset.ivreg] = t.value === "1";
      return desenhar();
    }
    if (t.dataset.ivded) {
      S.dedMud[t.dataset.ivded] = t.value;
      return desenhar();
    }
    if (t.dataset.ivso !== undefined) {
      S.so = t.value;
      return desenhar();
    }
  });
  let tq = null;
  root().addEventListener("input", (e) => {
    if (e.target.dataset.ivq === undefined) return;
    S.q = e.target.value;
    clearTimeout(tq);
    tq = setTimeout(() => {
      desenhar();
      const n = root().querySelector("[data-ivq]");
      n?.focus();
      n?.setSelectionRange(S.q.length, S.q.length);
    }, 200);
  });
  apiRequest("/finance/iva-empresa")
    .then((e) => {
      S.emp = e;
      desenhar();
    })
    .catch(() => {});
  root().addEventListener("click", async (e) => {
    const tb = e.target.closest("[data-g3tab]");
    if (tb) {
      S.tab = tb.dataset.g3tab.split("|")[1];
      return desenhar();
    }
    const ix = e.target.closest("[data-ivx]");
    if (ix) {
      const [a, i] = ix.dataset.ivx.split("|");
      if (a === "new") S.T.push({ id: `t${Date.now().toString(36)}`, pct: "", desc: "", ativo: true });
      if (a === "tog") S.T[+i].ativo = S.T[+i].ativo === false;
      if (a === "del" && window.confirm(`Apagar a taxa «${S.T[+i].desc || `${S.T[+i].pct}%`}»?`)) S.T.splice(+i, 1);
      if (a === "savetx") return gravarCfg({ taxas: S.T.map(({ produtos, ...t }) => t) }, "Taxas de IVA gravadas.");
      if (a === "savereg") return gravarCfg({ regimes: S.regMud }, "Regimes gravados.");
      if (a === "saveded") return gravarCfg({ dedSub: S.dedMud }, "IVA dedutível gravado.");
      if (a === "sug") {
        const L = S.cfg.subcategorias.filter((x) => x.sugestao && (S.dedMud[x.id] ?? x.ded) !== x.sugestao);
        if (!window.confirm(`Marcar ${L.length} subcategoria(s) como «IVA não dedutível»?`)) return;
        L.forEach((x) => (S.dedMud[x.id] = x.sugestao));
      }
      return desenhar();
    }
    if (e.target.closest("[data-g3empsave]")) {
      const v = (k) => root().querySelector(`[data-g3emp="${k}"]`)?.value;
      try {
        await apiRequest("/finance/iva-empresa", { method: "PUT", body: { regime: v("regime"), iva: Number(v("iva")) } });
        S.emp = await apiRequest("/finance/iva-empresa");
        toast("Dados da Empresa gravados.", { type: "success" });
        desenhar();
      } catch (er) {
        toast(er.data?.message || er.message || "Não foi possível gravar.", { type: "error" });
      }
      return;
    }
    const r = e.target.closest("[data-g3mes]");
    if (!r) return;
    S.mes = r.dataset.g3mes;
    carregar();
  });
  desenhar();
  await carregar();
}
