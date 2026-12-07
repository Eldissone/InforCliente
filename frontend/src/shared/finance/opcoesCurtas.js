/**
 * Listas de escolha (`<select>`) com nomes de obra muito compridos.
 *
 * O CSS só manda na largura do select fechado: a lista que abre é desenhada
 * pelo browser e fica tão larga como a opção mais comprida — com nomes de obra
 * de 150 caracteres, passava a ocupar o ecrã todo. Por isso encurta-se o texto
 * das opções compridas (com «…») e o nome completo fica na dica (`title`).
 *
 * O valor (`value`) não muda; só o texto que se vê.
 */

const MAX = 70;

function encurtar(opt) {
  if (opt.dataset.full) return;
  const txt = (opt.textContent || "").replace(/\s+/g, " ").trim();
  if (txt.length <= MAX) return;
  opt.dataset.full = txt;
  if (!opt.title) opt.title = txt;
  opt.textContent = `${txt.slice(0, MAX - 1).trimEnd()}…`;
}

function varrer(no) {
  if (no.nodeType !== 1) return;
  if (no.tagName === "OPTION") return encurtar(no);
  no.querySelectorAll?.("option").forEach(encurtar);
}

/** Encurta as opções que já existem e as que forem aparecendo na página. */
export function ativarOpcoesCurtas(root = document.body) {
  if (!root) return;
  varrer(root);
  new MutationObserver((muts) => {
    for (const m of muts) {
      if (m.type === "characterData") {
        const opt = m.target.parentElement;
        if (opt?.tagName === "OPTION" && opt.textContent !== opt.dataset.full && !opt.textContent.endsWith("…")) {
          delete opt.dataset.full;
          encurtar(opt);
        }
        continue;
      }
      m.addedNodes.forEach(varrer);
    }
  }).observe(root, { childList: true, subtree: true, characterData: true });
}
