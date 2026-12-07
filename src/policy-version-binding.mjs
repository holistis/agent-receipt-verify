// Onafhankelijke controle of een beslissing se policy_hash de beleidsversie was die
// werkelijk GOLD op het moment van die beslissing, niet alleen een hash van EEN geldige
// beleidstekst (die ook een oude, teruggedraaide of andere versie kan zijn).
//
// AANLEIDING: Ronald Maduna (Inntris) noemde dit als het moeilijkste stuk voor een
// buitenstaander om na te rekenen (7 dec 2026). Inntris se eigen envelope-document
// (github.com/Inntris/inntris-x402-policy-adapter, docs/DECISION_ENVELOPE.md) bewijst
// WELKE beleidstekst gehasht werd (policy_hash = SHA-256 van het gevalideerde,
// geparste object) en WANNEER die hash op Base L2 verankerd werd, via Merkle-inclusie.
// Het bewijst niet dat die hash de LEVENDE versie was bij de organisatie op het moment
// van de beslissing zelf (issued_at): een rollback naar een oudere, zelf ook geldige
// beleidstekst zou dezelfde policy_hash opleveren en hetzelfde doorstaan. Zelf
// nagelezen op een echte, publieke ontvangst (inntris.com/verify/65cc4da3-...): de
// beslissing is gedateerd 15:43:47, de verankering op de keten pas 15:52:25, negen
// minuten later -- de verankering bewijst dus "bestond uiterlijk om 15:52", niet
// "was de levende versie om 15:43".
//
// DIT LOST HET BOVENSTAANDE NIET VOLLEDIG OP. Het modelleert wat een uitgever ZOU
// kunnen publiceren (een append-only, hash-gekettend beleidslogboek, naar het patroon
// van Certificate Transparency / Sigstore se Rekor) en toetst of een controleur,
// gegeven zo'n logboek, de juiste van drie eerlijke uitkomsten geeft: LEVEND EN
// GEVERIFIEERD, NIET LEVEND OP DAT MOMENT, of (als het logboek zelf geen ondertekende
// tijdsbelofte draagt) ONVERIFIEERBAAR -- nooit stilzwijgend "geldig" voor iets dat
// alleen een geldige hash is. Dat onderscheid (zelfverklaard tegenover onafhankelijk
// narekenbaar) is hetzelfde onderscheid als in acceptance-binding.mjs.
//
// DE GEMETEN LES DIE DIT EXPLICIET TOETST (zelf nagelezen, niet overgenomen van een
// agent: CVE-2026-48816 / GHSA-xgjw-pm74-86q4, @sigstore/verify < 3.1.1, CVSS 6.5,
// CWE-345): de bibliotheek leidde een tijdstempel af uit tlogEntries[].integratedTime
// voor bundle-v0.2 "inclusion-proof-only"-items, terwijl dat specifieke pad die tijd
// NERGENS cryptografisch aan de inclusie-bewijs bindt -- een aanvaller met een
// onvertrouwde bundel kon zo de gebonden tijd zelf laten vervalsen. Dezelfde les hier:
// een hash-ketting die op zichzelf klopt is GEEN tijdsbewijs zonder een apart,
// ondertekend mechanisme dat die tijd ECHT bindt. Daarom wordt de aanwezigheid van
// een ondertekende tijdsbelofte HIER apart gecontroleerd, nooit aangenomen omdat de
// hash-ketting op zich klopt.
//
// EERLIJKE GRENS (drie onafhankelijke, zware denkrondes op 7 dec 2026, geen van
// drie extern -- zie REVIEW-BEFORE-PROPOSING.md punt 5, een eigen AI-tegenlezing
// heet nooit onafhankelijk): dit logboek-patroon dicht alleen de kant van het
// probleem die over het VASTLEGGEN gaat (geen terugdatering, geen stille rollback,
// geen gespleten geschiedenis voor twee verschillende lezers), MITS elke
// beleidsversie VOOR haar eigen ingangsdatum publiek wordt vastgelegd, niet erna
// (Inntris se eigen volgorde -- besluit, dan hash, dan verankering -- bewijst alleen
// "bestond ten laatste op het verankeringsmoment", nooit "was levend op het
// besluitmoment zelf"). De andere kant -- heeft de uitvoerende engine deze versie
// ook ECHT gebruikt, en klopten de ingevoerde gegevens -- lost dit logboek niet op;
// dat vereist een apart mechanisme (een eigen, onafhankelijke uitvoeringscontrole,
// of gewoon een hardwarematige attestatie) en blijft hier buiten scope. Een VDF
// (tijdslot-bewijs) werd in de ontwerpfase overwogen en bewust NIET opgenomen: hij
// bewijst alleen een minimum-verstreken-tijd sinds een bekend startpunt, nooit
// kalendertijd en nooit "was levend", en voegt dus niets toe aan wat een baken
// (publiek, onvoorspelbaar) plus een verankering (publiek, achteraf) al preciezer
// geven.

import { createHash } from 'node:crypto'

export const UITKOMST = Object.freeze({
  LEVEND_EN_GEVERIFIEERD: 'levend_en_geverifieerd',
  NIET_LEVEND_OP_DAT_MOMENT: 'niet_levend_op_dat_moment',
  NIET_GEVONDEN: 'niet_gevonden',
  KETEN_GEBROKEN: 'keten_gebroken',
  ONVERIFIEERBAAR_GEEN_TIJDSBELOFTE: 'onverifieerbaar_geen_tijdsbelofte',
})

function sha256hex(tekst) {
  return createHash('sha256').update(Buffer.from(tekst, 'utf8')).digest('hex')
}

/**
 * Het hash-kettingitem voor EEN beleidsversie: bindt de versie se eigen policy_hash,
 * haar geldigheidsvenster, EN het vorige item se hash, naar het CT/Rekor-patroon.
 * Geen tijdstempel-veld apart ondertekenen is precies de fout uit de aanleiding
 * hierboven: valid_from/valid_until horen IN de gekettende data, niet ernaast.
 */
export function berekenEntryHash(entry, vorigeEntryHash) {
  if (typeof entry?.policy_hash !== 'string' || !entry.policy_hash) {
    throw new Error('entry.policy_hash ontbreekt of is geen tekst')
  }
  if (typeof entry?.valid_from !== 'string' || !entry.valid_from) {
    throw new Error('entry.valid_from ontbreekt of is geen tekst')
  }
  const basis = JSON.stringify({
    prev: vorigeEntryHash ?? null,
    policy_hash: entry.policy_hash,
    valid_from: entry.valid_from,
    valid_until: entry.valid_until ?? null,
  })
  return sha256hex(basis)
}

/**
 * Loopt het hele logboek na: elk item se entry_hash moet kloppen met wat ERVOOR
 * stond. Een misvormd item (ontbrekende policy_hash/valid_from) gooit bij
 * berekenEntryHash NOOIT door naar de aanroeper als een onverwachte crash: dat zou
 * dezelfde fout zijn als in x402-offer-receipt.mjs vermeden wordt bij een onbekende
 * methode -- een kapotte invoer moet een BENOEMDE uitkomst geven, geen stacktrace.
 */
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
 * Controleert of `decision.policy_hash` de levende beleidsversie was op
 * `decision.issued_at`, gegeven een gepubliceerd beleidslogboek.
 *
 * EEN POLICY_HASH MAG MEER DAN EENMAAL IN HET LOGBOEK VOORKOMEN. Een beleidstekst
 * die later LEGITIEM wordt heractiveerd (teruggezet naar een eerder goedgekeurde
 * tekst) hasht naar dezelfde policy_hash in een NIEUW, later venster. Het eerste
 * item opzoeken met `.find()` (de vorige versie van deze functie) pakte dan altijd
 * het EERSTE, inmiddels gesloten venster, en keurde een besluit dat terecht in het
 * TWEEDE venster viel onterecht af als niet-levend. Dit is dus geen edge case maar
 * precies het legitieme scenario (heractivering) naast het aanvalsscenario
 * (replay van een oude hash NA afsluiting) -- vandaar: zoek over ALLE items met
 * deze policy_hash naar het venster dat issued_at werkelijk bevat.
 *
 * `log.anchor.signed_time_promise` is de ondertekende belofte van een DERDE (of
 * minstens: een apart, extern controleerbaar mechanisme) over de staat van het
 * logboek op een moment -- niet de uitgever se eigen `issued_at`-veld. Ontbreekt
 * die belofte, dan is de ketting op zichzelf geen tijdsbewijs (de CVE-2026-48816-
 * les, GHSA-xgjw-pm74-86q4: een inclusion-proof-only variant zonder ondertekende
 * tijdsbelofte liet de gebonden tijd zelf vervalsen), en geeft deze functie
 * ONVERIFIEERBAAR_GEEN_TIJDSBELOFTE in plaats van een gok.
 */
export function checkBeleidWasLevend(decision, log) {
  if (typeof decision?.policy_hash !== 'string' || typeof decision?.issued_at !== 'string') {
    throw new Error('decision.policy_hash en decision.issued_at zijn verplicht')
  }
  if (!ketenKlopt(log)) {
    return { uitkomst: UITKOMST.KETEN_GEBROKEN }
  }
  const kandidaten = log.entries.filter((e) => e.policy_hash === decision.policy_hash)
  if (kandidaten.length === 0) {
    return { uitkomst: UITKOMST.NIET_GEVONDEN }
  }
  const binnenVenster = (e) => decision.issued_at >= e.valid_from && (e.valid_until == null || decision.issued_at < e.valid_until)
  const entry = kandidaten.find(binnenVenster)
  if (!entry) {
    return { uitkomst: UITKOMST.NIET_LEVEND_OP_DAT_MOMENT, kandidaten }
  }
  if (!log.anchor?.signed_time_promise) {
    return { uitkomst: UITKOMST.ONVERIFIEERBAAR_GEEN_TIJDSBELOFTE, entry }
  }
  return { uitkomst: UITKOMST.LEVEND_EN_GEVERIFIEERD, entry }
}
