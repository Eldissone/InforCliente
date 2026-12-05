const test = require("node:test");
const assert = require("node:assert/strict");
const D = require("../src/services/finance/documentos");

test("Documentos: tipo do anexo pelo nome e pelos dados da fatura", () => {
  assert.equal(D.tipoDoAnexo("fatura-FT 12.pdf"), "Fatura");
  assert.equal(D.tipoDoAnexo("fatura-x.pdf", { tipo: "AF" }), "Autofaturação");
  assert.equal(D.tipoDoAnexo("comprovativo-transf.pdf"), "Comprovativo de Pagamento");
  assert.equal(D.tipoDoAnexo("proforma-123.pdf"), "Proforma");
  assert.equal(D.tipoDoAnexo("foto.jpg"), "Outro documento do pedido");
});

test("Documentos: o que falta num pedido pago", () => {
  const base = { status: "CONCLUIDO", items: [{ docException: null }], temFatura: false, temComprovativo: false, conciliado: false };
  assert.deepEqual(D.documentosEmFalta(base), ["fatura", "comprovativo"]);
  assert.deepEqual(D.documentosEmFalta({ ...base, conciliado: true }), ["fatura"]);
  assert.deepEqual(D.documentosEmFalta({ ...base, items: [{ docException: "DSC" }], temComprovativo: true }), []);
  assert.deepEqual(D.documentosEmFalta({ ...base, status: "APROVADO" }), [], "por pagar ainda não falta nada");
  assert.equal(D.pedidoPronto({ ...base, temFatura: true, conciliado: true }), true);
});

test("Documentos: estado de envio e filtros do X-Soft", () => {
  const docs = D.comEstado(
    [
      { key: "a", tipo: "Fatura", data: "2026-11-02", ref: "REQ-1", pronto: true },
      { key: "b", tipo: "Comprovativo de Pagamento", data: "2026-12-01", ref: "REQ-2", pronto: false },
      { key: "c", tipo: "Fatura", data: "2026-12-03", ref: "REQ-3" },
    ],
    [
      { key: "b", status: "ENVIADO", byName: "Ana", at: "2026-12-04" },
      { key: "c", status: "NAO_ENVIAR", reason: "duplicado" },
    ]
  );
  assert.deepEqual(D.filtrarXsoft(docs, { est: "pend" }).map((d) => d.key), ["a"]);
  assert.deepEqual(D.filtrarXsoft(docs, { est: "env" }).map((d) => d.key), ["b"]);
  assert.deepEqual(D.filtrarXsoft(docs, { est: "nao" }).map((d) => d.key), ["c"]);
  assert.deepEqual(D.filtrarXsoft(docs, { est: "todos", tipo: "Fatura", mes: "2026-12" }).map((d) => d.key), ["c"]);
  assert.deepEqual(D.filtrarXsoft(docs, { est: "pronto" }).map((d) => d.key), ["a"]);
  assert.deepEqual(D.filtrarXsoft(docs, { est: "todos", q: "req-2" }).map((d) => d.key), ["b"]);
});

test("Documentos: a expirar em 30 dias", () => {
  const L = D.aExpirar([{ validade: "2026-12-20" }, { validade: "2027-03-01" }, { validade: "2026-11-01" }, {}], "2026-12-05");
  assert.equal(L.length, 2);
});
