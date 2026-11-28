/**
 * P3 Encontro de Contas — o `V.fenc` do protótipo (v682).
 *
 * Empresas que são ao mesmo tempo clientes e fornecedores da MBT: o terceiro
 * (fornecedor) tem `clientId` a apontar para o cliente, ou o mesmo nome. As
 * faturas compensam-se dentro da mesma empresa, sem passar pelo banco:
 *
 *  - do lado deles, os pedidos de pagamento em aberto (aprovados ou em
 *    pagamento) recebem um pagamento «por encontro de contas», sem conta;
 *  - do nosso lado, as faturas emitidas recebem um recebimento «Encontro de
 *    contas»; ou usa-se o seguro CAR que eles reteram na nossa fatura (fica
 *    registado no encontro, não mexe no em falta da fatura).
 *
 * O registo dos encontros (EC-AAAA-NNNN) fica em CompanySetting
 * `finance.encontros_contas` = { lista: [...] }. Só kwanzas.
 */

const N = (v) => Number(v) || 0;
const r2 = (v) => Math.round(N(v) * 100) / 100;

/** Nome normalizado para comparar empresas (sem acentos, «Lda», «SA», pontuação). */
function chaveNome(s) {
  return String(s || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\b(lda|limitada|sa|s a|su|unipessoal)\b/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** O que falta receber de uma fatura (líquido − recebido − notas de crédito). */
const faltaFatura = (i) => r2(Math.max(0, N(i.netAmount ?? i.grossAmount) - N(i.receivedAmount) - N(i.creditedAmount)));

/** Seguro CAR retido numa fatura ainda por usar (menos o que já foi usado em encontros). */
function seguroDisponivel(inv, encontros) {
  const usado = (encontros || []).reduce((s, c) => s + (c.L || []).filter((l) => l.tipo === "SEG" && l.id === inv.id).reduce((a, l) => a + N(l.valor), 0), 0);
  return r2(Math.max(0, N(inv.carInsuranceAmount) - usado));
}

/**
 * Empresas que são cliente e fornecedor.
 * @param suppliers  [{ id, name, nif, clientId }]
 * @param clients    [{ id, name }]
 * @param invoices   faturas em kwanzas `{ id, clientId, netAmount, grossAmount, receivedAmount, creditedAmount, carInsuranceAmount, ... }`
 * @param orders     pedidos em aberto `{ id, supplierId, falta, ... }`
 * @param encontros  lista gravada
 */
function entidades({ suppliers, clients, invoices, orders, encontros }) {
  const porNome = new Map((clients || []).map((c) => [chaveNome(c.name), c]));
  const out = [];
  for (const s of suppliers || []) {
    const cli = (s.clientId && (clients || []).find((c) => c.id === s.clientId)) || porNome.get(chaveNome(s.name));
    if (!cli || !chaveNome(s.name) || /gen[eé]rico|consumidor final/i.test(s.name || "")) continue;
    const X = (invoices || []).filter((i) => i.clientId === cli.id);
    const R = (orders || []).filter((o) => o.supplierId === s.id);
    if (!X.length || !R.length) continue;
    const EC = (encontros || []).filter((c) => c.k === s.id);
    const dc = r2(X.reduce((a, i) => a + faltaFatura(i), 0));
    const sg = r2(X.reduce((a, i) => a + seguroDisponivel(i, encontros), 0));
    const df = r2(R.reduce((a, o) => a + N(o.falta), 0));
    out.push({ k: s.id, nome: s.name, nif: s.nif || "", clientId: cli.id, cliente: cli.name, dc, sg, df, saldo: r2(dc - df), n: EC.length, nX: X.filter((i) => faltaFatura(i) > 0.5).length, nR: R.filter((o) => N(o.falta) > 0.5).length });
  }
  return out.sort((a, b) => a.nome.localeCompare(b.nome, "pt"));
}

/** Próximo número EC-AAAA-NNNN. */
function proximoNumero(lista, ano) {
  const pre = `EC-${ano}-`;
  const n = (lista || []).filter((c) => String(c.num || "").startsWith(pre)).reduce((m, c) => Math.max(m, Number(String(c.num).split("-")[2]) || 0), 0) + 1;
  return `${pre}${String(n).padStart(4, "0")}`;
}

/**
 * Valida e reparte o valor do encontro.
 * @param L   escolhidos do nosso lado: [{ tipo: "FT"|"SEG", id, ref, max }]
 * @param R   escolhidos do lado deles: [{ id, num, max }]
 * @param valor  valor a compensar
 * @returns {{ erro } | { L: [{tipo,id,ref,valor}], R: [{id,num,valor}] }}
 *   O seguro retido usa-se primeiro; os pedidos e as faturas pela ordem dada.
 */
function repartir(L, R, valor) {
  const V = r2(valor);
  const sL = r2((L || []).reduce((s, l) => s + N(l.max), 0));
  const sR = r2((R || []).reduce((s, r) => s + N(r.max), 0));
  if (!(L || []).length || !(R || []).length) return { erro: "Marque pelo menos um documento de cada lado." };
  if (!(V > 0)) return { erro: "Indique o valor a compensar." };
  const mx = r2(Math.min(sL, sR));
  if (V > mx + 0.01) return { erro: `O valor não pode ser maior do que ${mx.toLocaleString("pt-PT", { minimumFractionDigits: 2 })}.` };
  const aloca = (lista, campos) => {
    let rem = V;
    const out = [];
    for (const x of lista) {
      if (rem <= 0.004) break;
      const u = r2(Math.min(rem, N(x.max)));
      if (u <= 0.004) continue;
      out.push({ ...campos(x), valor: u });
      rem = r2(rem - u);
    }
    return out;
  };
  const ordL = [...L].sort((a, b) => (a.tipo === "SEG" ? 0 : 1) - (b.tipo === "SEG" ? 0 : 1));
  return {
    valor: V,
    L: aloca(ordL, (l) => ({ tipo: l.tipo, id: l.id, ref: l.ref || "" })),
    R: aloca(R, (r) => ({ id: r.id, num: r.num || "" })),
  };
}

module.exports = { chaveNome, faltaFatura, seguroDisponivel, entidades, proximoNumero, repartir };
