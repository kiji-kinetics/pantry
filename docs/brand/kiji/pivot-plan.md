# Kiji Kinetics: Pivot plan
3 Dec 2026

## Summary
**Kiji Kinetics** is refocusing on: **PantryOS (パントリーOS)**, a kitchen intelligence and operating system for managing bakeries, pâtisseries, and cafés.

**Why we are pivoting:** In December 2026, the NSA and frontier AI labs found weaknesses in the cryptography in use today, and [urged organizations to move to post-quantum cryptography immediately](https://www.nsa.gov/Press-Room/Press-Releases-Statements/Press-Release-View/Article/4662430/nsa-advises-immediate-transition-to-post-quantum-cryptography-to-protect-nation/).[^1] Our [Seams Wallet](http://seams.sh) uses Ed25519 and ECDSA algorithms, which the NSA lists for replacement. Migration to the post-quantum standard (ML-DSA) for Seams is difficult as there is no proven threshold version yet, and new AI-found research threatens it.[^2] We are therefore pausing work on Seams Wallet to focus on PantryOS.

**Startup visa scope:** The filed business remains a **software company** (Kiji Pantry SaaS). Our Tokyo bakery-café is the company office: it first acts as our in-house test kitchen where Kiji PantryOS is built and proven, and then it opens as a licensed café later in 2027.

## What we are building now
### 1. Kiji Pantry: Agentic Cafe & Bakery operations management
* **“Sous Chef” agents** (handsfree voice agents) help manage your products, orders, and production management while chefs are busy with their hands.  
* **Checkout** (counter Register, table QR, menus, and online gift-box inventory) connected to one live kitchen state. Supports menus and orders both in-cafe, and online orders.  
  * We connect to Japanese payment providers (Square, KOMOJU, GMO)  
* **PantryOS** also offers versioned recipes, recipe cost optimization, margin tracking, supply management (minimize wastage) and supplier inbox handling.  
  * Run simulations of production shifts, using your cafe’s historical sales activity (so you can plan food production across different times of the day and minimize waste)

### 2. Kiji Gantry: Smart-Kitchen Telemetry
* Oven cameras, chiller probes, and appliance sensors stream live physical kitchen state straight into the central brain for bake-quality alerts, HACCP cold-hold logs, and automated kitchen operations alerts and triggers.  
* Automated systems for scanning baked goods and checking out (similar to [BakeryScan](https://www.bb-brain.co.jp/packages/bakeryscan/), but tightly integrated into the rest of the Kiji production system)

## The Japan market opportunity
Japan's small food-business sector is large, has strong consumer demand, but under operational pressure:

| Market segment (Japan) | Scale & store count | Source |
| ----- | ----- | ----- |
| Total food-service market | ¥24T narrow (~USD 160B); ¥31–32T incl. takeout/deli across 500,000–600,000 shops | Japan Foodservice Association / MIC Economic Census |
| Bread & bakery market | ¥1.66T (~USD 11B), rising toward ¥1.9T; ~10,000–12,000 standalone bakeries | Yano Research / MIC-METI Economic Census |
| Confectionery (make & sell) | ~¥807B annual sales (~¥32.5M avg/shop) across ~24,900 shops | MIC-METI Economic Census |
| Cafés (kissaten & cafés) | ~58,700 establishments (~308,000 workers) | MIC-METI Economic Census |

**Why these shops are underserved:**

* **Historic cost and labour squeeze:** Hospitality bankruptcies hit a record (~900 restaurants in 2025, Teikoku Databank), minimum wages passed ¥1,100 nationally (>¥1,200/hr Tokyo part-time), and skilled owners struggle to hire or find successors for early 06:00 AM shifts.  
* **Small kitchen operations are manual and painful:** A small bakery still plans its bake, costs its recipes and keeps its records by hand, at night. Kiji Pantry does this work for the owner. In our own café, new costs for two pie recipes cut the yearly ingredient bill by ¥0.49M.  
* **Increased operational efficiency:** Small food owners now adopt automation software to survive with 2–3 staff rather than hire more labour.

## Business model
We combine a tiered SaaS platform with our own Tokyo based bakery-café. The two income streams are the SaaS and the café. 

### How the two revenue streams work together
* **The software runs the café.** Planned prep, live stock, and Sous Chef agents replace a store manager and extra counter staff, and they cut waste. The founder, one shop assistant, and one part-time helper run the shop. One baker joins in 2028.  
* **The café is the lab and the showroom.** Daily service tests each feature before a customer uses it. Owners of other bakeries and cafés see Kiji Pantry in a working shop.  
* **The café earns first.** It carries the company while the software wins its first customers. A larger share of sales and profit from the café in the first three years is part of the plan.  
* **The software scales.** One shop is full at 90 customers a day. The software has no such limit: the core market is about 95,000 shops in Japan, and much larger if we target overseas markets..

### Income Stream 1 - Kiji Pantry SaaS
| Plan  | Price / month | What a shop gets |
| ----- | ----- | ----- |
| Starter | ¥3,000 | Core features: Kiji Checkout, TV/tablet menus, QR orders, recipe margins |
| Growth | ¥9,800 + AI overage usage | Core features +  Sous Chef agents + Production Simulations |
| Pro | ¥29,800 + sensor kit | Core features +  Sous Chef agents + Production Simulations + Kiji Gantry telemetry, cameras, sensors, chiller probes, HACCP telemetry, multi-shop sync |

| SaaS | FY2027/10 | FY2028/10 | FY2029/10 |
| ----- | ----- | ----- | ----- |
| Target Paying shops | 5 | 30 | 100 |
| Starter / Growth / Pro | 3 / 2 / 0 (testing phase) | 20 / 8 / 2 | 55 / 35 / 10 |

* **Subscriptions:** the first shops pay from June 2027. The first year is a testing phase with roughly 5 pilot shops.   
* **Cost:** Cloudflare at ¥100 per shop per month, so costs are minimal. Agent costs will charge overage usage to the customer. There is no marketing cost and no support cost at this stage.

### Income Stream 2 - Flagship #1 Bakery-Café
* **Set-up, ¥10.1M:**   
  * equipment ¥3.5M + fit-out ¥4.0M,   
  * lease deposit ¥1.2M (6 months of rent), key money ¥0.2M (1 month of rent), and ¥1.2M for six months of rent before the opening.  
* **Profits:**  
  * **Products:** 21 products at [shop.kiji.sh](https://shop.kiji.sh/) prices with tax:   
    * financiers ¥250–¥380,   
    * drinks ¥450–¥680,   
    * pastries ¥680–¥800, the hotcake ¥1,200,   
    * pies, steak and pepper at ¥1,400 and curry chicken at ¥1,300.   
    * The café opens ~25 days a month.  
  * **Gift boxes:** a box of 6 financiers costs ¥2,160 with tax (¥2,000 without tax), in the shop and online. We sell 2 boxes a day in the first year, 4 in the second, and 6 in the third. A box costs ¥600 to make.  
* **Costs:**   
  * rent ¥200k a month from March 2027,   
  * ingredients and packaging 26% of sales, electricity, gas, and water 5%, and card fees 2.5%.   
  * The shop assistant earns ¥3.0M a year, plus 20% for social insurance and commuting.   
  * The part-time helper costs ¥1.2M a year from the opening.   
  * The baker earns ¥3.6M a year, plus 20%, from 2028.  
* **Team:**   
  * the founder bakes, one full-time shop assistant serves, and one part-time helper covers the busy hours and the days off.   
  * One baker joins in January 2028, when the café has more than 75 customers a day. We add shop staff only when the customers increase.

## What changes from the filed plan
The infrastructure from the filed startup plan (Seams secrets/permissions layer and agents) are already built and can be used as backend infrastructure for Kiji Pantry:

| Filed plan topic | In the Kiji Pantry plan |
| ----- | ----- |
| Seams agent infrastructure for Japanese SMEs | Same core engine, now focused on independent bakeries, pâtisseries, and cafés |
| Policy harness (limits, approvals, audit) | Kept as Kiji Pantry's approval and safety layer |
| Seams Wallet SDK | Seams Wallet deprecated (due to NSA concerns above).  We will integrate existing providers Square, KOMOJU, and GMO. |
| SaaS business model | Same structure with revised pricing and expanded product suite. Kiji Pantry is still a SaaS business model. |

## Revised 12-month plan
| Period | Software | Test kitchen and café |
| ----- | ----- | ----- |
| December 2026 – February 2027 | Company registration complete in December. Finalize Kiji Pantry core (Kitchen orchestration, Sous Chef agents, Kiji Checkout, live FIFO margins) and supplier workflows. | Sign the store lease by February. The store is also the company office. 保健所 (health centre) floor-plan consultation before the work starts. |
| March – May 2027 | Deploy Kiji Pantry in our own test kitchen (Register, QR, voice, afternoon prep holds), with design pilots from Tokyo pâtisseries and cafés. | Rent starts in March. Fit-out design and contractor. Food hygiene supervisor course. |
| June – August 2027 | The first shops pay from June. Business Manager application in July. | Equipment and fit-out complete. The first full-time shop assistant starts in July. 菓子製造業許可, 飲食店営業許可, and the HACCP hygiene plan by August. |
| September – November 2027 | All three tiers are open. 5 paying shops in the testing phase by 31 October, the end of the first fiscal year.  | The café opens in September with 40 customers a day, or ¥1.75M in sales a month. Gift boxes of financiers in the shop and online. |

## Food permits (summary)
Until permits are granted, the test kitchen takes no paid customer orders.

* 飲食店営業許可 (restaurant permit) for eat-in food and coffee.  
* 菓子製造業許可 (confectionery manufacturing permit) for take-away, shipped, and online baked goods.  
* 食品衛生責任者 (food hygiene supervisor), one per premises.  
* Food labelling on boxed products and a 特定商取引法 page for online sales.

[^1]:  Joint statement of ONCD, NSA and CISA, and NSA Cybersecurity Advisory ["Immediate Actions to Push Toward Post-Quantum"](https://media.defense.gov/2026/Dec/01/2004039413/-1/-1/0/CSA_Immediate_Actions_Push_Toward_PQC.PDF), December 2026.

[^2]:  On 30 November 2026, [Anthropic published algorithms for the lattice based signatures under ML-KEM and ML-DSA](https://x.com/AnthropicAI/status/2127538548119339339). While not practical today, it shows there may be weaknesses yet to be discovered via AI powered cryptanalysis.
