#!/usr/bin/env node
// Step 4 of "Verifying a record" (erc-8004/erc-8004-contracts#99): read settlementTx from chain,
// take the USDC Transfer log by the asset address, and compare its real recipient against the
// payee the record itself claims. The log decides, never the record. Read-only, no key.
//
//   node verify-step4-payee.mjs valid-payee-match.json       -> PASS
//   node verify-step4-payee.mjs invalid-payee-mismatch.json  -> FAIL, with the reason

import { readFileSync } from 'node:fs'

const TRANSFER_TOPIC = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef'
const RPC = process.env.RPC_URL ?? 'https://mainnet.base.org'
const laag = (s) => String(s ?? '').toLowerCase()
const assetAddress = (caip19) => laag(caip19.split(':').pop())

async function rpc(method, params) {
  const res = await fetch(RPC, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  })
  const j = await res.json()
  if (j.error) throw new Error(j.error.message)
  return j.result
}

async function verify(file) {
  const v = JSON.parse(readFileSync(file, 'utf8'))
  const r = v.record
  const receipt = await rpc('eth_getTransactionReceipt', [r.settlementTx])
  if (!receipt) return { verdict: 'FAIL', reason: 'settlementTx not found on chain' }
  if (receipt.status !== '0x1') return { verdict: 'FAIL', reason: 'settlementTx reverted' }
  const asset = assetAddress(r.asset)
  const transfer = (receipt.logs ?? []).find((l) => laag(l.address) === laag(asset) && laag(l.topics?.[0]) === TRANSFER_TOPIC)
  if (!transfer) return { verdict: 'FAIL', reason: 'no Transfer log of this asset in settlementTx' }
  const realPayee = '0x' + transfer.topics[2].slice(-40)
  if (laag(realPayee) !== laag(r.payee)) {
    return { verdict: 'FAIL', reason: `payee in record (${r.payee}) differs from payee in the settlementTx Transfer log (${realPayee})` }
  }
  return { verdict: 'PASS', reason: `payee in record matches the real Transfer log recipient (${realPayee})` }
}

const file = process.argv[2]
if (!file) {
  console.log('usage: node verify-step4-payee.mjs <vector.json>')
  process.exit(2)
}
const uit = await verify(file)
console.log(`${uit.verdict}  ${uit.reason}`)
process.exit(uit.verdict === 'PASS' ? 0 : 1)
