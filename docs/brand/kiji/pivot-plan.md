# Kiji Kinetics — Pantry pivot plan

*6 Nov 2026 (updated 3 Dec 2026)*

## Summary

**Kiji Kinetics** is focusing its agentic operations and commerce platform on a large, underserved vertical: **Kiji PantryOS (パントリーOS)**, a central kitchen intelligence and operating system for independent bakeries, pâtisseries, and cafés in Japan.

**Why we are focusing:** In December 2026, the U.S. government said that frontier AI models have found weaknesses in some cryptography in use today, and it told organizations to move to post-quantum cryptography now.[^nsa] Our threshold wallet signs with Ed25519 and ECDSA, which the NSA lists for replacement.[^curves] The post-quantum standard, ML-DSA, has no proven threshold version yet, and new AI-found research still tests its foundations.[^mldsa] We therefore pause threshold-signing work on Seams Wallet, keep it as an open-source SDK for Square, KOMOJU and GMO, and move our agent, approval and commerce engine into a clear paying market: Kiji Pantry.

[^nsa]: Joint statement of ONCD, NSA and CISA, and NSA Cybersecurity Advisory "Immediate Actions to Push Toward Post-Quantum", December 2026.
[^curves]: NSA advisory, step 1: EdDSA, and ECDSA on curves other than P-384 or P-521.
[^mldsa]: The first fully ML-DSA-compatible threshold designs appeared in 2026 (Celi et al., USENIX Security 2026), and NIST has not standardized a threshold scheme (NIST IR 8214C). On 30 November 2026, Anthropic published quantum algorithms for the lattice problems under ML-KEM and ML-DSA; they are not practical at the standard parameters.

**Startup visa scope:** The filed business remains a **software company first** (Kiji Pantry SaaS). Our compact Tokyo bakery-café (Flagship #1) is also the company office. It serves first as the in-house test kitchen where Kiji Pantry is built and proven, and it opens as a licensed café in July 2027.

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

### How the two streams work together

- **The software runs the café.** Planned prep, live stock, and Sous Chef agents replace a store manager and extra counter staff, and they cut waste. The founder, one shop assistant, and one part-time helper run the shop. One baker joins in May 2028.
- **The café is the lab and the showroom.** Daily service tests each feature before a customer uses it. Owners of other bakeries and cafés see Kiji Pantry in a working shop.
- **The café earns first.** It carries the company while the software wins its first customers. A larger share of sales and profit from the café in the first three years is part of the plan.
- **The software scales.** One shop is full at 90 customers a day. The software has no such limit: the core market is about 95,000 shops in Japan.

### Stream 1 — Kiji Pantry SaaS

Free cloud registers (AirREGI, Square) handle basic checkout. Core costs ¥3,000 a month, because it adds menus, QR orders, recipe margins, and HACCP temperature logs to the register. It also puts a real card on file for one-click upgrades.

| Tier | Price / month | What a shop gets |
| --- | --- | --- |
| Core | ¥3,000 | Register (Kiji Checkout), TV/tablet menus, QR orders, recipe margins, HACCP temp logs, online gift page |
| Sous Chef | ¥9,800 + AI usage | Core + Sous Chef agents (chat, Slack, local shop voice), afternoon prep holds, FIFO alerts, unified Inbox |
| Smart Kitchen | ¥29,800 + sensor kit | Sous Chef + oven camera (Artisan Eyes), chiller probes, auto HACCP telemetry, multi-shop sync |

| SaaS | FY2027/10 | FY2028/10 | FY2029/10 |
| --- | --- | --- | --- |
| Paying shops at year end | 5 | 30 | 100 |
| Core / Sous Chef / Smart Kitchen | 3 / 2 / 0 (testing phase) | 20 / 8 / 2 | 55 / 35 / 10 |
| Subscription sales (thousand yen) | 86 | 1,386 | 6,287 |

- **Subscriptions:** the first shops pay from June 2027. The first year is a testing phase with 5 shops. New shops start on Core and move up as the agents save them work, so the average price rises from ¥5,720 to ¥6,600 and ¥8,060 per shop per month. The sales contain subscriptions only, and there is no consulting.
- **Cost:** Cloudflare at ¥100 per shop per month, and two Claude accounts for AI coding at ¥65k a month from January 2027. There is no marketing cost and no support cost.
- **Four low-CAC growth channels:** (1) Flagship #1 live showroom & monthly after-close owner tours, (2) free 10-minute margin calculator / QR menu wedge, (3) East Tokyo coffee roaster and ingredient wholesaler partners, and (4) public Flagship #1 operating logs on note.com and Instagram.

### Stream 2 — Flagship #1 Bakery-Café

- **Set-up, ¥10.25M:** equipment ¥3.5M, fit-out ¥4.0M, lease deposit ¥1.5M (6 months of rent), key money ¥0.25M (1 month of rent), and ¥1.0M for four months of rent before the opening.
- **Products:** 21 products at [shop.kiji.sh](https://shop.kiji.sh/) prices with tax: financiers ¥250–¥380, drinks ¥450–¥680, pastries ¥680–¥800, the hotcake ¥1,200, and two pies, steak and pepper at ¥1,400 and curry chicken at ¥1,300. The café opens 25 days a month.
- **Orders:** a customer buys a drink and four financiers (25% of customers), two drinks (40%), a drink and one pie (30%), or a drink and two pies (5%). The average order is 2.8 items, for ¥1,650 without tax. At 90 customers a day we sell 126 drinks, 90 financiers and pastries, and 36 pies.
- **Gift boxes:** a box of 6 financiers costs ¥2,160 with tax (¥2,000 without tax), in the shop and online. We sell 2 boxes a day in the first year, 4 in the second, and 6 in the third. A box costs ¥600 to make.
- **Cost:** rent ¥250k a month from March 2027, ingredients and packaging 26% of sales, electricity, gas, and water 5%, and card fees 2.5%. The shop assistant earns ¥3.0M a year, plus 20% for social insurance and commuting. The part-time helper costs ¥1.1M a year from the opening. The baker earns ¥3.6M a year, plus 20%, from May 2028.
- **Team:** the founder bakes, one full-time shop assistant serves, and one part-time helper covers the busy hours and the days off. One baker joins in May 2028, when the café has 75 customers a day. The founder then has more time for the software and its customers. One shop is full at 90 customers a day, and this team serves them. We add shop staff only when the customers increase.

| Café | FY2027/10 | FY2028/10 | FY2029/10 |
| --- | --- | --- | --- |
| Months open | 4 | 12 | 12 |
| Customers per day | 40 for three months, then 60 | 75 | 90 |
| Gift boxes per day | 2 | 4 | 6 |
| Bakers besides the founder | 0 | 1 from May 2028 | 1 |
| Sales per month, with gift boxes | ¥2.58M | ¥3.29M | ¥4.01M |
| Café profit per month, before founder pay | ¥1,002k | ¥1,296k | ¥1,590k |

- **Slow start:** the café has 40 customers a day in July, August, and September 2027. In these months it sells ¥1.75M a month and earns ¥452k a month.
- **Break-even:** 26 customers a day, or ¥1.06M in sales a month, with no gift boxes and no baker.

### Three-year plan

| Thousand yen | FY2027/10 | FY2028/10 | FY2029/10 |
| --- | --- | --- | --- |
| SaaS sales | 86 | 1,386 | 6,287 |
| Café sales | 7,425 | 37,125 | 44,550 |
| Gift box sales | 400 | 2,400 | 3,600 |
| **Total sales** | **7,911** | **40,911** | **54,437** |
| Cost of sales | 2,048 | 12,531 | 17,034 |
| Selling, general and administrative expenses | 7,171 | 16,694 | 17,342 |
| **Profit before tax** | **-1,308** | **11,686** | **20,061** |
| Profit after tax | -1,308 | 7,012 | 12,037 |
| Equipment, fit-out, deposit, key money | 9,250 | 0 | 0 |
| **Closing cash, from 30,000 at the start** | **19,709** | **27,521** | **40,358** |

- **In the expenses:** incorporation of ¥500k in December 2026, administration of ¥1.0M a year, and founder pay of ¥3.0M a year from FY2028/10, plus 15% for the company share of social insurance.
- **Lowest cash:** ¥17.7M at the end of June 2027, after the set-up and before the café opens.
- **Growth after the third year:** the first path is more Kiji Pantry shops. The second path is a second location. We open it only after Flagship #1 has 12+ profitable months, and each location runs on Kiji Pantry. The models are 2–3 company-owned micro-stores (the *Noix de Beurre* high-craft model) or a licensed model (the *BAKE Inc.* / *Lenôtre* hybrid model). Kiji Pantry SaaS stays brand-neutral for external bakeries.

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
| March – May 2027 | Deploy Kiji Pantry in our own test kitchen (Register, QR, voice, afternoon prep holds), with design pilots from Tokyo pâtisseries and cafés. | Rent starts in March. Equipment and fit-out. Food hygiene supervisor course. The first full-time shop assistant starts in May. |
| June – August 2027 | The first shops pay from June. Business Manager application in July. | Fit-out complete, 菓子製造業許可, 飲食店営業許可, and the HACCP hygiene plan by June. The café opens in July. |
| September – November 2027 | All three tiers are open. 5 paying shops in the testing phase by 31 October, the end of the first fiscal year. Smart-kitchen telemetry (oven camera `Artisan Eyes`, chiller probes, appliance status). | 40 customers a day from July, and 60 from October, or ¥2.58M in sales a month. Gift boxes of financiers in the shop and online. |

## Food permits (summary)

Until permits are granted, the test kitchen takes no paid customer orders.

- 飲食店営業許可 (restaurant permit) for eat-in food and coffee.
- 菓子製造業許可 (confectionery manufacturing permit) for take-away, shipped, and online baked goods.
- 食品衛生責任者 (food hygiene supervisor), one per premises.
- HACCP-based hygiene plan and daily temperature/lot records (logged inside Kiji Pantry).
- Food labelling on boxed products and a 特定商取引法 page for online sales.

*Prepared for Tokyo Startup Visa progress review (Kiji Kinetics / kiji.sh).*
