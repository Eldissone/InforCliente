/**
 * RH-3 — cálculos dos ecrãs de salários (protótipo R3 `folha`, R4 `salLinhasTodas`,
 * R6 `pagosMes`). Funções puras: recebem os pedidos de pagamento de pessoal e as
 * fichas, e devolvem as tabelas. Não escrevem nada.
 *
 * Um pedido de pessoal (`requestType = PESSOAL`) traz em `typeData`:
 *   { sub: "Salário" | "Adiantamento" | "Subcontratados" …, mes: "AAAA-MM",
 *     linhas: [{ nome, iban, valor, personnelId? }] }
 * Num pedido de salários, uma linha com valor negativo é o desconto de um
 * adiantamento.
 */

const N = (v) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};
const r2 = (v) => Math.round(N(v) * 100) / 100;
const norm = (v) =>
  String(v ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();

const FORA = new Set(["NAO_APROVADO", "CANCELADO", "RASCUNHO"]);

/** SAL (salários), AD (adiantamento) ou SUB (subcontratados). */
function tipoPessoal(sub) {
  const s = norm(sub);
  if (s.includes("adiant")) return "AD";
  if (s.includes("subcontrat")) return "SUB";
  return "SAL";
}

/** Mês de referência do pedido: o indicado, senão o do vencimento / criação. */
function mesDoPedido(o) {
  const m = String(o.typeData?.mes || "").slice(0, 7);
  if (/^\d{4}-\d{2}$/.test(m)) return m;
  const d = o.dueDate || o.createdAt;
  return d ? new Date(d).toISOString().slice(0, 7) : "";
}

const nomeDe = (p) => [p.firstName, p.lastName].filter(Boolean).join(" ").trim();

/** Índices para ligar uma linha à ficha: pelo id; senão pelo nome, se for único. */
function indicePessoas(pessoas) {
  const porId = new Map(pessoas.map((p) => [p.id, p]));
  const contagem = new Map();
  pessoas.forEach((p) => contagem.set(norm(nomeDe(p)), (contagem.get(norm(nomeDe(p))) || 0) + 1));
  const porNome = new Map();
  pessoas.forEach((p) => {
    const k = norm(nomeDe(p));
    if (k && contagem.get(k) === 1) porNome.set(k, p);
  });
  return { porId, porNome };
}

/**
 * Todas as linhas dos pedidos de pessoal, uma por colaborador.
 * `pedidos`: [{ id, number, status, typeData, dueDate, createdAt, total, pago, estado }]
 */
function linhasPessoal(pedidos, pessoas) {
  const ix = indicePessoas(pessoas);
  const out = [];
  for (const o of pedidos) {
    if (FORA.has(o.status)) continue;
    const linhas = Array.isArray(o.typeData?.linhas) ? o.typeData.linhas : [];
    const tipo = tipoPessoal(o.typeData?.sub);
    const mes = mesDoPedido(o);
    const total = N(o.total);
    const frac = total > 0 ? Math.min(1, Math.max(0, N(o.pago) / total)) : 0;
    const mesDoPedidoIndicado = /^\d{4}-\d{2}$/.test(String(o.typeData?.mes || "").slice(0, 7));
    linhas.forEach((l, i) => {
      if (!l) return;
      const p = (l.personnelId && ix.porId.get(l.personnelId)) || ix.porNome.get(norm(l.nome)) || null;
      // Protótipo v… (R4): um adiantamento pode ser alocado a outro mês de salário (l.mes).
      const mesL = /^\d{4}-\d{2}$/.test(String(l.mes || "")) ? String(l.mes) : mes;
      out.push({
        pedidoId: o.id,
        pedido: o.number,
        estado: o.estado || "",
        estadoCodigo: o.estadoCodigo || "",
        data: o.dueDate ? new Date(o.dueDate).toISOString().slice(0, 10) : o.createdAt ? new Date(o.createdAt).toISOString().slice(0, 10) : "",
        tipo,
        mes: mesL,
        auto: !l.mes && !mesDoPedidoIndicado,
        i,
        personId: p ? p.id : null,
        chave: p ? `f:${p.id}` : `n:${norm(l.nome)}`,
        nome: p ? nomeDe(p) : String(l.nome || "—"),
        valor: r2(l.valor),
        pago: r2(N(l.valor) * frac),
      });
    });
  }
  return out;
}

/**
 * Câmbio de uma ficha (protótipo `salAOA`): o câmbio próprio da ficha, senão o da
 * tabela de câmbios da empresa (`rates`: { USD: { cambio } } ou { USD: 900 }).
 */
function cambioDe(p, rates = {}) {
  const m = String(p?.salaryCurrency || "AOA").toUpperCase();
  if (m === "AOA") return 1;
  if (N(p?.salaryExchangeRate) > 0) return N(p.salaryExchangeRate);
  const r = rates?.[m];
  return N(typeof r === "object" && r ? r.cambio : r) || 0;
}
/** Salário de ficha em AOA (sem câmbio conhecido, fica 0 — e a ficha é marcada «sem câmbio»). */
const fichaAOA = (p, rates) => (p ? r2(N(p.salaryLevel) * cambioDe(p, rates)) : 0);

/** Plano v746 RH — Condição Salarial: Nacional (por omissão) ou Estrangeiro. */
const origemDe = (p) => (norm(p?.workerOrigin) === "estrangeiro" ? "Estrangeiro" : "Nacional");

/**
 * Fator do salário esperado no mês (protótipo `salEsperado`):
 *  - Estrangeiro: +1 salário no mês do subsídio de férias (por omissão agosto) e +1 no do
 *    subsídio de Natal (por omissão dezembro);
 *  - Nacional: 13.º mês repartido de julho a dezembro (7/6 em cada um), salvo se desligado.
 */
function fatorEsperado(p, mes) {
  const mo = Number(String(mes || "").slice(5, 7));
  if (!mo) return 1;
  if (origemDe(p) === "Estrangeiro") return 1 + (mo === (Number(p.holidayPayMonth) || 8) ? 1 : 0) + (mo === (Number(p.christmasPayMonth) || 12) ? 1 : 0);
  return p?.split13th === false || mo < 7 ? 1 : 7 / 6;
}

/** O salário esperado do mês, em AOA. */
const esperadoAOA = (p, mes, rates) => (p ? r2(fichaAOA(p, rates) * fatorEsperado(p, mes)) : 0);

/** R3 Folha de Salários de um mês. */
function folhaMes(linhas, pessoas, mes, rates = {}) {
  const G = new Map();
  const grupo = (chave, p, nome) => {
    if (!G.has(chave))
      G.set(chave, {
        chave,
        personId: p ? p.id : null,
        nome: p ? nomeDe(p) : nome,
        cargo: p?.role || "",
        departamento: p?.department || "",
        ficha: fichaAOA(p, rates),
        esperado: esperadoAOA(p, mes, rates),
        origem: p ? origemDe(p) : "",
        moedaFicha: p?.salaryCurrency || "AOA",
        fichaOriginal: p ? N(p.salaryLevel) : 0,
        semCambio: Boolean(p && N(p.salaryLevel) > 0 && !cambioDe(p, rates)),
        bruto: 0,
        ad: 0,
        liq: 0,
        pago: 0,
        pedidos: [],
      });
    return G.get(chave);
  };
  // Quem tem salário na ficha entra sempre (para se ver «Sem pedido»).
  pessoas
    .filter((p) => p.active !== false && N(p.salaryLevel) > 0 && norm(p.contractType) !== "prestador de servicos")
    .forEach((p) => grupo(`f:${p.id}`, p, nomeDe(p)));
  const porId = new Map(pessoas.map((p) => [p.id, p]));
  linhas
    .filter((l) => l.tipo === "SAL" && l.mes === mes)
    .forEach((l) => {
      const g = grupo(l.chave, l.personId ? porId.get(l.personId) : null, l.nome);
      if (l.valor < 0) g.ad += -l.valor;
      else g.bruto += l.valor;
      g.liq += l.valor;
      g.pago += l.pago;
      if (!g.pedidos.some((x) => x.id === l.pedidoId)) g.pedidos.push({ id: l.pedidoId, numero: l.pedido, estado: l.estado, estadoCodigo: l.estadoCodigo });
    });
  // Adiantamentos de cada pessoa (todos) e o que está por descontar.
  const pend = new Map(adiantamentosPorDescontar(linhas).map((a) => [a.chave, a.pendente]));
  const adsDe = (chave) =>
    linhas.filter((l) => l.chave === chave && l.tipo === "AD" && l.valor > 0).map((l) => ({ pedido: l.pedido, pedidoId: l.pedidoId, mes: l.mes, valor: l.valor, estado: l.estado }));
  const itens = [...G.values()]
    .map((g) => {
      const bruto = r2(g.bruto),
        liq = r2(g.liq),
        pago = r2(g.pago);
      return {
        ...g,
        bruto,
        ad: r2(g.ad),
        liq,
        pago,
        falta: r2(Math.max(0, liq - pago)),
        semPedido: !g.pedidos.length,
        adPendente: r2(pend.get(g.chave) || 0),
        adiantamentos: adsDe(g.chave),
        // Diferença entre o que o pedido diz (bruto) e o salário esperado do mês pela
        // Condição Salarial (o nível da ficha, mais o 13.º ou os subsídios).
        diferenca: g.esperado && bruto ? r2(bruto - g.esperado) : null,
      };
    })
    .sort((a, b) => a.nome.localeCompare(b.nome, "pt"));
  const soma = (k) => r2(itens.reduce((s, x) => s + (N(x[k]) || 0), 0));
  return {
    mes,
    itens,
    totais: {
      bruto: soma("bruto"),
      ad: soma("ad"),
      liq: soma("liq"),
      pago: soma("pago"),
      falta: soma("falta"),
      ficha: soma("ficha"),
      esperado: soma("esperado"),
      porPagar: itens.filter((x) => x.falta > 0.5).length,
      semPedido: itens.filter((x) => x.semPedido).length,
      comDiferenca: itens.filter((x) => x.diferenca != null && Math.abs(x.diferenca) > 0.5).length,
    },
  };
}

/** Meses que têm pedidos de salários (mais recente primeiro). */
function mesesComSalarios(linhas) {
  return [...new Set(linhas.filter((l) => l.tipo === "SAL" && l.mes).map((l) => l.mes))].sort().reverse();
}

/** R4 Salários por Funcionário: por pessoa e ano, mês a mês. */
function salariosFuncionario(linhas, chave, ano) {
  const L = linhas.filter((l) => l.chave === chave && (!ano || String(l.mes).startsWith(String(ano))));
  const M = new Map();
  L.forEach((l) => {
    const m = M.get(l.mes) || { mes: l.mes, salarios: 0, adiantamentos: 0, subcontratados: 0 };
    if (l.tipo === "AD") m.adiantamentos += l.valor;
    else if (l.tipo === "SUB") m.subcontratados += l.valor;
    else m.salarios += l.valor;
    M.set(l.mes, m);
  });
  const meses = [...M.values()]
    .map((m) => ({ mes: m.mes, salarios: r2(m.salarios), adiantamentos: r2(m.adiantamentos), subcontratados: r2(m.subcontratados) }))
    .sort((a, b) => b.mes.localeCompare(a.mes));
  const soma = (k) => r2(meses.reduce((s, m) => s + m[k], 0));
  return {
    meses,
    totais: { salarios: soma("salarios"), adiantamentos: soma("adiantamentos"), subcontratados: soma("subcontratados") },
    linhas: L.map((l) => ({ mes: l.mes, tipo: l.tipo, pedido: l.pedido, pedidoId: l.pedidoId, i: l.i, data: l.data, auto: l.auto, estado: l.estado, estadoCodigo: l.estadoCodigo, valor: l.valor })).sort(
      (a, b) => String(b.data).localeCompare(String(a.data)) || String(b.pedido).localeCompare(String(a.pedido))
    ),
  };
}

/** Pessoas que aparecem nos pedidos ou nas fichas (para escolher no R4). */
function pessoasComSalarios(linhas, pessoas) {
  const P = new Map();
  pessoas.filter((p) => p.active !== false).forEach((p) => P.set(`f:${p.id}`, { chave: `f:${p.id}`, nome: nomeDe(p), ficha: true }));
  linhas.forEach((l) => {
    if (!P.has(l.chave)) P.set(l.chave, { chave: l.chave, nome: l.nome, ficha: Boolean(l.personId) });
  });
  return [...P.values()].sort((a, b) => a.nome.localeCompare(b.nome, "pt"));
}

/** R6 Custos por Cargo e Departamento num mês (pago = salários pagos desse mês). */
function custosMes(linhas, pessoas, mes, por = "dep", rates = {}) {
  const pagoPorPessoa = new Map();
  linhas
    .filter((l) => l.tipo === "SAL" && l.mes === mes && l.personId && l.valor > 0)
    .forEach((l) => pagoPorPessoa.set(l.personId, N(pagoPorPessoa.get(l.personId)) + l.valor));
  const chave = (p) => (por === "cargo" ? String(p.role || "").trim() || "Sem cargo" : p.department || "Sem departamento");
  const chave2 = (p) => (por === "cargo" ? p.department || "Sem departamento" : String(p.role || "").trim() || "Sem cargo");
  const G = new Map();
  const soma = (g, p) => {
    g.n += 1;
    g.ficha += fichaAOA(p, rates);
    g.pago += N(pagoPorPessoa.get(p.id));
    const vh = valorHora(p, rates);
    if (vh > 0) g.vh.push(vh);
    if (N(p.salaryLevel) > 0) g.comSalario = (g.comSalario || 0) + 1;
  };
  pessoas
    .filter((p) => p.active !== false || pagoPorPessoa.has(p.id))
    .forEach((p) => {
      const k = chave(p);
      const g = G.get(k) || { nome: k, n: 0, ficha: 0, pago: 0, vh: [], sub: new Map() };
      soma(g, p);
      const k2 = chave2(p);
      const s = g.sub.get(k2) || { nome: k2, n: 0, ficha: 0, pago: 0, vh: [] };
      soma(s, p);
      g.sub.set(k2, s);
      G.set(k, g);
    });
  const fecha = (g) => ({
    nome: g.nome,
    n: g.n,
    comSalario: g.comSalario || 0,
    ficha: r2(g.ficha),
    pago: r2(g.pago),
    mediaPorPessoa: g.n ? r2(g.pago / g.n) : 0,
    valorHoraMedio: g.vh.length ? r2(g.vh.reduce((a, b) => a + b, 0) / g.vh.length) : null,
  });
  const grupos = [...G.values()]
    .map((g) => ({ ...fecha(g), sub: [...g.sub.values()].map(fecha).sort((a, b) => b.pago - a.pago || b.ficha - a.ficha) }))
    .sort((a, b) => b.pago - a.pago || b.ficha - a.ficha);
  const totPago = r2(grupos.reduce((s, g) => s + g.pago, 0));
  return {
    mes,
    por: por === "cargo" ? "cargo" : "dep",
    grupos: grupos.map((g) => ({ ...g, pct: totPago ? r2((g.pago / totPago) * 100) : 0, sub: g.sub.map((x) => ({ ...x, pct: totPago ? r2((x.pago / totPago) * 100) : 0 })) })),
    totais: {
      n: grupos.reduce((s, g) => s + g.n, 0),
      comSalario: grupos.reduce((s, g) => s + g.comSalario, 0),
      ficha: r2(grupos.reduce((s, g) => s + g.ficha, 0)),
      pago: totPago,
    },
  };
}

/**
 * Adiantamentos por descontar (protótipo `adiantPend`): por pessoa, o que foi
 * adiantado menos o que já foi descontado em pedidos de salários (linhas negativas).
 */
function adiantamentosPorDescontar(linhas) {
  const P = new Map();
  linhas.forEach((l) => {
    const g = P.get(l.chave) || { chave: l.chave, nome: l.nome, adiantado: 0, descontado: 0, pedidos: [] };
    if (l.tipo === "AD" && l.valor > 0) {
      g.adiantado += l.valor;
      if (!g.pedidos.some((x) => x.id === l.pedidoId)) g.pedidos.push({ id: l.pedidoId, numero: l.pedido });
    } else if (l.tipo === "SAL" && l.valor < 0) g.descontado += -l.valor;
    P.set(l.chave, g);
  });
  return [...P.values()]
    .map((g) => ({ ...g, adiantado: r2(g.adiantado), descontado: r2(g.descontado), pendente: r2(g.adiantado - g.descontado) }))
    .filter((g) => g.pendente > 0.5)
    .sort((a, b) => b.pendente - a.pendente);
}

/** Soma dos pedidos de salários de um mês (líquido, como o total dos pedidos). */
const salariosDoMes = (linhas, mes) => r2(linhas.filter((l) => l.tipo === "SAL" && l.mes === mes).reduce((s, l) => s + l.valor, 0));

/** Valor por hora da ficha (protótipo `funcValorHora`): o custo/hora gravado, senão salário ÷ 176 h. */
const HORAS_MES = 176;
const valorHora = (p, rates = {}) => (N(p?.hourlyCost) > 0 ? r2(p.hourlyCost) : fichaAOA(p, rates) > 0 ? r2(fichaAOA(p, rates) / HORAS_MES) : 0);

module.exports = {
  origemDe,
  fatorEsperado,
  esperadoAOA,
  cambioDe,
  fichaAOA,
  HORAS_MES,
  valorHora,
  adiantamentosPorDescontar,
  salariosDoMes,
  tipoPessoal,
  mesDoPedido,
  linhasPessoal,
  folhaMes,
  mesesComSalarios,
  salariosFuncionario,
  pessoasComSalarios,
  custosMes,
};
