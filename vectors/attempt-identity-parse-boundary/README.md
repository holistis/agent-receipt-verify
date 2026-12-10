# Parse-boundary vectors for attempt-identity

The 73 vectors in `vectors/attempt-identity/` (and the 8 in `vectors/attempt-identity-extra/`)
carry already-parsed objects. A collision that only exists in the raw wire bytes, before
anything parses them, can never be shown by a vector of that shape. zambodotdev named this in
[x402-foundation/wg-identity#61](https://github.com/x402-foundation/wg-identity/issues/61) on
2026-12-09, against `corpora/jcs-byte-vectors/cases.json` (probityai/agent-evidence-vectors),
which lists three categories that are not refused by a JSON parser but still change shape
between it and the raw bytes: duplicate member names, lone surrogates, and numbers outside the
safe double range.

Duplicate member names already had a known-answer pair in `vectors/attempt-identity/`
(`known-answer-body-duplicate-keys-hashed-as-bytes`). This directory adds the other two, the
second as two pairs because it covers two different phenomena:

- `known-answer-body-lone-surrogate-escaped-safely`: a string containing an unpaired UTF-16
  surrogate. ECMAScript's well-formed `JSON.stringify` (RFC 8785 Section 3.2.2.3's "Note 2"
  enhancement) re-escapes it as `\ud800` in the canonical text rather than refusing it.
- `known-answer-body-number-overflow-serializes-as-null`: a number like `1e999` parses to
  `Infinity`, which `JSON.stringify` writes as the literal `null`.
- `known-answer-body-integer-precision-loss-rounds-silently`: an integer whose JSON literal is
  not exactly representable as a double (`9007199254740993`, one past 2^53) rounds to the
  nearest one that is.
- `known-answer-body-large-integer-reformats-as-shortest-roundtrip`: an integer that IS exactly
  representable as a double but far outside the safe range (`2**68`) keeps its exact value, but
  ECMAScript's shortest-round-trip serialization prints different digits for it than the ones
  that were written. RFC 8785 Appendix B note (2) names this exact magnitude.

All four pairs are verified by two separately written implementations: this repository's own
canonicalizer (`src/canonical-request.mjs`) and `interop/python/verify_known_answers.py`
(Rachel/ruiruii's Python-standard-library-only checker, also used by the 22 frozen and 8 extra
vectors). Run `npm run interop-parse-boundary`.

## What building these found

Two crashes, both in the Python checker, not in this repository's own code:

- `UnicodeEncodeError` on the lone-surrogate input: its string serializer did not implement RFC
  8785's Note 2 escaping.
- `OverflowError` on the overflow input: `int(Infinity)` is undefined.

A third, subtler defect, found only once the first two were fixed and the last two pairs were
attempted: the checker's number serializer special-cased any integer-valued float under 1e21 by
converting to Python's exact, arbitrary-precision `int` and formatting that. Correct up to 2^53,
wrong for any larger integer-valued double, because ECMA-262 Number::toString picks the
*shortest* decimal string that round-trips to the same double, not the exact digits, once the
gap between adjacent doubles exceeds 1. `json.loads` also parsed every integer literal into that
same exact, unbounded Python `int`, with no rounding at all, unlike JavaScript's `JSON.parse`,
which represents every number as a double.

Both are fixed, on 2026-12-10, in the same change that added these vectors:

- `json.loads` is now called with `parse_int=float`, so every JSON number, integer literal or
  not, becomes a double before anything serializes it, the same rounding `JSON.parse` applies.
- The number serializer now implements ECMA-262 Number::toString directly: it takes the correct
  shortest-round-trip digits from Python's own `repr()` (which has used that algorithm since
  Python 3.1) and reformats them under ECMA-262's exact notation rules, rather than trusting
  Python's own choice of notation or taking the flawed integer shortcut.

Before trusting that reimplementation, it was checked against real JavaScript's
`Number.prototype.toString()` on 370 systematically generated values: the bases 0, 1, 2, 5, 7,
9, 10, 21, 100, 999, 1000, 123456, and integers around 2^53, 2^62, 2^63, 2^64, 2^68, each also
negated, perturbed, divided by three, and scaled; a sweep of powers of ten from 1e-310 to 1e306
in steps of 7, each with three different mantissas; and `Number.MIN_VALUE`, `Number.MAX_VALUE`,
`Number.EPSILON`, 1/3, and pi. Zero differences.

RFC 8785 itself already names and addresses the large-integer case (Section 3.1's
recommendation and Appendix D's requirement to wrap such numbers as JSON strings when exactness
matters), so this was a conformance gap in this repository's Python reference checker, not a new
gap in the specification.

## Cite

Ouadoudi, A. (holistis). Parse-boundary test vectors for x402 section 5.5. agent-receipt-verify,
2026. https://github.com/holistis/agent-receipt-verify/tree/main/vectors/attempt-identity-parse-boundary
