const test = require("node:test");
const assert = require("node:assert/strict");
const { estadoCartao, gerirCartao, historicoCartao } = require("../src/services/finance/cards");

const HOJE = "2026-12-05";
const base = (o = {}) => ({ active: true, hasCard: true, cardStatus: "ATIVO", lastDigits: "1234", validade: "2027-06", cardHistory: [], previousCards: [], ...o });

test("v742: estado pela validade — válido, a caducar em ≤ 2 meses, caducado, sem validade", () => {
  assert.equal(estadoCartao(base(), HOJE).k, "ok");
  assert.equal(estadoCartao(base({ validade: "2027-02" }), HOJE).k, "breve");
  assert.equal(estadoCartao(base({ validade: "2026-12" }), HOJE).k, "breve"); // ainda vale este mês
  const cad = estadoCartao(base({ validade: "2026-11" }), HOJE);
  assert.equal(cad.k, "caducado");
  assert.match(cad.bloq, /caducou em 11\/2026/);
  const sv = estadoCartao(base({ validade: "" }), HOJE);
  assert.equal(sv.k, "semval");
  assert.equal(sv.bloq, null); // avisa mas deixa alocar
});

test("v742/v746: conta inativa, sem cartão, anulado e novo cartão pedido não se alocam", () => {
  assert.equal(estadoCartao(base({ active: false }), HOJE).k, "inativa");
  assert.equal(estadoCartao(base({ hasCard: false }), HOJE).k, "semcartao");
  // conta principal antiga sem dados de cartão = sem cartão
  assert.equal(estadoCartao(base({ type: "DEBITO", lastDigits: "", validade: "" }), HOJE).k, "semcartao");
  // cartão de fundo de maneio sem dados: só avisa (não bloqueia a alocação)
  const fm = estadoCartao(base({ type: "PREPAGO", lastDigits: "", validade: "" }), HOJE);
  assert.equal(fm.k, "semval");
  assert.equal(fm.bloq, null);
  const an = estadoCartao(base({ cardStatus: "ANULADO", cardReason: "Perdido / Roubado", lastDigits: "", validade: "" }), HOJE);
  assert.equal(an.t, "Perdido / Roubado");
  assert.ok(an.bloq);
  const p = estadoCartao(base({ cardStatus: "PEDIDO", cardRequest: { em: "2026-12-01" } }), HOJE);
  assert.equal(p.k, "pedido");
  assert.match(p.bloq, /01\/12\/2026/);
});

test("Gerir Cartão: pedir e receber o novo cartão guarda o anterior no histórico", () => {
  const c = base({ validade: "2026-11" });
  const r1 = gerirCartao(c, "pedir", {}, { por: "Ana", hoje: HOJE });
  assert.equal(r1.patch.cardStatus, "PEDIDO");
  assert.equal(r1.patch.cardRequest.motivo, "Caducado"); // caducado: motivo automático
  const c2 = { ...c, ...r1.patch };
  assert.equal(gerirCartao(c2, "pedir", {}, { hoje: HOJE }).erro, "Já há um novo cartão pedido.");
  assert.ok(gerirCartao(c2, "recebido", { ult4: "77", validade: "2029-01" }, { hoje: HOJE }).erro);
  assert.ok(gerirCartao(c2, "recebido", { ult4: "7310", validade: "2026-10" }, { hoje: HOJE }).erro); // validade já passou
  const r2 = gerirCartao(c2, "recebido", { ult4: "7310", validade: "2029-01" }, { por: "Ana", hoje: HOJE });
  assert.equal(r2.patch.lastDigits, "7310");
  assert.equal(r2.patch.cardStatus, "ATIVO");
  assert.equal(r2.patch.cardRequest, null);
  assert.equal(r2.patch.previousCards.length, 1);
  assert.equal(r2.patch.previousCards[0].ult4, "1234");
  const H = historicoCartao({ ...c2, ...r2.patch });
  assert.equal(H.length, 3);
  assert.ok(H.some((x) => /retirado: substituído \(Caducado\)/.test(x.t)));
});

test("Gerir Cartão: anular só o cartão deixa a conta ativa; anular a conta inativa-a; alocado não se anula", () => {
  const c = base();
  assert.match(gerirCartao(c, "anular", {}, { hoje: HOJE, alocado: "João" }).erro, /alocado a João/);
  assert.equal(gerirCartao(c, "anular", { motivo: "Inventado" }, { hoje: HOJE }).erro, "Motivo desconhecido.");
  const a = gerirCartao(c, "anular", { motivo: "Estragado" }, { hoje: HOJE });
  assert.equal(a.patch.cardStatus, "ANULADO");
  assert.equal(a.patch.cardReason, "Estragado");
  assert.equal(a.patch.active, undefined);
  assert.equal(a.patch.lastDigits, null);
  const c2 = { ...c, ...a.patch };
  assert.equal(estadoCartao(c2, HOJE).t, "Estragado");
  assert.equal(gerirCartao(c2, "anular", {}, { hoje: HOJE }).erro, "A conta já não tem cartão.");
  // registar um cartão numa conta que ficou sem cartão: não arquiva nada de novo
  const r = gerirCartao(c2, "recebido", { ult4: "5555", validade: "2028-03" }, { hoje: HOJE });
  assert.equal(r.patch.previousCards.length, 1);
  assert.ok(r.patch.cardHistory.some((x) => x.t.startsWith("Cartão registado")));
  const ac = gerirCartao(c, "anularConta", {}, { hoje: HOJE });
  assert.equal(ac.patch.active, false);
  const re = gerirCartao({ ...c, ...ac.patch }, "reativar", {}, { hoje: HOJE });
  assert.equal(re.patch.active, true);
});
