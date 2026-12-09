# Plan, 9 Dec 2026: better Claude Code tools for GoodCash, and 150 users by 15 January

Written 9 December 2026. Two parts:

1. The newest Claude Code tools that would make GoodCash better (screens, code, and the router V3 contract that is not deployed yet).
2. A campaign to reach 150 users before 15 January.

Nothing here has been installed, changed, pushed or deployed. Every step needs your go-ahead.

---

## Part 1. Claude Code tools worth adding

Claude Code now takes add-ons in two forms:
- **Skills:** a set of instructions for one kind of job.
- **Plugins:** a bundle of skills, helpers and checks.

Security firms have published free ones for smart contracts. These are the ones that fit GoodCash, best first.

### A. The contract: router V3 (`cashOutDirect` and cash out with no CELO)

V3 sits on the local branch `gasless-cashout`:
- GoodCashRouterV3.sol, 211 lines;
- 390 lines of fork tests;
- Slither already set up in `packages/contracts/slither.config.json`.

It handles real money, and the owner wallet was stolen on 30 November, so it should get several independent reviews before it goes live.

| Tool | Who made it | What it does for V3 | How it's added |
| --- | --- | --- | --- |
| **solidity-auditor** | Pashov Audit Group (MIT, about 1.2k stars) | Several AI reviewers go through the contract looking for serious bugs, in the style of a real audit firm. | `npx -y skills add pashov/skills --skill solidity-auditor --agent claude-code` (installs into `.claude/skills`) |
| **x-ray** and **fizz** | Pashov (same repo) | x-ray writes the threat model and the rules V3 must never break. fizz turns those rules into an Echidna/Medusa fuzz suite that hammers the contract with random inputs. | Same repo |
| **building-secure-contracts**, **entry-point-analyzer**, **property-based-testing** | Trail of Bits | Lists every function that changes state, runs their contract checklists, and writes invariant tests, for example "only the caller's own G$ can be taken" and "the partner is paid exactly". | `/plugin marketplace add trailofbits/skills`, then pick them in `/plugin menu` |
| **mutation-testing** | Trail of Bits | Changes the contract on purpose to see whether the 390 lines of tests notice. That shows which tests are weak. | Same marketplace |
| **/security-review** | Built into Claude Code | A security pass over the branch's changes (contract, app and server together). | Already available |
| **/code-review ultra** | Built into Claude Code, run by you | A deep review in the cloud by many reviewers. It works on the local branch with no git push. It does upload the code to Anthropic's cloud, and it costs money. | You type it; I can't start it |

**Suggested order for V3 before 15 January:**
1. Trail of Bits entry-point-analyzer, then x-ray, to write down what V3 promises.
2. solidity-auditor, Slither (already set up) and /security-review.
3. fizz or property-based-testing for fuzz tests, then mutation-testing on those tests.
4. Fix what's found, then /code-review ultra once at the end (your choice).
5. Only then the go-live steps in docs/MILESTONE3_REPORT.md.

AI reviews don't replace a human audit. Snyk also warns to read a skill's files before installing it, and I'll do that for each one.

### B. The code base (app and server)

| Tool | What it does |
| --- | --- |
| **supply-chain-risk-auditor** (Trail of Bits) | Checks npm packages for known problems, abandoned projects and install scripts. Wallet apps are a common target for poisoned packages. |
| **insecure-defaults** and **sharp-edges** (Trail of Bits) | Finds settings that fail open and risky API use in the server: rate limits, CORS, KV keys, signed requests. |
| **static-analysis** (Trail of Bits) | CodeQL and Semgrep scans over the TypeScript. |
| **/code-review** and **/simplify** (built in) | Bug review and clean-up on each change before it ships. |
| **A hook that blocks reading .env and key files** | A small Claude Code setting that refuses to open secret files, so your rule "never read secrets" is enforced by the tool itself, not only by memory. Worth doing after the 30 November key theft. |
| **/fewer-permission-prompts** (built in) | Lets safe read-only commands run without asking each time, so work goes faster. |

### C. Screens and how they feel (UI/UX)

| Tool | What it does |
| --- | --- |
| **ui-ux-pro-max** (already installed) | Design rules, spacing, contrast and accessibility checks. Use it on every board before it goes to the canvas. |
| **web-perf** (Cloudflare plugin, already available) | Measures loading and tap speed (Core Web Vitals, Lighthouse). This answers your "slow to react" point with numbers, screen by screen. |
| **Claude in Chrome** (generally available now) | I can click through goodcash.xyz in a real Chrome window at phone size and record a GIF of each flow, instead of only screenshots. |
| **/loop** and **/schedule** (built in) | A daily automatic check: the live site matches the build, claims and cash outs are working, and the payout partner is up. |

---

## Part 2. 150 users before 15 January

### Where we are (internal, never post these numbers)

Read from GoodCash's server on 9 Dec 2026:

| | |
| --- | --- |
| Verified people who used GoodCash (any action, including claims) | 839 |
| People who moved money (cash out or top-up) | **82** |
| Claims made in GoodCash | 1,042, by 741 wallets |
| New money wallets per week | 32 (23 Nov), 30 (30 Nov), 10 so far this week |

By the first count, 150 is already passed. The meaningful count, and the one reviewers will check, is **people who moved money**. Going from 82 to 150 needs **68 new people who cash out or top up** in five weeks, about 14 a week.

Since the referral ended, new money users dropped to about 10 a week. At that pace we reach about 130 by 15 January, so we need extra pushes worth about 20 to 30 people.

The revised milestone sent to Rael says "150 users by 15 **December**". If that is the date that matters, it's 6 days away and only the fastest items below (1, 2 and 4) can help.

### The biggest pool: people who already claim but never cashed out

About 750 verified people have used GoodCash but never cashed out. Most are below the cash out minimum (about 5,060 G$, roughly 41 days of daily claims). So the campaign should get G$ to people who already trust us, not sell G$. That matches your rule that growth means new G$ holders who cash out, and never asking new people to top up.

### Campaign ideas, best first

1. **"First cash out" week with no GoodCash fee (until 15 January).**
   - Their first cash out costs the person nothing extra on our side.
   - Our cost is only the fee we'd have earned on those cash outs. It is not a G$ giveaway, so it works with the referral budget finished.
   - Easy to say in a post: "Your first cash out with GoodCash is fee free until 15 January."
   - Needs a small server change and a board first.

2. **Push the partner campaigns harder (GoodBuild is live).**
   - GoodBuild's 28-Day Streak pays ₦250 to ₦500 in G$ a day. A few days of it lifts a claimer over the minimum.
   - Post it to the community as "Earn G$ with GoodBuild, cash it out with GoodCash".
   - Ask the other 5 SDK partners for one campaign each before Christmas. Each new campaign is a server-only change.

3. **Put cash out with no CELO live (router V3, Milestone 3).**
   - Many G$ holders have no CELO and can't cash out at all today. This removes that wall and is the biggest product lever for money users.
   - It's the same contract as in Part 1, so the security work and the growth goal meet here.
   - It counts only after the reviews and your go-ahead.

4. **Go where GoodDollar people already are.**
   - **Live sessions:** one live "Cash out your G$" session in GoodDollar's community channels (Telegram, Discord, X Spaces), with a 60-second screen recording of a real cash out from claim to bank alert.
   - **GoodDollar's own channels:** ask the GoodDollar team to feature GoodCash in their newsletter, ecosystem page and Learn & Earn quests. Their Superfluid seasons rewarded claiming and voting, and a "cash out once in GoodCash" quest would fit the next one.
   - **Community moderators:** offer GoodDollar's community moderators (the GIMT and community moderation groups on their forum) a short guide they can pin.

5. **WhatsApp first, because that's where Nigerians move money.**
   - Nigerian crypto cash out services in 2026 grew mainly on WhatsApp, and some run entirely inside it.
   - Make a WhatsApp Status kit for our community: 3 short images and a 15-second clip.
   - Ask community members to share it on the 14th and 15th of each month, around salary time, when people think about money.

6. **Campus and scholarship tie-in (only if you confirm).**
   - A Lagos crypto exchange used 200+ campus ambassadors in 2026.
   - We can do a small, honest version with no commission on sign-ups (paid sign-ups attracted fake accounts in 2022, per Thomson Reuters).
   - One student group, one demo session, students who already claim G$.
   - The FUTMinna scholarship could be the hook, but only once you confirm GoodCash agreed to be named co-host.

### What to avoid

- No referral or "invite 2 friends" while the budget is finished.
- No posts with user or transaction numbers, and never mention the stats page.
- No paid X ads until X's financial services certification is done.
- Never ask new people to top up.

### Weekly check

Every Monday until 15 January: new money users that week, against the 14 a week target. If a week is below 10, add the next idea from the list.

---

## What I need from you

1. **Install:** may I install the contract security skills (Pashov solidity-auditor, x-ray and fizz; Trail of Bits building-secure-contracts, entry-point-analyzer, property-based-testing and mutation-testing) and run them on `gasless-cashout`? Nothing gets pushed.
2. **Date:** is it 150 by 15 **January** (this plan) or 15 **December** (the date sent to Rael)?
3. **"Users":** do you agree that "users" means people who moved money (82 today)?
4. **Campaigns:** which campaign ideas should I start? I'd suggest 1, 2 and 4 now, and 3 after the reviews.
5. **Secrets hook:** may I add the hook that blocks reading secret files?

## Sources

- Claude Code skills and plugins: https://code.claude.com/docs/en/skills and https://code.claude.com/docs/en/features-overview
- Claude Code changelog: https://code.claude.com/docs/en/changelog
- Trail of Bits skills: https://github.com/trailofbits/skills
- Pashov Audit Group skills: https://github.com/pashov/skills and https://ethereum.org/developers/tools/pashov-audit-group-skills/
- Snyk, Claude skills for smart contract developers: https://snyk.io/articles/top-claude-skills-smart-contract-blockchain-developers/
- GoodBuilders program: https://gooddollar.notion.site/GoodBuilders-Program-1a6f258232f080fea8a6e3760bb8f53d
- GoodDollar Superfluid Season 6: https://discourse.gooddollar.org/t/goodchat-superfluid-season-6-622-000-sup-in-rewards/9104
- WhatsApp cash out services in Nigeria: https://nairametrics.com/2026/08/19/how-mypadi-ai-is-turning-whatsapp-into-nigerias-safest-crypto-trading-infrastructure/
- Campus ambassadors, caution: https://www.context.news/big-tech/crypto-collapse-leaves-nigerian-student-ambassadors-in-lurch
