// Test voor research/vet402-receipts-2026-12-01: de lezing van de openbare vet402-ontvangsten van een dag.
//
// De positieve controle staat eerst: de ongeschonden synthetische dag moet op alle vijf controles en op de
// dagwortel groen geven, anders bewijst een rij afkeuringen alleen dat het script nee zegt. Daarna de proef op de
// tester zelf (selftest.mjs, 45 proeven), de ketencontrole met een nagebootste RPC (geen netwerk), en tot slot
// de samenhang tussen de README en het opgeslagen resultaat, met geplante fouten in beide.
//
// Het script zelf, ook het deel dat het netwerk gebruikt, staat in research/. Dit bestand raakt het netwerk niet aan.

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { analyse, chainChecks, jcs, paymentMatches, syntheticDay, dayRoot, sha256hex } from '../research/vet402-receipts-2026-12-01/reproduce.mjs'
import { selftest } from '../research/vet402-receipts-2026-12-01/selftest.mjs'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const MAP = path.join(HERE, '..', 'research', 'vet402-receipts-2026-12-01')
let goed = 0
let fout = 0
function t(naam, voorwaarde, detail) {
  if (voorwaarde) { goed++; console.log('  groen  ' + naam) } else { fout++; console.log('  ROOD   ' + naam + (detail ? '  (' + detail + ')' : '')) }
}
const gooit = (f) => { try { f(); return false } catch { return true } }

// 1. positieve controle op de ongeschonden synthetische dag
const dag = syntheticDay()
const s = analyse(dag.inputs)
t('synthetische dag: drie ontvangsten, alle drie slagen voor alle vijf controles', s.receipts.total === 3 && s.receipts.allFive === 3)
t('synthetische dag: de dagwortel klopt, de vorige dag bestaat en de volgende dag noemt hem', s.root.matches && s.root.previousDayExists && s.root.nextDayNamesThisRoot)
t('jcs: sleutels op volgorde en geen witruimte', jcs({ b: 1, a: [null, 'x'] }) === '{"a":[null,"x"],"b":1}')
t('jcs: een getal dat niet eindig is geeft een fout', gooit(() => jcs({ a: Infinity })))
t('dayRoot: prevRoot telt als tekst (zo klopt de echte dag) en niet als hex-bytes', dayRoot('00ff', Buffer.from('x')) !== sha256hex(Buffer.concat([Buffer.from('00ff', 'hex'), Buffer.from('\n'), Buffer.from('x')])))

// 2. de proef op de tester
const proef = selftest()
t('selftest: de basis is groen', proef.baselineGreen)
t('selftest: 45 proeven (41 geplante fouten en 4 controles) en geen enkele ontsnapt', proef.proofs === 45 && proef.faults === 41 && proef.controls === 4 && proef.escaped === 0, `${proef.proofs} proeven, ${proef.faults} fouten, ${proef.controls} controles, ${proef.escaped} ontsnapt`)

// 3. de ketencontrole met een nagebootste RPC
const wortel = dag.inputs.anchors.find((x) => x.day === dag.inputs.day).rootHash
const ANKER_TX = '0x' + 'f'.repeat(64)
const rpcVan = (wijzig, anker = {}) => async (url, methode, params) => {
  if (methode === 'eth_getTransactionByHash') return { result: { input: '0x' + Buffer.from('vet402 root ' + (anker.wortel ?? wortel)).toString('hex'), blockNumber: '0x10', from: '0x' + '12'.repeat(20), to: '0x' + '34'.repeat(20) } }
  if (methode === 'eth_getBlockByNumber') return { result: { timestamp: '0x6a1e3d2b' } }
  if (methode === 'eth_getTransactionReceipt' && params[0] === ANKER_TX) return { result: { status: anker.status ?? '0x1' } }
  const lijn = dag.inputs.lines.find((l) => l.receipt.tx_ref && l.receipt.tx_ref.value === params[0])
  return wijzig(lijn, dag.txFor(lijn.receipt))
}
const draai = async (wijzig, anker) => (await chainChecks(dag.inputs, analyse(dag.inputs), rpcVan(wijzig, anker), 0)).chain
const goed2 = (l, tx) => ({ result: tx })
const goedeKeten = await draai(goed2)
t('keten: twee betalingen bevestigd, geen afwijking', goedeKeten.confirmed === 2 && goedeKeten.payerMatches === 2 && goedeKeten.divergent.length === 0)
t('keten: het anker slaagt, draagt de wortel en de afzender wordt vastgelegd', goedeKeten.anchor.succeeded && goedeKeten.anchor.rootInTransactionInput && goedeKeten.anchor.from === '0x' + '12'.repeat(20))
t('keten: de weigering telt niet mee als betaling', goedeKeten.settled === 2 && goedeKeten.evmWithTx === 2)
const eenFout = await draai((l, tx) => ({ result: l.receipt.purchase_id === 'synthetic-2' ? { ...tx, logs: [{ ...tx.logs[0], data: '0x' + '00'.repeat(31) + '01' }] } : tx }))
t('keten: een ander bedrag op de keten geeft precies een afwijking', eenFout.confirmed === 1 && eenFout.divergent.length === 1 && eenFout.divergent[0].purchase_id === 'synthetic-2')
const rpcFout = await draai(() => ({ error: 'limit' }))
t('keten: een RPC-fout telt als afwijking en niet als bevestiging', rpcFout.confirmed === 0 && rpcFout.divergent.length === 2)
const ankerMislukt = await draai(goed2, { status: '0x0' })
t('keten: een anker in een mislukte transactie telt niet als gelukt', ankerMislukt.anchor.rootInTransactionInput && !ankerMislukt.anchor.succeeded)
const ankerZonderWortel = await draai(goed2, { wortel: 'iets anders' })
t('keten: een anker zonder de wortel in de invoer wordt gemeld', ankerZonderWortel.anchor.found && !ankerZonderWortel.anchor.rootInTransactionInput)
t('paymentMatches: een ontbrekende transactie is nooit een bevestiging', !paymentMatches(dag.inputs.lines[0], undefined).ok)

// 4. README en resultaat horen bij elkaar. De controle zelf krijgt geplante fouten, anders zegt een groene uitslag niets.
const resultaat = JSON.parse(fs.readFileSync(path.join(MAP, 'result-2026-12-01.json'), 'utf8'))
const readme = fs.readFileSync(path.join(MAP, 'README.md'), 'utf8').replace(/\r\n/g, '\n')
const etiket = (netwerk) => (netwerk.startsWith('solana:') ? 'Solana' : netwerk.startsWith('stellar:') ? 'Stellar' : netwerk.startsWith('xrpl:') ? 'XRPL' : netwerk)
function leesmeProblemen(tekst, r) {
  const p = []
  const moet = (zin) => { if (!tekst.includes(zin)) p.push('README mist: ' + zin) }
  moet(`${r.receipts.total} receipts for ${r.receipts.purchases} purchases (${r.receipts.superseding} purchases have a second receipt that supersedes the first)`)
  moet(`${r.receipts.allFive} of ${r.receipts.total} on all five`)
  const gelijk = ['structure', 'sha', 'signature', 'terms', 'inDayFile'].every((k) => r.receipts[k] === r.receipts.total)
  if (gelijk) moet(`${r.receipts.total} of ${r.receipts.total} on each check`); else if (tekst.includes('on each check')) p.push('README zegt "on each check" terwijl niet elke controle overal slaagt')
  if (r.receipts.keyIds.length === 1) { moet(`All ${r.receipts.total} receipts are signed with one key (kid ${r.receipts.keyIds[0]})`) } else p.push('resultaat: meer dan een sleutel terwijl de README een sleutel noemt')
  moet(`${r.chain.confirmed} of ${r.chain.evmWithTx} confirmed; payer matches in ${r.chain.payerMatches} of ${r.chain.evmWithTx}`)
  moet(`${Object.values(r.chain.notChecked).reduce((a, b) => a + b, 0)} settled receipts on other networks`)
  for (const [net, n] of Object.entries(r.chain.notChecked)) moet(`${etiket(net)} ${n}`)
  for (const [naam, n] of Object.entries(r.outcomes)) moet(`${n} ${naam}`)
  moet(`delivery filled on ${r.restOnTheirWord.withDeliveryObservation} receipts, response hash on ${r.restOnTheirWord.withResponseHash}`)
  for (const i of r.inputs.filter((x) => x.name !== 'anchors.json')) { moet(i.sha256); moet(String(i.bytes)) }
  const ankerOk = r.chain.anchor.succeeded && r.chain.anchor.rootInTransactionInput
  if (ankerOk) { moet('successful transaction on Base'); moet('block time ' + r.chain.anchor.blockTime.replace('.000Z', 'Z')); moet('sent from ' + r.chain.anchor.from + (r.chain.anchor.to === r.chain.anchor.from ? ' to the same address' : ' to ' + r.chain.anchor.to)) } else if (tekst.includes('successful transaction on Base')) p.push('README zegt dat het anker slaagt, het resultaat niet')
  const wortelOk = r.root.matches && r.root.previousDayExists && r.root.nextDayNamesThisRoot
  if (wortelOk) moet('yes on all three'); else if (tekst.includes('yes on all three')) p.push('README zegt "yes on all three" terwijl een van de drie niet klopt')
  if (r.receipts.allFive !== r.receipts.total || !r.root.matches) p.push('resultaat: niet alles groen terwijl de README dat zegt')
  if (r.chain.confirmed + r.chain.divergent.length !== r.chain.evmWithTx) p.push('resultaat: bevestigd plus afwijkend is niet gelijk aan het aantal betalingen met transactie')
  if (Object.values(r.outcomes).reduce((a, b) => a + b, 0) !== r.receipts.total) p.push('resultaat: de uitkomsten tellen niet op tot het aantal ontvangsten')
  if (r.dayFile.duplicateReceiptLines !== 0) p.push('resultaat: dubbele ontvangstregels in het dagbestand')
  return p
}
const nu = leesmeProblemen(readme, resultaat)
t('README en resultaat: geen enkel verschil', nu.length === 0, nu.join(' | '))
t('README: de regel Cite as staat erin met mapnaam en datum', /^Cite as: github\.com\/holistis\/agent-receipt-verify, research\/vet402-receipts-2026-12-01, 3 December 2026\.$/m.test(readme))
t('README: er staat geen belofte over een gepubliceerd beeld of andere bron die niet in de documentatie stond', !/published image/i.test(readme))
t('README en resultaat: geen verkopersnaam, geen host en geen resource_key', !/resource_key|seller\d|\.(com|dev|io|ai|xyz|app)\//i.test(JSON.stringify(resultaat)))
const kl = (f) => { const c = JSON.parse(JSON.stringify(resultaat)); f(c); return c }
const geplant = [
  ['README: 47 wordt 46', readme.replace('47 of 47 confirmed', '46 of 47 confirmed'), resultaat],
  ['README: een sha256 gewijzigd', readme.replace(resultaat.inputs[0].sha256, '0'.repeat(64)), resultaat],
  ['README: een uitkomst weggehaald', readme.replace('64 price_mismatch, ', ''), resultaat],
  ['README: Solana 12 wordt 11', readme.replace('Solana 12', 'Solana 11'), resultaat],
  ['README: "yes on all three" wordt "no on all three"', readme.replace('yes on all three', 'no on all three'), resultaat],
  ['README: de sleutel-id gewijzigd', readme.replace(resultaat.receipts.keyIds[0], 'ffffffffffffffff'), resultaat],
  ['README: 5 vervangende ontvangsten wordt 4', readme.replace('5 purchases have a second receipt', '4 purchases have a second receipt'), resultaat],
  ['README: het adres van de afzender van het anker gewijzigd', readme.replace('0xd9dee7e9382a73b365845cc8a989df26b2386354', '0x' + '1'.repeat(40)), resultaat],
  ['README: leeggemaakt', '', resultaat],
  ['resultaat: een betaling minder bevestigd', readme, kl((c) => { c.chain.confirmed -= 1 })],
  ['resultaat: een ontvangst die niet slaagt', readme, kl((c) => { c.receipts.allFive -= 1 })],
  ['resultaat: een handtekening die niet slaagt', readme, kl((c) => { c.receipts.signature -= 1 })],
  ['resultaat: de wortel klopt niet', readme, kl((c) => { c.root.matches = false })],
  ['resultaat: de vorige dag ontbreekt', readme, kl((c) => { c.root.previousDayExists = false })],
  ['resultaat: de volgende dag noemt de wortel niet', readme, kl((c) => { c.root.nextDayNamesThisRoot = false })],
  ['resultaat: het anker is niet gelukt', readme, kl((c) => { c.chain.anchor.succeeded = false })],
  ['resultaat: de wortel staat niet in het anker', readme, kl((c) => { c.chain.anchor.rootInTransactionInput = false })],
  ['resultaat: het antwoord-hash-aantal is 80', readme, kl((c) => { c.restOnTheirWord.withResponseHash = 80 })],
  ['resultaat: vier vervangende ontvangsten', readme, kl((c) => { c.receipts.superseding = 4 })],
  ['resultaat: een tweede sleutel', readme, kl((c) => { c.receipts.keyIds.push('aaaaaaaaaaaaaaaa') })],
  ['resultaat: een dubbele regel in het dagbestand', readme, kl((c) => { c.dayFile.duplicateReceiptLines = 1 })],
]
for (const [naam, tekst, r] of geplant) t('geplante fout gevangen: ' + naam, leesmeProblemen(tekst, r).length > 0)

console.log(`\n${goed} groen, ${fout} rood`)
process.exit(fout ? 1 : 0)
