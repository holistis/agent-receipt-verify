// Test voor decision-execution-binding.mjs: of een derde, gegeven een gepubliceerde
// ketting, de juiste van de acht eerlijke uitkomsten geeft, nooit een gok.
//
// De POSITIEVE controle staat eerst: een ketting die alleen uit afkeuringen bestaat
// bewijst niet dat het harnas werkt, alleen dat het nee zegt.
//
// Daarna de aanvalsfamilies uit het A-VIP-paper (arXiv 2609.11757), vertaald naar DIT
// ontwerp in plaats van naar AP2: zelf-waarneming (de AlgoVoi/TrailRecord-zwakte),
// terugdatering, herhaling, en kettingbreuk.

import { berekenEntryHash, ketenKlopt, maakBeslissingEntry, maakUitvoeringEntry, controleerUitvoeringBijBeslissing, kettingHoofdHash, verifieerAnchorBijKettingHoofd, UITKOMST } from '../src/decision-execution-binding.mjs'
import { generateKeyPairSync, sign as edSign } from 'node:crypto'

let goed = 0, fout = 0
const t = (naam, ok, extra = '') => {
  if (ok) { goed++; console.log('  pass  ' + naam) }
  else { fout++; console.log('  FAIL  ' + naam + (extra ? '  <- ' + extra : '')) }
}
const gooit = (f) => { try { f(); return false } catch { return true } }

const GEBONDEN = { payTo: '0xabc', asset: 'USDC', amount: '100', scheme: 'exact' }

// Een echte Ed25519-sleutel + did:key-string, alleen voor deze test: de bron bevat enkel
// didNaarSleutel() (decoderen van een bestaand did:key), geen encoder, want de echte
// verifieerder construeert nooit zelf een did:key. B58-encode hier is dus bewust TESTCODE,
// niet iets dat ook in src/ hoort.
const B58_ALFABET = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz'
function base58encode(buf) {
  let getal = 0n
  for (const b of buf) getal = getal * 256n + BigInt(b)
  let uit = ''
  while (getal > 0n) { uit = B58_ALFABET[Number(getal % 58n)] + uit; getal /= 58n }
  for (const b of buf) { if (b === 0) uit = '1' + uit; else break }
  return uit || '1'
}
function maakGetuige() {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519')
  const der = publicKey.export({ type: 'spki', format: 'der' })
  const rauweSleutel = der.subarray(der.length - 32)
  const did = 'did:key:z' + base58encode(Buffer.concat([Buffer.from([0xed, 0x01]), rauweSleutel]))
  const teken = (tekst) => edSign(null, Buffer.from(tekst, 'utf8'), privateKey).toString('base64')
  return { did, teken }
}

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
  t('matchende, onafhankelijk waargenomen uitvoering wordt bevestigd (zonder getuigeDid: anchor niet gecontroleerd, zie test 20b voor de sterke variant)', r.uitkomst === UITKOMST.OVEREENKOMT_MAAR_ANCHOR_NIET_GECONTROLEERD, r.uitkomst)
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
{
  // 11. GEVONDEN NA EEN EXTERNE DENKOEFENING (9 dec 2026), bevestigd tegen de echte code:
  //     wanneer beslisser en uitvoerder twee verschillende identiteiten zijn (een mens
  //     keurt goed, een AI-agent voert uit), kon de uitvoerende partij zichzelf als
  //     "waarnemer" opgeven. Dat is nog steeds zelfrapportage, ook al verschilt de
  //     uitvoerder van de beslisser -- precies het AlgoVoi/TrailRecord-gat dat deze
  //     module beweert te dichten, nu via een derde, onbenoemde rol.
  const beslissing = maakBeslissingEntry({
    beslissing_id: 'b-5', gebonden_velden: GEBONDEN, beslisser_id: 'mens-alice', uitvoerder_id: 'agent-bob',
  })
  const zelfrapportage = maakUitvoeringEntry({ beslissing_id: 'b-5', waargenomen_velden: GEBONDEN, waarnemer_id: 'agent-bob' })
  const log = { entries: ketting([beslissing, zelfrapportage]), anchor: { signed_time_promise: 'sha256:x' } }
  const r = controleerUitvoeringBijBeslissing('b-5', log)
  t('11. de uitvoerder die zijn eigen uitvoering "waarneemt" wordt afgewezen als niet onafhankelijk, ook als hij een andere identiteit dan de beslisser heeft', r.uitkomst === UITKOMST.NIET_ONAFHANKELIJK_WAARGENOMEN, r.uitkomst)
}
{
  // 11b. Sanity: met een gebonden uitvoerder_id wordt een ECHTE derde partij (noch de
  //      beslisser, noch de gebonden uitvoerder) nog steeds correct bevestigd. De
  //      reparatie van #11 mag geen vals-negatief worden voor het eerlijke geval.
  const beslissing = maakBeslissingEntry({
    beslissing_id: 'b-6', gebonden_velden: GEBONDEN, beslisser_id: 'mens-alice', uitvoerder_id: 'agent-bob',
  })
  const echteWaarnemer = maakUitvoeringEntry({ beslissing_id: 'b-6', waargenomen_velden: GEBONDEN, waarnemer_id: 'waarnemer-charlie' })
  const log = { entries: ketting([beslissing, echteWaarnemer]), anchor: { signed_time_promise: 'sha256:x' } }
  const r = controleerUitvoeringBijBeslissing('b-6', log)
  t('11b. een echte derde partij wordt nog steeds bevestigd wanneer een uitvoerder_id gebonden is', r.uitkomst === UITKOMST.OVEREENKOMT_MAAR_ANCHOR_NIET_GECONTROLEERD, r.uitkomst)
}
{
  // 11c. Zonder uitvoerder_id verandert er niets aan het oude gedrag: terugwaartse
  //      compatibiliteit met elke al vastgelegde ketting van vóór dit veld bestond.
  const beslissing = maakBeslissingEntry({ beslissing_id: 'b-7', gebonden_velden: GEBONDEN, beslisser_id: 'beslisser-x' })
  t('11c. maakBeslissingEntry zonder uitvoerder_id zet geen uitvoerder_id-veld op de entry', !('uitvoerder_id' in beslissing))
  const uitvoering = maakUitvoeringEntry({ beslissing_id: 'b-7', waargenomen_velden: GEBONDEN, waarnemer_id: 'waarnemer-y' })
  const log = { entries: ketting([beslissing, uitvoering]), anchor: { signed_time_promise: 'sha256:x' } }
  const r = controleerUitvoeringBijBeslissing('b-7', log)
  t('11d. zonder uitvoerder_id blijft het oude gedrag: een andere-dan-beslisser waarnemer wordt bevestigd', r.uitkomst === UITKOMST.OVEREENKOMT_MAAR_ANCHOR_NIET_GECONTROLEERD, r.uitkomst)
}
{
  // 11e. uitvoerder_id moet gebonden zijn in de entry_hash: twee verder identieke
  //      beslissingen met een andere uitvoerder_id mogen niet dezelfde hash krijgen,
  //      anders zou iemand uitvoerder_id achteraf kunnen wisselen zonder dat de ketting
  //      het merkt.
  const metA = maakBeslissingEntry({ beslissing_id: 'b-8', gebonden_velden: GEBONDEN, beslisser_id: 'x', uitvoerder_id: 'agent-a' })
  const metB = maakBeslissingEntry({ beslissing_id: 'b-8', gebonden_velden: GEBONDEN, beslisser_id: 'x', uitvoerder_id: 'agent-b' })
  const hashA = berekenEntryHash(metA, null)
  const hashB = berekenEntryHash(metB, null)
  t('11e. een andere uitvoerder_id geeft een andere entry_hash (tamper-evident)', hashA !== hashB)
}
{
  // 11f. uitvoerder_id hoort alleen op een beslissing-entry, nooit op een uitvoering-entry
  //      (dat zou een uitvoering zijn die zelf een "uitvoerder" claimt, een rol die alleen
  //      de beslissing mag binden).
  t('11f. berekenEntryHash weigert uitvoerder_id op een uitvoering-entry', gooit(() =>
    berekenEntryHash({ type: 'uitvoering', beslissing_id: 'b-9', hash: 'x', actor_id: 'y', uitvoerder_id: 'z' }, null)))
  t('11g. maakBeslissingEntry weigert een lege uitvoerder_id', gooit(() =>
    maakBeslissingEntry({ beslissing_id: 'b-9', gebonden_velden: GEBONDEN, beslisser_id: 'x', uitvoerder_id: '' })))
}
{
  // 12. GEVONDEN DOOR EEN EIGEN AANVAL-EN-VERIFIEER-RONDE OP DE #11-REPARATIE (9 dec 2026):
  //     vier onafhankelijke pogingen braken de derde-rol-check zelf. Deze testen bewijzen
  //     elke eigen reparatie daarna, zelfde volgnummer-stijl als 9/10/11 hierboven.
  //
  //     12: zonder uitvoerder_id gebonden (de eerlijke, zwakkere garantie) moet het
  //     eindresultaat dat EXPLICIET zeggen, nooit stilzwijgend gelijk lijken aan een
  //     echte derde-rol-bevestiging.
  const beslissingZonder = maakBeslissingEntry({ beslissing_id: 'b-10', gebonden_velden: GEBONDEN, beslisser_id: 'mens-alice' })
  const uitvoeringZonder = maakUitvoeringEntry({ beslissing_id: 'b-10', waargenomen_velden: GEBONDEN, waarnemer_id: 'waarnemer-y' })
  const logZonder = { entries: ketting([beslissingZonder, uitvoeringZonder]), anchor: { signed_time_promise: 'sha256:x' } }
  const rZonder = controleerUitvoeringBijBeslissing('b-10', logZonder)
  t('12. zonder uitvoerder_id is derde_rol_gecontroleerd expliciet false, nooit weggelaten of true', rZonder.derde_rol_gecontroleerd === false, JSON.stringify(rZonder))
}
{
  // 12b. MET uitvoerder_id gebonden en een echte derde partij: derde_rol_gecontroleerd is
  //      expliciet true.
  const beslissingMet = maakBeslissingEntry({ beslissing_id: 'b-11', gebonden_velden: GEBONDEN, beslisser_id: 'mens-alice', uitvoerder_id: 'agent-bob' })
  const uitvoeringMet = maakUitvoeringEntry({ beslissing_id: 'b-11', waargenomen_velden: GEBONDEN, waarnemer_id: 'waarnemer-charlie' })
  const logMet = { entries: ketting([beslissingMet, uitvoeringMet]), anchor: { signed_time_promise: 'sha256:x' } }
  const rMet = controleerUitvoeringBijBeslissing('b-11', logMet)
  t('12b. met een gebonden uitvoerder_id is derde_rol_gecontroleerd expliciet true', rMet.derde_rol_gecontroleerd === true, JSON.stringify(rMet))
}
{
  // 13. DE INGETROKKEN REPARATIE, NU EXPLICIET GEDOCUMENTEERD ALS ZESDE EERLIJKE GRENS:
  //     een eerdere versie van deze module ving dit scenario op (uitvoerder van A
  //     rapporteert zichzelf tegen inhoudelijk identieke buur-beslissing B) als
  //     NIET_ONAFHANKELIJK_WAARGENOMEN. Die vangst is zelf weer ingetrokken (zie de ZESDE
  //     EERLIJKE GRENS in de bron) nadat een eigen vervolgaanval (test 13b hieronder) liet
  //     zien dat dezelfde logica een volledig eerlijke, onverwante derde partij net zo hard
  //     kon afwijzen. Deze test legt het HUIDIGE, bewust aanvaarde gedrag vast: b-12b wordt
  //     hier WEL bevestigd (een vals-negatief voor het omzeilingsgeval), met opzet, omdat
  //     het alternatief (vals-positief tegen een eerlijke partij, test 13b) erger is. Wie
  //     dit omzeilingsgeval zelf wil uitsluiten, voegt een onderscheidend veld (nonce/tijd)
  //     toe aan gebonden_velden zodat b-12a en b-12b nooit meer gelijk hashen.
  const beslissingA = maakBeslissingEntry({ beslissing_id: 'b-12a', gebonden_velden: GEBONDEN, beslisser_id: 'mens-alice', uitvoerder_id: 'agent-bob' })
  const beslissingB = maakBeslissingEntry({ beslissing_id: 'b-12b', gebonden_velden: GEBONDEN, beslisser_id: 'mens-alice' })
  const zelfrapportageViaB = maakUitvoeringEntry({ beslissing_id: 'b-12b', waargenomen_velden: GEBONDEN, waarnemer_id: 'agent-bob' })
  const log = { entries: ketting([beslissingA, beslissingB, zelfrapportageViaB]), anchor: { signed_time_promise: 'sha256:x' } }
  const r = controleerUitvoeringBijBeslissing('b-12b', log)
  t('13. gedocumenteerde grens: zelfrapportage via een inhoudelijk identieke buurbeslissing wordt NIET gevangen (bewuste keuze, zie ZESDE EERLIJKE GRENS)', r.uitkomst === UITKOMST.OVEREENKOMT_MAAR_ANCHOR_NIET_GECONTROLEERD, r.uitkomst)
}
{
  // 13b. DE REGRESSIETEST VOOR DE INGETROKKEN REPARATIE: een volledig eerlijke, onverwante
  //      waarnemer mag NOOIT afgewezen worden puur omdat haar identiteit toevallig gelijk
  //      is aan de actor_id (goedkeurder) van een TOTAAL ONGERELATEERDE buur-beslissing die
  //      alleen per ongeluk dezelfde gebonden_velden-vorm heeft. Geen van beide partijen
  //      heeft hier ooit iets met elkaar te doen gehad; de enige connectie is een identieke
  //      dollarvorm EN een toevallig gelijke naam. Dit is precies het scenario waarmee de
  //      ingetrokken omzeilingscontrole zelf gebroken werd (9 dec 2026, eigen aanvalstest).
  const onverwanteBeslissing = maakBeslissingEntry({ beslissing_id: 'b-13-onverwant', gebonden_velden: GEBONDEN, beslisser_id: 'carol' })
  const echteBeslissing = maakBeslissingEntry({ beslissing_id: 'b-13-echt', gebonden_velden: GEBONDEN, beslisser_id: 'alice' })
  const eerlijkeOnverwanteGetuige = maakUitvoeringEntry({ beslissing_id: 'b-13-echt', waargenomen_velden: GEBONDEN, waarnemer_id: 'carol' })
  const log = { entries: ketting([onverwanteBeslissing, echteBeslissing, eerlijkeOnverwanteGetuige]), anchor: { signed_time_promise: 'sha256:x' } }
  const r = controleerUitvoeringBijBeslissing('b-13-echt', log)
  t('13b. een eerlijke, onverwante waarnemer wordt NOOIT afgewezen puur om een toevallige naam-match met een ongerelateerde, gelijkvormige buurbeslissing', r.uitkomst === UITKOMST.OVEREENKOMT_MAAR_ANCHOR_NIET_GECONTROLEERD, r.uitkomst)
}
{
  // 13c. Sanity, ongewijzigd behouden: een ECHT andere beslissing (andere inhoud, andere
  //      hash) mag de controle niet laten vastlopen of een eerlijke derde partij afwijzen.
  const beslissingA = maakBeslissingEntry({ beslissing_id: 'b-13a', gebonden_velden: GEBONDEN, beslisser_id: 'mens-alice', uitvoerder_id: 'agent-bob' })
  const beslissingAnders = maakBeslissingEntry({ beslissing_id: 'b-13c', gebonden_velden: { ...GEBONDEN, amount: '999' }, beslisser_id: 'mens-dave', uitvoerder_id: 'agent-eve' })
  const echteWaarnemer = maakUitvoeringEntry({ beslissing_id: 'b-13a', waargenomen_velden: GEBONDEN, waarnemer_id: 'waarnemer-charlie' })
  const log = { entries: ketting([beslissingA, beslissingAnders, echteWaarnemer]), anchor: { signed_time_promise: 'sha256:x' } }
  const r = controleerUitvoeringBijBeslissing('b-13a', log)
  t('13c. een beslissing met andere inhoud (andere hash) beïnvloedt een eerlijke derde partij niet', r.uitkomst === UITKOMST.OVEREENKOMT_MAAR_ANCHOR_NIET_GECONTROLEERD, r.uitkomst)
}
{
  // 14. maakUitvoeringEntry moet een per ongeluk meegegeven uitvoerder_id net zo hard
  //     weigeren als berekenEntryHash doet op een ruwe entry (test 11f) -- stil laten
  //     vallen zou de aanroeper doen geloven dat het veld iets deed.
  t('14. maakUitvoeringEntry weigert een meegegeven uitvoerder_id, laat het niet stil vallen', gooit(() =>
    maakUitvoeringEntry({ beslissing_id: 'b-14', waargenomen_velden: GEBONDEN, waarnemer_id: 'y', uitvoerder_id: 'z' })))
}
{
  // 15. DE VIERDE AANVAL: een "levend" object (hier een getter die bij elke lezing
  //     omklapt, zoals een ORM-rij of een proxy zou kunnen doen) mag berekenEntryHash se
  //     interne hernaald lezen NOOIT laten afwijken van wat controleerUitvoeringBijBeslissing
  //     daarna zelf nog eens leest. Zonder de momentopname-reparatie zou dit de derde-rol-
  //     check kunnen omzeilen.
  //
  //     MET OPZET NIET via de ketting()-testhelper hierboven: die doet zelf
  //     `{ ...e, entry_hash }` om entry_hash toe te voegen, en zo'n spread leest élke
  //     enumerable property al EENMALIG -- het levende getter-veld is dan al "verbruikt"
  //     en voor altijd bevroren tot een platte waarde VOORDAT het ooit in log.entries
  //     staat, dus de aanval zou nooit bij de echte code aankomen. Bevestigd door een
  //     eigen tegenproef (9 dec 2026): met de oude, drie-losse-lezingen-aanpak (hash
  //     vastleggen, hash herberekenen bij de ketting-controle, dan NOG EENS los
  //     beslissing.uitvoerder_id lezen voor de identiteitscheck) gaf dit exacte scenario
  //     stil `{"uitkomst":"overeenkomt_en_onafhankelijk_bevestigd","derde_rol_gecontroleerd":
  //     false}` -- de derde-rol-check werd overgeslagen, niet uitgevoerd en negatief. Deze
  //     test bouwt de ketting daarom met de hand, zodat het levende object zelf, ongewijzigd,
  //     in log.entries terechtkomt.
  let gelezen = 0
  const beslissingBasis = maakBeslissingEntry({ beslissing_id: 'b-15', gebonden_velden: GEBONDEN, beslisser_id: 'mens-alice', uitvoerder_id: 'agent-bob' })
  const levendeBeslissing = {}
  for (const key of Object.keys(beslissingBasis)) {
    if (key === 'uitvoerder_id') {
      Object.defineProperty(levendeBeslissing, key, {
        enumerable: true,
        get() { gelezen += 1; return gelezen <= 2 ? 'agent-bob' : undefined },
      })
    } else {
      levendeBeslissing[key] = beslissingBasis[key]
    }
  }
  // entry_hash rechtstreeks toekennen, GEEN spread: zodra dit via `{ ...levendeBeslissing }`
  // zou lopen, is het precies de vroege-flattening-fout hierboven opnieuw.
  levendeBeslissing.entry_hash = berekenEntryHash(levendeBeslissing, null)
  const uitvoeringZelfrapportage = maakUitvoeringEntry({ beslissing_id: 'b-15', waargenomen_velden: GEBONDEN, waarnemer_id: 'agent-bob' })
  const uitvoeringMetHash = { ...uitvoeringZelfrapportage, entry_hash: berekenEntryHash(uitvoeringZelfrapportage, levendeBeslissing.entry_hash) }
  const log = { entries: [levendeBeslissing, uitvoeringMetHash], anchor: { signed_time_promise: 'sha256:x' } }
  const r = controleerUitvoeringBijBeslissing('b-15', log)
  t('15. een "levend" veld dat na vastlegging van waarde verandert, omzeilt de derde-rol-check niet (momentopname werkt, écht levend tot in log.entries)', r.uitkomst === UITKOMST.NIET_ONAFHANKELIJK_WAARGENOMEN, JSON.stringify(r) + ' (gelezen=' + gelezen + ')')
}
{
  // 16. Grenswaarde, overgenomen uit een eigen eerdere aanvalsronde: uitvoerder_id exact
  //     gelijk aan beslisser_id mag niets laten crashen of stilzwijgend anders laten lopen.
  const beslissing = maakBeslissingEntry({ beslissing_id: 'b-16', gebonden_velden: GEBONDEN, beslisser_id: 'zelfde-x', uitvoerder_id: 'zelfde-x' })
  const echteDerde = maakUitvoeringEntry({ beslissing_id: 'b-16', waargenomen_velden: GEBONDEN, waarnemer_id: 'waarnemer-echt' })
  const log = { entries: ketting([beslissing, echteDerde]), anchor: { signed_time_promise: 'sha256:x' } }
  const r = controleerUitvoeringBijBeslissing('b-16', log)
  t('16. uitvoerder_id===beslisser_id (geen aparte uitvoerder) laat een echte derde partij nog gewoon bevestigen', r.uitkomst === UITKOMST.OVEREENKOMT_MAAR_ANCHOR_NIET_GECONTROLEERD, r.uitkomst)
}
{
  // 17. Type-confusion op uitvoerder_id, dezelfde striktheid als op actor_id (test 9/9b/9c).
  t('17a. maakBeslissingEntry weigert uitvoerder_id als getal', gooit(() =>
    maakBeslissingEntry({ beslissing_id: 'b-17', gebonden_velden: GEBONDEN, beslisser_id: 'x', uitvoerder_id: 12345 })))
  t('17b. maakBeslissingEntry weigert uitvoerder_id als array', gooit(() =>
    maakBeslissingEntry({ beslissing_id: 'b-17', gebonden_velden: GEBONDEN, beslisser_id: 'x', uitvoerder_id: ['agent-bob'] })))
  t('17c. maakBeslissingEntry weigert uitvoerder_id als boolean true', gooit(() =>
    maakBeslissingEntry({ beslissing_id: 'b-17', gebonden_velden: GEBONDEN, beslisser_id: 'x', uitvoerder_id: true })))
  t('17d. maakBeslissingEntry weigert uitvoerder_id: null', gooit(() =>
    maakBeslissingEntry({ beslissing_id: 'b-17', gebonden_velden: GEBONDEN, beslisser_id: 'x', uitvoerder_id: null })))
  t('17e. berekenEntryHash weigert een ruwe beslissing-entry met uitvoerder_id: null', gooit(() =>
    berekenEntryHash({ type: 'beslissing', beslissing_id: 'b-17', hash: 'h', actor_id: 'x', uitvoerder_id: null }, null)))
  t('17f. berekenEntryHash weigert een ruwe beslissing-entry met uitvoerder_id als getal', gooit(() =>
    berekenEntryHash({ type: 'beslissing', beslissing_id: 'b-17', hash: 'h', actor_id: 'x', uitvoerder_id: 42 }, null)))
  t('17g. berekenEntryHash weigert uitvoerder_id als object {} op een ruwe beslissing-entry', gooit(() =>
    berekenEntryHash({ type: 'beslissing', beslissing_id: 'b-17', hash: 'h', actor_id: 'x', uitvoerder_id: {} }, null)))
}
{
  // 18. Grenswaarde op schaal: een extreem lange uitvoerder_id (200.000 tekens) blijft
  //     tamper-evident EN blijft de zelfrapporterende uitvoerder afwijzen.
  const lang = 'agent-' + 'z'.repeat(200000)
  const langAnders = 'agent-' + 'z'.repeat(199999) + 'y'
  const metLang = maakBeslissingEntry({ beslissing_id: 'b-18', gebonden_velden: GEBONDEN, beslisser_id: 'mens-alice', uitvoerder_id: lang })
  const metLangAnders = maakBeslissingEntry({ beslissing_id: 'b-18', gebonden_velden: GEBONDEN, beslisser_id: 'mens-alice', uitvoerder_id: langAnders })
  const hashA = berekenEntryHash(metLang, null)
  const hashB = berekenEntryHash(metLangAnders, null)
  t('18a. een extreem lange uitvoerder_id met 1 ander teken aan het eind geeft een andere entry_hash (tamper-evident blijft werken op schaal)', hashA !== hashB)
  const zelfrapportageLang = maakUitvoeringEntry({ beslissing_id: 'b-18', waargenomen_velden: GEBONDEN, waarnemer_id: lang })
  const log = { entries: ketting([metLang, zelfrapportageLang]), anchor: { signed_time_promise: 'sha256:x' } }
  const r = controleerUitvoeringBijBeslissing('b-18', log)
  t('18b. een uitvoerder die zichzelf waarneemt wordt ook bij een extreem lange identiteit-string nog afgewezen', r.uitkomst === UITKOMST.NIET_ONAFHANKELIJK_WAARGENOMEN, r.uitkomst)
}
{
  // 19. GEVONDEN DOOR LOUCK/DVIR/STULMAN (A-VIP-auteurs, e-mail 10 dec 2026): zonder een
  //     ECHTE handtekening op de anchor kan wie de hele log schrijft hem gewoon herschrijven
  //     met een verzonnen getuige en opnieuw berekenen -- intern consistent, maar nergens
  //     onafhankelijk bevestigd. verifieerAnchorBijKettingHoofd() dicht dit: een geldige
  //     Ed25519-handtekening over de ACTUELE kettinghoofd-hash, niet alleen een aanwezig veld.
  const getuige = maakGetuige()
  const beslissing = maakBeslissingEntry({ beslissing_id: 'b-19', gebonden_velden: GEBONDEN, beslisser_id: 'mens-alice' })
  const uitvoering = maakUitvoeringEntry({ beslissing_id: 'b-19', waargenomen_velden: GEBONDEN, waarnemer_id: 'waarnemer-charlie' })
  const entries = ketting([beslissing, uitvoering])
  const hoofdHash = kettingHoofdHash({ entries })
  const logEcht = { entries, anchor: { signed_time_promise: getuige.teken(hoofdHash) } }
  t('19a. een echte Ed25519-handtekening over de actuele kettinghoofd-hash verifieert', verifieerAnchorBijKettingHoofd(logEcht, getuige.did) === true)

  // 19b. DE AANVAL ZELF: de ketting herschrijven (een extra, legitiem uitziende entry erbij)
  //      NA het tekenen. De oude handtekening blijft syntactisch aanwezig, maar dekt niet meer
  //      de nieuwe kettinghoofd-hash -- precies het scenario dat Louck beschrijft.
  const extraBeslissing = maakBeslissingEntry({ beslissing_id: 'b-19-extra', gebonden_velden: GEBONDEN, beslisser_id: 'mens-alice' })
  const herschreven = ketting([beslissing, uitvoering, extraBeslissing])
  const logHerschreven = { entries: herschreven, anchor: { signed_time_promise: getuige.teken(hoofdHash) } }
  t('19b. de oude handtekening (over de oude hoofd-hash) klopt niet meer nadat de ketting is herschreven', verifieerAnchorBijKettingHoofd(logHerschreven, getuige.did) === false)

  t('19c. een niet-ingevulde handtekening geeft false, geen gok', verifieerAnchorBijKettingHoofd({ entries, anchor: {} }, getuige.did) === false)
  t('19d. een ontbrekende anchor geeft false, geen crash', verifieerAnchorBijKettingHoofd({ entries }, getuige.did) === false)
  t('19e. een gebroken ketting geeft false, er is geen hoofd-hash om tegen te verifiëren', verifieerAnchorBijKettingHoofd({ entries: [{ ...entries[0], entry_hash: 'sha256:kapot' }, entries[1]], anchor: logEcht.anchor }, getuige.did) === false)

  const anderGetuige = maakGetuige()
  t('19f. een geldige handtekening van de VERKEERDE getuige (ander sleutelpaar) klopt niet', verifieerAnchorBijKettingHoofd(logEcht, anderGetuige.did) === false)
}

{
  // 20. INTEGRATIE (10 dec 2026): controleerUitvoeringBijBeslissing() zelf kan nu, via het
  //     optionele derde argument getuigeDid, ook de ECHTE anchor-handtekening verifiëren --
  //     niet alleen de aanwezigheid van het veld, naar dezelfde aanval als bij 19. Zonder
  //     dat argument blijft het oude, achterwaarts-compatibele gedrag ongewijzigd.
  const getuige = maakGetuige()
  const beslissing = maakBeslissingEntry({ beslissing_id: 'b-20', gebonden_velden: GEBONDEN, beslisser_id: 'mens-alice' })
  const uitvoering = maakUitvoeringEntry({ beslissing_id: 'b-20', waargenomen_velden: GEBONDEN, waarnemer_id: 'waarnemer-charlie' })
  const entries = ketting([beslissing, uitvoering])
  const hoofdHash = kettingHoofdHash({ entries })
  const logEcht = { entries, anchor: { signed_time_promise: getuige.teken(hoofdHash) } }

  const rGeen = controleerUitvoeringBijBeslissing('b-20', logEcht)
  t('20a. zonder getuigeDid: een EIGEN uitkomst (10 dec 2026, Yedidel Louck), nooit de sterke naam met alleen een vlag ernaast', rGeen.uitkomst === UITKOMST.OVEREENKOMT_MAAR_ANCHOR_NIET_GECONTROLEERD, JSON.stringify(rGeen))

  const rMetEcht = controleerUitvoeringBijBeslissing('b-20', logEcht, getuige.did)
  t('20b. met getuigeDid en een echte handtekening: bevestigd, EN gemarkeerd als echt gecontroleerd', rMetEcht.uitkomst === UITKOMST.OVEREENKOMT_EN_ONAFHANKELIJK_BEVESTIGD && rMetEcht.anchor_handtekening_gecontroleerd === true, JSON.stringify(rMetEcht))

  const extraBeslissing = maakBeslissingEntry({ beslissing_id: 'b-20-extra', gebonden_velden: GEBONDEN, beslisser_id: 'mens-alice' })
  const herschreven = { entries: ketting([beslissing, uitvoering, extraBeslissing]), anchor: logEcht.anchor }
  const rHerschreven = controleerUitvoeringBijBeslissing('b-20', herschreven, getuige.did)
  t('20c. met getuigeDid: een herschreven ketting (oude handtekening hoort niet meer bij de nieuwe hoofd-hash) wordt afgewezen, niet stilzwijgend bevestigd', rHerschreven.uitkomst === UITKOMST.ANCHOR_HANDTEKENING_ONGELDIG, rHerschreven.uitkomst)

  const anderGetuige = maakGetuige()
  const rVerkeerdeGetuige = controleerUitvoeringBijBeslissing('b-20', logEcht, anderGetuige.did)
  t('20d. met getuigeDid van de VERKEERDE getuige: afgewezen, ook al staat er een op zichzelf geldige handtekening', rVerkeerdeGetuige.uitkomst === UITKOMST.ANCHOR_HANDTEKENING_ONGELDIG, rVerkeerdeGetuige.uitkomst)

  const logZonderAnchor = { entries }
  const rZonderAnchor = controleerUitvoeringBijBeslissing('b-20', logZonderAnchor, getuige.did)
  t('20e. met getuigeDid maar zonder anchor: blijft onverifieerbaar_geen_getuige (aanwezigheid gaat voor de handtekening-check)', rZonderAnchor.uitkomst === UITKOMST.ONVERIFIEERBAAR_GEEN_GETUIGE, rZonderAnchor.uitkomst)

  // 20f. een lege/ongeldige getuigeDid is een aanroeper-FOUT, geen stilzwijgende terugval op
  //      "niet meegegeven" -- anders zou een eigen bug (een lege string per ongeluk) onopgemerkt
  //      op de zwakkere, presence-only toets uitkomen in plaats van een fout te geven.
  t('20f. een lege-tekst getuigeDid wordt geweigerd, niet stilzwijgend als "niet meegegeven" gelezen', gooit(() => controleerUitvoeringBijBeslissing('b-20', logEcht, '')))
  t('20g. een getuigeDid die geen tekst is (getal) wordt ook geweigerd', gooit(() => controleerUitvoeringBijBeslissing('b-20', logEcht, 123)))
}

{
  // 21. GEVONDEN DOOR EEN EXTERNE TEGENLEZING, zelf bevestigd met een losstaand bewijsscript
  //     vóór de reparatie (10 dec 2026): controleerUitvoeringBijBeslissing deed zijn eigen
  //     keten(log)-lezing, en riep DAARNA verifieerAnchorBijKettingHoofd(log, getuigeDid) aan,
  //     die ZELF nog eens, onafhankelijk, log.entries en log.anchor las -- een TWEEDE lezing
  //     van exact de velden die de eerste lezing al vastlegde. Een log.entries-getter die bij
  //     de tweede lezing een ANDERE, zelf kloppende ketting teruggeeft (zelfde dreigingsmodel
  //     als test 15, nu op het niveau van de hele entries-array) liet de identiteits-/
  //     inhoudscontroles op ketting A draaien en de handtekening-controle op ketting B.
  const getuige = maakGetuige()
  const beslissing = maakBeslissingEntry({ beslissing_id: 'b-21', gebonden_velden: GEBONDEN, beslisser_id: 'mens-alice' })
  const uitvoering = maakUitvoeringEntry({ beslissing_id: 'b-21', waargenomen_velden: GEBONDEN, waarnemer_id: 'waarnemer-charlie' })
  const ketenA = ketting([beslissing, uitvoering])

  const extraBeslissing = maakBeslissingEntry({ beslissing_id: 'b-21-extra', gebonden_velden: GEBONDEN, beslisser_id: 'mens-alice' })
  const ketenB = ketting([beslissing, uitvoering, extraBeslissing])
  const hoofdHashB = kettingHoofdHash({ entries: ketenB })
  // Getekend over ketenB se hoofd-hash, NOOIT over ketenA -- A is de ketting die de rest van
  // de toets gebruikt, dus een "bevestigd" hier zou een handtekening over een ANDERE ketting
  // laten meetellen als bewijs voor deze.
  const anchor = { signed_time_promise: getuige.teken(hoofdHashB) }

  let lezingen = 0
  const log = { anchor }
  Object.defineProperty(log, 'entries', { enumerable: true, get() { lezingen += 1; return lezingen === 1 ? ketenA : ketenB } })

  const r = controleerUitvoeringBijBeslissing('b-21', log, getuige.did)
  t('21. de handtekening-check gebruikt dezelfde momentopname als de rest van de toets, nooit een tweede, latere lezing van log.entries', r.uitkomst === UITKOMST.ANCHOR_HANDTEKENING_ONGELDIG, JSON.stringify(r) + ' (lezingen=' + lezingen + ')')
  t('21b. log.entries wordt hierbij precies ÉÉN keer gelezen, niet twee keer', lezingen === 1, 'lezingen=' + lezingen)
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
