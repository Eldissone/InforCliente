/**
 * Plano v746 (secção 5, protótipo `t746`): ordenar qualquer tabela ao clicar no cabeçalho
 * (▾ do menor para o maior, ▴ ao contrário; terceiro clique na mesma coluna volta à ordem
 * original).
 *
 *  - Lê o texto de cada célula: números à portuguesa (1 234,56 · −20 000,00 · 12 %), datas
 *    dd/mm/aaaa e texto (com números por ordem natural). Vazios e «—» ficam no fim.
 *  - Só ordena tabelas simples: uma linha de cabeçalho e todas as linhas do corpo com o mesmo
 *    número de células (sem colspan). Ficam de fora as que já ordenam sozinhas (um cabeçalho
 *    com atributo «…sort…»), as marcadas com `data-nosort` e os cabeçalhos com botões, caixas
 *    ou ligações.
 *  - A ordem escolhida mantém-se quando a página volta a desenhar a tabela (filtros, pesquisa).
 */

const ESTADO = new Map(); // chave da tabela → { col, dir: 1 | -1 }

const limpar = (t) => String(t || "").replace(/\s+/g, " ").trim();

function valor(td) {
  const t = limpar(td?.textContent);
  if (!t || t === "—" || t === "-" || t === "•••") return { vazio: true };
  const d = t.match(/^(\d{2})\/(\d{2})\/(\d{4})/);
  if (d) return { n: Number(`${d[3]}${d[2]}${d[1]}`) };
  // o número no início da célula (pode ter uma segunda linha: «esperado …», a moeda, uma nota)
  const m = t.replace(/[−–]/g, "-").match(/^[-+]?\d{1,3}(?:[\s  .]\d{3})*(?:,\d+)?(?![\d/])|^[-+]?\d+(?:,\d+)?(?![\d/])/);
  if (m) return { n: Number(m[0].replace(/[\s  .]/g, "").replace(",", ".")) };
  return { s: t };
}

function comparar(a, b) {
  if (a.vazio || b.vazio) return a.vazio && b.vazio ? 0 : a.vazio ? 1 : -1;
  if (a.n !== undefined && b.n !== undefined) return a.n - b.n;
  return String(a.s ?? a.n).localeCompare(String(b.s ?? b.n), "pt", { numeric: true, sensitivity: "base" });
}

function cabecalhos(table) {
  const linhas = table.tHead ? [...table.tHead.rows] : [];
  return linhas.length === 1 ? [...linhas[0].cells] : null;
}

const chaveDe = (table, ths) => `${location.pathname}|${ths.map((th) => limpar(th.textContent).replace(/[▾▴]/g, "")).join("|")}`;

function podeOrdenar(table) {
  if (!table || table.closest("[data-nosort]") || table.matches("[data-nosort]")) return null;
  const ths = cabecalhos(table);
  if (!ths || !ths.length || ths.some((th) => th.colSpan > 1)) return null;
  if (ths.some((th) => [...th.attributes].some((a) => /sort/i.test(a.name)))) return null;
  const corpo = table.tBodies[0];
  if (!corpo || corpo.rows.length < 2) return null;
  if ([...corpo.rows].some((tr) => tr.cells.length !== ths.length || [...tr.cells].some((td) => td.colSpan > 1))) return null;
  return ths;
}

function marcar(ths, col, dir) {
  ths.forEach((th, i) => {
    th.classList.toggle("t-ord-on", i === col && dir !== 0);
    th.classList.toggle("t-ord-up", i === col && dir === -1);
  });
}

function aplicar(table, ths, col, dir) {
  const corpo = table.tBodies[0];
  const linhas = [...corpo.rows];
  // a ordem original fica guardada na própria linha, para o terceiro clique
  linhas.forEach((tr, i) => {
    if (tr.dataset.tOrd0 === undefined) tr.dataset.tOrd0 = String(i);
  });
  const ord = linhas
    .map((tr) => ({ tr, v: valor(tr.cells[col]), o: Number(tr.dataset.tOrd0) }))
    .sort((a, b) => (dir === 0 ? a.o - b.o : comparar(a.v, b.v) * dir || a.o - b.o));
  ord.forEach(({ tr }) => corpo.appendChild(tr));
  marcar(ths, col, dir);
  // para saber depois se a tabela foi redesenhada (linhas novas) ou só mudou de ordem aqui
  table._tOrd = { corpo, primeira: corpo.rows[0], sig: `${col}:${dir}:${corpo.rows.length}` };
}

document.addEventListener("click", (e) => {
  const th = e.target.closest?.("thead th");
  if (!th || e.target.closest("button, a, input, select, label, textarea")) return;
  const table = th.closest("table");
  const ths = podeOrdenar(table);
  if (!ths) return;
  const col = ths.indexOf(th);
  if (col < 0) return;
  const k = chaveDe(table, ths);
  const atual = ESTADO.get(k);
  const dir = !atual || atual.col !== col ? 1 : atual.dir === 1 ? -1 : 0;
  if (dir === 0) ESTADO.delete(k);
  else ESTADO.set(k, { col, dir });
  aplicar(table, ths, col, dir);
});

// Quando a página volta a desenhar a tabela, repõe a ordem escolhida.
let pendente = false;
function repor() {
  pendente = false;
  if (!ESTADO.size) return;
  document.querySelectorAll("table").forEach((table) => {
    const ths = podeOrdenar(table);
    if (!ths) return;
    const e = ESTADO.get(chaveDe(table, ths));
    if (!e) return;
    const corpo = table.tBodies[0];
    const t = table._tOrd;
    if (t && t.corpo === corpo && t.primeira === corpo.rows[0] && t.sig === `${e.col}:${e.dir}:${corpo.rows.length}`) return;
    aplicar(table, ths, e.col, e.dir);
  });
}
new MutationObserver((muts) => {
  if (pendente || !ESTADO.size) return;
  if (!muts.some((m) => [...m.addedNodes].some((n) => n.nodeType === 1 && (n.matches?.("table, tbody, tr") || n.querySelector?.("table"))))) return;
  pendente = true;
  setTimeout(repor, 0);
}).observe(document.documentElement, { childList: true, subtree: true });

// Tabelas compactas (t746): uma célula cortada com «…» mostra o texto todo ao passar o rato.
document.addEventListener("mouseover", (e) => {
  const td = e.target.closest?.("table.t746 td");
  if (!td || td.hasAttribute("title") || td.scrollWidth <= td.clientWidth) return;
  td.title = limpar(td.textContent);
});
