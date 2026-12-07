/**
 * Janela lateral do protótipo (`fxOpen`/`fxHead`): abre à direita, com a altura toda do
 * ecrã e por cima do cabeçalho; título com a etiqueta em cima, «Fechar» no canto e o
 * corpo com scroll. Fecha com «Fechar», Esc ou um clique no fundo escuro.
 *
 *   abrirLateral({ kicker, titulo, subtitulo, corpo, onRender: ({ panel, close }) => {} })
 *
 * `panel` é o elemento do corpo (onde estão os campos); `close()` fecha.
 */

import { escapeFinanceHtml as esc } from "../financePage.js";

/**
 * Plano v746 (secção 5): legenda das cores dos campos, como no protótipo (`legend()`):
 * amarelo = introdução manual · azul = lista suspensa · cinzento = automático.
 */
export const legendaCampos = () =>
  `<div class="campo-legenda" aria-label="Legenda dos campos"><span><i class="cl-m"></i>Introdução manual</span><span><i class="cl-l"></i>Lista suspensa</span><span><i class="cl-a"></i>Automático</span></div>`;

let aberta = null;

export function abrirLateral({ kicker = "", titulo = "", subtitulo = "", corpo = "", onRender, onClose, largura = "min(1180px, 72vw)" } = {}) {
  aberta?.();
  const ov = document.createElement("div");
  ov.className = "jl-ov";
  ov.setAttribute("role", "dialog");
  ov.setAttribute("aria-modal", "true");
  ov.innerHTML = `
    <aside class="jl-pan" style="width:${largura}">
      <header class="jl-head">
        <div>
          ${kicker ? `<div class="jl-kick">${esc(kicker)}</div>` : ""}
          <h2 class="jl-tit" data-jltit>${esc(titulo)}</h2>
          ${subtitulo ? `<p class="jl-sub">${esc(subtitulo)}</p>` : ""}
          ${legendaCampos()}
        </div>
        <button type="button" class="finance-btn jl-x" data-jlx>Fechar</button>
      </header>
      <div class="jl-body">${corpo}</div>
    </aside>`;
  document.body.appendChild(ov);
  document.body.classList.add("jl-aberta");
  const pan = ov.querySelector(".jl-pan");
  requestAnimationFrame(() => ov.classList.add("on"));

  const onKey = (e) => {
    if (e.key === "Escape") close();
  };
  function close() {
    document.removeEventListener("keydown", onKey);
    ov.classList.remove("on");
    document.body.classList.remove("jl-aberta");
    setTimeout(() => ov.remove(), 180);
    aberta = null;
    onClose?.();
  }
  aberta = close;
  document.addEventListener("keydown", onKey);
  ov.addEventListener("click", (e) => {
    if (e.target === ov || e.target.closest("[data-jlx]")) close();
  });
  const panel = pan.querySelector(".jl-body");
  /** Muda o título (ex.: depois de gravar, «Nova» passa a «DSC-2026-0013»). */
  const setTitulo = (t) => {
    const h = pan.querySelector("[data-jltit]");
    if (h) h.textContent = t;
  };
  onRender?.({ panel, close, setTitulo });
  // só de consulta (sem campos para preencher): sem legenda
  if (!panel.querySelector("input:not([type=hidden]):not([type=file]):not([disabled]), select:not([disabled]), textarea:not([disabled])")) pan.querySelector(".campo-legenda")?.remove();
  return close;
}
