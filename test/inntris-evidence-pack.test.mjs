import { test } from 'node:test'
import assert from 'node:assert/strict'
import { controleerManifest } from '../src/inntris-evidence-pack.mjs'

// Echte vaste tekst, letterlijk de bijlage uit Ronald se mail van 14 dec 2026 (ronald@inntris.com,
// "Re: A question about how your evidence gets checked"), een test fixture volgens Inntris zelf,
// geen productiedata. Over meerdere regels voor de regel-lengte-guardrail (max 400 tekens); de
// witruimte verandert de inhoud niet, parseJsonStrict/jcs negeren die net als elke JSON-lezer.
const RONALD_MANIFEST = `{
  "custody_event_count": 2,
  "files": [
    {"path": "METHODOLOGY.md", "sha256": "3bac8adcd1bf523c55eef1e435c8b4ef244485907a5cc1e6bc4f041f1d3f6056", "size_bytes": 12246},
    {"path": "custody_log.json", "sha256": "4a18399182fee744f40f72aea9301bc2e9fa95fb4df99edfd05b64319fd93ab8", "size_bytes": 603},
    {"path": "evidence/demo-policy.json", "sha256": "a91197f9d99d8299518b59528baa72a662003a39d9bf03a9584b30d9fd5d2aca", "size_bytes": 63},
    {"path": "proofs/11111111-1111-4111-8111-111111111111.json", "sha256": "241fa31ec4c47e31916529a191c8894cd9e4bc759ee732e81d0495e26d685619", "size_bytes": 151},
    {"path": "receipts/11111111-1111-4111-8111-111111111111.json", "sha256": "ea9ccda9d7595d28de293a25ef9538b696cb5a4bd88bfffc6635a9be97f55eda", "size_bytes": 640},
    {"path": "verify_pack.py", "sha256": "07cbe5bd2a0a2807f3baecc6bd09d40ebdfa3fe510c44b927bb0aa4c8f984d98", "size_bytes": 26221}
  ],
  "format": "inntris-evidence-pack",
  "format_version": "1.0",
  "hash_scheme": {
    "file_leaves": "sha256",
    "manifest_hash": "sha256 over RFC 8785 (JCS) canonical manifest bytes",
    "merkle_interior": "keccak256 (matches AnchorRegistry.sol)",
    "signature": "Ed25519 over the canonical manifest bytes"
  },
  "notes": "Test fixture only. No production data, execution or on-chain settlement.",
  "pack_name": "inntris-synthetic-parser-sample",
  "snapshot_time": "2026-12-12T00:00:00Z"
}`

test('Ronald se echte test-manifest (14 dec) is structureel GROEN en geeft een vaste manifest_hash', () => {
  const r = controleerManifest(RONALD_MANIFEST)
  assert.equal(r.ok, true)
  assert.deepEqual(r.fouten, [])
  assert.equal(r.dubbeleSleutel, false)
  // Zelfde sha256(JCS(manifest)) als hun eigen verify_pack.py zou geven (json.dumps(payload,
  // sort_keys=True, separators=(",", ":")) -- regel voor regel vergeleken op 14 dec 2026).
  assert.equal(r.manifestHash, '2ad05b20b5a78a6bbebf1f11eda1659a0f85b04bce979019eb74e07883403392')
})

test('test de tester: een dubbele sleutel in de rauwe tekst wordt gevangen (JSON.parse zou hem stil negeren)', () => {
  const metDubbel = RONALD_MANIFEST.replace('"format_version": "1.0"', '"format_version": "1.0", "format_version": "9.9"')
  const r = controleerManifest(metDubbel)
  assert.equal(r.ok, false)
  assert.equal(r.dubbeleSleutel, true)
  assert.ok(r.fouten.some((f) => /dubbele sleutel/.test(f)))
})

test('test de tester: een stilletjes afgezwakt hash_scheme-veld wordt gevangen', () => {
  const afgezwakt = RONALD_MANIFEST.replace('"keccak256 (matches AnchorRegistry.sol)"', '"keccak256"')
  const r = controleerManifest(afgezwakt)
  assert.equal(r.ok, false)
  assert.ok(r.fouten.some((f) => /merkle_interior wijkt af/.test(f)))
})

test('test de tester: een niet-UUID-bestandsnaam onder receipts/ wordt gevangen', () => {
  const fouteNaam = RONALD_MANIFEST.replace('receipts/11111111-1111-4111-8111-111111111111.json', 'receipts/niet-een-uuid.json')
  const r = controleerManifest(fouteNaam)
  assert.equal(r.ok, false)
  assert.ok(r.fouten.some((f) => /is geen UUID/.test(f)))
})

test('een ongeldig sha256 (verkeerde lengte) in een file-entry wordt gevangen', () => {
  const fouteHash = RONALD_MANIFEST.replace('"sha256": "3bac8adcd1bf523c55eef1e435c8b4ef244485907a5cc1e6bc4f041f1d3f6056"', '"sha256": "te-kort"')
  const r = controleerManifest(fouteHash)
  assert.equal(r.ok, false)
  assert.ok(r.fouten.some((f) => /geen geldige 64-char hex sha256/.test(f)))
})

test('ontbrekend verplicht topveld wordt gevangen', () => {
  const zonderFormat = RONALD_MANIFEST.replace('"format": "inntris-evidence-pack",', '')
  const r = controleerManifest(zonderFormat)
  assert.equal(r.ok, false)
  assert.ok(r.fouten.some((f) => /mist verplicht veld "format"/.test(f)))
})

test('ongeldige JSON geeft een duidelijke fout, geen crash', () => {
  const r = controleerManifest('{ niet geldige json')
  assert.equal(r.ok, false)
  assert.equal(r.manifestHash, null)
  assert.ok(r.fouten[0].includes('geen geldige JSON'))
})
