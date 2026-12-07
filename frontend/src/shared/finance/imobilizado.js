/**
 * S4 / RG7 Imobilizado (protótipo v451 `V.rimob`, `FXDRAW.imob`, `FXDRAW.imcfg`).
 *
 * Bens da MBT que duram mais de um ano e valem pelo menos o valor mínimo (viaturas,
 * máquinas, equipamentos, software…). A compra não é custo do mês: o custo entra todos
 * os meses pela amortização, no centro de custo onde o bem está afeto.
 *  - Mapa de Amortizações do ano, por classe (imprimir / PDF);
 *  - lista com Todos / Corpóreo / Incorpóreo, estado e pesquisa;
 *  - ficha do bem (janela lateral): identificação, afetação, fornecedor, saída (venda
 *    com mais/menos-valia ou abate), melhorias e adições, amortização e plano por ano;
 *  - «Classes e regras»: classes, vidas úteis e valor mínimo para imobilizar.
 * Servidor: `/finance/imobilizado`.
 */

import { apiRequest } from "../../services/api.js";
import { toast } from "../ui.js";
import { can } from "../permissions.js";
import { esc, fmt, fmtData, vazio, erro, seg } from "./f2Ui.js";
import { abrirLateral } from "./janelaLateral.js";

const root = () => document.getElementById("financeRoot");
const ic = (n) => `<span class="material-symbols-outlined fx-ic" aria-hidden="true">${n}</span>`;
const norm = (v) =>
  String(v || "")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase();
const hoje = () => new Date().toISOString().slice(0, 10);
const EST = { EM_USO: ["Em uso", "good"], VENDIDO: ["Vendido", "slate"], ABATIDO: ["Abatido", "slate"] };
const AFETO = [
  ["SEDE", "Sede (CC-SEDE)"],
  ["FROTA", "Frota (CC-FROTA)"],
  ["OBRA", "Uma obra"],
];
const S = { L: null, cfg: null, mapa: null, ano: hoje().slice(0, 4), g: "", e: "EM_USO", q: "", erro: null, obras: null, viaturas: null };
const podeEditar = () => can("financeiro", "edit");

async function carregar() {
  try {
    const [r, m] = await Promise.all([apiRequest("/finance/imobilizado"), apiRequest(`/finance/imobilizado/mapa?ano=${S.ano}`)]);
    S.L = r.items || [];
    S.cfg = r.cfg;
    S.mapa = m;
    S.erro = null;
  } catch (e) {
    S.erro = e.data?.message || e.message;
  }
  desenhar();
}

async function carregarMapa() {
  try {
    S.mapa = await apiRequest(`/finance/imobilizado/mapa?ano=${S.ano}`);
  } catch (e) {
    toast(e.message || "Não foi possível ler o mapa.", { type: "error" });
  }
  desenhar();
}

function htmlMapa() {
  const M = S.mapa;
  const anos = Array.from({ length: 5 }, (_, i) => String(Number(hoje().slice(0, 4)) - i));
  return `<section class="fx2-blk" id="imMapaBlk">
    <h3 class="f0-h3" style="display:flex;gap:10px;align-items:center;flex-wrap:wrap">Mapa de Amortizações
      <select class="finance-input" data-imano style="width:auto">${anos.map((y) => `<option${y === S.ano ? " selected" : ""}>${y}</option>`).join("")}</select>
      <button type="button" class="finance-btn finance-btn--sm" data-imprint>${ic("print")} Imprimir / PDF</button></h3>
    <div class="fx2-tw"><table class="fx2-t" id="imMapa"><thead><tr><th>Classe</th><th class="r">Valor de aquisição</th><th class="r">Amortização ${esc(S.ano)}</th><th class="r">Amortizações acumuladas</th><th class="r">Valor líquido</th></tr></thead>
      <tbody>${
        M?.linhas?.length
          ? M.linhas.map((g) => `<tr><td><b>${esc(g.classe)}</b></td><td class="r">${fmt(g.valor)}</td><td class="r"><b>${fmt(g.ano)}</b></td><td class="r">${fmt(g.acum)}</td><td class="r">${fmt(g.vlc)}</td></tr>`).join("")
          : '<tr><td colspan="5" class="fx2-mut">Sem bens com amortização neste ano.</td></tr>'
      }</tbody>
      <tfoot><tr class="f0-tot"><td>Total</td><td class="r">${fmt(M?.total?.valor)}</td><td class="r">${fmt(M?.total?.ano)}</td><td class="r">${fmt(M?.total?.acum)}</td><td class="r">${fmt(M?.total?.vlc)}</td></tr></tfoot></table></div>
    <p class="fcal-nota">A amortização do mês é custo no centro de custo do bem (Sede, Frota ou obra).</p></section>`;
}

function desenhar() {
  const el = root();
  if (S.erro) return (el.innerHTML = erro(S.erro));
  if (!S.L) return (el.innerHTML = vazio("A carregar…"));
  const q = norm(S.q).trim();
  const L = S.L.filter(
    (b) =>
      (!S.g || b.assetGroup === S.g) &&
      (!S.e || b.status === S.e) &&
      (!q || norm([b.code, b.description, b.assetClass, b.supplierName, b.serial, b.invoiceNumber, b.project?.code].join(" ")).includes(q))
  );
  const n = (g) => S.L.filter((b) => !g || b.assetGroup === g).length;
  el.innerHTML = `
    <p class="fcal-nota" style="margin-top:0">Bens da MBT que duram mais de um ano e valem pelo menos <b>${fmt(S.cfg?.minimo)} Kz</b>: viaturas, máquinas, equipamentos, software… A compra não é custo do mês: o custo entra todos os meses pela amortização, no centro de custo onde o bem está afeto.</p>
    ${htmlMapa()}
    <div class="fcal-filtros">
      ${seg("img", "g", S.g, [["", `Todos (${n("")})`], ["C", `Corpóreo (${n("C")})`], ["I", `Incorpóreo (${n("I")})`]])}
      <select class="finance-input" data-imf="e"><option value="">Todos os estados</option>${Object.entries(EST).map(([k, [l]]) => `<option value="${k}"${S.e === k ? " selected" : ""}>${l}</option>`).join("")}</select>
      <input type="search" class="finance-input" data-imq placeholder="Pesquisar código, designação, classe, fornecedor…" value="${esc(S.q)}" style="min-width:260px">
      <span class="fx2-mut">${L.length} de ${S.L.length}</span>
    </div>
    ${
      L.length
        ? `<div class="fx2-tw"><table class="fx2-t"><thead><tr><th>Código</th><th>Designação</th><th>Classe</th><th>Afeto a</th><th>Aquisição</th><th class="r">Valor</th><th class="r">Amort. mensal</th><th class="r">Acumuladas</th><th class="r">Valor líquido</th><th>Estado</th></tr></thead>
          <tbody>${L.map(
            (b) => `<tr class="fx2-k-row" data-imopen="${esc(b.id)}" style="cursor:pointer" title="Abrir a ficha">
              <td class="fx2-mut">${esc(b.code)}</td><td><b>${esc(b.description)}</b>${b.serial ? `<div class="fx2-mut t3-small">${esc(b.serial)}</div>` : ""}</td>
              <td class="fx2-mut">${esc(b.assetClass)}</td><td class="fx2-mut">${esc(b.centroCusto)}</td><td>${fmtData(b.acquisitionDate)}</td>
              <td class="r">${fmt(b.amortizacao.valor)}</td><td class="r">${fmt(b.amortizacao.mensal)}</td><td class="r">${fmt(b.amortizacao.acum)}</td><td class="r"><b>${fmt(b.amortizacao.vlc)}</b></td>
              <td><span class="fcal-pill fcal-pill--${EST[b.status]?.[1] || "slate"}">${esc(EST[b.status]?.[0] || b.status)}</span></td></tr>`
          ).join("")}</tbody></table></div>`
        : vazio(S.L.length ? "Nada com estes filtros." : "Ainda não há bens no imobilizado. Crie o primeiro em «+ Novo bem».")
    }`;
}

async function apoio() {
  if (!S.obras) S.obras = await apiRequest("/finance/options/projects").then((r) => r.items || []).catch(() => []);
  if (!S.viaturas) S.viaturas = await apiRequest("/fleet/bootstrap").then((r) => r.viaturas || []).catch(() => []);
}

// ─── Ficha do bem ─────────────────────────────────────────────────────────────
async function abrirBem(b0) {
  await apoio();
  const cfg = S.cfg;
  const o = b0
    ? JSON.parse(JSON.stringify(b0))
    : { description: "", assetClass: "", acquisitionDate: hoje(), inServiceDate: "", value: "", usefulLifeYears: "", allocation: "SEDE", status: "EM_USO", additions: [], history: [] };
  let det = b0 ? await apiRequest(`/finance/imobilizado/${b0.id}`).catch(() => null) : null;
  const ad = { d: hoje(), desc: "", valor: "" };
  const ed = podeEditar();
  const dis = ed ? "" : " disabled";
  let painel = null;
  let fechar = null;

  const campo = (k, l, t = "text", extra = "") => `<label><span>${l}</span><input class="finance-input" type="${t}"${t === "number" ? ' step="any" min="0"' : ""} data-imk="${k}" value="${esc(o[k] ?? "")}"${dis}${extra}></label>`;
  const desenharF = () => {
    const cl = cfg.classes.find((k) => k.nome === o.assetClass);
    const A = det?.amortizacao;
    const sd = det?.saida;
    painel.innerHTML = `
      <section class="dsr-sec"><h3 class="f0-h3">Identificação</h3><div class="dsr-g">
        <label class="dsr-w2"><span>Designação do bem *</span><input class="finance-input" data-imk="description" value="${esc(o.description || "")}" placeholder="ex.: TOYOTA HILUX LD-12-34-AB · GERADOR 100 KVA"${dis}></label>
        <label><span>Classe *</span><select class="finance-input" data-imk="assetClass"${dis}><option value="">— escolher —</option>${["C", "I"]
          .map((g) => `<optgroup label="${g === "C" ? "Imobilizado corpóreo" : "Imobilizado incorpóreo"}">${cfg.classes.filter((k) => k.g === g).map((k) => `<option value="${esc(k.nome)}"${k.nome === o.assetClass ? " selected" : ""}>${esc(k.nome)} · ${k.anos} anos</option>`).join("")}</optgroup>`)
          .join("")}</select></label>
        ${campo("acquisitionDate", "Data de aquisição *", "date")}
        ${campo("inServiceDate", "Entrada em funcionamento (vazio = aquisição)", "date")}
        ${campo("value", "Valor de aquisição s/ IVA (Kz) *", "number")}
        <label><span>Vida útil (anos)${cl ? ` · sugerido ${cl.anos}` : ""}</span><input class="finance-input" type="number" step="any" min="0" data-imk="usefulLifeYears" value="${esc(o.usefulLifeYears || "")}" placeholder="${cl ? cl.anos : ""}"${dis}></label>
        <label><span>Afeto a</span><select class="finance-input" data-imk="allocation"${dis}>${AFETO.map(([k, l]) => `<option value="${k}"${o.allocation === k ? " selected" : ""}>${l}</option>`).join("")}</select></label>
        ${o.allocation === "OBRA" ? `<label><span>Obra *</span><select class="finance-input" data-imk="projectId"${dis}><option value="">— selecionar obra —</option>${S.obras.map((p) => `<option value="${esc(p.id)}"${o.projectId === p.id ? " selected" : ""}>${esc([p.referencia || p.code, p.name].filter(Boolean).join(" · "))}</option>`).join("")}</select></label>` : ""}
        <label><span>Viatura / máquina da frota</span><select class="finance-input" data-imk="vehicleId"${dis}><option value="">— não é da frota —</option>${S.viaturas.map((v) => `<option value="${esc(v.id)}"${o.vehicleId === v.id ? " selected" : ""}>${esc([v.plate, v.brand, v.model].filter(Boolean).join(" · "))}</option>`).join("")}</select></label>
        ${campo("supplierName", "Fornecedor")}${campo("invoiceNumber", "N.º da fatura")}
        ${campo("serial", "N.º de série / matrícula")}${campo("location", "Localização")}${campo("responsible", "Responsável")}
        <label><span>Estado</span><select class="finance-input" data-imk="status"${dis}>${Object.entries(EST).map(([k, [l]]) => `<option value="${k}"${o.status === k ? " selected" : ""}>${l}</option>`).join("")}</select></label>
        <label class="dsr-w2"><span>Observações</span><input class="finance-input" data-imk="notes" value="${esc(o.notes || "")}"${dis}></label>
      </div></section>
      ${
        o.status !== "EM_USO"
          ? `<section class="dsr-sec"><h3 class="f0-h3">Saída do bem</h3><div class="dsr-g">
              ${campo("exitDate", `Data de ${o.status === "VENDIDO" ? "venda" : "abate"} *`, "date")}
              ${o.status === "VENDIDO" ? campo("saleValue", "Valor de venda (s/ IVA)", "number") : ""}
              ${campo("exitReason", "Motivo / comprador")}</div>
              ${sd ? `<p class="t3-small" style="margin:6px 0 0">Valor líquido à data da saída: <b>${fmt(sd.vlc)}</b> · ${sd.tipo === "venda" ? `${sd.resultado >= 0 ? "Mais-valia" : "Menos-valia"}: <b class="${sd.resultado >= 0 ? "fcal-in" : "f0-neg"}">${fmt(Math.abs(sd.resultado))}</b>` : `Abate: o valor líquido (${fmt(sd.vlc)}) é perda (custo) no mês do abate.`}</p>` : '<p class="fx2-mut t3-small">Grave para ver a mais/menos-valia.</p>'}</section>`
          : ""
      }
      <section class="dsr-sec"><h3 class="f0-h3">Melhorias e adições</h3>
        <p class="fx2-mut t3-small" style="margin:0 0 6px">Peças ou trabalhos que aumentam a vida útil, a capacidade ou o valor do bem. Somam-se ao valor e são amortizados no tempo de vida que resta.</p>
        ${
          (o.additions || []).length
            ? `<div class="fx2-tw"><table class="fx2-t"><thead><tr><th>Data</th><th>Descrição</th><th class="r">Valor s/ IVA</th><th></th></tr></thead><tbody>${o.additions.map((x, i) => `<tr><td>${fmtData(x.d)}</td><td>${esc(x.desc || "")}</td><td class="r">${fmt(x.valor)}</td><td>${ed ? `<button type="button" class="t2-mini" data-imadrm="${i}" title="Retirar">${ic("close")}</button>` : ""}</td></tr>`).join("")}</tbody></table></div>`
            : '<p class="fx2-mut t3-small">Sem melhorias registadas.</p>'
        }
        ${ed ? `<div class="dsr-g" style="align-items:end;margin-top:6px"><label><span>Data</span><input class="finance-input" type="date" data-imad="d" value="${esc(ad.d)}"></label><label><span>Descrição da melhoria</span><input class="finance-input" data-imad="desc" value="${esc(ad.desc)}"></label><label><span>Valor s/ IVA</span><input class="finance-input" type="number" step="any" min="0" data-imad="valor" value="${esc(ad.valor)}"></label><div><button type="button" class="finance-btn finance-btn--sm" data-imadadd>${ic("add")} Adicionar melhoria</button></div></div>` : ""}
      </section>
      ${
        A
          ? `<section class="dsr-sec"><h3 class="f0-h3">Amortização</h3>
              <div class="p4-kpis" style="grid-template-columns:repeat(3,minmax(0,1fr))">
                <div class="p4-kpi"><span>Valor total</span><b>${fmt(A.valor)}</b></div><div class="p4-kpi"><span>Amortização mensal</span><b>${fmt(A.mensal)}</b></div><div class="p4-kpi"><span>Amortizações acumuladas</span><b>${fmt(A.acum)}</b></div>
                <div class="p4-kpi"><span>Valor atual (líquido)</span><b>${fmt(A.vlc)}</b></div><div class="p4-kpi"><span>Centro de custo</span><b>${esc(det.centroCusto || "—")}</b></div><div class="p4-kpi"><span>Totalmente amortizado em</span><b>${A.fim ? A.fim.split("-").reverse().join("/") : "—"}</b></div></div>
              ${det.plano?.length ? `<details style="margin-top:8px"><summary class="t3-small">Plano de amortização por ano</summary><div class="fx2-tw"><table class="fx2-t"><thead><tr><th>Ano</th><th class="r">Amortização</th><th class="r">Acumulada</th><th class="r">Valor no fim do ano</th></tr></thead><tbody>${det.plano.map((y) => `<tr><td>${y.ano}</td><td class="r">${fmt(y.amort)}</td><td class="r">${fmt(y.acum)}</td><td class="r">${fmt(y.vlc)}</td></tr>`).join("")}</tbody></table></div></details>` : ""}</section>`
          : ""
      }
      ${o.history?.length ? `<section class="dsr-sec"><h3 class="f0-h3">Histórico</h3><ul class="t3-small" style="margin:0;padding-left:18px">${o.history.slice().reverse().map((h) => `<li>${esc(fmtData(h.d))} — ${esc(h.por || "")}: ${esc(h.t || "")}</li>`).join("")}</ul></section>` : ""}
      <p class="dsr-err" data-imerr></p>
      <div class="dsr-foot">
        <button type="button" class="finance-btn" data-jlx>Fechar</button>
        ${ed ? '<button type="button" class="finance-btn finance-btn--primary" data-imsave>Guardar bem</button>' : ""}
        ${ed && o.id ? '<button type="button" class="finance-btn" data-imdel style="color:#b91c1c;margin-left:auto">Apagar (registado por engano)</button>' : ""}
      </div>`;
  };

  const gravar = async (btn) => {
    btn.disabled = true;
    try {
      const body = { ...o, value: Number(o.value), usefulLifeYears: o.usefulLifeYears ? Number(o.usefulLifeYears) : null, saleValue: o.saleValue === "" || o.saleValue == null ? null : Number(o.saleValue) };
      const r = o.id ? await apiRequest(`/finance/imobilizado/${o.id}`, { method: "PUT", body }) : await apiRequest("/finance/imobilizado", { method: "POST", body });
      Object.assign(o, r);
      det = r;
      toast(`Bem ${r.code} gravado.${r.abaixoDoMinimo ? ` Atenção: abaixo do valor mínimo para imobilizar (${fmt(cfg.minimo)}).` : ""}`, { type: r.abaixoDoMinimo ? "warning" : "success" });
      await carregar();
      desenharF();
    } catch (e) {
      const el = painel.querySelector("[data-imerr]");
      if (el) el.textContent = e.data?.message || e.message || "Não foi possível gravar.";
    } finally {
      btn.disabled = false;
    }
  };

  abrirLateral({
    kicker: "Imobilizado",
    titulo: o.code ? `${o.code} · ${o.description}` : "Novo bem",
    subtitulo: "Os valores são sem IVA. A amortização é calculada por quotas constantes, mês a mês, a partir da entrada em funcionamento.",
    corpo: "<div data-imbody></div>",
    onRender: ({ panel, close }) => {
      painel = panel.querySelector("[data-imbody]");
      fechar = close;
      desenharF();
      painel.addEventListener("change", (e) => {
        const t = e.target;
        if (t.dataset.imk) {
          o[t.dataset.imk] = t.value;
          if (["assetClass", "allocation", "status"].includes(t.dataset.imk)) desenharF();
        } else if (t.dataset.imad) ad[t.dataset.imad] = t.value;
      });
      painel.addEventListener("click", async (e) => {
        const t = e.target;
        let b;
        if (t.closest("[data-imadadd]")) {
          if (!(Number(ad.valor) > 0) || !ad.d) return toast("Indique a data e o valor da melhoria.", { type: "error" });
          o.additions = [...(o.additions || []), { d: ad.d, desc: ad.desc, valor: Number(ad.valor) }];
          Object.assign(ad, { d: hoje(), desc: "", valor: "" });
          return desenharF();
        }
        if ((b = t.closest("[data-imadrm]"))) {
          o.additions.splice(Number(b.dataset.imadrm), 1);
          return desenharF();
        }
        if ((b = t.closest("[data-imsave]"))) return gravar(b);
        if (t.closest("[data-imdel]")) {
          if (!window.confirm(`Apagar o bem ${o.code}? Use só para um registo feito por engano — um bem vendido ou abatido muda-se no Estado.`)) return;
          try {
            await apiRequest(`/finance/imobilizado/${o.id}`, { method: "DELETE" });
            toast("Bem apagado.", { type: "success" });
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

// ─── Classes e regras ─────────────────────────────────────────────────────────
function abrirClasses() {
  const o = JSON.parse(JSON.stringify(S.cfg));
  const ed = podeEditar();
  let painel = null;
  const desenharC = () => {
    painel.innerHTML = `
      <section class="dsr-sec"><h3 class="f0-h3">Regra de imobilização</h3><div class="dsr-g">
        <label><span>Valor mínimo para imobilizar (Kz, s/ IVA)</span><input class="finance-input" type="number" step="any" min="0" data-icmin value="${esc(o.minimo)}"${ed ? "" : " disabled"}></label>
        <p class="fx2-mut t3-small dsr-w2" style="grid-column:span 2;margin:0">Abaixo deste valor, a compra conta como custo normal, mesmo que dure.</p></div></section>
      <section class="dsr-sec"><h3 class="f0-h3">Classes</h3><div class="fx2-tw"><table class="fx2-t"><thead><tr><th>Classe</th><th>Grupo</th><th class="r">Vida útil (anos)</th><th class="r">Taxa anual</th><th></th></tr></thead><tbody>${o.classes
        .map(
          (k, i) => `<tr><td><input class="finance-input" data-ick="${i}|nome" value="${esc(k.nome)}" style="text-transform:uppercase;width:100%"${ed ? "" : " disabled"}></td>
          <td><select class="finance-input" data-ick="${i}|g"${ed ? "" : " disabled"}><option value="C"${k.g !== "I" ? " selected" : ""}>Corpóreo</option><option value="I"${k.g === "I" ? " selected" : ""}>Incorpóreo</option></select></td>
          <td class="r"><input class="finance-input r" type="number" step="any" min="0" style="width:90px" data-ick="${i}|anos" value="${esc(k.anos)}"${ed ? "" : " disabled"}></td>
          <td class="r">${Number(k.anos) ? `${(100 / Number(k.anos)).toFixed(2)}%` : ""}</td>
          <td>${ed ? `<button type="button" class="t2-mini" data-icrm="${i}" title="Apagar">${ic("delete")}</button>` : ""}</td></tr>`
        )
        .join("")}</tbody></table></div>
        ${ed ? `<button type="button" class="finance-btn finance-btn--sm" style="margin-top:6px" data-icadd>${ic("add")} Nova classe</button>` : ""}</section>
      <div class="dsr-foot"><button type="button" class="finance-btn" data-jlx>Fechar</button>${ed ? '<button type="button" class="finance-btn finance-btn--primary" data-icsave>Guardar</button>' : ""}</div>`;
  };
  abrirLateral({
    kicker: "Imobilizado",
    titulo: "Classes, vidas úteis e valor mínimo",
    subtitulo: "Valores sugeridos — confirme com o contabilista as vidas úteis e as taxas aceites fiscalmente em Angola.",
    corpo: "<div data-icbody></div>",
    largura: "min(860px, 64vw)",
    onRender: ({ panel, close }) => {
      painel = panel.querySelector("[data-icbody]");
      desenharC();
      painel.addEventListener("change", (e) => {
        const t = e.target;
        if (t.dataset.icmin !== undefined) o.minimo = t.value;
        if (t.dataset.ick) {
          const [i, k] = t.dataset.ick.split("|");
          o.classes[Number(i)][k] = t.value;
          if (k === "anos") desenharC();
        }
      });
      painel.addEventListener("click", async (e) => {
        const t = e.target;
        let b;
        if (t.closest("[data-icadd]")) {
          o.classes.push({ nome: "", g: "C", anos: 5 });
          return desenharC();
        }
        if ((b = t.closest("[data-icrm]"))) {
          o.classes.splice(Number(b.dataset.icrm), 1);
          return desenharC();
        }
        if ((b = t.closest("[data-icsave]"))) {
          b.disabled = true;
          try {
            S.cfg = await apiRequest("/finance/imobilizado/cfg", { method: "PUT", body: o });
            toast("Classes gravadas.", { type: "success" });
            desenhar();
            close();
          } catch (er) {
            toast(er.message || "Não foi possível gravar.", { type: "error" });
            b.disabled = false;
          }
        }
      });
    },
  });
}

function imprimirMapa() {
  const t = document.getElementById("imMapa");
  if (!t) return;
  const w = window.open("", "_blank");
  if (!w) return window.print();
  w.document.write(
    `<html><head><meta charset="utf-8"><title>Mapa de Amortizações ${esc(S.ano)}</title><style>body{font:12px sans-serif;margin:24px}table{border-collapse:collapse;width:100%}td,th{border-bottom:1px solid #ccc;padding:4px 6px;text-align:left}.r{text-align:right}h2{margin:0 0 12px}</style></head><body><h2>Mapa de Amortizações ${esc(S.ano)}</h2>${t.outerHTML}</body></html>`
  );
  w.document.close();
  w.focus();
  w.print();
}

export async function render() {
  const acts = document.getElementById("financePageActions");
  if (acts) {
    acts.innerHTML = `<button type="button" class="finance-btn" data-imcls>${ic("tune")} Classes e regras</button>${podeEditar() ? ` <button type="button" class="finance-btn finance-btn--primary" data-imnovo>${ic("add")} Novo bem</button>` : ""}`;
    acts.addEventListener("click", (e) => {
      // Sem dados (ex.: servidor por reiniciar), o botão diz porquê em vez de não fazer nada.
      if (!S.cfg) return toast(S.erro || "Ainda a carregar — tente daqui a um instante.", { type: "error" });
      if (e.target.closest("[data-imcls]")) abrirClasses();
      if (e.target.closest("[data-imnovo]")) abrirBem(null);
    });
  }
  const el = root();
  el.addEventListener("click", (e) => {
    const t = e.target;
    const b = t.closest("[data-img]");
    if (b) {
      S.g = b.dataset.img.split("|")[1];
      return desenhar();
    }
    if (t.closest("[data-imprint]")) return imprimirMapa();
    const op = t.closest("[data-imopen]");
    if (op) {
      const x = S.L.find((y) => y.id === op.dataset.imopen);
      if (x) abrirBem(x);
    }
  });
  el.addEventListener("change", (e) => {
    const t = e.target;
    if (t.dataset.imano !== undefined) {
      S.ano = t.value;
      return carregarMapa();
    }
    if (t.dataset.imf) {
      S[t.dataset.imf] = t.value;
      desenhar();
    }
  });
  let tq = null;
  el.addEventListener("input", (e) => {
    if (e.target.dataset.imq === undefined) return;
    S.q = e.target.value;
    clearTimeout(tq);
    const pos = e.target.selectionStart;
    tq = setTimeout(() => {
      desenhar();
      const n = root().querySelector("[data-imq]");
      n?.focus();
      n?.setSelectionRange(pos, pos);
    }, 200);
  });
  desenhar();
  await carregar();
  // Frota › ficha da viatura › «Abrir no imobilizado»
  const bem = new URLSearchParams(window.location.search).get("bem");
  const x = bem && S.L?.find((y) => y.id === bem);
  if (x) abrirBem(x);
}
