# GoodCash Referral Campaign: Rules

Written 24 November 2026 and changed on 29 November 2026 (a friend now counts once they are GoodDollar-verified, old or new, and claim their free G$ after opening the link, with no cash out or top-up needed; each counted friend got a G$ 1,000 welcome gift, switched off again on 30 November 2026; the budget is G$ 500,000), replacing the 19 November version (a first top-up of ₦2,000 earned a bonus; nobody ever qualified, so no reward was owed when it was replaced). These match what the code does (`services/orders/src/referral.ts`). If you change a rule in the code, change it here too.

## The reward

1. For every 2 friends who count, the person who shared the link gets G$ 6,500. That is about ₦1,000 in the bank after every fee at the 24 November 2026 price, and it is more than the smallest cash out, so it can be cashed out straight away.
2. The reward is a fixed amount of G$, so its naira value moves with the G$ price. The invite screen shows today's naira value.
3. Nobody pays anything to take part. Rewards are paid by GoodCash, never from other people's money.
4. Each person earns only from the friends they invited themselves. Nothing is paid for friends of friends.
5. There is no welcome gift for friends at the moment. From 29 to 30 November 2026 each friend who counted got G$ 1,000 of their own (two were made and both were paid); it was switched off on 30 November 2026 and can be turned back on with `welcomeG`.

## How a friend counts

6. The friend opens the inviter's link, connects their wallet in GoodCash on the same phone or browser, and taps Accept. Their wallet signs a free message naming the inviter, so nobody can sign up someone else's wallet under their link. They must accept before they first cash out or top up in GoodCash.
7. The friend is verified with GoodDollar. Already verified is fine, and so is verifying after opening the link. GoodDollar's first verification lasts only 3 days; someone whose verification has run out still counts.
8. The friend claims their free daily G$ with the Claim button in GoodCash after opening the link. Since 30 November 2026 only claims made in GoodCash count: the app reports the claim right after it confirms, and the server records it only when Celo shows a successful claim for that wallet from the last 15 minutes (`services/orders/src/claimRecord.ts`). A claim in another app does not count. Nobody has to cash out or top up. Someone who used GoodCash before opening the link cannot accept an invite, and does not count either if they join with a fresh wallet tied to their main GoodDollar wallet.
9. If a person opens several links, only the first one they connect with counts.
10. A friend has 30 days from connecting to verify and claim.

## Who is paid

11. The inviter must be verified with GoodDollar. While they are not, their friends wait and are counted once they verify.
12. Each person counts once, for one inviter, however many wallets they have. GoodDollar tells us which wallets belong to the same person.
13. Nobody counts as their own friend, including with a second wallet.
14. There is no limit on how many friends one person can bring (changed 29 November 2026; it was 20). The total budget and the daily cap are the only limits. Every reward is paid automatically. (A hold for the team to check big inviters exists in the code, `autoPayRewards`, but is switched off.)
15. The reward goes to the wallet whose link was used. A welcome gift goes to the friend's wallet that accepted.

## How payment works

16. Everything is checked automatically, on the chain, every 10 minutes, a few friends per run in turn so nobody is skipped. No form and no waiting for a person.
17. A reward is sent automatically from the GoodCash referral wallet, usually within a day of the second friend counting.
18. Every payment is checked again later. If it failed, or no receipt appears within 30 minutes, it is not retried by itself. It is marked for the team to look at, so nobody is ever paid twice.
19. At most G$ 100,000 of rewards are paid per day (about 15 rewards). Rewards over that wait for the next day.

## When the campaign stops

20. The campaign ends on 15 December 2026 at 23:59 Lagos time (22:59 UTC), or when the budget is used up, whichever comes first. A friend must connect before the end.
21. The budget is G$ 500,000 in total, for inviter rewards (and welcome gifts, when they are on). Each counted friend costs about G$ 3,250 (half of G$ 6,500), so it covers about 150 friends. It is raised when the referral wallet is topped up.
22. When the campaign is closed, the invite screen says the rewards have ended. Rewards already earned are still paid.

## What we reserve

23. GoodCash can change or end the campaign, and can refuse any reward that looks like abuse.

## Settings in the code

- Reward size, welcome gift, friends per reward, friends per person (null means no limit), end date, budget and the 30-day wait: `REFERRAL` in `services/orders/src/referral.ts`.
- Paying on or off: `REFERRAL_PAY_ENABLED` in `services/orders/wrangler.toml` (`"true"` or `"false"`). Checking friends runs either way, so nothing is lost while paying is off.
- Most G$ paid per day: `REFERRAL_DAILY_G` in `services/orders/wrangler.toml`.
- The referral wallet's key: the Worker secret `REFERRAL_KEY`. Without it nothing is paid.

## Running it

1. Create a new wallet for referrals only. Keep a small amount in it: a week of rewards and about 0.5 CELO for its own network fees.
2. Set its key: `cd /Users/admin/Documents/GoodCash/services/orders && npx wrangler secret put REFERRAL_KEY`
3. Set `REFERRAL_PAY_ENABLED = "true"` and deploy.
4. Each week, send that wallet the G$ you want to spend that week from the GoodCash voting wallet. The referral wallet can only spend what is in it, and pauses by itself when it runs low.

A held reward shows as `status: "review"`; set it to `"pending"` once the friends look real and it is paid on the next run. A failed payment shows as `status: "check"` in the reward record (`refpay:<inviter person>:<n>`, or `refpay:welcome:<person>` for a welcome gift, in ORDER_STORE). Look up the inviter's wallet on the chain before paying it by hand, then set the record's status to `"paid"`.

## Invite friends with the first cash out bonus (built 1 January 2027, switched off)

A new round with its own records (`services/orders/src/invite.ts`). It runs only while `INVITE_ENABLED` is "true"; until then the rules above describe the code that answers.

1. The inviter gets G$ 2,000 for each new friend who claims on 3 days in GoodCash, joins us, adds a bank and gets the first cash out bonus. No limit on friends, while rewards last.
2. The friend accepts with a free signature. They must be new: no cash out or top-up before, and no claim in GoodCash more than a day before accepting.
3. Each person counts once, for one inviter, and never for themselves. The bonus is also once per bank account.
4. The reward is set aside when the friend accepts. It is freed if they do not finish within 30 days, or do not verify within 7.
5. When rewards run out nobody new can join, but friends who already joined still count and their inviter is still paid.
6. Invites also close when the first cash out bonus ends or has no places left, because a friend could no longer finish.
