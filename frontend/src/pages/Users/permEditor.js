/**
 * Editor de permissões em dois painéis (referência: ecrã de permissões do ERP —
 * «Utilizadores» à esquerda, árvore de «Negócios» à direita com Permitir / Negar / Perfil).
 *
 *  - Esquerda: Perfis ou Utilizadores, com pesquisa, «selecionar todos» e escolha múltipla.
 *  - Direita: árvore Área → Ações / Abas, com o código (módulo:ação), colunas
 *    Permitir · Negar · Perfil. Marcar uma linha-mãe aplica a todas as filhas;
 *    quando os escolhidos diferem, a caixa fica indeterminada.
 *  - Utilizadores: Permitir / Negar gravam uma exceção; desmarcar volta a herdar
 *    do perfil (coluna Perfil). Perfis: Permitir = permitido, Negar = negado.
 *  - Nada é gravado até «Guardar alterações» (em lote, pela API de /permissions).
 */

import { apiRequest } from "../../services/api.js";
import { toast } from "../../shared/ui.js";
import { getSessionUser } from "../../services/auth.js";

const ROLE_LABELS = { admin: "Admin", operador: "Operador", financeiro: "Financeiro", rh: "Recursos Humanos", tecnico: "Técnico", supervisor: "Supervisor", leitura: "Leitura", cliente: "Cliente" };
const ROLES = Object.keys(ROLE_LABELS);
const NIVEL = { true: ["Permitido", "ok"], own: ["Só os meus", "parc"], view: ["Só leitura", "parc"], false: ["Negado", "neg"] };

const esc = (v) => String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const norm = (v) => String(v ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/** Árvore: [{ id, label, icon, filhos: [{ id, label, chave, codigo }] | grupos }]. */
function arvoreDoCatalogo(groups, actionLabels) {
  return (groups || []).map((g) => {
    const acoes = (g.rows || []).map((r) => ({ id: `${r.module}:${r.action}`, chave: `${r.module}:${r.action}`, label: actionLabels?.[r.action] || r.label || r.action }));
    const abas = (g.tabs || []).map((t) => ({ id: `${t.module}:${t.action}`, chave: `${t.module}:${t.action}`, label: `${t.pageLabel ? `${t.pageLabel} › ` : ""}${t.label}` }));
    const filhos = [{ id: `${g.module}#acoes`, label: "Ações", filhos: acoes }];
    if (abas.length) filhos.push({ id: `${g.module}#abas`, label: "Abas e separadores", filhos: abas });
    return { id: g.module, label: g.group, icon: g.icon, codigo: g.module, filhos };
  });
}

const folhas = (n) => (n.filhos ? n.filhos.flatMap(folhas) : [n]);

export function criarEditorPermissoes(host, { modo = "perfis", preSelecionados = [], utilizadores = [], fixo = false, aoGravar } = {}) {
  const S = {
    modo,
    sel: new Set(preSelecionados),
    qEsq: "",
    qDir: "",
    abertos: new Set(["*"]),
    arvore: [],
    catalogo: null,
    rolePerms: new Map(), // role → Map(chave → valor)
    userPerms: new Map(), // userId → { user, roleMap, overrides: Map }
    pendente: new Map(), // alvo → Map(chave → valor)   (alvo = role | userId)
    aCarregar: false,
    aGravar: false,
    utilizadores,
    eu: getSessionUser(),
  };

  const alvos = () => [...S.sel];
  const nomeUser = (u) => `${String(u.email || "").split("@")[0]} - ${u.name || u.email}`;

  /** Valor atual de uma chave para um alvo (com o pendente por cima). */
  function valor(alvo, chave) {
    const p = S.pendente.get(alvo)?.get(chave);
    if (p !== undefined) return p;
    if (S.modo === "perfis") return S.rolePerms.get(alvo)?.get(chave) ?? "false";
    return S.userPerms.get(alvo)?.overrides.get(chave) ?? "inherit";
  }
  const valorPerfil = (userId, chave) => S.userPerms.get(userId)?.roleMap[chave] ?? "false";
  const pendenteEm = (alvo, chave) => S.pendente.get(alvo)?.has(chave);

  /** Estado de uma caixa (Permitir/Negar) para um conjunto de chaves. */
  function estadoCaixa(chaves, alvo) {
    const A = alvos().filter((x) => S.modo === "perfis" || S.userPerms.has(x));
    if (!A.length || !chaves.length) return { on: false, meio: false, vazio: true };
    let sim = 0;
    let tot = 0;
    A.forEach((a) => chaves.forEach((k) => {
      tot += 1;
      if (valor(a, k) === alvo) sim += 1;
    }));
    return { on: sim === tot, meio: sim > 0 && sim < tot, vazio: false };
  }

  function marcar(chaves, alvoValor) {
    const A = alvos().filter((x) => S.modo === "perfis" || S.userPerms.has(x));
    if (!A.length) return toast(S.modo === "perfis" ? "Escolha pelo menos um perfil à esquerda." : "Escolha pelo menos um utilizador à esquerda.", { type: "error" });
    const est = estadoCaixa(chaves, alvoValor);
    // Utilizadores: desmarcar volta a herdar. Perfis: desmarcar Permitir nega, desmarcar Negar permite.
    const novo = est.on ? (S.modo === "perfis" ? (alvoValor === "true" ? "false" : "true") : "inherit") : alvoValor;
    A.forEach((a) => {
      const m = S.pendente.get(a) || new Map();
      chaves.forEach((k) => {
        const orig = S.modo === "perfis" ? S.rolePerms.get(a)?.get(k) ?? "false" : S.userPerms.get(a)?.overrides.get(k) ?? "inherit";
        if (novo === orig) m.delete(k);
        else m.set(k, novo);
      });
      if (m.size) S.pendente.set(a, m);
      else S.pendente.delete(a);
    });
    desenhar();
  }

  const totalPendente = () => [...S.pendente.values()].reduce((s, m) => s + m.size, 0);

  // ─── Carregamento ──────────────────────────────────────────────────────────
  async function carregarCatalogo() {
    if (S.catalogo) return;
    const c = await apiRequest("/permissions/catalog");
    S.catalogo = c;
    S.arvore = arvoreDoCatalogo(c.groups, c.actionLabels);
  }

  async function carregarPerfis() {
    const d = await apiRequest("/permissions");
    S.rolePerms = new Map(ROLES.map((r) => [r, new Map()]));
    (d.items || []).forEach((r) => S.rolePerms.get(r.role)?.set(`${r.module}:${r.action}`, r.allowed));
  }

  async function carregarUtilizadores(ids) {
    const falta = ids.filter((id) => !S.userPerms.has(id));
    for (let i = 0; i < falta.length; i += 6) {
      await Promise.all(
        falta.slice(i, i + 6).map(async (id) => {
          try {
            const d = await apiRequest(`/permissions/users/${encodeURIComponent(id)}`);
            S.userPerms.set(id, { user: d.user, roleMap: d.roleMap || {}, overrides: new Map((d.overrides || []).map((o) => [`${o.module}:${o.action}`, o.allowed])) });
          } catch {
            /* utilizador sem acesso ou apagado: fica de fora */
          }
        })
      );
    }
  }

  async function recarregar() {
    S.aCarregar = true;
    desenhar();
    try {
      await carregarCatalogo();
      if (S.modo === "perfis") await carregarPerfis();
      else {
        if (!S.utilizadores.length) S.utilizadores = (await apiRequest("/users")).items || [];
        await carregarUtilizadores(alvos());
      }
    } catch (e) {
      toast(e.message || "Não foi possível carregar as permissões.", { type: "error" });
    }
    S.aCarregar = false;
    desenhar();
  }

  // ─── Desenho ───────────────────────────────────────────────────────────────
  function painelEsquerdo() {
    const q = norm(S.qEsq);
    const itens = S.modo === "perfis"
      ? ROLES.map((r) => ({ id: r, txt: ROLE_LABELS[r], sub: r === "admin" ? "acesso total, protegido" : "" }))
      : S.utilizadores.map((u) => ({ id: u.id, txt: nomeUser(u), sub: ROLE_LABELS[String(u.role).toLowerCase()] || u.role }));
    const vis = itens.filter((i) => !q || norm(`${i.txt} ${i.sub}`).includes(q));
    const todos = vis.length && vis.every((i) => S.sel.has(i.id));
    const alguns = vis.some((i) => S.sel.has(i.id));
    return `
      <section class="pe-painel pe-esq">
        <header class="pe-titulo"><span class="material-symbols-outlined">${S.modo === "perfis" ? "badge" : "group"}</span>${S.modo === "perfis" ? "Perfis" : "Utilizadores"}</header>
        ${fixo ? "" : `<div class="pe-modos">${[["perfis", "Por perfil"], ["utilizadores", "Por utilizador"]].map(([k, l]) => `<button type="button" class="${S.modo === k ? "on" : ""}" data-pe-modo="${k}">${l}</button>`).join("")}</div>`}
        <div class="pe-caixa">
          <div class="pe-pesq"><input type="search" data-pe-q="esq" placeholder="Pesquisar ${S.modo === "perfis" ? "perfis" : "utilizadores"}" value="${esc(S.qEsq)}"></div>
          <div class="pe-cab"><span>${S.modo === "perfis" ? "Perfil" : "Utilizador"}</span></div>
          <div class="pe-lista">
            <label class="pe-item pe-todos"><input type="checkbox" data-pe-todos ${todos ? "checked" : ""} ${!todos && alguns ? "data-meio" : ""}><span>(${vis.length} ${S.modo === "perfis" ? "perfis" : "utilizadores"})</span></label>
            ${vis.map((i) => `<label class="pe-item"><input type="checkbox" data-pe-sel="${esc(i.id)}" ${S.sel.has(i.id) ? "checked" : ""}><span>${esc(i.txt)}</span>${i.sub ? `<small>${esc(i.sub)}</small>` : ""}${S.pendente.has(i.id) ? `<b class="pe-pend" title="Alterações por guardar">${S.pendente.get(i.id).size}</b>` : ""}</label>`).join("") || `<p class="pe-vazio">Nada encontrado.</p>`}
          </div>
        </div>
        <p class="pe-nota">${S.sel.size} selecionado(s)</p>
      </section>`;
  }

  function colunaPerfil(chave) {
    if (S.modo === "perfis") {
      const vals = [...new Set(alvos().map((a) => valor(a, chave)))];
      if (vals.length !== 1) return `<span class="pe-niv pe-niv--var">varia</span>`;
      const [l, t] = NIVEL[vals[0]] || ["—", ""];
      return `<span class="pe-niv pe-niv--${t}">${l}</span>`;
    }
    const A = alvos().filter((x) => S.userPerms.has(x));
    if (!A.length) return "";
    const vals = [...new Set(A.map((a) => valorPerfil(a, chave)))];
    const exc = A.filter((a) => valor(a, chave) !== "inherit");
    const parc = A.map((a) => valor(a, chave)).filter((v) => v === "own" || v === "view");
    const base = vals.length !== 1 ? `<span class="pe-niv pe-niv--var">varia</span>` : (() => {
      const [l, t] = NIVEL[vals[0]] || ["—", ""];
      return `<span class="pe-niv pe-niv--${t}">${l}</span>`;
    })();
    return `${exc.length ? "" : "(*) "}${base}${parc.length ? ` <span class="pe-niv pe-niv--parc" title="Exceção parcial">exceção: ${esc(NIVEL[parc[0]][0])}</span>` : ""}`;
  }

  function linha(n, nivel, visiveis) {
    const ch = folhas(n).map((f) => f.chave);
    if (visiveis && !ch.some((k) => visiveis.has(k))) return "";
    const aberto = S.abertos.has(n.id) || (S.qDir && n.filhos);
    const p = estadoCaixa(ch, "true");
    const ng = estadoCaixa(ch, "false");
    const pend = alvos().some((a) => ch.some((k) => pendenteEm(a, k)));
    const caixa = (e, v) => `<input type="checkbox" data-pe-set="${v}" data-pe-no="${esc(n.id)}" ${e.on ? "checked" : ""} ${e.meio ? "data-meio" : ""} ${e.vazio ? "disabled" : ""}>`;
    const seta = n.filhos ? `<button type="button" class="pe-seta${aberto ? " on" : ""}" data-pe-abre="${esc(n.id)}" aria-label="${aberto ? "Recolher" : "Expandir"}"><span class="material-symbols-outlined">${aberto ? "expand_circle_down" : "arrow_circle_right"}</span></button>` : `<span class="pe-seta pe-seta--f"></span>`;
    const desc = n.chave ? `<span class="pe-cod">${esc(n.chave)}</span> ${esc(n.label)}` : `${n.codigo ? `<span class="pe-cod">${esc(n.codigo)}</span> ` : ""}${esc(n.label)}`;
    let h = `<tr class="pe-l pe-l--${n.filhos ? "g" : "f"}${pend ? " pe-l--pend" : ""}">
      <td class="pe-desc" style="padding-left:${0.5 + nivel * 1.35}rem">${seta}<span>${desc}</span></td>
      <td class="pe-c">${caixa(p, "true")}</td>
      <td class="pe-c">${caixa(ng, "false")}</td>
      <td class="pe-perfil">${n.chave ? colunaPerfil(n.chave) : ""}</td></tr>`;
    if (n.filhos && aberto) h += n.filhos.map((f) => linha(f, nivel + 1, visiveis)).join("");
    return h;
  }

  function painelDireito() {
    const q = norm(S.qDir);
    const visiveis = q ? new Set(S.arvore.flatMap(folhas).filter((f) => norm(`${f.chave} ${f.label}`).includes(q) || S.arvore.some((g) => folhas(g).includes(f) && norm(`${g.label} ${g.codigo}`).includes(q))).map((f) => f.chave)) : null;
    const raiz = { id: "*", label: "Todas as áreas", filhos: S.arvore };
    const semSel = !S.sel.size;
    return `
      <section class="pe-painel pe-dir">
        <header class="pe-titulo"><span class="material-symbols-outlined">account_tree</span>Áreas e Permissões</header>
        <div class="pe-caixa">
          <div class="pe-pesq"><input type="search" data-pe-q="dir" placeholder="Pesquisar áreas, ações ou códigos" value="${esc(S.qDir)}">
            <span class="pe-ferr"><button type="button" data-pe-tudo="abrir" title="Expandir tudo"><span class="material-symbols-outlined">unfold_more</span></button><button type="button" data-pe-tudo="fechar" title="Recolher tudo"><span class="material-symbols-outlined">unfold_less</span></button></span></div>
          <div class="pe-tabela">
            ${S.aCarregar ? `<p class="pe-vazio">A carregar…</p>` : semSel ? `<p class="pe-vazio">Escolha ${S.modo === "perfis" ? "um ou mais perfis" : "um ou mais utilizadores"} à esquerda.</p>` : `
            <table>
              <thead><tr><th>Descrição</th><th class="pe-c">Permitir</th><th class="pe-c">Negar</th><th>${S.modo === "perfis" ? "Valor atual" : "Perfil"}</th></tr></thead>
              <tbody>${linha(raiz, 0, visiveis)}</tbody>
            </table>`}
          </div>
        </div>
        <p class="pe-nota">${S.modo === "perfis" ? "Permitir / Negar definem o valor do perfil. «Só os meus» e «Só leitura» mostram-se no valor atual." : "(*) Com perfil atribuído — sem exceção, vale o valor do perfil. Marcar Permitir ou Negar cria uma exceção; desmarcar volta a herdar."}</p>
      </section>`;
  }

  function desenhar() {
    const tp = totalPendente();
    host.innerHTML = `
      <div class="pe">
        <div class="pe-corpo">${painelEsquerdo()}${painelDireito()}</div>
        <footer class="pe-rodape">
          <span class="pe-info">${tp ? `<b>${tp}</b> alteração(ões) por guardar em ${S.pendente.size} ${S.modo === "perfis" ? "perfil(is)" : "utilizador(es)"}` : "Sem alterações por guardar."}</span>
          <button type="button" class="pe-btn" data-pe-desfazer ${tp ? "" : "disabled"}>Desfazer</button>
          <button type="button" class="pe-btn pe-btn--pri" data-pe-gravar ${tp && !S.aGravar ? "" : "disabled"}>${S.aGravar ? "A guardar…" : "Guardar alterações"}</button>
        </footer>
      </div>`;
    host.querySelectorAll("input[data-meio]").forEach((i) => (i.indeterminate = true));
  }

  // ─── Gravação ──────────────────────────────────────────────────────────────
  async function gravar() {
    if (!totalPendente() || S.aGravar) return;
    S.aGravar = true;
    desenhar();
    const erros = [];
    let aplicadas = 0;
    for (const [alvo, m] of S.pendente) {
      const items = [...m].map(([k, allowed]) => {
        const [module, action] = k.split(":");
        return { module, action, allowed };
      });
      try {
        const url = S.modo === "perfis" ? `/permissions/roles/${encodeURIComponent(alvo)}/bulk` : `/permissions/users/${encodeURIComponent(alvo)}/bulk`;
        const r = await apiRequest(url, { method: "PUT", body: { items } });
        aplicadas += r.applied || 0;
        (r.rejected || []).forEach((x) => erros.push(`${ROLE_LABELS[alvo] || alvo}: ${x.module}:${x.action} protegido`));
      } catch (e) {
        const nome = S.modo === "perfis" ? ROLE_LABELS[alvo] : nomeUser(S.utilizadores.find((u) => u.id === alvo) || { email: alvo });
        erros.push(`${nome}: ${e.message}`);
      }
    }
    S.pendente.clear();
    S.userPerms.clear();
    S.aGravar = false;
    if (aplicadas) toast(`${aplicadas} permissão(ões) gravada(s).`);
    if (erros.length) toast(erros.slice(0, 3).join(" · "), { type: "error" });
    await recarregar();
    aoGravar?.();
  }

  // ─── Eventos ───────────────────────────────────────────────────────────────
  host.addEventListener("click", async (e) => {
    const t = e.target;
    const modoB = t.closest("[data-pe-modo]");
    if (modoB && modoB.dataset.peModo !== S.modo) {
      if (totalPendente() && !confirm("Tem alterações por guardar. Mudar e descartá-las?")) return;
      S.modo = modoB.dataset.peModo;
      S.sel.clear();
      S.pendente.clear();
      S.qEsq = "";
      return recarregar();
    }
    const abre = t.closest("[data-pe-abre]");
    if (abre) {
      const id = abre.dataset.peAbre;
      if (S.abertos.has(id)) S.abertos.delete(id);
      else S.abertos.add(id);
      return desenhar();
    }
    const tudo = t.closest("[data-pe-tudo]");
    if (tudo) {
      if (tudo.dataset.peTudo === "abrir") {
        S.abertos = new Set(["*"]);
        S.arvore.forEach((g) => {
          S.abertos.add(g.id);
          g.filhos.forEach((f) => S.abertos.add(f.id));
        });
      } else S.abertos = new Set(["*"]);
      return desenhar();
    }
    if (t.closest("[data-pe-gravar]")) return gravar();
    if (t.closest("[data-pe-desfazer]")) {
      S.pendente.clear();
      return desenhar();
    }
  });

  host.addEventListener("change", async (e) => {
    const t = e.target;
    if (t.matches("[data-pe-sel]")) {
      const id = t.dataset.peSel;
      if (t.checked) S.sel.add(id);
      else S.sel.delete(id);
      if (S.modo === "utilizadores" && t.checked) {
        S.aCarregar = true;
        desenhar();
        await carregarUtilizadores([id]);
        S.aCarregar = false;
      }
      return desenhar();
    }
    if (t.matches("[data-pe-todos]")) {
      const q = norm(S.qEsq);
      const ids = S.modo === "perfis" ? ROLES.filter((r) => !q || norm(ROLE_LABELS[r]).includes(q)) : S.utilizadores.filter((u) => !q || norm(`${nomeUser(u)} ${u.role}`).includes(q)).map((u) => u.id);
      if (t.checked) ids.forEach((id) => S.sel.add(id));
      else ids.forEach((id) => S.sel.delete(id));
      if (S.modo === "utilizadores" && t.checked) {
        S.aCarregar = true;
        desenhar();
        await carregarUtilizadores(ids);
        S.aCarregar = false;
      }
      return desenhar();
    }
    if (t.matches("[data-pe-set]")) {
      const no = t.dataset.peNo;
      const achar = (n) => (n.id === no ? n : (n.filhos || []).map(achar).find(Boolean));
      const n = no === "*" ? { filhos: S.arvore } : S.arvore.map(achar).find(Boolean);
      if (!n) return;
      return marcar(folhas(n).map((f) => f.chave), t.dataset.peSet);
    }
  });

  host.addEventListener("input", (e) => {
    const q = e.target.dataset?.peQ;
    if (!q) return;
    const pos = e.target.selectionStart;
    if (q === "esq") S.qEsq = e.target.value;
    else S.qDir = e.target.value;
    desenhar();
    const n = host.querySelector(`[data-pe-q="${q}"]`);
    n?.focus();
    n?.setSelectionRange(pos, pos);
  });

  recarregar();
  return { recarregar, temPendentes: () => totalPendente() > 0 };
}
