/**
 * Cores distintas por estado em todo o sistema — protótipo v700.
 *
 * «Por aprovar» deixa de ter a mesma cor de «Por pagar / Em aberto»: cada estado
 * tem a sua cor, em todas as listas, sem mexer em nenhum ecrã. Lê-se o texto das
 * etiquetas de estado já existentes (.fcal-pill, .finance-chip, .finance-badge,
 * .cm-pill) e junta-se uma classe `st-*`. Só muda a cor — nada mais.
 *
 * Etiquetas que não são um estado conhecido (ex.: «mais barata», «atual») ficam
 * exatamente como estavam.
 */

const MAP = [
  [/^(por aprovar|pendente( de aprovação)?|aguarda aprovação|a aprovar|submetid[ao])$/, "apr"],
  [/^(↻ )?reaprova/, "reap"],
  [/^(por pagar|em aberto|a pagar|aprovad[ao]|por receber|previsto)$/, "pag"],
  [/^(pag[oa]|recebid[oa]s?|liquidad[ao]|conciliad[ao]|fechad[ao]|regularizad[ao])$/, "ok"],
  [/^(pag[oa]|recebid[oa]s?) em parte$|^parcial/, "parc"],
  [/^atrasad[oa]s?$|^vencid[oa]/, "atr"],
  [/^rejeitad[oa]$|^anulad[ao]$|^recusad[ao]$/, "rej"],
  [/^em trânsito/, "tra"],
  [/^em pausa$/, "pau"],
  [/^em cotação$/, "cot"],
];
const ALL = MAP.map((m) => `st-${m[1]}`);
const SEL = ".fcal-pill, .finance-chip, .finance-badge, .cm-pill";

function classeDe(texto) {
  const t = String(texto || "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
  if (!t || t.length > 40) return "";
  for (const [re, c] of MAP) if (re.test(t)) return c;
  return "";
}

function pintar(root = document) {
  root.querySelectorAll(SEL).forEach((p) => {
    // Etiquetas com ícones ou outros elementos lá dentro não são estados.
    if (p.children.length) return;
    const t = p.textContent;
    if (p.dataset.stt === t) return;
    p.dataset.stt = t;
    p.classList.remove(...ALL);
    const c = classeDe(t);
    if (c) p.classList.add(`st-${c}`);
  });
}

const CSS = [
  ["apr", "#fff0d4", "#8a4b00", "#f2c97a"],
  ["reap", "#e9e2ff", "#5a3fb5", "#cfc2f5"],
  ["pag", "#e1ecff", "#1b4f9c", "#b5cdf3"],
  ["ok", "#dff3e6", "#16653a", "#a9dcbb"],
  ["parc", "#eef6d6", "#4f6a10", "#cfe39a"],
  ["atr", "#fde3e3", "#a11d1d", "#f2b0b0"],
  ["rej", "#ececec", "#4a4a4a", "#c9c9c9"],
  ["tra", "#dcf4f1", "#0d6b5f", "#9fd9d0"],
  ["pau", "#f3f1ec", "#6b6457", "#c8c0ae"],
  ["cot", "#f6ece2", "#7a4d22", "#e0c4a6"],
]
  .map(
    ([k, bg, fg, bd]) =>
      `:is(.fcal-pill,.finance-chip,.finance-badge,.cm-pill).st-${k}{background:${bg}!important;color:${fg}!important;box-shadow:inset 0 0 0 1px ${bd}!important}`
  )
  .join("\n");

let ligado = false;

export function initStatusPills() {
  if (ligado || typeof document === "undefined" || !document.body) return;
  ligado = true;
  const st = document.createElement("style");
  st.dataset.statusPills = "1";
  st.textContent = `${CSS}
:is(.fcal-pill,.finance-chip,.finance-badge,.cm-pill).st-rej{text-decoration:line-through;text-decoration-color:#999}
:is(.fcal-pill,.finance-chip,.finance-badge,.cm-pill).st-pau{box-shadow:none!important;outline:1px dashed #c8c0ae;outline-offset:-1px}`;
  document.head.appendChild(st);

  let pendente = 0;
  const mo = new MutationObserver(() => {
    if (pendente) return;
    pendente = requestAnimationFrame(() => {
      pendente = 0;
      try {
        pintar();
      } catch {
        /* só cor — nunca deve partir a página */
      }
    });
  });
  mo.observe(document.body, { childList: true, subtree: true, characterData: true });
  pintar();
}

// Para testes.
export const __test = { classeDe };
