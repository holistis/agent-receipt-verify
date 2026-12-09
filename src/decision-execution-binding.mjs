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
// herberekend: `waarnemer_id` MOET verschillen van `beslisser_id`, naar het patroon van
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
})

function sha256hex(tekst) {
  return createHash('sha256').update(Buffer.from(tekst, 'utf8')).digest('hex')
}

/**
 * Eén kettingitem, type 'beslissing' of 'uitvoering'. Bindt het item se eigen inhoud EN
 * het vorige item se hash, naar het CT/Rekor-patroon van policy-version-binding.mjs.
 */
export function berekenEntryHash(entry, vorigeEntryHash) {
  if (entry?.type !== 'beslissing' && entry?.type !== 'uitvoering') {
    throw new Error('entry.type moet "beslissing" of "uitvoering" zijn')
  }
  if (typeof entry?.beslissing_id !== 'string' || !entry.beslissing_id) {
    throw new Error('entry.beslissing_id ontbreekt of is geen tekst')
  }
  if (typeof entry?.hash !== 'string' || !entry.hash) {
    throw new Error('entry.hash ontbreekt of is geen tekst')
  }
  // Zonder deze eis zou een ontbrekende actor_id (undefined/null/weggelaten) via `===`
  // in controleerUitvoeringBijBeslissing als "andere partij dan de beslisser, dus
  // onafhankelijk" worden gelezen -- een ontbrekende waarnemer-identiteit zou dan BETER
  // scoren dan een matchende. Gevonden door een eigen aanvalstest (9 dec 2026): de meest
  // realistische variant was een gewone beslissing tegen een uitvoering-entry die simpelweg
  // vergat een actor_id mee te geven.
  if (typeof entry?.actor_id !== 'string' || !entry.actor_id) {
    throw new Error('entry.actor_id ontbreekt of is geen tekst')
  }
  const basis = JSON.stringify({
    prev: vorigeEntryHash ?? null,
    type: entry.type,
    beslissing_id: entry.beslissing_id,
    hash: entry.hash,
    actor_id: entry.actor_id,
  })
  return sha256hex(basis)
}

export function ketenKlopt(log) {
  if (!Array.isArray(log?.entries) || log.entries.length === 0) return false
  let vorige = null
  for (const entry of log.entries) {
    let verwacht
    try {
      verwacht = berekenEntryHash(entry, vorige)
    } catch {
      return false
    }
    if (entry.entry_hash !== verwacht) return false
    vorige = entry.entry_hash
  }
  return true
}

/**
 * Maakt een beslissing-kettingitem. `gebonden_velden` is een plat object met precies de
 * velden die de uitvoering MOET matchen (bijvoorbeeld payTo/asset/amount/scheme, of iets
 * anders -- deze module schrijft geen vast schema voor, naar de les uit acceptance-
 * binding.mjs: "een module die alleen zijn eigen verzonnen vorm aankan, toetst niets in
 * de wereld"). Velden die legitiem mogen afwijken (een exacte afrekentijd, een nonce)
 * horen hier NIET in: wat niet in `gebonden_velden` staat, wordt ook niet getoetst.
 */
export function maakBeslissingEntry({ beslissing_id, gebonden_velden, beslisser_id }) {
  if (typeof beslissing_id !== 'string' || !beslissing_id) throw new Error('beslissing_id ontbreekt')
  if (!gebonden_velden || typeof gebonden_velden !== 'object') throw new Error('gebonden_velden ontbreekt')
  if (typeof beslisser_id !== 'string' || !beslisser_id) throw new Error('beslisser_id ontbreekt')
  return { type: 'beslissing', beslissing_id, hash: velddigest(gebonden_velden), actor_id: beslisser_id }
}

/**
 * Maakt een uitvoering-kettingitem. `waargenomen_velden` MOET door de WAARNEMER zelf
 * zijn vastgesteld (wat hij zag gebeuren), nooit worden overgenomen van wat de uitvoerder
 * beweert. `waarnemer_id` MOET verschillen van de beslisser/uitvoerder -- dat is de
 * controle die `controleerUitvoeringBijBeslissing` afdwingt, niet deze functie zelf (deze
 * functie legt alleen vast, het verifiëren gebeurt apart, net als bij policy-version-
 * binding.mjs se scheiding tussen vastleggen en controleren).
 */
export function maakUitvoeringEntry({ beslissing_id, waargenomen_velden, waarnemer_id }) {
  if (typeof beslissing_id !== 'string' || !beslissing_id) throw new Error('beslissing_id ontbreekt')
  if (!waargenomen_velden || typeof waargenomen_velden !== 'object') throw new Error('waargenomen_velden ontbreekt')
  if (typeof waarnemer_id !== 'string' || !waarnemer_id) throw new Error('waarnemer_id ontbreekt')
  return { type: 'uitvoering', beslissing_id, hash: velddigest(waargenomen_velden), actor_id: waarnemer_id }
}

/**
 * De eigenlijke toets: hoort de uitvoering bij DEZE beslissing, onafhankelijk
 * herberekend, getuigen-bevestigd, niet achteraf gewijzigd of teruggedateerd.
 *
 * `log` is het volledige, gedeelde kettingverslag (beslissingen en uitvoeringen samen,
 * op volgorde van vastlegging -- de volgorde IN de ketting is het bewijs van "eerst
 * besloten, dan uitgevoerd", niet een los tijdstempel-veld, naar hetzelfde inzicht als
 * Tracekit se eigen voorstel op 9 dec: orde komt uit de ketting zelf).
 * `log.anchor.signed_time_promise` is, net als in policy-version-binding.mjs, de
 * ondertekende belofte van een ECHTE, onafhankelijke getuige over de staat van de
 * ketting op een moment. Ontbreekt die, dan geeft deze functie ONVERIFIEERBAAR_GEEN_
 * GETUIGE in plaats van een gok -- exact de zwakte die AlgoVoi en TrailRecord allebei
 * alleen op papier claimden ("Sigstore Rekor / on-chain") zonder ze echt te hebben.
 */
export function controleerUitvoeringBijBeslissing(beslissing_id, log) {
  if (typeof beslissing_id !== 'string' || !beslissing_id) {
    throw new Error('beslissing_id is verplicht')
  }
  if (!ketenKlopt(log)) {
    return { uitkomst: UITKOMST.KETEN_GEBROKEN }
  }
  const entries = log.entries
  const beslissingen = entries.filter((e) => e.type === 'beslissing' && e.beslissing_id === beslissing_id)
  if (beslissingen.length === 0) {
    return { uitkomst: UITKOMST.NIET_GEVONDEN }
  }
  // Dezelfde eis als bij dubbele uitvoeringen (zie HERHAALD hieronder), nu ook op
  // beslissingen: de eerste van twee gelijknamige beslissingen stilzwijgend als DE
  // beslissing lezen (de oude `findIndex`-aanpak) liet een tweede, afwijkende beslissing
  // met dezelfde beslissing_id onopgemerkt genegeerd worden. Gevonden door een eigen
  // aanvalstest (9 dec 2026).
  if (beslissingen.length > 1) {
    return { uitkomst: UITKOMST.MEERDERE_BESLISSINGEN, aantal: beslissingen.length }
  }
  const beslissing = beslissingen[0]
  const beslissingIdx = entries.indexOf(beslissing)
  const uitvoeringen = entries.filter((e) => e.type === 'uitvoering' && e.beslissing_id === beslissing_id)
  if (uitvoeringen.length === 0) {
    return { uitkomst: UITKOMST.NIET_GEVONDEN }
  }
  // Een eerlijke grens, dezelfde als bij TERUGGEDATEERD hierboven: zonder een eigen
  // poging-nonce kan een onschuldige netwerk-retry (dezelfde waarnemer, dezelfde
  // waargenomen velden, per ongeluk twee keer verstuurd) niet onderscheiden worden van
  // een echte, kwaadaardige herhaling (twee keer dezelfde betaling daadwerkelijk laten
  // gelden). Beide gevallen geven daarom met opzet hetzelfde, afgewezen antwoord: wie dit
  // gebruikt en retries wil toestaan, voegt zelf een poging-nonce toe aan de gebonden
  // velden zodat twee pogingen een andere hash krijgen.
  if (uitvoeringen.length > 1) {
    return { uitkomst: UITKOMST.HERHAALD, aantal: uitvoeringen.length }
  }
  const uitvoering = uitvoeringen[0]
  const uitvoeringIdx = entries.indexOf(uitvoering)
  // De volgorde IN de ketting is het bewijs, niet een los tijdstempel: een uitvoering die
  // vóór zijn eigen beslissing in de ketting staat, is teruggedateerd of de beslissing is
  // achteraf ingevoegd. Beide gevallen zijn voor een buitenstaander niet te onderscheiden
  // en moeten dus hetzelfde, afgewezen antwoord geven.
  if (uitvoeringIdx < beslissingIdx) {
    return { uitkomst: UITKOMST.TERUGGEDATEERD }
  }
  // De kern van het verschil met AlgoVoi/TrailRecord: een waarnemer die dezelfde partij
  // is als de beslisser, is geen onafhankelijke bevestiging, ongeacht of de hash klopt.
  if (uitvoering.actor_id === beslissing.actor_id) {
    return { uitkomst: UITKOMST.NIET_ONAFHANKELIJK_WAARGENOMEN }
  }
  // DERDE EERLIJKE GRENS: deze regel controleert alleen dat het VELD aanwezig is, niet
  // dat de handtekening erachter echt en geldig is -- dat is, net als bij policy-version-
  // binding.mjs, het werk van een apart, eigen verifieerprogramma voor het getuige-
  // mechanisme zelf (bijvoorbeeld een losse Ed25519/Rekor-check). Wie dit veld blind
  // aanwezig zet zonder een echte getuige erachter, krijgt hier ten onrechte een groen
  // antwoord; dat is geen verborgen gat maar dezelfde taakverdeling als elders in deze
  // module (vastleggen en controleren zijn APART, zie de bestandskop).
  if (!log.anchor?.signed_time_promise) {
    return { uitkomst: UITKOMST.ONVERIFIEERBAAR_GEEN_GETUIGE }
  }
  if (uitvoering.hash !== beslissing.hash) {
    return { uitkomst: UITKOMST.AFWIJKEND }
  }
  return { uitkomst: UITKOMST.OVEREENKOMT_EN_ONAFHANKELIJK_BEVESTIGD }
}
