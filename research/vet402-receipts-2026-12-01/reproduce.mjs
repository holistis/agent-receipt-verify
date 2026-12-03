#!/usr/bin/env node
// An outside reading of vet402's public purchase receipts for one UTC day.
// Written from the public documentation page https://vet402.com/docs/receipts alone. We did not read or run vet402's own checker.
// Node standard library only.
//
//   node reproduce.mjs --selftest                        synthetic data, no network: every planted fault must be caught
//   node reproduce.mjs --fetch=DIR [--day=YYYY-MM-DD]    download the four public files of that day into DIR (2 s apart), then stop
//   node reproduce.mjs --dir=DIR [--day=...] [--chain] [--out=FILE]
//                                                        read the files in DIR; --chain adds public JSON-RPC lookups (network)
import fs from 'node:fs'
import crypto from 'node:crypto'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export const sha256hex = (b) => crypto.createHash('sha256').update(b).digest('hex')
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

// JCS (RFC 8785) for JSON made of text, null, whole numbers, arrays and objects: keys in UTF-16 order, no whitespace.
export function jcs(v) {
  if (v === null || typeof v !== 'object') {
    if (typeof v === 'number' && !Number.isFinite(v)) throw new Error('JCS: not a finite number')
    return JSON.stringify(v)
  }
  if (Array.isArray(v)) return '[' + v.map(jcs).join(',') + ']'
  return '{' + Object.keys(v).sort().map((k) => JSON.stringify(k) + ':' + jcs(v[k])).join(',') + '}'
}

// The three documented checks on one receipt, plus structure and the day file. Every result is true or false.
export function checkReceipt(line, keys, dayLines) {
  const r = (line && line.receipt) || {}
  const sig = (line && line.signature) || {}
  const out = { structure: false, sha: false, signature: false, terms: false, inDayFile: false }
  try {
    out.structure = line.type === 'purchase_receipt.v1' && r.type === 'purchase_receipt.v1'
    const bytes = Buffer.from('vet402-purchase-receipt.v1.' + jcs(r), 'utf8')
    out.sha = sha256hex(bytes) === line.receipt_sha256
    const key = keys.find((k) => k.kid === sig.kid)
    if (key && sig.alg === 'ed25519' && key.kty === 'OKP' && key.crv === 'Ed25519') {
      const pub = crypto.createPublicKey({ key: { kty: key.kty, crv: key.crv, x: key.x }, format: 'jwk' })
      out.signature = crypto.verify(null, bytes, pub, Buffer.from(String(sig.value), 'base64url'))
    }
    const terms = jcs({ v: 'x402-terms.v1', resource_key: r.resource_key, method: r.method, network: r.network, asset: r.asset, scheme: r.scheme, amount: r.amount_quoted, pay_to: r.pay_to })
    out.terms = 'x402-terms.v1:' + sha256hex(Buffer.from(terms, 'utf8')) === r.terms_hash
    out.inDayFile = dayLines.has('purchase-receipt:v1:' + line.receipt_sha256)
  } catch { /* a broken line stays false */ }
  return out
}

// Day root as documented: sha256 of prevRoot (as text, or the word genesis for a first day), one newline, and the bytes of the day file.
export const dayRoot = (prevRoot, payload) => sha256hex(Buffer.concat([Buffer.from(String(prevRoot ?? 'genesis'), 'utf8'), Buffer.from('\n'), payload]))
const shiftDay = (day, n) => new Date(Date.parse(day + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10)

export const TRANSFER = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef'
export const RPC = { 'eip155:8453': 'https://mainnet.base.org', 'eip155:42161': 'https://arb1.arbitrum.io/rpc', 'eip155:42220': 'https://forno.celo.org' }
const last40 = (t) => String(t || '').toLowerCase().replace(/^0x/, '').slice(-40)

// Is the payment really on the chain? A Transfer of the receipt's token to pay_to for exactly amount_paid, in a successful transaction.
export function paymentMatches(line, tx) {
  const r = line.receipt
  if (!tx || tx.status !== '0x1') return { ok: false, reason: 'transaction failed or not found' }
  if (!/^\d+$/.test(String(r.amount_paid))) return { ok: false, reason: 'amount_paid is not a plain decimal number' }
  const amount = BigInt(r.amount_paid)
  const sameAmount = (d) => { try { return BigInt(d) === amount } catch { return false } }
  const hit = (tx.logs || []).filter((l) => l.topics && l.topics.length === 3 && l.topics[0] === TRANSFER &&
    String(l.address).toLowerCase() === String(r.asset).toLowerCase() && last40(l.topics[2]) === String(r.pay_to).toLowerCase().replace(/^0x/, '') && sameAmount(l.data))
  if (!hit.length) return { ok: false, reason: 'no Transfer of this token to pay_to for this amount' }
  return { ok: true, payerMatches: last40(hit[0].topics[1]) === String((r.payer_ref || {}).value || '').toLowerCase().replace(/^0x/, '') }
}

export function readInputs(dir, day) {
  const files = { receipts: `receipts-${day}.jsonl`, keys: 'vet402-keys.json', payload: `day-payload-${day}.txt`, anchors: 'anchors.json' }
  const buf = Object.fromEntries(Object.entries(files).map(([k, f]) => [k, fs.readFileSync(path.join(dir, f))]))
  return {
    day, lines: buf.receipts.toString('utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)),
    keys: JSON.parse(buf.keys.toString('utf8')).keys, payload: buf.payload, anchors: JSON.parse(buf.anchors.toString('utf8')).anchors,
    files: Object.entries(files).map(([k, f]) => ({ name: f, bytes: buf[k].length, sha256: sha256hex(buf[k]) })),
  }
}

// Everything that needs no network.
export function analyse(inp) {
  const rawLines = inp.payload.toString('utf8').split('\n')
  const dayLines = new Set(rawLines)
  const rows = inp.lines.map((l) => ({ l, c: checkReceipt(l, inp.keys, dayLines) }))
  const count = (k) => rows.filter((x) => x.c[k]).length
  const a = inp.anchors.find((x) => x.day === inp.day)
  const outcomes = {}
  for (const { l } of rows) outcomes[l.receipt.outcome] = (outcomes[l.receipt.outcome] || 0) + 1
  const payloadReceiptLines = rawLines.filter((x) => x.startsWith('purchase-receipt:v1:'))
  const recomputed = dayRoot(a.prevRoot, inp.payload)
  const genesis = a.prevRoot === null || a.prevRoot === undefined
  return {
    day: inp.day, inputs: inp.files,
    receipts: { total: rows.length, purchases: new Set(rows.map((x) => x.l.receipt.purchase_id)).size, superseding: rows.filter((x) => x.l.receipt.supersedes).length, keyIds: [...new Set(inp.lines.map((l) => (l.signature || {}).kid))].sort(),
      structure: count('structure'), sha: count('sha'), signature: count('signature'), terms: count('terms'), inDayFile: count('inDayFile'), allFive: rows.filter((x) => Object.values(x.c).every(Boolean)).length },
    dayFile: { receiptLines: payloadReceiptLines.length, duplicateReceiptLines: payloadReceiptLines.length - new Set(payloadReceiptLines).size, receiptLinesWithoutReceiptInList: payloadReceiptLines.filter((x) => !inp.lines.some((l) => 'purchase-receipt:v1:' + l.receipt_sha256 === x)).length },
    root: { published: a.rootHash, prevRoot: a.prevRoot ?? null, entryCount: a.entryCount, recomputed, matches: recomputed === a.rootHash,
      previousDayExists: genesis || inp.anchors.some((x) => x.day === shiftDay(inp.day, -1) && x.rootHash === a.prevRoot),
      nextDayNamesThisRoot: inp.anchors.some((x) => x.day === shiftDay(inp.day, 1) && x.prevRoot === a.rootHash), anchoredTx: a.anchoredTx, anchoredChain: a.anchoredChain },
    outcomes,
    restOnTheirWord: { withDeliveryObservation: inp.lines.filter((x) => x.receipt.delivery !== null).length, withResponseHash: inp.lines.filter((x) => x.receipt.response_sha256).length },
  }
}

async function rpc(url, method, params) {
  for (let i = 0; i < 4; i++) {
    try {
      const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }), signal: AbortSignal.timeout(20000) })
      if (r.status === 429) { await sleep(2500 * (i + 1)); continue }
      const j = await r.json()
      return j.error ? { error: String(j.error.message || 'rpc error').slice(0, 80) } : { result: j.result }
    } catch { await sleep(1200) }
  }
  return { error: 'no answer' }
}

// Public JSON-RPC lookups: the anchor transaction on Base, and every settled payment on Base, Arbitrum and Celo.
export async function chainChecks(inp, summary, call = rpc, pauseMs = 450) {
  const a = inp.anchors.find((x) => x.day === inp.day)
  const url = RPC[a.anchoredChain] || RPC['eip155:8453']
  const t = await call(url, 'eth_getTransactionByHash', [a.anchoredTx])
  const input = t.result && t.result.input ? Buffer.from(t.result.input.replace(/^0x/, ''), 'hex').toString('latin1') : ''
  const anchor = { found: !!(t.result && t.result.input), rootInTransactionInput: input.includes(a.rootHash), from: (t.result && t.result.from) || null, to: (t.result && t.result.to) || null, error: t.error || null }
  const ar = await call(url, 'eth_getTransactionReceipt', [a.anchoredTx])
  anchor.succeeded = !!(ar.result && ar.result.status === '0x1')
  if (ar.error && !anchor.error) anchor.error = ar.error
  if (t.result && t.result.blockNumber) {
    const b = await call(url, 'eth_getBlockByNumber', [t.result.blockNumber, false])
    if (b.result) anchor.blockTime = new Date(parseInt(b.result.timestamp, 16) * 1000).toISOString()
  }
  const settled = inp.lines.filter((x) => x.receipt.outcome === 'settled')
  const evm = settled.filter((x) => RPC[x.receipt.network] && x.receipt.tx_ref && x.receipt.tx_ref.value)
  const notChecked = {}
  for (const x of settled.filter((s) => !evm.includes(s))) notChecked[x.receipt.network] = (notChecked[x.receipt.network] || 0) + 1
  const chain = { settled: settled.length, evmWithTx: evm.length, notChecked, confirmed: 0, payerMatches: 0, divergent: [] }
  const seen = new Set()
  for (const x of evm) {
    const key = x.receipt.network + ':' + x.receipt.tx_ref.value
    if (seen.has(key)) { chain.duplicateTx = (chain.duplicateTx || 0) + 1; continue }
    seen.add(key)
    const tx = await call(RPC[x.receipt.network], 'eth_getTransactionReceipt', [x.receipt.tx_ref.value])
    const m = tx.result ? paymentMatches(x, tx.result) : { ok: false, reason: 'rpc: ' + tx.error }
    if (m.ok) { chain.confirmed++; if (m.payerMatches) chain.payerMatches++ } else chain.divergent.push({ purchase_id: x.receipt.purchase_id, network: x.receipt.network, reason: m.reason })
    await sleep(pauseMs)
  }
  summary.chain = { anchor, ...chain }
  return summary
}

export async function fetchDay(dir, day) {
  fs.mkdirSync(dir, { recursive: true })
  const base = 'https://vet402.com'
  const jobs = [[`${base}/data/receipts/${day}.jsonl`, `receipts-${day}.jsonl`], [`${base}/.well-known/vet402-keys.json`, 'vet402-keys.json'],
    [`${base}/api/v1/observatory/anchors/day?day=${day}`, `day-payload-${day}.txt`], [`${base}/api/v1/observatory/anchors`, 'anchors.json']]
  for (const [url, name] of jobs) {
    const r = await fetch(url, { headers: { 'user-agent': 'holistis-read-only-check/0.1 (+https://github.com/holistis)' }, signal: AbortSignal.timeout(40000) })
    if (!r.ok) throw new Error(`${url} answered ${r.status}`)
    fs.writeFileSync(path.join(dir, name), Buffer.from(await r.arrayBuffer()))
    console.log('saved', name)
    await sleep(2000)
  }
}

// ---- Synthetic data for the planted-fault proof: signed with a throwaway key, so it needs no outside data. ----
export function syntheticDay() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519')
  const jwk = publicKey.export({ format: 'jwk' })
  const keys = [{ kty: 'OKP', crv: 'Ed25519', x: jwk.x, kid: 'synthetic-key-1', use: 'sig', alg: 'EdDSA', valid_from: null, valid_until: null }]
  const asset = '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913', payTo = '0x' + 'ab'.repeat(20), payer = '0x' + 'cd'.repeat(20)
  const base = (n, extra) => ({ type: 'purchase_receipt.v1', purchase_id: `synthetic-${n}`, resource_key: `seller${n}.example/api`, method: 'GET', network: 'eip155:8453', asset, scheme: null, amount_quoted: '10000', amount_paid: '10000', pay_to: payTo,
    http_status: 200, response_sha256: sha256hex('body' + n), response_bytes: 4, response_basis: 'full_body', content_type_match: true, outcome: 'settled', delivery: 'delivered', attempted_at: '2099-01-01T00:00:00.000000Z',
    issued_at: '2099-01-01T01:00:00.000Z', rules_version: 'synthetic', payer_ref: { kind: 'address', value: payer }, tx_ref: { kind: 'tx', value: '0x' + String(n).repeat(64).slice(0, 64) }, supersedes: null, ...extra })
  const receipts = [base(1), base(2), base(3, { outcome: 'price_mismatch', network: null, asset: null, amount_quoted: null, amount_paid: '0', pay_to: null, http_status: null, response_sha256: null, response_bytes: null, response_basis: 'not_read', content_type_match: null, delivery: null, tx_ref: { kind: 'tx', value: null } })]
  const lines = receipts.map((r) => {
    r.terms_hash = 'x402-terms.v1:' + sha256hex(Buffer.from(jcs({ v: 'x402-terms.v1', resource_key: r.resource_key, method: r.method, network: r.network, asset: r.asset, scheme: r.scheme, amount: r.amount_quoted, pay_to: r.pay_to }), 'utf8'))
    const bytes = Buffer.from('vet402-purchase-receipt.v1.' + jcs(r), 'utf8')
    return { type: 'purchase_receipt.v1', receipt: r, receipt_sha256: sha256hex(bytes), signature: { alg: 'ed25519', kid: 'synthetic-key-1', value: crypto.sign(null, bytes, privateKey).toString('base64url') } }
  })
  const payload = Buffer.from(['{"v":1,"day":"2099-01-01","rows":[]}', 'monthly-freeze:v1:2098-12:' + '0'.repeat(64), ...lines.map((l) => 'purchase-receipt:v1:' + l.receipt_sha256)].join('\n'), 'utf8')
  const prevRoot = sha256hex('previous day'), root = dayRoot(prevRoot, payload)
  const anchors = [{ day: '2099-01-02', rootHash: sha256hex('next'), prevRoot: root, entryCount: 3 }, { day: '2099-01-01', rootHash: root, prevRoot, entryCount: 3, anchoredTx: '0x' + 'f'.repeat(64), anchoredChain: 'eip155:8453' }, { day: '2098-12-31', rootHash: prevRoot, prevRoot: sha256hex('x'), entryCount: 1 }]
  const pad = (h) => '0x' + String(h).toLowerCase().replace(/^0x/, '').padStart(64, '0')
  const txFor = (r) => ({ status: '0x1', logs: [{ address: r.asset, topics: [TRANSFER, pad(r.payer_ref.value), pad(r.pay_to)], data: '0x' + BigInt(r.amount_paid).toString(16).padStart(64, '0') }] })
  return { inputs: { day: '2099-01-01', lines, keys, payload, anchors, files: [] }, txFor, pad }
}

async function main() {
  const arg = (n) => { const a = process.argv.find((x) => x.startsWith('--' + n + '=')); return a ? a.slice(n.length + 3) : null }
  const day = arg('day') || '2026-12-01'
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new Error('--day must look like 2026-12-01')
  if (process.argv.includes('--selftest')) {
    const { selftest } = await import('./selftest.mjs')
    const r = selftest((m) => console.log(m))
    console.log(`\n${r.proofs} proofs, ${r.escaped} escaped, baseline ${r.baselineGreen ? 'green' : 'NOT green'}`)
    process.exit(r.baselineGreen && r.escaped === 0 ? 0 : 1)
  }
  if (arg('fetch')) return fetchDay(arg('fetch'), day)
  if (!arg('dir')) { console.log('usage: see the top of this file'); process.exit(2) }
  const inp = readInputs(arg('dir'), day)
  let summary = analyse(inp)
  if (process.argv.includes('--chain')) summary = await chainChecks(inp, summary)
  const text = JSON.stringify(summary, null, 1)
  if (arg('out')) fs.writeFileSync(arg('out'), text + '\n')
  console.log(text)
}
const direct = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (direct) main().catch((e) => { console.error(e && e.message ? e.message : e); process.exit(1) })
