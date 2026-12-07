/**
 * P3 Encontro de Contas — o `V.fenc` do protótipo (v682).
 *
 * Empresas que são ao mesmo tempo clientes e fornecedores da MBT (o terceiro
 * ligado ao cliente, ou com o mesmo nome). As faturas compensam-se dentro da
 * mesma empresa, sem passar pelo banco: um recebimento «Encontro de contas» nas
 * nossas faturas (ou o seguro CAR que eles reteram) e um pagamento sem conta
 * nos pedidos deles. Cada encontro tem número EC-AAAA-NNNN e um acordo para
 * assinar (impresso daqui, ou o acordo assinado anexado).
 */

import { apiRequest, apiUpload, getAssetUrl } from "../../services/api.js";
import "../fileViewer.js";
import { toast } from "../ui.js";
import { can } from "../permissions.js";
import { esc, fmt, fmtData, codigoNoCabecalho, kpis, vazio, erro } from "./f2Ui.js";
import { abrirPainel } from "../frota/painel.js";

const root = () => document.getElementById("financeRoot");
const S = { lista: null, det: null, sel: "", erro: null, q: "" };

const norm = (v) =>
  String(v ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();
const hojeKey = () => new Date().toISOString().slice(0, 10);

function desenharLista() {
  const L = S.lista || [];
  const q = norm(S.q).trim();
  const R = L.filter((e) => !q || norm([e.nome, e.cliente, e.nif].join(" ")).includes(q));
  return `
    <p class="fcal-nota" style="margin-top:0">
      Empresas que são ao mesmo tempo <b>clientes</b> e <b>fornecedores</b> da MBT. As faturas compensam-se dentro da mesma
      empresa, sem passar pelo banco. Uma empresa entra aqui quando, nos Terceiros, o fornecedor está ligado ao cliente (ou tem o mesmo nome).
    </p>
    <div class="fcal-filtros">
      <input type="search" class="fcal-q" data-encq placeholder="Pesquisar empresa ou NIF…" value="${esc(S.q)}">
      <span class="fx2-ajuda">${R.length} de ${L.length}</span>
    </div>
    ${
      R.length
        ? `<div class="fx2-tw"><table class="fx2-t">
      <thead><tr><th>Empresa</th><th>NIF</th><th class="r">Cliente — Deve-nos</th><th class="r">Seguro Retido Disponível</th><th class="r">Fornecedor — Devemos</th><th class="r">Saldo Líquido</th><th class="r">Encontros</th></tr></thead>
      <tbody>${R.map(
        (e) => `<tr data-enco="${esc(e.k)}" class="enc-row">
          <td><b>${esc(e.nome)}</b>${e.cliente && e.cliente !== e.nome ? `<div class="fx2-mut">cliente: ${esc(e.cliente)}</div>` : ""}</td>
          <td>${esc(e.nif || "—")}</td>
          <td class="r">${fmt(e.dc)}</td>
          <td class="r">${e.sg > 0.5 ? fmt(e.sg) : "—"}</td>
          <td class="r">${fmt(e.df)}</td>
          <td class="r"><b class="${e.saldo >= 0 ? "pl-pos" : "pl-neg"}">${fmt(e.saldo)}</b></td>
          <td class="r">${e.n || "—"}</td>
        </tr>`
      ).join("")}</tbody></table></div>`
        : vazio(L.length ? "Nada a mostrar com esta pesquisa." : "Ainda não há empresas que sejam ao mesmo tempo cliente e fornecedor com documentos em aberto.")
    }`;
}

function desenharDetalhe() {
  const e = S.det;
  const edita = can("financeiro", "approve");
  const actions = document.getElementById("financePageActions");
  if (actions) {
    actions.innerHTML = `<button type="button" class="finance-btn finance-btn--ghost" data-encb>← Encontro de Contas</button>${
      edita ? `<button type="button" class="finance-btn finance-btn--primary" data-encnew>⇄ Novo Encontro de Contas</button>` : ""
    }`;
  }
  const abertas = e.nossas.filter((i) => i.falta > 0.5).length;
  return `
    <h2 class="enc-tit">${esc(e.nome)} ${e.nif ? `<span class="fx2-mut">· NIF ${esc(e.nif)}</span>` : ""}</h2>
    ${kpis([
      { tom: "neu", titulo: "Como Cliente — Deve-nos", valor: fmt(e.dc), nota: `${abertas} fatura(s) em aberto` },
      { tom: "warn", titulo: "Seguro Retido Disponível", valor: fmt(e.sg), nota: "retido nas nossas faturas" },
      { tom: "neu", titulo: "Como Fornecedor — Devemos", valor: fmt(e.df), nota: `${e.deles.length} pedido(s) em aberto` },
      { tom: e.saldo >= 0 ? "good" : "bad", titulo: "Saldo Líquido", valor: fmt(e.saldo), nota: e.saldo >= 0 ? "a nosso favor" : "a favor deles" },
    ])}
    <div class="enc-2">
      <section class="finance-card enc-sec"><h3>As Nossas Faturas (Cliente)</h3>
        ${
          e.nossas.length
            ? `<div class="fx2-tw"><table class="fx2-t enc-t"><thead><tr><th>Fatura</th><th>Data</th><th class="r">Líquido</th><th class="r">Seguro Retido</th><th class="r">Em Falta</th></tr></thead><tbody>${e.nossas
                .map(
                  (i) => `<tr><td><a href="/Financeiro/faturacao/registar">${esc(i.ref)}</a> <span class="fx2-mut">${esc(i.obra)}</span></td><td>${fmtData(i.data)}</td><td class="r">${fmt(i.liquido)}</td><td class="r">${
                    i.seguro > 0.5 ? `${fmt(i.seguroDisp)}${i.seguroDisp < i.seguro - 0.5 ? ` <span class="fx2-mut" title="já usado em encontros">/ ${fmt(i.seguro)}</span>` : ""}` : "—"
                  }</td><td class="r"><b>${fmt(i.falta)}</b></td></tr>`
                )
                .join("")}</tbody></table></div>`
            : vazio("Sem faturas em aberto.")
        }
      </section>
      <section class="finance-card enc-sec"><h3>Os Pedidos Deles (Fornecedor)</h3>
        ${
          e.deles.length
            ? `<div class="fx2-tw"><table class="fx2-t enc-t"><thead><tr><th>Pedido</th><th>Descrição</th><th>Data</th><th class="r">Total</th><th class="r">Em Falta</th></tr></thead><tbody>${e.deles
                .map(
                  (o) => `<tr><td><a href="/Financeiro/centro-pagamentos"><b>${esc(o.num)}</b></a></td><td class="enc-cut" title="${esc(o.desc)}">${esc(o.desc)}</td><td>${fmtData(o.data)}</td><td class="r">${fmt(o.total)}</td><td class="r"><b>${fmt(o.falta)}</b></td></tr>`
                )
                .join("")}</tbody></table></div>`
            : vazio("Sem pedidos de pagamento em aberto (aprovados ou em pagamento).")
        }
      </section>
    </div>
    <section class="finance-card enc-sec"><h3>Encontros de Contas Feitos</h3>
      ${
        e.encontros.length
          ? `<div class="fx2-tw"><table class="fx2-t enc-t"><thead><tr><th>N.º</th><th>Data</th><th>Compensado (Nosso)</th><th>Compensado (Deles)</th><th class="r">Valor</th><th>Por</th><th></th></tr></thead><tbody>${e.encontros
              .map(
                (c) => `<tr><td><b>${esc(c.num)}</b></td><td>${fmtData(c.data)}</td>
                  <td>${c.L.map((l) => esc(`${l.tipo === "SEG" ? "Seguro retido " : ""}${l.ref} · ${fmt(l.valor)}`)).join("<br>")}</td>
                  <td>${c.R.map((l) => esc(`${l.num} · ${fmt(l.valor)}`)).join("<br>")}</td>
                  <td class="r"><b>${fmt(c.valor)}</b></td><td class="fx2-mut">${esc(c.por || "")}</td>
                  <td class="enc-acts">${c.acordo?.url ? `<a href="${esc(getAssetUrl(c.acordo.url))}" target="_blank" rel="noopener" data-file-view data-file-name="${esc(c.acordo.nome || c.acordo.fileName || "")}" data-file-category="Acordo de encontro de contas">Acordo</a> · ` : ""}<a href="#" data-encprint="${esc(c.num)}">Imprimir</a></td></tr>`
              )
              .join("")}</tbody></table></div>`
          : vazio("Ainda não há encontros de contas com esta empresa.")
      }
    </section>
    <p class="fcal-nota">Um encontro de contas não passa pelo banco: fica um recebimento «Encontro de contas» nas nossas faturas e um pagamento
      sem conta nos pedidos deles (com o acordo como comprovativo). O seguro CAR retido usa-se primeiro e não altera o em falta da nossa fatura.
      Só kwanzas.</p>`;
}

function desenhar() {
  const el = root();
  if (S.erro) return (el.innerHTML = erro(S.erro));
  if (S.sel) {
    if (!S.det) return (el.innerHTML = vazio("A carregar…"));
    el.innerHTML = desenharDetalhe();
    return;
  }
  const actions = document.getElementById("financePageActions");
  if (actions) actions.innerHTML = "";
  if (!S.lista) return (el.innerHTML = vazio("A carregar…"));
  el.innerHTML = desenharLista();
}

/** Acordo para assinar, numa janela de impressão. */
function imprimir(c) {
  const e = S.det;
  const w = window.open("", "_blank");
  if (!w) return toast("O navegador bloqueou a janela de impressão.", { type: "error" });
  const linhas = (L, f) => L.map((l) => `<tr><td>${esc(f(l))}</td><td class="r">${fmt(l.valor)}</td></tr>`).join("");
  w.document.write(`<!doctype html><html lang="pt"><head><meta charset="utf-8"><title>${esc(c.num)}</title><style>
    body{font:12px/1.45 Inter, sans-serif;margin:32px;color:#111}h1{font-size:17px;margin:0}table{width:100%;border-collapse:collapse;margin:10px 0 18px}
    th,td{border-bottom:1px solid #ddd;padding:6px 4px;text-align:left}th{background:#1f7a4d;color:#fff}.r{text-align:right}
    .ass{display:flex;justify-content:space-between;margin-top:70px}.ass div{width:40%;border-top:1px solid #111;text-align:center;padding-top:6px}
    .top{display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:18px}small{color:#666}</style></head><body>
    <div class="top"><div><h1>ENCONTRO DE CONTAS</h1><div>Entre MBT Energia e ${esc(c.ent)}${c.nif ? ` (NIF ${esc(c.nif)})` : ""}</div><div>Data: ${fmtData(c.data)}</div></div><h1>${esc(c.num)}</h1></div>
    <table><thead><tr><th>A favor da MBT Energia (faturas emitidas a ${esc(e.cliente || c.ent)})</th><th class="r">Valor compensado</th></tr></thead><tbody>${linhas(c.L, (l) => `${l.tipo === "SEG" ? "Seguro retido na fatura " : "Fatura "}${l.ref}`)}</tbody></table>
    <table><thead><tr><th>A favor de ${esc(c.ent)} (faturas de fornecedor)</th><th class="r">Valor compensado</th></tr></thead><tbody>${linhas(c.R, (l) => l.num)}</tbody></table>
    <p><b>Valor total compensado: ${fmt(c.valor)} Kz</b></p>
    <p>As partes acordam compensar entre si os valores acima, que ficam liquidados nesta data, sem movimento bancário.${c.obs ? ` Obs.: ${esc(c.obs)}` : ""}</p>
    <div class="ass"><div>Pela MBT Energia</div><div>Por ${esc(c.ent)}</div></div>
    <p><small>Registado por ${esc(c.por || "")} em ${fmtData(String(c.em || "").slice(0, 10))}</small></p>
    <script>window.onload=()=>window.print()<\/script></body></html>`);
  w.document.close();
}

function novoEncontro() {
  const e = S.det;
  const Ls = [];
  e.nossas.forEach((i) => {
    if (i.seguroDisp > 0.5) Ls.push({ key: `SEG|${i.id}`, tipo: "SEG", id: i.id, lbl: `Seguro retido na ${i.ref}`, d: i.data, v: i.seguroDisp });
    if (i.falta > 0.5) Ls.push({ key: `FT|${i.id}`, tipo: "FT", id: i.id, lbl: `Fatura ${i.ref} (em falta)`, d: i.data, v: i.falta });
  });
  const Rs = e.deles.map((o) => ({ key: o.id, id: o.id, lbl: `${o.num} · ${o.desc || ""}`, d: o.data, v: o.falta }));
  const row = (lado, l) =>
    `<label class="enc-ck"><input type="checkbox" data-encck="${lado}" value="${esc(l.key)}"><span class="enc-cut" title="${esc(l.lbl)}">${esc(l.lbl)}</span><small>${fmtData(l.d)}</small><b>${fmt(l.v)}</b></label>`;
  let auto = true;
  abrirPainel({
    title: "Encontro de Contas",
    subtitle: `${e.nome} · cliente e fornecedor`,
    width: 820,
    primaryLabel: "⇄ Registar Encontro de Contas",
    contentHtml: `
      <p class="fcal-nota" style="margin-top:0">Marque o que fica compensado de cada lado. O valor é o menor dos dois (pode compensar menos).
        Não passa pelo banco: fica um pagamento «por encontro de contas» nos pedidos deles e um recebimento «Encontro de contas» nas nossas faturas.</p>
      <div class="enc-2">
        <section><h3>A Nosso Favor <span class="fx2-mut" data-encsum="L">· 0,00</span></h3>${Ls.map((l) => row("L", l)).join("") || '<p class="fx2-mut">Nada em aberto.</p>'}</section>
        <section><h3>A Favor Deles <span class="fx2-mut" data-encsum="R">· 0,00</span></h3>${Rs.map((r) => row("R", r)).join("") || '<p class="fx2-mut">Registe primeiro a fatura deles num pedido de pagamento.</p>'}</section>
      </div>
      <div class="enc-form">
        <label><span>Valor a compensar <small data-encmx>(máx. 0,00)</small></span><input class="finance-input" type="number" step="0.01" min="0" data-encv></label>
        <label><span>Data</span><input class="finance-input" type="date" data-encd value="${hojeKey()}" max="${hojeKey()}"></label>
        <label class="enc-w2"><span>Observações</span><input class="finance-input" data-enco2 maxlength="500" placeholder="ex.: seguro CAR do auto n.º 2"></label>
        <label class="enc-w2"><span>Acordo assinado (opcional — senão imprima o acordo depois de registar)</span><input class="finance-input" type="file" data-encf accept="application/pdf,image/jpeg,image/png,image/webp"></label>
      </div>
      <div class="enc-err" data-encerr></div>`,
    onRender: ({ panel }) => {
      const soma = (lado, lista) => [...panel.querySelectorAll(`[data-encck="${lado}"]:checked`)].reduce((s, c) => s + (lista.find((x) => x.key === c.value)?.v || 0), 0);
      const atualizar = () => {
        const sL = soma("L", Ls);
        const sR = soma("R", Rs);
        const mx = Math.round(Math.min(sL, sR) * 100) / 100;
        panel.querySelector('[data-encsum="L"]').textContent = `· ${fmt(sL)}`;
        panel.querySelector('[data-encsum="R"]').textContent = `· ${fmt(sR)}`;
        panel.querySelector("[data-encmx]").textContent = `(máx. ${fmt(mx)})`;
        if (auto) panel.querySelector("[data-encv]").value = mx ? String(mx) : "";
      };
      panel.addEventListener("change", (ev) => {
        if (ev.target.dataset.encck) {
          auto = true;
          atualizar();
        }
      });
      panel.querySelector("[data-encv]").addEventListener("input", () => (auto = false));
    },
    onPrimary: async ({ panel, close }) => {
      const err = panel.querySelector("[data-encerr]");
      const marc = (lado) => [...panel.querySelectorAll(`[data-encck="${lado}"]:checked`)].map((c) => c.value);
      const L = marc("L").map((k) => {
        const [tipo, id] = k.split("|");
        return { tipo, id };
      });
      const R = marc("R");
      const valor = Number(panel.querySelector("[data-encv]").value);
      const data = panel.querySelector("[data-encd]").value;
      if (!L.length || !R.length) return (err.textContent = "Marque pelo menos um documento de cada lado.");
      if (!(valor > 0)) return (err.textContent = "Indique o valor a compensar.");
      if (!data) return (err.textContent = "Indique a data.");
      const fd = new FormData();
      fd.append("dados", JSON.stringify({ supplierId: e.k, data, valor, obs: panel.querySelector("[data-enco2]").value || null, L, R }));
      const f = panel.querySelector("[data-encf]").files?.[0];
      if (f) fd.append("acordo", f);
      try {
        const r = await apiUpload("/finance/offsets", fd);
        close();
        toast(`Encontro de contas ${r.num} registado (${fmt(r.encontro?.valor)}).`, { type: "success" });
        S.det = r.detalhe;
        desenhar();
        if (!f && r.encontro) imprimir(r.encontro);
      } catch (ex) {
        err.textContent = ex.message || "Não foi possível registar.";
      }
    },
  });
}

async function abrir(k) {
  S.sel = k;
  S.det = null;
  desenhar();
  try {
    S.det = await apiRequest(`/finance/offsets/${encodeURIComponent(k)}`);
    S.erro = null;
  } catch (e) {
    S.erro = e.message;
  }
  const url = new URL(window.location.href);
  url.searchParams.set("empresa", k);
  history.replaceState(null, "", url);
  desenhar();
}

function voltar() {
  S.sel = "";
  S.det = null;
  S.erro = null;
  const url = new URL(window.location.href);
  url.searchParams.delete("empresa");
  history.replaceState(null, "", url);
  carregar();
}

export async function render() {
  codigoNoCabecalho("P3");
  const el = root();
  document.addEventListener("click", (ev) => {
    if (ev.target.closest?.("[data-encb]")) return voltar();
    if (ev.target.closest?.("[data-encnew]") && S.det) return novoEncontro();
  });
  el.addEventListener("click", (ev) => {
    const o = ev.target.closest("[data-enco]");
    if (o) return abrir(o.dataset.enco);
    const p = ev.target.closest("[data-encprint]");
    if (p) {
      ev.preventDefault();
      const c = S.det?.encontros.find((x) => x.num === p.dataset.encprint);
      if (c) imprimir(c);
    }
  });
  el.addEventListener("input", (ev) => {
    if (ev.target.dataset.encq === undefined) return;
    S.q = ev.target.value;
    const pos = ev.target.selectionStart;
    desenhar();
    const n = root().querySelector("[data-encq]");
    if (n) {
      n.focus();
      n.setSelectionRange(pos, pos);
    }
  });
  const k = new URLSearchParams(window.location.search).get("empresa");
  if (k) return abrir(k);
  desenhar();
  await carregar();
}

async function carregar() {
  try {
    S.lista = (await apiRequest("/finance/offsets")).items || [];
    S.erro = null;
  } catch (e) {
    S.erro = e.message;
  }
  desenhar();
}
