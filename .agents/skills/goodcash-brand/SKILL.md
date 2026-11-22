---
name: goodcash-brand
description: GoodCash brand rules for any visual or marketing asset (poster, banner, social graphic, X or Telegram image, header, slide, email image) and for announcement copy. Use whenever making or reviewing GoodCash graphics or social posts. Takes precedence over generic design skills such as canvas-design for GoodCash work.
---

# GoodCash brand

GoodCash turns G$ (GoodDollar) into naira in a Nigerian bank, and naira into G$, from the person's own wallet. The look is **friendly neo-brutalist**: flat colour, thick black outlines, hard offset shadows, chunky rounded type, two coins. Clear, warm and confident, never corporate and never "crypto neon".

## Colours (exact; the same tokens as the website, `apps/web/public/legal.css`)

| Token | Hex | Use |
| --- | --- | --- |
| Lilac | `#cdb8ff` | The default background. Most GoodCash images are lilac. |
| Ink | `#111111` | All text, every outline, every shadow. Never use grey outlines. |
| Purple | `#7b39fc` | The naira coin, highlights, chart bars, a second panel colour. |
| Yellow | `#ffd23f` | The G$ coin, the main call-to-action, "new" badges. |
| Mint | `#8cf0c0` | Good news and success panels; first tile colour. |
| White | `#ffffff` | Cards on lilac, body panels. |

Never use gradients, glows, glass or blurs. Lilac background, white or coloured cards, ink outlines: that's the whole palette. Text is ink on light colours, white only on purple.

## Shape language

- **Outlines:** solid ink, about 2.5px at 1x, scaled up with the canvas (for example 6 to 8px on a 1600px-wide image).
- **Corners:** rounded, about 14 to 24px at 1x (scale up similarly). Cards and buttons both.
- **Shadow:** hard, offset down and right, ink, no blur (`5px 5px 0 #111` at 1x). This is the signature; use it on every card.
- **Coins:** the G$ coin is yellow with an ink "G"; the naira coin is purple with a white "₦"; both outlined in ink with one small white shine stroke. They overlap, G$ in front. Use the logo files rather than redrawing them where possible.

## Type

- **Headings:** Bricolage Grotesque, weight 800 (700 if 800 is not available), tight line height (about 1.05), sentence case.
- **Body:** Inter 400 to 600.
- Local font files: `.agents/skills/canvas-design/canvas-fonts/BricolageGrotesque-*.ttf`. Inter comes from Google Fonts (`family=Inter:wght@400;600;800`), with a system sans-serif fallback.

## Logo and existing files (`docs/brand/`)

- `logo-v3-512.png`, `logo-v3-256.png`: the app icon (both coins in an outlined lilac tile). Use it top-left on posters, next to the wordmark "GoodCash" in Bricolage 800.
- `logo-v3-fullbleed-1024.png`: the icon without margin, for profile pictures.
- `banner-v4-1500x500.png` / `banner-v4.svg`: the X header. Its tagline: "Turn your G$ into naira, straight to your bank."

Never stretch, recolour or put the logo on a busy background. Give it clear space of at least half its height.

## Copy rules

- Plain words. No jargon ("off-ramp", "on-ramp", "liquidity", "router", "stablecoin") on anything a customer sees. Say "cash out G$ to your bank" and "add G$ with naira".
- No dashes or vertical bars as separators in social copy; the founder dislikes them. Use full stops, commas and line breaks.
- Never present something as live before it is. "Will be able to" until customers can really use it.
- Don't quote today's user or transaction numbers in public posts or GoodBuilders material. Targets only.
- Partners: use their name and handle. Never invent a partner's logo, colours or claims; if their logo isn't supplied, show their name as text in a GoodCash-styled card.
- Handles in use: GoodCash on X; first partners @goodbuildit (GoodBuild) and @gooddropss (GoodDrops). The site is goodcash.xyz.

## Layout

- One message per image. A headline of 3 to 7 words, one supporting line, the URL. Big type, lots of lilac space.
- Keep at least 6% of the width as margin on every side; nothing touches the edge, nothing overlaps unless it is the coin pair.
- Sizes: X post `1600x900`; square for Telegram, Instagram and LinkedIn `1080x1080`; X header `1500x500`; story `1080x1920`.

## How to make the image

Write the design as an HTML file (fonts above, the colours as CSS variables), then render a PNG with system Chrome through Playwright:

```js
const { chromium } = require('/Users/admin/Documents/GoodCash/node_modules/playwright-core');
// newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 2 }), page.goto('file://...'),
// await document.fonts.ready, then page.screenshot({ path, clip: { x: 0, y: 0, width: W, height: H } })
```

Render at 2x for sharpness. Save drafts in the session scratchpad and final files in `docs/brand/social/`.

## Check before handing over

1. Look at the PNG itself (Read it), not just the HTML.
2. Nothing cut off, nothing overlapping, margins even.
3. The fonts loaded (Bricolage's chunky "G" and "a" are easy to spot; a fallback looks thin and plain).
4. Every claim is true today, and the copy follows the rules above.
