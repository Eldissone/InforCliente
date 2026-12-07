/**
 * Plano v746 Frota fase 2 (protótipo V11 «Pneus» e v597 «esquema da viatura»): a instalação e o
 * desgaste de cada pneu, e a posição no esquema dos eixos da viatura.
 *
 *  Degradação = o maior entre (km feitos ÷ vida útil) e (piso gasto ÷ (piso inicial − mínimo)).
 *  Piso novo 8 mm, mínimo 3 mm. A partir de 60 % fica «Atenção»; a partir de 80 % (ou piso no
 *  mínimo) é para «Substituir».
 *
 *  Posições: E{eixo}E / E{eixo}D nos eixos simples; E{eixo}EE · EI · DI · DE nos duplos; SUP1…4.
 *  Montar um pneu numa posição ocupada: o que lá estava fica Removido (troca); se o pneu já estava
 *  noutra posição da viatura, o outro passa para essa posição (rotação).
 */

const PISO_NOVO = 8;
const PISO_MIN = 3;
const VIDA_KM = 60000;
const MOTIVOS_MONTAGEM = ["Primeira montagem", "Desgaste", "Furo", "Rebentamento", "Dano / corte", "Rotação (mudança de posição)", "Outro"];
const MOTIVOS_REMOCAO = ["Desgaste", "Furo", "Rebentamento", "Dano / corte", "Rotação (mudança de posição)", "Venda / abate da viatura", "Outro"];

const N = (v) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};
const vazio = (v) => v === null || v === undefined || v === "";
const norm = (s) =>
  String(s || "")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase();

const eReboque = (v) => String(v?.tipologia || "").toUpperCase() === "TRAILER" || /reboque|trailer|semi/i.test(norm(v?.kind));

/** A configuração automática dos eixos, pelo tipo, marca e modelo (como o protótipo). */
function eixosAuto(v) {
  const t = norm([v?.kind, v?.details?.categoria, v?.brand, v?.model].join(" "));
  if (eReboque(v)) return "D,D,D";
  if (/actros|volvo fm|scania|iveco ad|6x4|tractor de estrada|cavalo/.test(t)) return "S,D,D";
  if (/camia|camio|autocarro|carrinha|hino|coaster|bus|bird|cargo/.test(t)) return "S,D";
  return "S,S";
}
const eixosDe = (v) => (/^[SD](,[SD])*$/.test(v?.details?.eixos || "") ? v.details.eixos : eixosAuto(v));

/** As posições da viatura: [{ c, ax, l }] (ax 0 = suplente). */
function posicoes(v) {
  const P = [];
  const tr = eReboque(v);
  eixosDe(v)
    .split(",")
    .forEach((t, i) => {
      const n = i + 1;
      const ax = `Eixo ${n}${n === 1 && !tr ? " (dianteiro)" : ""}`;
      if (t === "S") P.push({ c: `E${n}E`, ax: n, l: `${ax} · Esquerdo` }, { c: `E${n}D`, ax: n, l: `${ax} · Direito` });
      else
        P.push(
          { c: `E${n}EE`, ax: n, l: `${ax} · Esquerdo Exterior` },
          { c: `E${n}EI`, ax: n, l: `${ax} · Esquerdo Interior` },
          { c: `E${n}DI`, ax: n, l: `${ax} · Direito Interior` },
          { c: `E${n}DE`, ax: n, l: `${ax} · Direito Exterior` }
        );
    });
  const s = v?.details?.suplentes;
  const ns = vazio(s) ? 1 : Math.max(0, Math.min(4, parseInt(s, 10) || 0));
  for (let k = 1; k <= ns; k++) P.push({ c: `SUP${k}`, ax: 0, l: `Suplente${ns > 1 ? ` ${k}` : ""}` });
  return P;
}
const rotulo = (v, c) => posicoes(v).find((q) => q.c === c)?.l || c || "";

/** O desgaste do pneu. `utilizacao` = km (ou horas) atuais da viatura. */
function calcular(p, utilizacao) {
  const at = N(utilizacao);
  const ini = vazio(p.treadInitial) ? PISO_NOVO : N(p.treadInitial);
  const vida = N(p.lifeKm) || 0;
  const fim = p.status === "Removido" && !vazio(p.removalOdometer) ? N(p.removalOdometer) : at;
  const perc = !vazio(p.installOdometer) && fim ? Math.max(0, fim - N(p.installOdometer)) : null;
  const dk = perc !== null && vida > 0 ? perc / vida : null;
  const dp = !vazio(p.treadCurrent) && ini > PISO_MIN ? Math.max(0, (ini - N(p.treadCurrent)) / (ini - PISO_MIN)) : null;
  const tem = dk !== null || dp !== null;
  const deg = tem ? Math.max(dk || 0, dp || 0) : null;
  const rest = vida > 0 && perc !== null ? Math.max(0, vida - perc) : null;
  let e = ["Sem dados", "neu"];
  if (p.status === "Removido") e = ["Removido", "neu"];
  else if (tem) {
    if (deg >= 0.8 || (!vazio(p.treadCurrent) && N(p.treadCurrent) <= PISO_MIN)) e = ["Substituir", "bad"];
    else if (deg >= 0.6) e = ["Atenção", "warn"];
    else e = ["Bom", "good"];
  }
  return { perc, deg: deg === null ? null : Math.round(deg * 1000) / 1000, rest, e };
}

/** Valida a posição do pneu na viatura. */
function validar(p, v) {
  if (!v) throw Object.assign(new Error("Escolha a viatura."), { status: 400 });
  if (p.status !== "Removido" && !posicoes(v).some((q) => q.c === p.pos)) throw Object.assign(new Error("Escolha a posição do pneu no esquema da viatura."), { status: 400 });
}

/**
 * O que acontece aos outros pneus ao gravar `novo` (montado numa posição). `antes` = o registo
 * antes de gravar (ou null); `montados` = os outros pneus montados nesta viatura.
 * Devolve [{ id, data }] para atualizar.
 */
function efeitos(novo, antes, montados, v, por) {
  if (novo.status === "Removido" || !novo.pos) return [];
  const agora = new Date().toISOString();
  const velha = antes && antes.vehicleId === novo.vehicleId && antes.status !== "Removido" ? antes.pos : "";
  return (montados || [])
    .filter((p) => p.id !== novo.id && p.pos === novo.pos && p.status !== "Removido")
    .map((p) => {
      const hist = Array.isArray(p.history) ? p.history : [];
      if (velha && velha !== novo.pos)
        return { id: p.id, data: { pos: velha, position: rotulo(v, velha), history: [...hist, { d: agora, por, t: `Rotação: passou para ${velha} (troca com ${novo.code || "outro pneu"})` }] } };
      return {
        id: p.id,
        data: {
          status: "Removido",
          removalDate: novo.installDate || null,
          removalOdometer: novo.installOdometer ?? null,
          removalReason: p.removalReason || novo.mountReason || "Substituição",
          replacedBy: novo.code || null,
          history: [...hist, { d: agora, por, t: `Removido — substituído por ${novo.code || "novo pneu"} (${novo.mountReason || "troca"})` }],
        },
      };
    });
}

module.exports = { PISO_NOVO, PISO_MIN, VIDA_KM, MOTIVOS_MONTAGEM, MOTIVOS_REMOCAO, eReboque, eixosAuto, eixosDe, posicoes, rotulo, calcular, validar, efeitos };
