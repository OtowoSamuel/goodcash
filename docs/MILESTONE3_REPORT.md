# GoodCash Milestone 3: cash out with no CELO

Written 4 December 2026. GoodBuilders deadline for this milestone: 31 January 2027.

## Where things stand

The work is finished and tested, but **nothing is live**. It sits on a local branch called `gasless-cashout` in `/Users/admin/Documents/GoodCash-id-step`. Nothing has been pushed or deployed, and every switch is off.

A full test passed on a copy of Celo. A brand-new wallet with zero CELO cashed out: it signed twice for free, GoodCash's sender wallet sent it, and the partner was paid exactly. The G$ fee reached the GoodCash Safe, and the wallet still had 0 CELO.

## How it works for the customer

1. Their wallet has G$ but no CELO.
2. On Review they see "Network fee (paid in G$)", for example 177 G$.
3. They tap Confirm in wallet and sign twice. Signing is free.
4. GoodCash's sender wallet sends the cash out and pays the CELO.
5. The usual Paying and Paid screens follow.

People who already hold CELO cash out exactly as they do today.

## Is it sustainable?

Yes, because it is not free CELO. The customer pays the network fee in G$, worked out at the live price with 25% added. GoodCash spends CELO and gets back slightly more than that in G$.

### Today's numbers (4 Dec 2026, read from the chain)

| | |
| --- | --- |
| Gas used by one cash out | about 1.43 million |
| Gas price right now | 202.5 gwei (it was lower earlier today) |
| CELO price | $0.055 |
| G$ price (after the GoodDollar reserve's 10%) | $0.000113 |
| **What one sponsored cash out costs GoodCash** | **0.29 CELO, about $0.016 or ₦23** |
| **What the customer pays in G$** | **177 G$, about $0.02 or ₦29** |

At today's prices, GoodCash recovers about ₦29 for every ₦23 it spends. The customer pays far less than buying CELO separately, where the smallest naira top-up is ₦1,000.

### What it really costs GoodCash

- **Starting CELO (a float).** The sender wallet needs CELO in it before it can help anyone. At today's gas price, 10 CELO (about $0.55) covers about 34 cash outs. At the daily cap of 200 cash outs, it would spend up to about 58 CELO (about $3.20) a day before refilling.
- **A refill routine.** The G$ fees collect in the Safe. Every so often, the Safe owners swap those G$ to CELO and send it to the sender wallet. The 25% margin covers swap fees and small price moves.
- **Price swings.** If gas or prices jump between the quote and the send, the server refuses any fee below 80% of the current cost. So the most GoodCash can lose on one cash out is a small fraction of ₦23.
- **Rare failed sends.** Every cash out is tested before it is sent, so a failed one is very unlikely. If one does fail, GoodCash loses that send's CELO, under ₦23.

### What it does not cost

There is no giveaway and no G$ subsidy. A stranger cannot drain the sender wallet:
- it only helps GoodDollar-verified people who have no CELO, and only to pay a real GoodCash order;
- each person gets 3 sponsored cash outs a day, with 200 a day in total;
- the wallet stops before it drops below its reserve.

### If you ever want to make it truly free (your choice later)

You could set the G$ fee to zero and cover the CELO yourself. At today's prices that's about ₦23 per cash out, or about ₦23,000 a month for 1,000 cash outs. I don't recommend it now: the self-paying version is cheaper to run and easier to defend to reviewers.

## When you are ready: steps in order

Do these one at a time. Run each command on its own.

### 1. Test it again on a copy of Celo (no real money)

```
cd /Users/admin/Documents/GoodCash-id-step && git switch gasless-cashout
```

```
cd /Users/admin/Documents/GoodCash-id-step/packages/contracts && CELO_RPC_URL=https://forno.celo.org forge test --match-contract GoodCashRouterV3Test -vv
```

The full end-to-end test (three terminals) is in `docs/GASLESS_CASHOUT.md` on the branch, under "Test it yourself".

### 2. Look at the screen once more

The approved board on the canvas is "Cash out with no CELO: Review (Milestone 3)": https://claude.ai/artifact/VNoktuJmi9FxxAEQokXYz7#artboard-NoCeloReview

### 3. Ask me to merge the branch

Tell me to merge `gasless-cashout` and push it. Prices change, so I'll also re-check the fee numbers and run every test again first.

### 4. Deploy the new contract (you, with your keystore)

```
cd /Users/admin/Documents/GoodCash-id-step/packages/contracts && forge script script/DeployV3.s.sol --rpc-url https://forno.celo.org --account goodcash-deployer --broadcast
```

Write down the address it prints and the block number. Send me both.

### 5. Verify and unpause

- Verify the source on Blockscout. I can do this with you.
- The Safe owners approve `unpause()` on the new address.

### 6. Make the sender wallet (you)

- Create a **new** wallet just for this. Never reuse an old key.
- Put 10 to 20 CELO in it.
- Set its key yourself. I never see it:

```
cd /Users/admin/Documents/GoodCash/services/orders && npx wrangler secret put SPONSOR_KEY
```

### 7. Switch it on (tell me, and I'll do the settings)

- **Server:** `ROUTER_V3_ADDRESS`, `ROUTER_V3_DEPLOY_BLOCK` and `SPONSOR_ENABLED = "true"`.
- **App build:** `VITE_ROUTER_V3_ADDRESS` (the same address) and `VITE_SPONSOR_ENABLED=true`. These two go in `.env.production`, which you edit yourself.
- Then I deploy the server and the app, after you say "push and deploy".

### 8. Check it is on

Open https://api.goodcash.xyz/sponsor/status. It should show `on: true`, the sender wallet's address and its CELO.

### 9. The milestone proof

1. One small real cash out from a wallet with zero CELO, in a browser wallet or email sign-in.
2. One from GoodWallet on a real phone.
3. Save both transaction links. Together with the Blockscout page for the new contract, those are the evidence for the milestone.

### 10. Every week after that

- Check the sender wallet's CELO at `/sponsor/status`.
- When it gets low, the Safe swaps the collected G$ fees to CELO and sends them to the sender wallet.

## How to switch it off at any time

Either step works, and normal cash outs keep working either way:
- set `SPONSOR_ENABLED = "false"` and deploy the server; or
- have the Safe pause the new contract.

## What was built (for reference)

| Part | Where |
| --- | --- |
| New contract (router V3) | `packages/contracts/src/GoodCashRouterV3.sol` |
| Contract tests, 17, zero-CELO customer | `packages/contracts/test/GoodCashRouterV3.t.sol` |
| Deploy script (keystore, Safe owner, starts paused) | `packages/contracts/script/DeployV3.s.sol` |
| Server: fee, limits and sending | `services/orders/src/sponsor.ts` (18 tests) |
| App: Review screen and the two signatures | `apps/web/src/lib/sponsor.ts`, `ConfirmModal.tsx`, `MobileReviewView.tsx` |
| Full test: app, then server, then contract | `apps/web/src/lib/sponsor.e2e.test.ts` |
| Step-by-step test guide | `docs/GASLESS_CASHOUT.md` |

## Things still to confirm

- **GoodWallet on a real phone.** GoodDollar's GoodWallet code supports this kind of signature, but it hasn't been tried on a phone yet (step 9).
- **Gas price.** It moves. Today it was 202.5 gwei, about 0.29 CELO per cash out, and earlier it was lower. The fee follows it automatically.
- **Who refills, and how often.** Decide this with the Safe owners before you switch it on.
