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

// keccak256("Transfer(address,address,uint256)")
export const TRANSFER_TOPIC =
  '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef'

function adresUitTopic(topic) {
  return '0x' + String(topic).slice(-40).toLowerCase()
}

/**
 * Leest de ERC-20 Transfer-logs van EXACT de afrekening die linkBonnetje al
 * vond (dezelfde transactiehash), en geeft het verplaatste bedrag terug in
 * atomic units (dezelfde eenheid als de keten zelf gebruikt, geen decimalen-
 * omrekening: die hoort bij de aanroeper, die het asset se decimals kent).
 *
 * WAAROM 'not_measured' EN NOOIT EEN GOK. Precies een Transfer-log die van
 * `payer` naar `payTo` loopt voor dit asset is nodig om zonder twijfel te
 * zeggen welk bedrag bij DEZE betaling hoort. Nul treffers, meer dan een
 * treffer zonder payTo om tussen te kiezen, of een knooppunt dat de
 * transactie niet (meer) kent: dat is 'not_measured' met een reden, nooit
 * een bedrag dat toevallig het eerste logboek was.
 */
export async function leesAfrekeningBedrag(rpc, { tx, asset, payer, payTo }) {
  if (!tx) return { status: 'not_measured', reden: 'no transaction hash given' }
  const ontvangst = await rpc('eth_getTransactionReceipt', [tx])
  if (!ontvangst) return { status: 'not_measured', reden: `transaction ${tx} not found by this node` }

  let kandidaten = (ontvangst.logs ?? []).filter(l =>
    String(l.address).toLowerCase() === String(asset).toLowerCase() &&
    Array.isArray(l.topics) && l.topics.length === 3 &&
    String(l.topics[0]).toLowerCase() === TRANSFER_TOPIC
  )
  if (kandidaten.length === 0) {
    return { status: 'not_measured', reden: `no Transfer log for asset ${asset} in transaction ${tx}` }
  }
  if (payer) kandidaten = kandidaten.filter(l => adresUitTopic(l.topics[1]) === String(payer).toLowerCase())
  if (payTo) kandidaten = kandidaten.filter(l => adresUitTopic(l.topics[2]) === String(payTo).toLowerCase())

  if (kandidaten.length !== 1) {
    return {
      status: 'not_measured',
      reden: kandidaten.length === 0
        ? 'no Transfer log matches the given payer/payTo for that asset in that transaction'
        : `${kandidaten.length} Transfer logs match; pass payTo to pick exactly one`,
    }
  }
  return {
    status: 'observed',
    waarde: BigInt(kandidaten[0].data).toString(),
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
  const verwacht = BigInt(verwachteWaarde)
  const waargenomen = BigInt(waarneming.waarde)
  return {
    status: verwacht === waargenomen ? 'match' : 'mismatch',
    verwacht: verwacht.toString(),
    waargenomen: waargenomen.toString(),
  }
}
