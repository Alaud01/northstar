# UI/UX review brief — Northstar dashboard

You are reviewing the UI/UX of a single-page web dashboard. **Do not edit any files**; this is a read-only review.

## What the product is
Northstar is a hackathon concept: a smart tooth (sensor crown) that logs every bite.
The page is a demo of the companion dashboard. It replays recorded meals with sound: what is being eaten, live
chewing signal, bite force, mouth sensor readings (temperature, acidity, salt, sugar, alcohol), nutrition so far,
a meal timeline, a bite log, a meal summary, the foods in the meal, and how it works.

## Goals the design must meet
- A simple dashboard that a first-time visitor understands quickly, on a **desktop browser and on a phone**.
- Works as a polished, "cool" demo of the product's functionality.
- Clean and easy to follow: **no glow effects or anything tacky**.
- Panels use **straight edges** (no rounded cards) and are clearly sectioned off, with a divider under each panel heading.
- Uses this palette (dark is default, light is "powder"):
  - Dark: background #040A17, secondary #0A1630, nav #0B1326, text #EAF4FF, muted #8EA3C4, primary #7FD8FF,
    primary deep #2FB4F2, lemon #FFF24A (alerts, key buttons) with text-on-lemon #1A1600,
    glass panel rgba(18,36,70,.42), outline rgba(127,216,255,.22).
  - Light: background #EEF4FA, secondary #DFEAF6, text #071430, muted #4B5F80, primary #0A86C8, deep #0670A8,
    lemon fill #FFEC1F, lemon text #6B5C00, glass panel rgba(255,255,255,.6), outline rgba(14,120,190,.22).
  - Food identity colours are an extra validated categorical set chosen to sit with that palette.

## What to look at
- Screenshots for this round: `docs/review/round-N/` (desktop dark mid-meal, desktop light, phone dark, phone light,
  desktop at the start before play, desktop at the end of a meal, and a phone viewport scrolled down the page).
  Full-page phone shots are 390 px wide at 2× scale. Screenshots are taken while paused, so the player says "Paused".
- Source: `web/index.html`, `web/styles.css`, `web/app.js`. The data is in `web/data/sessions.js` (large, skim only).
- Optional: a live copy may be served at http://127.0.0.1:8770/index.html, and you can regenerate screenshots with
  `uv run --with playwright==1.58.0 python scripts/screenshot.py <out-dir>` (writes only to `<out-dir>`; use a
  directory under /tmp).

## Judge
Visual hierarchy, typography and font weights, layout and spacing, wording and clarity for a non-expert,
phone experience, desktop experience, adherence to the palette and the no-glow/no-tacky rule, clarity of the charts
and data, and how well it works as a demo.

## Output (keep it concise)
1. **Overall score from 0.00 to 1.00** (two decimals).
2. Sub-scores (0–1) for: hierarchy, typography, layout, wording, phone, desktop, palette, data clarity, demo quality.
3. **Top issues, ranked by impact** (max 10). Each: what is wrong, where (section + file/selector if known), and a
   concrete fix.
4. What works well (max 5 bullets).
5. If previous reviews of yours is included below, say which of your earlier issues are now fixed, which remain,
   and whether anything regressed.
