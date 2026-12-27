# Order dedup: which key tells a retry from a second order

Cite as: github.com/holistis/agent-receipt-verify, vectors/order-dedup, 2026-12-19.

## What this is

A seller that accepts paid requests has to decide, before it even looks at settlement,
whether an incoming request is a *new* order or a *retry* of one it already saw. Get
that wrong and either a buyer pays twice for one delivery, or two real orders collapse
into one. `settlement-pending` in this repository checks the next step (does a known
payment bind to a known order); this set checks the step before it (is this request the
same order as an earlier one).

## Where it comes from

x402-foundation/x402#2833 (StelarDigital's delivery-receipt attestation proposal),
14-19 December 2026. viftode4 and alexar76 built a truth table live in that thread: four
candidate dedup keys (content, nonce, order id, order id plus nonce) against three buyer
behaviours. Only one key passes all three. `src/order-dedup.mjs` runs that table as code
instead of leaving it as a comment thread.

## The three behaviours

- **A — two real orders, identical content.** Same resource, same answer, different
  orders, different authorization nonces. Must produce two effects: the buyer paid
  twice, so the buyer is owed two deliveries.
- **B — the same signed authorization resent.** A retried network call, not a new
  attempt. Must produce one effect.
- **C — the same order re-signed with a new nonce.** The buyer's first attempt expired
  before it settled, so they sign again. This is still one order. Must produce one
  effect.

## The four keys

| key | A | B | C |
|---|---|---|---|
| content | fails (1, not 2) | passes | passes |
| nonce | passes | passes | fails (2, not 1) |
| order id + nonce | passes | passes | fails (2, not 1) |
| **order id** | passes | passes | passes |

Content fails A because it cannot tell two real orders apart when their content matches.
Nonce, and order id plus nonce, both fail C for the same reason: a fresh nonce from a
legitimate retry looks like a brand new key, so the retry is billed as a second order.
Order id alone is the only key that survives all three, because it is the one value a
buyer is expected to keep stable across a retry and the one value two real orders are
expected not to share.

## Run it

    node src/order-dedup.mjs

Prints each vector, the effect count the recommended key (order id) produces, and
whether it matches what is expected. Exit code 0 when all vectors pass.

To check why a different key is wrong, call `telEffecten(verzoeken, sleutelNaam)` from
`src/order-dedup.mjs` with `'content'`, `'nonce'` or `'order-id+nonce'` instead: it
reproduces the failing cell of the table above.

## What this does not show

- This is a model of idempotency (same key counted once), not an implementation of a
  real seller. A real seller still has to generate, store and compare these keys
  correctly; a correct choice of key does not excuse a buggy implementation of it.
- It does not check where the order id comes from or whether it can be forged. A seller
  that accepts a buyer-supplied order id without binding it to anything the buyer cannot
  change (for example, a signed field) could still be tricked by a buyer who reuses
  someone else's order id. That binding question is outside this set.
- It does not model a hash-collision case, an order id reused by a second payer, or a
  race between two requests arriving at the same time with the same key.
- Both findings came from public comments on a live GitHub issue, not from running
  viftode4's or alexar76's own code. This set reimplements the table from the text and
  numbers in their comments, independently.
