/**
 * P2 Plano de Pagamentos (o `V.fplan` do protótipo, v586/v589).
 *
 * As obrigações em aberto que vencem até ao fim da semana (ou todas, com
 * «incluir vencimentos futuros»), a tesouraria disponível em kwanzas (Contas
 * Principais + Fundo de Maneio) e o saldo depois do plano. O plano é só
 * planeamento: não regista pagamentos. Grava-se por semana (a segunda-feira).
 *
 * Os itens vêm das contas a pagar do Calendário Financeiro (`fromPayables`),
 * para o plano mostrar os mesmos números que o Calendário e os Fluxos.
 */

const N = (v) => Number(v) || 0;
const round2 = (v) => Math.round(N(v) * 100) / 100;

/** A segunda-feira da semana de um dia `AAAA-MM-DD`. */
function segunda(dia) {
  const d = new Date(`${String(dia).slice(0, 10)}T12:00:00Z`);
  const k = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - k);
  return d.toISOString().slice(0, 10);
}
const somaDias = (dia, n) => new Date(Date.parse(`${dia}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const fimDaSemana = (seg) => somaDias(seg, 6);

/**
 * Como no T5 Contas e Cartões: DEBITO = Conta Principal, PREPAGO = Fundo de Maneio.
 * O cartão de crédito não é dinheiro disponível: fica fora (null).
 */
const grupoConta = (tipo) => ({ DEBITO: "CP", PREPAGO: "FM" })[String(tipo || "").toUpperCase()] || null;

/**
 * Itens do plano. `cal`: itens do calendário (lado "P"); `pedidos`: Map(id → n.º do pedido).
 * Fica de fora o que é só compromisso (ainda não é dívida) e o que já está pago.
 */
function itensDoPlano(cal, { semana, ext = false, hoje, pedidos = new Map() }) {
  const ate = ext ? "9999-12-31" : fimDaSemana(semana);
  return (cal || [])
    .filter((i) => i.lado === "P" && i.estado !== "comp" && N(i.valor) > 0.005 && (!i.data || i.data <= ate))
    .map((i) => {
      const pedidoId = i.source === "PEDIDO_COMPRA" ? i.sourceId || null : null;
      return {
        k: i.id,
        d: i.data || null,
        v: round2(i.valorOriginal ?? i.valor),
        f: round2(i.valor),
        est: i.estado === "pp" && i.data && i.data < hoje ? "pp" : i.estado,
        atr: Boolean(i.data && i.data < hoje),
        g: i.grupo || "Outros",
        sub: i.sub || "",
        ent: i.entidade || "—",
        doc: i.doc || "",
        moeda: i.moeda || "AOA",
        pedidoId,
        pedidoNum: pedidoId ? pedidos.get(pedidoId) || "" : "",
      };
    })
    .sort((a, b) => String(a.d || "9999").localeCompare(String(b.d || "9999")) || b.f - a.f);
}

/** Tesouraria disponível em kwanzas, separada em Contas Principais e Fundo de Maneio. */
function tesouraria(contas) {
  const L = (contas || [])
    .filter((c) => (c.currency || "AOA") === "AOA" && c.card?.active !== false)
    .map((c) => ({ id: c.card?.id, nome: c.card?.label || c.card?.bank || "—", tipo: c.card?.type, grupo: grupoConta(c.card?.type), saldo: round2(c.cashBalance ?? c.balance) }))
    .filter((c) => c.grupo);
  const soma = (g) => round2(L.filter((c) => c.grupo === g).reduce((s, c) => s + c.saldo, 0));
  return { cp: soma("CP"), fm: soma("FM"), contas: L };
}

/** Resumo de um plano gravado: quantos itens, total planeado e quantos já não estão em aberto (pagos). */
function resumoPlano(plano, abertos) {
  const sel = Array.isArray(plano?.sel) ? plano.sel : [];
  const itens = Array.isArray(plano?.itens) ? plano.itens : [];
  const ult = (plano?.hist || []).slice(-1)[0] || null;
  return {
    semana: plano?.semana,
    n: sel.length,
    tot: round2(itens.reduce((s, i) => s + N(i.f), 0)),
    pagos: sel.filter((k) => !abertos.has(k)).length,
    por: ult?.por || null,
    em: ult?.em || null,
  };
}

/** Novo estado do plano de uma semana a gravar (guarda o histórico de quem gravou). */
function gravarPlano(anterior, { semana, sel, cp = true, fm = true, itens, por, agora = new Date().toISOString() }) {
  const abertos = new Map((itens || []).map((i) => [i.k, i]));
  const escolhidos = [...new Set(sel || [])].filter((k) => abertos.has(k) || (anterior?.sel || []).includes(k));
  const congelados = escolhidos.map((k) => {
    const i = abertos.get(k) || (anterior?.itens || []).find((x) => x.k === k) || { k };
    return { k, d: i.d || null, f: round2(i.f), ent: i.ent || "", doc: i.doc || "", pedidoId: i.pedidoId || null };
  });
  const tot = round2(congelados.reduce((s, i) => s + N(i.f), 0));
  return {
    semana,
    sel: escolhidos,
    cp: cp !== false,
    fm: fm !== false,
    itens: congelados,
    criadoPor: anterior?.criadoPor || por,
    criadoEm: anterior?.criadoEm || agora,
    hist: [...(anterior?.hist || []), { em: agora, por, n: escolhidos.length, tot }].slice(-30),
  };
}

module.exports = { segunda, fimDaSemana, grupoConta, itensDoPlano, tesouraria, resumoPlano, gravarPlano };
