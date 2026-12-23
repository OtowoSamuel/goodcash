# Changelog

All notable changes to `@goodcash/sdk`. This package follows [semantic versioning](https://semver.org).

## 0.3.0

- Send to the bank again. When a bank can't be paid, the money comes back to the wallet. `cameBack(wallet)` lists those
  cash outs (last 30 days). `sendAgain({ id, wallet, signer, recipient? })` sends the money to the same bank, or a new
  one, with one confirmation. No GoodCash fee on a send again (`fees` is empty). `createResend` and `signResend` split it in two, so you can show the new amount first.
- `assertSafeResend`: before the wallet is asked, checks that the transaction is one transfer of dollars (USDT) on Celo
  to the payout address, for no more than the wallet holds and no more than came back.
- New error codes `not_refunded`, `nothing_to_send`, `already_sent`. `CashOut.resendOf` is set on a send again.
- Exports `checkResendTransaction`, `USDT` and the types `CameBack`, `CreatedResend`, `MaskedBank`.

## 0.2.3

- `updateAllowedOrigins(origins)`: change the sites your publishable key works on yourself (secret key only).
- `rotatePublishableKey()`: get a new publishable key for your secret key's mode, shown once (secret key only). Your
  secret key does not change; to replace a secret key, contact GoodCash.
- `partner()` now includes `allowedOrigins`.

## 0.2.2

- `balanceG(wallet)`: the G$ a wallet holds right now, read from Celo (null with a test key).

## 0.2.1

- `cashOut()` and `assertSafeTransaction()` now work out the amount that will leave the wallet from the amount you asked for
  (exported as `gToWei`), and refuse a server answer whose order or transaction debits anything else, even if the answer
  agrees with itself. Nothing changes for normal use. Amounts must be plain G$ amounts with at most 6 decimals.

## 0.2.0

Naira in (top-ups). Cash out is unchanged.

- `topUpQuote`, `createTopUp`, `getTopUp`, `listTopUps`, `watchTopUp`. Top-ups run on the hosted page; the customer's ID
  details are typed only there and never pass through your app or this package.
- Top-up webhook events `topup.paid_in`, `topup.delivered`, `topup.failed` (same signature check as cash outs).
- Live top-ups are switched on per partner by GoodCash; test mode needs no switch.

## 0.1.0 (unreleased)

First release.

- `GoodCash` client: `partner`, `limits`, `banks`, `verifyAccount`, `quote`, `networkFee`, `createCashOut`,
  `reportTransaction`, `getCashOut`, `listCashOuts`, `simulate` (test keys), `watchCashOut`.
- `cashOut()`: create, check, sign, report in one call, for EIP-1193 wallets, viem WalletClients and send functions.
- Safety check before signing (`assertSafeTransaction`), router pinned in the SDK.
- Lost wallet reply recovery: finds the payment on chain before reporting anything.
- `@goodcash/sdk/server`: `verifyWebhook` (HMAC-SHA256, 5-minute replay window).
