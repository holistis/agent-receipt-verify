// SUPERSEDED 14 dec 2026: promoted to src/inntris-primitives.mjs (test at
// test/inntris-primitives.test.mjs), registered in tools/test-suite.json. This copy is left
// here only pending the koning's bewaar-ja to remove it (bewaar-poort); the src/ copy is the
// one anything should import.
//
// Independent cryptographic primitives for reading an Inntris evidence pack, written from
// METHODOLOGY.md (github.com/Inntris/inntris-verify) alone -- we did not read or run their
// own verify_pack.py. Node standard library only. Every primitive here has a matching proof
// in primitives.selftest.mjs against a primary source (the RFC text, go-ethereum's own test
// file, or a live call to the real deployed contract), not an invented expected value.

import crypto from 'node:crypto'

// ---- SHA-256 ----
export const sha256hex = (b) => crypto.createHash('sha256').update(b).digest('hex')

// ---- JCS (RFC 8785). See primitives.selftest.mjs for the RFC's own worked example, its
// sort-order example, and its 24-row Appendix B number table, checked verbatim. ----
function serializeString(s) {
  let out = '"'
  for (const ch of s) {
    const cp = ch.codePointAt(0)
    if (cp >= 0xD800 && cp <= 0xDFFF) throw new Error('JCS: lone surrogate not allowed')
    if (cp === 0x5c) out += '\\\\'
    else if (cp === 0x22) out += '\\"'
    else if (cp === 0x08) out += '\\b'
    else if (cp === 0x09) out += '\\t'
    else if (cp === 0x0a) out += '\\n'
    else if (cp === 0x0c) out += '\\f'
    else if (cp === 0x0d) out += '\\r'
    else if (cp <= 0x1f) out += '\\u' + cp.toString(16).padStart(4, '0')
    else out += ch
  }
  return out + '"'
}
function serializeNumber(n) {
  if (Number.isNaN(n) || !Number.isFinite(n)) throw new Error('JCS: NaN/Infinity not allowed')
  if (n === 0) return '0'
  return String(n) // JS's own Number::toString already implements ECMA-262 7.1.12.1 exactly
}
export function jcs(v) {
  if (v === null) return 'null'
  if (v === true) return 'true'
  if (v === false) return 'false'
  if (typeof v === 'number') return serializeNumber(v)
  if (typeof v === 'string') return serializeString(v)
  if (Array.isArray(v)) return '[' + v.map(jcs).join(',') + ']'
  if (typeof v === 'object') {
    const keys = Object.keys(v).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
    return '{' + keys.map((k) => serializeString(k) + ':' + jcs(v[k])).join(',') + '}'
  }
  throw new Error('JCS: unsupported type ' + typeof v)
}

// ---- Ed25519, from a raw 32-byte hex public key (what KEYS.md publishes), not a JWK or a
// DER file -- so the pack and KEYS.md need no reformatting before we can use them. ----
export function ed25519VerifyRawHex(message, signature, pubkeyHex) {
  const x = Buffer.from(pubkeyHex, 'hex').toString('base64url')
  const key = crypto.createPublicKey({ key: { kty: 'OKP', crv: 'Ed25519', x }, format: 'jwk' })
  return crypto.verify(null, message, key, signature)
}

// ---- keccak-256 (the original Keccak padding Ethereum uses, NOT NIST SHA3-256). Node's
// OpenSSL exposes this directly as a named digest on this machine; primitives.selftest.mjs
// checks it against go-ethereum's own hardcoded test vector before anything here is trusted. ----
export function keccak256Available() {
  try { crypto.createHash('keccak-256'); return true } catch { return false }
}
export const keccak256 = (b) => crypto.createHash('keccak-256').update(b).digest()

// ---- Merkle tree per METHODOLOGY.md section 4/8: pair left-to-right, duplicate the last
// node when a level has odd length, hash keccak256(left || right) going up to one root. ----
export function merkleRoot(leaves) {
  if (!leaves.length) throw new Error('merkleRoot: no leaves')
  let level = leaves.slice()
  while (level.length > 1) {
    const next = []
    for (let i = 0; i < level.length; i += 2) {
      const left = level[i]
      const right = i + 1 < level.length ? level[i + 1] : level[i]
      next.push(keccak256(Buffer.concat([left, right])))
    }
    level = next
  }
  return level[0]
}
export function merkleProof(leaves, index) {
  let level = leaves.slice()
  let idx = index
  const path = []
  while (level.length > 1) {
    const next = []
    for (let i = 0; i < level.length; i += 2) {
      const left = level[i]
      const right = i + 1 < level.length ? level[i + 1] : level[i]
      if (i === idx || i + 1 === idx) {
        const isLeft = idx === i
        path.push({ sibling: isLeft ? right : left, isLeft })
        idx = Math.floor(i / 2)
      }
      next.push(keccak256(Buffer.concat([left, right])))
    }
    level = next
  }
  return path
}
export function merkleVerify(leaf, path, root) {
  let h = leaf
  for (const { sibling, isLeft } of path) h = isLeft ? keccak256(Buffer.concat([h, sibling])) : keccak256(Buffer.concat([sibling, h]))
  return h.equals(root)
}

// ---- AnchorRegistry.getBatch(bytes32) call data, for the on-chain anchor check. The
// selector is computed from our own keccak256, not copied from anywhere. ----
export function getBatchCallData(rootHex) {
  const selector = keccak256(Buffer.from('getBatch(bytes32)')).slice(0, 4).toString('hex')
  return '0x' + selector + rootHex.replace(/^0x/, '').padStart(64, '0')
}
