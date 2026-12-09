// Test voor decision-execution-binding.mjs: of een derde, gegeven een gepubliceerde
// ketting, de juiste van de acht eerlijke uitkomsten geeft, nooit een gok.
//
// De POSITIEVE controle staat eerst: een ketting die alleen uit afkeuringen bestaat
// bewijst niet dat het harnas werkt, alleen dat het nee zegt.
//
// Daarna de aanvalsfamilies uit het A-VIP-paper (arXiv 2609.11757), vertaald naar DIT
// ontwerp in plaats van naar AP2: zelf-waarneming (de AlgoVoi/TrailRecord-zwakte),
// terugdatering, herhaling, en kettingbreuk.

import { berekenEntryHash, ketenKlopt, maakBeslissingEntry, maakUitvoeringEntry, controleerUitvoeringBijBeslissing, UITKOMST } from '../src/decision-execution-binding.mjs'

let goed = 0, fout = 0
const t = (naam, ok, extra = '') => {
  if (ok) { goed++; console.log('  pass  ' + naam) }
  else { fout++; console.log('  FAIL  ' + naam + (extra ? '  <- ' + extra : '')) }
}
const gooit = (f) => { try { f(); return false } catch { return true } }

const GEBONDEN = { payTo: '0xabc', asset: 'USDC', amount: '100', scheme: 'exact' }

function ketting(entries) {
  const metHash = []
  let vorige = null
  for (const e of entries) {
    const entry_hash = berekenEntryHash(e, vorige)
    metHash.push({ ...e, entry_hash })
    vorige = entry_hash
  }
  return metHash
}

function bouwLog({ metGetuige = true, waarnemerAnders = true, volgorde = 'normaal', herhaling = false } = {}) {
  const beslissing = maakBeslissingEntry({ beslissing_id: 'b-1', gebonden_velden: GEBONDEN, beslisser_id: 'beslisser-x' })
  const uitvoering = maakUitvoeringEntry({ beslissing_id: 'b-1', waargenomen_velden: GEBONDEN, waarnemer_id: waarnemerAnders ? 'waarnemer-y' : 'beslisser-x' })
  let volgordeLijst = volgorde === 'omgedraaid' ? [uitvoering, beslissing] : [beslissing, uitvoering]
  if (herhaling) volgordeLijst = [...volgordeLijst, maakUitvoeringEntry({ beslissing_id: 'b-1', waargenomen_velden: GEBONDEN, waarnemer_id: 'waarnemer-z' })]
  return {
    entries: ketting(volgordeLijst),
    anchor: metGetuige ? { signed_time_promise: 'sha256:echte-handtekening-van-een-apart-mechanisme' } : null,
  }
}

console.log('positieve controle')
{
  const log = bouwLog()
  t('de ketting van een ongeschonden log klopt', ketenKlopt(log))
  const r = controleerUitvoeringBijBeslissing('b-1', log)
  t('matchende, onafhankelijk waargenomen, getuigen-bevestigde uitvoering wordt bevestigd', r.uitkomst === UITKOMST.OVEREENKOMT_EN_ONAFHANKELIJK_BEVESTIGD, r.uitkomst)
}

console.log('geplante fouten: elk moet de JUISTE, eigen uitkomst geven, niet zomaar "fout"')
{
  // 1. De AlgoVoi/TrailRecord-zwakte: de "onafhankelijke" waarnemer is dezelfde partij
  //    als de beslisser. Zelfs met een perfect matchende hash mag dit nooit als
  //    bevestigd gelden -- dat is precies het gat dat deze module moet dichten.
  const log = bouwLog({ waarnemerAnders: false })
  const r = controleerUitvoeringBijBeslissing('b-1', log)
  t('1. zelfde partij als beslisser en waarnemer wordt NIET als onafhankelijk bevestigd, ook al klopt de hash', r.uitkomst === UITKOMST.NIET_ONAFHANKELIJK_WAARGENOMEN, r.uitkomst)
}
{
  // 2. Afwijkende inhoud: de uitvoering deed iets anders dan de beslissing toestond.
  const beslissing = maakBeslissingEntry({ beslissing_id: 'b-2', gebonden_velden: GEBONDEN, beslisser_id: 'beslisser-x' })
  const uitvoering = maakUitvoeringEntry({ beslissing_id: 'b-2', waargenomen_velden: { ...GEBONDEN, amount: '999999' }, waarnemer_id: 'waarnemer-y' })
  const log = { entries: ketting([beslissing, uitvoering]), anchor: { signed_time_promise: 'sha256:x' } }
  const r = controleerUitvoeringBijBeslissing('b-2', log)
  t('2. een uitvoering met een ander bedrag dan goedgekeurd wordt afgewezen als afwijkend', r.uitkomst === UITKOMST.AFWIJKEND, r.uitkomst)
}
{
  // 3. Terugdatering: de uitvoering staat VOOR de beslissing in de ketting-volgorde.
  //    Een los tijdstempel-veld zou dit kunnen missen; de kettingvolgorde zelf niet.
  const log = bouwLog({ volgorde: 'omgedraaid' })
  const r = controleerUitvoeringBijBeslissing('b-1', log)
  t('3. een uitvoering die voor zijn eigen beslissing in de ketting staat wordt afgewezen als teruggedateerd', r.uitkomst === UITKOMST.TERUGGEDATEERD, r.uitkomst)
}
{
  // 4. Herhaling: twee uitvoeringen voor dezelfde beslissing (bijvoorbeeld een poging
  //    om een eenmalig goedgekeurde actie twee keer te laten gelden).
  const log = bouwLog({ herhaling: true })
  const r = controleerUitvoeringBijBeslissing('b-1', log)
  t('4. twee uitvoeringen voor dezelfde beslissing worden gemeld als herhaald, niet stilzwijgend de eerste gepakt', r.uitkomst === UITKOMST.HERHAALD, r.uitkomst)
}
{
  // 5. Geen getuige: de ketting zelf klopt, maar niemand buiten de twee partijen
  //    bevestigt WANNEER dit gebeurde -- exact de zwakte die AlgoVoi/TrailRecord alleen
  //    op papier claimden zonder ze echt te hebben.
  const log = bouwLog({ metGetuige: false })
  const r = controleerUitvoeringBijBeslissing('b-1', log)
  t('5. een kloppende maar ongetuigde ketting geeft onverifieerbaar, nooit een gok op "bevestigd"', r.uitkomst === UITKOMST.ONVERIFIEERBAAR_GEEN_GETUIGE, r.uitkomst)
}
{
  // 6. Kettingbreuk: iemand knoeide met een entry_hash na het feit.
  const log = bouwLog()
  log.entries[1] = { ...log.entries[1], entry_hash: 'sha256:geknoeid' }
  const r = controleerUitvoeringBijBeslissing('b-1', log)
  t('6. een geknoeide ketting wordt herkend, niet als "niet gevonden" of iets anders', r.uitkomst === UITKOMST.KETEN_GEBROKEN, r.uitkomst)
}
{
  // 7. Onbekende beslissing_id: niet aannemen dat iets zonder spoor automatisch goed is.
  const log = bouwLog()
  const r = controleerUitvoeringBijBeslissing('b-onbekend', log)
  t('7. een beslissing_id die niet in de ketting voorkomt wordt niet gevonden, niet aangenomen als geldig', r.uitkomst === UITKOMST.NIET_GEVONDEN, r.uitkomst)
}
{
  // 8. Een beslissing zonder enige uitvoering (nog) -- ook dit is "niet gevonden", geen
  //    afwijzing en geen bevestiging: er is simpelweg nog niets om te vergelijken.
  const beslissing = maakBeslissingEntry({ beslissing_id: 'b-3', gebonden_velden: GEBONDEN, beslisser_id: 'beslisser-x' })
  const log = { entries: ketting([beslissing]), anchor: { signed_time_promise: 'sha256:x' } }
  const r = controleerUitvoeringBijBeslissing('b-3', log)
  t('8. een beslissing zonder enige uitvoering is niet gevonden, geen voorbarig oordeel', r.uitkomst === UITKOMST.NIET_GEVONDEN, r.uitkomst)
}
{
  // 9. GEVONDEN DOOR EEN EIGEN AANVALSTEST (9 dec 2026): een uitvoering-entry zonder
  //    actor_id mag NOOIT als "onafhankelijk" doorglippen. berekenEntryHash moet dit
  //    al bij het vastleggen weigeren, niet pas bij het controleren.
  t('9. berekenEntryHash weigert een uitvoering-entry zonder actor_id', gooit(() => berekenEntryHash({ type: 'uitvoering', beslissing_id: 'b-1', hash: 'x' }, null)))
  t('9b. berekenEntryHash weigert een lege actor_id', gooit(() => berekenEntryHash({ type: 'uitvoering', beslissing_id: 'b-1', hash: 'x', actor_id: '' }, null)))
  t('9c. berekenEntryHash weigert actor_id: null net zo goed als een ontbrekend veld', gooit(() => berekenEntryHash({ type: 'uitvoering', beslissing_id: 'b-1', hash: 'x', actor_id: null }, null)))
}
{
  // 10. GEVONDEN DOOR EEN EIGEN AANVALSTEST: twee beslissingen met dezelfde
  //     beslissing_id mogen niet stilzwijgend de eerste laten winnen.
  const b1 = maakBeslissingEntry({ beslissing_id: 'b-4', gebonden_velden: GEBONDEN, beslisser_id: 'beslisser-x' })
  const b2 = maakBeslissingEntry({ beslissing_id: 'b-4', gebonden_velden: { ...GEBONDEN, amount: '1' }, beslisser_id: 'beslisser-kwaadwillig' })
  const u = maakUitvoeringEntry({ beslissing_id: 'b-4', waargenomen_velden: GEBONDEN, waarnemer_id: 'waarnemer-y' })
  const log = { entries: ketting([b1, b2, u]), anchor: { signed_time_promise: 'sha256:x' } }
  const r = controleerUitvoeringBijBeslissing('b-4', log)
  t('10. twee beslissingen met dezelfde beslissing_id worden gemeld, niet stilzwijgend de eerste gepakt', r.uitkomst === UITKOMST.MEERDERE_BESLISSINGEN, r.uitkomst)
}

console.log('bouwstenen zelf')
{
  t('berekenEntryHash eist een geldig type', gooit(() => berekenEntryHash({ beslissing_id: 'x', hash: 'y' }, null)))
  t('berekenEntryHash eist een beslissing_id', gooit(() => berekenEntryHash({ type: 'beslissing', hash: 'y' }, null)))
  t('maakBeslissingEntry eist gebonden_velden', gooit(() => maakBeslissingEntry({ beslissing_id: 'x', beslisser_id: 'y' })))
  t('maakUitvoeringEntry eist waarnemer_id', gooit(() => maakUitvoeringEntry({ beslissing_id: 'x', waargenomen_velden: GEBONDEN })))
  t('dezelfde gebonden velden in een andere sleutelvolgorde geven dezelfde hash (canonicalisatie werkt)', (() => {
    const a = maakBeslissingEntry({ beslissing_id: 'x', gebonden_velden: { a: 1, b: 2 }, beslisser_id: 'z' })
    const b = maakBeslissingEntry({ beslissing_id: 'x', gebonden_velden: { b: 2, a: 1 }, beslisser_id: 'z' })
    return a.hash === b.hash
  })())
  t('ketenKlopt op een leeg logboek is false, niet true', ketenKlopt({ entries: [] }) === false)
  t('ketenKlopt op een ontbrekend logboek is false, geen crash', ketenKlopt({}) === false)
}

console.log('')
console.log(goed + ' pass, ' + fout + ' fail')
if (fout > 0) process.exitCode = 1
