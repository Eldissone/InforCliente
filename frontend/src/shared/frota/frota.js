/**
 * Área Frota — o `NAV_FROTA` do protótipo (V1–V13), num só módulo:
 * cada página escolhe a vista (`meta.vista`) e todas leem `GET /fleet/bootstrap`.
 *
 *   painel  V1 Painel da Frota        alertas  V2 Alertas
 *   viaturas V3 Viaturas e Equipamentos  motoristas V4 Motoristas
 *   abastecimentos V5 · manutencoes V6 · planos V7 · ocorrencias V8
 *   documentos V9 · seguros V10 · custos V13 Custos por Viatura
 *
 * Permissões: `frota:view` para ver; `frota:create` / `frota:edit` / `frota:delete`
 * mostram os botões (o backend volta a verificar).
 */

import { apiRequest, apiUpload, getAssetUrl } from "../../services/api.js";
import { toast } from "../ui.js";
import { abrirPainel } from "./painel.js";
import { can } from "../permissions.js";
import { esc, fmt, fmt0, fmtData, kpis, vazio, erro } from "../finance/f2Ui.js";
import { norm, select, pesquisa, chip } from "../compras/ui.js";

const root = () => document.getElementById("financeRoot");
const S = { vista: "painel", d: null, ov: null, custos: null, erro: null, q: "", v: "", e: "", de: "", ate: "", so: "", g: "", mes: "", per: "mes" };

const urlOverview = () => `/fleet/overview?${new URLSearchParams({ mes: S.mes, grupo: S.g, per: S.per })}`;
async function recarregarPainel() {
  S.ov = await apiRequest(urlOverview());
  desenhar();
}

const pode = (a) => can("frota", a);
const pill = (txt, tom) => `<span class="fcal-pill fcal-pill--${tom === "neu" ? "slate" : tom}">${esc(txt)}</span>`;
const TOM_ESTADO = { Operacional: "good", "Em obra": "good", "Em manutenção": "warn", Avariada: "bad", Acidentada: "bad", Parada: "warn", "Em reserva": "slate", Vendida: "slate", Abatida: "slate" };
const TOM_GRAV = { Baixa: "slate", Média: "warn", Alta: "bad", Crítica: "bad" };
const FECHADA = ["Resolvida", "Arquivada"];
const un = (v) => (v?.unit === "HORAS" ? "h" : "km");
const num = (x) => (x === null || x === undefined || x === "" ? "—" : fmt0(x));

const vById = (id) => S.d?.viaturas.find((v) => v.id === id);
const mById = (id) => S.d?.motoristas.find((m) => m.id === id);
const vLbl = (v) => (v ? [v.plate, [v.brand, v.model].filter(Boolean).join(" ")].filter(Boolean).join(" · ") : "—");
const vMat = (id) => vById(id)?.plate || "—";
const obraLbl = (id) => {
  const o = S.d?.obras.find((x) => x.id === id);
  return o ? [o.code, o.name].filter(Boolean).join(" · ") : "";
};
const ativa = (v) => v.active !== false && !["Vendida", "Abatida"].includes(v.status);

// ─── Formulários ──────────────────────────────────────────────────────────────
// Alinhados com o protótipo (v699): ENT.fmot / fab / fint / focr / fdoc, FXDRAW.frota e FXDRAW.seg.
// Um campo é { k, l, t, opts, req, full, ph, hint, mostrar(v), reqSe(v) }; `{ sec }` abre uma secção;
// `{ t: "calc", html(v) }` é um quadro calculado; `{ t: "html", html }` é conteúdo fixo.

const optsViaturas = (cur) => [["", "— escolher viatura —"], ...S.d.viaturas.filter((v) => ativa(v) || v.id === cur).map((v) => [v.id, vLbl(v)])];
const optsMotoristas = (cur) => [["", "— sem motorista —"], ...S.d.motoristas.filter((m) => m.status !== "Inativo" || m.id === cur).map((m) => [m.id, m.name])];
const optsObras = () => [["", "— sem obra —"], ...S.d.obras.map((o) => [o.id, [o.code, o.name].filter(Boolean).join(" · ")])];
const lista = (a) => a.map((x) => (Array.isArray(x) ? x : [x, x]));
const simNao = [["Não", "Não"], ["Sim", "Sim"]];
const nr = (x) => (x === "" || x === null || x === undefined ? null : Number(String(x).replace(",", ".")));
const kz = (x) => fmt(x);

/** Valor de um campo, incluindo os da ficha (`details.cor`). */
function valorDe(o, k) {
  if (k.startsWith("details.")) return (o.details || {})[k.slice(8)];
  return o[k];
}

function campoHtml(f, o) {
  if (f.t === "calc") return `<div class="finance-field finance-field--full" data-calc="${esc(f.k)}"></div>`;
  if (f.t === "html") return `<div class="finance-field finance-field--full">${f.html}</div>`;
  const id = `ff_${f.k.replace(".", "_")}`;
  const raw = valorDe(o, f.k);
  const val = raw === null || raw === undefined ? "" : raw;
  const lab = `<label class="finance-label" for="${id}">${esc(f.l)}<b class="fr-req"${f.req ? "" : " hidden"}> *</b></label>`;
  let input;
  if (f.t === "select" || f.t === "sim") {
    const opts = f.t === "sim" ? simNao : f.opts;
    const cur = f.t === "sim" ? (val === true ? "Sim" : "Não") : String(val);
    input = `<select id="${id}" class="finance-input">${opts.map(([v, l]) => `<option value="${esc(v)}"${cur === String(v) ? " selected" : ""}>${esc(l)}</option>`).join("")}</select>`;
  } else if (f.t === "textarea") {
    input = `<textarea id="${id}" class="finance-input" rows="2">${esc(val)}</textarea>`;
  } else if (f.t === "multi") {
    const sel = new Set(Array.isArray(val) ? val : []);
    input = `<div id="${id}" class="fr-multi">${f.opts.length ? f.opts.map(([v, l]) => `<label><input type="checkbox" value="${esc(v)}"${sel.has(v) ? " checked" : ""}> ${esc(l)}</label>`).join("") : `<span class="fx2-mut">${esc(f.vazio || "Sem opções.")}</span>`}</div>`;
  } else {
    const step = f.t === "number" ? ' step="any" min="0"' : "";
    input = `<input id="${id}" class="finance-input" type="${f.t || "text"}"${step} value="${esc(val)}"${f.ph ? ` placeholder="${esc(f.ph)}"` : ""}${f.list ? ` list="${esc(f.list)}"` : ""}>`;
  }
  return `<div class="finance-field${f.full ? " finance-field--full" : ""}" data-campo="${esc(f.k)}">${lab}${input}<small class="fx2-mut" data-hint="${esc(f.k)}">${esc(f.hint || "")}</small></div>`;
}

/** Desenha os campos por secções (as `fxsec` do protótipo). */
function camposHtml(campos, o) {
  let h = "";
  let aberta = false;
  const fecha = () => (aberta ? "</div></section>" : "");
  if (!campos[0]?.sec) {
    h += `<section class="fx2-blk fr-sec"><div class="finance-form-grid finance-form-grid--2">`;
    aberta = true;
  }
  for (const f of campos) {
    if (f.sec) {
      h += fecha();
      h += `<section class="fx2-blk fr-sec" data-secao="${esc(f.id || f.sec)}"><h3>${esc(f.sec)}</h3>${f.nota ? `<p class="fx2-mut" style="margin:-.25rem 0 .5rem">${esc(f.nota)}</p>` : ""}<div class="finance-form-grid finance-form-grid--2">`;
      aberta = true;
      continue;
    }
    h += campoHtml(f, o);
  }
  return h + fecha();
}

function lerCampos(panel, campos) {
  const body = {};
  for (const f of campos) {
    if (!f.k || f.t === "calc" || f.t === "html") continue;
    const el = panel.querySelector(`#ff_${f.k.replace(".", "_")}`);
    if (!el) continue;
    if (f.t === "sim") body[f.k] = el.value === "Sim";
    else if (f.t === "multi") body[f.k] = [...el.querySelectorAll("input:checked")].map((i) => i.value);
    else body[f.k] = el.value.trim();
  }
  return body;
}

/** Junta os campos `details.x` num objeto `details`. */
function juntarFicha(body) {
  const det = {};
  Object.keys(body).forEach((k) => {
    if (!k.startsWith("details.")) return;
    det[k.slice(8)] = body[k];
    delete body[k];
  });
  if (Object.keys(det).length) body.details = det;
  return body;
}

// ─── Ficheiros (fotografias e anexos) ─────────────────────────────────────────

const eImagem = (a) => /^image\//i.test(a?.tipo || "") || /\.(png|jpe?g|webp|gif)$/i.test(a?.url || a?.nome || "");

function anexosHtml(titulo, ajuda, o) {
  const L = Array.isArray(o.attachments) ? o.attachments : [];
  return `<section class="fx2-blk fr-sec"><h3>${esc(titulo)}</h3>
    <div class="fr-anexos">${L.map((a) => `<span class="fr-anexo">${eImagem(a) ? `<img src="${esc(getAssetUrl(a.url) || "")}" alt="">` : `<span class="material-symbols-outlined">description</span>`}<a href="${esc(getAssetUrl(a.url) || "#")}" target="_blank" rel="noopener">${esc(a.nome || "ficheiro")}</a>${o.id && pode("edit") ? `<button type="button" data-fr-anexo-rm="${esc(a.url)}" title="Tirar">✕</button>` : ""}</span>`).join("") || `<span class="fx2-mut">Sem ficheiros.</span>`}</div>
    ${pode(o.id ? "edit" : "create") ? `<label class="fr-enviar"><span class="material-symbols-outlined">upload_file</span> ${esc(ajuda)}<input type="file" data-fr-anexos multiple accept="image/*,application/pdf" hidden></label><span class="fx2-mut" data-fr-anexos-pend></span>` : ""}
  </section>`;
}

function fotosHtml(slots, o, { foto = false } = {}) {
  const P = foto ? { foto: o.photo } : o.photos || {};
  return `<section class="fx2-blk fr-sec"><h3>${foto ? "Fotografia" : "Fotografias (Estado da Viatura)"}</h3>
    <div class="fr-fotos">${slots
      .map(([k, l]) => `<label class="fr-foto" data-fr-slot="${esc(k)}">${P[k] ? `<img src="${esc(getAssetUrl(P[k]) || "")}" alt="">` : `<span class="fr-foto-vazio material-symbols-outlined">add_a_photo</span>`}<b>${esc(l)}</b>${pode(o.id ? "edit" : "create") ? `<input type="file" accept="image/*" hidden data-fr-foto="${esc(k)}"><span class="fx2-mut">${P[k] ? "Substituir" : "Carregar"}</span>` : ""}</label>`)
      .join("")}</div>
    ${foto ? "" : `<p class="fx2-mut" style="margin:.4rem 0 0">A fotografia 3/4 frente fica como imagem da viatura.</p>`}</section>`;
}

/** Liga os ficheiros escolhidos; devolve a função que os envia depois de gravar. */
function ligarFicheiros(panel, col, o) {
  const pend = [];
  panel.addEventListener("change", (e) => {
    const t = e.target;
    if (t.matches("[data-fr-anexos]")) {
      [...t.files].forEach((file) => pend.push({ file }));
      const info = panel.querySelector("[data-fr-anexos-pend]");
      if (info) info.textContent = `${pend.filter((p) => !p.slot).length} ficheiro(s) para enviar ao gravar`;
    }
    if (t.matches("[data-fr-foto]")) {
      const file = t.files[0];
      if (!file) return;
      const slot = t.dataset.frFoto;
      const i = pend.findIndex((p) => p.slot === slot);
      if (i >= 0) pend.splice(i, 1);
      pend.push({ file, slot });
      const box = t.closest(".fr-foto");
      const img = box.querySelector("img") || document.createElement("img");
      img.src = URL.createObjectURL(file);
      box.querySelector(".fr-foto-vazio")?.replaceWith(img);
    }
  });
  panel.addEventListener("click", async (e) => {
    const rm = e.target.closest("[data-fr-anexo-rm]");
    if (!rm || !o.id) return;
    e.preventDefault();
    if (!confirm("Tirar este ficheiro do registo?")) return;
    try {
      await apiRequest(`/fleet/${col}/${o.id}/files`, { method: "DELETE", body: { url: rm.dataset.frAnexoRm } });
      rm.closest(".fr-anexo").remove();
      o.attachments = (o.attachments || []).filter((a) => a.url !== rm.dataset.frAnexoRm);
    } catch (er) {
      toast(er.message || "Não foi possível tirar o ficheiro.", { type: "error" });
    }
  });
  return async (id) => {
    for (const p of pend) {
      await apiUpload(`/fleet/${col}/${id}/files`, { file: p.file, fieldName: "file", extraFields: p.slot ? { slot: p.slot } : undefined });
    }
    return pend.length;
  };
}

/**
 * Abre o formulário de um registo. `col` é a colecção da API (vehicles, fuel…).
 * `extraAntes` / `extraHtml`: blocos antes e depois dos ficheiros; `ficheiros(o)`: HTML das fotos / anexos.
 */
function formRegisto({ col, titulo, campos, o = {}, extraHtml = "", ficheiros = null, botoes = "", onRender, prepararCorpo, depois }) {
  const novo = !o.id;
  const podeGravar = novo ? pode("create") : pode("edit");
  abrirPainel({
    title: titulo,
    subtitle: novo ? "Novo registo" : o.code || "",
    primaryLabel: podeGravar ? "Gravar" : "",
    secondaryLabel: "Cancelar",
    dangerLabel: !novo && pode("delete") ? "Apagar" : "",
    contentHtml: `${camposHtml(campos, o)}${extraHtml}${ficheiros ? ficheiros(o) : ""}
      <div class="fr-rodape">${botoes}</div>`,
    onDanger: async ({ close }) => {
      if (!confirm("Apagar este registo? Não se pode desfazer.")) return;
      try {
        await apiRequest(`/fleet/${col}/${o.id}`, { method: "DELETE" });
        close();
        toast("Registo apagado.");
        carregar();
      } catch (e) {
        toast(e.message || "Não foi possível apagar.", { type: "error" });
      }
    },
    onRender: ({ panel, close }) => {
      let enviarFicheiros = async () => 0;
      if (ficheiros) enviarFicheiros = ligarFicheiros(panel, col, o);
      panel._enviarFicheiros = enviarFicheiros;
      if (!podeGravar) panel.querySelectorAll("input, select, textarea").forEach((el) => (el.disabled = true));
      // campos que aparecem conforme os outros, quadros calculados e obrigatórios condicionais
      const atualizar = () => {
        const v = lerCampos(panel, campos);
        for (const f of campos) {
          if (!f.k) continue;
          const box = panel.querySelector(`[data-campo="${f.k}"]`);
          if (box && f.mostrar) box.hidden = !f.mostrar(v, o);
          if (box && f.reqSe) box.querySelector(".fr-req").hidden = !(f.req || f.reqSe(v, o));
          if (f.dica) {
            const h = panel.querySelector(`[data-hint="${f.k}"]`);
            if (h) h.textContent = f.dica(v, o) || f.hint || "";
          }
          if (f.t === "calc") panel.querySelector(`[data-calc="${f.k}"]`).innerHTML = f.html(v, o);
        }
        panel.querySelectorAll("[data-secao]").forEach((sec) => {
          const def = campos.find((f) => f.sec && (f.id || f.sec) === sec.dataset.secao);
          if (def?.mostrar) sec.hidden = !def.mostrar(v, o);
        });
      };
      panel._atualizar = atualizar;
      panel.addEventListener("input", atualizar);
      panel.addEventListener("change", atualizar);
      atualizar();
      onRender?.({ panel, close, atualizar });
    },
    onPrimary: async ({ panel, close }) => {
      let body = lerCampos(panel, campos);
      const v = body;
      const visiveis = campos.filter((f) => f.k && !(f.mostrar && !f.mostrar(v, o)) && !campos.some((s) => s.sec && s.mostrar && !s.mostrar(v, o) && secaoDe(campos, f) === s));
      const falta = visiveis.filter((f) => (f.req || (f.reqSe && f.reqSe(v, o))) && (body[f.k] === "" || body[f.k] === undefined || (Array.isArray(body[f.k]) && !body[f.k].length))).map((f) => f.l);
      if (falta.length) return toast(`Falta preencher: ${falta.join(", ")}.`, { type: "error" });
      // campos escondidos não são gravados (ex.: secção de acidente numa avaria)
      campos.forEach((f) => {
        if (f.k && !visiveis.includes(f) && f.t !== "calc" && f.limparEscondido) delete body[f.k];
      });
      body = juntarFicha(body);
      if (prepararCorpo) body = prepararCorpo(body, panel);
      try {
        const r = await apiRequest(novo ? `/fleet/${col}` : `/fleet/${col}/${o.id}`, { method: novo ? "POST" : "PATCH", body });
        const n = await panel._enviarFicheiros(r.id);
        close();
        toast(`${novo ? `Registo ${r.code || ""} criado` : "Alterações gravadas"}${n ? ` · ${n} ficheiro(s) enviado(s)` : ""}.`);
        await depois?.(r);
        carregar();
      } catch (e) {
        toast(e.message || "Não foi possível gravar.", { type: "error" });
      }
    },
  });
}

/** A secção a que pertence um campo (a última `{ sec }` antes dele). */
function secaoDe(campos, f) {
  let s = null;
  for (const c of campos) {
    if (c.sec) s = c;
    if (c === f) return s;
  }
  return s;
}

const L = () => S.d.listas;

// ─── Viatura / máquina (FXDRAW.frota + v538 + v597 + v664 do protótipo) ──────

function perfilViatura(v) {
  const ano = S.d.hoje.slice(0, 4);
  const linhas = [
    ...S.d.abastecimentos.filter((a) => a.vehicleId === v.id).map((a) => [a.date, Number(a.amount) || 0]),
    ...S.d.intervencoes.filter((i) => i.vehicleId === v.id).map((i) => [i.date, i._total || 0]),
    ...S.d.ocorrencias.filter((x) => x.vehicleId === v.id).map((x) => [x.closedAt || x.date, Number(x.cost) || 0]),
    ...S.d.documentos.filter((d) => d.vehicleId === v.id).map((d) => [d.issueDate || "", Number(d.cost) || 0]),
  ];
  const tot = linhas.reduce((s, x) => s + x[1], 0);
  const tAno = linhas.filter((x) => String(x[0]).slice(0, 4) === ano).reduce((s, x) => s + x[1], 0);
  const cons = S.d.abastecimentos.filter((a) => a.vehicleId === v.id).map((a) => a._calc?.cons).filter((x) => x > 0);
  const nI = S.d.intervencoes.filter((i) => i.vehicleId === v.id).length;
  const nO = S.d.ocorrencias.filter((x) => x.vehicleId === v.id).length;
  const segs = S.d.seguros.filter((s) => (s.vehicleIds || []).includes(v.id));
  return `<section class="fx2-blk fr-sec"><h3 style="display:flex;align-items:center;gap:.5rem">Perfil da Viatura <a class="finance-btn" style="margin-left:auto" href="/frota/custos?viatura=${esc(v.id)}">Custos e histórico</a></h3>
      <div class="fr-perfil">
        <div><span>Custo total</span><b>${kz(tot)}</b></div><div><span>Custo de ${ano}</span><b>${kz(tAno)}</b></div>
        <div><span>Consumo médio</span><b>${cons.length ? `${(cons.reduce((s, x) => s + x, 0) / cons.length).toFixed(1)} L/100` : "—"}</b></div>
        <div><span>Intervenções</span><b>${nI}</b></div><div><span>Ocorrências</span><b>${nO}</b></div>
        <div><span>Manutenção</span><b>${pill(v._planos?.t || "—", v._planos?.k || "neu")}</b></div>
      </div></section>
    <section class="fx2-blk fr-sec"><h3>Seguro</h3>${
      segs.length
        ? `<div class="fx2-tw"><table class="fx2-t"><thead><tr><th>Apólice</th><th>Seguradora</th><th>Coberturas</th><th>Validade</th><th>Estado</th></tr></thead><tbody>${segs.map((s) => `<tr><td><b>${esc(s.policyNumber)}</b></td><td>${esc(s.insurer)}</td><td class="fx2-mut">${esc((s.coverages || []).join(", "))}</td><td>${fmtData(s.startDate)} – ${fmtData(s.endDate)}</td><td>${pill(s._estado[0], s._estado[1])}</td></tr>`).join("")}</tbody></table></div>`
        : `<p class="fx2-mut">Nenhuma apólice cobre esta viatura.</p>`
    }${pode("create") ? `<button type="button" class="finance-btn" data-fr-segnovo="${esc(v.id)}">+ Nova apólice para esta viatura</button>` : ""}</section>`;
}

function formViatura(o = { tipologia: "VIATURA", unit: "KM", ownership: "PROPRIA", status: "Operacional", active: true, maintenancePlans: [], details: {}, photos: {} }) {
  const tipos = [...new Set(S.d.viaturas.map((v) => v.kind).filter(Boolean))].sort();
  const tractores = S.d.viaturas.filter((v) => v.id !== o.id && ativa(v) && v.tipologia !== "TRAILER");
  const T = (v) => v.tipologia || "VIATURA";
  const campos = [
    { sec: "Tipologia e Empresa" },
    { k: "tipologia", l: "Tipologia", t: "select", req: 1, opts: L().tipologias, hint: "Decide a unidade (km ou horas) e o grupo nos filtros" },
    { k: "company", l: "Empresa proprietária", t: "select", opts: lista(["", ...L().empresas]) },
    { k: "details.dataMat", l: "Data da matrícula", t: "date" },
    { k: "details.vendedor", l: "Vendedor / fornecedor" },
    { sec: "Dados da Viatura / Máquina" },
    { k: "kind", l: "Tipo de viatura", req: 1, ph: "PICK-UP, CAMIÃO, AUTOCARRO, FURGÃO…", list: "frTipos" },
    { k: "details.categoria", l: "Categoria", ph: "LIGEIRO CARGA, PASSAGEIROS, PESADOS…", list: "frCategorias" },
    { k: "details.utilizacao", l: "Tipo de utilização", ph: "CARGA GERAL, DISTRIBUIÇÃO, DIRECÇÃO / EXECUTIVO…", list: "frUtilizacoes" },
    { k: "unit", l: "Unidade de utilização", t: "select", opts: L().unidades },
    { k: "plate", l: "Matrícula", req: 1, ph: "ex.: LD-12-34-AB" },
    { k: "brand", l: "Marca", req: 1 },
    { k: "model", l: "Modelo", req: 1 },
    { k: "year", l: "Ano", t: "number" },
    { k: "tankCapacity", l: "Capacidade do depósito (L)", t: "number" },
    { k: "refConsumption", l: "Consumo de referência", t: "number", dica: (v) => (v.unit === "HORAS" ? "L/h" : "L/100 km") },
    { k: "odometer", l: "Km / horas atuais", t: "number", dica: (v) => (v.unit === "HORAS" ? "horas atuais" : "km atuais") },
    { k: "acquisitionValue", l: "Valor de aquisição (Kz)", t: "number" },
    { k: "ownership", l: "Propriedade", t: "select", opts: L().propriedades },
    { k: "assignedTo", l: "Atribuída a", ph: "SEDE, OBRA, DIRECÇÃO…" },
    { k: "projectId", l: "Obra", t: "select", opts: optsObras(), mostrar: (v) => /OBRA/i.test(v.assignedTo || "") || Boolean(v.projectId) },
    { sec: "Estado, Identificação e Motorista" },
    { k: "status", l: "Estado da viatura", t: "select", req: 1, opts: lista(L().estadosViatura) },
    { k: "driverId", l: "Motorista habitual", t: "select", opts: optsMotoristas(o.driverId) },
    { k: "fuel", l: "Combustível", t: "select", opts: lista(["", ...L().combustiveis]) },
    { k: "details.caixa", l: "Caixa", t: "select", opts: lista(["", ...L().caixas]) },
    { k: "details.cor", l: "Cor" },
    { k: "details.vin", l: "N.º de chassis / VIN" },
    { k: "details.motor", l: "N.º do motor" },
    { k: "details.versao", l: "Versão" },
    { k: "details.cilindrada", l: "Cilindrada (cc)", t: "number" },
    { k: "details.potencia", l: "Potência (cv)", t: "number", mostrar: (v) => v.tipologia !== "TRAILER" },
    { k: "details.dataEntrada", l: "Data de entrada na frota", t: "date" },
    { k: "details.kmInicial", l: "Km inicial", t: "number" },
    { k: "details.base", l: "Base / localização", ph: "ex.: POLIS, LUANDA" },
    { k: "details.departamento", l: "Departamento", ph: "ex.: OPERAÇÕES" },
    { sec: "Trailer, Eixos e Pneus" },
    { k: "details.tractorId", l: "Atrelado a (tractor)", t: "select", opts: [["", "— nenhum —"], ...tractores.map((v) => [v.id, vLbl(v)])], mostrar: (v) => v.tipologia === "TRAILER" },
    { k: "details.eixos", l: "Configuração de eixos", t: "select", full: 1, opts: [["", "Automático (pela tipologia)"], ...L().eixos] },
    { k: "details.suplentes", l: "Pneus suplentes", t: "number", ph: "1" },
    { sec: "Ficha Técnica Completa" },
    { k: "details.tracao", l: "Tração", t: "select", opts: lista(["", ...L().tracao]), mostrar: (v) => v.tipologia !== "TRAILER" },
    { k: "details.lugares", l: "Lugares", t: "number", mostrar: (v) => v.tipologia === "VIATURA" },
    { k: "details.pbt", l: "Peso bruto (kg)", t: "number" },
    { k: "details.tara", l: "Tara (kg)", t: "number" },
    { k: "details.carga", l: "Carga útil (kg)", t: "number" },
    { k: "details.capac", l: "Capacidade / equipamento", ph: "ex.: 3 t a 4 m, 250 kVA", mostrar: (v) => v.tipologia === "EQUIPAMENTO" || v.tipologia === "MAQUINA" },
    { k: "details.dim", l: "Dimensões C × L × A (m)", ph: "ex.: 5,3 × 1,85 × 1,8" },
    { sec: "Pneus e Jantes" },
    { k: "details.pnF", l: "Medida pneus frente", ph: "ex.: 265/65 R17" },
    { k: "details.pnT", l: "Medida pneus trás", ph: "ex.: 265/65 R17" },
    { k: "details.pnMarca", l: "Marca dos pneus" },
    { k: "details.jante", l: "Jante", t: "select", opts: lista(["", ...L().jantes]) },
    { k: "details.janteMed", l: "Medida da jante", ph: "ex.: 17 × 7,5J" },
    { k: "details.furos", l: "Fixação (furos / PCD)", ph: "ex.: 6 × 139,7" },
    { k: "details.prF", l: "Pressão frente (bar)", ph: "ex.: 2,4" },
    { k: "details.prT", l: "Pressão trás (bar)", ph: "ex.: 2,6" },
    { sec: "Segurança e Equipamento" },
    { k: "details.gps", l: "Rastreador / GPS", ph: "empresa e n.º" },
    { k: "details.extintor", l: "Extintor — validade", t: "date" },
    { k: "details.kit", l: "Kit de segurança", ph: "triângulo, colete, macaco, chave de rodas…", full: 1 },
    { k: "notes", l: "Observações", t: "textarea", full: 1 },
  ];
  const planos = (o.maintenancePlans || []).slice();
  const linhaPlano = (p = {}) => `<tr data-plano="${esc(p.id || "")}">
      <td><input class="finance-input" data-p="nome" value="${esc(p.nome || "")}" placeholder="REVISÃO"></td>
      <td><input class="finance-input" data-p="km" type="number" min="0" value="${esc(p.km ?? "")}" placeholder="10000"></td>
      <td><input class="finance-input" data-p="meses" type="number" min="0" value="${esc(p.meses ?? "")}" placeholder="12"></td>
      <td><input class="finance-input" data-p="ultKm" type="number" min="0" value="${esc(p.ultKm ?? "")}"></td>
      <td><input class="finance-input" data-p="ultData" type="date" value="${esc(p.ultData || "")}"></td>
      <td><button type="button" class="finance-btn" data-p-rm title="Remover">✕</button></td></tr>`;
  const extraHtml = `<datalist id="frTipos">${tipos.map((t) => `<option value="${esc(t)}">`).join("")}</datalist>
    <datalist id="frCategorias">${[...new Set(S.d.viaturas.map((v) => v.details?.categoria).filter(Boolean))].sort().map((t) => `<option value="${esc(t)}">`).join("")}</datalist>
    <datalist id="frUtilizacoes">${[...new Set(S.d.viaturas.map((v) => v.details?.utilizacao).filter(Boolean))].sort().map((t) => `<option value="${esc(t)}">`).join("")}</datalist>
    <section class="fx2-blk fr-sec"><h3>Manutenção — Planos Preventivos</h3>
      <p class="fx2-mut" style="margin:0 0 .5rem">Ex.: revisão a cada 10 000 km ou 12 meses. A intervenção que cumpre o plano atualiza a última execução.</p>
      <div class="fx2-tw"><table class="fx2-t"><thead><tr><th>Plano</th><th>Cada (km / h)</th><th>Cada (meses)</th><th>Última (km / h)</th><th>Última (data)</th><th></th></tr></thead>
      <tbody data-planos>${planos.map(linhaPlano).join("")}</tbody></table></div>
      <button type="button" class="finance-btn" data-p-add style="margin-top:.5rem">+ Plano</button></section>
    ${o.id ? perfilViatura(o) : `<section class="fx2-blk fr-sec"><h3>Seguro</h3><p class="fx2-mut">Grave a viatura e depois associe-a a uma apólice.</p></section>`}`;
  formRegisto({
    col: "vehicles",
    titulo: o.id ? `${o.code} · ${vLbl(o)}` : "Nova Viatura / Equipamento",
    campos,
    o: { ...o, tipologia: T(o) },
    extraHtml,
    ficheiros: (x) => fotosHtml(L().fotos, x) + anexosHtml("Documentos", "Juntar livrete, título, fotografias… (imagens ou PDF)", x),
    onRender: ({ panel, close }) => {
      const tb = panel.querySelector("[data-planos]");
      panel.querySelector("[data-p-add]").addEventListener("click", () => tb.insertAdjacentHTML("beforeend", linhaPlano()));
      tb.addEventListener("click", (e) => e.target.closest("[data-p-rm]")?.closest("tr").remove());
      // máquinas e equipamentos contam horas
      const tip = panel.querySelector("#ff_tipologia");
      tip.addEventListener("change", () => {
        if (["MAQUINA", "EQUIPAMENTO"].includes(tip.value) && !o.id) panel.querySelector("#ff_unit").value = "HORAS";
        if (!["MAQUINA", "EQUIPAMENTO"].includes(tip.value) && !o.id) panel.querySelector("#ff_unit").value = "KM";
      });
      panel.querySelector("[data-fr-segnovo]")?.addEventListener("click", () => {
        close();
        formSeguro(null, o.id);
      });
    },
    prepararCorpo: (body, panel) => {
      body.maintenancePlans = [...panel.querySelectorAll("[data-plano]")].map((tr) => {
        const g = (k) => tr.querySelector(`[data-p="${k}"]`).value.trim();
        return { id: tr.dataset.plano || undefined, nome: g("nome"), km: g("km"), meses: g("meses"), ultKm: g("ultKm"), ultData: g("ultData") };
      });
      return body;
    },
  });
}

// ─── Motorista (ENT.fmot + v664 fotografia) ───────────────────────────────────

/** O KPI de Conservação do motorista (protótipo v656). */
function kpiPill(k) {
  if (!k || !k.cls) return `<span class="fx2-mut">sem dados</span>`;
  return `<span title="${esc(`Higiene ${k.hi ?? "—"} / ${k.he ?? "—"} · acidentes ${k.ac} · multas ${k.mu} · uso indevido/danos ${k.uso} · consumo fora do normal ${k.ca} · faltas na receção ${k.fal}`)}">${pill(`${k.sc} · ${k.cls}`, k.tom)}</span>`;
}

function formMotorista(o = { status: "Ativo", licenseCategory: "B" }) {
  // Plano v746 Frota fase 2 (protótipo v656): Histórico e KPI do Motorista
  const hist = () => {
    if (!o.id) return "";
    const k = o._kpi || {};
    const V = S.d.viaturas.filter((v) => v.driverId === o.id).map((v) => v.plate);
    const nt = (v) => (v ? v.toLocaleString("pt-PT", { maximumFractionDigits: 1 }) : "—");
    const H = o._hist || [];
    return `<section class="fx2-blk fr-sec"><h3>Histórico e KPI do Motorista</h3>
      <p style="margin:0 0 .5rem">${kpiPill(k)} <span class="fx2-mut">· ${k.nI || 0} receção(ões) na oficina · higiene interior ${nt(k.hi)}/5 · exterior ${nt(k.he)}/5 · ${k.ac || 0} acidente(s) · ${k.mu || 0} multa(s) · ${k.uso || 0} uso indevido / danos · ${k.ca || 0} consumo(s) fora do normal · ${k.fal || 0} falta(s) na receção${V.length ? ` · motorista habitual de ${esc(V.join(", "))}` : ""}</span></p>
      ${
        H.length
          ? `<div class="fx2-tw"><table class="fx2-t"><thead><tr><th>Data</th><th>Viatura</th><th>Registo</th><th>Detalhe</th></tr></thead><tbody>${H.map(
              (h) => `<tr><td>${fmtData(h.d)}</td><td>${esc(vMat(h.vehicleId) || "")}</td><td>${h.abre?.[0] === "ot" ? `<a href="/frota/ordens?ot=${esc(h.abre[1])}">${esc(h.tipo)}</a>` : esc(h.tipo)}</td><td class="fx2-mut">${esc(h.det)}</td></tr>`
            ).join("")}</tbody></table></div>`
          : `<p class="fx2-mut">Sem registos.</p>`
      }
      <p class="fcal-nota">O KPI parte de 100: a higiene média nas receções da oficina soma ou tira; tiram-se 15 por acidente, 10 por multa, 8 por uso indevido ou danos, 5 por consumo fora do normal e 2 por cada falta ou dano encontrado na receção.</p></section>`;
  };
  formRegisto({
    col: "drivers",
    titulo: o.id ? `${o.code} · ${o.name}` : "Novo Motorista",
    o,
    campos: [
      { sec: "Motorista" },
      { k: "name", l: "Nome", req: 1, full: 1 },
      { k: "phone", l: "Telefone" },
      { k: "status", l: "Estado", t: "select", opts: lista(["Ativo", "Inativo"]) },
      { k: "licenseNumber", l: "N.º da carta de condução" },
      { k: "licenseCategory", l: "Categoria", t: "select", opts: lista(L().categoriasCarta) },
      { k: "licenseExpiry", l: "Validade da carta", t: "date" },
      { k: "department", l: "Departamento" },
      { k: "projectId", l: "Obra", t: "select", opts: optsObras() },
      { k: "notes", l: "Observações", t: "textarea", full: 1 },
    ],
    extraHtml: hist(),
    ficheiros: (x) => fotosHtml([["foto", "Fotografia do motorista"]], x, { foto: true }) + anexosHtml("Documentos", "Cópia da carta, BI, outros", x),
  });
}

// ─── Abastecimento (ENT.fab) ──────────────────────────────────────────────────

/** O abastecimento anterior da mesma viatura (pela data e hora). */
function abastAnterior(v) {
  if (!v.vehicleId) return null;
  const chave = `${v.date || ""}${v.time || "~"}`;
  return S.d.abastecimentos
    .filter((a) => a.vehicleId === v.vehicleId && a.id !== v._id && a.odometer !== null && `${a.date}${a.time || ""}` <= chave)
    .sort((a, b) => `${a.date}${a.time || ""}`.localeCompare(`${b.date}${b.time || ""}`) || a.odometer - b.odometer)
    .slice(-1)[0];
}

function analiseAbast(v) {
  const viat = vById(v.vehicleId);
  const pr = abastAnterior(v);
  const km = nr(v.odometer);
  const lt = nr(v.liters);
  const valor = nr(v.amount) ?? (lt && nr(v.pricePerLiter) ? lt * nr(v.pricePerLiter) : null);
  const perc = pr && km !== null ? km - Number(pr.odometer) : null;
  const cons = perc > 0 && lt ? (lt / perc) * 100 : null;
  const W = [];
  if (perc !== null && perc < 0) W.push(["bad", `Os km (${fmt0(km)}) são inferiores aos do abastecimento anterior (${fmt0(pr.odometer)} em ${fmtData(pr.date)}). Escreva a justificação.`]);
  if (viat && Number(viat.tankCapacity) > 0 && lt > Number(viat.tankCapacity) * 1.05) W.push(["warn", `Litros acima da capacidade do depósito (${fmt0(viat.tankCapacity)} L).`]);
  if (cons && viat && Number(viat.refConsumption) > 0 && (cons > viat.refConsumption * 1.3 || cons < viat.refConsumption * 0.7)) W.push(["warn", `Consumo de ${cons.toFixed(1)} L/100 km, fora da referência da viatura (${Number(viat.refConsumption).toFixed(1)}).`]);
  return { pr, perc, cons, valor, W, mau: W.some((w) => w[0] === "bad") };
}

function formAbastecimento(o) {
  o = o || { date: S.d.hoje, vehicleId: S.v || "", fuelType: "Gasóleo", fullTank: true, paymentMethod: "Cartão de Combustível" };
  formRegisto({
    col: "fuel",
    titulo: o.id ? `${o.code} · ${vMat(o.vehicleId)}` : "Novo Abastecimento",
    o,
    campos: [
      { sec: "Abastecimento" },
      { k: "vehicleId", l: "Viatura", t: "select", req: 1, opts: optsViaturas(o.vehicleId) },
      { k: "driverId", l: "Motorista", t: "select", opts: optsMotoristas(o.driverId) },
      { k: "date", l: "Data", t: "date", req: 1 },
      { k: "time", l: "Hora", t: "time" },
      {
        k: "odometer", l: "Km da viatura", t: "number", req: 1,
        dica: (v) => {
          const pr = abastAnterior({ ...v, _id: o.id });
          const viat = vById(v.vehicleId);
          return pr ? `anterior: ${fmt0(pr.odometer)} em ${fmtData(pr.date)}` : viat?.odometer !== null && viat?.odometer !== undefined ? `atual na ficha: ${fmt0(viat.odometer)}` : "";
        },
      },
      { k: "liters", l: "Litros", t: "number", req: 1 },
      { k: "pricePerLiter", l: "Preço por litro (Kz)", t: "number" },
      { k: "amount", l: "Valor total (Kz)", t: "number", dica: (v) => (!v.amount && nr(v.liters) && nr(v.pricePerLiter) ? `= ${kz(nr(v.liters) * nr(v.pricePerLiter))} (litros × preço)` : "") },
      { k: "fuelType", l: "Combustível", t: "select", opts: lista(L().combustiveis) },
      { k: "fullTank", l: "Depósito cheio", t: "sim" },
      { k: "station", l: "Posto" },
      { k: "paymentMethod", l: "Pagamento", t: "select", opts: lista(L().pagamentos) },
      { k: "receipt", l: "N.º do recibo" },
      { k: "projectId", l: "Obra", t: "select", opts: optsObras() },
      { sec: "Requisição de Fundos" },
      {
        k: "purchaseOrderId", l: "Requisição de combustível ligada", t: "select", full: 1,
        opts: [["", "— nenhuma (pago pelo motorista / outro) —"], ...(o.purchaseOrderId ? [[o.purchaseOrderId, o.conciliation?.number || "pedido ligado"]] : [])],
        hint: "Fica provisório. Quando o Financeiro pagar e anexar a fatura, fica «Pronto a conciliar»; a frota confere e concilia — passa a definitivo.",
      },
      { k: "notes", l: "Observações", full: 1 },
      {
        k: "_calc", t: "calc",
        html: (v) => {
          const a = analiseAbast({ ...v, _id: o.id });
          const kpi = a.perc !== null || a.cons ? `<div class="fr-perfil"><div><span>Km percorridos</span><b>${a.perc !== null ? fmt0(a.perc) : "—"}</b></div><div><span>Consumo</span><b>${a.cons ? `${a.cons.toFixed(1)} L/100 km` : "—"}</b></div><div><span>Custo por km</span><b>${a.perc > 0 && a.valor ? kz(a.valor / a.perc) : "—"}</b></div></div>` : "";
          const av = a.W.length ? `<div class="fr-avisos">${a.W.map(([t, x]) => `${pill(t === "bad" ? "Atenção" : "Aviso", t)} ${esc(x)}`).join("<br>")}</div>` : "";
          return kpi + av;
        },
      },
      { k: "justification", l: "Justificação", full: 1, mostrar: (v) => analiseAbast({ ...v, _id: o.id }).mau || Boolean(v.justification), reqSe: (v) => analiseAbast({ ...v, _id: o.id }).mau, hint: "ex.: conta-quilómetros substituído" },
    ],
    ficheiros: (x) => anexosHtml("Comprovativo", "Recibo / talão (imagem ou PDF)", x),
    botoes: o.id
      ? o.conciliation?.purchaseOrderId
        ? `<span class="fx2-mut">${pill("Definitivo", "good")} conciliado com <b>${esc(o.conciliation.number || "")}</b> em ${fmtData(o.conciliation.d)} por ${esc(o.conciliation.por || "")}.</span>${pode("edit") ? ` <button type="button" class="finance-btn" data-fr-desconc>Desfazer conciliação</button>` : ""}`
        : `<span class="fx2-mut">${pill("Provisório", "warn")} ainda não conciliado com o pagamento do Financeiro.</span> <a class="finance-btn" href="/frota/conciliar-combustivel">Conciliar</a>`
      : "",
    onRender: ({ panel, atualizar, close }) => {
      // Requisição de combustível: os pedidos da viatura com valor por conciliar
      const rp = panel.querySelector("#ff_purchaseOrderId");
      const carregarRps = async () => {
        const vid = panel.querySelector("#ff_vehicleId").value;
        if (!rp || !vid) return;
        const q = new URLSearchParams({ vehicleId: vid, date: panel.querySelector("#ff_date").value || "", amount: panel.querySelector("#ff_amount").value || "0", atual: o.purchaseOrderId || "" });
        try {
          const r = await apiRequest(`/fleet/combustivel/pedidos?${q}`);
          const atual = rp.value;
          rp.innerHTML = [["", "— nenhuma (pago pelo motorista / outro) —"], ...r.items.map((x) => [x.id, `${x.number} · ${fmtData(x.data)} · ${fmt(x.total)} (${fmt(x.livre)} livre)${x.validado ? " · validada pelo Financeiro" : " · por validar"}`])]
            .map(([v, l]) => `<option value="${esc(v)}">${esc(l)}</option>`)
            .join("");
          rp.value = r.items.some((x) => x.id === atual) ? atual : !o.id && r.items.filter((x) => x.livre > 0.5).length === 1 ? r.items[0].id : "";
        } catch {}
      };
      carregarRps();
      panel.querySelector("#ff_date")?.addEventListener("change", carregarRps);
      panel.querySelector("[data-fr-desconc]")?.addEventListener("click", async () => {
        if (!confirm("Desfazer a conciliação? O abastecimento volta a provisório.")) return;
        try {
          await apiRequest(`/fleet/combustivel/${o.id}/desconciliar`, { method: "POST", body: {} });
          toast("Conciliação desfeita.", { type: "success" });
          close?.();
          await carregar();
        } catch (e) {
          toast(e.data?.message || e.message, { type: "error" });
        }
      });
      // como no protótipo: a viatura sugere o combustível e o motorista habitual
      const sel = panel.querySelector("#ff_vehicleId");
      sel.addEventListener("change", carregarRps);
      sel.addEventListener("change", () => {
        const v = vById(sel.value);
        if (!v) return;
        if (v.fuel) panel.querySelector("#ff_fuelType").value = v.fuel;
        const m = panel.querySelector("#ff_driverId");
        if (v.driverId && !m.value) m.value = v.driverId;
        atualizar();
      });
    },
  });
}

// ─── Intervenção (ENT.fint) ───────────────────────────────────────────────────

function formIntervencao(o) {
  o = o || { date: S.d.hoje, entryDate: S.d.hoje, vehicleId: S.v || "", type: "Manutenção Preventiva", status: "Concluída", planIds: [], parts: [] };
  const v0 = vById(o.vehicleId);
  const planosOpts = (veh) => (veh?.maintenancePlans || []).map((p) => [p.id, `${p.nome} (${(veh._planosDet || []).find((x) => x.id === p.id)?.t || ""})`]);
  const ocorrOpts = (vid) => [["", "— nenhuma —"], ...S.d.ocorrencias.filter((x) => x.vehicleId === vid && (!FECHADA.includes(x.status) || x.id === o.incidentId)).map((x) => [x.id, `${x.code} · ${x.type} · ${fmtData(x.date)}`])];
  // Plano v746 Frota fase 2: a peça pode vir do Armazém da Frota (sai do stock ao gravar)
  const optsProduto = (cur) =>
    [`<option value="">— fora de stock —</option>`, ...(S.pecasCat?.stock || []).map((x) => `<option value="${esc(x.productId)}"${x.productId === cur ? " selected" : ""}>${esc([x.sku, x.name].filter(Boolean).join(" · "))} (${fmt0(x.quantity)} ${esc(x.unit || "")})</option>`), ...(cur && !(S.pecasCat?.stock || []).some((x) => x.productId === cur) ? [`<option value="${esc(cur)}" selected>produto ligado</option>`] : [])].join("");
  const linhaPeca = (l = {}) => `<tr data-peca><td><select class="finance-input" data-c="produtoId" title="Peça do Armazém da Frota">${optsProduto(l.produtoId || "")}</select><input class="finance-input" data-c="cod" value="${esc(l.cod || "")}" placeholder="código" style="margin-top:3px"></td><td><input class="finance-input" data-c="desc" value="${esc(l.desc || "")}" placeholder="peça / material"></td><td><input class="finance-input r" data-c="qtd" type="number" min="0" step="any" value="${esc(l.qtd ?? "")}"></td><td><input class="finance-input r" data-c="pu" type="number" min="0" step="any" value="${esc(l.pu ?? "")}"></td><td class="r" data-c-tot>${kz((Number(l.qtd) || 0) * (Number(l.pu) || 0))}</td><td><button type="button" class="finance-btn" data-peca-rm title="Remover">✕</button></td></tr>`;
  const pecas = (panel) => [...panel.querySelectorAll("[data-peca]")].map((tr) => Object.fromEntries([...tr.querySelectorAll("[data-c]")].map((el) => [el.dataset.c, el.value.trim()])));
  const totPecas = (panel) => pecas(panel).reduce((s, l) => s + (nr(l.qtd) || 0) * (nr(l.pu) || 0), 0);
  let painelRef = null;
  formRegisto({
    col: "interventions",
    titulo: o.id ? `${o.code} · ${vMat(o.vehicleId)}` : "Nova Intervenção",
    o,
    campos: [
      { sec: "Intervenção" },
      { k: "vehicleId", l: "Viatura", t: "select", req: 1, opts: optsViaturas(o.vehicleId) },
      { k: "date", l: "Data", t: "date", req: 1 },
      { k: "odometer", l: "Km da viatura", t: "number", dica: (v) => (vById(v.vehicleId)?.odometer != null ? `atual na ficha: ${fmt0(vById(v.vehicleId).odometer)}` : "") },
      { k: "type", l: "Tipo de intervenção", t: "select", req: 1, opts: lista(L().tiposIntervencao) },
      { k: "system", l: "Sistema / componente", t: "select", opts: lista(["", ...L().sistemas]) },
      { k: "status", l: "Estado", t: "select", opts: lista(["Aberta", "Em curso", "Concluída"]), hint: "Enquanto não estiver concluída, a viatura fica «Em manutenção»" },
      { k: "description", l: "Descrição do serviço", t: "textarea", req: 1, full: 1 },
      { k: "workshop", l: "Oficina / fornecedor", list: "frOficinas" },
      { k: "technician", l: "Técnico responsável" },
      { k: "entryDate", l: "Entrada na oficina", t: "date" },
      {
        k: "exitDate", l: "Saída da oficina", t: "date",
        dica: (v) => (v.entryDate && v.exitDate ? `${Math.max(0, Math.round((Date.parse(v.exitDate) - Date.parse(v.entryDate)) / 864e5))} dia(s) parada` : ""),
      },
      { k: "incidentId", l: "Ocorrência associada", t: "select", opts: ocorrOpts(o.vehicleId) },
      { sec: "Peças e Custos" },
      { k: "_pecas", t: "html", html: `<div class="fx2-tw"><table class="fx2-t"><thead><tr><th style="width:24%">Armazém da Frota / código</th><th>Peça / material</th><th class="r" style="width:12%">Qtd</th><th class="r" style="width:16%">Preço un.</th><th class="r" style="width:16%">Total</th><th></th></tr></thead><tbody data-pecas>${(o.parts || []).map(linhaPeca).join("")}</tbody></table></div><button type="button" class="finance-btn" data-peca-add style="margin-top:.4rem">+ Peça</button><p class="fx2-mut" data-pecas-nota style="margin:.4rem 0 0">As peças escolhidas do Armazém da Frota saem do stock ao gravar (ao custo médio); se as tirar ou reduzir, voltam ao armazém.</p>` },
      { k: "laborCost", l: "Mão-de-obra (Kz)", t: "number" },
      { k: "otherCost", l: "Outros custos / serviços (Kz)", t: "number" },
      { k: "partsCost", l: "Peças (Kz)", t: "number", hint: "Preenchido pelas linhas de peças, quando as há", mostrar: () => !painelRef || !pecas(painelRef).some((l) => l.desc || l.qtd) },
      { k: "warranty", l: "Garantia", ph: "ex.: 5 000 KM / 6 MESES" },
      {
        k: "_tot", t: "calc",
        html: (v) => {
          const p = painelRef && pecas(painelRef).some((l) => l.desc || l.qtd) ? totPecas(painelRef) : nr(v.partsCost) || 0;
          return `<div class="fr-perfil"><div><span>Custo total</span><b style="font-size:1.0938rem">${kz((nr(v.laborCost) || 0) + (nr(v.otherCost) || 0) + p)}</b></div></div>`;
        },
      },
      { sec: "Planos Preventivos Cumpridos", nota: "Os planos marcados ficam com a última manutenção nesta data e nestes km." },
      { k: "planIds", l: "Planos", t: "multi", full: 1, opts: planosOpts(v0), vazio: "Esta viatura não tem planos preventivos (defina-os na ficha da viatura)." },
      { sec: "Próxima Acção" },
      { k: "nextAction", l: "Próxima acção", full: 1 },
      { k: "nextDate", l: "Próxima data", t: "date" },
      { k: "nextOdometer", l: "Próximo km", t: "number" },
      { k: "notes", l: "Observações", t: "textarea", full: 1 },
    ],
    botoes:
      o.id && podePedirSeg()
        ? `<a class="finance-btn" href="${esc(urlPedidoFrota(v0, { natureza: /corret|repara|avaria/i.test(o.type || "") ? "Manutenção Corretiva" : "Manutenção Preventiva", linha: `${o.type || "Intervenção"} — ${o.description || ""}`.slice(0, 200), valor: (Number(o._total) || (Number(o.laborCost) || 0) + (Number(o.partsCost) || 0) + (Number(o.otherCost) || 0)) * 1.14, obs: [o.code, o.workshop].filter(Boolean).join(" · ") }))}">Solicitar pagamento</a>`
        : "",
    extraHtml: `<datalist id="frOficinas"><option value="OFICINA MBT">${[...new Set(S.d.intervencoes.map((i) => i.workshop).filter(Boolean))].map((w) => `<option value="${esc(w)}">`).join("")}</datalist>`,
    ficheiros: (x) => anexosHtml("Documentos", "Fatura, orçamento, fotografias", x),
    onRender: ({ panel, atualizar }) => {
      painelRef = panel;
      const tb = panel.querySelector("[data-pecas]");
      panel.querySelector("[data-peca-add]").addEventListener("click", () => {
        tb.insertAdjacentHTML("beforeend", linhaPeca());
        atualizar();
      });
      tb.addEventListener("click", (e) => {
        if (!e.target.closest("[data-peca-rm]")) return;
        e.target.closest("tr").remove();
        atualizar();
      });
      // o catálogo do Armazém da Frota (uma vez por página)
      const encherProdutos = () => tb.querySelectorAll('[data-c="produtoId"]').forEach((sl) => (sl.innerHTML = optsProduto(sl.value)));
      if (!S.pecasCat)
        apiRequest("/fleet/pecas")
          .then((r) => {
            S.pecasCat = r;
            encherProdutos();
            if (!r.armazemId) panel.querySelector("[data-pecas-nota]").textContent = "Ainda não há Armazém da Frota: escolha-o em Frota › Peças e Stock para as peças saírem do stock.";
          })
          .catch(() => {});
      tb.addEventListener("change", (e) => {
        const sl = e.target.closest('[data-c="produtoId"]');
        if (!sl) return;
        const tr = sl.closest("[data-peca]");
        const x = (S.pecasCat?.stock || []).find((y) => y.productId === sl.value);
        if (x) {
          tr.querySelector('[data-c="cod"]').value = x.sku || "";
          tr.querySelector('[data-c="desc"]').value = x.name || "";
          if (!tr.querySelector('[data-c="pu"]').value) tr.querySelector('[data-c="pu"]').value = Math.round(x.avgCost * 100) / 100;
          if (!tr.querySelector('[data-c="qtd"]').value) tr.querySelector('[data-c="qtd"]').value = 1;
        }
        tr.querySelector('[data-c="qtd"]').dispatchEvent(new Event("input", { bubbles: true }));
        atualizar();
      });
      tb.addEventListener("input", (e) => {
        const tr = e.target.closest("[data-peca]");
        if (!tr) return;
        const q = nr(tr.querySelector('[data-c="qtd"]').value) || 0;
        const p = nr(tr.querySelector('[data-c="pu"]').value) || 0;
        tr.querySelector("[data-c-tot]").textContent = kz(q * p);
      });
      const sel = panel.querySelector("#ff_vehicleId");
      sel.addEventListener("change", () => {
        const veh = vById(sel.value);
        const box = panel.querySelector("#ff_planIds");
        const ops = planosOpts(veh);
        box.innerHTML = ops.length ? ops.map(([id, l]) => `<label><input type="checkbox" value="${esc(id)}"> ${esc(l)}</label>`).join("") : `<span class="fx2-mut">Esta viatura não tem planos preventivos.</span>`;
        panel.querySelector("#ff_incidentId").innerHTML = ocorrOpts(sel.value).map(([v, l]) => `<option value="${esc(v)}">${esc(l)}</option>`).join("");
        if (veh?.odometer !== null && veh?.odometer !== undefined && !panel.querySelector("#ff_odometer").value) panel.querySelector("#ff_odometer").value = veh.odometer;
      });
      atualizar();
    },
    prepararCorpo: (body, panel) => {
      body.parts = pecas(panel).filter((l) => l.cod || l.desc || l.qtd);
      return body;
    },
  });
}

// ─── Ocorrência (ENT.focr) ────────────────────────────────────────────────────

const eAcidente = (v) => /acidente|furto|roubo|dano|vandal/i.test(v.type || "");

function formOcorrencia(o) {
  o = o || { date: S.d.hoje, vehicleId: S.v || "", type: "Avaria", severity: "Média", status: "Aberta", immobilizes: false };
  formRegisto({
    col: "incidents",
    titulo: o.id ? `${o.code} · ${vMat(o.vehicleId)}` : "Nova Ocorrência",
    o,
    campos: [
      { sec: "Ocorrência" },
      { k: "vehicleId", l: "Viatura", t: "select", req: 1, opts: optsViaturas(o.vehicleId) },
      {
        k: "driverId", l: "Motorista envolvido", t: "select", opts: optsMotoristas(o.driverId),
        dica: (v) => {
          if (!v.driverId) return "";
          const lim = new Date(Date.parse(`${v.date || S.d.hoje}T00:00:00Z`) - 365 * 864e5).toISOString().slice(0, 10);
          const n = S.d.ocorrencias.filter((x) => x.id !== o.id && x.driverId === v.driverId && String(x.date) >= lim).length;
          return n ? `⚠ ${n} outra(s) ocorrência(s) deste motorista nos últimos 12 meses` : "";
        },
      },
      { k: "date", l: "Data", t: "date", req: 1 },
      { k: "time", l: "Hora", t: "time" },
      { k: "type", l: "Tipo de ocorrência", t: "select", req: 1, opts: lista(L().tiposOcorrencia) },
      { k: "severity", l: "Gravidade", t: "select", req: 1, opts: lista(L().gravidades) },
      { k: "location", l: "Local", full: 1 },
      { k: "description", l: "O que aconteceu", t: "textarea", req: 1, full: 1 },
      { k: "immobilizes", l: "Imobiliza a viatura", t: "sim", hint: "Se sim, a viatura fica «Avariada» ou «Acidentada» até a ocorrência ser resolvida" },
      { k: "reference", l: "Ref. / n.º do auto / participação" },
      { sec: "Acidente / Sinistro", id: "acidente", mostrar: eAcidente },
      { k: "injuries", l: "Houve feridos", t: "sim" },
      { k: "insuranceClaim", l: "Participado ao seguro", t: "sim" },
      { k: "claimRef", l: "N.º da apólice / processo" },
      { k: "thirdParties", l: "Terceiros envolvidos (nome, matrícula, contacto, seguradora)", t: "textarea", full: 1 },
      { sec: "Tratamento" },
      { k: "action", l: "Acção tomada / a tomar", t: "textarea", full: 1 },
      { k: "responsible", l: "Responsável pelo tratamento" },
      { k: "deadline", l: "Prazo", t: "date" },
      { k: "status", l: "Estado", t: "select", opts: lista(L().estadosOcorrencia) },
      { k: "closedAt", l: "Data de fecho", t: "date", mostrar: (v) => FECHADA.includes(v.status) },
      { k: "estimatedCost", l: "Custo estimado (Kz)", t: "number" },
      { k: "cost", l: "Custo real (Kz)", t: "number" },
      { k: "notes", l: "Observações", full: 1 },
    ],
    ficheiros: (x) => anexosHtml("Fotografias e Documentos", "Fotografias, auto, participação, orçamento", x),
  });
}

// ─── Documento (ENT.fdoc) ─────────────────────────────────────────────────────

function formDocumento(o) {
  o = o || { vehicleId: S.v || "", type: "Inspecção Periódica", situation: "Em vigor" };
  const est = o.id ? o._estado : null;
  formRegisto({
    col: "documents",
    titulo: o.id ? `${o.type} · ${vMat(o.vehicleId)}` : "Novo Documento",
    o,
    campos: [
      { sec: est ? `Documento — ${est[0]}` : "Documento" },
      { k: "vehicleId", l: "Viatura", t: "select", req: 1, opts: optsViaturas(o.vehicleId) },
      { k: "type", l: "Tipo de documento", t: "select", req: 1, opts: lista(L().tiposDocumento), dica: (v) => (v.type === "Seguro Automóvel" ? "Para apólices com várias viaturas e pagamentos, use Seguros." : "") },
      { k: "number", l: "N.º do documento" },
      { k: "entity", l: "Entidade emissora" },
      { k: "issueDate", l: "Data de emissão", t: "date" },
      { k: "expiryDate", l: "Data de validade", t: "date" },
      { k: "cost", l: "Custo (Kz)", t: "number" },
      { k: "situation", l: "Situação", t: "select", opts: lista(L().situacoesDocumento) },
      { k: "notes", l: "Observações", full: 1 },
    ],
    ficheiros: (x) => anexosHtml("Ficheiro", "Digitalização do documento", x),
    botoes: o.id && o.expiryDate && pode("create") ? `<button type="button" class="finance-btn" data-fr-renovar>Renovar (novo documento)</button>` : "",
    onRender: ({ panel, close }) => {
      panel.querySelector("[data-fr-renovar]")?.addEventListener("click", () => {
        close();
        // como no protótipo: o novo documento parte do anterior, com emissão hoje
        formDocumento({ vehicleId: o.vehicleId, type: o.type, entity: o.entity, situation: "Em vigor", issueDate: S.d.hoje });
      });
    },
  });
}

// ─── Seguro / apólice (FXDRAW.seg) ────────────────────────────────────────────

function formSeguro(o, vidPre = "") {
  const hoje = S.d.hoje;
  const fim = new Date(`${hoje}T00:00:00Z`);
  fim.setUTCFullYear(fim.getUTCFullYear() + 1);
  o = o || { startDate: hoje, endDate: fim.toISOString().slice(0, 10), periodicity: "ANUAL", coverages: ["Responsabilidade Civil"], vehicleIds: vidPre ? [vidPre] : S.v ? [S.v] : [] };
  const seguradoras = [...new Set(S.d.seguros.map((s) => s.insurer).filter(Boolean))].sort();
  formRegisto({
    col: "insurances",
    titulo: o.id ? `${o.code} · ${o.insurer} · ${o.policyNumber}` : "Nova Apólice",
    o,
    campos: [
      { sec: o.id ? `Apólice — ${o._estado?.[0] || ""}` : "Apólice" },
      { k: "insurer", l: "Seguradora", req: 1, list: "frSeguradoras" },
      { k: "policyNumber", l: "N.º da apólice", req: 1 },
      { k: "periodicity", l: "Periodicidade do pagamento", t: "select", opts: lista(L().periodicidades) },
      { k: "premium", l: "Prémio total (Kz)", t: "number", hint: "valor da apólice para o período" },
      { k: "startDate", l: "Início", t: "date", req: 1 },
      { k: "endDate", l: "Fim / renovação", t: "date", req: 1 },
      { k: "coverages", l: "Coberturas", t: "multi", full: 1, opts: lista([...new Set([...L().coberturas, ...(o.coverages || [])])]) },
      { sec: "Viaturas Cobertas" },
      { k: "vehicleIds", l: "Viaturas", t: "multi", req: 1, full: 1, opts: S.d.viaturas.filter((v) => ativa(v) || (o.vehicleIds || []).includes(v.id)).map((v) => [v.id, vLbl(v)]), vazio: "Ainda não há viaturas registadas. Crie-as primeiro em Frota." },
      { k: "notes", l: "Observações", t: "textarea", full: 1 },
    ],
    extraHtml: `<datalist id="frSeguradoras">${seguradoras.map((s) => `<option value="${esc(s)}">`).join("")}</datalist>`,
    ficheiros: (x) => anexosHtml("Documento", "Apólice (PDF)", x),
  });
}

// ─── Vistas ───────────────────────────────────────────────────────────────────

const filtroViatura = () => select("v", S.v, S.d.viaturas.map((v) => [v.id, vLbl(v)]), "Todas as viaturas");
const filtroDatas = () =>
  `<label class="fx2-mut">De <input type="date" class="cs-sel" data-f="de" value="${esc(S.de)}"></label><label class="fx2-mut">Até <input type="date" class="cs-sel" data-f="ate" value="${esc(S.ate)}"></label>`;
const noPeriodo = (d) => (!S.de || String(d || "") >= S.de) && (!S.ate || String(d || "").slice(0, 10) <= S.ate);
const filtroQ = (txt) => {
  const q = norm(S.q).trim();
  return !q || norm(txt).includes(q);
};

function tabela(cab, linhas, vazioTxt, rodape = "") {
  if (!linhas.length) return vazio(vazioTxt);
  return `<div class="fx2-tw"><table class="fx2-t"><thead><tr>${cab.map((c) => (Array.isArray(c) ? `<th class="${c[1]}">${esc(c[0])}</th>` : `<th>${esc(c)}</th>`)).join("")}</tr></thead><tbody>${linhas.join("")}</tbody>${rodape}</table></div>`;
}

const linha = (attr, id, cels) => `<tr data-${attr}="${esc(id)}" style="cursor:pointer" title="Abrir">${cels.join("")}</tr>`;

// ─── Painel de Gestão da Frota (o `V.frges` do protótipo, v667) ───────────────

const MES_CURTO = ["Jan", "Fev", "Mar", "Abr", "Mai", "Jun", "Jul", "Ago", "Set", "Out", "Nov", "Dez"];
const mesLbl = (k) => `${MES_CURTO[Number(k.slice(5)) - 1]} ${k.slice(0, 4)}`;
const COR_CAT = {
  "Combustível": "#1f7a42",
  "Manutenção e Reparação": "#8a5cc2",
  "Pneus": "#2b2f2d",
  "Ocorrências e Sinistros": "#c96b3a",
  "Multas": "#b8372b",
  "Documentos e Taxas": "#c9a227",
};
const CAT_CURTA = { "Combustível": "Combustível", "Manutenção e Reparação": "Manutenção", "Pneus": "Pneus", "Ocorrências e Sinistros": "Sinistros", "Multas": "Multas", "Documentos e Taxas": "Taxas" };

const REGISTOS = [
  ["/frota/abastecimentos", "local_gas_station", "Abastecimentos"],
  ["/frota/manutencoes", "car_repair", "Manutenções e Reparações"],
  ["/frota/planos", "event_repeat", "Planos Preventivos"],
  ["/frota/ocorrencias", "car_crash", "Ocorrências e Acidentes"],
  ["/frota/documentos", "description", "Documentos"],
  ["/frota/seguros", "verified_user", "Seguros"],
  ["/frota/pneus", "tire_repair", "Pneus"],
  ["/frota/pecas", "inventory_2", "Peças e Stock"],
  ["/frota/historico", "history", "Histórico por Viatura"],
  ["/frota/relatorios", "analytics", "Relatórios"],
  ["/frota/custos", "price_check", "Custos por Viatura"],
  ["/frota/alertas", "notifications_active", "Alertas"],
];

function vistaPainel() {
  const G = S.ov?.gestao;
  if (!G) return vazio("A carregar…");
  const cats = L().categoriasCusto;
  const mx = Math.max(1, ...G.meses.map((m) => m.valor));
  const mxC = Math.max(1, ...G.categorias.map((c) => c.valor));
  const totCat = G.categorias.reduce((s, c) => s + c.valor, 0);
  const opMeses = G.meses.slice().reverse().map((m) => [m.mes, mesLbl(m.mes)]);
  const grupos = `<span class="finance-seg"><button type="button" class="${!S.g ? "active" : ""}" data-frg="">Todas</button>${G.grupos
    .filter((g) => g.n)
    .map((g) => `<button type="button" class="${S.g === g.k ? "active" : ""}" data-frg="${g.k}">${esc(g.l)} (${g.n})</button>`)
    .join("")}</span>`;
  const perSeg = `<span class="finance-seg">${[["mes", MES_CURTO[Number(G.mes.slice(5)) - 1]], ["3", "3 meses"], ["12", "12 meses"]]
    .map(([k, l]) => `<button type="button" class="${S.per === k ? "active" : ""}" data-frpg="${k}">${esc(l)}</button>`)
    .join("")}</span>`;
  const pilha = (m) =>
    cats.map((c) => (m.porCategoria[c] ? `<i style="height:${((m.porCategoria[c] / mx) * 100).toFixed(1)}%;background:${COR_CAT[c]}"></i>` : "")).join("");
  const dica = (m) => `${mesLbl(m.mes)}: ${fmt(m.valor)}${cats.filter((c) => m.porCategoria[c]).map((c) => ` · ${CAT_CURTA[c]} ${fmt(m.porCategoria[c])}`).join("")}`;
  return `
    <div class="fcal-filtros">${select("mes", G.mes, opMeses)}${grupos}
      ${G.alertas.total ? `<a class="fcal-todos" href="/frota/alertas">${pill(`${G.alertas.total} alerta(s)`, G.alertas.altas ? "bad" : "warn")}</a>` : ""}</div>
    ${kpis([
      { tom: "blue", titulo: "Custo do Mês", valor: fmt(G.custoMes), nota: mesLbl(G.mes) },
      { tom: "neu", titulo: "Custo 12 Meses", valor: fmt(G.custo12), nota: `média ${fmt(G.custo12 / 12)} / mês` },
      { tom: "neu", titulo: "Km / Horas no Mês", valor: fmt0(G.km), nota: `${G.viaturasComKm} viatura(s) com leituras` },
      { tom: "neu", titulo: "Custo Médio por km", valor: G.custoPorKm ? fmt(G.custoPorKm) : "—", nota: "Kz" },
      { tom: G.paradas ? "warn" : "good", titulo: "Paradas / na Oficina", valor: String(G.paradas), nota: `${G.ativas} ativa(s)`, acao: "/frota/viaturas" },
      { tom: G.ocorrenciasAbertas ? "warn" : "good", titulo: "Ocorrências Abertas", valor: String(G.ocorrenciasAbertas), nota: "por resolver", acao: "/frota/ocorrencias" },
    ])}
    <div class="fx2-cols">
      <section class="fx2-blk"><h3>Custos dos Últimos 12 Meses</h3>
        <div class="fx2-meses">${G.meses
          .map((m) => `<div class="fx2-mes" title="${esc(dica(m))}"><span class="fx2-mes-b fr-pilha">${pilha(m)}</span><span class="fx2-mes-l${m.mes === G.mes ? " on" : ""}">${MES_CURTO[Number(m.mes.slice(5)) - 1]}</span></div>`)
          .join("")}</div>
        <div class="fr-legenda">${cats.map((c) => `<span><i style="background:${COR_CAT[c]}"></i>${esc(CAT_CURTA[c])}</span>`).join("")}</div>
      </section>
      <section class="fx2-blk"><h3 style="display:flex;align-items:center;gap:.5rem;flex-wrap:wrap">Custos Efetivos por Categoria <span style="margin-left:auto">${perSeg}</span></h3>
        ${
          G.categorias.length
            ? G.categorias
                .map((c) => `<div class="fx2-lin"><span>${esc(c.categoria)}</span><b>${fmt(c.valor)}</b></div><span class="fx2-bar"><i style="width:${((c.valor / mxC) * 100).toFixed(1)}%;background:${COR_CAT[c.categoria]}"></i></span>`)
                .join("") + `<div class="fx2-lin" style="border-top:1px solid #e2e8f0;margin-top:.5rem;padding-top:.4rem"><b>Total</b><b>${fmt(totCat)}</b></div>`
            : `<p class="fx2-mut">Sem custos no período.</p>`
        }
      </section>
    </div>
    <section class="fx2-blk"><h3>Custos Efetivos por Viatura e Máquina · ${esc(mesLbl(G.mes))}</h3>
      ${tabela(
        ["Viatura", ...cats.map((c) => [CAT_CURTA[c], "r"]), ["Total do Mês", "r"], ["Total 12 Meses", "r"]],
        G.linhas.map(
          (x) =>
            `<tr data-frcusv="${esc(x.vid)}" style="cursor:pointer" title="Ver os custos desta viatura"><td><b>${esc(x.matricula)}</b> <span class="fx2-mut">${esc(x.nome)}</span></td>${cats
              .map((c) => `<td class="r">${x.cat[c] ? fmt(x.cat[c]) : '<span class="fx2-mut">—</span>'}</td>`)
              .join("")}<td class="r"><b>${fmt(x.mes)}</b></td><td class="r">${fmt(x.doze)}</td></tr>`
        ),
        "Ainda não há viaturas ativas neste grupo.",
        G.linhas.length
          ? `<tfoot><tr><td>Total (${G.linhas.length})</td>${cats.map((c) => `<td class="r">${fmt(G.linhas.reduce((s, x) => s + (x.cat[c] || 0), 0))}</td>`).join("")}<td class="r">${fmt(G.custoMes)}</td><td class="r">${fmt(G.custo12)}</td></tr></tfoot>`
          : ""
      )}
    </section>
    <section class="fx2-blk"><h3>Registos</h3>
      <p class="fx2-mut" style="margin:0 0 .6rem">Listas de todas as viaturas, para procurar, registar e exportar.</p>
      <div class="fr-registos">${[
        ...REGISTOS,
        // Plano v746 Frota fase 2: Baremes da Frota (custo por dia / hora de cada viatura)
        ["/frota/baremes", "price_change", "Baremes da Frota"],
        ["/frota/conciliar-combustivel", "rule", "Abastecimentos por Conciliar"],
        // Protótipo: «Pedidos de Pagamento» da frota — o Centro de Pagamentos só com os pedidos FROTA (é do Financeiro).
        ...(can("financeiro", "view") ? [["/Financeiro/centro-pagamentos?area=frota", "request_quote", "Pedidos de Pagamento"]] : []),
      ]
        .map(([h, ic, l]) => `<a class="fr-registo" href="${h}"><span class="material-symbols-outlined">${ic}</span>${esc(l)}</a>`)
        .join("")}</div>
    </section>`;
}

const PRIOR = { 1: ["Alta", "bad"], 2: ["Média", "warn"], 3: ["Informativo", "slate"] };

// ─── Frota (o `V.frgal` do protótipo): as viaturas em cartões ─────────────────

const GRUPOS_V = [["V", "Viaturas"], ["M", "Máquinas"], ["E", "Equipamentos"]];
const ICONE_G = { V: "airport_shuttle", M: "agriculture", E: "construction" };
const TIPOL_LBL = { VIATURA: "Viatura", TRACTOR: "Tractor / Cabeça", TRAILER: "Trailer / Reboque", MAQUINA: "Máquina", EQUIPAMENTO: "Equipamento" };
/** Grupo pela tipologia (o GRP do protótipo: Viaturas = viatura, tractor e trailer). */
function grupoV(v) {
  if (v?.tipologia) return v.tipologia === "MAQUINA" ? "M" : v.tipologia === "EQUIPAMENTO" ? "E" : "V";
  const k = norm(v?.kind);
  if (/maquin|escavad|retro|cilindro|grua|empilhad|motoniv|bulldo|pa carreg/.test(k)) return "M";
  if (/equip|gerador|compressor|betoneir/.test(k)) return "E";
  return "V";
}

function vistaViaturas() {
  const A = S.d.viaturas.filter((v) => (S.so === "inativas" ? !ativa(v) : ativa(v)));
  // RG5 do protótipo: «Manutenção: todas / em atraso / a vencer / em dia».
  const manut = (v) => (v._planos?.k === "bad" ? "atr" : v._planos?.k === "warn" ? "vence" : "dia");
  const Lx = A.filter((v) => (!S.g || grupoV(v) === S.g) && (!S.man || manut(v) === S.man) && filtroQ([v.code, v.plate, v.brand, v.model, v.kind, v.assignedTo, mById(v.driverId)?.name].join(" "))).sort((a, b) =>
    a.plate.localeCompare(b.plate)
  );
  const n = (k) => A.filter((v) => grupoV(v) === k).length;
  const ano = S.d.hoje.slice(0, 4);
  const cons = new Set(S.d.abastecimentos.filter((a) => (a._calc?.an || []).some(([t]) => t === "warn") && String(a.date).slice(0, 4) === ano).map((a) => a.vehicleId));
  const cartao = (v) => {
    const m = mById(v.driverId);
    const g = grupoV(v);
    const avisos = [
      v._planos?.k === "bad" ? pill("manutenção", "bad") : v._planos?.k === "warn" ? pill("manutenção", "warn") : "",
      v._seguro?.[1] === "bad" ? pill("sem seguro", "bad") : "",
      cons.has(v.id) ? pill("consumo", "warn") : "",
    ].join("");
    return `<div class="fr-card" role="button" tabindex="0" data-frv="${esc(v.id)}">
      <span class="fr-av fr-av--${g}">${v.photos?.tq ? `<img src="${esc(getAssetUrl(v.photos.tq) || "")}" alt="">` : `<span class="material-symbols-outlined">${ICONE_G[g]}</span>`}</span>
      <span class="fr-ci"><b>${esc(v.plate)}</b><span>${esc([v.brand, v.model].filter(Boolean).join(" "))}${v.year ? ` (${esc(v.year)})` : ""}</span>
        <span class="fx2-mut">${esc(TIPOL_LBL[v.tipologia] || v.kind)} · ${esc(v.kind)} · ${esc(v.code)}</span>
        <span class="fx2-mut"><span class="material-symbols-outlined fr-ic">person</span> ${esc(m?.name || "Sem motorista")}</span>
        <span class="fr-pills">${pill(v.status, TOM_ESTADO[v.status] || "slate")}${avisos}</span></span>
    </div>`;
  };
  return `
    <div class="fcal-filtros">${pesquisa(S, "matrícula, marca, motorista…")}
      <span class="finance-seg"><button type="button" class="${!S.g ? "active" : ""}" data-frg="">Todos (${A.length})</button>${GRUPOS_V.filter(([k]) => n(k))
        .map(([k, l]) => `<button type="button" class="${S.g === k ? "active" : ""}" data-frg="${k}">${esc(l)} (${n(k)})</button>`)
        .join("")}</span>
      ${select("man", S.man || "", [["atr", "Manutenção em atraso"], ["vence", "Manutenção a vencer"], ["dia", "Manutenção em dia"]], "Manutenção: todas")}
      <span class="finance-seg"><button type="button" class="${S.so !== "inativas" ? "active" : ""}" data-frativas="">Ativas</button><button type="button" class="${S.so === "inativas" ? "active" : ""}" data-frativas="inativas">Vendidas / abatidas</button></span></div>
    ${Lx.length ? `<div class="fr-grid">${Lx.map(cartao).join("")}</div>` : vazio(S.d.viaturas.length ? "Nenhuma viatura encontrada." : "Ainda não há viaturas. Registe a primeira em «+ Nova Viatura / Equipamento».")}`;
}

const alertaLinha = (a) =>
  `<div class="fx2-lin"><span>${pill(PRIOR[a.p][0], PRIOR[a.p][1])} <b>${esc(a.matricula || "—")}</b> ${esc(a.problema)} <span class="fx2-mut">· ${esc(a.detalhe)}</span></span><a href="${esc(a.link)}">abrir</a></div>`;

function vistaAlertas() {
  const A = S.ov?.alertas;
  if (!A) return vazio("A carregar…");
  const areas = [...new Set(A.map((a) => a.area))];
  const Lx = A.filter((a) => (!S.e || String(a.p) === S.e) && (!S.so || a.area === S.so) && (!S.v || a.vid === S.v) && filtroQ([a.matricula, a.area, a.problema, a.detalhe].join(" ")));
  const n = (p) => A.filter((a) => a.p === p).length;
  return `
    <div class="fx2-chips">${chip("e", "", S.e, "Todos", A.length)}${chip("e", "1", S.e, "Alta", n(1))}${chip("e", "2", S.e, "Média", n(2))}${chip("e", "3", S.e, "Informativo", n(3))}</div>
    <div class="fcal-filtros">${pesquisa(S, "matrícula, problema…")}${filtroViatura()}${select("so", S.so, areas.map((a) => [a, a]), "Todas as áreas")}</div>
    ${tabela(
      ["Prioridade", "Viatura", "Área", "Problema", "Detalhe", ""],
      Lx.map((a) => `<tr><td>${pill(PRIOR[a.p][0], PRIOR[a.p][1])}</td><td><b>${esc(a.matricula || "—")}</b></td><td class="fx2-mut">${esc(a.area)}</td><td>${esc(a.problema)}</td><td class="fx2-mut">${esc(a.detalhe)}</td><td><a href="${esc(a.link)}">abrir →</a></td></tr>`),
      A.length ? "Nenhum alerta com estes filtros." : "Sem alertas. A frota está em dia."
    )}`;
}

function vistaMotoristas() {
  const A = S.d.motoristas;
  const Lx = A.filter((m) => (!S.e || m.status === S.e) && filtroQ([m.code, m.name, m.licenseNumber, m.phone, m.department].join(" ")));
  const viatDe = (mid) => S.d.viaturas.filter((v) => v.driverId === mid).map((v) => v.plate).join(", ");
  const cad = A.filter((m) => m.status !== "Inativo" && m._carta?.[1] !== "good" && m._carta?.[1] !== "neu");
  return `
    ${kpis([
      { tom: "blue", titulo: "Motoristas Ativos", valor: String(A.filter((m) => m.status !== "Inativo").length), nota: `${A.length} registados` },
      { tom: cad.length ? "warn" : "good", titulo: "Cartas a Rever", valor: String(cad.length), nota: "caducadas ou a caducar (60 dias)" },
    ])}
    <div class="fcal-filtros">${pesquisa(S, "nome, carta, telefone…")}${select("e", S.e, lista(["Ativo", "Inativo"]), "Todos")}</div>
    ${tabela(
      ["", "Nome", "Código", "Carta", "Categoria", "Validade", "Telefone", "Viatura Atribuída", "Estado", "KPI de Conservação", ["Higiene Int. / Ext.", "r"], ["Ocorr. / Multas", "r"], ""],
      Lx.map((m) =>
        linha("frm", m.id, [
          `<td style="width:46px">${avM(m, 36)}</td>`,
          `<td><b>${esc(m.name)}</b>${m.department ? `<div class="fx2-mut">${esc(m.department)}</div>` : ""}</td>`,
          `<td class="fx2-mut">${esc(m.code)}</td>`,
          `<td class="fx2-mut">${esc(m.licenseNumber || "—")}</td>`,
          `<td>${esc(m.licenseCategory || "—")}</td>`,
          `<td>${m.licenseExpiry ? fmtData(m.licenseExpiry) : "—"} ${pill(m._carta[0], m._carta[1])}</td>`,
          `<td class="fx2-mut">${esc(m.phone || "")}</td>`,
          `<td class="fx2-mut">${esc(viatDe(m.id) || "—")}</td>`,
          `<td>${pill(m.status, m.status === "Ativo" ? "good" : "slate")}</td>`,
          `<td>${kpiPill(m._kpi)}</td>`,
          `<td class="r">${m._kpi?.hi ? m._kpi.hi.toLocaleString("pt-PT") : "—"} / ${m._kpi?.he ? m._kpi.he.toLocaleString("pt-PT") : "—"}</td>`,
          `<td class="r">${(m._kpi?.ac || 0) + (m._kpi?.uso || 0)} / ${m._kpi?.mu || 0}</td>`,
          `<td>${pode("edit") ? `<label class="finance-btn fr-foto-btn" data-frm-stop title="Carregar ou trocar a fotografia"><span class="material-symbols-outlined">photo_camera</span> ${m.photo ? "Trocar" : "Fotografia"}<input type="file" accept="image/*" hidden data-frmfoto="${esc(m.id)}"></label>` : ""}</td>`,
        ])
      ),
      A.length ? "Nenhum motorista com estes filtros." : "Ainda não há motoristas registados."
    )}`;
}

/** Fotografia do motorista escolhida diretamente na tabela (o `data-frmfup` do protótipo). */
async function fotoMotorista(e) {
  const t = e.target;
  const file = t.files?.[0];
  if (!file) return;
  try {
    await apiUpload(`/fleet/drivers/${t.dataset.frmfoto}/files`, { file, fieldName: "file", extraFields: { slot: "foto" } });
    toast("Fotografia do motorista atualizada.");
    await carregar();
  } catch (er) {
    toast(er.message || "Não foi possível enviar a fotografia.", { type: "error" });
  }
}

function vistaAbastecimentos() {
  const A = S.d.abastecimentos;
  const Lx = A.filter((a) => (!S.v || a.vehicleId === S.v) && noPeriodo(a.date) && (!S.e || (S.e === "an" ? a._calc?.an?.length : true)) && filtroQ([a.code, vMat(a.vehicleId), a.station, a.receipt, mById(a.driverId)?.name].join(" ")));
  const lt = Lx.reduce((s, a) => s + Number(a.liters || 0), 0);
  const vt = Lx.reduce((s, a) => s + Number(a.amount || 0), 0);
  const nAn = A.filter((a) => a._calc?.an?.length).length;
  return `
    ${kpis([
      { tom: "blue", titulo: "Abastecimentos", valor: String(Lx.length), nota: "com os filtros" },
      { tom: "neu", titulo: "Litros", valor: fmt0(lt), nota: Lx.length ? `${fmt(vt / Math.max(lt, 1))} Kz/L em média` : "—" },
      { tom: "neu", titulo: "Valor", valor: fmt(vt), nota: "Kz" },
      { tom: nAn ? "warn" : "good", titulo: "Com Anomalias", valor: String(nAn), nota: "km, consumo ou depósito" },
    ])}
    <div class="fcal-filtros">${pesquisa(S, "código, matrícula, posto, recibo…")}${filtroViatura()}${filtroDatas()}${select("e", S.e, [["an", "Só com anomalias"]], "Todos")}</div>
    ${tabela(
      ["Código", "Data", "Viatura", "Motorista", ["Km", "r"], ["Litros", "r"], ["Valor (Kz)", "r"], ["Consumo", "r"], "Posto", "Pagamento", ""],
      Lx.map((a) => {
        const c = a._calc || {};
        return linha("frab", a.id, [
          `<td class="fx2-mut">${esc(a.code)}</td>`,
          `<td>${fmtData(a.date)}</td>`,
          `<td><b>${esc(vMat(a.vehicleId))}</b></td>`,
          `<td class="fx2-mut">${esc(mById(a.driverId)?.name || "—")}</td>`,
          `<td class="r">${num(a.odometer)}${c.perc ? `<div class="fx2-mut">+${fmt0(c.perc)}</div>` : ""}</td>`,
          `<td class="r">${fmt(a.liters)}</td>`,
          `<td class="r">${fmt(a.amount)}</td>`,
          `<td class="r">${c.cons ? `${c.cons.toFixed(1)} L/100` : "—"}</td>`,
          `<td class="fx2-mut">${esc(a.station || "")}</td>`,
          `<td class="fx2-mut">${esc(a.paymentMethod || "")}</td>`,
          `<td>${(c.an || []).map(([t, txt]) => pill(t === "bad" && a.justification ? "justificado" : "!", t === "bad" && a.justification ? "slate" : t)).join(" ")}<span class="fx2-mut" style="display:block;max-width:16rem">${esc((c.an || []).map((x) => x[1]).join(" · "))}</span></td>`,
        ]);
      }),
      A.length ? "Nenhum abastecimento com estes filtros." : "Ainda não há abastecimentos registados.",
      Lx.length ? `<tfoot><tr><td colspan="5">Total (${Lx.length})</td><td class="r">${fmt(lt)}</td><td class="r">${fmt(vt)}</td><td colspan="4"></td></tr></tfoot>` : ""
    )}`;
}

function vistaManutencoes() {
  const A = S.d.intervencoes;
  const Lx = A.filter((i) => (!S.v || i.vehicleId === S.v) && noPeriodo(i.date) && (!S.e || i.status === S.e) && (!S.so || i.type === S.so) && filtroQ([i.code, vMat(i.vehicleId), i.description, i.workshop, i.system].join(" ")));
  const tot = Lx.reduce((s, i) => s + i._total, 0);
  const emCurso = A.filter((i) => i.status === "Em curso").length;
  return `
    ${kpis([
      { tom: "blue", titulo: "Intervenções", valor: String(Lx.length), nota: "com os filtros" },
      { tom: emCurso ? "warn" : "good", titulo: "Em Curso", valor: String(emCurso), nota: "viaturas na oficina" },
      { tom: "neu", titulo: "Custo", valor: fmt(tot), nota: "mão de obra + peças + outros" },
    ])}
    <div class="fcal-filtros">${pesquisa(S, "código, matrícula, descrição, oficina…")}${filtroViatura()}${select("so", S.so, lista(L().tiposIntervencao), "Todos os tipos")}${select("e", S.e, lista(["Em curso", "Concluída"]), "Todos os estados")}${filtroDatas()}</div>
    ${tabela(
      ["Código", "Data", "Viatura", "Tipo", "Descrição", "Oficina", ["Km", "r"], ["Custo (Kz)", "r"], "Estado"],
      Lx.map((i) =>
        linha("frint", i.id, [
          `<td class="fx2-mut">${esc(i.code)}</td>`,
          `<td>${fmtData(i.date)}</td>`,
          `<td><b>${esc(vMat(i.vehicleId))}</b></td>`,
          `<td class="fx2-mut">${esc(i.type)}${i.system ? `<div>${esc(i.system)}</div>` : ""}</td>`,
          `<td>${esc(i.description)}${i.planIds?.length ? ` ${pill("plano preventivo", "blue")}` : ""}</td>`,
          `<td class="fx2-mut">${esc(i.workshop || "")}</td>`,
          `<td class="r">${num(i.odometer)}</td>`,
          `<td class="r">${fmt(i._total)}</td>`,
          `<td>${pill(i.status, i.status === "Concluída" ? "good" : "warn")}</td>`,
        ])
      ),
      A.length ? "Nenhuma intervenção com estes filtros." : "Ainda não há manutenções nem reparações registadas.",
      Lx.length ? `<tfoot><tr><td colspan="7">Total (${Lx.length})</td><td class="r">${fmt(tot)}</td><td></td></tr></tfoot>` : ""
    )}`;
}

function vistaPlanos() {
  const linhas = [];
  S.d.viaturas.filter(ativa).forEach((v) => (v._planosDet || []).forEach((p) => linhas.push({ v, p })));
  const ordem = { bad: 0, warn: 1, good: 2, neu: 3 };
  const Lx = linhas.filter(({ v, p }) => (!S.v || v.id === S.v) && (!S.e || p.k === S.e) && filtroQ([v.plate, v.brand, v.model, p.nome].join(" "))).sort((a, b) => ordem[a.p.k] - ordem[b.p.k] || a.v.plate.localeCompare(b.v.plate));
  const n = (k) => linhas.filter((x) => x.p.k === k).length;
  const semPlano = S.d.viaturas.filter((v) => ativa(v) && !(v.maintenancePlans || []).length);
  return `
    <div class="fx2-chips">${chip("e", "", S.e, "Todos", linhas.length)}${chip("e", "bad", S.e, "Ultrapassados", n("bad"))}${chip("e", "warn", S.e, "Próximos", n("warn"))}${chip("e", "good", S.e, "Em dia", n("good"))}</div>
    <div class="fcal-filtros">${pesquisa(S, "matrícula, plano…")}${filtroViatura()}</div>
    ${tabela(
      ["Viatura", "Plano", "Intervalo", "Última execução", "Próxima", "Situação", ""],
      Lx.map(({ v, p }) => `<tr><td><b>${esc(v.plate)}</b> <span class="fx2-mut">${esc([v.brand, v.model].join(" "))}</span><div class="fx2-mut">atual: ${num(v.odometer)} ${un(v)}</div></td>
        <td><b>${esc(p.nome)}</b></td>
        <td class="fx2-mut">${[p.km ? `${fmt0(p.km)} ${un(v)}` : "", p.meses ? `${p.meses} meses` : ""].filter(Boolean).join(" ou ") || "—"}</td>
        <td class="fx2-mut">${[p.ultKm !== null && p.ultKm !== undefined ? `${fmt0(p.ultKm)} ${un(v)}` : "", p.ultData ? fmtData(p.ultData) : ""].filter(Boolean).join(" · ") || "—"}</td>
        <td>${[p.proxKm !== null && p.proxKm !== undefined ? `${fmt0(p.proxKm)} ${un(v)}` : "", p.proxData ? fmtData(p.proxData) : ""].filter(Boolean).join(" · ") || "—"}</td>
        <td>${pill(p.t, p.k)}</td>
        <td>${pode("create") ? `<button type="button" class="finance-btn" data-frplan="${esc(v.id)}|${esc(p.id)}">Registar execução</button>` : ""}</td></tr>`),
      linhas.length ? "Nenhum plano com estes filtros." : "Nenhuma viatura tem planos preventivos. Defina-os na ficha da viatura."
    )}
    ${semPlano.length ? `<p class="fcal-nota">Sem plano preventivo: ${semPlano.map((v) => `<a href="#" data-frv="${esc(v.id)}"><b>${esc(v.plate)}</b></a>`).join(", ")}.</p>` : ""}`;
}

function vistaOcorrencias() {
  const A = S.d.ocorrencias;
  const Lx = A.filter((o) => (!S.v || o.vehicleId === S.v) && noPeriodo(o.date) && (!S.e || (S.e === "abertas" ? !FECHADA.includes(o.status) : o.status === S.e)) && (!S.so || o.severity === S.so) && filtroQ([o.code, vMat(o.vehicleId), o.type, o.description, o.location].join(" ")));
  const ab = A.filter((o) => !FECHADA.includes(o.status));
  const crit = ab.filter((o) => ["Alta", "Crítica"].includes(o.severity)).length;
  return `
    ${kpis([
      { tom: ab.length ? "warn" : "good", titulo: "Em Aberto", valor: String(ab.length), nota: `${crit} alta(s) / crítica(s)` },
      { tom: "neu", titulo: "Custo Real", valor: fmt(Lx.reduce((s, o) => s + Number(o.cost || 0), 0)), nota: "com os filtros" },
      { tom: "neu", titulo: "Custo Estimado em Aberto", valor: fmt(ab.reduce((s, o) => s + Number(o.estimatedCost || 0), 0)), nota: "Kz" },
    ])}
    <div class="fcal-filtros">${pesquisa(S, "código, matrícula, tipo, descrição…")}${filtroViatura()}${select("e", S.e, [["abertas", "Só em aberto"], ...lista(L().estadosOcorrencia)], "Todos os estados")}${select("so", S.so, lista(L().gravidades), "Todas as gravidades")}${filtroDatas()}</div>
    ${tabela(
      ["Código", "Data", "Viatura", "Motorista", "Tipo", "Gravidade", "Descrição", "Prazo", ["Custo (Kz)", "r"], "Estado"],
      Lx.map((o) =>
        linha("frocr", o.id, [
          `<td class="fx2-mut">${esc(o.code)}</td>`,
          `<td>${fmtData(o.date)}</td>`,
          `<td><b>${esc(vMat(o.vehicleId))}</b></td>`,
          `<td class="fx2-mut">${esc(mById(o.driverId)?.name || "—")}</td>`,
          `<td>${esc(o.type)}</td>`,
          `<td>${pill(o.severity, TOM_GRAV[o.severity] || "slate")}</td>`,
          `<td>${esc(o.description)}${o.insuranceClaim ? ` ${pill("seguro", "blue")}` : ""}</td>`,
          `<td>${o.deadline ? fmtData(o.deadline) : "—"}</td>`,
          `<td class="r">${o.cost !== null ? fmt(o.cost) : o.estimatedCost !== null ? `<span class="fx2-mut">≈ ${fmt(o.estimatedCost)}</span>` : "—"}</td>`,
          `<td>${pill(o.status, FECHADA.includes(o.status) ? "good" : "warn")}</td>`,
        ])
      ),
      A.length ? "Nenhuma ocorrência com estes filtros." : "Ainda não há ocorrências registadas."
    )}`;
}

function vistaDocumentos() {
  const A = S.d.documentos;
  const Lx = A.filter((d) => (!S.v || d.vehicleId === S.v) && (!S.so || d.type === S.so) && (!S.e || d._estado[1] === S.e) && filtroQ([vMat(d.vehicleId), d.type, d.number, d.entity].join(" ")));
  const n = (k) => A.filter((d) => d._estado[1] === k).length;
  // quadro: viaturas × documentos obrigatórios
  const obr = L().documentosObrigatorios;
  const quadro = S.d.viaturas.filter(ativa).filter((v) => !S.v || v.id === S.v).map((v) => {
    const cel = obr.map((t) => {
      const d = A.filter((x) => x.vehicleId === v.id && x.type === t && x.situation !== "Arquivado").sort((a, b) => String(b.expiryDate || b.issueDate || "").localeCompare(String(a.expiryDate || a.issueDate || "")))[0];
      return `<td>${d ? pill(d.expiryDate ? fmtData(d.expiryDate) : d._estado[0], d._estado[1]) : pill("em falta", "bad")}</td>`;
    });
    return `<tr><td><b>${esc(v.plate)}</b> <span class="fx2-mut">${esc([v.brand, v.model].join(" "))}</span></td>${cel.join("")}</tr>`;
  });
  return `
    <div class="fx2-chips">${chip("e", "", S.e, "Todos", A.length)}${chip("e", "good", S.e, "Válidos", n("good"))}${chip("e", "warn", S.e, "A caducar", n("warn"))}${chip("e", "bad", S.e, "Caducados", n("bad"))}</div>
    ${quadro.length ? `<section class="fx2-blk"><h3>Documentos obrigatórios por viatura</h3>${tabela(["Viatura", ...obr], quadro, "")}</section>` : ""}
    <div class="fcal-filtros">${pesquisa(S, "matrícula, tipo, número, entidade…")}${filtroViatura()}${select("so", S.so, lista(L().tiposDocumento), "Todos os tipos")}</div>
    ${tabela(
      ["Viatura", "Tipo", "Número", "Entidade", "Emissão", "Validade", ["Custo (Kz)", "r"], "Estado"],
      Lx.map((d) =>
        linha("frdoc", d.id, [
          `<td><b>${esc(vMat(d.vehicleId))}</b></td>`,
          `<td>${esc(d.type)}</td>`,
          `<td class="fx2-mut">${esc(d.number || "")}</td>`,
          `<td class="fx2-mut">${esc(d.entity || "")}</td>`,
          `<td>${d.issueDate ? fmtData(d.issueDate) : "—"}</td>`,
          `<td>${d.expiryDate ? fmtData(d.expiryDate) : "—"}</td>`,
          `<td class="r">${d.cost !== null ? fmt(d.cost) : "—"}</td>`,
          `<td>${pill(d._estado[0], d._estado[1])}</td>`,
        ])
      ),
      A.length ? "Nenhum documento com estes filtros." : "Ainda não há documentos registados."
    )}`;
}

// RG6 (protótipo): selecionar várias apólices e pedir o pagamento de uma vez.
/**
 * Plano v746 Frota fase 2: o pedido de pagamento de Frota já preenchido (viatura, natureza e a linha),
 * como a «Requisição de Combustível» / «Requisição de Fundos» do protótipo.
 */
function urlPedidoFrota(v, { natureza = "", linha = "", valor = 0, iva = 14, obs = "" } = {}) {
  const q = new URLSearchParams({ type: "FROTA", lockType: "1", viatura: v?.plate || "" });
  if (natureza) q.set("natureza", natureza);
  if (linha) q.set("linhaDesc", linha);
  if (valor > 0) q.set("linhaValor", String(Math.round(valor * 100) / 100));
  q.set("linhaIva", String(iva));
  if (obs) q.set("linhaObs", obs);
  q.set("returnTo", `${window.location.pathname}${window.location.search}`);
  return `/Financeiro/novoPedido?${q.toString()}`;
}

const SEGSEL = new Set();
const podePedirSeg = () => can("pedidosExtras", "create") || can("financeiro", "create");

/** Um pedido de pagamento (Frota, por aprovar) por seguradora, uma linha por apólice. */
async function pedirPagamentoSeguros() {
  const L = S.d.seguros.filter((s) => SEGSEL.has(s.id));
  if (!L.length) return;
  const semPremio = L.filter((s) => !(Number(s.premium) > 0));
  if (semPremio.length) return toast(`Sem prémio: ${semPremio.map((s) => s.policyNumber).join(", ")}. Indique o prémio na apólice.`, { type: "error" });
  const porSeg = new Map();
  for (const s of L) porSeg.set(s.insurer, [...(porSeg.get(s.insurer) || []), s]);
  const resumo = [...porSeg.entries()].map(([seg, X]) => `• ${seg}: ${X.length} apólice(s) · ${fmt(X.reduce((t, s) => t + Number(s.premium), 0))} Kz`).join("\n");
  if (!window.confirm(`Criar ${porSeg.size} pedido(s) de pagamento (Frota, por aprovar) para ${L.length} apólice(s)?\n\n${resumo}`)) return;
  const eu = (await import("../../services/auth.js")).getSessionUser?.() || {};
  const feitos = [];
  try {
    for (const [seg, X] of porSeg) {
      const p = await apiRequest("/purchase-orders", {
        method: "POST",
        body: {
          requestedByName: eu.name || "—",
          description: `Seguro${X.length > 1 ? "s" : ""} da frota — ${seg} (${X.map((s) => s.policyNumber).join(", ")})`,
          supplierName: seg,
          supplierId: X.find((s) => s.supplierId)?.supplierId || null,
          requiresQuote: false,
          requestType: "FROTA",
          typeData: { natureza: "Seguro", viatura: (X[0].vehicleIds || [])[0] || null, apolices: X.map((s) => s.id) },
          items: X.map((s) => ({
            name: `SEGURO ${String(s.policyNumber || "").toUpperCase()}${(s.vehicleIds || []).length ? ` · ${(s.vehicleIds || []).map(vMat).join(", ")}` : ""}`,
            quantity: 1,
            unit: "UN",
            unitPrice: Number(s.premium),
            vatPercent: 0,
            withholdingPercent: 0,
            notes: `Apólice ${s.policyNumber} · ${fmtData(s.startDate)} a ${fmtData(s.endDate)}${s.periodicity ? ` · ${s.periodicity}` : ""}`,
          })),
        },
      });
      feitos.push(p.number);
    }
    SEGSEL.clear();
    toast(`Pedido(s) criado(s), por aprovar: ${feitos.join(", ")}.`, { type: "success" });
    desenhar();
  } catch (e) {
    toast(`${feitos.length ? `Criados: ${feitos.join(", ")}. ` : ""}Não foi possível criar: ${e.data?.message || e.message}`, { type: "error" });
  }
}

function vistaSeguros() {
  const A = S.d.seguros;
  const Lx = A.filter((s) => (!S.e || s._estado[1] === S.e) && (!S.v || (s.vehicleIds || []).includes(S.v)) && filtroQ([s.code, s.insurer, s.policyNumber, (s.vehicleIds || []).map(vMat).join(" "), (s.coverages || []).join(" ")].join(" ")));
  const n = (k) => A.filter((s) => s._estado[1] === k).length;
  const semS = S.d.viaturas.filter((v) => ativa(v) && v._seguro?.[1] === "bad");
  return `
    ${semS.length ? `<div class="fx2-blk" style="border-color:#f3b8b1;background:#fdecea">Sem seguro válido: ${semS.map((v) => `<b>${esc(v.plate)}</b>`).join(", ")}.</div>` : ""}
    <div class="fx2-chips">${chip("e", "", S.e, "Todas", A.length)}${chip("e", "good", S.e, "Válidas", n("good"))}${chip("e", "warn", S.e, "A expirar", n("warn"))}${chip("e", "bad", S.e, "Expiradas", n("bad"))}</div>
    <div class="fcal-filtros">${pesquisa(S, "apólice, seguradora, matrícula…")}${filtroViatura()}</div>
    ${
      podePedirSeg()
        ? `<div class="fcal-nota" style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin:0 0 8px">${
            SEGSEL.size
              ? `<b>${SEGSEL.size} apólice(s) · ${fmt(A.filter((s) => SEGSEL.has(s.id)).reduce((t, s) => t + (Number(s.premium) || 0), 0))} Kz</b>
                 <button type="button" class="finance-btn finance-btn--primary finance-btn--sm" data-segpedir><span class="material-symbols-outlined fx-ic" aria-hidden="true">request_quote</span> Pedir o pagamento</button>
                 <button type="button" class="finance-btn finance-btn--sm" data-segclr>Limpar</button>`
              : "Selecione as apólices para pedir o pagamento de uma vez (um pedido por seguradora)."
          }</div>`
        : ""
    }
    ${tabela(
      [...(podePedirSeg() ? [""] : []), "Apólice", "Seguradora", "Viaturas", "Coberturas", "Início", "Fim", ["Prémio (Kz)", "r"], "Pagamento", "Estado"],
      Lx.map((s) =>
        linha("frseg", s.id, [
          ...(podePedirSeg() ? [`<td data-frm-stop><input type="checkbox" data-segsel="${esc(s.id)}"${SEGSEL.has(s.id) ? " checked" : ""} title="Selecionar para pedir o pagamento"></td>`] : []),
          `<td><b>${esc(s.policyNumber)}</b><div class="fx2-mut">${esc(s.code)}</div></td>`,
          `<td>${esc(s.insurer)}</td>`,
          `<td class="fx2-mut">${esc((s.vehicleIds || []).map(vMat).join(", ") || "—")}</td>`,
          `<td class="fx2-mut">${esc((s.coverages || []).join(", ") || "—")}</td>`,
          `<td>${fmtData(s.startDate)}</td>`,
          `<td>${fmtData(s.endDate)}</td>`,
          `<td class="r">${s.premium !== null ? fmt(s.premium) : "—"}</td>`,
          `<td class="fx2-mut">${esc(s.periodicity || "")}</td>`,
          `<td>${pill(s._estado[0], s._estado[1])}</td>`,
        ])
      ),
      A.length ? "Nenhuma apólice com estes filtros." : "Ainda não há apólices registadas."
    )}`;
}

function vistaCustos() {
  const C = S.custos;
  if (!C) return vazio("A carregar…");
  const cats = C.categorias;
  const anoAnt = String(Number(S.d.hoje.slice(0, 4)) - 1);
  const per = [["Tudo", "", ""], ["Este mês", `${S.d.hoje.slice(0, 7)}-01`, S.d.hoje], ["Este ano", `${S.d.hoje.slice(0, 4)}-01-01`, S.d.hoje], ["Ano anterior", `${anoAnt}-01-01`, `${anoAnt}-12-31`]];
  const perHtml = `<span class="finance-seg">${per.map(([l, a, b]) => `<button type="button" class="${S.de === a && S.ate === b ? "active" : ""}" data-frper="${a}|${b}">${esc(l)}</button>`).join("")}</span>`;
  const filtros = `<div class="fcal-filtros">${filtroViatura()}${perHtml}${filtroDatas()}${
    C.viatura ? "" : `<label class="cp-venc"><input type="checkbox" data-frsocustos${S.soCustos ? " checked" : ""}> Só com custos</label>`
  }</div>`;
  if (C.viatura) {
    const V = C.viatura;
    const ORIG = { abastecimento: "Abastecimento", intervencao: "Intervenção", ocorrencia: "Ocorrência", documento: "Documento" };
    return `${filtros}
      ${kpis([
        { tom: "blue", titulo: `Total · ${V.matricula}`, valor: fmt(V.total), nota: V.nome },
        { tom: "neu", titulo: "Percurso no período", valor: V.percurso ? fmt0(V.percurso) : "—", nota: "pelas leituras de km / horas" },
        { tom: "neu", titulo: "Custo por km / h", valor: V.custoPorKm ? fmt(V.custoPorKm) : "—", nota: "Kz" },
        ...V.porCategoria.filter((c) => c.valor > 0).map((c) => ({ tom: "neu", titulo: c.categoria, valor: fmt(c.valor), nota: V.total ? `${((c.valor / V.total) * 100).toFixed(0)}%` : "" })),
      ])}
      ${tabela(["Data", "Categoria", "Origem", "Referência", "Descrição", ["Valor (Kz)", "r"]],
        V.linhas.map((x) => `<tr><td>${fmtData(x.d)}</td><td>${esc(x.cat)}</td><td class="fx2-mut">${esc(ORIG[x.origem] || x.origem)}</td><td class="fx2-mut">${esc(x.ref || "")}</td><td>${esc(x.desc || "")}</td><td class="r">${fmt(x.v)}</td></tr>`),
        "Sem custos registados para esta viatura no período.",
        V.linhas.length ? `<tfoot><tr><td colspan="5">Total (${V.linhas.length})</td><td class="r">${fmt(V.total)}</td></tr></tfoot>` : "")}`;
  }
  const R = C.resumo.filter((r) => r.total > 0 || (!S.soCustos && r.ativa));
  const tot = R.reduce((s, r) => s + r.total, 0);
  const porCat = Object.fromEntries(cats.map((c) => [c, R.reduce((s, r) => s + (r.cat[c] || 0), 0)]));
  return `${filtros}
    ${kpis([{ tom: "blue", titulo: "Custo da Frota", valor: fmt(tot), nota: `${R.filter((r) => r.total > 0).length} viatura(s) com custos` }, ...cats.filter((c) => porCat[c] > 0).map((c) => ({ tom: "neu", titulo: c, valor: fmt(porCat[c]), nota: tot ? `${((porCat[c] / tot) * 100).toFixed(0)}%` : "" }))])}
    ${tabela(["Viatura", ...cats.map((c) => [c, "r"]), ["Total", "r"]],
      R.map((r) => `<tr data-frcus="${esc(r.vid)}" style="cursor:pointer" title="Ver o detalhe"><td><b>${esc(r.matricula)}</b> <span class="fx2-mut">${esc(r.nome)}</span></td>${cats.map((c) => `<td class="r">${r.cat[c] ? fmt(r.cat[c]) : "—"}</td>`).join("")}<td class="r"><b>${fmt(r.total)}</b></td></tr>`),
      S.soCustos ? "Sem custos no período." : "Ainda não há viaturas registadas.",
      R.length ? `<tfoot><tr><td>Total</td>${cats.map((c) => `<td class="r">${fmt(porCat[c])}</td>`).join("")}<td class="r">${fmt(tot)}</td></tr></tfoot>` : "")}
    <p class="fcal-nota">Os custos saem dos registos da frota: abastecimentos, intervenções (mão de obra + peças + outros), custo real das ocorrências e custo dos documentos. Clique numa viatura para ver as linhas.</p>`;
}

// ─── Configurações da Frota (o `V.frcfg` do protótipo) ────────────────────────

const CFG_TABS = [
  ["mot", "badge", "Motoristas"],
  ["seg", "verified_user", "Seguros"],
  ["prev", "event_repeat", "Planos Preventivos"],
  ["tip", "airport_shuttle", "Tipologias"],
  ["doc", "description", "Documentos Obrigatórios"],
  ["ofi", "car_repair", "Oficinas e Fornecedores"],
  ["resp", "key", "Responsáveis"],
];
const CFG_NOVO = {
  mot: ["+ Novo Motorista", () => formMotorista()],
  seg: ["+ Nova Apólice", () => formSeguro()],
  prev: ["+ Registar Manutenção", () => formIntervencao()],
};
const DOC_PARA = {
  "Livrete / Título de Propriedade": "todas as viaturas",
  "Inspecção Periódica": "viaturas e reboques",
  "Taxa de Circulação": "viaturas",
  "Seguro Automóvel": "todas (nos Seguros)",
  "Licença de Transporte": "viaturas de carga, quando aplicável",
};
const NIVEL = { gere: ["Gere a frota", "good"], regista: ["Regista", "blue"], consulta: ["Só consulta", "slate"], sem: ["Sem acesso", "bad"] };
const PERFIL = { admin: "Admin", supervisor: "Supervisor", operador: "Operador", financeiro: "Financeiro", tecnico: "Técnico", leitura: "Leitura", cliente: "Cliente" };

/** Tipologias (o separador «Tipologias» do `V.frcfg`): as do protótipo, com quantas viaturas há de cada. */
function cfgTipologias() {
  const GRUPO = { V: "Viaturas", M: "Máquinas", E: "Equipamentos" };
  const linhas = L().tipologias.map(([k, l]) => {
    const T = S.d.viaturas.filter((v) => (v.tipologia || "VIATURA") === k);
    const tipos = [...new Set(T.map((v) => v.kind).filter(Boolean))].sort();
    return `<tr><td><b>${esc(l)}</b></td><td class="fx2-mut">${esc(GRUPO[grupoV({ tipologia: k })])}</td><td class="fx2-mut">${["MAQUINA", "EQUIPAMENTO"].includes(k) ? "horas" : "km"}</td><td class="fx2-mut">${esc(tipos.join(", ") || "—")}</td><td class="r">${T.filter(ativa).length}</td><td class="r">${T.length}</td></tr>`;
  });
  return `<section class="fx2-blk"><h3>Tipologias</h3>
    ${tabela(["Tipologia", "Grupo", "Unidade", "Tipos registados", ["Ativas", "r"], ["Registadas", "r"]], linhas, "")}
    <p class="fcal-nota">A tipologia escolhe-se na ficha de cada viatura (Viatura, Tractor, Trailer, Máquina, Equipamento) e decide a unidade (km ou horas) e o grupo nos filtros. O «tipo» (ligeira, pesada, escavadora…) é livre.</p></section>`;
}

function cfgDocumentos() {
  const obr = new Set(L().documentosObrigatorios);
  return `<section class="fx2-blk"><h3>Documentos Obrigatórios</h3>
    ${tabela(["Documento", "Para", "Alerta quando falta"],
      L().tiposDocumento.filter((t) => t !== "Outro").map((t) => `<tr><td><b>${esc(t)}</b></td><td class="fx2-mut">${esc(DOC_PARA[t] || "quando aplicável")}</td><td>${obr.has(t) ? pill("sim", "warn") : pill("não", "slate")}</td></tr>`),
      "")}
    <p class="fcal-nota">O alerta aparece 30 dias antes da validade, em Alertas e no Painel da Frota. Os documentos marcados «sim» geram também alerta quando a viatura não os tem registados. Outros documentos: escolha «Outro» e escreva a descrição.</p></section>`;
}

function cfgOficinas() {
  const C = S.cfg;
  if (!C) return vazio("A carregar…");
  return `<div class="fx2-cols">
    <section class="fx2-blk"><h3>Oficinas e Fornecedores da Frota</h3>
      ${tabela(["Fornecedor", "Categoria", "NIF"],
        C.oficinas.map((f) => `<tr><td><b>${esc(f.name)}</b>${f.code ? ` <span class="fx2-mut">${esc(f.code)}</span>` : ""}</td><td class="fx2-mut">${esc(f.category || "")}</td><td class="fx2-mut">${esc(f.nif || "")}</td></tr>`),
        "Nenhum fornecedor marcado como oficina.")}
      <p class="fcal-nota">Entram aqui os terceiros cuja categoria (ou nome) indica oficina, lavagem, mecânica, pneus, bate-chapa ou pintura. <a href="/registos/terceiros">Abrir Terceiros →</a></p>
    </section>
    <section class="fx2-blk"><h3>Oficinas usadas nas intervenções</h3>
      ${tabela(["Oficina", ["Intervenções", "r"], "Última"],
        C.oficinasUsadas.map((o) => `<tr><td><b>${esc(o.nome)}</b></td><td class="r">${o.intervencoes}</td><td>${o.ultima ? fmtData(o.ultima) : "—"}</td></tr>`),
        "Ainda não há intervenções com oficina indicada.")}
    </section></div>`;
}

function cfgResponsaveis() {
  const C = S.cfg;
  if (!C) return vazio("A carregar…");
  const gerir = can("permissoes", "manage_permissions");
  return `<div class="fx2-cols">
    <section class="fx2-blk"><h3>Por perfil</h3>
      ${tabela(["Perfil", "Na frota", "Menu Frota"],
        C.perfis.map((p) => `<tr><td><b>${esc(PERFIL[p.role] || p.role)}</b></td><td>${pill(...NIVEL[p.nivel])}</td><td>${p.menu ? pill("visível", "good") : pill("oculto", "slate")}</td></tr>`),
        "")}
    </section>
    <section class="fx2-blk"><h3>Utilizadores que registam ou gerem</h3>
      ${tabela(["Utilizador", "Perfil", "Na frota", ""],
        C.responsaveis.map((u) => `<tr><td><b>${esc(u.nome)}</b></td><td class="fx2-mut">${esc(PERFIL[u.perfil] || u.perfil)}</td><td>${pill(...NIVEL[u.nivel])}</td><td>${u.excecao ? pill("exceção no utilizador", "warn") : ""}</td></tr>`),
        "Nenhum utilizador pode registar na frota.")}
    </section></div>
    <p class="fcal-nota">«Gere a frota» cria, edita e apaga; «Regista» cria e edita; «Só consulta» vê os ecrãs. O acesso define-se no módulo <b>Frota</b> e no menu <b>Menu: Frota</b>, por perfil ou com exceções por utilizador${gerir ? `, em <a href="/Users">Gestão › Permissões</a>` : " (Gestão › Permissões, só para administradores)"}.</p>`;
}

function vistaConfiguracoes() {
  const t = S.tab || "mot";
  const novo = CFG_NOVO[t];
  const corpo = t === "mot" ? vistaMotoristas() : t === "seg" ? vistaSeguros() : t === "prev" ? vistaPlanos() : t === "tip" ? cfgTipologias() : t === "doc" ? cfgDocumentos() : t === "ofi" ? cfgOficinas() : cfgResponsaveis();
  return `<div class="fr-tabs">${CFG_TABS.map(([k, ic, l]) => `<button type="button" class="fr-tab${t === k ? " on" : ""}" data-frtab="${k}"><span class="material-symbols-outlined">${ic}</span>${esc(l)}</button>`).join("")}
      ${novo && pode("create") ? `<button type="button" class="finance-btn finance-btn--primary fr-tab-novo" data-frcfgnovo="${t}">${esc(novo[0])}</button>` : ""}</div>
    ${corpo}`;
}

// ─── Página da viatura (o `V.frv` do protótipo) ───────────────────────────────
// Clicar numa viatura abre esta página: cabeçalho com a fotografia, Painel,
// Novos Registos, Histórico e Ficha da Viatura.

const FOTO_PADRAO = (v) => v?.photos?.tq || "";
function avV(v, px = 48) {
  const u = FOTO_PADRAO(v);
  const g = grupoV(v);
  return `<span class="fr-av fr-av--${g}" style="width:${px}px;height:${px}px">${u ? `<img src="${esc(getAssetUrl(u) || "")}" alt="">` : `<span class="material-symbols-outlined" style="font-size:${Math.round(px / 2)}px">${ICONE_G[g]}</span>`}</span>`;
}
function avM(m, px = 32) {
  if (!m) return "";
  if (m.photo) return `<span class="fr-avm" style="width:${px}px;height:${px}px"><img src="${esc(getAssetUrl(m.photo) || "")}" alt=""></span>`;
  const ini = String(m.name || "?").split(/\s+/).filter(Boolean).slice(0, 2).map((x) => x[0]).join("");
  return `<span class="fr-avm" style="width:${px}px;height:${px}px;font-size:${Math.round(px / 2.6)}px">${esc(ini)}</span>`;
}

/** Linhas de custo de uma viatura (as mesmas regras do `custosLin` do servidor). */
function custosDe(vid) {
  const L = [];
  const add = (d, cat, v, desc, tipo, id) => Number(v) && L.push({ d: String(d || "").slice(0, 10), cat, v: Number(v), desc, tipo, id });
  S.d.abastecimentos.filter((a) => a.vehicleId === vid).forEach((a) => add(a.date, "Combustível", a.amount, `${fmt0(a.liters)} L${a.station ? ` · ${a.station}` : ""}`, "frab", a.id));
  S.d.intervencoes.filter((i) => i.vehicleId === vid).forEach((i) => add(i.date, /pneu/i.test(i.type || "") ? "Pneus" : "Manutenção e Reparação", i._total, `${i.type} · ${i.description}`, "frint", i.id));
  S.d.ocorrencias.filter((o) => o.vehicleId === vid).forEach((o) => add(o.closedAt || o.date, /multa|infrac|velocid/i.test(o.type || "") ? "Multas" : "Ocorrências e Sinistros", o.cost, `${o.type} · ${o.description}`, "frocr", o.id));
  S.d.documentos.filter((d) => d.vehicleId === vid).forEach((d) => add(d.issueDate, "Documentos e Taxas", d.cost, d.type, "frdoc", d.id));
  return L.sort((a, b) => b.d.localeCompare(a.d));
}

const mesesAteHoje = (n) => {
  const [a, m] = S.d.hoje.split("-").map(Number);
  return Array.from({ length: n }, (_, i) => new Date(Date.UTC(a, m - 1 - (n - 1 - i), 1)).toISOString().slice(0, 7));
};
const somaDias = (d, k) => new Date(Date.parse(`${d}T00:00:00Z`) + k * 864e5).toISOString().slice(0, 10);

/** Dias na oficina nos últimos 30 (disponibilidade). */
function diasParada(vid) {
  const ini = somaDias(S.d.hoje, -30);
  const dias = new Set();
  S.d.intervencoes
    .filter((i) => i.vehicleId === vid && (i.entryDate || i.date))
    .forEach((i) => {
      let d = String(i.entryDate || i.date);
      const fim = String(i.exitDate || (["Concluída", "Cancelada"].includes(i.status) ? i.entryDate || i.date : S.d.hoje));
      for (let k = 0; d <= fim && k < 400; k++, d = somaDias(d, 1)) if (d >= ini && d <= S.d.hoje) dias.add(d);
    });
  return dias.size;
}

function kmNoPeriodo(vid, desde) {
  const kms = S.d.abastecimentos.filter((a) => a.vehicleId === vid && a.odometer !== null && String(a.date) >= desde).map((a) => Number(a.odometer));
  return kms.length > 1 ? Math.max(...kms) - Math.min(...kms) : 0;
}

/** Alertas da viatura: os do servidor (V2) e os da própria ficha. */
function alertasDe(v) {
  const A = (S.ov?.alertas || []).filter((a) => a.vid === v.id).map((a) => ({ s: a.p === 1 ? "bad" : a.p === 2 ? "warn" : "neu", t: `<b>${esc(a.area)}</b> · ${esc(a.problema)} <span class="fx2-mut">${esc(a.detalhe)}</span>`, link: a.link }));
  if (!v.driverId) A.push({ s: "neu", t: "<b>Motorista</b> · Sem motorista atribuído" });
  return A;
}

function proximaManutencao(v) {
  const P = (v._planosDet || []).filter((p) => p.nome);
  const ordem = { bad: 0, warn: 1, good: 2, neu: 3 };
  P.sort((a, b) => ordem[a.k] - ordem[b.k]);
  if (P[0]) return { o: P[0].nome, t: P[0].t, k: P[0].k };
  const I = S.d.intervencoes.filter((i) => i.vehicleId === v.id && (i.nextDate || i.nextOdometer)).sort((a, b) => String(b.date).localeCompare(String(a.date)))[0];
  if (I) return { o: I.nextAction || "Próxima intervenção", t: [I.nextDate ? fmtData(I.nextDate) : "", I.nextOdometer ? `${fmt0(I.nextOdometer)} ${un(v)}` : ""].filter(Boolean).join(" · "), k: "neu" };
  return null;
}

function vpPainel(v) {
  const A = alertasDe(v);
  const sem = A.some((a) => a.s === "bad") ? "bad" : A.some((a) => a.s === "warn") ? "warn" : "good";
  const m = mById(v.driverId);
  const ab = S.d.abastecimentos.filter((a) => a.vehicleId === v.id).sort((a, b) => `${a.date}${a.time || ""}`.localeCompare(`${b.date}${b.time || ""}`));
  const cons = ab.map((a) => a._calc?.cons).filter((x) => x > 0);
  const cmed = cons.length ? cons.reduce((s, x) => s + x, 0) / cons.length : null;
  const ref = Number(v.refConsumption) || null;
  const dev = ref && cmed ? (cmed - ref) / ref : 0;
  const C = custosDe(v.id);
  const mes = S.d.hoje.slice(0, 7);
  const cm = C.filter((x) => x.d.slice(0, 7) === mes);
  const cMes = cm.reduce((s, x) => s + x.v, 0);
  const cComb = cm.filter((x) => x.cat === "Combustível").reduce((s, x) => s + x.v, 0);
  const keys = mesesAteHoje(12);
  const c12 = C.filter((x) => keys.includes(x.d.slice(0, 7))).reduce((s, x) => s + x.v, 0);
  const k30 = kmNoPeriodo(v.id, somaDias(S.d.hoje, -30));
  const k365 = kmNoPeriodo(v.id, somaDias(S.d.hoje, -365));
  const cpk = k30 > 0 ? cMes / k30 : 0;
  const cpk12 = k365 > 0 ? c12 / k365 : 0;
  const parado = diasParada(v.id);
  const disp = Math.round(((30 - parado) / 30) * 100);
  const pm = proximaManutencao(v);
  const unid = un(v);
  // gráfico do consumo: os últimos 12 abastecimentos com consumo
  const ult = ab.filter((a) => a._calc?.cons > 0).slice(-12);
  const mxC = Math.max(1, ...ult.map((a) => a._calc.cons), ref ? ref * 1.1 : 0);
  const graf1 = ult.length
    ? `<div class="fx2-meses">${ult.map((a) => {
        const c = a._calc.cons;
        const fora = ref && Math.abs(c - ref) / ref > 0.1;
        return `<div class="fx2-mes" title="${esc(fmtData(a.date))}: ${c.toFixed(1)} L/100"><span class="fx2-mes-b"><i style="width:60%;height:${((c / mxC) * 100).toFixed(1)}%;background:${fora ? "#c96b3a" : "#1f7a42"}"></i></span><span class="fx2-mes-l">${esc(String(a.date).slice(8, 10))}/${esc(String(a.date).slice(5, 7))}</span></div>`;
      }).join("")}</div>${ref ? `<p class="fx2-mut" style="margin:.4rem 0 0">Referência da ficha: ${ref.toFixed(1)} ${unid === "h" ? "L/h" : "L/100 km"} · a laranja, fora da faixa ±10%.</p>` : ""}`
    : `<p class="fx2-mut">Ainda não há abastecimentos com km suficientes para calcular o consumo.</p>`;
  const porMes = keys.map((k) => ({ k, cat: Object.fromEntries(L().categoriasCusto.map((c) => [c, C.filter((x) => x.d.slice(0, 7) === k && x.cat === c).reduce((s, x) => s + x.v, 0)])) }));
  const mxM = Math.max(1, ...porMes.map((p) => Object.values(p.cat).reduce((s, x) => s + x, 0)));
  const graf2 = `<div class="fx2-meses">${porMes.map((p) => `<div class="fx2-mes" title="${esc(p.k)}: ${fmt(Object.values(p.cat).reduce((s, x) => s + x, 0))}"><span class="fx2-mes-b fr-pilha">${L().categoriasCusto.map((c) => (p.cat[c] ? `<i style="height:${((p.cat[c] / mxM) * 100).toFixed(1)}%;background:${COR_CAT[c]}"></i>` : "")).join("")}</span><span class="fx2-mes-l${p.k === mes ? " on" : ""}">${MES_CURTO[Number(p.k.slice(5)) - 1]}</span></div>`).join("")}</div>
    <div class="fr-legenda">${L().categoriasCusto.map((c) => `<span><i style="background:${COR_CAT[c]}"></i>${esc(CAT_CURTA[c])}</span>`).join("")}</div>`;
  const ev = vpEventos(v).slice(0, 12);
  return `
    <section class="fx2-blk fr-sem fr-sem--${sem}">
      <div class="fr-sem-l"><span class="fr-sem-luz"></span><div><b>${sem === "bad" ? "Requer ação" : sem === "warn" ? "Atenção" : "Tudo em ordem"}</b><div class="fx2-mut">${A.length ? `${A.length} ponto(s) a ver` : "sem alertas"}</div></div></div>
      <div class="fr-sem-i"><span class="fx2-mut">Estado</span>${pill(v.status, TOM_ESTADO[v.status] || "slate")}</div>
      <div class="fr-sem-i"><span class="fx2-mut">Motorista</span>${m ? `<span class="fr-mot">${avM(m, 22)}<b>${esc(m.name)}</b></span>` : `<span>Sem motorista</span>`}</div>
      <div class="fr-sem-i"><span class="fx2-mut">${unid === "h" ? "Horas" : "Quilómetros"}</span><b>${v.odometer !== null && v.odometer !== undefined ? `${fmt0(v.odometer)} ${unid}` : "—"}</b>${v.odometerAt ? `<span class="fx2-mut">leitura ${fmtData(v.odometerAt)}</span>` : ""}</div>
    </section>
    ${A.length ? `<section class="fx2-blk"><h3>O Que Precisa de Atenção</h3>${A.map((a) => `<div class="fr-al fr-al--${a.s}"><span>${a.t}</span>${a.link ? `<a href="${esc(a.link)}">abrir</a>` : ""}</div>`).join("")}</section>` : ""}
    ${kpis([
      { tom: disp >= 90 ? "good" : disp >= 75 ? "warn" : "bad", titulo: "Disponibilidade (30 dias)", valor: `${disp} %`, nota: parado ? `${parado} dia(s) na oficina` : "sem paragens registadas" },
      { tom: ref && Math.abs(dev) > 0.1 ? "bad" : ref && cmed ? "good" : "neu", titulo: "Consumo Médio", valor: cmed ? `${cmed.toFixed(1)} ${unid === "h" ? "L/h" : "L/100"}` : "—", nota: ref && cmed ? `${dev > 0 ? "↑" : "↓"} ${Math.abs(dev * 100).toFixed(0)}% vs normal ${ref.toFixed(1)}` : "sem referência na ficha" },
      { tom: cpk && cpk12 && cpk > cpk12 * 1.2 ? "warn" : "neu", titulo: `Custo por ${unid}`, valor: cpk ? fmt(cpk) : cpk12 ? fmt(cpk12) : "—", nota: cpk && cpk12 ? `este mês · média 12 meses ${fmt(cpk12)}` : cpk12 ? "média 12 meses" : "faltam leituras de km" },
      { tom: "neu", titulo: "Custo do Mês", valor: fmt(cMes), nota: `combustível ${fmt(cComb)} · outros ${fmt(cMes - cComb)}` },
      { tom: pm ? pm.k : "neu", titulo: "Próxima Manutenção", valor: pm ? esc(String(pm.o).slice(0, 24)) : "—", nota: pm ? esc(pm.t) : "defina planos na ficha da viatura" },
    ])}
    <div class="fx2-cols">
      <section class="fx2-blk"><h3>Consumo nos Últimos Abastecimentos</h3>${graf1}</section>
      <section class="fx2-blk"><h3>Custos dos Últimos 12 Meses</h3>${graf2}</section>
    </div>
    <section class="fx2-blk"><h3>Últimos Eventos</h3>${ev.length ? ev.map((e) => `<div class="fr-ev"${e.abre ? ` data-${e.abre[0]}="${esc(e.abre[1])}"` : ""}><span class="material-symbols-outlined">${e.ic}</span><span class="fx2-mut">${fmtData(e.d)}</span><b>${esc(e.t)}</b><span class="fx2-mut">${esc(e.x)}</span>${e.v ? `<b class="r">${fmt(e.v)}</b>` : ""}</div>`).join("") : `<p class="fx2-mut">Ainda não há registos desta viatura.</p>`}</section>`;
}

/** Todos os registos da viatura numa linha do tempo (o «Histórico Completo»). */
function vpEventos(v) {
  const E = [];
  S.d.abastecimentos.filter((a) => a.vehicleId === v.id).forEach((a) => E.push({ d: a.date, ic: "local_gas_station", t: "Abastecimento", x: `${fmt0(a.liters)} L${a.odometer !== null ? ` · ${fmt0(a.odometer)} ${un(v)}` : ""}${a.station ? ` · ${a.station}` : ""}`, v: a.amount, abre: ["frab", a.id] }));
  S.d.intervencoes.filter((i) => i.vehicleId === v.id).forEach((i) => E.push({ d: i.date, ic: i.workOrderStatus ? "car_repair" : "build", t: i.workOrderStatus ? `Oficina · ${i.workOrderStatus}` : i.type, x: `${i.code} · ${i.description}`, v: i._total, abre: i.workOrderStatus ? null : ["frint", i.id] }));
  S.d.ocorrencias.filter((o) => o.vehicleId === v.id).forEach((o) => E.push({ d: o.date, ic: "car_crash", t: o.type, x: `${o.code} · ${o.description} · ${o.status}`, v: o.cost, abre: ["frocr", o.id] }));
  S.d.documentos.filter((d) => d.vehicleId === v.id).forEach((d) => E.push({ d: d.issueDate || d.expiryDate, ic: "description", t: d.type, x: `${d.number || ""}${d.expiryDate ? ` · válido até ${fmtData(d.expiryDate)}` : ""}`, v: d.cost, abre: ["frdoc", d.id] }));
  (S.d.pneus || []).filter((p) => p.vehicleId === v.id).forEach((p) => E.push({ d: p.installDate, ic: "tire_repair", t: "Pneu montado", x: [p.pos, p.brand, p.size, p.mountReason, p.code].filter(Boolean).join(" · "), v: p.cost, abre: ["frpn", p.id] }));
  S.d.seguros.filter((s) => (s.vehicleIds || []).includes(v.id)).forEach((s) => E.push({ d: s.startDate, ic: "verified_user", t: "Seguro", x: `${s.insurer} · ${s.policyNumber} · até ${fmtData(s.endDate)}`, v: 0, abre: ["frseg", s.id] }));
  return E.filter((e) => e.d).sort((a, b) => String(b.d).localeCompare(String(a.d)));
}

function vpNovos(v) {
  const B = (ic, l, s, at) => `<button type="button" class="fr-nb" ${at}><span class="material-symbols-outlined">${ic}</span><b>${esc(l)}</b><span>${esc(s)}</span></button>`;
  const A = (ic, l, s, href) => `<a class="fr-nb" href="${esc(href)}" style="text-decoration:none;color:inherit"><span class="material-symbols-outlined">${ic}</span><b>${esc(l)}</b><span>${esc(s)}</span></a>`;
  const G = (t, s, L) => `<section class="fx2-blk"><h3>${esc(t)}</h3><p class="fx2-mut" style="margin:-.3rem 0 .6rem">${esc(s)}</p><div class="fr-nbg">${L.join("")}</div></section>`;
  return (
    G("Dia a Dia", "o que acontece todos os dias com a viatura", [
      B("local_gas_station", "Abastecimento", "litros, km, data, hora, valor e posto", `data-frnovo="fab"`),
      ...(podePedirSeg() ? [A("credit_card", "Requisição de Combustível", "pedir a verba para abastecer", urlPedidoFrota(v, { natureza: "Combustível", linha: `${String(v.fuel || "Gasóleo").toUpperCase()} — ${v.plate}`, iva: 0 }))] : []),
      B("description", "Documento", "inspecção, taxa de circulação, livrete…", `data-frnovo="fdoc"`),
      B("verified_user", "Seguro", "apólice para esta viatura", `data-frnovo="seg"`),
      ...(podePedirSeg() ? [A("payments", "Requisição de Fundos", "peças, serviços, outros custos", urlPedidoFrota(v))] : []),
    ]) +
    G("Oficina", "as nossas necessidades para a oficina — marcação, reparação, lavagem", [
      B("outbox", "Pedido à Oficina", "marcação, manutenção, reparação ou lavagem", `data-frnovo="ofi"`),
      B("build", "Manutenção / Intervenção", "relatório da oficina", `data-frnovo="fint"`),
      B("tire_repair", "Pneu", "instalação, troca e desgaste", `data-frnovo="fpneu"`),
    ]) +
    G("Incidentes", "avarias, acidentes, multas e danos", [
      B("car_crash", "Ocorrência / Acidente", "avaria, barulho, batida, com fotografias", `data-frnovo="focr"`),
      B("local_police", "Multa", "auto, valor e prazo", `data-frnovo="multa"`),
    ])
  );
}

const HSUB = [["tudo", "Tudo"], ["fab", "Abastecimentos"], ["fint", "Manutenções"], ["focr", "Ocorrências e Multas"], ["ofi", "Oficina"], ["fpneu", "Pneus"], ["fdoc", "Documentos"], ["cus", "Custos"], ["mot", "Motoristas"]];

function vpHistorico(v, sub) {
  const unid = un(v);
  if (sub === "fpneu") {
    const P = (S.d.pneus || []).filter((p) => p.vehicleId === v.id).sort((a, b) => Number(a.status === "Removido") - Number(b.status === "Removido") || String(a.pos || "").localeCompare(String(b.pos || "")));
    return `<section class="fx2-blk"><h3>Esquema dos pneus</h3>${pnMapa(v)}</section><section class="fx2-blk" style="padding:0">${pnTabela(P, { comViatura: false })}</section>`;
  }
  if (sub === "fab") {
    const A = S.d.abastecimentos.filter((a) => a.vehicleId === v.id);
    const cons = A.map((a) => a._calc?.cons).filter((x) => x > 0);
    return `<section class="fx2-blk"><h3>Abastecimentos</h3>${tabela(["Data", "Motorista", ["Km", "r"], ["Litros", "r"], ["Preço/L", "r"], ["Valor", "r"], "Posto", ["L/100 km", "r"]],
      A.map((a) => linha("frab", a.id, [`<td>${fmtData(a.date)}${a.time ? ` <span class="fx2-mut">${esc(a.time)}</span>` : ""}</td>`, `<td class="fx2-mut">${esc(mById(a.driverId)?.name || "—")}</td>`, `<td class="r">${num(a.odometer)}</td>`, `<td class="r">${fmt(a.liters)}</td>`, `<td class="r">${a.pricePerLiter ? fmt(a.pricePerLiter) : "—"}</td>`, `<td class="r">${fmt(a.amount)}</td>`, `<td class="fx2-mut">${esc(a.station || "")}</td>`, `<td class="r">${a._calc?.cons ? a._calc.cons.toFixed(1) : "—"}${(a._calc?.an || []).length ? ` ${pill("!", a._calc.an[0][0])}` : ""}</td>`])),
      "Sem abastecimentos registados.")}<p class="fcal-nota">Consumo médio: <b>${cons.length ? `${(cons.reduce((s, x) => s + x, 0) / cons.length).toFixed(1)} L/100 km` : "—"}</b>.</p></section>`;
  }
  if (sub === "fint") {
    const I = S.d.intervencoes.filter((i) => i.vehicleId === v.id && !i.workOrderStatus);
    return `<section class="fx2-blk"><h3>Manutenções e Reparações</h3>${tabela(["Data", "Tipo", "Descrição", "Oficina", ["Km", "r"], ["Total", "r"], "Estado"],
      I.map((i) => linha("frint", i.id, [`<td>${fmtData(i.date)}</td>`, `<td>${esc(i.type)}</td>`, `<td class="fx2-mut">${esc(i.description)}</td>`, `<td class="fx2-mut">${esc(i.workshop || "")}</td>`, `<td class="r">${num(i.odometer)}</td>`, `<td class="r">${fmt(i._total)}</td>`, `<td>${pill(i.status, i.status === "Concluída" ? "good" : "warn")}</td>`])),
      "Sem manutenções registadas.")}</section>
      ${(v._planosDet || []).length ? `<section class="fx2-blk"><h3>Planos Preventivos</h3>${tabela(["Plano", "A cada", "Última", "Situação"], v._planosDet.map((p) => `<tr><td><b>${esc(p.nome)}</b></td><td class="fx2-mut">${[p.km ? `${fmt0(p.km)} ${unid}` : "", p.meses ? `${p.meses} meses` : ""].filter(Boolean).join(" / ")}</td><td class="fx2-mut">${[p.ultData ? fmtData(p.ultData) : "", p.ultKm !== null && p.ultKm !== undefined ? `${fmt0(p.ultKm)} ${unid}` : ""].filter(Boolean).join(" · ") || "—"}</td><td>${pill(p.t, p.k)}</td></tr>`), "")}</section>` : ""}`;
  }
  if (sub === "focr") {
    const O = S.d.ocorrencias.filter((o) => o.vehicleId === v.id);
    return `<section class="fx2-blk"><h3>Ocorrências, Acidentes e Multas</h3>${tabela(["Data", "Tipo", "Descrição", "Motorista", "Gravidade", ["Custo", "r"], "Estado"],
      O.map((o) => linha("frocr", o.id, [`<td>${fmtData(o.date)}</td>`, `<td>${esc(o.type)}</td>`, `<td class="fx2-mut">${esc(o.description)}</td>`, `<td class="fx2-mut">${esc(mById(o.driverId)?.name || "")}</td>`, `<td>${pill(o.severity, TOM_GRAV[o.severity] || "slate")}</td>`, `<td class="r">${o.cost !== null ? fmt(o.cost) : o.estimatedCost !== null ? `≈ ${fmt(o.estimatedCost)}` : "—"}</td>`, `<td>${pill(o.status, FECHADA.includes(o.status) ? "good" : "warn")}</td>`])),
      "Sem ocorrências registadas.")}</section>`;
  }
  if (sub === "ofi") {
    const T = S.d.intervencoes.filter((i) => i.vehicleId === v.id && i.workOrderStatus);
    return `<section class="fx2-blk"><h3>Agenda da Oficina</h3>${tabela(["N.º", "Data", "Serviço", "Oficina", "Estado", ["Custo", "r"]],
      T.map((x) => `<tr style="cursor:pointer" data-frot="${esc(x.id)}"><td><b>${esc(x.code)}</b></td><td>${fmtData(x.workOrder?.dm || x.date)}</td><td class="fx2-mut">${esc(x.type)}</td><td class="fx2-mut">${esc(x.workshop || "")}</td><td>${pill(x.workOrderStatus, ["Concluído", "Entregue"].includes(x.workOrderStatus) ? "good" : x.workOrderStatus === "Cancelado" ? "slate" : "blue")}</td><td class="r">${fmt(x._total)}</td></tr>`),
      "Sem pedidos à oficina para esta viatura.")}</section>`;
  }
  if (sub === "fdoc") {
    const D = S.d.documentos.filter((d) => d.vehicleId === v.id);
    const SG = S.d.seguros.filter((s) => (s.vehicleIds || []).includes(v.id));
    return `<section class="fx2-blk"><h3>Documentos</h3>${tabela(["Tipo", "Número", "Entidade", "Emissão", "Validade", "Estado"],
      D.map((d) => linha("frdoc", d.id, [`<td>${esc(d.type)}</td>`, `<td class="fx2-mut">${esc(d.number || "")}</td>`, `<td class="fx2-mut">${esc(d.entity || "")}</td>`, `<td>${d.issueDate ? fmtData(d.issueDate) : "—"}</td>`, `<td>${d.expiryDate ? fmtData(d.expiryDate) : "—"}</td>`, `<td>${pill(d._estado[0], d._estado[1])}</td>`])),
      "Sem documentos registados.")}</section>
      <section class="fx2-blk"><h3>Seguros</h3>${tabela(["Apólice", "Seguradora", "Validade", "Estado"], SG.map((s) => linha("frseg", s.id, [`<td><b>${esc(s.policyNumber)}</b></td>`, `<td>${esc(s.insurer)}</td>`, `<td>${fmtData(s.startDate)} – ${fmtData(s.endDate)}</td>`, `<td>${pill(s._estado[0], s._estado[1])}</td>`])), "Nenhuma apólice cobre esta viatura.")}</section>`;
  }
  if (sub === "cus") {
    const C = custosDe(v.id);
    const tot = C.reduce((s, x) => s + x.v, 0);
    return `${kpis([{ tom: "blue", titulo: "Custo Total", valor: fmt(tot), nota: `${C.length} registo(s)` }, ...L().categoriasCusto.map((c) => ({ c, v: C.filter((x) => x.cat === c).reduce((s, x) => s + x.v, 0) })).filter((x) => x.v).map((x) => ({ tom: "neu", titulo: x.c, valor: fmt(x.v), nota: tot ? `${((x.v / tot) * 100).toFixed(0)}%` : "" }))])}
      <section class="fx2-blk"><h3>Custos</h3>${tabela(["Data", "Categoria", "Descrição", ["Valor", "r"]], C.map((x) => linha(x.tipo, x.id, [`<td>${fmtData(x.d)}</td>`, `<td>${esc(x.cat)}</td>`, `<td class="fx2-mut">${esc(x.desc)}</td>`, `<td class="r">${fmt(x.v)}</td>`])), "Sem custos registados.", C.length ? `<tfoot><tr><td colspan="3">Total</td><td class="r">${fmt(tot)}</td></tr></tfoot>` : "")}</section>`;
  }
  if (sub === "mot") {
    const ids = new Set([v.driverId, ...S.d.abastecimentos.filter((a) => a.vehicleId === v.id).map((a) => a.driverId), ...S.d.ocorrencias.filter((o) => o.vehicleId === v.id).map((o) => o.driverId)].filter(Boolean));
    const M = [...ids].map(mById).filter(Boolean);
    return `<section class="fx2-blk"><h3>Motoristas e Operadores desta Viatura</h3>${tabela(["", "Nome", "Carta", "Categoria", "Validade", "Telefone", "Relação"],
      M.map((m) => linha("frm", m.id, [`<td>${avM(m, 30)}</td>`, `<td><b>${esc(m.name)}</b></td>`, `<td class="fx2-mut">${esc(m.licenseNumber || "")}</td>`, `<td>${esc(m.licenseCategory || "")}</td>`, `<td>${m.licenseExpiry ? fmtData(m.licenseExpiry) : "—"} ${pill(m._carta[0], m._carta[1])}</td>`, `<td class="fx2-mut">${esc(m.phone || "")}</td>`, `<td class="fx2-mut">${m.id === v.driverId ? "Motorista atribuído" : "Já conduziu / abasteceu"}</td>`])),
      "Ainda não há motoristas ligados a esta viatura.")}</section>`;
  }
  const E = vpEventos(v);
  return `<section class="fx2-blk"><h3>Histórico Completo</h3>${tabela(["Data", "", "Registo", "Detalhe", ["Valor", "r"]],
    E.map((e) => `<tr${e.abre ? ` style="cursor:pointer" data-${e.abre[0]}="${esc(e.abre[1])}"` : ""}><td>${fmtData(e.d)}</td><td><span class="material-symbols-outlined fr-ic">${e.ic}</span></td><td>${esc(e.t)}</td><td class="fx2-mut">${esc(e.x)}</td><td class="r">${e.v ? fmt(e.v) : ""}</td></tr>`),
    "Ainda não há registos desta viatura.")}</section>`;
}

function vpFicha(v, sub) {
  const d = v.details || {};
  if (sub === "fot") return `<div class="fr-fotos-pag">${fotosHtml(L().fotos, v)}</div><p class="fcal-nota">Clique numa posição para carregar ou substituir a fotografia. A 3/4 frente é a imagem da viatura em todas as listas.</p>`;
  if (sub === "doc") return `<div class="fr-docs-pag">${anexosHtml("Documentos da Viatura", "Juntar livrete, título, fotografias… (imagens ou PDF)", v)}</div>`;
  const R = (l, x) => (x !== null && x !== undefined && x !== "" ? `<tr><td class="fx2-mut">${esc(l)}</td><td>${esc(String(x))}</td></tr>` : "");
  const tip = (L().tipologias.find(([k]) => k === v.tipologia) || [0, v.tipologia])[1];
  const prop = (L().propriedades.find(([k]) => k === v.ownership) || [0, v.ownership])[1];
  const eixo = (L().eixos.find(([k]) => k === d.eixos) || [0, d.eixos])[1];
  const t1 = [R("Tipologia", tip), R("Empresa proprietária", v.company), R("Código", v.code), R("Matrícula", v.plate), R("Marca", v.brand), R("Modelo", v.model), R("Versão", d.versao), R("Tipo de viatura", v.kind), R("Categoria", d.categoria), R("Tipo de utilização", d.utilizacao), R("Ano", v.year), R("Data da matrícula", d.dataMat && fmtData(d.dataMat)), R("Cor", d.cor), R("N.º de chassis (VIN)", d.vin), R("N.º de motor", d.motor), R("Data de entrada", d.dataEntrada && fmtData(d.dataEntrada)), R("Km inicial", d.kmInicial !== undefined ? fmt0(d.kmInicial) : ""), R("Valor de aquisição", v.acquisitionValue ? fmt(v.acquisitionValue) : ""), R("Vendedor", d.vendedor), R("Propriedade", prop), R("Atribuída a", v.assignedTo), R("Base", d.base), R("Departamento", d.departamento)].join("");
  const t2 = [R("Combustível", v.fuel), R("Cilindrada (cc)", d.cilindrada), R("Potência (cv)", d.potencia), R("Caixa", d.caixa), R("Tração", d.tracao), R("Lugares", d.lugares), R("Peso bruto (kg)", d.pbt), R("Tara (kg)", d.tara), R("Carga útil (kg)", d.carga), R("Depósito (L)", v.tankCapacity), R(`Consumo de referência (${un(v) === "h" ? "L/h" : "L/100"})`, v.refConsumption), R("Eixos", eixo), R("Pneus suplentes", d.suplentes), R("Pneus frente", d.pnF), R("Pneus trás", d.pnT), R("Jante", [d.jante, d.janteMed].filter(Boolean).join(" ")), R("Fixação da roda", d.furos), R("Pressão frente / trás", [d.prF, d.prT].filter(Boolean).join(" / ")), R("Marca dos pneus", d.pnMarca), R("Rastreador / GPS", d.gps), R("Extintor (validade)", d.extintor && fmtData(d.extintor)), R("Kit de segurança", d.kit), R("Capacidade / equipamento", d.capac), R("Dimensões", d.dim), R("Utilização", v.odometer !== null && v.odometer !== undefined ? `${fmt0(v.odometer)} ${un(v)}` : "")].join("");
  return `<section class="fx2-blk"><h3 style="display:flex;align-items:center">Ficha Técnica ${pode("edit") ? `<button type="button" class="finance-btn finance-btn--primary" style="margin-left:auto" data-frficha>✎ Editar Ficha</button>` : ""}</h3>
    <div class="fx2-cols"><table class="fx2-t fr-kv">${t1}</table><table class="fx2-t fr-kv">${t2}</table></div></section>
    ${secaoImobilizado(v)}`;
}

/** Plano v746 Frota fase 2 (protótipo): o bem do Imobilizado da viatura. */
function secaoImobilizado(v) {
  const b = v._imob;
  if (b)
    return `<section class="fx2-blk"><h3>Imobilizado</h3>
      <div class="fr-imob"><div><span>Bem</span><b>${esc(b.code)}</b><small>${esc(b.assetClass)}</small></div><div><span>Valor (com melhorias)</span><b>${fmt(b.valor)}</b></div><div><span>Amortização mensal</span><b>${fmt(b.mensal)}</b></div><div><span>Amortização acumulada</span><b>${fmt(b.acum)}</b></div><div><span>Valor atual</span><b>${fmt(b.vlc)}</b>${b.fim ? `<small>amortizada até ${fmtData(b.fim)}</small>` : ""}</div></div>
      ${can("financeiro", "view") ? `<a class="finance-btn" style="margin-top:.5rem;display:inline-flex" href="/Financeiro/imobilizado?bem=${esc(b.id)}">Abrir no imobilizado</a>` : ""}</section>`;
  if (v._imobFora) return `<section class="fx2-blk"><h3>Imobilizado</h3><p class="fx2-mut" style="margin:0">Viatura alugada / de terceiros: não entra no imobilizado.</p></section>`;
  return `<section class="fx2-blk"><h3>Imobilizado</h3><p class="fx2-mut" style="margin:0 0 .5rem">Esta viatura ainda não está registada como bem do imobilizado.${Number(v.acquisitionValue) > 0 ? ` Entra como «${esc(v._imobClasse || "")}», afeta à Frota.` : " Indique o valor de aquisição na ficha: ao gravar, o bem é criado no imobilizado."}</p>
    ${pode("edit") && Number(v.acquisitionValue) > 0 ? `<button type="button" class="finance-btn finance-btn--primary" data-frimob>Registar no imobilizado</button>` : ""}</section>`;
}

function vistaViatura() {
  const v = vById(S.vid);
  if (!v) return vazio("Viatura não encontrada. Volte à lista em Frota.");
  const m = mById(v.driverId);
  const tip = (L().tipologias.find(([k]) => k === v.tipologia) || [0, v.tipologia])[1];
  const sub1 = [v.kind, v.year, v.details?.cor, v.fuel].filter(Boolean).join(" · ");
  const MAIN = S.main || "res";
  const abas = [["res", "insights", "Painel"], ["novo", "add_circle", "Novos Registos"], ["hist", "history", "Histórico"], ["ficha", "folder_open", "Ficha da Viatura"]];
  const subH = S.subh || "tudo";
  const subF = S.subf || "ft";
  const C = pode("create");
  return `
    <a class="fcal-todos" href="/frota/viaturas" style="display:inline-block;margin-bottom:.6rem">← Todas as viaturas</a>
    <section class="fr-vh">
      <label class="fr-vh-av" title="Fotografia principal — adicionar ou substituir">${avV(v, 96)}${pode("edit") ? `<input type="file" accept="image/*" hidden data-frfotoprin><span class="fr-vh-avt">${FOTO_PADRAO(v) ? "Trocar" : "+ Fotografia"}</span>` : ""}</label>
      <div class="fr-vh-i">
        <div class="fx2-mut">${esc(v.code)} · ${esc(tip)}</div>
        <h2>${esc(v.plate)} <span>${esc([v.brand, v.model].filter(Boolean).join(" "))}</span></h2>
        <div class="fx2-mut">${esc(sub1)}${v.company ? ` · ${esc(v.company)}` : ""}</div>
        <div class="fr-vh-p">${pill(v.status, TOM_ESTADO[v.status] || "slate")}${m ? `<span class="fr-mot">${avM(m, 26)}${esc(m.name)}</span>` : `<span class="fx2-mut">Sem motorista atribuído</span>`}${v.odometer !== null && v.odometer !== undefined ? `<span>${fmt0(v.odometer)} ${un(v)}</span>` : ""}</div>
      </div>
      <div class="fr-vh-a">
        ${C ? `<button type="button" class="finance-btn finance-btn--primary" data-frnovo="fab"><span class="material-symbols-outlined">local_gas_station</span> Abastecimento</button>
        <button type="button" class="finance-btn" data-frnovo="fint"><span class="material-symbols-outlined">build</span> Manutenção</button>
        <button type="button" class="finance-btn" data-frnovo="focr"><span class="material-symbols-outlined">car_crash</span> Ocorrência</button>
        <button type="button" class="finance-btn" data-frnovo="fdoc"><span class="material-symbols-outlined">description</span> Documento</button>
        <button type="button" class="finance-btn" data-frnovo="ofi"><span class="material-symbols-outlined">outbox</span> Oficina</button>` : ""}
        <button type="button" class="finance-btn" data-frficha><span class="material-symbols-outlined">edit</span> Ficha</button>
      </div>
    </section>
    <div class="fr-tabs">${abas.map(([k, ic, l]) => `<button type="button" class="fr-tab${MAIN === k ? " on" : ""}" data-frmain="${k}"><span class="material-symbols-outlined">${ic}</span>${esc(l)}</button>`).join("")}</div>
    ${MAIN === "hist" ? `<div class="fr-tabs fr-tabs--sub">${HSUB.map(([k, l]) => `<button type="button" class="fr-tab${subH === k ? " on" : ""}" data-frsubh="${k}">${esc(l)}</button>`).join("")}</div>` : ""}
    ${MAIN === "ficha" ? `<div class="fr-tabs fr-tabs--sub">${[["ft", "Ficha Técnica"], ["fot", "Fotografias"], ["doc", "Documentos"]].map(([k, l]) => `<button type="button" class="fr-tab${subF === k ? " on" : ""}" data-frsubf="${k}">${esc(l)}</button>`).join("")}</div>` : ""}
    ${MAIN === "novo" ? vpNovos(v) : MAIN === "hist" ? vpHistorico(v, subH) : MAIN === "ficha" ? vpFicha(v, subF) : vpPainel(v)}`;
}

/** Ações da página da viatura (botões, separadores e fotografias). */
async function acaoViatura(e) {
  const t = e.target;
  const v = vById(S.vid);
  if (!v) return false;
  const mm = t.closest("[data-frmain]");
  if (mm) {
    S.main = mm.dataset.frmain;
    desenhar();
    return true;
  }
  const sh = t.closest("[data-frsubh]");
  if (sh) {
    S.subh = sh.dataset.frsubh;
    desenhar();
    return true;
  }
  const sf = t.closest("[data-frsubf]");
  if (sf) {
    S.subf = sf.dataset.frsubf;
    desenhar();
    return true;
  }
  if (t.closest("[data-frficha]")) {
    formViatura(v);
    return true;
  }
  if (t.closest("[data-frimob]")) {
    apiRequest(`/fleet/vehicles/${v.id}/imobilizado`, { method: "POST" })
      .then(async (r) => {
        toast(`Bem ${r.code} criado no imobilizado.`, { type: "success" });
        await carregar();
      })
      .catch((er) => toast(er.message || "Não foi possível registar.", { type: "error" }));
    return true;
  }
  const nv = t.closest("[data-frnovo]");
  if (nv) {
    const k = nv.dataset.frnovo;
    if (k === "fab") formAbastecimento({ date: S.d.hoje, vehicleId: v.id, driverId: v.driverId || "", fuelType: v.fuel || "Gasóleo", fullTank: true, paymentMethod: "Cartão de Combustível" });
    if (k === "fint") formIntervencao({ date: S.d.hoje, entryDate: S.d.hoje, vehicleId: v.id, odometer: v.odometer ?? "", type: "Manutenção Preventiva", status: "Concluída", planIds: [], parts: [] });
    if (k === "focr") formOcorrencia({ date: S.d.hoje, vehicleId: v.id, driverId: v.driverId || "", type: "Avaria", severity: "Média", status: "Aberta", immobilizes: false });
    if (k === "multa") formOcorrencia({ date: S.d.hoje, vehicleId: v.id, driverId: v.driverId || "", type: "Multa", severity: "Baixa", status: "Aberta", immobilizes: false });
    if (k === "fdoc") formDocumento({ vehicleId: v.id, type: "Inspecção Periódica", situation: "Em vigor" });
    if (k === "seg") formSeguro(null, v.id);
    if (k === "fpneu") pnAbrir(v.id, "", "");
    if (k === "ofi") window.location.href = `/frota/oficina?pedido=${encodeURIComponent(v.id)}`;
    return true;
  }
  const ot = t.closest("[data-frot]");
  if (ot) {
    window.location.href = `/frota/ordens?ot=${encodeURIComponent(ot.dataset.frot)}`;
    return true;
  }
  return false;
}

/** Fotografias e anexos tratados diretamente na página (sem abrir o formulário). */
async function ficheiroViatura(e) {
  const t = e.target;
  const v = vById(S.vid);
  if (!v || t.type !== "file" || !t.files?.length) return;
  try {
    if (t.matches("[data-frfotoprin]")) {
      await apiUpload(`/fleet/vehicles/${v.id}/files`, { file: t.files[0], fieldName: "file", extraFields: { slot: "tq" } });
    } else if (t.matches("[data-fr-foto]")) {
      await apiUpload(`/fleet/vehicles/${v.id}/files`, { file: t.files[0], fieldName: "file", extraFields: { slot: t.dataset.frFoto } });
    } else if (t.matches("[data-fr-anexos]")) {
      for (const f of t.files) await apiUpload(`/fleet/vehicles/${v.id}/files`, { file: f, fieldName: "file" });
    } else return;
    toast("Ficheiro enviado.");
    await carregar();
  } catch (er) {
    toast(er.message || "Não foi possível enviar o ficheiro.", { type: "error" });
  }
}

// ─── Pneus (protótipo V11 «Pneus» e v597 «esquema da viatura») — plano v746 Frota fase 2 ───

const PN_TOM = { good: "good", warn: "warn", bad: "bad", neu: "neu" };
const pnCfg = () => S.d.pneusCfg || { pisoNovo: 8, pisoMin: 3, vidaKm: 60000, motivosMontagem: [], motivosRemocao: [] };
const pnMontados = (vid, ex) => (S.d.pneus || []).filter((p) => p.vehicleId === vid && p.status !== "Removido" && p.id !== ex);

/** O desgaste (como no servidor), para o formulário mostrar enquanto se escreve. */
function pnCalc(p) {
  const c = pnCfg();
  const vz = (x) => x === null || x === undefined || x === "";
  const v = vById(p.vehicleId);
  const at = Number(v?.odometer) || 0;
  const ini = vz(p.treadInitial) ? c.pisoNovo : Number(p.treadInitial);
  const vida = Number(p.lifeKm) || 0;
  const fim = p.status === "Removido" && !vz(p.removalOdometer) ? Number(p.removalOdometer) : at;
  const perc = !vz(p.installOdometer) && fim ? Math.max(0, fim - Number(p.installOdometer)) : null;
  const dk = perc !== null && vida > 0 ? perc / vida : null;
  const dp = !vz(p.treadCurrent) && ini > c.pisoMin ? Math.max(0, (ini - Number(p.treadCurrent)) / (ini - c.pisoMin)) : null;
  const tem = dk !== null || dp !== null;
  const deg = tem ? Math.max(dk || 0, dp || 0) : null;
  let e = ["Sem dados", "neu"];
  if (p.status === "Removido") e = ["Removido", "neu"];
  else if (tem) e = deg >= 0.8 || (!vz(p.treadCurrent) && Number(p.treadCurrent) <= c.pisoMin) ? ["Substituir", "bad"] : deg >= 0.6 ? ["Atenção", "warn"] : ["Bom", "good"];
  return { perc, deg, rest: vida > 0 && perc !== null ? Math.max(0, vida - perc) : null, e };
}

/** O esquema dos eixos da viatura, com cada pneu pintado pelo estado. */
function pnMapa(v, { pick = false, sel = "", ex = "" } = {}) {
  if (!v) return "";
  const P = v._posicoes || [];
  const M = {};
  pnMontados(v.id, ex).forEach((p) => p.pos && (M[p.pos] = p));
  const pneu = (q) => {
    const p = M[q.c];
    const c = p ? p._calc || pnCalc(p) : null;
    const cls = p ? PN_TOM[c.e[1]] : "vz";
    const tt = `${q.l}${p ? ` — ${[p.code, p.brand, p.size].filter(Boolean).join(" · ")} · ${c.e[0]}${c.deg !== null ? ` (${Math.round(c.deg * 100)}%)` : ""}` : " — sem pneu registado"}`;
    return `<button type="button" class="fr-tmt ${cls}${sel === q.c ? " on" : ""}" data-pnpos="${pick ? "pick" : "abrir"}|${esc(v.id)}|${esc(q.c)}|${p ? esc(p.id) : ""}" title="${esc(tt)}">${esc(q.c.replace(/^E\d/, "").replace(/^SUP/, "S"))}</button>`;
  };
  const eixos = [...new Set(P.filter((q) => q.ax).map((q) => q.ax))];
  const linhas = eixos
    .map((n) => {
      const Q = P.filter((q) => q.ax === n);
      const E = Q.filter((q) => q.c.slice(2, 3) === "E").sort((a, b) => (a.c.endsWith("EE") ? 0 : 1) - (b.c.endsWith("EE") ? 0 : 1));
      const D = Q.filter((q) => q.c.slice(2, 3) === "D").sort((a, b) => (a.c.endsWith("DI") ? 0 : 1) - (b.c.endsWith("DI") ? 0 : 1));
      return `<div class="fr-tmax"><span class="fr-tmn">E${n}</span><span class="fr-tmside">${E.map(pneu).join("")}</span><span class="fr-tmbar"></span><span class="fr-tmside">${D.map(pneu).join("")}</span></div>`;
    })
    .join("");
  const sup = P.filter((q) => !q.ax);
  const eixoTxt = (L().eixos.find(([k]) => k === v._eixos) || [0, `Eixos ${v._eixos || ""}`])[1];
  return `<div class="fr-tmwrap"><div class="fr-tmap"><div class="fr-tmfr">${v.tipologia === "TRAILER" ? "◂ engate" : "▲ frente"}</div>${linhas}${sup.length ? `<div class="fr-tmsup"><span class="fx2-mut">Suplente</span>${sup.map(pneu).join("")}</div>` : ""}</div>
    <div class="fr-tmleg fx2-mut"><div><b>${esc(eixoTxt)}</b></div><div><i class="fr-tmt good"></i> Bom <i class="fr-tmt warn"></i> Atenção <i class="fr-tmt bad"></i> Substituir <i class="fr-tmt vz"></i> Sem pneu</div><div>E = esquerdo · D = direito · EE/DE = exterior · EI/DI = interior.${pick ? " Clique na posição para a escolher." : " Clique num pneu para o abrir; numa posição vazia para registar o pneu."}</div></div></div>`;
}

const pnOptsPos = (v, o) => [
  ["", v ? "— escolher no esquema —" : "— escolha primeiro a viatura —"],
  ...((v?._posicoes || []).map((q) => {
    const oc = pnMontados(v.id, o.id).find((p) => p.pos === q.c);
    return [q.c, `${q.c} · ${q.l}${oc ? ` — ocupado (${oc.brand || oc.code})` : ""}`];
  })),
];

function formPneu(o) {
  const c = pnCfg();
  o = o || { vehicleId: S.v || "", installDate: S.d.hoje, status: "Montado", treadInitial: c.pisoNovo, lifeKm: c.vidaKm };
  const v0 = vById(o.vehicleId);
  if (!o.id && v0 && (o.installOdometer === undefined || o.installOdometer === "")) o.installOdometer = v0.odometer ?? "";
  if (!o.id && !o.mountReason) o.mountReason = pnMontados(o.vehicleId).some((p) => p.pos === o.pos) ? "Desgaste" : "Primeira montagem";
  const antigaPos = o.id && o.status !== "Removido" ? o.pos : "";
  formRegisto({
    col: "tyres",
    titulo: o.id ? `${o.code} · ${vMat(o.vehicleId)}` : "Novo Pneu",
    o,
    campos: [
      { sec: "Pneu" },
      { k: "vehicleId", l: "Viatura", t: "select", req: 1, opts: optsViaturas(o.vehicleId) },
      { k: "pos", l: "Posição", t: "select", req: 1, opts: pnOptsPos(v0, o) },
      { k: "brand", l: "Marca / modelo" },
      { k: "size", l: "Medida", ph: "ex.: 265/65 R17" },
      { k: "installDate", l: "Data de instalação", t: "date", req: 1 },
      { k: "installOdometer", l: "Km na instalação", t: "number" },
      { k: "cost", l: "Custo do pneu (Kz)", t: "number" },
      { k: "mountReason", l: "Motivo da montagem / troca", t: "select", opts: lista(["", ...c.motivosMontagem]) },
      { k: "treadInitial", l: "Piso inicial (mm)", t: "number" },
      { k: "lifeKm", l: "Vida útil estimada (km)", t: "number" },
      { k: "treadCurrent", l: "Piso actual (mm)", t: "number" },
      { k: "measureDate", l: "Data da medição", t: "date" },
      { k: "status", l: "Estado", t: "select", opts: lista(["Montado", "Removido"]) },
      { k: "removalDate", l: "Data de remoção", t: "date", mostrar: (v) => v.status === "Removido" },
      { k: "removalOdometer", l: "Km na remoção", t: "number", mostrar: (v) => v.status === "Removido" },
      { k: "removalReason", l: "Motivo da remoção", t: "select", opts: lista(["", ...c.motivosRemocao]), mostrar: (v) => v.status === "Removido" },
      { k: "notes", l: "Observações", full: 1 },
      {
        k: "_pn", t: "calc",
        html: (v) => {
          const x = pnCalc({ ...o, ...v });
          const veh = vById(v.vehicleId);
          const oc = veh && v.pos && v.status !== "Removido" ? pnMontados(veh.id, o.id).find((p) => p.pos === v.pos) : null;
          const nota = oc
            ? `<div class="fr-al fr-al--warn" style="margin-top:8px">${
                antigaPos && antigaPos !== v.pos && o.vehicleId === v.vehicleId
                  ? `Rotação: o pneu <b>${esc(oc.code)}</b> que está em ${esc(v.pos)} passa para ${esc(antigaPos)} ao gravar.`
                  : `Troca de pneu: o pneu <b>${esc([oc.code, oc.brand, oc.size].filter(Boolean).join(" · "))}</b> (montado em ${fmtData(oc.installDate)}) fica <b>Removido</b> em ${fmtData(v.installDate)} ao gravar.`
              }</div>`
            : "";
          return `<div class="fr-perfil"><div><span>Estado</span><b>${pill(x.e[0], x.e[1])}</b></div><div><span>Km feitos</span><b>${x.perc !== null ? fmt0(x.perc) : "—"}</b></div><div><span>Degradação</span><b>${x.deg !== null ? `${Math.round(x.deg * 100)}%` : "—"}</b></div><div><span>Km restantes (estimativa)</span><b>${x.rest !== null ? fmt0(x.rest) : "—"}</b></div></div>
            ${veh ? `<div style="margin-top:10px"><b class="fx2-mut">Esquema da viatura — ${esc(veh.plate)}</b>${pnMapa(veh, { pick: true, sel: v.pos, ex: o.id })}</div>` : ""}${nota}`;
        },
      },
    ],
    botoes: o.id && o.status !== "Removido" && pode("create") ? `<button type="button" class="finance-btn" data-pntroca>Trocar este pneu</button>` : "",
    onRender: ({ panel, atualizar, close }) => {
      const sv = panel.querySelector("#ff_vehicleId");
      const sp = panel.querySelector("#ff_pos");
      sv.addEventListener("change", () => {
        const veh = vById(sv.value);
        sp.innerHTML = pnOptsPos(veh, o).map(([x, l]) => `<option value="${esc(x)}">${esc(l)}</option>`).join("");
        const io = panel.querySelector("#ff_installOdometer");
        if (veh && !io.value && veh.odometer !== null && veh.odometer !== undefined) io.value = veh.odometer;
        atualizar();
      });
      panel.addEventListener("click", (e) => {
        const b = e.target.closest('[data-pnpos^="pick|"]');
        if (b) {
          sp.value = b.dataset.pnpos.split("|")[2];
          atualizar();
          return;
        }
        if (e.target.closest("[data-pntroca]")) {
          close?.();
          formPneu({ vehicleId: o.vehicleId, pos: o.pos, installDate: S.d.hoje, status: "Montado", treadInitial: pnCfg().pisoNovo, lifeKm: pnCfg().vidaKm, brand: o.brand, size: o.size, mountReason: "Desgaste" });
        }
      });
    },
  });
}

/** Abrir um pneu (ou registar um novo na posição vazia) a partir do esquema. */
function pnAbrir(vid, pos, id) {
  if (id) return formPneu((S.d.pneus || []).find((p) => p.id === id));
  if (!pode("create")) return;
  formPneu({ vehicleId: vid, pos, installDate: S.d.hoje, status: "Montado", treadInitial: pnCfg().pisoNovo, lifeKm: pnCfg().vidaKm });
}

function pnTabela(L, { comViatura = true } = {}) {
  return tabela(
    [...(comViatura ? ["Matrícula"] : []), "Posição", "Marca / Medida", "Instalação", ["Km inst.", "r"], ["Km feitos", "r"], ["Vida útil", "r"], ["Piso (mm)", "r"], ["Degradação", "r"], ["Km restantes", "r"], "Estado", ["Custo", "r"]],
    L.map((p) => {
      const c = p._calc || pnCalc(p);
      const cor = c.e[1] === "bad" ? "#c2352b" : c.e[1] === "warn" ? "#d39b17" : "#1d8a55";
      return linha("frpn", p.id, [
        ...(comViatura ? [`<td><b>${esc(vMat(p.vehicleId))}</b></td>`] : []),
        `<td>${esc(p.pos || "")} <span class="fx2-mut">${esc(p.position || "")}</span></td>`,
        `<td class="fx2-mut">${esc([p.brand, p.size].filter(Boolean).join(" · ") || "—")}</td>`,
        `<td>${fmtData(p.installDate)}</td>`,
        `<td class="r">${num(p.installOdometer)}</td>`,
        `<td class="r">${c.perc !== null ? fmt0(c.perc) : "—"}</td>`,
        `<td class="r">${num(p.lifeKm)}</td>`,
        `<td class="r">${p.treadCurrent !== null && p.treadCurrent !== undefined ? fmt(p.treadCurrent) : "—"}</td>`,
        `<td class="r">${c.deg !== null ? `<span class="fr-pnbar"><i style="width:${Math.min(100, c.deg * 100)}%;background:${cor}"></i></span> ${Math.round(c.deg * 100)}%` : "—"}</td>`,
        `<td class="r">${c.rest !== null ? fmt0(c.rest) : "—"}</td>`,
        `<td>${pill(c.e[0], c.e[1])}</td>`,
        `<td class="r">${p.cost ? fmt(p.cost) : "—"}</td>`,
      ]);
    }),
    "Sem pneus registados."
  );
}

function vistaPneus() {
  const A = S.d.pneus || [];
  const mont = A.filter((p) => p.status !== "Removido");
  const Lx = A.filter((p) => (S.e === "rem" ? p.status === "Removido" : p.status !== "Removido" && (!S.e || p._calc?.e[1] === S.e)) && (!S.v || p.vehicleId === S.v) && filtroQ([vMat(p.vehicleId), p.brand, p.size, p.position, p.pos, p.code].join(" "))).sort(
    (a, b) => (b._calc?.deg || 0) - (a._calc?.deg || 0)
  );
  const n = (k) => mont.filter((p) => p._calc?.e[1] === k).length;
  const v = S.v ? vById(S.v) : null;
  return `
    <div class="fx2-chips">${chip("e", "", S.e, "Montados", mont.length)}${chip("e", "bad", S.e, "A substituir", n("bad"))}${chip("e", "warn", S.e, "Com desgaste", n("warn"))}${chip("e", "rem", S.e, "Removidos", A.length - mont.length)}</div>
    <div class="fcal-filtros">${pesquisa(S, "matrícula, marca, medida…")}${filtroViatura()}</div>
    ${v ? `<section class="fx2-blk"><h3>Esquema dos pneus — ${esc(v.plate)}</h3>${pnMapa(v)}</section>` : `<p class="fcal-nota">Escolha uma viatura para ver o esquema dos pneus. Novo ${pnCfg().pisoNovo} mm, mínimo ${pnCfg().pisoMin} mm; a degradação é o maior entre os km feitos face à vida útil e o piso gasto. A partir de 60% fica a laranja; a partir de 80% (ou piso no mínimo) é para substituir.</p>`}
    <section class="fx2-blk" style="padding:0">${pnTabela(Lx)}</section>`;
}


// ─── Peças e Stock (protótipo V12) — o Armazém da Frota ───

async function carregarPecas() {
  try {
    S.pecasCat = await apiRequest("/fleet/pecas");
  } catch (e) {
    S.pecasCat = { erro: e.data?.message || e.message };
  }
  desenhar();
}

function vistaPecas() {
  const P = S.pecasCat;
  if (!P) {
    carregarPecas();
    return vazio("A carregar o Armazém da Frota…");
  }
  if (P.erro) return erro(P.erro);
  const L = P.stock.filter((x) => filtroQ([x.sku, x.name, x.category].join(" ")) && (S.e !== "baixo" || x.baixo));
  const arm = P.armazens.find((w) => w.id === P.armazemId);
  return `
    ${kpis([
      { tom: "neu", titulo: "Peças em stock", valor: fmt0(P.stock.filter((x) => x.quantity > 0).length), nota: arm ? esc(arm.name) : "sem armazém" },
      { tom: "neu", titulo: "Valor em stock", valor: fmt(P.stock.reduce((s, x) => s + Math.max(0, x.value), 0)), nota: "ao custo médio" },
      { tom: P.stock.some((x) => x.baixo) ? "warn" : "good", titulo: "Abaixo do mínimo", valor: P.stock.filter((x) => x.baixo).length, nota: "repor" },
    ])}
    <section class="fx2-blk">
      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
        <b>Armazém da Frota</b>
        <select class="finance-input" data-pecasarm style="max-width:320px" ${pode("edit") ? "" : "disabled"}><option value="">— escolher —</option>${P.armazens.map((w) => `<option value="${esc(w.id)}"${w.id === P.armazemId ? " selected" : ""}>${esc(w.name)}</option>`).join("")}</select>
        <span class="fx2-mut">As entradas fazem-se em <a href="/compras/stock-armazem">Compras e Stock › Stock por Armazém</a> (compra ou transferência); as saídas são as peças usadas nas manutenções.</span>
      </div>
    </section>
    <div class="fx2-chips">${chip("e", "", S.e, "Todas", P.stock.length)}${chip("e", "baixo", S.e, "Abaixo do mínimo", P.stock.filter((x) => x.baixo).length)}</div>
    <div class="fcal-filtros">${pesquisa(S, "código, descrição, categoria…")}</div>
    <section class="fx2-blk" style="padding:0">${tabela(
      ["Código", "Descrição", "Un.", ["Em stock", "r"], ["Mínimo", "r"], ["Custo médio", "r"], ["Valor", "r"], ["Usado nas manutenções", "r"], "Alerta"],
      L.map((x) => `<tr><td><b>${esc(x.sku || "")}</b></td><td>${esc(x.name)}</td><td class="fx2-mut">${esc(x.unit || "")}</td><td class="r"><b>${fmt0(x.quantity)}</b></td><td class="r">${x.minStock ? fmt0(x.minStock) : "—"}</td><td class="r">${fmt(x.avgCost)}</td><td class="r">${fmt(x.value)}</td><td class="r">${fmt0(x.consumido)}</td><td>${x.baixo ? pill("Repor", "warn") : pill("OK", "good")}</td></tr>`),
      P.armazemId ? "O Armazém da Frota ainda não tem peças." : "Escolha o Armazém da Frota."
    )}</section>
    ${P.saidas.length ? `<section class="fx2-blk" style="padding:0"><h3 style="padding:.8rem 1rem 0">Saídas e devoluções (manutenções)</h3>${tabela(["Data", "OS", "Peça", ["Qtd", "r"], ["Custo", "r"], "Armazém", "Nota"], P.saidas.map((m) => `<tr><td>${fmtData(m.data)}</td><td><b>${esc(m.os)}</b></td><td>${esc([m.sku, m.produto].filter(Boolean).join(" · "))}</td><td class="r">${m.tipo === "RETURN" ? "−" : ""}${fmt0(m.quantidade)} ${esc(m.un || "")}</td><td class="r">${m.custo ? fmt(m.custo) : "—"}</td><td class="fx2-mut">${esc(m.armazem || "")}</td><td class="fx2-mut">${esc(m.notas || "")}</td></tr>`), "")}</section>` : ""}`;
}


// ─── Histórico por Viatura (V3B) e Relatórios (V14) — plano v746 Frota fase 2 ───

const HTIPOS = [["gas", "Pagamentos", "neu"], ["fab", "Abastecimentos", "good"], ["fint", "Manutenções", "warn"], ["comp", "Componentes", "warn"], ["focr", "Ocorrências e Avarias", "bad"], ["fpneu", "Pneus", "neu"], ["doc", "Documentos e Seguros", "neu"]];
const hojeK = () => S.d?.hoje || new Date().toISOString().slice(0, 10);
const botoesPeriodo = (P) => `<span class="finance-seg">${P.map(([l, a, b]) => `<button type="button" class="${(S.de || "") === a && (S.ate || "") === b ? "active" : ""}" data-frper="${a}|${b}">${esc(l)}</button>`).join("")}</span>`;

function vistaHistorico() {
  if (!S.v) {
    const V = S.d.viaturas.filter(ativa).slice().sort((a, b) => String(a.plate).localeCompare(String(b.plate)));
    return `<div class="fcal-filtros">${filtroViatura()}</div><section class="fx2-blk"><p class="fx2-mut">Escolha a viatura (ou o trailer) para ver todo o seu percurso na empresa.</p><div class="fr-nbg">${V.map((v) => `<button type="button" class="fr-nb" data-frhv="${esc(v.id)}"><span class="material-symbols-outlined">local_shipping</span><b>${esc(v.plate)}</b><span>${esc([v.brand, v.model].filter(Boolean).join(" "))}${v.tipologia === "TRAILER" ? " · trailer" : ""}</span></button>`).join("")}</div></section>`;
  }
  const chave = `${S.v}|${S.de || ""}|${S.ate || ""}`;
  if (!S.hist || S.hist.chave !== chave) {
    if (!S.histPedido || S.histPedido !== chave) {
      S.histPedido = chave;
      const q = new URLSearchParams();
      if (S.de) q.set("de", S.de);
      if (S.ate) q.set("ate", S.ate);
      apiRequest(`/fleet/historico/${encodeURIComponent(S.v)}?${q}`)
        .then((r) => (S.hist = { chave, ...r }))
        .catch((e) => (S.hist = { chave, erro: e.data?.message || e.message }))
        .finally(() => desenhar());
    }
    return `<div class="fcal-filtros">${filtroViatura()}</div>${vazio("A carregar o histórico…")}`;
  }
  const H = S.hist;
  if (H.erro) return erro(H.erro);
  const v = vById(S.v) || H.viatura;
  if (!S.htp) S.htp = new Set(HTIPOS.map(([k]) => k));
  const E = H.eventos.filter((e) => S.htp.has(e.t) && filtroQ([e.titulo, e.desc].join(" ")));
  const cat = (c) => H.porCategoria.find((x) => x.categoria === c)?.valor || 0;
  const AL = (S.ov?.alertas || []).filter((a) => a.vid === S.v);
  const h = hojeK();
  return `
    <div class="fcal-filtros">${filtroViatura()}${pesquisa(S, "pesquisar no histórico…")}${filtroDatas()}${botoesPeriodo([["Tudo", "", ""], ["Este ano", `${h.slice(0, 4)}-01-01`, h], ["12 meses", somaDias(h, -365), h]])}</div>
    <section class="fx2-blk"><div style="display:flex;gap:14px;align-items:center;flex-wrap:wrap"><div><div class="fx2-mut">${esc(v.code || "")} · ${esc(v.kind || "")}</div><h3 style="margin:2px 0">${esc([v.plate, v.brand, v.model].filter(Boolean).join(" · "))}</h3><div class="fx2-mut">${v.odometer !== null && v.odometer !== undefined ? `${fmt0(v.odometer)} ${v.unit === "HORAS" ? "h" : "km"} atuais` : "sem leitura"}</div></div><span style="margin-left:auto">${pill(v.status || "—", v.status === "Operacional" ? "good" : "warn")}</span> <a class="finance-btn" href="/frota/viatura?id=${esc(v.id)}">Abrir a viatura</a></div></section>
    ${kpis([
      { tom: "neu", titulo: "Custo total no período", valor: fmt(H.total), nota: H.custoKm ? `${fmt(H.custoKm)} / km` : "" },
      { tom: "neu", titulo: "Combustível", valor: fmt(cat("Combustível")), nota: `${fmt0(H.litros)} L${H.consumoMedio ? ` · média ${H.consumoMedio} L/100 km` : ""}` },
      { tom: "neu", titulo: "Manutenção e Reparação", valor: fmt(cat("Manutenção e Reparação")), nota: `${H.contagem.fint} intervenção(ões)` },
      { tom: "neu", titulo: "Pneus", valor: fmt(cat("Pneus")), nota: `${H.pneusMontados} montado(s)` },
      { tom: H.contagem.focr ? "warn" : "good", titulo: "Ocorrências e Avarias", valor: H.contagem.focr, nota: fmt(cat("Ocorrências e Sinistros")) },
      { tom: "neu", titulo: "Km no período", valor: H.km ? fmt0(H.km) : "—", nota: AL.length ? `${AL.length} alerta(s)` : "" },
    ])}
    <section class="fx2-blk" style="padding:0"><h3 style="padding:.8rem 1rem 0">Custos por Natureza</h3>${tabela(["Natureza", ["Valor", "r"], ["%", "r"]], H.porCategoria.map((c) => `<tr><td>${esc(c.categoria)}</td><td class="r">${fmt(c.valor)}</td><td class="r fx2-mut">${c.pct}%</td></tr>`), "Sem custos no período.")}</section>
    <div class="fx2-chips">${HTIPOS.map(([k, l]) => `<button type="button" class="fx2-chip${S.htp.has(k) ? " on" : ""}" data-frht="${k}"><span>${esc(l)}</span><b>${H.contagem[k] || 0}</b></button>`).join("")}<span class="fx2-mut">${E.length} registo(s)</span></div>
    <section class="fx2-blk" style="padding:0">${tabela(["Data", "Tipo", "Descrição", ["Km / h", "r"], ["Valor", "r"]], E.map((e) => `<tr${e.abre ? ` style="cursor:pointer" data-${e.abre[0]}="${esc(e.abre[1])}"` : ""}><td>${fmtData(e.d)}</td><td>${pill(e.titulo, (HTIPOS.find(([k]) => k === e.t) || [])[2] || "neu")}</td><td class="fx2-mut" style="white-space:normal">${esc(e.desc || "")}</td><td class="r">${e.km !== null && e.km !== undefined ? fmt0(e.km) : "—"}</td><td class="r">${e.valor ? fmt(e.valor) : "—"}</td></tr>`), "Sem registos com estes filtros.")}</section>
    <p class="fcal-nota">Os pagamentos do Centro de Pagamentos aparecem só para consulta: o custo conta pelos registos da frota (abastecimentos, manutenções, pneus…).</p>
    ${vById(S.v)?._posicoes ? `<section class="fx2-blk"><h3>Esquema de Pneus Atual</h3>${pnMapa(vById(S.v))}</section>` : ""}`;
}

function vistaRelatorios() {
  const h = hojeK();
  if (!S.de && !S.ate && !S.relIni) {
    S.relIni = true;
    S.de = `${h.slice(0, 7)}-01`;
    S.ate = h;
  }
  S.rg = S.rg || "v";
  const chave = `${S.de || ""}|${S.ate || ""}|${S.rg}`;
  if (!S.rel || S.rel.chave !== chave) {
    if (S.relPedido !== chave) {
      S.relPedido = chave;
      const q = new URLSearchParams({ grupo: S.rg });
      if (S.de) q.set("de", S.de);
      if (S.ate) q.set("ate", S.ate);
      apiRequest(`/fleet/relatorios?${q}`)
        .then((r) => (S.rel = { chave, ...r }))
        .catch((e) => (S.rel = { chave, erro: e.data?.message || e.message }))
        .finally(() => desenhar());
    }
    return vazio("A preparar o relatório…");
  }
  const R = S.rel;
  if (R.erro) return erro(R.erro);
  const tri = (() => {
    const x = new Date(`${h.slice(0, 7)}-01T00:00:00Z`);
    x.setUTCMonth(x.getUTCMonth() - 2);
    return x.toISOString().slice(0, 10);
  })();
  const nome = S.rg === "v" ? "Viatura" : S.rg === "c" ? "Categoria" : "Obra";
  const tend = (t) => (t === "sobe" ? pill("▲ Sobe", "bad") : t === "desce" ? pill("▼ Desce", "good") : pill("= Igual", "neu"));
  return `
    ${kpis([
      { tom: "neu", titulo: "Custo no período", valor: fmt(R.total), nota: `${fmtData(R.periodo.de)} – ${fmtData(R.periodo.ate)}` },
      { tom: "neu", titulo: "Período anterior", valor: fmt(R.totalAnterior), nota: `${fmtData(R.anterior.de)} – ${fmtData(R.anterior.ate)}` },
      { tom: R.dif > 0 ? "warn" : "good", titulo: "Diferença", valor: fmt(R.dif), nota: R.variacao !== null ? `${R.variacao}%` : "" },
      { tom: "neu", titulo: "Acumulado do ano", valor: fmt(R.totalAno), nota: `desde ${fmtData(R.ano.de)}` },
    ])}
    <div class="fcal-filtros">${filtroDatas()}${botoesPeriodo([["Mês", `${h.slice(0, 7)}-01`, h], ["Trimestre", tri, h], ["Ano", `${h.slice(0, 4)}-01-01`, h]])}
      <span class="finance-seg">${[["v", "Por viatura"], ["c", "Por categoria"], ["o", "Por obra"]].map(([k, l]) => `<button type="button" class="${S.rg === k ? "active" : ""}" data-chip="rg|${k}">${l}</button>`).join("")}</span></div>
    <section class="fx2-blk" style="padding:0" data-frrel>${tabela(
      ["#", nome, ["Período actual", "r"], ["Período anterior", "r"], ["Diferença", "r"], ["Variação", "r"], ["Acumulado do ano", "r"], ...(S.rg === "v" ? [["Km", "r"], ["Custo / km", "r"]] : []), "Tendência"],
      R.linhas.map((x, i) => `<tr${S.rg === "v" ? ` style="cursor:pointer" data-frhv="${esc(x.k)}"` : ""}><td>${i + 1}</td><td>${esc(x.rotulo)}</td><td class="r"><b>${fmt(x.atual)}</b></td><td class="r">${fmt(x.anterior)}</td><td class="r">${fmt(x.dif)}</td><td class="r">${x.variacao === null ? "—" : `${x.variacao}%`}</td><td class="r">${fmt(x.ano)}</td>${S.rg === "v" ? `<td class="r">${x.km ? fmt0(x.km) : "—"}</td><td class="r">${x.custoKm ? fmt(x.custoKm) : "—"}</td>` : ""}<td>${tend(x.tendencia)}</td></tr>`),
      "Sem custos neste período."
    )}</section>
    <div class="fx2-cols">
      <section class="fx2-blk" style="padding:0"><h3 style="padding:.8rem 1rem 0">Combustível por Motorista</h3>${tabela(["Motorista", ["Abast.", "r"], ["Litros", "r"], ["Valor", "r"]], R.porMotorista.map((m) => `<tr><td>${esc(m.motorista)}</td><td class="r">${m.n}</td><td class="r">${fmt(m.litros)}</td><td class="r">${fmt(m.valor)}</td></tr>`), "Sem abastecimentos.")}</section>
      <section class="fx2-blk" style="padding:0"><h3 style="padding:.8rem 1rem 0">Ocorrências por Tipo</h3>${tabela(["Tipo", ["Total", "r"], ["Em aberto", "r"], ["Custo", "r"]], R.porTipo.map((t) => `<tr><td>${esc(t.tipo)}</td><td class="r">${t.total}</td><td class="r">${t.abertas}</td><td class="r">${fmt(t.custo)}</td></tr>`), "Sem ocorrências.")}</section>
    </div>`;
}

/** CSV do relatório (separador «;», como o Excel em português). */
function relatorioCsv() {
  const R = S.rel;
  if (!R || R.erro) return;
  const q = (x) => `"${String(x ?? "").replace(/"/g, '""')}"`;
  const num = (x) => (x === null || x === undefined ? "" : String(x).replace(".", ","));
  const cab = ["#", S.rg === "v" ? "Viatura" : S.rg === "c" ? "Categoria" : "Obra", "Período actual", "Período anterior", "Diferença", "Variação %", "Acumulado do ano", ...(S.rg === "v" ? ["Km", "Custo / km"] : [])];
  const L = R.linhas.map((x, i) => [i + 1, q(x.rotulo), num(x.atual), num(x.anterior), num(x.dif), num(x.variacao), num(x.ano), ...(S.rg === "v" ? [num(x.km), num(x.custoKm)] : [])].join(";"));
  const blob = new Blob([`\ufeff${[`Relatório da Frota ${R.periodo.de} a ${R.periodo.ate}`, cab.join(";"), ...L].join("\r\n")}`], { type: "text/csv;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `relatorio-frota-${R.periodo.de}-${R.periodo.ate}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

const VISTAS = {
  historico: vistaHistorico,
  relatorios: vistaRelatorios,
  pneus: vistaPneus,
  pecas: vistaPecas,
  viatura: vistaViatura,
  configuracoes: vistaConfiguracoes,
  painel: vistaPainel,
  alertas: vistaAlertas,
  viaturas: vistaViaturas,
  motoristas: vistaMotoristas,
  abastecimentos: vistaAbastecimentos,
  manutencoes: vistaManutencoes,
  planos: vistaPlanos,
  ocorrencias: vistaOcorrencias,
  documentos: vistaDocumentos,
  seguros: vistaSeguros,
  custos: vistaCustos,
};

/** Botão «+ Novo» de cada vista (só com `frota:create`). */
const NOVO = {
  viaturas: ["+ Nova Viatura / Equipamento", () => formViatura()],
  motoristas: ["+ Novo Motorista", () => formMotorista()],
  abastecimentos: ["+ Abastecimento", () => formAbastecimento()],
  manutencoes: ["+ Manutenção / Reparação", () => formIntervencao()],
  planos: ["+ Manutenção", () => formIntervencao()],
  ocorrencias: ["+ Ocorrência", () => formOcorrencia()],
  documentos: ["+ Documento", () => formDocumento()],
  seguros: ["+ Nova Apólice", () => formSeguro()],
  pneus: ["+ Novo Pneu", () => formPneu()],
};

function desenhar() {
  const el = root();
  if (S.erro) return (el.innerHTML = erro(S.erro));
  if (!S.d) return (el.innerHTML = vazio("A carregar…"));
  const ativo = document.activeElement;
  const foco = ativo?.dataset?.q !== undefined ? ativo.selectionStart : null;
  el.innerHTML = VISTAS[S.vista]();
  if (foco !== null) {
    const n = el.querySelector("[data-q]");
    n?.focus();
    n?.setSelectionRange(foco, foco);
  }
}

async function carregarCustos() {
  const p = new URLSearchParams();
  if (S.de) p.set("de", S.de);
  if (S.ate) p.set("ate", S.ate);
  if (S.v) p.set("viatura", S.v);
  S.custos = await apiRequest(`/fleet/costs?${p}`);
}

async function carregar() {
  try {
    const precisaOv = S.vista === "painel" || S.vista === "alertas" || S.vista === "viatura";
    const [d, ov] = await Promise.all([apiRequest("/fleet/bootstrap"), precisaOv ? apiRequest(urlOverview()) : null]);
    S.d = d;
    if (ov) S.ov = ov;
    if (S.vista === "custos") await carregarCustos();
    if (S.vista === "configuracoes") S.cfg = await apiRequest("/fleet/config");
    S.erro = null;
  } catch (e) {
    S.erro = e.message;
  }
  desenhar();
  abrirPorUrl();
}

let abertoPorUrl = false;
function abrirPorUrl() {
  if (abertoPorUrl || !S.d) return;
  abertoPorUrl = true;
  const id = new URLSearchParams(window.location.search).get("id");
  if (!id) return;
  const v = vById(id);
  if (S.vista === "viaturas" && v) formViatura(v);
}

export async function render(meta) {
  S.vista = meta?.vista || "painel";
  const qs = new URLSearchParams(window.location.search);
  S.v = qs.get("viatura") || "";
  S.vid = qs.get("id") || "";
  S.tab = CFG_TABS.some(([k]) => k === qs.get("tab")) ? qs.get("tab") : "mot";

  const acts = document.getElementById("financePageActions");
  const novo = NOVO[S.vista];
  if (acts && S.vista === "relatorios") {
    acts.innerHTML = `<button type="button" class="finance-btn" data-frrelpr>Imprimir</button> <button type="button" class="finance-btn" data-frrelcsv>Exportar CSV</button>`;
    acts.addEventListener("click", (e) => {
      if (e.target.closest("[data-frrelcsv]")) relatorioCsv();
      if (e.target.closest("[data-frrelpr]")) window.print();
    });
  }
  if (acts && S.vista === "custos") {
    // V13 do protótipo: atalhos para registar custos da frota a partir daqui.
    const b = [];
    if (can("pedidosExtras", "create") || can("financeiro", "create")) b.push(`<a class="finance-btn finance-btn--primary" href="/Financeiro/novoPedido?type=FROTA">+ Pedido de Pagamento de Frota</a>`);
    if (pode("create")) {
      b.push(`<button type="button" class="finance-btn" data-frcusnovo="abast">+ Pedido de Abastecimento</button>`);
      b.push(`<button type="button" class="finance-btn" data-frcusnovo="man">+ Manutenção</button>`);
      b.push(`<button type="button" class="finance-btn" data-frcusnovo="oco">+ Ocorrência</button>`);
    }
    acts.innerHTML = b.join(" ");
    acts.addEventListener("click", (e) => {
      const k = e.target.closest("[data-frcusnovo]")?.dataset.frcusnovo;
      if (!k || !S.d) return;
      if (k === "abast") formAbastecimento();
      else if (k === "man") formIntervencao();
      else formOcorrencia();
    });
  } else if (acts && novo && pode("create")) {
    acts.innerHTML = `<button type="button" class="finance-btn finance-btn--primary" id="frNovo">${esc(novo[0])}</button>`;
    document.getElementById("frNovo").onclick = () => S.d && novo[1]();
  }

  const el = root();
  el.addEventListener("input", (e) => {
    if (e.target.dataset.q === undefined) return;
    S.q = e.target.value;
    desenhar();
  });
  el.addEventListener("change", async (e) => {
    if (e.target.matches("[data-pecasarm]")) {
      try {
        await apiRequest("/fleet/pecas/config", { method: "PUT", body: { armazemId: e.target.value } });
        toast("Armazém da Frota guardado.", { type: "success" });
        S.pecasCat = null;
        return desenhar();
      } catch (er) {
        return toast(er.data?.message || er.message, { type: "error" });
      }
    }
    if (S.vista === "viatura" && e.target.type === "file") return ficheiroViatura(e);
    if (e.target.matches("[data-frmfoto]")) return fotoMotorista(e);
    if (e.target.dataset.segsel) {
      if (e.target.checked) SEGSEL.add(e.target.dataset.segsel);
      else SEGSEL.delete(e.target.dataset.segsel);
      return desenhar();
    }
    const k = e.target.dataset.f;
    if (!k) return;
    S[k] = e.target.value;
    if (S.vista === "painel" && k === "mes") return recarregarPainel();
    if (S.vista === "custos") {
      S.custos = null;
      desenhar();
      try {
        await carregarCustos();
      } catch (er) {
        S.erro = er.message;
      }
    }
    desenhar();
  });
  el.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" && e.key !== " ") return;
    const c = e.target.closest?.(".fr-card[data-frv]");
    if (!c) return;
    e.preventDefault();
    window.location.href = `/frota/viatura?id=${encodeURIComponent(c.dataset.frv)}`;
  });
  el.addEventListener("click", async (e) => {
    const t = e.target;
    if (t.closest("[data-frm-stop]")) return; // o botão da fotografia só abre a escolha do ficheiro
    if (S.vista === "viatura" && (await acaoViatura(e))) return;
    const rmA = t.closest("[data-fr-anexo-rm]");
    if (rmA && S.vista === "viatura") {
      e.preventDefault();
      if (!confirm("Tirar este ficheiro do registo?")) return;
      try {
        await apiRequest(`/fleet/vehicles/${S.vid}/files`, { method: "DELETE", body: { url: rmA.dataset.frAnexoRm } });
        await carregar();
      } catch (er) {
        toast(er.message || "Não foi possível tirar o ficheiro.", { type: "error" });
      }
      return;
    }
    // Histórico por Viatura / Relatórios
    const hv = t.closest("[data-frhv]");
    if (hv) {
      if (S.vista === "historico") {
        S.v = hv.dataset.frhv;
        return desenhar();
      }
      window.location.href = `/frota/historico?viatura=${encodeURIComponent(hv.dataset.frhv)}`;
      return;
    }
    const ht = t.closest("[data-frht]");
    if (ht) {
      S.htp.has(ht.dataset.frht) ? S.htp.delete(ht.dataset.frht) : S.htp.add(ht.dataset.frht);
      return desenhar();
    }
    const per = t.closest("[data-frper]");
    if (per && (S.vista === "historico" || S.vista === "relatorios")) {
      [S.de, S.ate] = per.dataset.frper.split("|");
      return desenhar();
    }
    const c = t.closest("[data-chip]");
    if (c) {
      const [k, v] = c.dataset.chip.split("|");
      S[k] = v;
      return desenhar();
    }
    const grp = t.closest("[data-frg]");
    if (grp) {
      S.g = grp.dataset.frg;
      return S.vista === "painel" ? recarregarPainel() : desenhar();
    }
    const pg = t.closest("[data-frpg]");
    if (pg) {
      S.per = pg.dataset.frpg;
      return recarregarPainel();
    }
    if (t.closest("[data-segpedir]")) return pedirPagamentoSeguros();
    if (t.closest("[data-segclr]")) {
      SEGSEL.clear();
      return desenhar();
    }
    const atv = t.closest("[data-frativas]");
    if (atv) {
      S.so = atv.dataset.frativas;
      return desenhar();
    }
    if (t.matches("[data-frsocustos]")) {
      S.soCustos = t.checked;
      return desenhar();
    }
    if (t.matches("[data-frina]")) {
      S.so = t.checked ? "inativas" : "";
      return desenhar();
    }
    const cv = t.closest("[data-frcusv]");
    if (cv) {
      window.location.href = `/frota/custos?viatura=${encodeURIComponent(cv.dataset.frcusv)}`;
      return;
    }
    const tab = t.closest("[data-frtab]");
    if (tab) {
      Object.assign(S, { tab: tab.dataset.frtab, q: "", e: "", so: "", v: "" });
      const u = new URL(window.location.href);
      u.searchParams.set("tab", S.tab);
      window.history.replaceState(null, "", u);
      return desenhar();
    }
    const cn = t.closest("[data-frcfgnovo]");
    if (cn) return CFG_NOVO[cn.dataset.frcfgnovo]?.[1]();
    const prd = t.closest("[data-frper]");
    if (prd) {
      [S.de, S.ate] = prd.dataset.frper.split("|");
      S.custos = null;
      desenhar();
      await carregarCustos();
      return desenhar();
    }
    const cus = t.closest("[data-frcus]");
    if (cus) {
      S.v = cus.dataset.frcus;
      S.custos = null;
      desenhar();
      await carregarCustos();
      return desenhar();
    }
    const plan = t.closest("[data-frplan]");
    if (plan) {
      const [vid, pid] = plan.dataset.frplan.split("|");
      const v = vById(vid);
      return formIntervencao({ date: S.d.hoje, entryDate: S.d.hoje, vehicleId: vid, odometer: v?.odometer ?? "", type: "Manutenção Preventiva", status: "Concluída", planIds: [pid], description: (v?.maintenancePlans || []).find((p) => p.id === pid)?.nome || "" });
    }
    const pnp = t.closest('[data-pnpos^="abrir|"]');
    if (pnp) {
      const [, vid, pos, id] = pnp.dataset.pnpos.split("|");
      return pnAbrir(vid, pos, id);
    }
    if (t.closest("a[href]") && !t.closest("[data-frv]")) return;
    const abrir = [
      ["frv", (id) => (window.location.href = `/frota/viatura?id=${encodeURIComponent(id)}`)],
      ["frm", (id) => formMotorista(mById(id))],
      ["frab", (id) => formAbastecimento(S.d.abastecimentos.find((x) => x.id === id))],
      ["frint", (id) => formIntervencao(S.d.intervencoes.find((x) => x.id === id))],
      ["frocr", (id) => formOcorrencia(S.d.ocorrencias.find((x) => x.id === id))],
      ["frdoc", (id) => formDocumento(S.d.documentos.find((x) => x.id === id))],
      ["frseg", (id) => formSeguro(S.d.seguros.find((x) => x.id === id))],
      ["frpn", (id) => formPneu((S.d.pneus || []).find((x) => x.id === id))],
    ];
    for (const [attr, fn] of abrir) {
      const row = t.closest(`[data-${attr}]`);
      if (row) {
        e.preventDefault();
        return fn(row.dataset[attr]);
      }
    }
  });

  desenhar();
  await carregar();
}
