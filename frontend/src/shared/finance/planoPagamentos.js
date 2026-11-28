/**
 * P2 Plano de Pagamentos — o `V.fplan` do protótipo (v586/v589).
 *
 * As obrigações em aberto que vencem até ao fim da semana (ou todas, com
 * «incluir vencimentos futuros»), a tesouraria disponível em kwanzas e o saldo
 * depois do plano. O plano é só planeamento: não regista pagamentos. Grava-se
 * por semana; «Pagar no Centro de Pagamentos» abre lá só os pedidos do plano.
 */

import { apiRequest } from "../../services/api.js";
import { toast } from "../ui.js";
import { can } from "../permissions.js";
import { esc, fmt, fmtData, codigoNoCabecalho, vazio, erro } from "./f2Ui.js";

const root = () => document.getElementById("financeRoot");
const S = {
  d: null,
  erro: null,
  semana: "",
  ext: false,
  q: "",
  ent: "",
  est: "",
  grp: "",
  sel: new Set(),
  cp: true,
  fm: true,
  det: false,
  dirty: false,
};

const EST = {
  atr: ["Em atraso", "bad"],
  abe: ["Por pagar", "slate"],
  pp: ["Parcial", "warn"],
};

const norm = (v) =>
  String(v ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();

const somaDias = (dia, n) => new Date(Date.parse(`${dia}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const rotuloSemana = (seg) => `${fmtData(seg).slice(0, 5)}–${fmtData(somaDias(seg, 6)).slice(0, 5)}`;

function totais() {
  const L = S.d?.itens || [];
  const T = S.d?.tesouraria || { cp: 0, fm: 0, contas: [] };
  const sel = L.filter((i) => S.sel.has(i.k));
  const tes = (S.cp ? T.cp : 0) + (S.fm ? T.fm : 0);
  const tot = sel.reduce((s, i) => s + Number(i.f || 0), 0);
  return { L, T, sel, n: sel.length, tes, tot, rest: tes - tot };
}

function barra() {
  const X = totais();
  const det = S.det
    ? `<div class="pl-det">${[
        ["CP", "Contas Principais"],
        ["FM", "Fundo de Maneio"],
      ]
        .map(([g, l]) => {
          const A = X.T.contas.filter((c) => c.grupo === g && Math.abs(c.saldo) > 0.5);
          return `<div><b>${l}</b>${A.map((c) => `<span>${esc(c.nome)} <i>${fmt(c.saldo)}</i></span>`).join("") || '<span class="fx2-mut">sem saldo</span>'}</div>`;
        })
        .join("")}</div>`
    : "";
  return `<div class="pl-bar" id="plBar">
      <span class="pl-k"><small>Tesouraria Disponível</small><b>${fmt(X.tes)}</b></span>
      <span class="pl-inc">
        <label><input type="checkbox" data-plinc="cp"${S.cp ? " checked" : ""}> Contas Principais <i>${fmt(X.T.cp)}</i></label>
        <label><input type="checkbox" data-plinc="fm"${S.fm ? " checked" : ""}> Fundo de Maneio <i>${fmt(X.T.fm)}</i></label>
        <button type="button" class="pl-lnk" data-pla="det">${S.det ? "esconder contas ▴" : "ver por conta ▾"}</button>
      </span>
      <span class="pl-k"><small>Selecionado (${X.n})</small><b>${fmt(X.tot)}</b></span>
      <span class="pl-k"><small>Saldo Após o Plano</small><b class="${X.rest < 0 ? "pl-neg" : "pl-pos"}">${fmt(X.rest)}</b></span>
    </div>${det}`;
}

function estado() {
  const p = S.d?.plano;
  const h = p?.hist?.length ? p.hist[p.hist.length - 1] : null;
  const abertos = new Set((S.d?.itens || []).map((i) => i.k));
  const pagos = S.d?.ext ? (p?.sel || []).filter((k) => !abertos.has(k)).length : 0;
  if (S.dirty) return "Alterações por gravar";
  if (!h) return "Plano ainda não gravado";
  const quando = new Date(h.em).toLocaleString("pt-PT", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
  return `Gravado por ${esc(h.por || "—")} em ${quando}${pagos ? ` · ${pagos} já pago(s)` : ""}`;
}

function desenhar() {
  const el = root();
  if (S.erro) return (el.innerHTML = erro(S.erro));
  if (!S.d) return (el.innerHTML = vazio("A carregar…"));
  const edita = can("financeiro", "edit");
  const L = S.d.itens || [];
  const q = norm(S.q).trim();
  const base = L.filter((i) => (!S.ent || i.ent === S.ent) && (!q || norm([i.g, i.sub, i.ent, i.doc, i.pedidoNum, fmt(i.f)].join(" ")).includes(q)));
  const porEst = (k) => (k === "sel" ? (i) => S.sel.has(i.k) : k === "atr" ? (i) => i.atr : (i) => i.est === k);
  const R0 = base.filter((i) => !S.est || porEst(S.est)(i));
  const G = {};
  R0.forEach((i) => (G[i.g] = (G[i.g] || 0) + 1));
  const R = R0.filter((i) => !S.grp || i.g === S.grp);
  const ents = [...new Set(L.map((i) => i.ent))].sort((a, b) => a.localeCompare(b, "pt"));
  const chip = (k, v, l, n, tom) =>
    `<button type="button" class="pl-chip${tom ? ` pl-chip--${tom}` : ""}${S[k] === v ? " on" : ""}" data-plf="${k}|${esc(v)}"${n || v === "" ? "" : " disabled"}><span>${esc(l)}</span><b>${n}</b></button>`;
  const planos = S.d.planos || [];
  const todosSel = R.length && R.every((i) => S.sel.has(i.k));
  const nSemPedido = totais().sel.filter((i) => !i.pedidoId).length;

  const actions = document.getElementById("financePageActions");
  if (actions) {
    actions.innerHTML = `<span class="fx2-ajuda" id="plEstado">${estado()}</span>
      ${edita ? `<button type="button" class="finance-btn finance-btn--ghost" data-pla="save">Gravar Plano</button>` : ""}
      <button type="button" class="finance-btn finance-btn--primary" data-pla="pay">Pagar no Centro de Pagamentos</button>`;
  }

  el.innerHTML = `
    ${
      planos.length
        ? `<div class="pl-sv"><span class="fx2-mut">Planos Guardados</span>${planos
            .slice(0, 10)
            .map(
              (p) =>
                `<button type="button" class="pl-svb${p.semana === S.semana ? " on" : ""}" data-plgo="${esc(p.semana)}" title="Gravado por ${esc(p.por || "—")}"><b>${rotuloSemana(p.semana)}</b> · ${p.n} · ${fmt(p.tot)}${p.pagos ? ` · <span class="pl-pos">${p.pagos} pago(s)</span>` : ""}</button>`
            )
            .join("")}</div>`
        : ""
    }
    <div class="fcal-filtros pl-flt">
      <span class="fx2-mut">Semana</span>
      <button type="button" class="finance-btn finance-btn--sm" data-plw="-7" aria-label="Semana anterior">◀</button>
      <input type="date" class="finance-input pl-dt" data-plsem value="${esc(S.semana)}">
      <button type="button" class="finance-btn finance-btn--sm" data-plw="7" aria-label="Semana seguinte">▶</button>
      <span class="fx2-ajuda">até ${fmtData(S.d.ate)}</span>
      <label class="pl-chk"><input type="checkbox" data-plext${S.ext ? " checked" : ""}> incluir vencimentos futuros</label>
      <input type="search" class="fcal-q" data-plq placeholder="Pesquisar fornecedor, documento, pedido, valor…" value="${esc(S.q)}">
      <select class="fcal-ano" data-plent><option value="">Fornecedor / entidade: todos</option>${ents
        .map((e) => `<option${S.ent === e ? " selected" : ""}>${esc(e)}</option>`)
        .join("")}</select>
    </div>
    <div class="pl-chips">
      ${chip("est", "", "Todas", base.length)}
      ${chip("est", "atr", "Em Atraso", base.filter((i) => i.atr).length, "bad")}
      ${chip("est", "abe", "Por Pagar", base.filter((i) => i.est === "abe").length)}
      ${chip("est", "pp", "Parcial", base.filter((i) => i.est === "pp").length, "warn")}
      ${chip("est", "sel", "No Plano", base.filter((i) => S.sel.has(i.k)).length, "blue")}
      <span class="pl-sep"></span>
      ${chip("grp", "", "Todos os Tipos", R0.length)}
      ${Object.entries(G)
        .sort((a, b) => b[1] - a[1])
        .map(([g, n]) => chip("grp", g, g, n))
        .join("")}
    </div>
    ${barra()}
    ${
      R.length
        ? `<div class="fx2-tw"><table class="fx2-t pl-t">
      <thead><tr><th class="pl-cb"><input type="checkbox" data-plall${todosSel ? " checked" : ""} aria-label="Selecionar todas"></th><th>Vencimento</th><th>Estado</th><th>Tipo</th><th>Fornecedor / Entidade</th><th>Documento</th><th>Pedido</th><th class="r">Valor</th><th class="r">Em Falta</th></tr></thead>
      <tbody>${R.map((i) => {
        const [lbl, tom] = EST[i.est] || EST.abe;
        return `<tr class="${S.sel.has(i.k) ? "pl-on" : ""}" data-plk="${esc(i.k)}">
          <td class="pl-cb"><input type="checkbox" data-plsel="${esc(i.k)}"${S.sel.has(i.k) ? " checked" : ""}></td>
          <td>${fmtData(i.d)}</td>
          <td><span class="fcal-pill fcal-pill--${tom}">${lbl}</span>${i.est === "pp" && i.atr ? ' <span class="fcal-pill fcal-pill--bad">atraso</span>' : ""}</td>
          <td>${esc(i.g)}${i.sub && i.g !== "Fornecedores" ? ` <span class="fx2-mut">· ${esc(i.sub)}</span>` : ""}</td>
          <td>${esc(i.ent)}</td>
          <td class="fx2-mut">${esc(i.doc)}</td>
          <td>${i.pedidoNum ? `<a href="/Financeiro/centro-pagamentos">${esc(i.pedidoNum)}</a>` : '<span class="fx2-mut">—</span>'}</td>
          <td class="r">${fmt(i.v)}</td>
          <td class="r"><b>${fmt(i.f)}</b></td>
        </tr>`;
      }).join("")}</tbody>
      <tfoot><tr><td colspan="8"><b>Total (${R.length})</b></td><td class="r"><b>${fmt(R.reduce((s, i) => s + Number(i.f || 0), 0))}</b></td></tr></tfoot>
    </table></div>`
        : vazio(L.length ? "Nada a mostrar com estes filtros." : `Não há obrigações em aberto ${S.ext ? "" : "até ao fim desta semana"}.`)
    }
    <p class="fcal-nota">
      O plano é só planeamento: não regista pagamentos nem cria movimentos. Depois de gravado, «Pagar no Centro de
      Pagamentos» abre lá só os pedidos do plano, com os botões de sempre (pagamento efetuado, em trânsito, rejeitar…).
      ${nSemPedido ? `${nSemPedido} obrigação(ões) do plano não são pedidos de pagamento (ex.: impostos ou prestações) e pagam-se no ecrã de origem.` : ""}
      A tesouraria disponível conta só kwanzas: Contas Principais (contas à ordem) e Fundo de Maneio (cartões pré-pagos).
    </p>`;
}

/** Atualiza só a barra, o estado e as linhas marcadas (sem perder o foco nem o scroll). */
function refrescar() {
  const b = document.getElementById("plBar");
  if (b) {
    const nx = b.nextElementSibling;
    if (nx?.classList.contains("pl-det")) nx.remove();
    b.outerHTML = barra();
  }
  const st = document.getElementById("plEstado");
  if (st) st.textContent = estado();
  root()
    .querySelectorAll("tr[data-plk]")
    .forEach((tr) => {
      const on = S.sel.has(tr.dataset.plk);
      tr.classList.toggle("pl-on", on);
      const c = tr.querySelector("[data-plsel]");
      if (c) c.checked = on;
    });
  const rows = [...root().querySelectorAll("tr[data-plk]")];
  const all = root().querySelector("[data-plall]");
  if (all) all.checked = rows.length > 0 && rows.every((tr) => S.sel.has(tr.dataset.plk));
}

function marcar(keys, on) {
  keys.forEach((k) => (on ? S.sel.add(k) : S.sel.delete(k)));
  S.dirty = true;
  refrescar();
}

function podeMudar() {
  if (!S.dirty) return true;
  toast("Grave o plano desta semana antes de mudar de semana.", { type: "warning" });
  return false;
}

async function gravar({ calado = false } = {}) {
  try {
    const r = await apiRequest(`/finance/payment-plan/${S.semana}`, { method: "PUT", body: { sel: [...S.sel], cp: S.cp, fm: S.fm } });
    S.dirty = false;
    if (!calado) toast("Plano gravado. Fica em «Planos Guardados», no topo desta página.", { type: "success" });
    await carregar(r?.plano);
    return true;
  } catch (e) {
    toast(e.message || "Não foi possível gravar o plano.", { type: "error" });
    return false;
  }
}

async function pagar() {
  if (S.dirty || !S.d?.plano) {
    if (!can("financeiro", "edit")) return toast("Sem permissão para gravar o plano.", { type: "error" });
    if (!S.sel.size) return toast("Selecione pelo menos uma obrigação.", { type: "warning" });
    if (!(await gravar({ calado: true }))) return;
  }
  const ids = [...new Set((S.d?.plano?.itens || []).map((i) => i.pedidoId).filter(Boolean))];
  if (!ids.length) return toast("Este plano não tem pedidos de pagamento.", { type: "warning" });
  window.location.href = `/Financeiro/centro-pagamentos?plano=${encodeURIComponent(S.semana)}`;
}

export async function render() {
  codigoNoCabecalho("P2");
  const qs = new URLSearchParams(window.location.search);
  S.semana = /^\d{4}-\d{2}-\d{2}$/.test(qs.get("semana") || "") ? qs.get("semana") : "";
  const el = root();

  // As ações do cabeçalho (Gravar / Pagar) estão fora do #financeRoot.
  document.addEventListener("click", (e) => {
    const a = e.target.closest?.("[data-pla]");
    if (!a) return;
    if (a.dataset.pla === "save") return gravar();
    if (a.dataset.pla === "pay") return pagar();
    if (a.dataset.pla === "det") {
      S.det = !S.det;
      return refrescar();
    }
  });

  el.addEventListener("click", (e) => {
    const t = e.target.closest("[data-plw],[data-plf],[data-plgo]");
    if (!t) {
      const tr = e.target.closest("tr[data-plk]");
      if (tr && !e.target.closest("input,a,button")) marcar([tr.dataset.plk], !S.sel.has(tr.dataset.plk));
      return;
    }
    if (t.dataset.plgo) {
      if (t.dataset.plgo !== S.semana && !podeMudar()) return;
      S.semana = t.dataset.plgo;
      S.ext = false;
      S.est = "";
      return carregar();
    }
    if (t.dataset.plw) {
      if (!podeMudar()) return;
      S.semana = somaDias(S.semana, Number(t.dataset.plw));
      return carregar();
    }
    if (t.dataset.plf) {
      const [k, v] = t.dataset.plf.split("|");
      S[k] = S[k] === v && v !== "" ? "" : v;
      if (k === "est") S.grp = "";
      return desenhar();
    }
  });

  el.addEventListener("change", (e) => {
    const t = e.target;
    if (t.dataset.plsel !== undefined) return marcar([t.dataset.plsel], t.checked);
    if (t.dataset.plall !== undefined) return marcar([...root().querySelectorAll("tr[data-plk]")].map((tr) => tr.dataset.plk), t.checked);
    if (t.dataset.plinc) {
      S[t.dataset.plinc] = t.checked;
      S.dirty = true;
      return refrescar();
    }
    if (t.dataset.plent !== undefined) {
      S.ent = t.value;
      return desenhar();
    }
    if (t.dataset.plsem !== undefined) {
      if (!podeMudar()) {
        t.value = S.semana;
        return;
      }
      S.semana = t.value || S.d?.hoje || "";
      return carregar();
    }
    if (t.dataset.plext !== undefined) {
      S.ext = t.checked;
      return carregar();
    }
  });

  let tq;
  el.addEventListener("input", (e) => {
    if (e.target.dataset.plq === undefined) return;
    S.q = e.target.value;
    clearTimeout(tq);
    tq = setTimeout(() => {
      const pos = e.target.selectionStart;
      desenhar();
      const n = root().querySelector("[data-plq]");
      if (n) {
        n.focus();
        n.setSelectionRange(pos, pos);
      }
    }, 250);
  });

  window.addEventListener("beforeunload", (e) => {
    if (S.dirty) e.preventDefault();
  });

  desenhar();
  await carregar();
}

async function carregar() {
  try {
    const qs = new URLSearchParams();
    if (S.semana) qs.set("semana", S.semana);
    if (S.ext) qs.set("ext", "1");
    S.d = await apiRequest(`/finance/payment-plan?${qs}`);
    S.semana = S.d.semana;
    const p = S.d.plano;
    S.sel = new Set(p?.sel || []);
    S.cp = p ? p.cp !== false : true;
    S.fm = p ? p.fm !== false : true;
    S.dirty = false;
    S.erro = null;
    const url = new URL(window.location.href);
    url.searchParams.set("semana", S.semana);
    history.replaceState(null, "", url);
  } catch (e) {
    S.erro = e.message;
  }
  desenhar();
}
