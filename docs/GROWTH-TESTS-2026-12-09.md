# Growth tests, 9 Dec 2026: where the next 68 money users can come from

Internal. Never post these numbers.

## What the raw data says

Read on 9 Dec 2026 at about 18:15 Lagos time:
- **Claims:** all 772 GoodCash claim records (`claimw:*`).
- **Balances:** every one of those wallets' G$ and CELO balance, read from Celo.
- **Cash outs:** all router cash out records (`stats:logscan`, 187 cash outs).
- **Partner taps:** taps on Get G$ faster (`ctap:*`, 22 taps).

### The funnel for people who claim in GoodCash

| Step | People (wallets) |
| --- | --- |
| Claimed free G$ in GoodCash | 772 |
| Have ever cashed out | 11 |
| Never cashed out | 761 |

### How far the 761 are from the cash out minimum (5,060 G$, 41 days of claims)

| Distance | Wallets | Of those, CELO too low for the fee |
| --- | --- | --- |
| **Can cash out now** | **29** (312,518 G$ between them) | **27** |
| Within 3 days | 1 | 1 |
| 3 days to 2 weeks | 1 | 1 |
| 2 weeks to a month | 2 | 1 |
| Over a month away | **728** | 718 |

- **Typical balance:** half of all claimers hold 113 G$ or less, which is about one day's claim. 90% hold under 332 G$.
- **Repeat claiming:** 540 people claimed only once, 175 twice, and only 57 three or more times. Only 50 claimed in the last 2 days.

### What this means

1. **The biggest wall is the minimum, not awareness.** GoodCash's own claimers are mostly new GoodDollar users brought in by the referral. They hold about one day of G$ and stop claiming. At 123 G$ a day they need 41 days to reach the minimum, so almost none of them can become money users by 15 December.
2. **The 29 who can cash out right now nearly all lack CELO** (27 of 29). The free network fee that went live today removes exactly their wall. They are the easiest wins this week. They will see the free fee and the ₦300 bonus when they next open GoodCash.
3. **So most of the 68 must come from G$ holders outside GoodCash.** These are GoodDollar members who have held G$ for months, partner users who earn G$ fast (GoodBuild's streak pays 1,600 to 3,200 G$ a day, enough to reach the minimum in 2 to 4 days), and the 6 partners' own users.

## Ideas scored

ICE means Impact, Confidence and Ease, each scored out of 10. "Cost per user" is compared with the referral, which cost ₦500 per counted friend.

| # | Idea | I | C | E | Cost per new money user | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | **GoodBuild streak to cash out:** GoodBuild tells streak builders, inside their app (they already have the GoodCash SDK), "Day 3: cash out your streak G$ to your bank" | 8 | 7 | 9 | ₦300 (the bonus) | Their builders reach the minimum in days and are already verified |
| 2 | **GoodDollar's own channels and Nigerian moderators:** one post plus a pinned guide by the community moderators | 9 | 5 | 7 | ₦300 | Reaches holders who have had G$ for months. Depends on GoodDollar |
| 3 | **Bot reminder "tell me when I can cash out":** a claimer links their wallet in the bot (`/remind 0x…`), and the bot messages them the day their G$ passes the minimum, and reminds them to claim | 7 | 6 | 7 | Nearly ₦0 | Turns the 41-day wait into a habit loop. Bots may message people who started them |
| 4 | **The 29 ready wallets:** make sure the free fee and bonus reach them | 5 | 8 | 10 | ₦300 plus a fee of about ₦40 | Already live. Measured by the 8pm count |
| 5 | **All partners in one push:** each of the 6 partners posts "cash out on our site" with the poster | 6 | 6 | 9 | ₦300 | Their SDK cash outs earn the bonus too |
| 6 | **Airtime and data for small balances:** cash out G$ as airtime from as little as one week of claims | 9 | 5 | 3 | Low | Removes the minimum wall for the 728. Needs a provider and a build, so not by 15 Dec. **Biggest idea for January** |
| 7 | **Live "cash out with me" with a GoodDollar member who holds a large balance** | 5 | 5 | 8 | ₦0 | Social proof. Clip for WhatsApp Status and TikTok |
| 8 | **A Nigerian crypto TikTok creator** | 6 | 4 | 6 | ₦20,000 to ₦50,000 per video | Brings new claimers who will hit the 41-day wall, so it pays off only with idea 6 |

Left out:
- **Paying the gap to the minimum:** about ₦800 each for 728 people, far over budget.
- **Messaging wallets on-chain:** spam.
- **Referrals:** paused.
- **Asking new people to top up:** your rule.

## The top 5 tests, each judged after 3 days

All five use the same measure: **new people who moved money each day**, read on-chain by the server, which is the bot's 8pm count.

| Test | Who sees it | What changes | Cost | Pass after 3 days | Fail |
| --- | --- | --- | --- | --- | --- |
| **A. GoodBuild streak to cash out** | GoodBuild streak builders | A line in their app or community from day 2 or 3: "Cash out your streak G$ to your bank with GoodCash, ₦300 bonus this week" | ₦300 per new person | 5 or more new money users a day from GoodBuild wallets | Under 2 a day |
| **B. GoodDollar post and moderators** | GoodDollar Telegram, X and Nigerian groups | One post with the poster, and a pinned 3-step guide | ₦300 per new person | 5 or more a day in the 3 days after the post | Under 2 a day |
| **C. Ready wallets** | The 29 who can cash out now | Free fee and bonus on Home (live) | Under ₦400 each | 10 of the 29 cash out by 12 Dec | Under 3 |
| **D. All partners** | The 6 partners' users | One post each | ₦300 per new person | 3 or more a day from partner sites | Under 1 a day |
| **E. Bot reminders** (build, about half a day) | People who start the bot | `/remind 0x…`, then a message when they can cash out, and a daily claim nudge | Nearly ₦0 | 30 or more people sign up within 3 days | Under 10 |

**Start first: A and B today.** They are the only ones big enough for 68 by Monday. C is already running. D is a message away. E is the habit loop that keeps working after Cash Out Week ends.

**Honest view:** reaching 150 by 15 December now depends mostly on A and B landing. If neither does, expect 20 to 40 new money users this week, mostly from C and D.
