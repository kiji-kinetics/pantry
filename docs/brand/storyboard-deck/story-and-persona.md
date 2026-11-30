# Purin Brand Persona, Customer Personas & Storyboard Framework

Date: 2026-11-30
Brand: **Purin** (`purin.io`)
Product: **Purin Pantry** ("the operating system for modern bakeries & cafés" — the same line as the `purin.io` hero)
Deck assets: [`pdf_manifest.json`](pdf_manifest.json), [`pdf_manifest.ja.json`](pdf_manifest.ja.json), [`build_pdf_deck.py`](build_pdf_deck.py), [`storyboard-slideshow.md`](storyboard-slideshow.md), [`storyboard-slideshow.ja.md`](storyboard-slideshow.ja.md)

---

## 1. Purin Brand Persona & Identity

### The Symbol — Cat & Custard Pudding

The Purin mark is a dark cat watching a custard pudding ([`docs/brand/purin-logo/README.md`](../purin-logo/README.md)): **the cat is the cause, the pudding is the effect.**

- **Official Palette:** Cat `#301D17` (deep espresso ink), Custard `#F0B141` (warm golden butter/custard), Caramel `#B54D1F` (toasted Maillard caramel), Cream `#FBF0DC` (milk-cream surface).
- **What the symbol says:** Quietly observant, fiercely attentive to exact texture and timing, playful yet disciplined — never loud, sterile, or factory-cold.

### Brand Personality & Promise

- **Archetype:** *The Calm Craft Partner* — the observant companion beside the pastry bench who remembers every lot, timer, and margin so the maker stays in flow.
- **Core Promise:** **Artisan craft without the 4:00 AM burnout.** Purin Pantry runs kitchen automation and café operations today with zero hardware CapEx. Purin Gantry comes later: smart kitchen sensors first, then cobots.
- **Tone of Voice (English):** Plain, physical, grounded in real bench numbers (`25 g`, `180 g`, `48h`, `25 m²`, `170 °C → 200 °C`). Zero SaaS buzzwords, zero sci-fi hype, active and warm.
- **Tone of Voice (Japanese):** 飾らない現場の言葉で語る、職人の隣にいる頼れる相棒。専門数値（`25 g`・`48時間冷蔵`・`25 m²`）を丁寧に置き、誇張や工場的な冷たさを避ける。Product names stay in English (`Purin Pantry`, `Sous Chef`, `Purin Checkout`, `Purin Gantry`, `Purin Mitten`, `Artisan Eyes`).

### What Purin Rejects

- **Not industrial bread factories:** No `200 m²` tunnel ovens, no `5 kg` hopper purge waste, and no emulsifiers or preservatives that ruin browned-butter edges.
- **Not sterile restaurant ERPs:** No dashboard clutter that forces flour-covered hands to tap through five spreadsheets mid-bake.
- **Not standalone 20/100 "cute toy" robots:** A cobot arm without live stock, FIFO cold-hold state, oven slot scheduling, and human approvals only turns the baker into a robot attendant.

---

## 2. Target Segment & Commercial Wedge

**Beachhead:** **Small bakeries and small café owners** (typically `2–3` people) — making it easier for them to run and automate their store operations. Purin's own `25 m²` Tokyo Flagship #1 is the first test kitchen. Small restaurants come next.

- **Why small bakeries and cafés:**
  - They cannot hire their way out of `04:00 AM` starts, stale over-bakes vs. `14:00` sell-outs, and founder lock-in.
  - They run the register, menus, stock, supplier mail, and chat in separate apps. One system with agents replaces that sprawl.
  - A competitive price (`~$20/month` plus usage fees) makes adoption easy. Pantry runs on Cloudflare pay-per-use, so cost follows usage.
- **Two revenue streams:**
  - **Flagship #1:** the founder's own `25 m²` Tokyo pâtisserie and café. It is first the in-house test kitchen where Purin Pantry is built and proven, and opens as a licensed café after food permits. Daily coffee and fresh bakes (brown-butter financiers `¥250–¥320` on the Pantry Register, savoury beef pies `¥1,600`) build gravity; packaged gift boxes carry the margin.
  - **Purin Pantry SaaS:** sold to other small bakeries and cafés once it is proven in Flagship #1.

### Product Structure & Seams Pivot

| Layer | What it does | When |
| --- | --- | --- |
| **Purin Pantry** | Kitchen automation and café operations management: Today, Orders, Register, Menus, Products, Kitchen, Stock, Inbox | Now |
| **Sous Chef** | Agents inside Pantry. The Seams agent infrastructure, applied to bakery and café operations. Every module has an API; owners can plug in Claude, Codex, or Slack. Supplier orders, refunds, and price changes wait for owner approval | Now |
| **Purin Checkout** | Café POS checkout inside Pantry. Uses the open-source **Seams Wallet SDK** as a feature to connect Square, KOMOJU, or GMO; the provider processes each card payment | Now |
| **Purin Gantry** | Robotics and smart kitchen: smart kitchen sensors and appliance reports first (`Artisan Eyes` oven camera), then cobot automation of workflows (ceiling cobot, `Purin Mitten`), verified in MuJoCo before any hardware purchase | Later |

Robotics orchestration and shift simulation are part of Purin Gantry and come later. Decks must never claim that robots run in production today.

---

## 3. Customer Personas

### Persona A — Mika (Owner-Maker)

- **Role:** Founder, head pâtissière, and daily operator of a small `25 m²` Tokyo bakery-café that she runs with Ken (2–3 people at peak) and a growing online gift line.
- **Daily reality:** Wakes at 04:00 AM for doughs and fillings, battles midday sell-outs vs. afternoon stale waste, watches gift-box packing eat hours after close, and cannot take a day off because crust colour and batter tolerances live only in her hands.
- **What she wants:** Identical artisan quality on Tuesday and Saturday whether she is at the bench or taking a day off, one system in place of separate apps, live counter-to-gift stock honesty, and locking the door at 18:00.

### Persona B — Ken (Shift Lead)

- **Role:** Morning shift lead running ovens, financiers, pies, and espresso while Mika handles purchasing, seasonal menus, and guests.
- **Daily reality:** Flour-and-butter hands cannot tap spreadsheets mid-bake; 90-second financier windows create constant clock stress when the espresso bar surges.
- **What he wants:** One synchronized shift sequence, hands-free voice answers at the bench, zero flavour carry-over, and scheduled warewasher cycles so the sink never piles up.

---

## 4. Core Bench Pain Points & Orchestration Matrix

Owner scoring (2026-11-19) prioritized **freshness waste vs. midday sell-outs (`8/10`)**, **gift-pack tedium & founder lock-in (`7/10`)**, and **split-second timer anxiety (`6/10`)** alongside the core bench trio (`04:00 AM` starts, long prep, dish work). Heat/burns and heavy lifting (`3/10`) remain quiet side benefits rather than headline claims.

| # | Pain Point (Priority) | Live Software Layer (`Purin Pantry` · `Sous Chef` · `Purin Checkout`) | Later Physical Layer (`Purin Gantry`: sensors first, then cobots · `Plan 24+`) | Grounding |
| --- | --- | --- | --- | --- |
| 1 | **Freshness waste vs. midday sell-outs (`8/10`)** | Live Register, QR, and online stock (`Plan 40B` / `90`), weekday/weekend demand forecasts (`Plan 86`), and bake-to-stock proposals (`Plan 24 S1`) with instant `SOLD OUT` sync | **Cold-Cassette → Gantry → Oven:** Pulls one chilled `≤5 °C` cassette on stock drop and bakes 8 fresh financiers in ~15 min | `Plan 40B`, `Plan 86`, `Plan 24` |
| 2 | **Gift-pack tedium & founder lock-in (`7/10`)** | Versioned recipe workflows (`Plan 84`), exact milligram mass balances, held-batch checks (`Plan 61C`), and `Brain` (`Plan 42J`) transfer craft out of the founder's head | **Artisan Eyes + Gift-Pack Cell:** Oven vision + IR lock exact crust colour; compact benchtop cell seals pouches, prints lot dates, and packs gift boxes | `Plan 84`, `Plan 61C`, `Plan 42J` |
| 3 | **Split-second timer anxiety (`6/10`)** | Synchronized Kitchen timeline (`Plan 42`) and hands-free shop voice (`Plan 82`) call every simmer, chill, `170 °C → 200 °C` oven changeover, and cold hold | **Closed-loop Artisan Eyes + Gantry Unload:** Live Maillard browning vision + IR sensor end each bake on target and unload hot trays to a wire rack | `Plan 42`, `Plan 82`, `Plan 24` |
| 4 | **04:00 AM starts, long prep & dish work (core 3)** | Tracked afternoon mise-en-place (`13:00–16:52`, `48h`/`72h` cold holds), direct-to-pan weighing across 4 induction hobs, light-to-dark flavour order, and scheduled Winterhalter UC-L cycles | **Overhead Tray Loop + Dry-Clean Dock:** Ceiling rail shuttles used cassettes through a fast crumb-brush / air-knife / oil-mist cycle back to chill | [`bar-mise-en-place.md`](../../recipes/bar-mise-en-place.md), [`pies.md`](../../recipes/pies.md), [`financiers.md`](../../recipes/financiers.md) |

---

## 5. The 6-Slide Web Pitch Cut (Aligned to Top Pain Points)

For `purin.io` and short investor/operator walkthroughs, the **6-slide pitch cut** shows what Purin Pantry does today:

1. **Slide 01 — Story (Cover):** The `purin.io` hero line ("the operating system for modern bakeries & cafés") beside the sunlit bench — financiers, savoury pies, ribboned gift boxes, and coffee.
2. **Slide 03 — One System:** Module cards (Today, Orders & Register, Menus, Products & Kitchen, Stock, Inbox, Sous Chef) replace the shop's separate apps; Purin Gantry is marked as later.
3. **Slide 04 — No 4 AM:** Afternoon mise-en-place (`13:00–16:52`) with `48h`/`72h` tracked cold holds replaces 04:00 AM alarms.
4. **Slide 08 — Sous Chef:** Seams agent infrastructure applied to the bakery; open agent APIs (Claude, Codex) and owner approvals for supplier orders, refunds, and price changes.
5. **Slide 09 — Live Counter & Zero Waste (`8/10` top pain point):** Real-time Register, QR, menu boards, and gift stock trigger fresh micro-bakes; Purin Checkout uses the Seams Wallet SDK to connect Square, KOMOJU, or GMO.
6. **Slide 11 — 6:00 PM Close:** The human payoff — spotless kitchen, reconciled margins, tomorrow's `48h` holds chilled, doors flip to `CLOSED` at 18:00.

*(The full **12-slide deck** adds Slide 02 Bench Reality, Slide 05 Parallel Prep, Slide 06 25g Consistency, Slide 07 Washing, **Slide 10 Purin Gantry (Later)**, and **Slide 12 Business Model — two revenue streams and `~$20/month` SaaS pricing**.)*

---

## 6. Visual & Asset Portability Rules

- The 12-slide deck uses 11 illustrations; Slide 03 (One System) uses module cards without artwork. Page and figure numbers come from slide order, so image file names keep their original numbers.
- None of the 11 storyboard illustrations inside `images/` contain brand text — only universal kitchen stamps (`4:00`, `48h`, `25g`, `BUTTER`, `FLOUR`, `MENU`, `SOLD OUT`, `CLOSED`, `6:00`), so English and Japanese decks share all artwork with zero redraws.
- All brand chrome (`purin-wordmark.svg` in `#301D17`, Purin Cream/Custard/Caramel palette, product names) lives in `pdf_manifest.json`, `pdf_manifest.ja.json`, and `build_pdf_deck.py`.
