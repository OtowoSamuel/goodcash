# Partner API changelog

The API is versioned in the path (`/v1`). Within `v1` we only add things (new fields, endpoints, event types,
error codes); we never remove or rename them. Ignore fields you don't know. Breaking changes get a new version.

## v1 (unreleased)

- **26 Dec 2026: no usernames on the burn or zero address.** Addresses nobody controls never have a username, and a
  lookup never returns one for them (thanks to GoodBuild for spotting `0x...dEaD`). The usernames page now says plainly
  that a username alone doesn't prove a real person: check `verified`.
- **25 Dec 2026: usernames.** `GET /v1/usernames/{name}` and `GET /v1/usernames?wallet=0x...` turn a GoodCash username
  into the wallet to pay, and back, with `verified` for live keys. Pay rewards to `@name` instead of asking for an
  address. See [Pay rewards to a username](usernames.md).
- **25 Dec 2026: we pay the network fee.** If the customer's wallet doesn't hold enough CELO, GoodCash now sends just
  enough to it when you create a live cash out, before the customer signs. Nothing to change on your side: cash outs
  that used to fail with "not enough CELO" now go through. New field `networkFee` on `POST /v1/cashouts`
  (`sent`, `enough` or `not_covered`), and `coveredByGoodCash` on `GET /v1/network-fee` (with `enough: true`, so the SDK
  carries on). For GoodDollar-verified people, one fee at a time until it is used for a cash out, while the free network
  fee runs (until 31 Jan 2027).
- **24 Dec 2026: send to the bank again.** When a bank can't be paid, the money comes back to the wallet; the customer
  can now send it again with one confirmation, to the same or a new bank, with no GoodCash fee. `GET /v1/cashouts/came-back`,
  `POST /v1/cashouts/{id}/resend`, field `resendOf`, error codes `not_refunded`, `nothing_to_send`, `already_sent`.
  SDK 0.3.0 `cameBack`, `sendAgain`, `createResend`, `signResend`; React 0.2.4 shows it in `<CashOutFlow />` and adds
  `useCameBack`. See [When a bank can't be paid](send-again.md).
- **18 Dec 2026: top-ups need no signature.** The G$ or CELO now arrives in the customer's wallet by itself. The USDC
  permit, the "Get my G$" step and the signing bridge are gone. For a top-up, `signer` and `signTypedData` are ignored;
  pass only `wallet` to skip the connect step. Nothing else changes: same events, same webhooks.
- Endpoints: `partner`, `limits`, `banks`, `banks/verify`, `quote`, `network-fee`, `cashouts` (create, list, get,
  report transaction), `test/cashouts/{id}/simulate`, `webhooks` (get, set, test).
- Events: `cashout.paid`, `cashout.failed`, `cashout.refunded`, `cashout.expired`, `cashout.delayed`, `cashout.test`.
- Naira in (top-ups), switched on per partner: `topup/quote`, `topups` (create, get, list); events `topup.paid_in`,
  `topup.delivered`, `topup.failed`; error code `topups_not_enabled`; `widget.js` option `flow: 'topup'`; SDK `topUpQuote`,
  `createTopUp`, `getTopUp`, `listTopUps`, `watchTopUp`; React `<TopUpButton />`. Customers' ID details never pass through
  partners or `/v1`.
- Top-ups for apps that already hold the customer's wallet (email sign-in wallets such as Magic, Privy, Thirdweb): pass
  `wallet` and a `signer` (EIP-1193 provider) or `signTypedData` to `GoodCash.open` / `<TopUpButton />`, and the customer is not
  asked to connect again. `widget.js` 0.4.0 (unreleased) signs only a USDC permit on Base from that wallet; the hosted page
  checks the signature came from it. Not available in `redirect` mode. The signing request carries `orderId` and `maxUsdc`
  (the most the order may convert); `signTypedData` receives them as a second argument and `widget.js` refuses a larger
  amount. Relay's two approval contracts are now published (top-ups quickstart); changes to them come with at least 7 days'
  notice here. `GoodCash.version` is `0.4.0`.
- Packages: `@goodcash/sdk` 0.2.2, `@goodcash/react` 0.2.1, `widget.js` 0.4.0. See [Updating](README.md#updating).
- 28 Nov 2026: a customer whose first GoodDollar check (3 days) ran out gets a `not_verified` message that says to verify
  once more, instead of "only needs to be done once". Same code; only the `message` text changed. `not_verified` and
  `verification_unavailable` are now listed in [Errors](errors.md).
- 28 Nov 2026: `@goodcash/sdk` 0.2.2 adds `balanceG(wallet)`. `@goodcash/react` 0.2.1 and `widget.js` show the customer's
  G$ balance on the amount step with a "Use all" link, and will not go on with more than the wallet holds. The minimum
  (`quote.minimumG`) now matches goodcash.xyz (about 5,050 G$), raised by any partner fee.
