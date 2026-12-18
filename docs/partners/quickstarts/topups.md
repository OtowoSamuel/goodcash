# Add G$ / CELO with naira (top-ups)

Let your users **pay naira from their own bank account and receive G$ (or CELO) in their own wallet**, without leaving
your app. It is the other direction from cash out.

> **Availability.** Top-ups are switched on per partner by GoodCash. Until they are, these calls answer "not found".
> Ask GoodCash to enable test mode for you, then live later. Test mode never moves money.

## Your users' ID details never come to you

Paying naira needs the payer's name, date of birth and BVN or NIN. **They are typed on GoodCash's own page
(`pay.goodcash.xyz`) and go straight to the payout partner.** Your app, your page and your servers never see them, and
no `/v1` call accepts them. You only get the order's progress: quotes, status and webhooks.

## The quickest way: one button

```html
<script src="https://pay.goodcash.xyz/widget.js"></script>
<script>
  function addMoney(playerId) {
    GoodCash.open({
      publishableKey: 'gc_pk_test_...',   // test first
      flow: 'topup',
      mode: 'popup',                      // or 'embed' (a panel over your page)
      amountNaira: 5000,                  // optional starting amount
      asset: 'g',                         // 'g' (G$) or 'celo'
      partnerRef: playerId,
      onEvent: (e) => { if (e.type === 'topup.delivered') showToast('G$ added!'); },
    });
  }
</script>
```

React:

```tsx
import { GoodCashProvider, TopUpButton } from '@goodcash/react';

<GoodCashProvider publishableKey="gc_pk_test_...">
  <TopUpButton amountNaira={5000} partnerRef={user.id} onEvent={(e) => console.log(e.type)} />
</GoodCashProvider>
```

The customer connects their own wallet and pays by bank transfer. **That's all: there is nothing to approve or sign.**
The dollars go straight from the payout partner to a one-time Relay deposit address that can only deliver to that
customer's wallet, and the G$ or CELO arrives by itself, usually a few minutes after the naira. The customer can close
the page; `topup.delivered` still fires (webhook and, while the page is open, `onEvent`).

If Relay cannot deliver (rare), it sends the dollars back to the customer's own wallet on Base and the top-up becomes
`failed`. GoodCash support helps from there.

> **Changed 18 Dec 2026.** Top-ups used to end with one USDC signature on Base ("Get my G$"). Wallets showed that as a
> high-risk request, so it is gone completely. Nothing in a top-up is signed any more. If your page passes `signer` or
> `signTypedData` for a top-up, it is ignored; you can remove it.

## Your app already has the customer's wallet (email sign-in, Magic, Privy, Thirdweb...)

If your users signed in to **your** app and your app created their wallet (for example a Magic email wallet), do not make
them connect again. Pass their wallet address. GoodCash then **skips the connect step**, and the G$ or CELO arrives in that
same wallet by itself. Your page is never asked to sign anything.

```js
GoodCash.open({
  publishableKey: 'gc_pk_live_...',
  flow: 'topup',
  mode: 'embed',                          // recommended on phones (see below)
  wallet: user.walletAddress,             // the wallet the customer is signed in with in YOUR app
  partnerRef: user.id,
  onEvent: (e) => { if (e.type === 'topup.delivered') showToast('G$ added!'); },
});
```

- **Nothing else changes.** The customer still pays naira on GoodCash's page and still types their ID details there.
  Your page never sees those details.
- **Only an app GoodCash has approved can do this.** The widget only opens for the sites on your allowed list, and your
  page is the only page it will talk to.

### On phones

Use `mode: 'embed'`. A pop-up window on a phone is often blocked, or opens in a separate tab that cannot talk back to your
page. `embed` shows the panel over your own page. Inside a wallet app's own browser, `embed` is also the safest choice.

## Events

Browser events (`e.topUp` has the top-up): `topup.created`, `topup.paid_in` (the naira arrived), `topup.delivered`
(the G$/CELO is in the wallet), `topup.failed` (expired or refunded).

## From your server

Quote and status, with your keys. Listing needs the secret key.

```bash
curl "https://api.goodcash.xyz/v1/topup/quote?amountNaira=5000&asset=g" -H "Authorization: Bearer $GOODCASH_PUBLISHABLE_KEY" -H "Origin: https://your-site.example"
curl https://api.goodcash.xyz/v1/topups/tu_... -H "Authorization: Bearer $GOODCASH_SECRET_KEY"
curl https://api.goodcash.xyz/v1/topups        -H "Authorization: Bearer $GOODCASH_SECRET_KEY"
```

With the SDK: `gc.topUpQuote({ amountNaira })`, `gc.getTopUp(id)`, `gc.watchTopUp(id, onChange)`, `gc.listTopUps()`.

Statuses: `awaiting_payment` → `paid_in` → `delivered`; or `failed` / `expired`.

**Webhooks** (same signed, retried delivery as cash out): `topup.paid_in`, `topup.delivered`, `topup.failed`. `data` is the
top-up. Credit your user from `topup.delivered`, not from browser events alone.

## Quote

`youGet.amount` is about what the customer receives and `youGet.minimum` is the least. Show every line in `fees`. A quote
is good for about 30 seconds. The smallest top-up is ₦1,000 (`minimumNaira`).

## Test mode

Simulated end to end, in a few seconds: waiting, then the naira lands (about 5 s), then delivered (about 15 s). **An amount
ending in 13 fails**, so you can test your failure path. No wallet or ID details are asked for in test mode.

## Fees

GoodCash's top-up price is shown as lines in the quote (a payment partner fee and a network and exchange fee). There is
no partner fee on top-ups yet.
