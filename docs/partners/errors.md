# Error codes

Every error has a stable `code`, a plain `message` you can show customers, and sometimes a `detail` for you.
API errors look like `{ "error": { "code": "...", "message": "...", "detail": "..." } }`; the SDK throws `GoodCashError`
with the same fields plus `status` and `requestId`.

| Code | HTTP | What it means | What to do |
| --- | --- | --- | --- |
| `invalid_request` | 400 | A field is missing or malformed (`detail` names it) | Fix the request |
| `amount_too_small` | 400 | Below the minimum after fees | Show `quote.minimumG` |
| `amount_too_large` | 400 | Above the per-cash-out maximum | Use `/v1/limits` |
| `insufficient_balance` | 400 | The wallet holds less G$ than asked | Lower the amount |
| `fee_mismatch` | 409 | Fee changed since the quote you showed | Get and show a new quote |
| `price_unavailable` | 503 | Today's naira price could not be read, usually because our payout partner has no naira liquidity on Celo for a while | Nothing was sent. Show "Cash out is paused for now" and retry every minute; see [Is cash out working?](#is-cash-out-working) |
| `cashout_paused` | 503 | GoodCash paused cash outs | Nothing was sent; retry later |
| `bank_account_not_found` | 400 | Name check failed | Ask the user to check bank and number |
| `needs_network_fee` (SDK) | - | Wallet lacks CELO for the network fee; `data` has `needCelo`, `haveCelo` | Rare since 25 Dec 2026: GoodCash sends the CELO for verified people while the free network fee runs. Otherwise ask the user to top up CELO |
| `wallet_rejected` (SDK) | - | The user cancelled in their wallet | Nothing was sent |
| `wrong_network` (SDK) | - | Wallet would not switch to Celo | Ask the user to switch |
| `no_wallet` (SDK) | - | No signer for a live cash out | Connect a wallet |
| `unsafe_transaction` (SDK) | - | The transaction failed the check before signing | Nothing was sent; retry; contact GoodCash if repeated |
| `order_expired` (SDK) | - | The payout window was about to close | Retry |
| `price_moved` (SDK) | - | The network refused before signing | Nothing was sent; retry |
| `uncertain` (SDK) | - | Wallet lost its reply and no payment was found yet; `data.cashOutId` | **Do not retry.** Tell the user to check history; poll `getCashOut` |
| `pending_confirmation` (SDK) | - | Sent, not confirmed yet | **Do not retry.** Keep watching |
| `transaction_mismatch` | 400 | Reported transaction is not this cash out | Report the right hash |
| `idempotency_conflict` | 409 | Same Idempotency-Key, different body | Use a new key per attempt |
| `idempotency_in_progress` | 409 | The same request is still being set up | Wait a few seconds, then repeat the same request (same key): you get the same cash out, never a second one |
| `rate_limited` | 429 | Too many requests | Back off |
| `unauthorized` | 401 | Missing/unknown key | Check the key |
| `partner_disabled` | 403 | Your account is switched off | Contact GoodCash |
| `forbidden_origin` | 403 | Publishable key used from a site/app not on your list | Add it yourself with `PATCH /v1/partner` (secret key). Include both `https://site` and `https://www.site` if you use both |
| `secret_key_in_browser` | 403 | Secret key sent from a browser | Use the publishable key there |
| `secret_key_required` | 403 | Endpoint needs the secret key | Call it from your server |
| `test_mode_only` | 400 | Simulation with a live key | Use a test key |
| `not_found` | 404 | No such cash out (for this key and mode), or no such username | Check the id and mode; for a username, pay the wallet address instead |
| `webhook_not_configured` | 400 | Test send without a URL | `PUT /v1/webhooks` first |
| `not_verified` | 403 | Only GoodDollar-verified people can cash out (live mode). The `message` says whether to verify for the first time or verify once more, because GoodDollar's first check lasts only 3 days | Show the `message` and a button to https://wallet.gooddollar.org; nothing was sent |
| `verification_unavailable` | 503 | GoodDollar verification could not be read on Celo | Nothing was sent; retry shortly |
| `topups_not_enabled` | 403 | Live top-ups are not switched on for your account | Ask GoodCash to enable them (test mode needs no switch) |
| `not_refunded` | 409 | Send again on a cash out that was not sent back | Nothing to do; see [When a bank can't be paid](send-again.md) |
| `nothing_to_send` | 409 | The money that came back is no longer in the wallet | Nothing was sent; show the `message` |
| `already_sent` | 409 | This cash out was already sent again | Follow the new cash out (`cameBack` gives `resentId`) |
| `invalid_signature` (server helper) | - | Webhook failed verification | Reject it (400) |
| `unavailable` / `network_error` | 503 / - | Temporary problem | Retry with back-off |

## Is cash out working?

Sometimes our payout partner runs out of naira liquidity on Celo for a while. Quotes and limits then return
`price_unavailable` (503) and no cash out can start, so no G$ moves. You can check the current state at any time,
without a key:

```
GET https://api.goodcash.xyz/health
```

```json
{ "ok": true, "service": "goodcash-orders", "version": "1.0.0", "payouts": "down", "payoutsSince": "2026-12-02T07:10:00.000Z" }
```

| `payouts` | What it means | What to show |
| --- | --- | --- |
| `ok` | Naira payouts work for normal amounts | Nothing extra |
| `low` | Small cash outs work, larger ones may not get a price | Nothing extra; a big cash out may get `price_unavailable` |
| `down` | No naira price on Celo right now | "Cash out is paused for now. Your G$ is safe in your wallet." and retry every minute |

GoodCash checks this every 10 minutes and is alerted on every change. `payoutsSince` is when the current state began.
It comes back on its own; you don't need to change anything.

