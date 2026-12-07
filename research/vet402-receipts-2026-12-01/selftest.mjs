// Proof on the checker itself: plant a fault, and the matching check must go red. A green run means little until this passes.
// The baseline comes first: the untouched synthetic day must be green on every check, or the proofs below say nothing.
// Faults planted: change a value, remove a field, add a field, swap with another receipt, empty, truncate, flip one character, wrong key.
import crypto from 'node:crypto'
import { analyse, checkReceipt, dayRoot, paymentMatches, sha256hex, syntheticDay, TRANSFER } from './reproduce.mjs'

const clone = (o) => JSON.parse(JSON.stringify(o))

function receiptProofs(inputs, dayLines) {
  const base = inputs.lines[0], other = inputs.lines[1]
  const stranger = strangerKey()
  const m = (f) => { const c = clone(base); f(c); return c }
  const flip = (v) => (v[0] === 'A' ? 'B' : 'A') + v.slice(1)
  return [
    ['amount changed', m((c) => { c.receipt.amount_paid = String(BigInt(c.receipt.amount_paid) + 1n) }), inputs.keys, dayLines, ['sha', 'signature']],
    ['pay_to changed', m((c) => { c.receipt.pay_to = '0x' + 'ab'.repeat(19) + 'ac' }), inputs.keys, dayLines, ['sha', 'signature', 'terms']],
    ['field removed (response_sha256)', m((c) => { delete c.receipt.response_sha256 }), inputs.keys, dayLines, ['sha', 'signature']],
    ['field added', m((c) => { c.receipt.extra = 'x' }), inputs.keys, dayLines, ['sha', 'signature']],
    ['signature of another receipt', m((c) => { c.signature.value = other.signature.value }), inputs.keys, dayLines, ['signature']],
    ['signature, one character changed', m((c) => { c.signature.value = flip(c.signature.value) }), inputs.keys, dayLines, ['signature']],
    ['signature truncated', m((c) => { c.signature.value = c.signature.value.slice(0, 40) }), inputs.keys, dayLines, ['signature']],
    ['signature emptied', m((c) => { c.signature.value = '' }), inputs.keys, dayLines, ['signature']],
    ['different key, same kid', base, [{ ...inputs.keys[0], x: stranger }], dayLines, ['signature']],
    ['key list empty', base, [], dayLines, ['signature']],
    ['kid unknown', m((c) => { c.signature.kid = 'unknown-kid' }), inputs.keys, dayLines, ['signature']],
    ['signature.alg changed', m((c) => { c.signature.alg = 'rsa' }), inputs.keys, dayLines, ['signature']],
    ['receipt_sha256 changed', m((c) => { c.receipt_sha256 = flip(c.receipt_sha256).toLowerCase() }), inputs.keys, dayLines, ['sha', 'inDayFile']],
    ['terms_hash changed', m((c) => { c.receipt.terms_hash = c.receipt.terms_hash.replace(/.$/, (x) => (x === 'a' ? 'b' : 'a')) }), inputs.keys, dayLines, ['sha', 'signature', 'terms']],
    ['line removed from the day file', base, inputs.keys, new Set([...dayLines].filter((x) => x !== 'purchase-receipt:v1:' + base.receipt_sha256)), ['inDayFile']],
    ['type changed', m((c) => { c.type = 'purchase_receipt.v2' }), inputs.keys, dayLines, ['structure']],
  ].map(([name, line, keys, lines, red]) => {
    const got = checkReceipt(line, keys, lines)
    return [name, red.every((k) => got[k] === false), `expected red: ${red.join(', ')}; got red: ${Object.entries(got).filter(([, v]) => !v).map(([k]) => k).join(', ') || 'nothing'}`]
  })
}

// A real Ed25519 public key that is not the day's key, as a JWK x value.
const strangerKey = () => crypto.generateKeyPairSync('ed25519').publicKey.export({ format: 'jwk' }).x

function rootProofs(inputs) {
  const a = inputs.anchors.find((x) => x.day === inputs.day), p = inputs.payload
  const lines = p.toString('utf8').split('\n')
  const swap = lines.slice(); [swap[3], swap[4]] = [swap[4], swap[3]]
  const dup = lines.slice(); dup.splice(3, 0, dup[3])
  const cases = [
    ['unchanged (control)', a.prevRoot, p, true],
    ['one byte of the day file changed', a.prevRoot, Buffer.concat([p.subarray(0, 100), Buffer.from([p[100] ^ 1]), p.subarray(101)]), false],
    ['last byte removed', a.prevRoot, p.subarray(0, p.length - 1), false],
    ['newline added at the end', a.prevRoot, Buffer.concat([p, Buffer.from('\n')]), false],
    ['one line removed', a.prevRoot, Buffer.from(lines.filter((_, i) => i !== 3).join('\n')), false],
    ['two lines swapped', a.prevRoot, Buffer.from(swap.join('\n')), false],
    ['one line duplicated', a.prevRoot, Buffer.from(dup.join('\n')), false],
    ['prevRoot, one character changed', a.prevRoot.replace(/^./, (x) => (x === 'a' ? 'b' : 'a')), p, false],
    ['prevRoot empty', '', p, false],
    ['day file empty', a.prevRoot, Buffer.alloc(0), false],
  ]
  const root = cases.map(([name, prev, payload, shouldMatch]) => ['root: ' + name, (dayRoot(prev, payload) === a.rootHash) === shouldMatch, ''])
  const asGenesis = dayRoot(null, p) === sha256hex(Buffer.concat([Buffer.from('genesis\n'), p])) && dayRoot(null, p) !== dayRoot('null', p)
  return [...root, ['root: a first day without prevRoot is read as genesis, not as the word null (control)', asGenesis, '']]
}

// The neighbours of the day must sit on the day before and the day after, not just carry the right hash.
function dayProofs(inputs) {
  const withAnchors = (f) => ({ ...inputs, anchors: f(clone(inputs.anchors)) })
  const lines = inputs.payload.toString('utf8').split('\n')
  const receiptLine = lines.findIndex((x) => x.startsWith('purchase-receipt:v1:'))
  const dup = lines.slice(); dup.splice(receiptLine, 0, dup[receiptLine])
  const day = (x, d) => x.find((e) => e.day === d)
  const cases = [
    ['neighbours unchanged (control)', inputs, (s) => s.root.previousDayExists && s.root.nextDayNamesThisRoot],
    ['previous day has the right hash on the wrong date', withAnchors((a) => { day(a, '2098-12-31').day = '2098-12-30'; return a }), (s) => !s.root.previousDayExists],
    ['next day on the wrong date', withAnchors((a) => { day(a, '2099-01-02').day = '2099-01-05'; return a }), (s) => !s.root.nextDayNamesThisRoot],
    ['previous day removed', withAnchors((a) => a.filter((e) => e.day !== '2098-12-31')), (s) => !s.root.previousDayExists],
    ['next day removed', withAnchors((a) => a.filter((e) => e.day !== '2099-01-02')), (s) => !s.root.nextDayNamesThisRoot],
    ['a receipt line twice in the day file is counted, not hidden', { ...inputs, payload: Buffer.from(dup.join('\n')) }, (s) => s.dayFile.duplicateReceiptLines === 1 && !s.root.matches],
  ]
  return cases.map(([name, inp, caught]) => ['days: ' + name, caught(analyse(inp)), ''])
}

function chainProofs(inputs, txFor, pad) {
  const line = inputs.lines[0], r = line.receipt, good = txFor(r)
  const k = (f) => { const c = clone(good); f(c); return c }
  const hex = (n) => '0x' + n.toString(16).padStart(64, '0')
  const cases = [
    ['good transaction (control)', good, true],
    ['status failed', k((c) => { c.status = '0x0' }), false],
    ['amount one higher', k((c) => { c.logs[0].data = hex(BigInt(r.amount_paid) + 1n) }), false],
    ['other recipient', k((c) => { c.logs[0].topics[2] = pad('0x' + 'ee'.repeat(20)) }), false],
    ['other token', k((c) => { c.logs[0].address = '0x' + 'ef'.repeat(20) }), false],
    ['not a Transfer event', k((c) => { c.logs[0].topics[0] = '0x' + '00'.repeat(32) }), false],
    ['no logs', k((c) => { c.logs = [] }), false],
    ['extra topic (not a plain ERC-20 Transfer)', k((c) => { c.logs[0].topics.push(TRANSFER) }), false],
    ['transaction missing', null, false],
  ]
  const chain = cases.map(([name, tx, shouldMatch]) => ['chain: ' + name, paymentMatches(line, tx).ok === shouldMatch, ''])
  // amount_paid must be a plain decimal number: empty (a zero transfer), hex, or padded with spaces is refused even when the transaction carries the matching value
  const odd = [['empty', '', 0n], ['written in hex', '0x' + BigInt(r.amount_paid).toString(16), BigInt(r.amount_paid)], ['padded with spaces', ' ' + r.amount_paid + ' ', BigInt(r.amount_paid)]]
  const strict = odd.map(([naam, text, value]) => ['chain: amount_paid ' + naam + ' is refused', !paymentMatches({ receipt: { ...r, amount_paid: text } }, k((c) => { c.logs[0].data = hex(value) })).ok, ''])
  return [...chain, ...strict]
}

export function selftest(log = () => {}) {
  const { inputs, txFor, pad } = syntheticDay()
  const dayLines = new Set(inputs.payload.toString('utf8').split('\n'))
  const baselineGreen = inputs.lines.every((l) => Object.values(checkReceipt(l, inputs.keys, dayLines)).every(Boolean))
  log(`baseline: ${baselineGreen ? 'all synthetic receipts pass all five checks' : 'NOT GREEN, the proofs below mean nothing'}`)
  if (!baselineGreen) return { baselineGreen, proofs: 0, escaped: 0, results: [] }
  const results = [...receiptProofs(inputs, dayLines), ...rootProofs(inputs), ...dayProofs(inputs), ...chainProofs(inputs, txFor, pad)].map(([name, caught, detail]) => ({ name, caught, detail }))
  for (const r of results) log(`${r.caught ? 'ok      ' : 'ESCAPED '}${r.name}${r.detail && !r.caught ? '  (' + r.detail + ')' : ''}`)
  const controls = results.filter((r) => r.name.includes('(control)')).length
  return { baselineGreen, proofs: results.length, controls, faults: results.length - controls, escaped: results.filter((r) => !r.caught).length, results }
}
