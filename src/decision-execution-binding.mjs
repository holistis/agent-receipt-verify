// Toetst of een werkelijk UITGEVOERDE actie overeenkomt met de BESLISSING die hem
// goedkeurde, onafhankelijk herberekend door een derde partij, vastgelegd in een
// getuigen-bevestigde ketting. Dit is een ander vak dan acceptance-binding.mjs (koppelt
// twee al-bestaande, los ondertekende documenten aan hetzelfde onderliggende stuk) en
// een ander vak dan policy-version-binding.mjs (was een beleidsVERSIE levend op een
// moment). Hier gaat het om: deed de uitvoering wat de beslissing toestond, en kan een
// buitenstaander dat narekenen zonder de uitvoerder op zijn woord te geloven.
//
// AANLEIDING (koning, 9 dec 2026, via Ronald Maduna/Inntris): de Bank Policy Institute-
// principes van 8 dec 2026 vragen om identificeerbare agent-acties en herleidbare
// records, maar leggen geen cryptografische koppeling op tussen een specifieke
// goedkeuring en de daadwerkelijk uitgevoerde actie. Vier onafhankelijke onderzoeks-
// rondes, zelf gelezen, voor er iets gebouwd werd:
//
//  1. "Signing the Transaction but Not the Decision: Whisper Attacks and a Binding
//     Defense for AP2" (Louck/Dvir/Stulman, arXiv 2609.11757, met TLA+-bewijzen). Lost
//     het grootste deel al op voor Google's AP2-protocol, via structurele binding aan
//     velden die het protocol al ondertekent (entity binding, display binding tegen een
//     vastgelegde momentopname, niet tegen de verkopers-tekst). Het paper maakt een
//     scherp onderscheid dat hier ook geldt: een herkenbaar BEVEL is te weigeren, een
//     onherkenbare valse BEWERING (hun "Selection Whisper") is dat niet -- daar helpt
//     geen binding, alleen een bevestigingsvraag aan een mens. DAAROM toetst deze module
//     met opzet NIET of de beslissing zelf terecht was, alleen of de uitvoering bij de
//     beslissing hoort. Nooit getest op x402; de echte melding bij de leverancier stond
//     bij publicatie na 90 dagen nog zonder besluit over een reparatie.
//  2. draft-hopley-x402-retention-chain (AlgoVoi, solo IETF-inzending, geen adoptie) en
//  3. het TrailRecord/Mycelium Trails-voorstel (x402-foundation/x402 issue 2332, nooit
//     een maintainer-reactie) hebben allebei DEZELFDE zwakte: een hash bewijst alleen dat
//     een paar velden ONDERLING kloppen, niet dat de inhoud waar is. Beide laten de
//     uitvoerende partij zelf het bindende record berekenen; niets dwingt een tweede,
//     onafhankelijke partij om mee te tekenen. Wie de keten ook berekent, kan een intern
//     consistente hash produceren voor verzonnen inhoud.
//  4. Hardware-attestatie (TEE/SGX/Nitro Enclaves) bewijst alleen WELK programma draaide,
//     niet of het beleid juist is toegepast, en voegt de hardwarefabrikant toe als nieuwe
//     vertrouwenspartij. Letterlijke conclusie van dat onderzoek: een getuigen-ketting
//     (Certificate Transparency/Sigstore Rekor-patroon) combineren met dit probleem is
//     "open ontwerpruimte, geen bestaand patroon".
//
// WAT HIER ANDERS GAAT, gebouwd op onze eigen, al geteste bouwstenen. (a) De
// canonicalisatie is dezelfde als attempt-identity.mjs: velddigest() over gedecodeerde,
// gesorteerde velden, nooit over verzonden bytes -- zie dat bestand voor de volledige
// onderbouwing. (b) De uitvoering wordt NOOIT door de beslisser/uitvoerder zelf
// herberekend: `waarnemer_id` MOET verschillen van `beslisser_id` EN, als de beslissing
// een aparte `uitvoerder_id` bindt (beslisser en uitvoerder zijn twee identiteiten), ook
// van die uitvoerder -- zonder dat tweede deel zou de uitvoerder zelf als "waarnemer"
// kunnen optreden en toch als onafhankelijk doorglippen, zodra beslisser en uitvoerder
// niet dezelfde partij zijn (9 dec 2026, na een externe denkoefening gevonden en meteen
// gerepareerd). Naar het patroon van
// attempt-identity.mjs se countersignature-recompute-or-refuse. Dit is precies het
// verschil met AlgoVoi/TrailRecord: een zelf-gerapporteerde hash telt hier NOOIT als
// bevestigd. (c) Beide records staan in een hash-gekettende, getuigen-bevestigde log naar
// HETZELFDE PATROON als policy-version-binding.mjs (een eigen, apart logboek, geen
// gedeelde entries-lijst), zodat een buitenstaander kan narekenen dat de
// beslissing echt VOOR de uitvoering in de ketting stond (geen terugdatering) en dat
// geen van beide achteraf gewijzigd is.
//
// EERLIJKE GRENS, drie keer met opzet herhaald omdat het de kern is: dit bewijst dat
// uitvoering en beslissing bij elkaar horen, NOOIT dat de beslissing zelf verstandig was.
// Een beslissing genomen op een gelogen feit (Selection Whisper) en een uitvoering die
// precies die (foute) beslissing volgt, geeft hier terecht een groen antwoord. Dat is
// geen gat in deze module; dat is de grens die het A-VIP-paper zelf ook trekt.
//
// TWEEDE EERLIJKE GRENS: "onafhankelijk" betekent hier een ANDERE IDENTITEIT dan de
// beslisser, niet "onmogelijk om te misleiden". Een waarnemer die zelf omkoopbaar is of
// samenspant met de uitvoerder, kan nog steeds een eerlijk-ogend, intern consistent
// uitvoeringsrecord schrijven voor iets dat niet echt zo gebeurde -- de cryptografie
// vangt een VERSCHIL tussen wat beweerd en wat gedaan is, ze vangt geen samenspanning
// tussen twee partijen die beide liegen. Dit is dezelfde grens die het hardware-
// attestatie-onderzoek noemt voor de policy-engine/hub die zelf de ongeverifieerde
// vertrouwensbasis blijft: hoe onafhankelijker en hoe meer in aantal de waarnemers, hoe
// kleiner dat risico, maar het verdwijnt nooit volledig. Wie dit gebruikt, moet zelf
// kiezen wie waarnemer mag zijn, en diezelfde zorgvuldigheid toepassen als bij het kiezen
// van een getuige voor de ketting zelf.

import { velddigest } from './attempt-identity.mjs'
import { ed25519Klopt } from './inam-countersigned.mjs'
import { createHash } from 'node:crypto'

export const UITKOMST = Object.freeze({
  OVEREENKOMT_EN_ONAFHANKELIJK_BEVESTIGD: 'overeenkomt_en_onafhankelijk_bevestigd',
  AFWIJKEND: 'afwijkend',
  NIET_ONAFHANKELIJK_WAARGENOMEN: 'niet_onafhankelijk_waargenomen',
  TERUGGEDATEERD: 'teruggedateerd',
  HERHAALD: 'herhaald',
  MEERDERE_BESLISSINGEN: 'meerdere_beslissingen',
  NIET_GEVONDEN: 'niet_gevonden',
  KETEN_GEBROKEN: 'keten_gebroken',
  ONVERIFIEERBAAR_GEEN_GETUIGE: 'onverifieerbaar_geen_getuige',
  ANCHOR_HANDTEKENING_ONGELDIG: 'anchor_handtekening_ongeldig',
})

function sha256hex(tekst) {
  return createHash('sha256').update(Buffer.from(tekst, 'utf8')).digest('hex')
}

/**
 * Valideert en bouwt de hash-basis van een AL PLATTE momentopname `e` (geen live object meer
 * -- de aanroepers hieronder nemen die kopie precies één keer, hier wordt nooit opnieuw van
 * een origineel object gelezen). Interne kern, gedeeld door berekenEntryHash() (voor een los
 * stuk code dat alleen een hash wil) en keten() hieronder (voor de ketting-controle zelf, die
 * dezelfde momentopname ook nog voor de identiteitscontroles moet kunnen hergebruiken).
 */
function _basisVanSnapshot(e, vorigeEntryHash) {
  if (e.type !== 'beslissing' && e.type !== 'uitvoering') {
    throw new Error('entry.type moet "beslissing" of "uitvoering" zijn')
  }
  if (typeof e.beslissing_id !== 'string' || !e.beslissing_id) {
    throw new Error('entry.beslissing_id ontbreekt of is geen tekst')
  }
  if (typeof e.hash !== 'string' || !e.hash) {
    throw new Error('entry.hash ontbreekt of is geen tekst')
  }
  // Zonder deze eis zou een ontbrekende actor_id (undefined/null/weggelaten) via `===`
  // in controleerUitvoeringBijBeslissing als "andere partij dan de beslisser, dus
  // onafhankelijk" worden gelezen -- een ontbrekende waarnemer-identiteit zou dan BETER
  // scoren dan een matchende. Gevonden door een eigen aanvalstest (9 dec 2026): de meest
  // realistische variant was een gewone beslissing tegen een uitvoering-entry die simpelweg
  // vergat een actor_id mee te geven.
  if (typeof e.actor_id !== 'string' || !e.actor_id) {
    throw new Error('entry.actor_id ontbreekt of is geen tekst')
  }
  // uitvoerder_id is alleen geldig op een 'beslissing'-entry (zie maakBeslissingEntry) en is
  // optioneel; wanneer gezet, mag het geen leeg/niet-tekst-veld zijn, naar dezelfde eis als
  // actor_id hierboven -- anders zou een vergeten uitvoerder_id op dezelfde manier stil
  // kunnen wegvallen als de ontbrekende-actor_id-fout die hierboven al eerder gevonden werd.
  if ('uitvoerder_id' in e && e.uitvoerder_id !== undefined) {
    if (e.type !== 'beslissing') {
      throw new Error('entry.uitvoerder_id is alleen geldig op een beslissing-entry')
    }
    if (typeof e.uitvoerder_id !== 'string' || !e.uitvoerder_id) {
      throw new Error('entry.uitvoerder_id is gezet maar is geen niet-lege tekst')
    }
  }
  return JSON.stringify({
    prev: vorigeEntryHash ?? null,
    type: e.type,
    beslissing_id: e.beslissing_id,
    hash: e.hash,
    actor_id: e.actor_id,
    // Alleen meegenomen als het gezet is: een al vastgelegde entry van vóór dit veld bestond
    // krijgt zo precies dezelfde hash als altijd, deze toevoeging breekt geen bestaande ketting.
    ...(e.uitvoerder_id ? { uitvoerder_id: e.uitvoerder_id } : {}),
  })
}

/**
 * Eén kettingitem, type 'beslissing' of 'uitvoering'. Bindt het item se eigen inhoud EN
 * het vorige item se hash, naar het CT/Rekor-patroon van policy-version-binding.mjs. Neemt
 * zelf een eigen, eenmalige momentopname -- wie deze functie los aanroept (niet via keten()
 * hieronder) krijgt dus altijd een intern consistente hash, maar zie de uitleg bij keten()
 * voor waarom een los losstaande aanroep hiervan, gevolgd door een TWEEDE, latere, eigen
 * lezing van het origineel, nog steeds kan afwijken.
 */
export function berekenEntryHash(entry, vorigeEntryHash) {
  return sha256hex(_basisVanSnapshot({ ...entry }, vorigeEntryHash))
}

/**
 * De ketting-controle EN de enige plek die een momentopname van elke entry maakt -- precies
 * ÉÉN KEER per entry (`{ ...entry }`), hergebruikt voor zowel de hash-herberekening als, in
 * `controleerUitvoeringBijBeslissing` hieronder, elke latere identiteitscontrole. GEVONDEN
 * DOOR EEN EIGEN AANVALSTEST (9 dec 2026, na de eerste derde-rol-reparatie en de eigen
 * aanval-en-verifieer-ronde daarop): `berekenEntryHash` alleen intern snapshotten was NIET
 * genoeg, want `controleerUitvoeringBijBeslissing` deed daarna zelf nog een TWEEDE, latere,
 * losse lezing van `beslissing.actor_id`/`uitvoerder_id` en `uitvoering.actor_id` voor de
 * identiteitscontroles. Een live object (een getter die na de eerste N lezingen omklapt, naar
 * het patroon van een ORM-rij of een proxy) kon zo een kloppende hash geven op het moment van
 * ketting-controle, en een ANDER antwoord op het latere moment van de identiteitscontrole --
 * precies de derde-rol-bescherming omzeilend. Door hier, op ÉÉN plek, elke entry maar één
 * keer te lezen en die kopie overal daarna te hergebruiken, is er geen tweede moment meer
 * waarop het origineel nog een ander antwoord zou kunnen geven. Geeft `null` terug als de
 * ketting niet klopt (nooit een lege array: dat zou niet van "klopt, maar leeg" te
 * onderscheiden zijn), anders de momentopnamen, op volgorde, elk met zijn eigen
 * geverifieerde `entry_hash` erbij.
 *
 * Leest ook `log.entries` zelf precies één keer (in `ruweEntries` hieronder), niet drie
 * keer los (eens voor Array.isArray, eens voor .length, eens voor de for-lus): dezelfde
 * TOCTOU-redenering als bij een los entry-veld geldt een niveau hoger ook voor de
 * entries-VERWIJZING zelf, als `log.entries` een getter zou zijn die bij elke lezing een
 * andere array teruggeeft.
 */
function keten(log) {
  const ruweEntries = log?.entries
  if (!Array.isArray(ruweEntries) || ruweEntries.length === 0) return null
  const snapshots = []
  let vorige = null
  for (const entry of ruweEntries) {
    const e = { ...entry }
    let basis
    try {
      basis = _basisVanSnapshot(e, vorige)
    } catch {
      return null
    }
    const verwacht = sha256hex(basis)
    if (e.entry_hash !== verwacht) return null
    snapshots.push(e)
    vorige = verwacht
  }
  return snapshots
}

export function ketenKlopt(log) {
  return keten(log) !== null
}

/**
 * De hash van de LAATSTE entry in een geldige ketting -- die hash dekt, via de prev-koppeling,
 * transitief elke entry die eraan voorafging, dus is precies "waar de ketting op dit moment
 * staat" in één enkele waarde. `null` als de ketting niet klopt of leeg is, nooit een gok.
 */
export function kettingHoofdHash(log) {
  const snapshots = keten(log)
  return snapshots === null ? null : snapshots[snapshots.length - 1].entry_hash
}

/**
 * Sluit de HELFT van Louck/Dvir/Stulman se bevinding op het A-VIP-vervolgonderzoek (e-mail
 * 10 dec 2026): `log.anchor.signed_time_promise` was tot nu toe een kale, ongeverifieerde
 * tekst -- wie de hele log herschrijft kan zomaar een nieuwe, intern consistente versie met
 * een verzonnen getuige verzinnen (DERDE EERLIJKE GRENS hierboven). Verifieert ECHT dat
 * `signed_time_promise` een geldige Ed25519-handtekening is, van `getuigeDid` (did:key), over
 * de WERKELIJKE, actuele kettinghoofd-hash -- hergebruikt `ed25519Klopt`, geen nieuwe crypto.
 * Herschrijf de ketting na het tekenen, en de hoofd-hash verandert, dus de oude handtekening
 * klopt niet meer: precies de aanval die Louck beschrijft, nu afgevangen.
 *
 * Blijft als los, standalone export bruikbaar. SINDS 10 dec 2026 ook, OPT-IN, bereikbaar via
 * het derde, optionele `getuigeDid`-argument van controleerUitvoeringBijBeslissing() zelf:
 * geef je dat mee, dan voert die ÉÉN aanroep ook deze echte verificatie uit in plaats van
 * alleen aanwezigheid te checken. Zonder dat argument: oud, zwakker gedrag, achterwaarts
 * compatibel -- een ECHTE upgrade bij opt-in, geen los te vergeten tweede functie meer.
 *
 * Bindt NOG NIET de getuige se IDENTITEIT aan een rol -- dat blijft de VIJFDE EERLIJKE GRENS,
 * hieronder nog steeds open: `log.anchor` draagt geen rollenveld, dus zelfs een geldige
 * handtekening van een echte getuige bewijst nog niet dat die getuige een ANDERE partij is
 * dan de beslisser. En zelfs een vertrouwde sleutel bewijst niet WANNEER getekend is.
 */
export function verifieerAnchorBijKettingHoofd(log, getuigeDid) {
  const hoofdHash = kettingHoofdHash(log)
  if (hoofdHash === null) return false
  const handtekening = log.anchor?.signed_time_promise
  if (typeof handtekening !== 'string' || !handtekening) return false
  return ed25519Klopt(getuigeDid, hoofdHash, handtekening)
}

/**
 * Maakt een beslissing-kettingitem. `gebonden_velden` is een plat object met precies de
 * velden die de uitvoering MOET matchen (bijvoorbeeld payTo/asset/amount/scheme, of iets
 * anders -- deze module schrijft geen vast schema voor, naar de les uit acceptance-
 * binding.mjs: "een module die alleen zijn eigen verzonnen vorm aankan, toetst niets in
 * de wereld"). Velden die legitiem mogen afwijken (een exacte afrekentijd, een nonce)
 * horen hier NIET in: wat niet in `gebonden_velden` staat, wordt ook niet getoetst.
 *
 * `uitvoerder_id` (optioneel): wanneer de beslisser (de goedkeurder) en de partij die de
 * actie daadwerkelijk zal uitvoeren, twee verschillende identiteiten zijn (een mens keurt
 * goed, een AI-agent voert uit), kan de beslissing dat hier vastleggen. Zonder dit veld
 * checkte `controleerUitvoeringBijBeslissing` alleen of de waarnemer verschilt van de
 * BESLISSER -- een uitvoerende partij die zelf de uitvoering-entry indient, zou dan ten
 * onrechte als "onafhankelijk" doorglippen zolang die uitvoerder maar niet dezelfde
 * identiteit als de beslisser is, precies het AlgoVoi/TrailRecord-zelfrapportagegat dat
 * deze module beweert te dichten. Gevonden door een eigen aanvalstest (9 dec 2026, na een
 * externe denkoefening over een derde, onbenoemde rol tussen beslisser en waarnemer).
 */
export function maakBeslissingEntry({ beslissing_id, gebonden_velden, beslisser_id, uitvoerder_id }) {
  if (typeof beslissing_id !== 'string' || !beslissing_id) throw new Error('beslissing_id ontbreekt')
  if (!gebonden_velden || typeof gebonden_velden !== 'object') throw new Error('gebonden_velden ontbreekt')
  if (typeof beslisser_id !== 'string' || !beslisser_id) throw new Error('beslisser_id ontbreekt')
  if (uitvoerder_id !== undefined && (typeof uitvoerder_id !== 'string' || !uitvoerder_id)) {
    throw new Error('uitvoerder_id is gezet maar is geen niet-lege tekst')
  }
  return {
    type: 'beslissing',
    beslissing_id,
    hash: velddigest(gebonden_velden),
    actor_id: beslisser_id,
    ...(uitvoerder_id ? { uitvoerder_id } : {}),
  }
}

/**
 * Maakt een uitvoering-kettingitem. `waargenomen_velden` MOET door de WAARNEMER zelf
 * zijn vastgesteld (wat hij zag gebeuren), nooit worden overgenomen van wat de uitvoerder
 * beweert. `waarnemer_id` MOET verschillen van de beslisser/uitvoerder -- dat is de
 * controle die `controleerUitvoeringBijBeslissing` afdwingt, niet deze functie zelf (deze
 * functie legt alleen vast, het verifiëren gebeurt apart, net als bij policy-version-
 * binding.mjs se scheiding tussen vastleggen en controleren).
 */
export function maakUitvoeringEntry({ beslissing_id, waargenomen_velden, waarnemer_id, ...rest }) {
  if (typeof beslissing_id !== 'string' || !beslissing_id) throw new Error('beslissing_id ontbreekt')
  if (!waargenomen_velden || typeof waargenomen_velden !== 'object') throw new Error('waargenomen_velden ontbreekt')
  if (typeof waarnemer_id !== 'string' || !waarnemer_id) throw new Error('waarnemer_id ontbreekt')
  // Een per ongeluk meegegeven uitvoerder_id hier zou anders stil verdwijnen (de aanroeper
  // denkt dat het veld iets doet, maar dit is een uitvoering-entry, uitvoerder_id hoort
  // alleen op een beslissing-entry) -- berekenEntryHash weigert dit al op een ruwe entry
  // (zie de bijbehorende test), deze functie moet dezelfde fout even hard weigeren, niet
  // zwijgend de extra sleutel laten vallen. Gevonden bij de reparatie van 9 dec 2026.
  if ('uitvoerder_id' in rest) {
    throw new Error('uitvoerder_id is alleen geldig op een beslissing-entry, niet op een uitvoering-entry')
  }
  return { type: 'uitvoering', beslissing_id, hash: velddigest(waargenomen_velden), actor_id: waarnemer_id }
}

/**
 * De eigenlijke toets: hoort de uitvoering bij DEZE beslissing, onafhankelijk
 * herberekend, getuigen-bevestigd, niet achteraf gewijzigd of teruggedateerd. `log` is
 * het volledige, gedeelde kettingverslag; de volgorde IN de ketting is het bewijs van
 * "eerst besloten, dan uitgevoerd", nooit een los tijdstempel-veld.
 * `log.anchor.signed_time_promise` is, als in policy-version-binding.mjs, de
 * ondertekende belofte van een ECHTE, onafhankelijke getuige over de ketting-staat;
 * ontbreekt die, dan geeft deze functie ONVERIFIEERBAAR_GEEN_GETUIGE, nooit een gok.
 *
 * Vier bewust NIET-gedichte grenzen, doorgenummerd op de twee in de bestandskop. DERDE:
 * zonder `getuigeDid` (did:key) checkt de anchor-check hieronder alleen AANWEZIGHEID. Mét
 * `getuigeDid` voert deze functie ZELF de echte Ed25519-verificatie uit
 * (verifieerAnchorBijKettingHoofd()) en geeft ANCHOR_HANDTEKENING_ONGELDIG terug als die
 * faalt -- opt-in, zonder dit argument blijft het oude gedrag ongewijzigd. VIJFDE, nog
 * volledig open: zelfs een geldige handtekening bewijst nooit dat de getuige een ANDERE
 * partij is dan beslisser/uitvoerder/waarnemer, en ook niet WANNEER getekend is -- `log.anchor`
 * draagt geen rollenveld of eigen tijdsbewijs. VIERDE: `uitvoerder_id` is een ONGEVERIFIEERDE,
 * eenzijdige bewering van de beslisser, nooit bevestigd door de uitvoerder zelf -- weglating
 * geeft dus stilzwijgend de zwakkere toets, vandaar `derde_rol_gecontroleerd` in het
 * eindresultaat (`false` is nooit gelijk aan `true`). ZESDE: "omzeiling via een inhoudelijk
 * identieke buurbeslissing" (zelfde hash, met opzet toegestaan, zie gebonden_velden bij
 * maakBeslissingEntry) is INGETROKKEN (9 dec 2026): zonder nonce/tijd in gebonden_velden kan
 * niets "hetzelfde voorval, dubbel gelabeld" onderscheiden van "twee eerlijke voorvallen met
 * toevallig dezelfde vorm". Wie dit wil uitsluiten, voegt zelf een nonce/tijd toe aan
 * gebonden_velden (zelfde oplossing als bij HERHAALD hieronder).
 */
export function controleerUitvoeringBijBeslissing(beslissing_id, log, getuigeDid) {
  if (typeof beslissing_id !== 'string' || !beslissing_id) {
    throw new Error('beslissing_id is verplicht')
  }
  // Zelfde eis als uitvoerder_id bij maakBeslissingEntry: niet meegeven is geldig (oud gedrag),
  // wél meegeven met een lege/niet-tekst-waarde is een aanroeper-fout, geen stille terugval.
  if (getuigeDid !== undefined && (typeof getuigeDid !== 'string' || !getuigeDid)) {
    throw new Error('getuigeDid is gezet maar is geen niet-lege tekst')
  }
  // keten() is de ENIGE plek die van log.entries zelf leest; alles hieronder werkt op
  // de momentopnamen die hij teruggeeft (zie de uitleg bij keten() hierboven).
  const snapshots = keten(log)
  if (snapshots === null) {
    return { uitkomst: UITKOMST.KETEN_GEBROKEN }
  }
  const beslissingen = snapshots.filter((e) => e.type === 'beslissing' && e.beslissing_id === beslissing_id)
  if (beslissingen.length === 0) {
    return { uitkomst: UITKOMST.NIET_GEVONDEN }
  }
  // Dezelfde eis als bij HERHAALD hieronder, nu ook op beslissingen: de eerste van twee
  // gelijknamige stilzwijgend als DE beslissing lezen liet een afwijkende tweede onopgemerkt.
  if (beslissingen.length > 1) {
    return { uitkomst: UITKOMST.MEERDERE_BESLISSINGEN, aantal: beslissingen.length }
  }
  const beslissingSnap = beslissingen[0]
  const beslissingIdx = snapshots.indexOf(beslissingSnap)
  const uitvoeringen = snapshots.filter((e) => e.type === 'uitvoering' && e.beslissing_id === beslissing_id)
  if (uitvoeringen.length === 0) {
    return { uitkomst: UITKOMST.NIET_GEVONDEN }
  }
  // Met opzet ook afgewezen bij een onschuldige retry: zonder een eigen poging-nonce in
  // gebonden_velden is die niet te onderscheiden van een echte, kwaadaardige herhaling.
  if (uitvoeringen.length > 1) {
    return { uitkomst: UITKOMST.HERHAALD, aantal: uitvoeringen.length }
  }
  const uitvoeringSnap = uitvoeringen[0]
  const uitvoeringIdx = snapshots.indexOf(uitvoeringSnap)
  // De volgorde IN de ketting is het bewijs, niet een los tijdstempel.
  if (uitvoeringIdx < beslissingIdx) {
    return { uitkomst: UITKOMST.TERUGGEDATEERD }
  }
  // Zelfrapportage door de beslisser zelf is geen onafhankelijke bevestiging, hash of niet.
  if (uitvoeringSnap.actor_id === beslissingSnap.actor_id) {
    return { uitkomst: UITKOMST.NIET_ONAFHANKELIJK_WAARGENOMEN }
  }
  // DERDE ROL: een gebonden uitvoerder die zijn eigen uitvoering "waarneemt" is nog
  // steeds zelfrapportage, ook met een andere identiteit dan de beslisser.
  if (beslissingSnap.uitvoerder_id && uitvoeringSnap.actor_id === beslissingSnap.uitvoerder_id) {
    return { uitkomst: UITKOMST.NIET_ONAFHANKELIJK_WAARGENOMEN }
  }
  // Zonder getuigeDid alleen AANWEZIGHEID gecontroleerd -- DERDE/VIJFDE eerlijke grens, zie
  // de JSDoc hierboven.
  if (!log.anchor?.signed_time_promise) {
    return { uitkomst: UITKOMST.ONVERIFIEERBAAR_GEEN_GETUIGE }
  }
  // Met getuigeDid: de ECHTE handtekening-verificatie, binnen deze ene aanroep, in plaats
  // van een los te vergeten tweede aanroep (zie de JSDoc bij verifieerAnchorBijKettingHoofd).
  if (getuigeDid && !verifieerAnchorBijKettingHoofd(log, getuigeDid)) {
    return { uitkomst: UITKOMST.ANCHOR_HANDTEKENING_ONGELDIG }
  }
  if (uitvoeringSnap.hash !== beslissingSnap.hash) {
    return { uitkomst: UITKOMST.AFWIJKEND }
  }
  return {
    uitkomst: UITKOMST.OVEREENKOMT_EN_ONAFHANKELIJK_BEVESTIGD,
    // VIERDE eerlijke grens: true alleen als DEZE beslissing een uitvoerder_id bond.
    derde_rol_gecontroleerd: Boolean(beslissingSnap.uitvoerder_id),
    // DERDE eerlijke grens: true alleen als de AANROEPER getuigeDid meegaf EN hij klopte.
    anchor_handtekening_gecontroleerd: Boolean(getuigeDid),
  }
}
