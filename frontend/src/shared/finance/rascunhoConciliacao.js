/**
 * Rascunho da conciliação de uma saída — protótipo v708.
 *
 * Se a página recarregar a meio (atualização do sistema, falha de rede, outro
 * separador), ao voltar a abrir a conciliação do mesmo movimento volta o que
 * estava escolhido: pedido(s), repartição e os ficheiros já anexados.
 *
 * Fica só neste navegador (IndexedDB — guarda os ficheiros tal como estão).
 * Sai quando a conciliação é gravada, ou ao fim de 10 dias. Sem IndexedDB,
 * tudo segue como antes, sem rascunho.
 */

const DB = "infogestor-rascunhos";
const STORE = "conciliacao";
const TTL = 10 * 24 * 3600 * 1000;

let dbP = null;
function abrir() {
  if (dbP) return dbP;
  dbP = new Promise((res, rej) => {
    if (typeof indexedDB === "undefined") return rej(new Error("sem IndexedDB"));
    const rq = indexedDB.open(DB, 1);
    rq.onupgradeneeded = () => rq.result.createObjectStore(STORE);
    rq.onsuccess = () => res(rq.result);
    rq.onerror = () => rej(rq.error);
  }).catch((e) => {
    dbP = null;
    throw e;
  });
  return dbP;
}

async function tx(modo, fn) {
  const db = await abrir();
  return new Promise((res, rej) => {
    const t = db.transaction(STORE, modo);
    const r = fn(t.objectStore(STORE));
    t.oncomplete = () => res(r?.result);
    t.onerror = () => rej(t.error);
    t.onabort = () => rej(t.error);
  });
}

export async function lerRascunho(movId) {
  try {
    const d = await tx("readonly", (s) => s.get(movId));
    if (!d) return null;
    if (Date.now() - (d.t || 0) > TTL) {
      apagarRascunho(movId);
      return null;
    }
    return d;
  } catch {
    return null;
  }
}

export async function guardarRascunho(movId, dados) {
  try {
    await tx("readwrite", (s) => s.put({ ...dados, t: Date.now() }, movId));
  } catch {
    /* sem rascunho — não é grave */
  }
}

export async function apagarRascunho(movId) {
  try {
    await tx("readwrite", (s) => s.delete(movId));
  } catch {
    /* nada */
  }
}

/** Limpa rascunhos com mais de 10 dias (chamado ao abrir uma conciliação). */
export async function limparAntigos() {
  try {
    const db = await abrir();
    const t = db.transaction(STORE, "readwrite");
    const s = t.objectStore(STORE);
    const rq = s.openCursor();
    rq.onsuccess = () => {
      const c = rq.result;
      if (!c) return;
      if (Date.now() - (c.value?.t || 0) > TTL) c.delete();
      c.continue();
    };
  } catch {
    /* nada */
  }
}
