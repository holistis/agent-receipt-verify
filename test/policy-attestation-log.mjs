// Test voor policy-attestation-log.mjs: of de keten echt breekt zodra een item in het verleden
// stilletjes verandert, verwijderd wordt of van plaats wisselt -- ook als WIJ dat zouden doen.
import { voegToe, logKlopt, berekenLogEntryHash, LEEG_LOG } from '../src/policy-attestation-log.mjs'

let goed = 0, fout = 0
const t = (naam, ok, extra = '') => {
  if (ok) { goed++; console.log('  pass  ' + naam) }
  else { fout++; console.log('  FAIL  ' + naam + (extra ? '  <- ' + extra : '')) }
}

console.log('positieve controle: een normaal opgebouwd logboek klopt')
{
  let log = voegToe(LEEG_LOG, { verdict: { uitkomst: 'a' } }, '2026-12-07T21:00:00Z')
  log = voegToe(log, { verdict: { uitkomst: 'b' } }, '2026-12-07T21:05:00Z')
  t('twee toevoegingen geven twee items', log.entries.length === 2)
  t('de ketting klopt', logKlopt(log))
  t('voegToe laat het oude logboek-object ongewijzigd (geen mutatie)', LEEG_LOG.entries.length === 0)
}

console.log('geplante fouten: elke manier om de ketting te breken moet ook echt gevonden worden')
{
  let log = voegToe(LEEG_LOG, { verdict: { uitkomst: 'a' } }, '2026-12-07T21:00:00Z')
  log = voegToe(log, { verdict: { uitkomst: 'b' } }, '2026-12-07T21:05:00Z')
  log = voegToe(log, { verdict: { uitkomst: 'c' } }, '2026-12-07T21:10:00Z')

  const gewijzigd = { entries: log.entries.map((e, i) => (i === 0 ? { ...e, attestatie: { verdict: { uitkomst: 'AANGEPAST' } } } : e)) }
  t('een stilletjes aangepast eerste item breekt de ketting', logKlopt(gewijzigd) === false)

  const verwijderd = { entries: [log.entries[0], log.entries[2]] }
  t('een verwijderd middenstuk breekt de ketting', logKlopt(verwijderd) === false)

  const omgewisseld = { entries: [log.entries[1], log.entries[0], log.entries[2]] }
  t('twee omgewisselde items breken de ketting', logKlopt(omgewisseld) === false)

  const legeKetting = { entries: [] }
  t('een leeg logboek klopt op zichzelf (niets om te breken)', logKlopt(legeKetting) === true)

  t('een logboek zonder entries-array geeft false, geen crash', logKlopt({}) === false)
  t('null geeft false, geen crash', logKlopt(null) === false)
}

console.log('berekenLogEntryHash is deterministisch en neemt het vorige mee')
{
  const h1 = berekenLogEntryHash({ attestatie: { x: 1 }, uitgegevenOp: 't1' }, null)
  const h1Opnieuw = berekenLogEntryHash({ attestatie: { x: 1 }, uitgegevenOp: 't1' }, null)
  t('dezelfde invoer geeft dezelfde hash', h1 === h1Opnieuw)
  const h2MetVorige = berekenLogEntryHash({ attestatie: { x: 1 }, uitgegevenOp: 't1' }, 'iets-anders')
  t('een andere vorige-hash geeft een andere uitkomst', h2MetVorige !== h1)
}

console.log('')
console.log(goed + ' groen, ' + fout + ' rood')
process.exitCode = fout === 0 ? 0 : 1
