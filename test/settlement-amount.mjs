// Test voor het eigen-mond-gat (credit: babyblueviper1, AP2#424): een
// gekoppelde afrekening bewijst dat er betaald is, nooit hoeveel.
//
// De RPC wordt hier nagemaakt, om precies de gevallen te raken die het
// gevaarlijkst zijn als ze fout gaan: nul Transfer-logs, meer dan een
// Transfer-log zonder manier om te kiezen, en een bedrag dat toevallig
// overeenkomt met de mandaat-/aanbiedingskant terwijl de keten iets anders
// zegt.

import { leesAfrekeningBedrag, vergelijkMetVerwacht, TRANSFER_TOPIC } from '../src/x402-settlement-amount.mjs'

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
  const r = await leesAfrekeningBedrag(nepRpc({ logs: null }), { tx: TX, asset: ASSET })
  toets('a transaction the node does not know is not_measured, never zero', r.status === 'not_measured')
}
{
  const r = await leesAfrekeningBedrag(nepRpc({ logs: [transferLog({ asset: '0x' + '99'.repeat(20) })] }), { tx: TX, asset: ASSET })
  toets('a Transfer log for a different asset does not count', r.status === 'not_measured')
}
{
  const r = await leesAfrekeningBedrag(nepRpc({ logs: [transferLog({ to: PAYTO }), transferLog({ to: '0x' + '22'.repeat(20), logIndex: 1 })] }), { tx: TX, asset: ASSET, payer: PAYER })
  toets('two candidate Transfer logs without a payTo to disambiguate is not_measured, not a guess', r.status === 'not_measured', JSON.stringify(r))
}
{
  const r = await leesAfrekeningBedrag(nepRpc({ logs: [transferLog({ to: PAYTO }), transferLog({ to: '0x' + '22'.repeat(20), logIndex: 1 })] }), { tx: TX, asset: ASSET, payer: PAYER, payTo: PAYTO })
  toets('payTo picks exactly one candidate out of several', r.status === 'observed' && r.waarde === '1000000')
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

console.log(`\n${goed} passed, ${fout} failed`)
process.exit(fout === 0 ? 0 : 1)
