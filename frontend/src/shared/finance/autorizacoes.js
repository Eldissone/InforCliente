/**
 * AU1 Autorizações e AU2 Matriz de Aprovação (protótipo v383 `V.aut`, `V.amat`).
 *
 * AU1 — os pedidos de pagamento por aprovar: «À Minha Espera», «Os Meus Pedidos» e
 * «Todos», com o circuito de cada um (passos feitos, o atual e os seguintes) e Aprovar /
 * Recusar para quem lhe cabe decidir.
 * AU2 — a matriz: níveis por valor do pedido, passos por ordem (um perfil — «um deles»
 * ou «todos» — ou uma pessoa), tipos isentos e Ligada / Desligada. Desligada, a
 * aprovação é a de sempre (um aprovador basta).
 * Servidor: `/finance/autorizacoes` e `POST /purchase-orders/:id/approve`.
 */

import { apiRequest } from "../../services/api.js";
import { toast } from "../ui.js";
import { can } from "../permissions.js";
import { esc, fmt, fmtData, vazio, erro, seg } from "./f2Ui.js";
import { abrirLateral } from "./janelaLateral.js";

const root = () => document.getElementById("financeRoot");
const ic = (n) => `<span class="material-symbols-outlined fx-ic" aria-hidden="true">${n}</span>`;
const TIPO_NOME = { SEDE: "Sede", OBRA: "Obra", FROTA: "Frota", IMPOSTOS: "Impostos", PESSOAL: "Pessoal", EMPRESTIMO: "Empréstimo" };
const S = { vista: "AU1", d: null, m: null, erro: null, t: "eu" };

async function carregar() {
  try {
    if (S.vista === "AU1") S.d = await apiRequest("/finance/autorizacoes");
    S.m = await apiRequest("/finance/autorizacoes/matriz");
    S.erro = null;
  } catch (e) {
    S.erro = e.data?.message || e.message;
  }
  desenhar();
}

const desenhar = () => (S.vista === "AU1" ? desenharAU1() : desenharAU2());

// ─── AU1 ──────────────────────────────────────────────────────────────────────
function circuitoHtml(c) {
  if (!c) return '<span class="fx2-mut t3-small">aprovação simples</span>';
  return c.passos
    .map((p, i) => {
      const ds = c.decisoes.filter((d) => d.passo === i);
      const cls = i < c.atual ? "ok" : i === c.atual ? "cur" : "next";
      const tt = ds.map((d) => `${d.dec === "APROVADO" ? "aprovado" : "recusado"} · ${d.por || ""} · ${fmtData(d.data)}${d.nota ? ` — ${d.nota}` : ""}`).join("\n");
      return `<span class="au-st au-st--${cls}" title="${esc(tt)}">${cls === "ok" ? ic("check") : ""}${esc(p)}</span>`;
    })
    .join('<span class="au-sep">›</span>');
}

function desenharAU1() {
  const el = root();
  if (S.erro) return (el.innerHTML = erro(S.erro));
  if (!S.d) return (el.innerHTML = vazio("A carregar…"));
  const I = S.d.itens;
  const F = { eu: I.filter((x) => x.podeDecidir), meus: I.filter((x) => x.meu), todos: I };
  const L = F[S.t] || I;
  el.innerHTML = `
    <div class="dsr-aviso" style="background:${S.d.on ? "#ecfdf5;border-color:#a7f3d0;color:#065f46" : "#f8fafc;border-color:#e2e8f0;color:#334155"}">${ic(S.d.on ? "rule" : "info")} ${
      S.d.on
        ? "Matriz de Aprovação <b>ligada</b>: cada pedido segue o circuito do seu nível de valor, passo a passo."
        : "Matriz de Aprovação <b>desligada</b>: aprova o Financeiro, a Supervisão ou a administração (um aprovador basta)."
    } <a class="t3-lnk" href="/Financeiro/matriz-aprovacao">Ver a matriz ›</a></div>
    <div class="fcal-filtros">${seg("aut", "t", S.t, [["eu", `À Minha Espera (${F.eu.length})`], ["meus", `Os Meus Pedidos (${F.meus.length})`], ["todos", `Todos (${F.todos.length})`]])}</div>
    ${
      L.length
        ? `<div class="fx2-tw"><table class="fx2-t"><thead><tr><th>Pedido</th><th>Data</th><th>Tipo</th><th>Beneficiário</th><th>Obra</th><th>Descrição</th><th class="r">Valor</th><th>Circuito</th><th></th></tr></thead><tbody>${L.map(
            (x) => `<tr><td><a class="t3-lnk" href="/Financeiro/novoPedido?id=${encodeURIComponent(x.id)}" target="_blank" rel="noopener"><b>${esc(x.number)}</b></a><div class="fx2-mut t3-small">${esc(x.pedidoPor)}</div></td>
              <td>${fmtData(x.data)}</td><td class="fx2-mut">${esc(TIPO_NOME[x.tipo] || x.tipo || "")}</td><td>${esc(x.terceiro)}</td><td class="fx2-mut">${esc(x.obra)}</td>
              <td class="fx2-mut" style="max-width:260px">${esc(x.descricao)}</td><td class="r"><b>${fmt(x.total)}</b> <span class="fx2-mut">${esc(x.moeda)}</span></td>
              <td style="white-space:nowrap">${circuitoHtml(x.circuito)}</td>
              <td style="white-space:nowrap">${x.podeDecidir ? `<button type="button" class="finance-btn finance-btn--primary finance-btn--sm" data-audec="${esc(x.id)}|APROVADO">${ic("check")} Aprovar</button> <button type="button" class="finance-btn finance-btn--sm" data-audec="${esc(x.id)}|NAO_APROVADO">${ic("close")} Recusar</button>` : ""}</td></tr>`
          ).join("")}</tbody></table></div>`
        : vazio(S.t === "eu" ? "Nada por aprovar à sua espera." : "Nada aqui.")
    }`;
}

async function decidir(id, decision) {
  const x = S.d.itens.find((i) => i.id === id);
  let observations = null;
  if (decision === "NAO_APROVADO") {
    observations = window.prompt(`Recusar o pedido ${x?.number || ""}. Motivo:`, "");
    if (observations == null || !observations.trim()) return;
  } else if (!window.confirm(`Aprovar o pedido ${x?.number || ""} (${fmt(x?.total)} ${x?.moeda || ""})?`)) return;
  try {
    const r = await apiRequest(`/purchase-orders/${encodeURIComponent(id)}/approve`, { method: "POST", body: { decision, observations } });
    toast(
      r.status === "PENDENTE_APROVACAO" ? `Aprovação registada — segue para ${r.aguarda} (passo ${r.passo} de ${r.de}).` : decision === "APROVADO" ? `${x?.number} aprovado.` : `${x?.number} recusado.`,
      { type: "success" }
    );
    await carregar();
  } catch (e) {
    toast(e.data?.message || e.message || "Não foi possível registar a decisão.", { type: "error" });
  }
}

// ─── AU2 ──────────────────────────────────────────────────────────────────────
function rotuloPasso(s) {
  if (s.tipo === "user") return S.m.utilizadores.find((u) => u.id === s.ref)?.nome || "Pessoa";
  const p = S.m.perfis.find((x) => x.k === s.ref)?.l || s.ref;
  return s.modo === "todos" ? `${p} (todos)` : p;
}
const limite = (L, i) => (i === 0 ? (L[0].ate == null ? "Qualquer valor" : `Até ${fmt(L[0].ate)}`) : L[i].ate == null ? `Acima de ${fmt(L[i - 1].ate)}` : `De ${fmt(Number(L[i - 1].ate) + 0.01)} até ${fmt(L[i].ate)}`);

function desenharAU2() {
  const el = root();
  if (S.erro) return (el.innerHTML = erro(S.erro));
  if (!S.m) return (el.innerHTML = vazio("A carregar…"));
  const M = S.m.matriz;
  el.innerHTML = `
    <div class="dsr-aviso" style="background:${M.on ? "#ecfdf5;border-color:#a7f3d0;color:#065f46" : "#fff7ed;border-color:#fed7aa;color:#9a3412"}">${ic(M.on ? "toggle_on" : "toggle_off")} Matriz <b>${M.on ? "ligada" : "desligada"}</b>. ${
      M.on ? "Os pedidos por aprovar seguem o circuito do seu nível de valor (em kwanzas; noutra moeda, o último nível)." : "Enquanto estiver desligada, a aprovação é a de sempre: um aprovador basta."
    }</div>
    <section class="fx2-blk"><div class="fx2-tw"><table class="fx2-t"><thead><tr><th>Valor do pedido (AOA)</th><th>Quem aprova, por ordem</th></tr></thead><tbody>${M.niveis
      .map((n, i) => `<tr><td><b>${esc(limite(M.niveis, i))}</b></td><td>${n.steps.map((s, j) => `<span class="au-st au-st--next">${j + 1}. ${esc(rotuloPasso(s))}</span>`).join('<span class="au-sep">›</span>')}</td></tr>`)
      .join("")}</tbody></table></div>
    <p class="fcal-nota">Isentos (sem circuito): ${M.isentos.length ? M.isentos.map((t) => esc(TIPO_NOME[t] || t)).join(", ") : "nenhum"}. «Todos» pede a aprovação de todas as pessoas desse perfil; o administrador pode decidir em qualquer passo. Recusar em qualquer passo recusa o pedido.</p></section>`;
}

function editarMatriz() {
  const o = JSON.parse(JSON.stringify(S.m.matriz));
  let corpo = null;
  const passoEd = (i, j, s) => `<span class="au-ed">
      <select class="finance-input" data-amx="${i}|${j}|tipo" style="width:auto"><option value="perfil"${s.tipo !== "user" ? " selected" : ""}>Perfil</option><option value="user"${s.tipo === "user" ? " selected" : ""}>Pessoa</option></select>
      ${
        s.tipo === "user"
          ? `<select class="finance-input" data-amx="${i}|${j}|ref" style="width:auto"><option value="">—</option>${S.m.utilizadores.map((u) => `<option value="${esc(u.id)}"${u.id === s.ref ? " selected" : ""}>${esc(u.nome)}</option>`).join("")}</select>`
          : `<select class="finance-input" data-amx="${i}|${j}|ref" style="width:auto">${S.m.perfis.map((p) => `<option value="${esc(p.k)}"${p.k === s.ref ? " selected" : ""}>${esc(p.l)}</option>`).join("")}</select>
             <select class="finance-input" data-amx="${i}|${j}|modo" style="width:auto"><option value="um"${s.modo !== "todos" ? " selected" : ""}>um deles</option><option value="todos"${s.modo === "todos" ? " selected" : ""}>todos</option></select>`
      }
      <button type="button" class="t2-mini" data-amxdel="${i}|${j}" title="Retirar passo">${ic("close")}</button></span>`;
  const desenharE = () => {
    corpo.innerHTML = `
      <section class="dsr-sec"><label style="display:flex;gap:8px;align-items:center;font-size:14px"><input type="checkbox" data-amxon${o.on ? " checked" : ""}> <b>Matriz ligada</b> <span class="fx2-mut t3-small">— desligada, a aprovação é a de sempre (um aprovador basta)</span></label></section>
      <section class="dsr-sec"><h3 class="f0-h3">Níveis por valor (AOA) e quem aprova, por ordem</h3>
        ${o.niveis
          .map(
            (n, i) => `<div class="dsr-l"><div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:6px">
              <b>Nível ${i + 1}</b>
              ${i === o.niveis.length - 1 ? '<span class="fx2-mut">acima do nível anterior (sem limite)</span>' : `<label class="t3-small">até <input class="finance-input r" type="number" step="any" min="0" data-amxate="${i}" value="${esc(n.ate ?? "")}" style="width:160px;display:inline-block"></label>`}
              <button type="button" class="t2-mini" data-amxndel="${i}" title="Retirar nível" style="margin-left:auto">${ic("delete")}</button></div>
              <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center">${n.steps.map((s, j) => passoEd(i, j, s)).join('<span class="au-sep">›</span>')}
                <button type="button" class="finance-btn finance-btn--sm" data-amxadd="${i}">${ic("add")} Passo</button></div></div>`
          )
          .join("")}
        <button type="button" class="finance-btn finance-btn--sm" data-amxnadd>${ic("add")} Nível</button></section>
      <section class="dsr-sec"><h3 class="f0-h3">Tipos isentos (sem circuito)</h3><div style="display:flex;gap:14px;flex-wrap:wrap">${S.m.tipos
        .map((t) => `<label class="t3-small"><input type="checkbox" data-amxis="${t}"${o.isentos.includes(t) ? " checked" : ""}> ${esc(TIPO_NOME[t] || t)}</label>`)
        .join("")}</div></section>
      <p class="dsr-err" data-amxerr></p>
      <div class="dsr-foot"><button type="button" class="finance-btn" data-jlx>Fechar</button><button type="button" class="finance-btn finance-btn--primary" data-amxsave>Gravar matriz</button></div>`;
  };
  abrirLateral({
    kicker: "Autorizações",
    titulo: "Matriz de Aprovação",
    subtitulo: "Quem aprova os pedidos de pagamento, por valor e por ordem. Os pedidos já por aprovar passam a seguir a matriz gravada.",
    corpo: "<div data-amxbody></div>",
    onRender: ({ panel, close }) => {
      corpo = panel.querySelector("[data-amxbody]");
      desenharE();
      corpo.addEventListener("change", (e) => {
        const t = e.target;
        if (t.dataset.amxon !== undefined) o.on = t.checked;
        else if (t.dataset.amxate) o.niveis[Number(t.dataset.amxate)].ate = t.value === "" ? null : Number(t.value);
        else if (t.dataset.amxis) o.isentos = t.checked ? [...new Set([...o.isentos, t.dataset.amxis])] : o.isentos.filter((x) => x !== t.dataset.amxis);
        else if (t.dataset.amx) {
          const [i, j, k] = t.dataset.amx.split("|");
          const s = o.niveis[Number(i)].steps[Number(j)];
          s[k] = t.value;
          if (k === "tipo") {
            s.ref = t.value === "user" ? "" : "financeiro";
            s.modo = "um";
            desenharE();
          }
        }
      });
      corpo.addEventListener("click", async (e) => {
        const t = e.target;
        let b;
        if ((b = t.closest("[data-amxadd]"))) {
          o.niveis[Number(b.dataset.amxadd)].steps.push({ tipo: "perfil", ref: "supervisor", modo: "um" });
          return desenharE();
        }
        if ((b = t.closest("[data-amxdel]"))) {
          const [i, j] = b.dataset.amxdel.split("|").map(Number);
          o.niveis[i].steps.splice(j, 1);
          return desenharE();
        }
        if ((b = t.closest("[data-amxndel]"))) {
          if (o.niveis.length <= 1) return toast("A matriz precisa de pelo menos um nível.", { type: "error" });
          o.niveis.splice(Number(b.dataset.amxndel), 1);
          return desenharE();
        }
        if (t.closest("[data-amxnadd]")) {
          const ult = o.niveis[o.niveis.length - 1];
          o.niveis.splice(o.niveis.length - 1, 0, { ate: null, steps: [{ tipo: "perfil", ref: "financeiro", modo: "um" }] });
          ult.ate = null;
          return desenharE();
        }
        if ((b = t.closest("[data-amxsave]"))) {
          const err = corpo.querySelector("[data-amxerr]");
          const semLimite = o.niveis.slice(0, -1).some((n) => !(Number(n.ate) > 0));
          if (semLimite) return (err.textContent = "Indique o limite de cada nível (menos o último).");
          if (o.niveis.some((n) => !n.steps.length || n.steps.some((s) => !s.ref))) return (err.textContent = "Cada nível precisa de pelo menos um passo completo.");
          if (o.on && !window.confirm("Ligar a matriz muda quem aprova os pedidos de pagamento (também os que estão por aprovar). Continuar?")) return;
          b.disabled = true;
          try {
            await apiRequest("/finance/autorizacoes/matriz", { method: "PUT", body: o });
            toast("Matriz gravada.", { type: "success" });
            close();
            await carregar();
          } catch (er) {
            err.textContent = er.data?.message || er.message || "Não foi possível gravar.";
            b.disabled = false;
          }
        }
      });
    },
  });
}

export async function render(meta) {
  S.vista = meta?.vista === "AU2" ? "AU2" : "AU1";
  const acts = document.getElementById("financePageActions");
  if (acts && S.vista === "AU2" && can("financeiro", "manage")) {
    acts.innerHTML = `<button type="button" class="finance-btn finance-btn--primary" data-amxed>${ic("edit")} Editar Matriz</button>`;
    acts.querySelector("[data-amxed]").onclick = () => (S.m ? editarMatriz() : toast(S.erro || "Ainda a carregar — tente daqui a um instante.", { type: "error" }));
  }
  const el = root();
  el.addEventListener("click", (e) => {
    const t = e.target;
    let b;
    if ((b = t.closest("[data-aut]"))) {
      S.t = b.dataset.aut.split("|")[1];
      return desenhar();
    }
    if ((b = t.closest("[data-audec]"))) {
      const [id, d] = b.dataset.audec.split("|");
      return decidir(id, d);
    }
  });
  desenhar();
  await carregar();
}
