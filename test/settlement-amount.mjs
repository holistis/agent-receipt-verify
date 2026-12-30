// Test voor het eigen-mond-gat (credit: babyblueviper1, AP2#424): een
// gekoppelde afrekening bewijst dat er betaald is, nooit hoeveel.
//
// De RPC wordt hier nagemaakt, om precies de gevallen te raken die het
// gevaarlijkst zijn als ze fout gaan: nul Transfer-logs, meer dan een
// Transfer-log zonder manier om te kiezen, en een bedrag dat toevallig
// overeenkomt met de mandaat-/aanbiedingskant terwijl de keten iets anders
// zegt.

import { leesAfrekeningBedrag, vergelijkMetVerwacht, TRANSFER_TOPIC } from '../src/x402-settlement-amount.mjs'
import { AUTHORIZATION_USED_TOPIC } from '../src/x402-link-onchain.mjs'

let goed = 0, fout = 0
const toets = (naam, ok, extra = '') => {
  if (ok) { goed++; console.log('  pass  ' + naam) }
  else { fout++; console.log('  FAIL  ' + naam + (extra ? '  <- ' + extra : '')) }
}

const ASSET = '0x036CbD53842c5426634e7929541eC2318f3dCF7e'
const PAYER = '0x87f344b6Ec48A936373d774D3De8649DEEB66Ee1'
const PAYTO = '0x1111111111111111111111111111111111111111'
const TX = '0x' + 'aa'.repeat(32)

const adresAlsTopic = (a) => '0x' + a.slice(2).toLowerCase().padStart(64, '0')
const waardeAlsData = (n) => '0x' + BigInt(n).toString(16).padStart(64, '0')

function nepRpc({ logs = null } = {}) {
  return async (method, params) => {
    if (method !== 'eth_getTransactionReceipt') throw new Error('onverwachte methode ' + method)
    if (logs === null) return null
    return { logs }
  }
}

function transferLog({ asset = ASSET, from = PAYER, to = PAYTO, waarde = 1_000_000n, logIndex = 0 } = {}) {
  return {
    address: asset,
    topics: [TRANSFER_TOPIC, adresAlsTopic(from), adresAlsTopic(to)],
    data: waardeAlsData(waarde),
    logIndex,
  }
}

console.log('reading the settlement amount from the chain')
{
  const r = await leesAfrekeningBedrag(nepRpc({ logs: [transferLog()] }), { tx: TX, asset: ASSET, payer: PAYER, payTo: PAYTO })
  toets('exactly one matching Transfer log is observed', r.status === 'observed' && r.waarde === '1000000')
}
{
  const r = await leesAfrekeningBedrag(nepRpc({ logs: null }), { tx: TX, asset: ASSET, payer: PAYER, payTo: PAYTO })
  toets('a transaction the node does not know is not_measured, never zero', r.status === 'not_measured' && /not found/.test(r.reden))
}
{
  const r = await leesAfrekeningBedrag(nepRpc({ logs: [transferLog({ asset: '0x' + '99'.repeat(20) })] }), { tx: TX, asset: ASSET, payer: PAYER, payTo: PAYTO })
  toets('a Transfer log for a different asset does not count', r.status === 'not_measured' && /no Transfer log for asset/.test(r.reden))
}
{
  // One log is not enough on its own: without payer or payTo it could be money that went to someone else.
  const vreemd = nepRpc({ logs: [transferLog({ to: '0x' + '22'.repeat(20) })] })
  const zonderPayTo = await leesAfrekeningBedrag(vreemd, { tx: TX, asset: ASSET, payer: PAYER })
  toets('without a payTo a single Transfer log is not_measured, it may have gone to anyone', zonderPayTo.status === 'not_measured', JSON.stringify(zonderPayTo))
  const zonderPayer = await leesAfrekeningBedrag(nepRpc({ logs: [transferLog({ from: '0x' + '33'.repeat(20) })] }), { tx: TX, asset: ASSET, payTo: PAYTO })
  toets('without a payer it is not_measured too', zonderPayer.status === 'not_measured', JSON.stringify(zonderPayer))
  const twee = await leesAfrekeningBedrag(nepRpc({ logs: [transferLog(), transferLog({ waarde: 2n, logIndex: 1 })] }), { tx: TX, asset: ASSET, payer: PAYER, payTo: PAYTO })
  toets('two Transfer logs for the same payer and payTo is not_measured, not a guess', twee.status === 'not_measured' && /2 Transfer logs/.test(twee.reden), JSON.stringify(twee))
}
{
  for (const data of ['0x', '0x01', undefined, '0x' + '00'.repeat(64)]) {
    let r
    try { r = await leesAfrekeningBedrag(nepRpc({ logs: [{ ...transferLog(), data }] }), { tx: TX, asset: ASSET, payer: PAYER, payTo: PAYTO }) }
    catch (e) { r = { status: 'threw ' + e.constructor.name } }
    toets('a Transfer log with data ' + String(data).slice(0, 12) + ' (length ' + String(data).length + ') is not_measured, never a number or a crash', r.status === 'not_measured', JSON.stringify(r))
  }
}
{
  const r = await leesAfrekeningBedrag(nepRpc({ logs: [transferLog({ to: PAYTO }), transferLog({ to: '0x' + '22'.repeat(20), logIndex: 1 })] }), { tx: TX, asset: ASSET, payer: PAYER, payTo: PAYTO })
  toets('payTo picks exactly one candidate out of several', r.status === 'observed' && r.waarde === '1000000')
}

console.log('several authorizations of one payer in one transaction')
{
  const NONCE_A = '0x' + '0a'.repeat(32), NONCE_B = '0x' + '0b'.repeat(32)
  const gebruikt = (nonce) => ({ address: ASSET, topics: [AUTHORIZATION_USED_TOPIC, adresAlsTopic(PAYER), nonce], data: '0x' })
  const rpc = nepRpc({ logs: [gebruikt(NONCE_A), transferLog({ waarde: 100n }), gebruikt(NONCE_B), transferLog({ waarde: 100n, to: '0x' + '22'.repeat(20), logIndex: 1 })] })
  const vraag = { tx: TX, asset: ASSET, payer: PAYER, payTo: PAYTO }
  const zonder = await leesAfrekeningBedrag(rpc, vraag)
  toets('without the nonce it is not_measured: payer and payTo do not say which authorization', zonder.status === 'not_measured' && /pass the nonce/.test(zonder.reden), JSON.stringify(zonder))
  const a = await leesAfrekeningBedrag(rpc, { ...vraag, nonce: NONCE_A })
  toets('the authorization that paid the seller is observed', a.status === 'observed' && a.waarde === '100', JSON.stringify(a))
  const b = await leesAfrekeningBedrag(rpc, { ...vraag, nonce: NONCE_B })
  toets('the authorization that paid someone else is never a match for the seller', b.status === 'not_measured', JSON.stringify(b))
  const c = await leesAfrekeningBedrag(rpc, { ...vraag, nonce: '0x' + '0c'.repeat(32) })
  toets('a nonce this transaction does not use is not_measured', c.status === 'not_measured' && /does not use that nonce/.test(c.reden), JSON.stringify(c))
  // Same payer, same payee, same amount, twice in one transaction: only the nonce says which is which.
  const gelijk = nepRpc({ logs: [gebruikt(NONCE_A), transferLog({ waarde: 700n, logIndex: 1 }), gebruikt(NONCE_B), transferLog({ waarde: 700n, logIndex: 3 })] })
  const g0 = await leesAfrekeningBedrag(gelijk, vraag)
  const gA = await leesAfrekeningBedrag(gelijk, { ...vraag, nonce: NONCE_A })
  const gB = await leesAfrekeningBedrag(gelijk, { ...vraag, nonce: NONCE_B })
  toets('two equal transfers: not_measured without a nonce, and each nonce names its own log index', g0.status === 'not_measured' && gA.status === 'observed' && gB.status === 'observed' && Number(gA.logIndex) === 1 && Number(gB.logIndex) === 3, JSON.stringify([g0, gA, gB]))
  const een = await leesAfrekeningBedrag(nepRpc({ logs: [gebruikt(NONCE_A), transferLog({ waarde: 100n })] }), vraag)
  toets('one authorization needs no nonce', een.status === 'observed' && een.waarde === '100', JSON.stringify(een))
}
{
  for (const logs of [[null], [{}], [{ address: ASSET }], 'geen lijst', { length: 1 }]) {
    let r
    try { r = await leesAfrekeningBedrag(nepRpc({ logs }), { tx: TX, asset: ASSET, payer: PAYER, payTo: PAYTO }) }
    catch (e) { r = { status: 'threw ' + e.constructor.name } }
    toets('broken logs from a node (' + JSON.stringify(logs) + ') are not_measured, not a crash', r.status === 'not_measured', JSON.stringify(r))
  }
}

console.log('comparing the observed amount with what another source claimed')
{
  const waarneming = await leesAfrekeningBedrag(nepRpc({ logs: [transferLog({ waarde: 19900n })] }), { tx: TX, asset: ASSET, payer: PAYER, payTo: PAYTO })
  const r = vergelijkMetVerwacht(waarneming, 19900n)
  toets('an expected amount equal to the observed amount matches', r.status === 'match')
}
{
  // Het echte eigen-mond-gat: het bonnetje en het mandaat kunnen het eens zijn
  // over 19900, terwijl de keten iets anders zegt. Vergelijken met de keten
  // vangt dit; vergelijken van twee zelf-gerapporteerde velden met elkaar zou
  // dit nooit vangen (zie ap2-mandate-verify/test/receipt-amount-gap.test.mjs
  // voor dezelfde proef aan de AP2-kant).
  const receiptBeweertOokA19900 = 19900n
  const mandaatBeweert = 19900n
  toets('setup: receipt and mandate agree with each other', receiptBeweertOokA19900 === mandaatBeweert)
  const waarneming = await leesAfrekeningBedrag(nepRpc({ logs: [transferLog({ waarde: 50000n })] }), { tx: TX, asset: ASSET, payer: PAYER, payTo: PAYTO })
  const r = vergelijkMetVerwacht(waarneming, mandaatBeweert)
  toets('yet the chain-observed amount catches a settlement the two agreeing parties missed', r.status === 'mismatch' && r.waargenomen === '50000')
}
{
  const waarneming = { status: 'not_measured', reden: 'no Transfer log for asset ... in transaction ...' }
  const r = vergelijkMetVerwacht(waarneming, 19900n)
  toets('not_measured is passed through, never read as a mismatch', r.status === 'not_measured')
}
{
  const waarneming = await leesAfrekeningBedrag(nepRpc({ logs: [transferLog()] }), { tx: TX, asset: ASSET, payer: PAYER, payTo: PAYTO })
  const r = vergelijkMetVerwacht(waarneming, null)
  toets('no expected amount to compare against is not_measured, never a silent pass', r.status === 'not_measured')
}
{
  // Before: 16.0 and 16.5 threw, "" counted as zero, "0x10", " 16 " and [16] counted as sixteen.
  const zestien = { status: 'observed', waarde: '16' }
  for (const verwacht of ['16.0', 16.5, -1, true, '', ' 16 ', '+16', '0x10', [16], '1e3', 'sixteen', -1n, {}]) {
    let r
    try { r = vergelijkMetVerwacht(zestien, verwacht) } catch (e) { r = { status: 'threw ' + e.constructor.name } }
    const naam = typeof verwacht === 'bigint' ? verwacht + 'n' : JSON.stringify(verwacht)
    toets('expected amount ' + naam + ' is unreadable: not_measured, not a match, not a mismatch, not a crash', r.status === 'not_measured', JSON.stringify(r.status))
  }
  toets('the same number as a digit string, a number and a bigint all match', ['16', 16, 16n].every((v) => vergelijkMetVerwacht(zestien, v).status === 'match'))
  toets('an unreadable observation is not_measured', vergelijkMetVerwacht({ status: 'observed', waarde: '' }, 16n).status === 'not_measured')
}

console.log(`\n${goed} passed, ${fout} failed`)
process.exit(fout === 0 ? 0 : 1)
