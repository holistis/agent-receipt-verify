// Ondertekent een volledig attestatie-antwoord met Ed25519, zodat een DERDE (niet alleen de
// oorspronkelijke aanvrager) kan nagaan dat precies DEZE bytes echt van onze sleutel komen, niet
// achteraf aangepast -- met INCLUSIEF het tijdstip en de positie in de keting, niet alleen het
// verdict zelf. Een eerdere versie ondertekende alleen de kale attesteer()-uitkomst, waardoor
// uitgegevenOp en logEntryHash los van de handtekening stonden: een geldig ondertekend antwoord
// kon dan met een ander tijdstip of een andere kettingpositie worden herserveerd en nog steeds
// goedgekeurd worden. Dit beschermt tegen een aanvrager die het antwoord na ontvangst wijzigt; het
// beschermt NIET tegen een server die zelf eerlijk oogt maar liegt -- daarvoor is het publieke
// logboek in policy-attestation-log.mjs. Puur: geen netwerk, geen klok, geen sleutelgeneratie.
import { sign, verify, createPrivateKey, createPublicKey } from 'node:crypto'
import { jcs } from './canonical-request.mjs'

/** attestatie is het volledige antwoord-object (attesteer()s velden PLUS uitgegevenOp en
 * logEntryHash); jcs() (RFC 8785, al elders in deze repo gebruikt en getest) sorteert ALLE
 * veldnamen, ook genest, zodat ondertekenen en controleren altijd over dezelfde bytes gaan,
 * ongeacht in welke volgorde decision/log oorspronkelijk zijn opgebouwd. Onbekende extra velden
 * worden genegeerd, zodat dit ook werkt als handtekeningKlopt op het ontvangen antwoord zelf
 * wordt aangeroepen (dat bevat ook het veld `handtekening`, wat hier bewust niet meetelt). */
export function canoniekeBytes(attestatie) {
  const { price, betalingVereist, verdict, decision, log, uitgegevenOp, logEntryHash } = attestatie
  return Buffer.from(jcs({ price, betalingVereist, verdict, decision, log, uitgegevenOp, logEntryHash }), 'utf8')
}

export function onderteken(attestatie, privateKeyPem) {
  const sleutel = createPrivateKey(privateKeyPem)
  return sign(null, canoniekeBytes(attestatie), sleutel).toString('base64')
}

export function handtekeningKlopt(attestatie, signatureBase64, publicKeyPem) {
  try {
    const sleutel = createPublicKey(publicKeyPem)
    return verify(null, canoniekeBytes(attestatie), sleutel, Buffer.from(signatureBase64, 'base64'))
  } catch {
    return false
  }
}
