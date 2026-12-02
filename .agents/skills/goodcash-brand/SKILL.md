---
name: goodcash-brand
description: GoodCash brand rules for any visual or marketing asset (poster, banner, social graphic, X or Telegram image, header, slide, email image) and for announcement copy. Use whenever making or reviewing GoodCash graphics or social posts. Takes precedence over generic design skills such as canvas-design for GoodCash work.
---

# GoodCash brand ("Purple sand", live since 2 Dec 2026)

GoodCash turns G$ (GoodDollar) into naira in a Nigerian bank, and naira into G$, from the person's own wallet. The look is **Purple sand**: one calm purple, a lavender sky, soft rolling sand dunes, white cards, Manrope type. Clear, warm and quiet. Never corporate, never "crypto neon", and no longer the old neo-brutalist style (no thick black outlines, no hard offset shadows, no lilac #cdb8ff, no Bricolage).

## Colours (exact; the same tokens as the app, `apps/web/src/styles.css` `.gc` and `apps/web/public/legal.css`)

| Token | Hex | Use |
| --- | --- | --- |
| Purple | `#7145d2` | The one brand purple: buttons, URL pills, highlights. |
| Purple text | `#5b39a9` | Purple text and links on white or lavender. |
| Sky | `#bcaef9` | The default image background (the sky above the dunes). |
| Dune back | `#9d82f0` | The back sand dune. |
| Dune front | `#8463e8` | The front sand dune. |
| Lavender | `#ebe8fe` | Soft panels, tiles, the app's line colour. |
| Page | `#f5f4fd` | Page background behind white cards. |
| Ink | `#1c1434` | All dark text. |
| Muted | `#5c5670` | Secondary text. |
| Paid green | `#d9f9e8` on `#0b6b3f` | Only for "Paid" / success tags. |
| Processing yellow | `#fff1bf` on `#6b4e00` | Only for "Processing" tags. |
| White | `#ffffff` | Cards, the "New" pill, text on purple. |

No gradients (the dunes are flat colour layers), no glows, no glass, no black outlines. Text is ink on light colours and white on purple.

## Shape language

- **Dunes:** two flat layers at the bottom of the image, back `#9d82f0`, front `#8463e8`, on a `#bcaef9` sky. Reuse the paths from `apps/web/src/components/SandDunes.tsx` (`DUNE_A`, `DUNE_B`, viewBox `0 0 780 200`, stretched with `preserveAspectRatio="none"`).
- **Cards:** white, rounded (about 10 to 22px at 1x), no outline. A soft purple shadow is fine on floating screenshots (for example `0 30px 70px rgba(52, 28, 120, 0.28)`), never a hard offset shadow.
- **Pills:** fully rounded. White pill with purple text for labels like "New look"; purple pill with white text for the URL.
- **Icons:** Remix Icon line style only (the app's one icon set, `apps/web/src/components/Icon.tsx`).

## Type

- **Everything in Manrope** (Google Fonts, `family=Manrope:wght@500;600;700;800`), system sans-serif fallback.
- Headlines 800, tight (line height about 1.02, letter spacing about -0.03em), sentence case.
- Body 500, line height about 1.4. Labels and pills 700.

## Logo and existing files

- **Wordmark:** "GoodCash" in Manrope 800, ink on light backgrounds, white on purple. This is what the app shows and what posters use (top left).
- **App icon:** keep the existing coin icon for favicons, home-screen icons and profile pictures (`docs/brand/logo-v3-512.png`, `logo-v3-256.png`, `logo-v3-fullbleed-1024.png`). The founder said: **do not make a new app icon.** Don't put the old icon on new posters; use the wordmark.
- `docs/brand/banner-v4-1500x500.png` / `banner-v4.svg` is the X header in the **old** style. A Purple sand header has not been made yet; make one only when asked.
- Purple sand examples: `docs/brand/social/goodcash-new-look-1600x900.png` and `goodcash-new-look-1080x1080.png` (in the GoodCash-id-step worktree until merged). Their source layout is a single HTML file with the dunes, wordmark, pill, headline, line, URL pill and real app screenshots in a browser frame and a phone frame.

## Copy rules

- Plain words. No jargon ("off-ramp", "on-ramp", "liquidity", "router", "stablecoin") on anything a customer sees. Say "cash out G$ to your bank" and "add G$ with naira".
- No dashes or vertical bars as separators in social copy; the founder dislikes them. Use full stops, commas and line breaks.
- Never present something as live before it is. "Will be able to" until customers can really use it.
- Don't quote today's user or transaction numbers in public posts or GoodBuilders material. Targets only. Never mention the stats page in public posts.
- Never bring up MiniPay.
- Partners: use their name and handle. Never invent a partner's logo, colours or claims; if their logo isn't supplied, show their name as text in a white GoodCash card.
- Handles in use: GoodCash on X; first partners @goodbuildit (GoodBuild) and @gooddropss (GoodDrops). The site is goodcash.xyz.

## Screenshots of the app

- Use real screenshots, never mock-ups with invented balances, names or history. The Welcome screen is safe because it shows no personal data.
- Take them from the production build (`npx vite build`, then `npx vite preview`) at `deviceScaleFactor: 2`. The dev server signs in a test wallet (`0xDeaD…beeF`) with fake history, so never use dev-server shots in public images.

## Layout

- One message per image: a small label pill, a headline of 3 to 7 words, one supporting line, the URL.
- Keep at least 6% of the width as margin on every side. Nothing touches the edge; only the phone frame may overlap the browser frame.
- Make sure text never runs into a screenshot, and the URL pill never sits on top of one.
- Sizes: X post `1600x900`; square for Telegram, Instagram and LinkedIn `1080x1080`; X header `1500x500`; story `1080x1920`.

## How to make the image

Write the design as an HTML file (Manrope from Google Fonts, the colours as CSS variables), then render a PNG with system Chrome through Playwright:

```js
import { chromium } from '/Users/admin/Documents/GoodCash-id-step/node_modules/playwright-core/index.mjs';
// chromium.launch({ channel: 'chrome' }) (Playwright's own browser is not downloaded)
// newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 2 }), page.goto('file://...'),
// await document.fonts.ready, check document.fonts.check('800 40px Manrope'),
// then page.screenshot({ path, clip: { x: 0, y: 0, width: W, height: H } })
```

Render at 2x for sharpness. Save drafts in the session scratchpad and final files in `docs/brand/social/`.

## Check before handing over

1. Look at the PNG itself (Read it), not just the HTML.
2. Nothing cut off, nothing overlapping that shouldn't, margins even.
3. Manrope loaded (the font check returns true; a fallback looks plainer and wider).
4. Every claim is true today, and the copy follows the rules above.
