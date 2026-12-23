# When a bank can't be paid

Sometimes the bank refuses a payout: a wrong account number, a closed account, or a bank that is down. The cash out
ends `refunded` (webhook `cashout.refunded`) and the money comes back to the customer's wallet within a few minutes.
It comes back as dollars (USDT on Celo), not G$, because the G$ was already changed before the bank was paid.

The customer doesn't need to start again. They can send that money to their bank again, to the same bank or a new
one, with one confirmation in their wallet. GoodCash charges no fee for it.

## With `<CashOutFlow />` or `<CashOutButton />` (`@goodcash/react` 0.2.4 or later)

Nothing to build. Pass `wallet` (or let the customer connect) and the flow:

- shows "Your bank couldn't be paid" with a **Send to my bank again** button once the money is back, and
- shows "Your ₦… cash out wasn't paid" on the first screen the next time the customer opens cash out (for 30 days).

The hosted widget (`widget.js`, pay.goodcash.xyz) does the same.

## With the SDK (`@goodcash/sdk` 0.3.0 or later)

```ts
const back = await goodcash.cameBack(wallet);          // cash outs whose money came back, last 30 days
const item = back.find((c) => c.canResend);
if (item) {
  // item.naira: what the first cash out was for. item.bank: { institutionName, last4, accountName: 'ADA O.' }
  const { cashOut } = await goodcash.sendAgain({ id: item.id, wallet, signer });
  goodcash.watchCashOut(cashOut.id, (c) => console.log(c.status)); // processing, then paid
}
```

To show the new amount before the customer confirms, split it in two:

```ts
const ready = await goodcash.createResend({ id: item.id, wallet });   // ready.receive.naira, ready.bank, ready.fees
// ...customer taps Confirm...
await goodcash.signResend(ready, { wallet, signer });
```

Pass `recipient: { bankCode, accountNumber, accountName }` to `sendAgain` or `createResend` to send it to a different
bank (check the name with `verifyAccount` first, as for any cash out).

Before the wallet is asked, the SDK checks the transaction is one transfer of dollars on Celo to the payout address,
for no more than the wallet holds and no more than came back. Anything else is refused with `unsafe_transaction`.

`canResend` is false, with a `reason`, when:

| `reason` | What it means |
| --- | --- |
| `moved` | The money is no longer in the wallet (the customer spent or moved it) |
| `too_small` | What came back is below the smallest payout after fees |
| `already_sent` | It was already sent again (`resentId` is the new cash out) |

## With the API

`GET /v1/cashouts/came-back?wallet=0x...` lists them. `POST /v1/cashouts/{id}/resend` with `{ "wallet": "0x..." }`
(and optionally `recipient`) creates the new cash out and returns the transaction to sign, with `order.payTo`,
`order.payAmount` and `order.maxAmount`. Check them as the SDK does, have the wallet sign it, then report the hash with
`POST /v1/cashouts/{newId}/transaction` as usual. The new cash out has `resendOf` set to the first one and `amountG` "0"
(it sends dollars, not G$). It moves through `sent`, `processing`, `paid` and sends the same webhooks as any cash out.

There is no GoodCash fee on a send again: the customer already paid it once. `fees` comes back empty.

Each cash out can be sent again once. Only GoodDollar-verified people can do it in live mode, as for any cash out.

## Test mode

Use account number `0000000002`: the cash out ends `refunded` about 30 seconds after `simulate`. Then `cameBack`
lists it, and `sendAgain` (or `resend` then `simulate`) is paid like any test cash out.
