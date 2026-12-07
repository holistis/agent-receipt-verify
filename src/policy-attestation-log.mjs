// Een alleen-toevoegen, hash-gekettend logboek van elke attestatie die deze dienst ooit gaf, in
// precies dezelfde kettingvorm als policy-version-binding.mjs se eigen beleidslogboek. Wie dat
// patroon al vertrouwt, controleert dit logboek op dezelfde manier. Elk item kettingt aan het
// vorige, dus een item uit het verleden stilletjes aanpassen, verwijderen of omruilen is zichtbaar
// voor iedereen die een latere hash al had -- ook voor ons zelf.
import { createHash } from 'node:crypto'
import { jcs } from './canonical-request.mjs'

function sha256hex(tekst) {
  return createHash('sha256').update(Buffer.from(tekst, 'utf8')).digest('hex')
}

// jcs() (RFC 8785, hergebruikt uit canonical-request.mjs) sorteert ALLE veldnamen, ook genest --
// anders zou een decision/log met dezelfde inhoud maar een andere sleutelvolgorde (die rechtstreeks
// van de aanvrager komt) een andere hash geven, en de ketting onterecht "gebroken" lijken.
export function berekenLogEntryHash(entry, vorigeEntryHash) {
  return sha256hex(jcs({ prev: vorigeEntryHash ?? null, attestatie: entry.attestatie, uitgegevenOp: entry.uitgegevenOp }))
}

/** Geeft een NIEUW logboek-object terug (het oude blijft ongewijzigd), met het nieuwe item erbij. */
export function voegToe(log, attestatie, uitgegevenOp) {
  const entries = Array.isArray(log?.entries) ? log.entries : []
  const vorige = entries.length ? entries[entries.length - 1].entryHash : null
  const entryHash = berekenLogEntryHash({ attestatie, uitgegevenOp }, vorige)
  return { entries: [...entries, { attestatie, uitgegevenOp, entryHash }] }
}

/** Een misvormd item geeft false, nooit een gegooide fout: een kapot logboek is een benoemde uitkomst. */
export function logKlopt(log) {
  if (!Array.isArray(log?.entries)) return false
  let vorige = null
  for (const entry of log.entries) {
    let verwacht
    try {
      verwacht = berekenLogEntryHash(entry, vorige)
    } catch {
      return false
    }
    if (entry.entryHash !== verwacht) return false
    vorige = entry.entryHash
  }
  return true
}

export const LEEG_LOG = Object.freeze({ entries: [] })
