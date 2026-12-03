# Kiji Storyboard — 15-Slide Preview (English)

Matches [`pdf_manifest.json`](pdf_manifest.json) and `kiji_storyboard.pdf` (`16in × 9in`, `Hanken Grotesk`, Kiji wordmark).
Slides marked **★ 6-slide web cut** form the concise pitch cut: the vision, then what Kiji Pantry does today.
Page and figure numbers come from slide order, so image file names keep their original numbers.

---

## Slide 01 — Story (Cover) ★ 6-slide web cut

![Slide 01 Cover](images/slide-01-cover.jpg)

**Kiji Pantry: the operating system for modern bakeries & cafés.**
Sous Chef agents run your shop, inbox and bake plan. Changes that matter wait for your approval. Kiji Pantry helps small bakery and café owners run and automate their store — like Mika and Ken, who run a 25 m² Tokyo shop with two people and still close at 6:00 PM.

---

## Slide 02 — What Won't Change (Invariants)

*(Card layout, no artwork.)*

**Five things will stay true, whatever the technology.**
We build our thesis on what will not change, not on a technology trend:

1. **People will want fresh food.** Bread and pastry are at their best for a few hours after baking, and no amount of logistics changes that.
2. **People will want it nearby and affordable.** A bakery you can walk to is better than a factory loaf, and most people can't pay luxury prices every day.
3. **The work will stay hard.** `3:00 AM` starts, on your feet, near hot ovens. Fewer people want that life, and in Japan the workforce is shrinking and many owners have no successor.
4. **Food will stay soft, sticky, and variable.** Dough won't become easy for machines, so whoever learns to handle it has a skill that lasts.
5. **People will want a person behind the food.** Taste, recipes, and a face at the counter are what customers care about, and the parts worth keeping human.

---

## Slide 03 — What Follows (Thesis)

*(Card layout, no artwork.)*

**If automation fits inside a small shop, the trade-off goes away.**
Today you have to choose. Fresh and local means labour-heavy, expensive, and slowly disappearing. Cheap means a central factory and a truck. The reason is that automation only works at factory scale. Robotics is the method, not the goal.

---

## Slide 04 — Vision & Mission ★ 6-slide web cut

*(Card layout, no artwork.)*

**100-year vision: Keep neighbourhood food craft alive as workforces shrink.**
**Mission: Give one chef and a 25 m² kitchen a central brain — agentic operations and smart-kitchen sensors — without 4:00 AM shifts or admin burden.**
Take the night shift (Kiji Pantry), the admin burden (Sous Chef agents), and manual monitoring (Kiji Gantry sensors first, cobots later) off the baker; leave the recipes and the guests.

---

## Slide 05 — Bench Reality & Target Segment

![Slide 02 Four Pain Points](images/slide-02-four-pain-points.jpg)

**Bench bottlenecks and split attention cap every small bakery and café.**
Small bakery and café owners with 2–3 people cannot hire their way out. Owner-makers like Mika and shift leads like Ken hit the same daily ceiling: stale over-bakes vs. 14:00 sell-outs, gift-pack tedium, founder lock-in, pre-dawn prep, and a separate app for every job.

---

## Slide 06 — One System ★ 6-slide web cut

*(Module-card layout, no artwork.)*

**One system, run by agents, replaces the shop's separate tools.**
Kiji Pantry makes it easier for small bakery and café owners to run and automate their store. It puts kitchen automation and café operations management in one place: `Today`, `Orders & Register` (Kiji Checkout), `Menus`, `Products & Kitchen`, `Stock`, `Inbox`, and `Sous Chef` agents. Supplier orders, refunds, and price changes wait for the owner's approval. `Kiji Gantry` (smart kitchen) is marked as later.

---

## Slide 07 — No 4 AM ★ 6-slide web cut

![Slide 04 No 4 AM](images/slide-03-no-4am.jpg)

**Replace the 4:00 AM wake-up with tracked afternoon mise-en-place.**
One baker runs the afternoon prep shift (`13:00–16:52`) into tracked cold holds (`48h` shortcrust, black sesame concentrate, ginger tea decoctions; `72h` braised beef fillings at ≤5 °C). Every lot is 22–26 hours old at the end of next morning's shift.

---

## Slide 08 — Direct-to-Pan Parallel Prep

![Slide 05 Direct to Pan](images/slide-04-direct-to-pan.jpg)

**Weigh direct to pan and run hobs, mixer, and chiller in parallel.**
Ingredients weigh straight onto the Ohaus scale into 1 L braising pans (`780 g` filling for 3 pies) across four Vollrath induction hobs, while the Hobart HL200 mixes and the Maruzen oven schedules its `170 °C → 200 °C` changeover.

---

## Slide 09 — 25g Consistency

![Slide 06 25g Consistency](images/slide-05-25g-consistency.jpg)

**Lock crisp edges and tender crumb with 180 g butter and 25 g fill guards.**
Every financier batch weighs `180 g` butter raw before browning (`~22 g` water lost, never topped up) and fills Matsunaga shallow 8-cavity trays at `25 g` per cavity across four signature flavours (`Hazelnut ¥320`, `Coffee ¥250`, `Matcha ¥320`, `Black sesame ¥300` — the same prices as the Pantry Register).

---

## Slide 10 — Washing (`洗い物`)

![Slide 07 Washing](images/slide-06-washing.jpg)

**End the sink mountain with fewest-bowl ordering and scheduled wash cycles.**
Fewest-bowl flavour sequencing (`Hazelnut → Coffee → Matcha → Black sesame`) pairs with scheduled Winterhalter UC-L warewasher turnarounds between mixes so pans come out clean before the next batch needs them.

---

## Slide 11 — Sous Chef: Agents with Approvals

![Slide 08 Sous Chef](images/slide-07-sous-chef.jpg)

**Hands-free Sous Chef runs the clock and keeps craft spec out of one head.**
Sous Chef is the Seams agent infrastructure, applied to bakery and café operations. Through Portal chat, Slack, and local shop voice, it tracks every simmer, oven changeover, and cold hold. Every Pantry module has an agent API, so owners can also plug in Claude, Codex, or their own agent. Supplier orders, refunds, and price changes wait for the owner.

---

## Slide 12 — Live Counter: No Waste, No 14:00 Sell-Outs ★ 6-slide web cut

![Slide 09 Pantry Counter](images/slide-08-pantry-counter.jpg)

**Live stock drives fresh micro-bakes across Register, QR, and gift boxes.**
Kiji Checkout runs café POS checkout inside Kiji Pantry. It links the counter, table QR, TV and tablet menu boards, and online gift boxes to one live inventory, and marks `SOLD OUT` on every channel at zero stock. The open-source Seams Wallet SDK links Square, KOMOJU, or GMO; the provider processes each card payment.

---

## Slide 13 — Kiji Gantry (Later): Sensors First, Then Cobots

![Slide 10 Gantry Later](images/slide-09-gantry-and-mitten.jpg)

**Kiji Gantry comes later: smart kitchen sensors first, then cobots.**
Today, Pantry runs kitchen automation and café operations. Kiji Gantry is the robotics and smart kitchen layer that comes later: first ovens, chillers, and the `Artisan Eyes` oven camera report bake and hold data; then a ceiling cobot and `Kiji Mitten` take over tray and oven workflows, each verified in MuJoCo before any hardware is bought.

---

## Slide 14 — 6:00 PM Close ★ 6-slide web cut

![Slide 11 6:00 PM Close](images/slide-10-six-pm-close.jpg)

**Doors flip to CLOSED at 6:00 PM. Tomorrow is already chilled.**
The trays are empty, the warewasher finished its last cycle, daily margins are reconciled, and tomorrow's 48-hour cold holds rest at 5 °C. Mika locks the shop door on time.

---

## Slide 15 — Business Model: Two Revenue Streams

![Slide 12 Flagship Studio](images/slide-11-flagship-studio.jpg)

**Two revenue streams: our Tokyo bakery-café and tiered Kiji Pantry SaaS.**
Our 25 m² Tokyo bakery-café is first the live test kitchen where Kiji Pantry is built and proven, opening in July 2027 as a two-person café (69.8% gross margin across 24 products; `¥1.8M → ¥2.7M/mo` sales at `60 → 90` customers/day). Kiji Pantry SaaS uses three tiers (`¥3,000 Core`, `¥9,800 Sous Chef`, `¥29,800 Smart Kitchen`; `¥7,720` average), ramping from `10` paying shops (FY1 `2027/10`) to `50` (FY2) and `150` (FY3). Monthly cash flow turns positive at opening (`+¥487k/mo` in July 2027), with operating profit of `+¥8.14M` in FY2 and `+¥17.91M` in FY3.
