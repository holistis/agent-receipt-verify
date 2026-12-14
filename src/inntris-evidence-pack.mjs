// Structuurcontrole van een Inntris evidence-pack manifest.json, rechtstreeks uit hun
// gepubliceerde METHODOLOGY.md (github.com/Inntris/inntris-verify), niet uit hun
// verify_pack.py gekopieerd.
//
// Hergebruikt jcs() uit inntris-primitives.mjs -- NIET de generieke jcs() uit
// canonical-request.mjs, die voor x402-aanvraag-canonicalisatie is geschreven. De
// Inntris-versie is specifiek tegen RFC 8785 zelf bewezen (inntris-primitives.test.mjs: het
// officiele section 3.2.2/3.2.3-voorbeeld, alle 24 rijen van Appendix B, NaN/Infinity/lone-
// surrogate-afwijzing) -- eerst vergeten te gebruiken (14 dec, koning vroeg terecht "heb je
// onze tools gebruikt of gewoon je eigen getal"), toen gecorrigeerd, en was aanvankelijk nog
// onder research/ begraven (promoted naar src/ dezelfde beurt, zie inntris-primitives.mjs se
// eigen koptekst). parseJsonStrict() komt wel uit canonical-request.mjs: dat is een
// generieke, elders al geteste JSON-lezer, geen Inntris-specifieke primitief, dus daar is
// hergebruik over repo-grenzen heen wel juist.
//
// Aanleiding (14 dec 2026): Ronald (Inntris, een ontwerppartner-kandidaat) stuurde een
// los manifest.json zodat wij onze lezer tegen de echte vorm konden testen voor hij het
// volledige BLOCK/REQUIRE_APPROVAL-rapport bouwt. Controleert ALLEEN de vorm van het
// manifest (verplichte velden, hash_scheme-tekst, file-entry-vorm, UUID-namen onder
// receipts/proofs) en herberekent de manifest_hash; controleert NIET de echte
// bestandsinhoud (geen sha256-herberekening op bestanden) en NIET de Ed25519-handtekening
// (die vraagt manifest.sig.json en een publieke sleutel, geen van beide meegestuurd -- de
// primitieven daarvoor (ed25519VerifyRawHex, merkleVerify) staan al klaar in
// research/inntris-pack-2026-12-11/primitives.mjs voor zodra dat er wel is).
import { createHash } from 'node:crypto'
import { parseJsonStrict } from './canonical-request.mjs'
import { jcs } from './inntris-primitives.mjs'

const VERWACHT_HASH_SCHEME = {
  file_leaves: 'sha256',
  manifest_hash: 'sha256 over RFC 8785 (JCS) canonical manifest bytes',
  merkle_interior: 'keccak256 (matches AnchorRegistry.sol)',
  signature: 'Ed25519 over the canonical manifest bytes',
}

/**
 * @param {string} manifestTekst - de rauwe tekst van manifest.json, NIET een al-geparset object
 *   (parseJsonStrict heeft de tekst nodig om dubbele sleutels te zien, die JSON.parse stil negeert).
 * @returns {{ ok: boolean, fouten: string[], manifestHash: string | null, dubbeleSleutel: boolean }}
 */
export function controleerManifest(manifestTekst) {
  const fouten = []
  let manifest
  let dubbeleSleutel = false
  try {
    const gelezen = parseJsonStrict(manifestTekst)
    manifest = gelezen.value
    dubbeleSleutel = gelezen.duplicate
  } catch (e) {
    return { ok: false, fouten: [`manifest.json is geen geldige JSON: ${e.message}`], manifestHash: null, dubbeleSleutel: false }
  }
  if (dubbeleSleutel) fouten.push('manifest.json bevat een dubbele sleutel (JSON.parse zou dit stil negeren, fail-closed)')

  for (const veld of ['format', 'format_version', 'pack_name', 'snapshot_time', 'files', 'hash_scheme']) {
    if (!(veld in manifest)) fouten.push(`manifest mist verplicht veld "${veld}"`)
  }

  for (const [k, v] of Object.entries(VERWACHT_HASH_SCHEME)) {
    if (manifest.hash_scheme?.[k] !== v) {
      fouten.push(`hash_scheme.${k} wijkt af van METHODOLOGY.md: "${manifest.hash_scheme?.[k]}" != "${v}"`)
    }
  }

  if (Array.isArray(manifest.files)) {
    for (const [i, f] of manifest.files.entries()) {
      const label = `files[${i}] (${f?.path ?? '?'})`
      for (const veld of ['path', 'sha256', 'size_bytes']) {
        if (!(veld in (f ?? {}))) fouten.push(`${label} mist verplicht veld "${veld}"`)
      }
      if (f?.sha256 && !/^[0-9a-f]{64}$/.test(f.sha256)) fouten.push(`${label}.sha256 is geen geldige 64-char hex sha256: "${f.sha256}"`)
      if (typeof f?.size_bytes !== 'number' || f.size_bytes <= 0) fouten.push(`${label}.size_bytes is geen positief getal: ${f?.size_bytes}`)
      if (f?.path && /^(receipts|proofs)\//.test(f.path)) {
        const naam = f.path.split('/')[1]?.replace(/\.json$/, '')
        if (!/^[0-9a-f-]{36}$/.test(naam ?? '')) fouten.push(`${label}: bestandsnaam onder receipts/proofs is geen UUID`)
      }
    }
  } else {
    fouten.push('manifest.files is geen lijst')
  }

  const manifestHash = createHash('sha256').update(jcs(manifest), 'utf8').digest('hex')

  return { ok: fouten.length === 0, fouten, manifestHash, dubbeleSleutel }
}
