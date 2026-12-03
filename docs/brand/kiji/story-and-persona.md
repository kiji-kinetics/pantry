# Kiji Kinetics Brand Persona, Customer Personas & Storyboard Framework

Date: 2026-12-01
Brand: **Kiji Kinetics** (`kijikinetics.com`, `kiji.sh`)
Product: **Kiji Pantry** ("the operating system for modern bakeries & cafés" — the same line as the `kiji.sh` hero)
Deck assets: [`pdf_manifest.json`](pdf_manifest.json), [`pdf_manifest.ja.json`](pdf_manifest.ja.json), [`build_pdf_deck.py`](build_pdf_deck.py), [`storyboard-slideshow.md`](storyboard-slideshow.md), [`storyboard-slideshow.ja.md`](storyboard-slideshow.ja.md)

---

## 1. Foundations — What Won't Change, What Follows, Vision & Mission

The thesis rests on invariants: things that will stay true whatever the technology. Deck Slides 02–04 carry this section.

### What's not going to change

- **People will want fresh food.** Bread and pastry are at their best for a few hours after baking, and no amount of logistics changes that.
- **People will want it nearby and affordable.** A bakery you can walk to is better than a factory loaf, and most people can't pay luxury prices every day.
- **The work will stay hard.** Baking means starting at three in the morning, on your feet, near hot ovens. Fewer people want that life each decade, and in Japan the workforce is shrinking and many shop owners have no successor.
- **Food will stay soft, sticky and variable.** Dough won't become easy for machines to handle, so whoever learns to handle it has a skill that lasts.
- **People will want a person behind the food.** Taste, recipes and a face at the counter are the parts customers care about, and the parts worth keeping human.

### What follows from that

Today you have to choose. Fresh and local means labour-heavy, expensive and slowly disappearing. Cheap means a central factory and a truck. The reason is that automation only works at factory scale. If automation fits inside a small shop, that trade-off goes away. Robotics is the method for getting there, not the goal.

### Vision and mission

- **100-year vision:** *Keep neighbourhood food craft alive as workforces shrink, so every street has a great bakery or café on humane hours.*
- **Mission:** *Give one chef and a 25 m² kitchen a central brain — agentic operations and smart-kitchen sensors — without 4:00 AM shifts or admin burden.*
- **Three clear steps:** (1) **Agentic orchestration (Now):** Kiji Pantry, Sous Chef agents, and Kiji Checkout unify recipes, shifts, stock, costs, and sales with owner approvals; (2) **Smart-kitchen telemetry (Next):** oven cameras (`Artisan Eyes`), chiller probes, and appliance sensors stream live kitchen state into the central brain; (3) **Compact cobots (Later):** optional physical automation layer connected to the same governed brain once software and sensors run live.
- **The test for a vision:** would we still want it if robots turned out to be the wrong tool? "Food production automation" fails that test; keeping neighbourhood bakeries and cafés alive on humane hours passes it.

---

## 2. Kiji Brand Persona & Identity

### The Symbol — Kiji (`生地`, Dough & Base)

In Japanese, `kiji` (`生地`) means dough, batter, and raw base material. **Kiji Kinetics** pairs that craft base with exact software and motion control. Decks use the geometric double-`K` SVG mark ([`kiji-mark.svg`](kiji-mark.svg)) paired with `KIJI`.

- **Deck Palette:** Espresso `#301D17` (deep ink), Custard `#F0B141` (warm golden butter/custard), Caramel `#B54D1F` (toasted Maillard caramel), Cream `#FBF0DC` (milk-cream surface).
- **What the identity says:** Quietly observant, disciplined in exact texture and timing, warm yet engineered — never loud, sterile, or factory-cold.

### Brand Personality & Promise

- **Archetype:** *The Calm Craft Partner* — the observant companion beside the pastry bench who remembers every lot, timer, and margin so the maker stays in flow.
- **Core Promise:** **Artisan craft without the 4:00 AM burnout.** Kiji Pantry runs kitchen automation and café operations today with zero hardware CapEx. Kiji Gantry comes later: smart kitchen sensors first, then cobots.
- **Tone of Voice (English):** Plain, physical, grounded in real bench numbers (`25 g`, `180 g`, `48h`, `25 m²`, `170 °C → 200 °C`). Zero SaaS buzzwords, zero sci-fi hype, active and warm.
- **Tone of Voice (Japanese):** 飾らない現場の言葉で語る、職人の隣にいる頼れる相棒。専門数値（`25 g`・`48時間冷蔵`・`25 m²`）を丁寧に置き、誇張や工場的な冷たさを避ける。Product names stay in English (`Kiji Pantry`, `Sous Chef`, `Kiji Checkout`, `Kiji Gantry`, `Kiji Mitten`, `Artisan Eyes`).

### What Kiji Rejects

- **Not industrial bread factories:** No `200 m²` tunnel ovens, no `5 kg` hopper purge waste, and no emulsifiers or preservatives that ruin browned-butter edges.
- **Not sterile restaurant ERPs:** No dashboard clutter that forces flour-covered hands to tap through five spreadsheets mid-bake.
- **Not standalone 20/100 "cute toy" robots:** A cobot arm without live stock, FIFO cold-hold state, oven slot scheduling, and human approvals only turns the baker into a robot attendant.

---

## 3. Target Segment & Commercial Wedge

**Beachhead:** **Small bakeries and small café owners** (typically `2–3` people) — making it easier for them to run and automate their store operations. Kiji's own `25 m²` Tokyo Flagship #1 is the first test kitchen. Small restaurants come next.

- **Why small bakeries and cafés:**
  - They cannot hire their way out of `04:00 AM` starts, stale over-bakes vs. `14:00` sell-outs, and founder lock-in.
  - They run the register, menus, stock, supplier mail, and chat in separate apps. One system with agents replaces that sprawl.
  - A low-friction 3-tier ladder (`¥500/mo Core`, `¥5,500/mo Sous Chef + AI usage`, `¥19,900/mo Smart Kitchen + sensors`) makes adoption easy across Japan's ~95,000 cafés, pâtisseries, and bakeries. Cloudflare pay-per-use keeps per-shop infra under ¥300/month, so even Core covers hosting from Day 1.
- **Two revenue streams:**
  - **Flagship #1:** the founder's own `25 m²` East Tokyo pâtisserie and café. It is first the in-house test kitchen where Kiji Pantry is built and proven, and opens as a licensed café after food permits. Break-even is ~¥775k/month; target is ¥1.6M–¥2.0M/month via daily coffee, savoury pies (`¥1,600`), brown-butter financiers (`¥250–¥320`), and online gift boxes (+¥510k–¥760k/month shop profit before founder pay).
  - **Kiji Pantry SaaS:** target 60–100 Core shops (25–40 upgraded, ~¥230k–¥430k/month MRR) by Month 12, reaching combined operational break-even around Month 8–9 and 150+ shops in Year 2.

### Product Structure & Seams Pivot

| Layer | What it does | When |
| --- | --- | --- |
| **Kiji Pantry** | Kitchen automation and café operations management: Today, Orders, Register, Menus, Products, Kitchen, Stock, Inbox | Now |
| **Sous Chef** | Agents inside Pantry. The Seams agent infrastructure, applied to bakery and café operations. Every module has an API; owners can plug in Claude, Codex, or Slack. Supplier orders, refunds, and price changes wait for owner approval | Now |
| **Kiji Checkout** | Café POS checkout inside Pantry. Uses the open-source **Seams Wallet SDK** as a feature to connect Square, KOMOJU, or GMO; the provider processes each card payment | Now |
| **Kiji Gantry** | Robotics and smart kitchen: smart kitchen sensors and appliance reports first (`Artisan Eyes` oven camera), then cobot automation of workflows (ceiling cobot, `Kiji Mitten`), verified in MuJoCo before any hardware purchase | Later |

Robotics orchestration and shift simulation are part of Kiji Gantry and come later. Decks must never claim that robots run in production today.

---

## 4. Customer Personas

### Persona A — Mika (Owner-Maker)

- **Role:** Founder, head pâtissière, and daily operator of a small `25 m²` Tokyo bakery-café that she runs with Ken (2–3 people at peak) and a growing online gift line.
- **Daily reality:** Wakes at 04:00 AM for doughs and fillings, battles midday sell-outs vs. afternoon stale waste, watches gift-box packing eat hours after close, and cannot take a day off because crust colour and batter tolerances live only in her hands.
- **What she wants:** Identical artisan quality on Tuesday and Saturday whether she is at the bench or taking a day off, one system in place of separate apps, live counter-to-gift stock honesty, and locking the door at 18:00.

### Persona B — Ken (Shift Lead)

- **Role:** Morning shift lead running ovens, financiers, pies, and espresso while Mika handles purchasing, seasonal menus, and guests.
- **Daily reality:** Flour-and-butter hands cannot tap spreadsheets mid-bake; 90-second financier windows create constant clock stress when the espresso bar surges.
- **What he wants:** One synchronized shift sequence, hands-free voice answers at the bench, zero flavour carry-over, and scheduled warewasher cycles so the sink never piles up.

---

## 5. Core Bench Pain Points & Orchestration Matrix

Owner scoring (2026-11-19) prioritized **freshness waste vs. midday sell-outs (`8/10`)**, **gift-pack tedium & founder lock-in (`7/10`)**, and **split-second timer anxiety (`6/10`)** alongside the core bench trio (`04:00 AM` starts, long prep, dish work). Heat/burns and heavy lifting (`3/10`) remain quiet side benefits rather than headline claims.

| # | Pain Point (Priority) | Live Software Layer (`Kiji Pantry` · `Sous Chef` · `Kiji Checkout`) | Later Physical Layer (`Kiji Gantry`: sensors first, then cobots · `Plan 24+`) | Grounding |
| --- | --- | --- | --- | --- |
| 1 | **Freshness waste vs. midday sell-outs (`8/10`)** | Live Register, QR, and online stock (`Plan 40B` / `90`), weekday/weekend demand forecasts (`Plan 86`), and bake-to-stock proposals (`Plan 24 S1`) with instant `SOLD OUT` sync | **Cold-Cassette → Gantry → Oven:** Pulls one chilled `≤5 °C` cassette on stock drop and bakes 8 fresh financiers in ~15 min | `Plan 40B`, `Plan 86`, `Plan 24` |
| 2 | **Gift-pack tedium & founder lock-in (`7/10`)** | Versioned recipe workflows (`Plan 84`), exact milligram mass balances, held-batch checks (`Plan 61C`), and `Brain` (`Plan 42J`) transfer craft out of the founder's head | **Artisan Eyes + Gift-Pack Cell:** Oven vision + IR lock exact crust colour; compact benchtop cell seals pouches, prints lot dates, and packs gift boxes | `Plan 84`, `Plan 61C`, `Plan 42J` |
| 3 | **Split-second timer anxiety (`6/10`)** | Synchronized Kitchen timeline (`Plan 42`) and hands-free shop voice (`Plan 82`) call every simmer, chill, `170 °C → 200 °C` oven changeover, and cold hold | **Closed-loop Artisan Eyes + Gantry Unload:** Live Maillard browning vision + IR sensor end each bake on target and unload hot trays to a wire rack | `Plan 42`, `Plan 82`, `Plan 24` |
| 4 | **04:00 AM starts, long prep & dish work (core 3)** | Tracked afternoon mise-en-place (`13:00–16:52`, `48h`/`72h` cold holds), direct-to-pan weighing across 4 induction hobs, light-to-dark flavour order, and scheduled Winterhalter UC-L cycles | **Overhead Tray Loop + Dry-Clean Dock:** Ceiling rail shuttles used cassettes through a fast crumb-brush / air-knife / oil-mist cycle back to chill | [`bar-mise-en-place.md`](../../recipes/bar-mise-en-place.md), [`pies.md`](../../recipes/pies.md), [`financiers.md`](../../recipes/financiers.md) |

---

## 6. The 6-Slide Web Pitch Cut (Vision, Then the Product Today)

For `kiji.sh` and short investor/operator walkthroughs, the **6-slide pitch cut** shows what Kiji Pantry does today:

1. **Slide 01 — Story (Cover):** The vision as the kicker ("a good bakery within walking distance of everyone") and the `kiji.sh` hero line beside the sunlit bench — financiers, savoury pies, ribboned gift boxes, and coffee.
2. **Slide 04 — Vision & Mission:** The 100-year vision and the 10-year mission ("make a great bakery that one chef can run"): what we take off the baker, and what we leave.
3. **Slide 06 — One System:** Module cards (Today, Orders & Register, Menus, Products & Kitchen, Stock, Inbox, Sous Chef) replace the shop's separate apps; Kiji Gantry is marked as later.
4. **Slide 07 — No 4 AM:** Afternoon mise-en-place (`13:00–16:52`) with `48h`/`72h` tracked cold holds replaces 04:00 AM alarms.
5. **Slide 12 — Live Counter & Zero Waste (`8/10` top pain point):** Real-time Register, QR, menu boards, and gift stock trigger fresh micro-bakes; Kiji Checkout uses the Seams Wallet SDK to connect Square, KOMOJU, or GMO.
6. **Slide 14 — 6:00 PM Close:** The human payoff — spotless kitchen, reconciled margins, tomorrow's `48h` holds chilled, doors flip to `CLOSED` at 18:00.

*(The full **15-slide deck** adds Slide 02 What Won't Change, Slide 03 What Follows, Slide 05 Bench Reality, Slide 08 Parallel Prep, Slide 09 25g Consistency, Slide 10 Washing, Slide 11 Sous Chef, **Slide 13 Kiji Gantry (Later)**, and **Slide 15 Business Model — two revenue streams and `¥500 / ¥5,500 / ¥19,900` tiered SaaS pricing**.)*

---

## 7. Visual & Asset Portability Rules

- The 15-slide deck uses 11 illustrations; Slides 02–04 (premises) and 06 (One System) use cards without artwork. Page and figure numbers come from slide order, so image file names keep their original numbers.
- None of the 11 storyboard illustrations inside `images/` contain brand text — only universal kitchen stamps (`4:00`, `48h`, `25g`, `BUTTER`, `FLOUR`, `MENU`, `SOLD OUT`, `CLOSED`, `6:00`), so English and Japanese decks share all artwork with zero redraws.
- All brand chrome (Kiji wordmark in `#301D17`, warm Cream/Custard/Caramel palette, product names) lives in `pdf_manifest.json`, `pdf_manifest.ja.json`, and `build_pdf_deck.py`.
