/**
 * Protótipo v732 / v750 / v752 — comprovativos guardados no próprio movimento bancário.
 *
 * - Cada saída fica com o seu **Comprovativo de Pagamento**; cada entrada (exceto
 *   transferências internas) com o seu **Comprovativo de Recebimento** — devoluções de
 *   fornecedores e de fundo de maneio, empréstimos recebidos, reembolsos, recebimentos.
 * - Quando um pedido foi pago por várias saídas e tem vários comprovativos, cada saída
 *   fica com o seu, por esta ordem (v732/v752):
 *     1. data e valor escritos no nome do ficheiro («…_1.250.000,00_… 12NOV26.pdf»);
 *     2. só a data; 3. só o valor;
 *     4. nome do ficheiro igual à descrição do movimento;
 *     5. «TRANCHE N» pela ordem das saídas;
 *     6. palavras em comum (≥ 60 % das palavras do nome, sem empate);
 *     7. por fim, pela ordem (quando sobram tantos ficheiros como saídas).
 */

const TIPO_PAG = "Comprovativo de Pagamento";
const TIPO_REC = "Comprovativo de Recebimento";
const MAX = 20;

const N = (v) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};
const dia = (d) => (d ? new Date(d).toISOString().slice(0, 10) : "");
const MES = { JAN: 1, FEV: 2, FEB: 2, MAR: 3, ABR: 4, APR: 4, MAI: 5, MAY: 5, JUN: 6, JUL: 7, AGO: 8, AUG: 8, SET: 9, SEP: 9, OUT: 10, OCT: 10, NOV: 11, DEZ: 12, DEC: 12 };
const norm = (s) =>
  String(s || "")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase();

/** O tipo do comprovativo de um movimento: entrada → recebimento; saída → pagamento; transferência interna → nenhum. */
function tipoComprovativo(m) {
  if (!m || m.movementType === "TRANSFERENCIA_INTERNA") return null;
  return m.direction === "ENTRADA" ? TIPO_REC : TIPO_PAG;
}

/** Os anexos guardados no movimento (sempre uma lista válida). */
function anexosDe(m) {
  return (Array.isArray(m?.attachments) ? m.attachments : []).filter((a) => a && a.url);
}

/** Junta um anexo à lista (o mesmo URL, ou o mesmo nome e tamanho, não se repete). Devolve a lista nova. */
function juntarAnexo(lista, a) {
  const L = (Array.isArray(lista) ? lista : []).filter((x) => x && x.url);
  const nome = norm(a.nome).replace(/^(comprovativo|recibo)-/, "");
  const igual = L.some((x) => x.url === a.url || (a.tam && x.tam === a.tam && norm(x.nome).replace(/^(comprovativo|recibo)-/, "") === nome));
  return igual ? L : [...L, a].slice(-MAX);
}

/** Data (AAAA-MM-DD) e valor escritos no nome do ficheiro, quando os há. */
function nomeInfo(nome) {
  const n = String(nome || "")
    .toUpperCase()
    .replace(/\.[A-Z0-9]{2,5}$/, "")
    .trim();
  let d = "";
  let v = null;
  const M = n.match(/(\d{1,2})\s*(JAN|FEV|FEB|MAR|ABR|APR|MAI|MAY|JUN|JUL|AGO|AUG|SET|SEP|OUT|OCT|NOV|DEZ|DEC)\s*(\d{2,4})$/);
  if (M) {
    const y = M[3].length === 2 ? `20${M[3]}` : M[3];
    d = `${y}-${String(MES[M[2]]).padStart(2, "0")}-${M[1].padStart(2, "0")}`;
  }
  const V = n.match(/_(\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?|\d+,\d{2})(?=_)/g);
  if (V) v = N(V[V.length - 1].slice(1).replace(/\./g, "").replace(",", "."));
  return { d, v };
}

/**
 * Emparelha saídas e comprovativos. `movs` = [{ id, movementDate, effectiveDate, amount, description }],
 * `anexos` = [{ url, nome }]. Devolve Map(movId → anexo); fica de fora o que não se identifica sem dúvida.
 */
function emparelhar(movs, anexos) {
  const out = new Map();
  const used = new Set();
  const I = (anexos || []).map((a) => ({ a, ...nomeInfo(a.nome) }));
  const L = movs || [];
  const av = (m) => Math.abs(N(m.amount));
  const datas = (m) => [dia(m.movementDate), dia(m.effectiveDate)].filter(Boolean);
  const pass = (f) =>
    L.forEach((m) => {
      if (out.has(m.id)) return;
      const c = I.filter((x) => !used.has(x.a.url) && f(x, m));
      if (c.length === 1) {
        out.set(m.id, c[0].a);
        used.add(c[0].a.url);
      }
    });
  pass((x, m) => x.d && datas(m).includes(x.d) && x.v != null && Math.abs(x.v - av(m)) < 0.5);
  pass((x, m) => x.d && datas(m).includes(x.d));
  pass((x, m) => !x.d && x.v != null && Math.abs(x.v - av(m)) < 0.5);
  const nz = (s) =>
    norm(String(s || "").replace(/\.[a-z0-9]{2,5}$/i, ""))
      .replace(/[^a-z0-9]+/g, " ")
      .trim();
  pass((x, m) => {
    const f = nz(x.a.nome);
    return Boolean(f) && f === nz(m.description);
  });
  const tr = (n) => {
    const k = String(n || "").toUpperCase().match(/TRANCHE\s*(\d+)/);
    return k ? Number(k[1]) : null;
  };
  const ordM = (X) => X.slice().sort((p, q) => dia(p.movementDate).localeCompare(dia(q.movementDate)) || String(p.id).localeCompare(String(q.id)));
  {
    const RA = I.filter((x) => !used.has(x.a.url) && tr(x.a.nome) != null).sort((p, q) => tr(p.a.nome) - tr(q.a.nome));
    const RM = ordM(L.filter((m) => !out.has(m.id)));
    if (RA.length > 1 && RA.length === RM.length && RA.every((x, i) => !x.d || datas(RM[i]).includes(x.d))) {
      RA.forEach((x, i) => {
        out.set(RM[i].id, x.a);
        used.add(x.a.url);
      });
    }
  }
  {
    const tk = (s) => new Set(nz(s).split(" ").filter((w) => w.length > 1));
    const S = [];
    L.filter((m) => !out.has(m.id)).forEach((m) => {
      const T = tk(m.description);
      I.filter((x) => !used.has(x.a.url)).forEach((x) => {
        const A = tk(x.a.nome);
        let c = 0;
        A.forEach((w) => T.has(w) && c++);
        S.push([c / Math.max(1, A.size), m, x]);
      });
    });
    S.sort((p, q) => q[0] - p[0]);
    S.forEach(([sc, m, x]) => {
      if (out.has(m.id) || used.has(x.a.url) || sc < 0.6) return;
      const alt = S.filter((z) => z[1] === m && z[2] !== x && !used.has(z[2].a.url) && z[0] >= sc - 0.05);
      if (alt.length) return;
      out.set(m.id, x.a);
      used.add(x.a.url);
    });
  }
  {
    const RM = ordM(L.filter((m) => !out.has(m.id)));
    const RA = I.filter((x) => !used.has(x.a.url)).sort((p, q) => (p.d || "9").localeCompare(q.d || "9") || String(p.a.nome).localeCompare(String(q.a.nome), "pt", { numeric: true }));
    if (RM.length && RA.length === RM.length) {
      RA.forEach((x, i) => {
        out.set(RM[i].id, x.a);
        used.add(x.a.url);
      });
    }
  }
  return out;
}

module.exports = { TIPO_PAG, TIPO_REC, tipoComprovativo, anexosDe, juntarAnexo, nomeInfo, emparelhar };
