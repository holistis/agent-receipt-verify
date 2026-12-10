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
(`known-answer-body-duplicate-keys-hashed-as-bytes`). This directory adds the other two:

- `known-answer-body-lone-surrogate-escaped-safely`: a string containing an unpaired UTF-16
  surrogate. ECMAScript's well-formed `JSON.stringify` (RFC 8785 Section 3.2.2.3's "Note 2"
  enhancement) re-escapes it as `\ud800` in the canonical text rather than refusing it.
- `known-answer-body-number-overflow-serializes-as-null`: a number like `1e999` parses to
  `Infinity`, which `JSON.stringify` writes as the literal `null`.

Both are verified by two separately written implementations: this repository's own
canonicalizer (`src/canonical-request.mjs`) and `interop/python/verify_known_answers.py`
(Rachel/ruiruii's Python-standard-library-only checker, also used by the 22 frozen and 8 extra
vectors). Run `npm run interop-parse-boundary`.

## What is deliberately not here

The third category, an integer whose JSON literal is not exactly representable as an IEEE-754
double (for example `9007199254740993`, one past 2^53), is not a known-answer pair in this
directory. Building the first two pairs surfaced two real defects in the Python checker, both
fixed on 2026-12-10 in the same change that added these vectors:

- It crashed with `UnicodeEncodeError` on the lone-surrogate input (its string serializer did
  not implement RFC 8785's Note 2 escaping).
- It crashed with `OverflowError` on the overflow input (`int(Infinity)` is undefined).

The third category is different in kind, not a crash: `json.loads` in Python parses an integer
literal into Python's own arbitrary-precision `int`, with no rounding at all, while JSON.parse
in JavaScript represents every number as a double and rounds silently. For `9007199254740993`
specifically, that input is not exactly representable as a double at all (RFC 8785 requires
I-JSON input, Section 3.1), so JavaScript's rounded answer is the one RFC 8785 actually asks
for and the Python checker's exact answer is simply non-conformant there, not a defensible
alternative reading.

A sharper, still-real case is an integer that IS exactly representable as a double but far
outside the safe integer range, for example `2**68` = `295147905179352825856`. RFC 8785
Appendix B note (2) names this exact situation: ECMAScript's shortest-round-trip serialization
of that double prints `295147905179352830000`, a different digit string than the integer that
was written, even though both denote the identical double. Python's plain `int` preserves the
original digits instead. Two implementations that each look correct in isolation produce
different canonical bytes, and therefore different hashes, for byte-identical input. RFC 8785
itself already names this (Section 3.1's recommendation and Appendix D's requirement to wrap
such numbers as JSON strings), so this is not a new gap in the specification, it is a
conformance gap in this repository's Python reference checker: it has no handling at all for
numbers outside the safe range, whether or not they are exactly representable.

Fixing that needs its own change, not a quick `float()` cast patched in under time pressure:
deciding the accepted input domain, matching ECMAScript's exact serialization algorithm, and
deciding whether an out-of-domain number is rejected or rounded, all checked against RFC 8785's
own examples. Flagged here, not fixed here, the same way other known limits in this repository
are documented rather than silently patched.

## Cite

Ouadoudi, A. (holistis). Parse-boundary test vectors for x402 section 5.5. agent-receipt-verify,
2026. https://github.com/holistis/agent-receipt-verify/tree/main/vectors/attempt-identity-parse-boundary
