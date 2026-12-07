/**
 * Plano v746 Frota fase 2 (protótipo `imFromFrota` e a secção «Imobilizado» da ficha da viatura):
 * a viatura liga-se ao bem do Imobilizado (`FixedAsset.vehicleId`).
 *
 *  - Ao gravar uma viatura própria com valor de aquisição e sem bem, cria-se o bem no Imobilizado
 *    (afeto à Frota), como no protótipo; na ficha também se pode «Registar no imobilizado».
 *  - Classe pelo tipo: máquinas → «MÁQUINAS E EQUIPAMENTO»; camiões, pesados, tractores,
 *    reboques → «VIATURAS PESADAS E CAMIÕES»; o resto → «VIATURAS LIGEIRAS».
 *  - Viaturas alugadas ou de terceiros não entram no Imobilizado (as de leasing entram).
 */

const N = (v) => Number(v) || 0;
const iso = (d) => (d ? (d instanceof Date ? d.toISOString() : String(d)).slice(0, 10) : "");

function classeDaViatura(v) {
  const t = `${v.tipologia || ""} ${v.kind || ""}`.toUpperCase().normalize("NFD").replace(/\p{M}/gu, "");
  if (/MAQUIN|EQUIPAMENTO/.test(t)) return "MÁQUINAS E EQUIPAMENTO";
  if (/CAMI|COMERC|PESAD|TRACTOR|TRATOR|TRAILER|REBOQUE|AUTOCARRO/.test(t)) return "VIATURAS PESADAS E CAMIÕES";
  return "VIATURAS LIGEIRAS";
}

/** A viatura é de terceiros (alugada)? Então não vai ao Imobilizado. */
const deTerceiros = (v) => /alugad|terceir|aluguer/i.test(`${v.ownership || ""} ${v.company || ""}`);

/**
 * Os dados do bem a criar. `cfg` = configuração do Imobilizado (classes); `hoje` AAAA-MM-DD.
 * Devolve null quando a viatura não deve ir ao Imobilizado (sem valor, alugada, classe em falta).
 */
function bemDaViatura(v, cfg, hoje) {
  if (!(N(v.acquisitionValue) > 0) || deTerceiros(v)) return null;
  const nome = classeDaViatura(v);
  const cl = (cfg?.classes || []).find((k) => k.nome === nome);
  if (!cl) return null;
  const d = iso(v.details?.dataEntrada) || (v.year ? `${v.year}-01-01` : "") || hoje;
  const desc = [v.brand, v.model, v.plate].filter(Boolean).join(" ").toUpperCase();
  return {
    description: desc || `VIATURA ${v.code || ""}`.trim(),
    assetClass: cl.nome,
    assetGroup: cl.g,
    acquisitionDate: new Date(`${d}T00:00:00Z`),
    inServiceDate: new Date(`${d}T00:00:00Z`),
    value: N(v.acquisitionValue),
    usefulLifeYears: cl.anos,
    allocation: "FROTA",
    vehicleId: v.id,
    serial: v.details?.vin ? String(v.details.vin).toUpperCase() : null,
    notes: `CRIADO PELA FROTA (${v.code || v.plate})`,
  };
}

/** O resumo do bem para a ficha da viatura. `a` = IM.amortizacao(bem). */
const resumoBem = (b, a) => (b ? { id: b.id, code: b.code, description: b.description, assetClass: b.assetClass, status: b.status, valor: a.valor, mensal: a.mensal, acum: a.acum, vlc: a.vlc, fim: a.fim } : null);

module.exports = { classeDaViatura, deTerceiros, bemDaViatura, resumoBem };
