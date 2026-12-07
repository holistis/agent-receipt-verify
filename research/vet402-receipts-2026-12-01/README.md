# vet402 purchase receipts of 2026-12-01, read from their documentation alone

Cite as: github.com/holistis/agent-receipt-verify, research/vet402-receipts-2026-12-01, 3 December 2026.

vet402 (KIZUNA Creation) buys from x402 sellers with its own wallets and publishes a signed receipt for every purchase, plus one root per day over that day's ledger, anchored on Base. This folder is an outside reading of the receipts of one UTC day, 2026-12-01: 167 receipts for 162 purchases (5 purchases have a second receipt that supersedes the first). It sorts what a stranger can check from what rests on vet402's own word. It is not a judgement of vet402's service.

## Who wrote this, and what we get from it

We are Tokenizen (github.com/holistis). We build tools in this field and may sell work in it, so we are not neutral. We wrote the checker from vet402's public documentation page (https://vet402.com/docs/receipts) without reading or running vet402's own checker. Our review rounds on this folder are our own; they are not outside verification. The numbers below come from the script in this folder, and the folder has a test that compares them with this text.

## Result

| Group | What we checked | Result |
|---|---|---|
| A. From public chain data | Settled payments on Base, Arbitrum and Celo that carry a transaction reference: a successful transaction with a Transfer of the receipt's token to pay_to for exactly amount_paid | 47 of 47 confirmed; payer matches in 47 of 47 |
| A. From public chain data | The day root of 2026-12-01 appears in the input of a successful transaction on Base. We did not check whose address sent it | yes (block time 2026-12-02T11:15:07Z; sent from 0xd9dee7e9382a73b365845cc8a989df26b2386354 to the same address) |
| B. From the receipts, the key file and the public day file | Ed25519 signature, receipt_sha256, terms_hash, and the line purchase-receipt:v1:<receipt_sha256> in the day file | 167 of 167 on each check, 167 of 167 on all five |
| B. From the receipts, the key file and the public day file | sha256 of prevRoot, a newline and the day file equals the published root; the previous day exists; the next day names this root | yes on all three |
| C. Rests on vet402's word | What each seller offered or refused as vet402 saw it (64 price_mismatch, 11 no_eligible_accept, 17 settle_failed, 4 delivered_no_receipt, 3 no_402, 1 over_cap, 1 payto_mismatch, 66 settled), and the delivery observation: status, response hash and timing (delivery filled on 66 receipts, response hash on 81) | not re-observable by a stranger |
| Not checked by us | 19 settled receipts on other networks: Solana 12, Stellar 3, XRPL 1, eip155:5042 3 (no transaction reference) | |

All 167 receipts are signed with one key (kid 33029d55879f679b).

## What this does not show

- That a signed receipt is true. A signature and an anchor show that vet402 wrote these values, that they did not change after the root was sealed, and when. They do not show that the seller offered or delivered what the receipt says. The response body is not published, only its hash and length.
- That a transaction belongs to the purchase it is listed under. We check that the transfer exists for that token, payee and amount. The link between that transaction and a particular request rests on the receipt.
- Anything about the 19 payments we did not check, about refusals (vet402 does not store network, payee, amount or expiry on a refused row), or about other days.
- Whose address sent the anchor transaction. We checked that the transaction succeeded and carries the root, not that its sender is vet402.
- Anything about vet402's verdict rules; we did not read or run them.
- That a day without a sealed root is covered. We read one sealed day.

## Reproduce

    node research/vet402-receipts-2026-12-01/reproduce.mjs --selftest
    node research/vet402-receipts-2026-12-01/reproduce.mjs --fetch=./vet402-data --day=2026-12-01
    node research/vet402-receipts-2026-12-01/reproduce.mjs --dir=./vet402-data --day=2026-12-01 --chain

Node standard library only (Node 20 or later).

- `--selftest` needs no network. It signs three synthetic receipts with a throwaway key and runs 45 proofs: 41 planted faults (a value changed, a field removed or added, a signature swapped, emptied or truncated, a wrong key, a line removed, swapped or duplicated in the day file, a neighbouring day on the wrong date, a transaction with another amount, recipient or token, an amount written in hex or with spaces) and 4 controls that must match. Every fault must turn the matching check red, and the untouched baseline must be green first. This runs in the test suite.
- `--fetch` downloads four public files (receipts of the day, key file, day file, anchor list), two seconds apart, with a user agent that names us.
- `--chain` makes about 50 public JSON-RPC calls (mainnet.base.org, arb1.arbitrum.io/rpc, forno.celo.org). It is not part of the test suite, because a public endpoint that is briefly down would turn a red build into a statement about our code.

`result-2026-12-01.json` is the output of the run on 3 December 2026, about 13:00 UTC by our clock (vet402's server stamped the second fetch 13:02:37Z), on files fetched that day. The files were fetched twice, 19 minutes apart; the receipts file, key file and day file were byte for byte the same. The anchor list carries a retrievedAt time, so its bytes differ between fetches; apart from that time its values were identical.

| File | Bytes | sha256 |
|---|---|---|
| receipts-2026-12-01.jsonl | 322795 | ec52b7ca63121cf9a90cba91673a677215e54a8547620aa8d8cca1d3bd6adb65 |
| vet402-keys.json | 178 | f6729a188eb80972106126a15846b367c6add290d623db6e1a37a9e91d0a8b0e |
| day-payload-2026-12-01.txt | 88048 | 95b61abd3d70aabeca399f7892729a67c088e0510b4ac6218951cf9a2e567013 |

We did not copy vet402's files into this repository: the receipts name seller hostnames, and this reading names no seller. The receipts and anchor data are published by vet402 under CC BY 4.0 ("KIZUNA Creation. vet402 observatory ledger anchors", https://vet402.com/api/v1/observatory/anchors).

## Corrections

If a line here is wrong, tell us the line and we correct it the same day, with the old text left visible. vet402 or any other party named here can ask us to change or remove this folder.

## Files

- reproduce.mjs: the checker and its command line
- selftest.mjs: the planted-fault proof
- result-2026-12-01.json: the output of the run on 3 December 2026
