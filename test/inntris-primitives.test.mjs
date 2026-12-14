// Proof for every primitive in inntris-primitives.mjs, each against a primary source: RFC
// 8785's own text, go-ethereum's own hardcoded test vector, or a live call to the real
// deployed contract. No invented expected values.
//
// Promoted 14 dec 2026 from research/inntris-pack-2026-12-11/ (built 11 dec) into src/+test/,
// now that inntris-evidence-pack.mjs genuinely depends on it -- a src/ file importing from
// research/ broke test/bundel.mjs (research/ is not in the published package). The original
// research/ copy is left in place for now pending the koning's bewaar-ja on removing it.
import crypto from 'node:crypto'
import { jcs, ed25519VerifyRawHex, keccak256Available, keccak256, merkleRoot, merkleProof, merkleVerify, getBatchCallData } from '../src/inntris-primitives.mjs'

let failures = 0
function check(name, ok) {
  console.log((ok ? 'PASS' : 'FAIL') + '  ' + name)
  if (!ok) failures++
}

// ---- JCS: RFC 8785 section 3.2.2/3.2.3 worked example, verbatim from the RFC text ----
{
  const decodedString = '€' + '$' + '\u000F' + '\u000A' + 'A' + "'" + 'B' + '"' + '\\' + '\\' + '"' + '/'
  const input = { numbers: [333333333.33333329, 1e30, 4.5, 2e-3, 1e-27], string: decodedString, literals: [null, true, false] }
  const expectedString = '"' + '€' + '$' + '\\u000f' + '\\n' + "A'B" + '\\"' + '\\\\' + '\\\\' + '\\"' + '/' + '"'
  const expected = '{"literals":[null,true,false],"numbers":[333333333.3333333,1e+30,4.5,0.002,1e-27],"string":' + expectedString + '}'
  check('JCS matches RFC 8785 section 3.2.2/3.2.3 worked example', jcs(input) === expected)
}

// ---- JCS: RFC 8785 section 3.2.3 property-sort example, verbatim, checked on the raw
// canonical string (a JSON.parse round trip would hit JS's own integer-key-first object
// enumeration quirk and test that instead of jcs()) ----
{
  // דּ is written as an explicit numeric escape, not a literal character, because the
  // RFC specifies this single precomposed codepoint and a literal Hebrew letter-plus-dagesh
  // typed as source text can silently become a decomposed two-codepoint form instead.
  const sortInput = { '€': 'Euro Sign', '\r': 'Carriage Return', 'דּ': 'Hebrew Letter Dalet With Dagesh', 1: 'One', '😀': 'Emoji: Grinning Face', '\u0080': 'Control', ö: 'Latin Small Letter O With Diaeresis' }
  const expectedOrder = ['Carriage Return', 'One', 'Control', 'Latin Small Letter O With Diaeresis', 'Euro Sign', 'Emoji: Grinning Face', 'Hebrew Letter Dalet With Dagesh']
  const raw = jcs(sortInput)
  const gotOrder = [...raw.matchAll(/:"((?:[^"\\]|\\.)*)"/g)].map((m) => JSON.parse('"' + m[1] + '"'))
  check('JCS sorts properties per RFC 8785 section 3.2.3 example', JSON.stringify(gotOrder) === JSON.stringify(expectedOrder))
}

// ---- JCS: RFC 8785 Appendix B, all 24 rows with a defined JSON representation ----
{
  const hexToDouble = (hex) => Buffer.from(hex, 'hex').readDoubleBE(0)
  const appendixB = [
    ['0000000000000000', '0'], ['8000000000000000', '0'], ['0000000000000001', '5e-324'], ['8000000000000001', '-5e-324'],
    ['7fefffffffffffff', '1.7976931348623157e+308'], ['ffefffffffffffff', '-1.7976931348623157e+308'],
    ['4340000000000000', '9007199254740992'], ['c340000000000000', '-9007199254740992'], ['4430000000000000', '295147905179352830000'],
    ['44b52d02c7e14af5', '9.999999999999997e+22'], ['44b52d02c7e14af6', '1e+23'], ['44b52d02c7e14af7', '1.0000000000000001e+23'],
    ['444b1ae4d6e2ef4e', '999999999999999700000'], ['444b1ae4d6e2ef4f', '999999999999999900000'], ['444b1ae4d6e2ef50', '1e+21'],
    ['3eb0c6f7a0b5ed8c', '9.999999999999997e-7'], ['3eb0c6f7a0b5ed8d', '0.000001'],
    ['41b3de4355555553', '333333333.3333332'], ['41b3de4355555554', '333333333.33333325'], ['41b3de4355555555', '333333333.3333333'],
    ['41b3de4355555556', '333333333.3333334'], ['41b3de4355555557', '333333333.33333343'],
    ['becbf647612f3696', '-0.0000033333333333333333'], ['43143ff3c1cb0959', '1424953923781206.2'],
  ]
  check('JCS matches all 24 rows of RFC 8785 Appendix B', appendixB.every(([hex, exp]) => jcs(hexToDouble(hex)) === exp))
}

// ---- JCS negative controls ----
{
  const throws = (fn) => { try { fn(); return false } catch { return true } }
  check('JCS rejects NaN, Infinity and a lone surrogate', throws(() => jcs(NaN)) && throws(() => jcs(Infinity)) && throws(() => jcs('a\uD800b')))
}

// ---- Ed25519 from raw hex, as KEYS.md publishes it ----
{
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519')
  const rawHex = publicKey.export({ format: 'der', type: 'spki' }).slice(-32).toString('hex')
  const msg = Buffer.from('independent check of an Inntris-style message')
  const sig = crypto.sign(null, msg, privateKey)
  check('Ed25519 verifies a real signature from a raw-hex key', ed25519VerifyRawHex(msg, sig, rawHex))
  check('Ed25519 rejects a tampered message (negative control)', !ed25519VerifyRawHex(Buffer.from('tampered'), sig, rawHex))
}

// ---- keccak-256 against go-ethereum's own hardcoded test vector (crypto/crypto_test.go,
// TestKeccak256Hash): Keccak256([]byte("abc")) == 4e03657aea45a94fc7d47ba826c8d667c0d1e6e33a64a036ec44f58fa12d6c45 ----
{
  check('keccak-256 is available in this Node build', keccak256Available())
  if (keccak256Available()) {
    const got = keccak256(Buffer.from('abc')).toString('hex')
    check('keccak-256("abc") matches go-ethereum\'s own test vector', got === '4e03657aea45a94fc7d47ba826c8d667c0d1e6e33a64a036ec44f58fa12d6c45')
  }
}

// ---- Merkle tree: 5 leaves (odd, forces the duplicate-last-node rule), every real proof
// verifies, and a tampered proof is rejected ----
if (keccak256Available()) {
  const leaves = ['a', 'b', 'c', 'd', 'e'].map((s) => keccak256(Buffer.from(s)))
  const root = merkleRoot(leaves)
  const allRealProofsOk = leaves.every((leaf, i) => merkleVerify(leaf, merkleProof(leaves, i), root))
  check('Merkle: all 5 real inclusion proofs verify against the root', allRealProofsOk)
  const tamperedProof = merkleProof(leaves, 0).map((p, i) => (i === 0 ? { ...p, sibling: keccak256(Buffer.from('tampered')) } : p))
  check('Merkle: a tampered proof is rejected (negative control)', !merkleVerify(leaves[0], tamperedProof, root))
}

// ---- AnchorRegistry.getBatch(bytes32): the selector we compute matches a real function on
// the real deployed contract -- checked live, read-only, against Base mainnet ----
if (keccak256Available()) {
  const data = getBatchCallData('0x' + '00'.repeat(32))
  check('getBatch(bytes32) selector is 4 bytes + 32-byte argument, 72 hex chars after 0x', /^0x[0-9a-f]{72}$/.test(data))
  try {
    const r = await fetch('https://mainnet.base.org', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_call', params: [{ to: '0x0600eA15802c8d2EA429371b2EB0aacCFe321480', data }, 'latest'] }),
      signal: AbortSignal.timeout(15000),
    })
    const j = await r.json()
    check('live eth_call to AnchorRegistry.getBatch succeeds without reverting (network)', !j.error && typeof j.result === 'string')
  } catch (e) {
    console.log('SKIP  live eth_call check (network unavailable): ' + e.message)
  }
}

console.log('')
console.log(failures === 0 ? 'ALL PROOFS PASS' : failures + ' PROOF(S) FAILED')
process.exit(failures === 0 ? 0 : 1)
