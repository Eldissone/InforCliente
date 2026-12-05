/**
 * G3 IVA e Retenções — o `V.fret` do protótipo.
 *
 * Apuramento indicativo, mês a mês (12 meses): IVA liquidado nas faturas
 * emitidas, IVA suportado nos pedidos de pagamento a fornecedores, retenções
 * na fonte feitas pela MBT (a entregar ao Estado) e sofridas (retidas pelos
 * clientes). Clicar num mês mostra as retenções feitas nesse mês.
 */

import { apiRequest } from "../../services/api.js";
import { esc, fmt, codigoNoCabecalho, vazio, erro } from "./f2Ui.js";
import { monthLabel } from "./fluxosCore.js";
import { toast } from "../ui.js";
import { can } from "../permissions.js";

const root = () => document.getElementById("financeRoot");
const S = { d: null, erro: null, mes: "", emp: null };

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
  const { meses, sel, retencoes } = S.d;
  el.innerHTML = `${secEmpresa()}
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
  apiRequest("/finance/iva-empresa")
    .then((e) => {
      S.emp = e;
      desenhar();
    })
    .catch(() => {});
  root().addEventListener("click", async (e) => {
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
