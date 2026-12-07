// Test voor policy-version-binding.mjs: of een derde, gegeven een gepubliceerd
// beleidslogboek, de juiste van de drie eerlijke uitkomsten geeft (levend-en-
// geverifieerd / niet-levend-op-dat-moment / onverifieerbaar), nooit een gok.
//
// De POSITIEVE controle staat eerst: een logboek dat alleen uit afkeuringen bestaat
// bewijst niet dat het harnas werkt, alleen dat het nee zegt.

import { berekenEntryHash, ketenKlopt, checkBeleidWasLevend, UITKOMST } from '../src/policy-version-binding.mjs'

let goed = 0, fout = 0
const t = (naam, ok, extra = '') => {
  if (ok) { goed++; console.log('  pass  ' + naam) }
  else { fout++; console.log('  FAIL  ' + naam + (extra ? '  <- ' + extra : '')) }
}
const gooit = (f) => { try { f(); return false } catch { return true } }

// Een klein, eerlijk opgebouwd logboek: twee beleidsversies na elkaar, correct gekettend.
function bouwLog({ metTijdsbelofte = true } = {}) {
  const v1 = { policy_hash: 'sha256:aaa1', valid_from: '2026-01-01T00:00:00Z', valid_until: '2026-06-01T00:00:00Z' }
  const v2 = { policy_hash: 'sha256:bbb2', valid_from: '2026-06-01T00:00:00Z', valid_until: null }
  const h1 = berekenEntryHash(v1, null)
  const h2 = berekenEntryHash(v2, h1)
  return {
    entries: [{ ...v1, entry_hash: h1 }, { ...v2, entry_hash: h2 }],
    anchor: metTijdsbelofte ? { signed_time_promise: 'sha256:echte-handtekening-van-een-apart-mechanisme' } : null,
  }
}

console.log('positieve controle')
{
  const log = bouwLog()
  t('de ketting van een ongeschonden logboek klopt', ketenKlopt(log))
  const r1 = checkBeleidWasLevend({ policy_hash: 'sha256:aaa1', issued_at: '2026-03-01T00:00:00Z' }, log)
  t('v1 was levend midden in haar eigen venster, en wordt geverifieerd (tijdsbelofte aanwezig)', r1.uitkomst === UITKOMST.LEVEND_EN_GEVERIFIEERD, r1.uitkomst)
  const r2 = checkBeleidWasLevend({ policy_hash: 'sha256:bbb2', issued_at: '2026-09-01T00:00:00Z' }, log)
  t('v2 (nog geen valid_until) was levend na haar eigen start', r2.uitkomst === UITKOMST.LEVEND_EN_GEVERIFIEERD, r2.uitkomst)
}

console.log('geplante fouten: elk moet de JUISTE, eigen uitkomst geven, niet zomaar "fout"')
{
  const log = bouwLog()
  // 1. Rollback: een beslissing claimt v1 (een echte, geldige hash) op een moment dat
  //    allang in v2 se venster valt. Dit is PRECIES het scenario uit de aanleiding.
  const r = checkBeleidWasLevend({ policy_hash: 'sha256:aaa1', issued_at: '2026-09-01T00:00:00Z' }, log)
  t('1. rollback naar een oude, zelf ook geldige versie wordt herkend als niet-levend-op-dat-moment', r.uitkomst === UITKOMST.NIET_LEVEND_OP_DAT_MOMENT, r.uitkomst)
}
{
  const log = bouwLog()
  const r = checkBeleidWasLevend({ policy_hash: 'sha256:onbekend', issued_at: '2026-09-01T00:00:00Z' }, log)
  t('2. een policy_hash die in geen enkel logboek-item voorkomt wordt niet gevonden, niet aangenomen als geldig', r.uitkomst === UITKOMST.NIET_GEVONDEN, r.uitkomst)
}
{
  // 3. Keten gebroken: iemand voegt een item toe zonder de voorganger-hash goed te
  //    zetten (bijvoorbeeld een los, niet-gekettend toegevoegd item).
  const log = bouwLog()
  log.entries[1].entry_hash = 'vervalst'
  const r = checkBeleidWasLevend({ policy_hash: 'sha256:bbb2', issued_at: '2026-09-01T00:00:00Z' }, log)
  t('3. een gebroken hash-ketting wordt gemeld, nooit stilzwijgend doorgelaten', r.uitkomst === UITKOMST.KETEN_GEBROKEN, r.uitkomst)
}
{
  // 4. DE CVE-2026-48816-LES: het logboek zelf is intern perfect consistent (de
  //    ketting klopt, de policy_hash komt voor, het venster past) maar draagt GEEN
  //    ondertekende tijdsbelofte van een apart mechanisme. Zonder die belofte is
  //    valid_from/valid_until net zo goed door de uitgever zelf verzonnen kunnen
  //    worden, want niets buiten de uitgever zelf bevestigt die tijden. Dit MOET
  //    onverifieerbaar teruggeven, nooit "geverifieerd" alleen omdat de ketting klopt.
  const log = bouwLog({ metTijdsbelofte: false })
  t('voorcontrole: deze keten klopt nog steeds op zichzelf', ketenKlopt(log))
  const r = checkBeleidWasLevend({ policy_hash: 'sha256:aaa1', issued_at: '2026-03-01T00:00:00Z' }, log)
  t('4. een intern consistente keten ZONDER ondertekende tijdsbelofte geeft onverifieerbaar, nooit geverifieerd', r.uitkomst === UITKOMST.ONVERIFIEERBAAR_GEEN_TIJDSBELOFTE, r.uitkomst)
  t('   en is dus NIET hetzelfde als levend_en_geverifieerd', r.uitkomst !== UITKOMST.LEVEND_EN_GEVERIFIEERD)
}
{
  // 5. Een leeg logboek is geen "geen probleem gevonden", het is een kapotte keten
  //    (er is niets om te verifiëren, dus ketenKlopt moet dit afwijzen, niet door-laten).
  t('5. een leeg logboek telt niet als een geldige, kloppende keten', ketenKlopt({ entries: [] }) === false)
}
{
  // 6. berekenEntryHash eist zelf expliciete velden, net als bytes() in
  //    x402-offer-receipt.mjs eist dat een lengte nooit stilzwijgend ontbreekt.
  t('6. berekenEntryHash zonder policy_hash gooit een fout, slikt het niet stil', gooit(() => berekenEntryHash({ valid_from: '2026-01-01T00:00:00Z' }, null)))
  t('   en zonder valid_from ook', gooit(() => berekenEntryHash({ policy_hash: 'sha256:x' }, null)))
}
{
  t('7. checkBeleidWasLevend zonder decision.issued_at gooit een fout', gooit(() => checkBeleidWasLevend({ policy_hash: 'sha256:aaa1' }, bouwLog())))
}
{
  // 8. NEGATIEVE CONTROLE (gevonden door een kritische tegenlezing, niet door de
  //    oorspronkelijke schrijver): dezelfde beleidstekst, dus dezelfde policy_hash,
  //    wordt LEGITIEM heractiveerd in een DERDE venster, na v1 en v2. Een besluit
  //    dat echt in dat derde venster valt moet LEVEND_EN_GEVERIFIEERD geven -- niet
  //    het allereerste, inmiddels gesloten venster van diezelfde hash.
  const v1 = { policy_hash: 'sha256:aaa1', valid_from: '2026-01-01T00:00:00Z', valid_until: '2026-03-01T00:00:00Z' }
  const v2 = { policy_hash: 'sha256:bbb2', valid_from: '2026-03-01T00:00:00Z', valid_until: '2026-05-01T00:00:00Z' }
  const v3 = { policy_hash: 'sha256:aaa1', valid_from: '2026-05-01T00:00:00Z', valid_until: null } // heractivering van v1 se tekst
  const h1 = berekenEntryHash(v1, null)
  const h2 = berekenEntryHash(v2, h1)
  const h3 = berekenEntryHash(v3, h2)
  const log = {
    entries: [{ ...v1, entry_hash: h1 }, { ...v2, entry_hash: h2 }, { ...v3, entry_hash: h3 }],
    anchor: { signed_time_promise: 'sha256:echte-handtekening-van-een-apart-mechanisme' },
  }
  const binnenV3 = checkBeleidWasLevend({ policy_hash: 'sha256:aaa1', issued_at: '2026-06-01T00:00:00Z' }, log)
  t('8. een legitiem heractiveerde policy_hash resolveert naar het JUISTE, latere venster', binnenV3.uitkomst === UITKOMST.LEVEND_EN_GEVERIFIEERD, binnenV3.uitkomst)
  const naVeld1Gesloten = checkBeleidWasLevend({ policy_hash: 'sha256:aaa1', issued_at: '2026-04-01T00:00:00Z' }, log)
  t('   en een besluit tussen v1 se sluiting en v3 se heractivering (tijdens v2) is terecht niet-levend', naVeld1Gesloten.uitkomst === UITKOMST.NIET_LEVEND_OP_DAT_MOMENT, naVeld1Gesloten.uitkomst)
}
{
  // 9. Een misvormd item (ontbrekende policy_hash) breekt de keten-check zelf niet
  //    meer af met een onverwachte crash; het geeft de benoemde KETEN_GEBROKEN-uitkomst.
  const log = bouwLog()
  delete log.entries[1].policy_hash
  t('9. een misvormd logboek-item geeft keten_gebroken, crasht niet', ketenKlopt(log) === false)
  t('   en checkBeleidWasLevend crasht er ook niet op', !gooit(() => checkBeleidWasLevend({ policy_hash: 'sha256:aaa1', issued_at: '2026-03-01T00:00:00Z' }, log)))
}

console.log(`${goed} goed, ${fout} fout`)
if (fout > 0) process.exitCode = 1
