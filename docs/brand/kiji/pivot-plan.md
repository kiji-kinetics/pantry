# Kiji Kinetics — Pantry pivot plan

*6 Nov 2026 (updated 1 Dec 2026)*

## Summary

**Kiji Kinetics** is focusing its agentic operations and commerce platform on a large, underserved vertical: **Kiji Pantry**, a central kitchen intelligence and operating system for independent bakeries, pâtisseries, and cafés in Japan.

**Why we are focusing:** Since our original filing, large platforms (Cloudflare Wallets, Meta Muse, Grok Bot) have bundled generic agent wallets and credential vaults for free, AI coding has lowered the value of standalone developer wallet tools, and new cryptanalysis research adds long-term migration risk for threshold-signature wallets (Ed25519/ECDSA). Moving from generic developer wallets to vertical shop orchestration puts the same agent, approval, and commerce engine we already built into a clear paying market with zero financial-licensing risk.

**Startup visa scope:** The filed business remains a **software company first** (Kiji Pantry SaaS). Our compact Tokyo bakery-café (Flagship #1) is also the company office. It serves first as the in-house test kitchen where Kiji Pantry is built and proven, and it opens as a licensed café in August 2027.

## The Japan market opportunity

Japan's small food-business sector is large, resilient in consumer demand, and under acute operational pressure:

| Market segment (Japan) | Scale & store count | Source |
| --- | --- | --- |
| Total food-service market | ¥24T narrow (~USD 160B); ¥31–32T incl. takeout/deli across 500,000–600,000 shops | Japan Foodservice Association / MIC Economic Census |
| Bread & bakery market | ¥1.66T (~USD 11B), rising toward ¥1.9T; ~10,000–12,000 standalone bakeries | Yano Research / MIC-METI Economic Census |
| Confectionery (make & sell) | ~¥807B annual sales (~¥32.5M avg/shop) across ~24,900 shops | MIC-METI Economic Census |
| Cafés (*kissaten* & cafés) | ~58,700 establishments (~308,000 workers) | MIC-METI Economic Census |
| Core Kiji Pantry beachhead | ~95,000 specialty shops (cafés, pâtisseries, bakeries) in Japan alone | Combined census segments |

**Why these shops are underserved:**

- **Historic cost and labour squeeze:** Hospitality bankruptcies hit a record (~900 restaurants in 2025, Teikoku Databank), minimum wages passed ¥1,100 nationally (>¥1,200/hr Tokyo part-time), and skilled owners struggle to hire or find successors for 04:00 AM shifts.
- **Free POS exists, but the kitchen brain does not:** AirREGI and Square solve basic cash registers for free, and Smaregi covers retail inventory, yet small bakeries and cafés still manage recipes, prep schedules, cold-hold expiry, FIFO ingredient margins, supplier emails, and oven timing across 4–6 apps and paper notebooks.
- **Urgent defensive DX:** Small food owners now adopt automation software to survive with 2–3 staff rather than hire more labour, while specialized hardware systems (such as BakeryScan) remain too expensive for small shops.

## What we are building now (software and smart kitchen first)

**100-year vision:** Keep neighbourhood food craft alive as workforces shrink, so every street has a great bakery or café on humane hours.

### 1. Kiji Pantry — Central Kitchen Intelligence & Agentic Orchestration (Now)

- **Sous Chef agents** (Portal chat, Slack, and hands-free local shop voice) and **Kiji Checkout** (counter Register, table QR, menus, and online gift-box inventory) connected to one live kitchen state.
- Replaces 04:00 AM starts with tracked afternoon mise-en-place and 48h/72h cold holds, FIFO lot cost and margin tracking, versioned recipes, and one Inbox. Agents draft actions; owners approve supplier orders, refunds, and price changes.
- Uses our open-source **Seams Wallet SDK** to connect Japanese payment providers (Square, KOMOJU, GMO) without holding funds or needing financial licenses.

### 2. Smart-Kitchen Telemetry — Kiji Gantry Step 1 (Next)

- Oven cameras (Artisan Eyes), chiller probes, and appliance sensors stream live physical kitchen state straight into the central brain for bake-quality alerts, HACCP cold-hold logs, and automated micro-bake triggers.

### 3. Compact Cobots — Kiji Gantry Step 2 (Later)

- Long-term physical automation layer verified in simulation before hardware deployment, connecting to the same governed brain once software and sensors run in production.

## Business model and three-year plan

We combine a tiered SaaS platform with our own lean East Tokyo bakery-café. The two income streams are the SaaS and the café. The fiscal year ends on 31 October.

### Stream 1 — Kiji Pantry SaaS

Free cloud registers (AirREGI, Square) handle basic checkout. Core costs ¥3,000 a month, because it adds menus, QR orders, recipe margins, and HACCP temperature logs to the register. It also puts a real card on file for one-click upgrades.

| Tier | Price / month | What a shop gets |
| --- | --- | --- |
| Core | ¥3,000 | Register (Kiji Checkout), TV/tablet menus, QR orders, recipe margins, HACCP temp logs, online gift page |
| Sous Chef | ¥9,800 + AI usage | Core + Sous Chef agents (chat, Slack, local shop voice), afternoon prep holds, FIFO alerts, unified Inbox |
| Smart Kitchen | ¥29,800 + sensor kit | Sous Chef + oven camera (Artisan Eyes), chiller probes, auto HACCP telemetry, multi-shop sync |

| SaaS | FY2027/10 | FY2028/10 | FY2029/10 |
| --- | --- | --- | --- |
| Paying shops at year end | 10 | 50 | 150 |
| Core / Sous Chef / Smart Kitchen | 6 / 3 / 1 | 30 / 15 / 5 | 90 / 45 / 15 |
| Subscription sales (thousand yen) | 232 | 2,779 | 9,264 |

- **Subscriptions:** the first shops pay from June 2027. The average price is ¥7,720 per shop per month. The sales contain subscriptions only, and there is no consulting.
- **Cost:** Cloudflare at ¥100 per shop per month, and two Claude accounts for AI coding at ¥65k a month from January 2027. There is no marketing cost and no support cost.
- **Four low-CAC growth channels:** (1) Flagship #1 live showroom & monthly after-close owner tours, (2) free 10-minute margin calculator / QR menu wedge, (3) East Tokyo coffee roaster and ingredient wholesaler partners, and (4) public Flagship #1 operating logs on note.com and Instagram.

### Stream 2 — Flagship #1 Bakery-Café

- **Set-up, ¥8.0M:** equipment ¥2.5M, fit-out ¥2.5M, lease deposit ¥1.5M (6 months of rent), key money ¥0.25M (1 month of rent), and ¥1.25M for five months of rent before the opening.
- **Products:** 24 products at [shop.kiji.sh](https://shop.kiji.sh/) prices with tax: financiers ¥250–¥380, drinks ¥450–¥680, pastries ¥680–¥780, the hotcake ¥1,200, and pies ¥1,400–¥1,600. The average price is ¥600 without tax. The café opens 25 days a month.
- **Cost:** rent ¥250k a month from March 2027, ingredients and packaging 35% of sales, electricity, gas, and water 5%, and card fees 2.5%. An assistant earns ¥3.0M a year and a baker ¥3.6M a year, plus 20% for social insurance and commuting.

| Café | First year, from August 2027 | Second year, from August 2028 |
| --- | --- | --- |
| Team, with the founder | 1 assistant | 2 assistants and 1 baker |
| Pieces sold per day | 80 | 160 |
| Sales per month | ¥1.2M | ¥2.4M |
| Break-even pieces per day | 69 | 146 |
| Break-even sales per month | ¥1.04M | ¥2.18M |
| Café profit per month, before founder pay | ¥94k | ¥124k |

### Three-year plan

| Thousand yen | FY2027/10 | FY2028/10 | FY2029/10 |
| --- | --- | --- | --- |
| SaaS sales | 232 | 2,779 | 9,264 |
| Café sales | 3,600 | 18,000 | 28,800 |
| **Total sales** | **3,832** | **20,779** | **38,064** |
| Cost of sales | 1,263 | 7,416 | 14,520 |
| Selling, general and administrative expenses | 5,858 | 13,680 | 17,190 |
| **Profit before tax** | **-3,289** | **-317** | **6,354** |
| Profit after tax | -3,289 | -317 | 3,812 |
| Equipment, fit-out, deposit, key money | 6,750 | 0 | 0 |
| **Closing cash, from 30,000 at the start** | **20,099** | **20,332** | **24,694** |

- **In the expenses:** incorporation of ¥500k in December 2026, administration of ¥500k a year, and founder pay of ¥3.0M a year from FY2028/10.
- **Future retail expansion (Years 2–4+, optional):** After Flagship #1 proves 12+ profitable months, we can expand selectively via 2–3 company-owned micro-stores (the *Noix de Beurre* high-craft model) or a turnkey licensed/franchise model powered by Kiji Pantry and smart-kitchen telemetry (the *BAKE Inc.* / *Lenôtre* hybrid model), while keeping Kiji Pantry SaaS brand-neutral for external bakeries.

## What stays the same from the filed plan

The core products from the filed startup plan (Seams Wallet, secrets/permissions layer, and Slack agents) are already built and carry directly into Kiji Pantry:

| Filed plan topic | In the Kiji Pantry plan |
| --- | --- |
| Seams agent infrastructure for Japanese SMEs | Same core engine, now focused on independent bakeries, pâtisseries, and cafés |
| Policy harness (limits, approvals, audit) | Kept as Kiji Pantry's approval and safety layer |
| Open SDK strategy | Carried out: Seams Wallet continues as an open-source SDK for Square, KOMOJU, and GMO |
| 12-month roadmap in four quarters | Same structure, updated milestones |
| Payment rails and MAU wallet pricing | Dropped; removes financial-licensing overhead |

## How we present this pivot to TMG

- Raise the focus change at the next 進捗確認面談 (monthly progress meeting): the business stays software-first, backed by an in-house bakery test kitchen.
- Submit a one-page change note covering what changed, the Japan market opportunity, what stays the same, and updated milestones.
- Submit the revised 事業計画書 (business plan) with changes marked.
- Draft the 定款 (articles of incorporation) business purposes to cover software development and provision, confectionery manufacturing and sales, and café operation from Day 1.

## Revised 12-month plan

| Period | Software | Test kitchen and café |
| --- | --- | --- |
| December 2026 – February 2027 | Company registration complete in December. Finalize Kiji Pantry core (Kitchen orchestration, Sous Chef agents, Kiji Checkout, live FIFO margins) and supplier workflows. | Sign the store lease by February. The store is also the company office. 保健所 (health centre) floor-plan consultation before the work starts. |
| March – May 2027 | Deploy Kiji Pantry in our own test kitchen (Register, QR, voice, afternoon prep holds), with design pilots from Tokyo pâtisseries and cafés. | Rent starts in March. Equipment and fit-out. Food hygiene supervisor course. The first full-time assistant starts in May. |
| June – August 2027 | The first shops pay from June. Business Manager application in July. | Fit-out complete in June. 菓子製造業許可, 飲食店営業許可, and the HACCP hygiene plan by July. The café opens in August. |
| September – November 2027 | All three tiers are open. 10 paying shops by 31 October, the end of the first fiscal year. Smart-kitchen telemetry (oven camera `Artisan Eyes`, chiller probes, appliance status). | 80 pieces a day, or ¥1.2M in sales a month. Evaluate Site #2 only after 12+ profitable months. |

## Food permits (summary)

Until permits are granted, the test kitchen takes no paid customer orders.

- 飲食店営業許可 (restaurant permit) for eat-in food and coffee.
- 菓子製造業許可 (confectionery manufacturing permit) for take-away, shipped, and online baked goods.
- 食品衛生責任者 (food hygiene supervisor), one per premises.
- HACCP-based hygiene plan and daily temperature/lot records (logged inside Kiji Pantry).
- Food labelling on boxed products and a 特定商取引法 page for online sales.

*Prepared for Tokyo Startup Visa progress review (Kiji Kinetics / kiji.sh).*
