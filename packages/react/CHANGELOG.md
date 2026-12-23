# Changelog

## 0.2.4

- `<CashOutFlow />`: when a bank can't be paid, it shows "Your bank couldn't be paid" and, once the money is back,
  a "Send to my bank again" button. Next time cash out opens, it shows "Your ₦… cash out wasn't paid" at the top.
  The customer can keep the same bank or change it, and confirms once in their wallet. No GoodCash fee (shown as Free).
- `useCameBack(wallet)` hook for your own screens.
- Theme tokens `warn` and `warnLine` (the yellow card).
- Needs `@goodcash/sdk` 0.3.0.

## 0.2.3

- `<CashOutFlow />` wording: "You get" with "At least ₦…" below it (was "You get about"), and "The smallest cash out is …"
  (was "is about"). No code or prop changes.

## 0.2.2

- `<TopUpButton />`: a top-up needs no signature any more (the G$ or CELO arrives in the wallet by itself), so `signer`
  and `signTypedData` are ignored and marked deprecated. Pass only `wallet` to skip the connect step.

## 0.2.1

- `<CashOutFlow />` shows the wallet's G$ balance on the amount step with a "Use all" link, and will not go on when the
  amount is more than the wallet holds. New hook `useBalance(wallet)`. Requires `@goodcash/sdk` 0.2.2.

- `<TopUpButton />` takes `wallet`, `signer` and `signTypedData`: an app that already has the customer's wallet can sign the
  one top-up approval itself, so the customer is not asked to connect a wallet a second time. `signTypedData` also receives
  `{ orderId, maxUsdc, wallet }` so it can refuse any amount above the order's maximum.

## 0.2.0

- `<TopUpButton />`: opens the hosted "add G$ or CELO with naira" flow. Requires `@goodcash/sdk` 0.2.0.

## 0.1.0 (unreleased)

First release: `GoodCashProvider`, `CashOutButton` (accessible dialog), `CashOutFlow`, hooks `useQuote`,
`useBanks`, `useVerifyAccount`, `useCashOut`, `useCashOutStatus`, theming with light/dark/auto.
