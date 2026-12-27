// Wat een verifieerder van buiten binnenkrijgt en moet kunnen LEZEN voor hij erover oordeelt.
//
// Een regel: wat niet te lezen is, wordt nooit nul, nooit "nog niet verlopen" en nooit "niet eerder
// gezien". Dat was wel zo. Een eis zonder bedrag telde als 0, een tijdstip in tekstvorm zette het
// geldigheidsvenster uit, en verbruikte nonces in een Set of Map telden als geen. Alle drie konden VALID geven.

const UINT256 = 1n << 256n

/** Een uint256 (cijfers, bigint of veilig geheel getal) als bigint, anders null. */
export function leesGeheelGetal(x) {
  let n = null
  if (typeof x === 'bigint') n = x
  else if (typeof x === 'number' && Number.isSafeInteger(x)) n = BigInt(x)
  // 78 cijfers is de grootste uint256. Zonder die grens houdt een rij van miljoenen cijfers het proces tientallen seconden vast.
  else if (typeof x === 'string' && x.length <= 78 && /^\d+$/.test(x)) n = BigInt(x)
  return n !== null && n >= 0n && n < UINT256 ? n : null
}

/** Het tijdstip van beoordeling in unix seconden. Niet opgegeven: nu. Opgegeven maar geen tijd: null. */
export function leesTijdstip(x) {
  if (x === undefined || x === null) return Math.floor(Date.now() / 1000)
  if (typeof x === 'number') return Number.isFinite(x) && x >= 0 ? x : null
  return typeof x === 'string' && /^\d+$/.test(x) ? Number(x) : null
}

/** Een adres van 20 bytes in kleine letters, anders null. */
export function leesAdres(x) {
  return typeof x === 'string' && /^0x[0-9a-f]{40}$/i.test(x) ? x.toLowerCase() : null
}

/** Een nonce van EIP-3009: 32 bytes in hex, met of zonder 0x. */
export const isNonce = (x) => typeof x === 'string' && /^(0x)?[0-9a-f]{64}$/i.test(x)
const kaal = (nonce) => String(nonce).toLowerCase().replace(/^0x/, '')
const isRij = (x) => Array.isArray(x) || x instanceof Set
const isWoordenboek = (x) => x instanceof Map || Object.getPrototypeOf(x) === Object.prototype || Object.getPrototypeOf(x) === null

/**
 * Is deze nonce al verbruikt door DEZE betaler? true, false, of null als de opgegeven bron niet te
 * lezen is. Een lijst of Set hoort bij hem; een object of Map heeft het adres van de betaler als sleutel.
 */
export function isVerbruikt(bron, betaler, nonce) {
  if (bron === undefined || bron === null) return false
  let rijen
  if (isRij(bron)) rijen = [bron]
  else if (typeof bron === 'object' && isWoordenboek(bron)) {
    const paren = bron instanceof Map ? [...bron] : Object.entries(bron)
    // Een sleutel die geen adres is ({nonce: true}, of "eip155:8453:0x..") is een vorm die wij niet lezen, geen lege lijst.
    if (!paren.every(([adres]) => leesAdres(adres) !== null)) return null
    rijen = paren.filter(([adres]) => String(adres).toLowerCase() === String(betaler).toLowerCase()).map(([, rij]) => rij ?? [])
  } else return null
  if (!rijen.every(isRij)) return null
  const alle = rijen.flatMap((rij) => [...rij])
  if (!alle.every(isNonce)) return null
  return alle.some((n) => kaal(n) === kaal(nonce))
}
