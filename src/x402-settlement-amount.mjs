// Het eigen-mond-gat: een gekoppelde afrekening (x402-link-onchain.mjs) bewijst
// dat de nonce van dit bonnetje verbruikt is, nooit hoeveel daarbij verplaatst
// werd. Een bonnetje van versie 2 draagt zelf geen bedrag -- zie de voorbeelden
// in examples/, die alleen resourceUrl, payer en een commitment-hash binden.
// Een verwachte waarde moet dus van BUITEN dit bonnetje komen (de 402-aanbieding
// die de betaling uitlokte, CONFORMANCE.md trede 0: `accepts[].maxAmountRequired`
// of gelijkwaardig) en wordt hier NOOIT aangenomen: ontbreekt ze, of is er geen
// eenduidige Transfer-log te vinden, dan is het antwoord 'not_measured', nooit
// een gok op het eerste logboek dat toevallig langskwam.
//
// Credit: babyblueviper1, AP2#424 (2026-12-24, comment 8037333862). Zijn
// exhibit3_settled_receipt.json splitst een bewering (expected_amount, van de
// verwerker) van een keten-waarneming (observed_amount, uit de Transfer-logs
// van de afrekening zelf) en stelt voor dat de bron van het bedrag verplicht
// naast het bedrag moet staan. Dit bestand past exact die scheiding toe op
// x402: leesAfrekeningBedrag leest alleen wat de keten zegt, vergelijkMetVerwacht
// vergelijkt dat apart met wat een andere bron beweerde. Noch bewijst op
// zichzelf dat het JUISTE bedrag betaald is als de twee bronnen toevallig
// hetzelfde zeggen; zie test/settlement-amount.mjs voor de constructieve proef.
//
// GEEN SLEUTEL. Dezelfde publieke RPC als x402-link-onchain.mjs;
// eth_getTransactionReceipt is een gewone, sleutelloze aanroep.

import { leesGeheelGetal } from './invoer-lezen.mjs'
import { AUTHORIZATION_USED_TOPIC } from './x402-link-onchain.mjs'

// keccak256("Transfer(address,address,uint256)")
export const TRANSFER_TOPIC =
  '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef'

function adresUitTopic(topic) {
  return '0x' + String(topic).slice(-40).toLowerCase()
}

/**
 * Een transactie kan meer autorisaties van dezelfde betaler dragen (een facilitator die bundelt). Dan zeggen payer en
 * payTo niet welke overdracht bij DIT bonnetje hoort, alleen de nonce zegt dat. FiatTokenV2 meldt eerst
 * AuthorizationUsed en direct daarna de Transfer van diezelfde autorisatie.
 * Geeft { kandidaten } met die ene overdracht, {} als er niets te kiezen valt, of { reden }.
 */
function overdrachtVanAutorisatie(logs, isOverdracht, payer, nonce) {
  const gebruikt = logs.filter(l => String(l.topics[0]).toLowerCase() === AUTHORIZATION_USED_TOPIC
    && adresUitTopic(l.topics[1]) === String(payer).toLowerCase())
  if (nonce === undefined) {
    return gebruikt.length > 1 ? { reden: 'this transaction uses several authorizations of this payer; pass the nonce to say which one is meant' } : {}
  }
  const eigen = gebruikt.find(l => String(l.topics[2]).toLowerCase() === String(nonce).toLowerCase())
  if (!eigen) return { reden: 'this transaction does not use that nonce for this payer' }
  const volgende = logs[logs.indexOf(eigen) + 1]
  return { kandidaten: volgende && isOverdracht(volgende) ? [volgende] : [] }
}

/**
 * Leest de ERC-20 Transfer-logs van EXACT de afrekening die linkBonnetje al
 * vond (dezelfde transactiehash), en geeft het verplaatste bedrag terug in
 * atomic units (dezelfde eenheid als de keten zelf gebruikt, geen decimalen-
 * omrekening: die hoort bij de aanroeper, die het asset se decimals kent).
 *
 * WAAROM 'not_measured' EN NOOIT EEN GOK. Precies een Transfer-log die van
 * `payer` naar `payTo` loopt voor dit asset is nodig om zonder twijfel te
 * zeggen welk bedrag bij DEZE betaling hoort, dus payer en payTo zijn allebei
 * verplicht: ook een enkele Transfer-log kan naar een ander gegaan zijn. Nul
 * treffers, meer dan een treffer, of een knooppunt dat de transactie niet
 * (meer) kent: dat is 'not_measured' met een reden, nooit een bedrag dat
 * toevallig het eerste logboek was.
 */
export async function leesAfrekeningBedrag(rpc, { tx, asset, payer, payTo, nonce }) {
  if (!tx) return { status: 'not_measured', reden: 'no transaction hash given' }
  if (!payer || !payTo) return { status: 'not_measured', reden: 'payer and payTo are both needed to say which Transfer log belongs to this payment' }
  const ontvangst = await rpc('eth_getTransactionReceipt', [tx])
  if (!ontvangst) return { status: 'not_measured', reden: `transaction ${tx} not found by this node` }

  const logs = (Array.isArray(ontvangst.logs) ? ontvangst.logs : []).filter(l =>
    l && Array.isArray(l.topics) && String(l.address).toLowerCase() === String(asset).toLowerCase()
  )
  const isOverdracht = (l) => l.topics.length === 3 && String(l.topics[0]).toLowerCase() === TRANSFER_TOPIC
  let kandidaten = logs.filter(isOverdracht)
  if (kandidaten.length === 0) {
    return { status: 'not_measured', reden: `no Transfer log for asset ${asset} in transaction ${tx}` }
  }
  const gekozen = overdrachtVanAutorisatie(logs, isOverdracht, payer, nonce)
  if (gekozen.reden) return { status: 'not_measured', reden: gekozen.reden }
  kandidaten = (gekozen.kandidaten ?? kandidaten).filter(l => adresUitTopic(l.topics[1]) === String(payer).toLowerCase()
    && adresUitTopic(l.topics[2]) === String(payTo).toLowerCase())

  if (kandidaten.length !== 1) {
    return {
      status: 'not_measured',
      reden: kandidaten.length === 0
        ? 'no Transfer log matches the given payer/payTo for that asset in that transaction'
        : `${kandidaten.length} Transfer logs match the same payer and payTo, so no single amount belongs to this payment`,
    }
  }
  const data = String(kandidaten[0].data)
  if (!/^0x[0-9a-fA-F]{64}$/.test(data)) return { status: 'not_measured', reden: 'the Transfer log does not carry one 32 byte amount' }
  return {
    status: 'observed',
    waarde: BigInt(data).toString(),
    tx,
    logIndex: kandidaten[0].logIndex ?? null,
  }
}

/**
 * Vergelijkt een verwachte waarde (atomic units, string of bigint, afkomstig
 * van een andere bron dan het bonnetje zelf) met wat leesAfrekeningBedrag
 * waarnam. `not_measured` wordt doorgegeven zoals hij binnenkwam: dit telt
 * nooit als een mismatch, want er is dan niets gemeten om mee te vergelijken.
 */
export function vergelijkMetVerwacht(waarneming, verwachteWaarde) {
  if (waarneming.status !== 'observed') return { status: waarneming.status, reden: waarneming.reden }
  if (verwachteWaarde == null) return { status: 'not_measured', reden: 'no expected amount given to compare against' }
  const verwacht = leesGeheelGetal(verwachteWaarde)
  if (verwacht === null) {
    const wat = typeof verwachteWaarde === 'string' ? JSON.stringify(verwachteWaarde.slice(0, 40)) : typeof verwachteWaarde
    return { status: 'not_measured', reden: `the expected amount is not a whole number of atomic units: ${wat}` }
  }
  const waargenomen = leesGeheelGetal(waarneming.waarde)
  if (waargenomen === null) return { status: 'not_measured', reden: 'the observed amount is not a whole number of atomic units' }
  return {
    status: verwacht === waargenomen ? 'match' : 'mismatch',
    verwacht: verwacht.toString(),
    waargenomen: waargenomen.toString(),
  }
}
