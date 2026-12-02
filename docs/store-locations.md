# Store Locations — Search & 3D Modeling State

Last updated: **2026-11-26**

This document tracks candidate Tokyo shop locations for Seams Pantry's first bakery and café unit, cost and site comparisons, live availability checks, and the 3D room modeling pipeline.

---

## 1. Current Summary

- **Top 2 modeled Kinshicho/Yokogawa candidates — BOTH unavailable as of 2026-11-26:**
  - **La Bertie Kinshi Koen 1F (`yokogawa-215128041`):** Confirmed **unavailable** — still occupied by `Patisserie maru's` (stale `ielove` listing). Keep the 3D hybrid storefront render (`inset alcove + timber runways + bi-fold window + front espresso bar`) as our reusable design reference for future units.
  - **Hata Bldg (畑ビル) 102 1F (`kinshicho-6992842011`):** **Effectively gone** — currently has **3 pending applications (`1番手〜3番手`)** ahead of us (`4番手` only). Treat as closed and move on.
- **Real estate agent's 5 listings:** All 5 are eliminated (2 underground B1F, 1 tiny 2F office, 1 windowless 10-min-walk snack bar, and 1 viable 1F unit in Machiya eliminated by a ~1-hour commute).
- **Asakusabashi t101940 (Higashi-Kanda Naito Bldg 1F):** Still live on `i-tenpo.com` as of 2026-11-23, but last updated **2026-07-29** (`確認中/現状渡し`). Needs REINS / agent vacancy confirmation (outside the strict Kinshicho/Skytree/Kameido walking box).
- **3D room models in repo (`assets/bakery-rooms/`):** 4 rooms modeled (`asakusabashi-t101940`, `kinshicho-6992842011`, `yokogawa-215128041`, `machiya-sun-reve`); `hongo-8257562` and `reference` removed. All pass WebGL zero-collision checks locally; `kinshicho-6992842011` and `yokogawa-215128041` exterior assets await R2 upload. Not yet deployed to production.
- **New modeling rule (2026-11-23):** Every location modeled going forward must also include its **exterior streetfront facade** (cladding, awning or shutters, fascia signage, ground-floor framing) and a dedicated **street-level front render (`-front.png`)** so frontage visibility can be evaluated alongside the interior floor plan.

---

## 2. Target Criteria & Deal Breakers (Agent Brief)

Send these filters to the real estate agent for the next batch:

- **Floor & Frontage:** **Standalone permanent street-level 1F store lease ONLY** (hard reject share kitchens, hourly spaces, pop-ups, daytime `間借り`, B1F basements, 2F walk-ups, and long narrow single-door tubes). Wide frontage and real display windows preferred.
- **Size:** **At least 30–35 m²** (9–11+ 坪; up to ~50 m²). Units around 25–26 m² feel too tight unless layout and frontage are exceptional.
- **Budget:** Up to **¥900,000/mo** (updated 2026-11-26) inside North Kinshicho and South Skytree so we see all available 1F stock, including larger flagship units.
- **Commute & area (ABSOLUTE HARD BOUNDARY — ZERO EXCEPTIONS):** Search **ONLY** inside these exact two zones:
  1. **North Kinshicho:** `Kinshi 1–4`, `Taihei 1–4`
  2. **South Skytree:** `Yokogawa 1–5`, `Narihira 1–5`, `Oshiage 1`
  - **Hard reject (NEVER show again):** South Kinshicho (`Kotobashi 1–5` — hostess-bar / nightlife / WINS district), ALL of `Kameido 1–9`, `Kiyosumi-Shirakawa`, `Oshiage 2–3`, Asakusa/Taito-ku, Ryogoku, Kyojima, Chitose, Morishita, Sumiyoshi, Mukojima, Midori, Kamezawa, Azumabashi, Honjo, Yahiro, Tachibana, Bunka, Higashi-Mukojima, Ojima, Kitasuna, Shiomi.
- **Use & utilities:** Western pastry, baked goods, and café (`洋菓子・焼き菓子・カフェ`, no alcohol required) permitted; exhaust duct / grease trap feasible; no competing-sweets ban from landlord or neighbors.

---

## 3. Candidate Ledger

### A. User's Own Finds (Active / Pending REINS Confirmation)

| Room ID | Building & Address | Floor & Area | Monthly (tax incl.) | Live Check (2026-11-23) | Notes |
| --- | --- | --- | --- | --- | --- |
| `asakusabashi-t101940` | **Higashi-Kanda Naito Bldg 1F**<br>Chiyoda-ku Higashi-Kanda 3-4-11<br>4–5 min from Asakusabashi Sta.<br>[i-tenpo](https://www.i-tenpo.com/t101940) · [Map](https://www.google.com/maps/search/?api=1&query=3-4-11+Higashi-Kanda+Chiyoda-ku+Tokyo) | 1F<br>34.71 m² (10.50 坪)<br>5.11 × 6.80 m | ¥173,250<br>(¥157,500 excl. tax) | **Live (HTTP 200)**, but last updated **2026-07-29** (`確認中/現状渡し`) | Reference 1F baseline. Modeled. ¥0 fixture fee; currently office as-is. Exterior photo available on i-tenpo (terracotta tile upper floors over light beige stone 1F with recessed dark-framed entrance). |
| `kinshicho-6992842011` | **Hata Bldg (畑ビル) 102 1F**<br>Sumida-ku Kinshi 2-10-7 (across from Kinshi Elem. School, same building as Coffee Tommy)<br>5 min Kinshicho Sta. · **~6–7 min walk from home**<br>[inshokuten 407308](https://www.inshokuten.com/bukken/bukkens/407308) · [Map](https://www.google.com/maps/search/?api=1&query=2-10-7+Kinshi+Sumida-ku+Tokyo) | 1F<br>25.00 m² (7.56 坪)<br>5.46 × 4.58 m | ¥132,000 | **Effectively gone (2026-11-26):** 3 applications pending ahead of us (`4番手`) | **8.5/10 (closed — 3 apps ahead).** Modeled. Wide double-shutter 1F corner skeleton, 3-yr fixed lease, 5 mo deposit (2 mo lost). F&B requires grease trap, possible rent adjustment, no smoke/odor/BGM. |

### B. Real Estate Agent's 5 Listings (All Eliminated)

| Unit | Address & Access | Floor & Area | Monthly (tax incl.) | Upfront Cash (excl. build-out) | 3-Yr Net Occupancy\* | Modeled? | Reason Eliminated |
| --- | --- | --- | --- | --- | --- | --- | --- |
| **Sun Reve Machiya 1F**<br>(`machiya-sun-reve`) | Arakawa-ku Machiya 2-17-7<br>6 min Machiya Sta. / 1 min tram<br>[Map](https://www.google.com/maps/search/?api=1&query=2-17-7+Machiya+Arakawa-ku+Tokyo) | 1F<br>25.74 m² (7.78 坪)<br>4.06 × 7.90 m | ¥121,000<br>(¥15,553/坪) | ~¥726,000 | ~¥4.86M | Yes (kept as ref) | **Deal breaker: ~1 hr commute each way.** Physically the best of the agent's 5 (2013 build, street-level glass door, existing hood/sink/gas/counter, 60A, ¥0 transfer fee). Note: bans alcohol & wagashi (neighboring Chikuryuan Okano wagashi shop at 2-17-2); landlord not invoice-registered. |
| **Denki Bosai Bldg 2F**<br>(電気防災ビル) | Chuo-ku Nihonbashi-Kodenmacho 17-4<br>3 min Kodenmacho / 4 min Bakurocho<br>[Map](https://www.google.com/maps/search/?api=1&query=17-4+Nihonbashi-Kodenmacho+Chuo-ku+Tokyo) | 2F<br>21.25 m² (6.43 坪) | ¥132,000<br>(¥20,529/坪) | ~¥1.00M (est.) | ~¥5.28M (+¥165k renewal) | No | **2F walk-up, office spec, too small.** Best neighborhood of the 5 (specialty bakery/coffee hub; CROISSANT hifumi is at 17-4 and 123BAGEL nearby), but 2F hurts drop-in traffic and office-to-bakery build-out is costly. |
| **Kushida Heights 1F**<br>(串田ハイツ南側店舗) | Koto-ku Kameido 3-49-1<br>10 min Kameido Sta.<br>[Map](https://www.google.com/maps/search/?api=1&query=3-49-1+Kameido+Koto-ku+Tokyo) | 1F<br>27.27 m² (8.25 坪) | ¥107,800<br>(¥13,067/坪) | ~¥630,000 (flyer) | ~¥4.31M–¥4.42M | No | **Weak daily location & poor F&B spec.** 10-min walk on a quiet street (busy only during Kameido Tenjin festivals), wood-frame snack bar, windowless door, no exhaust duct, no grease trap, 9-yr fixed lease with mid-term key money every 3 yr. |
| **Toyo Plaza Hirai B102**<br>(東洋プラザ平井) | Edogawa-ku Hirai 3-28-1<br>4 min Hirai Sta. (south shotengai)<br>[Map](https://www.google.com/maps/search/?api=1&query=3-28-1+Hirai+Edogawa-ku+Tokyo) | B1F<br>25.94 m² (7.85 坪) | ¥150,645<br>(¥19,190/坪) | ~¥1.2M–¥1.5M (flyer) | ~¥6.15M | No | **Underground B1F bar and expensive.** Dearer than better 1F units, poor street visibility for a bakery, steep 1.5-month renewal fee every 2 yr, designated utility/waste vendors. |
| **HP Hongo Bldg B1F**<br>(`hongo-8257562`) | Bunkyo-ku Hongo 3-24-2<br>7 min Hongo-sanchome Sta.<br>[Map](https://www.google.com/maps/search/?api=1&query=3-24-2+Hongo+Bunkyo-ku+Tokyo) | B1F<br>30.10 m² (9.11 坪)<br>4.05 × 8.08 m | ¥195,690<br>(¥190,190 + ¥5,500 water) | ~¥1.4M–¥1.6M+ | ~¥7.6M+ | Removed | **Underground B1F skeleton and highest cost.** 6-month deposit (~¥1.02M) with 55% lost at exit plus full skeleton build-out. |
| **Tsukasa Corpo 101** *(agent batch 2, 2026-11-26)* | Sumida-ku **Yahiro 6-17-12** (2 min Yahiro Sta.) | 1F · 32.00 m² (9.68 坪) | ¥110,000 | ~¥880k | ~¥4.3M | No | **Hard reject: wrong area (`Yahiro 6`, ~3 km NE past Skytree).** 1979 RC, 3-yr fixed lease, 6 mo deposit. |
| **Wako Yahiro Bldg 1F** *(agent batch 2, 2026-11-26)* | Sumida-ku **Yahiro 5-32-7** (2 min Yahiro Sta.) | 1F · 26.64 m² (8.06 坪) | ¥145,200 (¥143k + ¥2.2k) | ~¥950k | ~¥5.4M | No | **Hard reject: wrong area (`Yahiro 5`, ~3 km NE past Skytree).** Clean 2008 corner glass shell, but far outside target zones. |
| **Higashi-Mukojima 1 Izakaya 1F** *(agent batch 2, 2026-11-26; athome 69913297084)* | Sumida-ku **Higashi-Mukojima 1** (6 min Hikifune Sta.) | 1F · 28.77 m² (8.70 坪) | ¥99,000 | ~¥600k | ~¥3.9M | No | **Hard reject: wrong area (`Higashi-Mukojima 1`) + 1960 pre-code wood shell** (rundown former izakaya `ハナヨシ`). |

\* *3-year net occupancy includes 36 months rent/management, non-refundable deposit depreciation, key money, brokerage (estimated at 1 month + tax where omitted on flyers), and scheduled renewal/mid-term/guarantor fees where stated. Excludes refundable deposit portions, fire insurance, and build-out capex.*

### C. Multi-Portal Search Batch 1 (2026-11-23 — athome, i-tenpo, inshokuten, hatomark, HOME'S)

| Score | Unit & Area | Floor & Area | Monthly Total | User Feedback & Area Notes | Links |
| --- | --- | --- | --- | --- | --- |
| **3/10** | **Kameido 5-chome — Lupinus 0102** (Koto, 5 min Kameido) | 1F · 28.11 m² | ¥165,000 | **Downgraded 2026-11-26 (3/10):** tiny and terrible location — 3–5 min walk off the main Kameido road, pain to walk to. | [HOME'S](https://www.homes.co.jp/chintai/b-37051880031978/) |
| **7/10** | **Mukojima 1-chome** (Sumida, 5 min Oshiage / Skytree / Honjo-Azumabashi) | 1F · 27.84 m² | ¥160,000 (+¥500) | Location OK; floor plan hidden behind inshokuten login. Slightly under 30 m² target. | [inshokuten](https://www.inshokuten.com/bukken/bukkens/407010) |
| **7/10** | **Nishi-Ojima / Ojima 2-chome** (Koto, 3 min Nishi-Ojima) | 1F · 38.83 m² | ¥165,000 | Good layout & size. Everyday residential area (good local bakery demand on Rakan-dori/Meiji-dori, not a gift destination). **Drawback:** inconvenient 2-train/bus commute. | [athome](https://www.athome.co.jp/rent_store/6990898685/) |
| **7/10** | **Bunka 1-chome — Tasty Heights 1F (`テイスティハイツ`)**<br>`墨田区文花1-10-6` · 10 min Oshiage · 7 min bike / 19 min walk / `錦37` bus from Taihei 3 | 1F · **42.19 m²** (12.76 坪) | **¥148,500** (`~¥166k/mo` 3-yr effective, `¥0` mgmt) | **Deep audit 2026-11-27 (previously rated 7/10):** Fair, unpadded lease (`4 mo` refundable store dep, `¥0` cut, `1 mo` key, `¥0` planning fee, `¥0` buyout, `~¥1.13M` upfront), heavy F&B + bakery/café explicitly OK, flush 4-panel glass. **Catches:** full raw concrete skeleton (`¥6M–¥10M` build-out; utilities/toilet/ceiling unconfirmed under 2F–5F flats), vacant since 2022+, quiet backstreet (destination/local regulars only, opposite Vapore 4.5★). | [athome 6970832614](https://www.athome.co.jp/rent_store/6970832614/) · [at-office](https://www.at-office.jp/detail/202211/1/) |
| **6/10** | **Asakusabashi 2-chome** (Taito, 4 min Asakusabashi) | 1F · 26.30 m² | ¥176,000 | Decent location, but too small (<30 m²), odd layout, narrow frontage (bad for window shopping). | [athome](https://www.athome.co.jp/rent_store/6992221928/) |
| **7/10** | **Kameido 4-chome Detached 1F** (`4-18-19 Kameido`, 5 min Kameido) | 1F · 30.89 m² | ¥158,780 | **Visited 2026-11-24 (7/10):** easier to reach by bus; big construction in front right now; **no toilet installed** is annoying. | [athome](https://www.athome.co.jp/rent_store/1192035724/) |
| **6/10** | **Torigoe 1-chome — Watanabe Bldg** (Taito, 8–9 min Shin-Okachimachi / Asakusabashi) | 1F · 35.20 m² | ¥176,000 (+¥2.1M buyout) | Long narrow single-door layout (bad frontage) and dead zone between stations. | [athome](https://www.athome.co.jp/rent_store/6990009197/) |
| **4/10** | **Asakusabashi 2-chome** (Taito, 4 min Asakusabashi) | 1F · 29.75 m² | ¥176,000 excl. | Long narrow store; rejected. | [i-tenpo](https://www.i-tenpo.com/t53127) |
| **3/10** | **Shiomi 1-chome** (Koto, 6 min Shiomi) | 1F · 26.14 m² | ¥180,000 | Hard daily commute + awkward small layout. | [athome](https://www.athome.co.jp/rent_store/6989878459/) |
| **3/10** | **Kitasuna 4-chome — West Sunagin** (Koto, 14 min Nishi-Ojima) | 1F · 28.50 m² | ¥148,500 | Difficult daily commute (far from rail). | [hatomark](https://www.hatomarksite.com/search/zentaku/bukken/5102840815) |
| **Pass** | **Kanda-Mitoshirocho** (Chiyoda, 2 min Ogawamachi) | 1F · 26.00 m² | ¥154,000 | Hard commute + under 30 m². | [inshokuten](https://www.inshokuten.com/bukken/bukkens/405699) |

### D. Olinas-Radius Search Batch 2 (2026-11-23 — 1F, ~30–55 m², ≤ ¥300k/mo, Wide Frontage Focus)

*Exhaustive scan across `athome.co.jp`, `homes.co.jp`, `inshokuten.com`, `i-tenpo.com`, `hatomarksite.com`, and `inuki-honpo.jp` in Sumida-ku & Kameido. Immediate 1–7 min blocks (`太平`, `錦糸`, `業平`, `横川`, `押上`) currently have no publicly listed 30+ m² F&B-permitted 1F units (1F hits there are `飲食店不可` or residential); strongest live inventory sits 8–15 min on foot (4–6 min by bike).*

| # | Unit & Walk from Olinas | Floor & Area | Monthly Total | Frontage, Utilities & Terms | Links |
| --- | --- | --- | --- | --- | --- |
| **1** | **Midori 2-chome New Build (Dec 2026)**<br>~14–15 min walk WSW (5–6 min bike) · 11 min Ryogoku / Morishita | 1F · **52.90 m²** (16.0 坪)<br>*(also **55.48 m²** at ¥286k)* | **¥264,000** (mgmt ¥0)<br>*(¥286,000 for 55.5 m²)* | **Full-width dark-framed floor-to-ceiling glass**, clean wide rectangular plan, **light F&B explicitly allowed** (`軽飲食可能・重飲食不可`), 3-yr ordinary lease, 1 mo key money, ¥0 buyout. | [52.9 m² HOME'S](https://www.homes.co.jp/chintai/b-37052670090434/) · [55.5 m² HOME'S](https://www.homes.co.jp/chintai/b-37052670090435/) |
| **2** | **Lions Sumida Park 1F** (Mukojima 2-chome) · **3/10**<br>~13–15 min walk NW (5 min bike) · 11 min Skytree / 12 min Oshiage | 1F · **47.40 m²** (14.33 坪) | **¥220,000** (¥209k + ¥11k) | **Rejected (3/10):** poor location; wide 2-bay streetfront on 15 m road, 3 vent ducts, 3-phase power + city gas, `●軽飲食可●`. | [athome 6992502737](https://www.athome.co.jp/rent_store/6992502737/) · [i-tenpo t92426](https://www.i-tenpo.com/t92426) |
| **3** | **Wakaju Bldg 101** (Kameido 3-23-11) · **3/10**<br>~8–11 min walk E/NE · [Map](https://www.google.com/maps/search/?api=1&query=3-23-11+Kameido+Koto-ku+Tokyo) | 1F · **28.98 m²** (8.76 坪) | **¥101,200** (¥95.7k + ¥5.5k) | **Visited 2026-11-24 — Rejected (3/10):** bad location despite wide 2-bay arched glass and 3-phase power. | [athome 6992596960](https://www.athome.co.jp/rent_store/6992596960/) |
| **4** | **Kotobashi 1-chome Bistro 居抜き** · **6/10**<br>~10–12 min walk SW · 5–7 min Kinshicho Sta. | 1F · **30.66 m²** (9.27 坪) | **¥220k–¥231k** | **6/10:** expensive for the location and size. Terrace next to park; public photos & floor plan on `sonomama.net`. | [sonomama 75050](https://www.sonomama.net/app/?action=public_property_detail&pid=75050) · [inshokuten 404084](https://www.inshokuten.com/bukken/bukkens/404084) |
| **5** | **Mukojima 1-chome Corner 1F** · **3/10**<br>~14–16 min walk NW · 6 min Honjo-Azumabashi | 1F · **27.84 m²** (8.42 坪) | **¥160,000** (mgmt ¥0) | **Rejected (3/10):** bad location and layout despite corner wrap-around glass wall. | [athome 6992527229](https://www.athome.co.jp/rent_store/6992527229/) |
| **6** | **Urbanex Ryogoku Residence #2** (Midori 2-chome) · **4/10**<br>~15 min walk WSW · 6 min Ryogoku Sta. | 1F · **42.69 m²** (12.91 坪) | **¥297,000** (mgmt ¥0) | **Rejected (4/10):** requires train ride, not walkable. Brand-new Sep 2026 RC, floor-to-ceiling glass bays. | [hatomark 5104704030](https://www.hatomarksite.com/search/zentaku/bukken/5104704030) |
| **7** | **Kameido 4-chome Wide Glass 1F** · **6/10** *(downgraded from 7.5)*<br>6 min Kameido Sta. | 1F · **32.96 m²** (9.97 坪) | **¥247,500** excl. tax (~¥272k incl.) | **Visited 2026-11-24 (6/10):** too far from the main road and hard to get to despite wide glass storefront. | [i-tenpo t85013](https://www.i-tenpo.com/t85013) |
| **8** | **Kotobashi 4-chome 1F** · **5/10** *(downgraded from 7/10 on 2026-11-26)*<br>4–6 min Kinshicho Sta. | 1F · **42.77 m²** (12.94 坪) | **¥231,000** (¥220k + ¥11k, tax incl.) | **5/10:** expensive for what it is, annoying on foot, and inside Kotobashi's hostess-bar / nightlife zone. | [temposmart 228490](https://www.temposmart.jp/estates/228490) |
| **9** | **Green Plaza Kinshicho 101** *(Kotobashi 2-5-1)* · **6/10**<br>6 min Kinshicho Sta. · ~11 min walk SW · [Map](https://www.google.com/maps/search/?api=1&query=2-5-1+Kotobashi+Sumida-ku+Tokyo) | 1F corner · **46.86 m²** (14 坪) | **¥338,800** (¥308k + ¥30.8k, tax incl.) | **6/10:** a bit annoying to reach and slightly expensive; office spec, F&B unconfirmed. | [TEMPOLY](https://tempoly.jp/property/O-013508251-101) |
| **10** | **Bellgreen Kinshicho 103** *(Kotobashi 4-10-13)* · **5/10**<br>4–5 min Kinshicho Sta. · ~9 min walk S on Yotsume-dori · [Map](https://www.google.com/maps/search/?api=1&query=4-10-13+Kotobashi+Sumida-ku+Tokyo) | 1F · **49.58 m²** (15.0 坪) | **¥374,000** (mgmt ¥0, tax incl.) | **5/10:** wide ~6.39 m glass frontage on Basha-dori, café/light F&B allowed, ¥0 buyout; 4 mo deposit (3 mo lost), 2 mo key money, fixed-term sublease until Jun 2032. | [athome 6991387815](https://www.athome.co.jp/rent_store/6991387815/) · [6991420749](https://www.athome.co.jp/rent_store/6991420749/) · [temposmart 210455](https://www.temposmart.jp/estates/210455) |
| **11** | **LUMIEC KINSHICHO 1F** *(Kotobashi 2-8-7)* · **4/10**<br>5 min Kinshicho Sta. · ~10–12 min walk SW · [Map](https://www.google.com/maps/search/?api=1&query=2-8-7+Kotobashi+Sumida-ku+Tokyo) | 1F · **41.08 m²** (12.4 坪) | **¥385,000** (mgmt ¥0, tax incl.) | **4/10:** annoying to reach and a bit too expensive despite Jun 2026 new RC, WC + AC, light F&B allowed, ¥0 key money. | [TEMPOLY O-13508287-1](https://tempoly.jp/property/O-13508287-1) · [inuki-ichiba 51722](https://inuki-ichiba.jp/rent/51722) · [i-tenpo t100963](https://www.i-tenpo.com/t100963) |
| **12** | **Narihira 4-chome 1F** · **4/10**<br>3 min Oshiage B1 · ~6–8 min walk straight N | 1F · **71.28 m²** (21.6 坪) | **¥345k–¥379k** (mgmt ¥0) | **4/10:** bad foot traffic and expensive (moderately convenient to reach); light F&B conflict across duplicate listings. | [temposmart 227207](https://www.temposmart.jp/estates/227207) · [i-tenpo t62821](https://www.i-tenpo.com/t62821) |

*Exhaustive check through Batch 5 (2026-11-24, up to ¥400k/mo across 14 portals): **Oshiage 1-chome (50 m²)** is disqualified (`飲食不可`). **BASE OSHIAGE** in Narihira 5 (`22.76 m²`, ¥205k, [athome 1193534124](https://www.athome.co.jp/rent_store/1193534124/)) rated **6/10** (modern layout, too small). All public Sumida + Kinshicho portal inventory up to ¥400,000/mo is now mapped.*

### E. Kinshicho Direct-Line & New-Portal Search Batch 6 (2026-11-24 — ≤ ¥300,000/mo Max)

*Checked 3 fresh Kinshicho portals (`tenant-shop.com`, `chintai-jimusho.com`, `sonomama.net` — 0 new walkable Kinshicho F&B hits, but unlocked public photos for Kotobashi 1 Bistro) plus 1–2 direct stops from Kinshicho (**Sumiyoshi, Kiyosumi-Shirakawa, Asakusabashi, Kuramae, Bakurocho**; 30–55 m², wide glass frontage).*

| # | Unit & Commute from Home | Floor & Area | Monthly Total | Frontage, F&B & Notes | Links |
| --- | --- | --- | --- | --- | --- |
| **1** | **PRISM Inn Komagata Asakusa 1F** (Higashi-Komagata 1, Sumida) · **6/10**<br>6 min Asakusa / 7 min Kuramae · ~8–10 min bike W | 1F · **31.84 m²** (9.63 坪) | **¥256,000** (¥245k + ¥11k) | **6/10:** clean layout and nice renovation canvas, but dead area and expensive. Dec 2022 RC, wide glass + double doors on Kiyosumi-dori; café/light F&B allowed. | [athome 6992724006](https://www.athome.co.jp/rent_store/6992724006/) · [6992955521](https://www.athome.co.jp/rent_store/6992955521/) |
| **2** | **Sumiyoshi 2-chome Corner 1F** · **5/10**<br>1 min Sumiyoshi Sta. (8 min walk + Hanzomon train + walk) | 1F corner · **28.00 m²** (8.47 坪) | **¥181,500** incl. tax (¥165k excl.) | **5/10:** too far (requires 8 min walk to Hanzomon Line + train + walk). Wide double-slider corner glass frontage. | [i-tenpo t102784](https://www.i-tenpo.com/t102784) |
| **3** | **Sumiyoshi 2-chome 1F** · **5/10**<br>2 min Sumiyoshi Sta. (8 min walk + Hanzomon train + walk) | 1F · **30.00 m²** (9.07 坪) | **¥165,000** incl. tax (mgmt ¥0) | **5/10:** too far (same Hanzomon train friction). Lists café / food retail / F&B allowed, ¥0 buyout. | [temposmart 217236](https://www.temposmart.jp/estates/217236) |
| **4** | **Yanagibashi 1-chome 1F–2F**<br>2 min Asakusabashi Sta. (2 stops / 4 min JR Sobu from Kinshicho) | 1F–2F · **38.70 m²** (11.7 坪) | **¥300,000** incl. tax (mgmt ¥0) | Café / food retail / F&B listed as permitted, former retail shop, ¥0 buyout, 6 mo deposit, 2 mo key money, 5-yr fixed lease. Split 1F–2F; photos behind login. | [temposmart 215471](https://www.temposmart.jp/estates/215471) |
| **5** | **Kuramae MORI Bldg 1F** *(oversized 58 m² note)*<br>4 min Kuramae Sta. | 1F · **58.08 m²** (17.57 坪) | **¥214,500** incl. mgmt | Large 58 m² 1F unit at ¥214.5k/mo right near Kuramae Sta.; check frontage & F&B terms if 58 m² is acceptable. | [athome 6992879590](https://www.athome.co.jp/rent_store/6992879590/) |

### F. Strict 1.0 km Radius Search Batch 7 (2026-11-24 — ¥380k–¥500k/mo Max)

*Exhaustive scan across 9 portals (`athome`, `homes`, `hatomark`, `tempoly`, `inshokuten`, `i-tenpo`, `temposmart`, `inuki-ichiba`, `sonomama`) strictly within 1.0 km of Olinas Kinshicho. **Cross-portal disqualification:** `MEIN SCHLOSS亀戸 1階` (`athome 1192525024`, Kameido 2, 53 m², ¥352.7k) matches `temposmart 203173` (`飲食不可`).*

| # | Unit, Address & Walk from Home | Floor & Area | Monthly Total | Frontage, F&B & Verdict | Links |
| --- | --- | --- | --- | --- | --- |
| **1** | **Kamezawa 4-chome New-Build 1F** · **5/10**<br>~8–11 min walk W · 7 min JR Kinshicho | 1F · **61.95 m²** (18.7 坪) | **¥468,250** (tax incl.) | **Rejected (5/10):** poor location despite 2025-10 F&B-permitted skeleton. | [inuki-ichiba 49372](https://inuki-ichiba.jp/rent/49372) |
| **2** | **FUJI Kameido Cross 1F** (`2-44-4 Kameido`) · **6/10**<br>~11–12 min walk E · 8 min Kameido Sta. · [Map](https://www.google.com/maps/search/?api=1&query=2-44-4+Kameido+Koto-ku+Tokyo) | 1F · **40.02 m²** (12.1 坪) | **¥385,000** (¥368.5k + ¥16.5k) | **Rejected (6/10):** bad layout & louver facade despite 6 months free rent and bakery recommendation. | [sonomama 75212](https://www.sonomama.net/app/?action=public_property_detail&pid=75212) · [hatomark 5104682835](https://www.hatomarksite.com/search/zentaku/bukken/5104682835) |
| **3** | **Oguro Bldg 101** (`2-25-3 Kameido`) · **4/10**<br>~11 min walk E · 5 min Kameido Sta. · [Map](https://www.google.com/maps/search/?api=1&query=2-25-3+Kameido+Koto-ku+Tokyo) | 1F · **63.60 m²** (19.0 坪) | **¥385,000** (¥363k + ¥22k) | **Rejected (4/10):** inconvenient location; deep single-bay izakaya layout. | [TEMPOLY](https://tempoly.jp/property/O-136112253-101) |
| **4** | **Kinshi 4-chome Detached 1F** (`4-11-5 Kinshi`) · **Pass**<br>**~5 min walk S** (Hokusai-dori) · [Map](https://www.google.com/maps/search/?api=1&query=4-11-5+Kinshi+Sumida-ku+Tokyo) | 1F · **25.00 m²** (8.0 坪) | **¥418,000** (mgmt ¥0) | **Rejected (Pass):** convenient location, but ¥418k/mo (+ ¥3.8M deposit & ¥1.25M key money) is far too expensive for 25 m² with no duct/grease trap. | [TEMPOLY](https://tempoly.jp/property/O-135074115-1) |

### G. Toei Bus 都08 (T08) Corridor Search Batch 8 (2026-11-24 — ≤ ¥500k/mo)

*Scanned `athome`, `homes`, `temposmart`, and `inshokuten` directly along the T08 bus corridor (`Azumabashi 1–3`, `Higashi-Komagata 2–4`, `Narihira 1–3`, `Kaminarimon 1–2`, `Hanakawado 1–2`, `Komagata 1–2`, `Asakusa 1–2`, `Nishiasakusa 1–2`). Also confirmed 0 hidden 1F/1F+2F/shop-house F&B units in the 5 closest blocks (`Taihei`, `Kinshi`, `Yokogawa`, `Narihira`, `Oshiage 1–2`) across `zennichi.net`, `fudousan.or.jp`, `athome`, and `homes`.*

| # | Unit & T08 Bus Access | Floor & Area | Monthly Total | Frontage, F&B & Catch | Links |
| --- | --- | --- | --- | --- | --- |
| **1** | **Azumabashi 1-chome Corner 1F** · **2/10**<br>3 min Honjo-Azumabashi T08 stop · 6 min Asakusa | 1F · **66.12 m²** (20.0 坪) | **¥484,000** (mgmt ¥0) | **Rejected (2/10).** Wide corner lot on Asakusa-dori, 10 mo deposit, 5-yr fixed lease. | [athome 6992779284](https://www.athome.co.jp/rent_store/6992779284/) · [inshokuten 405393](https://www.inshokuten.com/bukken/bukkens/405393) |
| **2** | **Maruyama Bldg 1F** (Komagata 2 — Taito-ku) · **2/10**<br>6 min Asakusa | 1F · **33.76 m²** (10.2 坪) | **¥352,000** (mgmt ¥0) | **Rejected (2/10):** Asakusa/Taito-ku, not Sumida-ku. | [temposmart 226732](https://www.temposmart.jp/estates/226732) |
| **3** | **Hanakawado 2-chome 1F** (Taito-ku) · **2/10**<br>5–6 min Asakusa | 1F · **52.89 m²** (16.0 坪) | **¥480,000** | **Rejected (2/10):** Asakusa/Taito-ku, not Sumida-ku. | [temposmart 222019](https://www.temposmart.jp/estates/222019) |
| **4** | **Komagata 2-chome Edo-dori 1F** (Taito-ku) · **2/10**<br>5 min Asakusa | 1F · **36.00 m²** (10.9 坪) | **Consult** | **Rejected (2/10):** Asakusa/Taito-ku, not Sumida-ku. | [temposmart 228501](https://www.temposmart.jp/estates/228501) |

### H. Remaining Sumida-ku Complete Sweep Batch 9 (2026-11-24 — Sumida-ku ONLY, ≤ ¥500k/mo)

*Checked local broker `kinshi-fudousan.jp` (only 1 live shop: Kinshi 4, 51.89 m² at ¥605,000/mo — over cap) plus every remaining Sumida-ku chome (`Oshiage 3`, `Kyojima`, `Honjo`, `Ishiwara`, `Kamezawa`, `Kikukawa`, `Tatekawa`, `Chitose`, `Ryogoku`, `Midori 1/3/4`) across `athome`, `temposmart`, and `inshokuten`. 100% of public Sumida-ku 1F F&B portal inventory up to ¥500k/mo is now mapped.*

| # | Unit & Sumida Location | Floor & Area | Monthly Total | Frontage, F&B & Terms | Links |
| --- | --- | --- | --- | --- | --- |
| **1** | **Ryogoku 4-chome 1F** · **2/10**<br>3 min Oedo Ryogoku | 1F · **42.55 m²** (12.9 坪) | **¥220,000** (mgmt ¥0) | **Rejected (2/10):** outside Kinshicho. | [temposmart 203874](https://www.temposmart.jp/estates/203874) |
| **2** | **Kyojima 1-chome 1F** · **2/10**<br>1 min Keisei-Hikifune | 1F · **63.27 m²** (19.1 坪) | **¥330,000** (mgmt ¥0) | **Rejected (2/10):** outside Kinshicho. | [temposmart 211131](https://www.temposmart.jp/estates/211131) |
| **3** | **Chitose 3-chome 1F** · **2/10**<br>3 min Morishita | 1F · **61.44 m²** (18.6 坪) | **¥352,000** (¥330k + ¥22k) | **Rejected (2/10):** outside Kinshicho. | [athome 6992973491](https://www.athome.co.jp/rent_store/6992973491/) · [inshokuten 404948](https://www.inshokuten.com/bukken/bukkens/404948) |

*Over-size Sumida note (>75 m²):* **TOMORU TOKYO KYOJIMA 1F** (Kyojima 2, **79.45 m²**, ¥475.7k, new Jun 2026, 3.3 m ceiling, wide glass, bakery/cake/café allowed: [athome 6991352844](https://www.athome.co.jp/rent_store/6991352844/)).

*Filtered out on T08 corridor: Nishiasakusa 1 (`temposmart 212349`, 32.64 m², ¥252.4k) sits inside a shared residential hallway (no streetfront); Asakusa 1 Tanuki-dori units (`inshokuten 406592` & `400178`) are narrow tubes with ¥7M–¥8.8M buyouts.*

### I. Uncapped Kinshicho Complete Inventory — Batch 10 (2026-11-24 — NO Price Cap)

*Exhaustive scan with no rent ceiling across 10 portals (`athome`, `homes`, `tempoly`, `hatomark`, `inshokuten`, `temposmart`, `i-tenpo`, `inuki-ichiba`, `sonomama`, `kinshi-fudousan`) for every live 1F (or 1F-included) F&B-eligible storefront in **Kinshi 1–4**, **Taihei 1–4**, and **Kotobashi 1–4**. Excluded explicit `飲食店不可` (`Shine Park Kinshicho 101`) and `Kotobashi 5` (outside 1–4).*

#### North of JR Kinshicho (`Kinshi 1–4`, `Taihei 1–4`)

| Status | Unit & Address | Floor & Area | Monthly Total | Frontage, F&B & Terms | Links |
| --- | --- | --- | --- | --- | --- |
| **5/10** | **Kinshi 4-chome 1F** (across from Lotte City Hotel, former Ezo Ramen)<br>2–4 min Kinshicho · ~3–4 min walk from Olinas | 1F · **51.89 m²** (15.69 坪) | **¥605,000** (mgmt ¥0) | **5/10:** expensive; owner does not seem serious about leasing. Heavy & light F&B allowed; skeleton w/ WC, vent, gas; 8 mo guarantee (2 mo lost), 1 mo key money, 3-yr fixed lease. | [athome 6992842152](https://www.athome.co.jp/rent_store/6992842152/) · [hatomark 5104932959](https://www.hatomarksite.com/search/zentaku/bukken/5104932959) · [kinshi-fudousan](https://www.kinshi-fudousan.jp/kasi-tenpo/detail-6aeec2bf88b0c91487f3d9e1/) |
| **Too big** | **Taihei 4-chome 1F–3F Whole Bldg** (next to major burger chain near Olinas & Kinshi Park)<br>5 min Kinshicho · ~1–3 min walk from Olinas | 1F–3F (`一棟貸し`) · **118.60 m²** (35.94 坪, ~12 坪/floor) | **¥530,000** (mgmt/deposit behind login) | **10/10 location, too big & pricey** (would be **9/10** at half size/cost). Heavy & light F&B allowed; roadside former soba shop (`居抜き`), buyout negotiable; exact banchi & photos behind free `inshokuten` login. | [inshokuten 406710](https://www.inshokuten.com/bukken/bukkens/406710) |
| **2/10** | **Kinshicho Park Heights 1F–2F** (`Kinshi 1`, Dai-2 Miyata Bldg)<br>5 min Kinshicho | 1F–2F maisonette · **300.19 m²** (90.80 坪) | **¥913,000** (mgmt ¥0) | **2/10:** poor location and expensive. South-facing corner lot + lift; F&B unconfirmed. | [athome 6992965260](https://www.athome.co.jp/rent_store/6992965260/) · [hatomark 5104940270](https://www.hatomarksite.com/search/zentaku/bukken/5104940270) · [temposmart 230126](https://www.temposmart.jp/estates/230126) |
| **8.5/10** | **Hata Bldg 102** (`Kinshi 2-10-7`) | 1F corner · **25.00 m²** (7.56 坪) | **¥132,000** | Current leader; modeled with exterior facade. | [inshokuten 407308](https://www.inshokuten.com/bukken/bukkens/407308) |
| **Pass (Fee-padded)** | **Taihei 1-chome 1F North (`太平一丁目店舗 1階北側`)**<br>Facing Kuramaebashi-dori (`蔵前橋通り沿い`) · 10–12 min Kinshicho | 1F (1971 2F wood) · **26.51 m²** (8.02 坪) | **¥209,000** (`~¥254k/mo` 3-yr effective) | **Rejected 2026-11-27 (fee-padded):** `¥170k` headline hides `¥22k` mgmt + 10% tax + `¥1.31M` lost upfront fees (`2 mo` key, `1 mo` planning, `2 mo` lost dep, brokerage, guarantor) + `1.5 mo` Yr-2 renewal = **`~¥254k/mo`** effective (`~¥296k/mo` with `¥1.5M` buyout) for a 26.5 m² 1971 wood box. | [athome 6992995548](https://www.athome.co.jp/rent_store/6992995548/) · [inshokuten 408955](https://www.inshokuten.com/bukken/kanto/408955) · [temposmart 231129](https://www.temposmart.jp/estates/231129) |
| **Pass** | **Kinshi 4 Detached 1F** (`Kinshi 4-11-5`) | 1F · **25.00 m²** (8.0 坪) | **¥418,000** | Previously rejected (overpriced for 25 m², narrow bay, no duct). | [TEMPOLY](https://tempoly.jp/property/O-135074115-1) |
| **Salon only** | **Royal Heights Kinshicho 101** (`Taihei 4-13-5`) | 1F · **30.49 m²** (9.22 坪) | **¥150.7k–¥167.2k** | **10/10 location**, but restricted to nail-salon type businesses (auto-lock, ¥1.1M buyout, no sidewalk sign). | [athome 6992723599](https://www.athome.co.jp/rent_store/6992723599/) · [sonomama 75040](https://www.sonomama.net/app/?action=public_property_detail&pid=75040) |

#### South of JR Kinshicho (`Kotobashi 1–4`)

| Status | Unit & Address | Floor & Area | Monthly Total | Frontage, F&B & Terms | Links |
| --- | --- | --- | --- | --- | --- |
| **1/10** | **Nissan Bldg 1F** (`Kotobashi 3-11-3`)<br>2 min JR Kinshicho | 1F · **82.60 m²** (25.0 坪) | **¥1,320,000** (¥1,265k + ¥55k) | **1/10:** too expensive overall and per m². | [TEMPOLY O-135083113-1](https://tempoly.jp/property/O-135083113-1) |
| **2/10** | **Sankei 85 Bldg 1F** (`Kotobashi 2-6-12`)<br>1–5 min JR Kinshicho | 1F corner · **134.48 m²** (40.68 坪) | **¥1,387k–¥1,423k** (+ signage/trash) | **2/10:** too expensive. | [TEMPOLY O-0135082612-1](https://tempoly.jp/property/O-0135082612-1) · [inshokuten 402188](https://www.inshokuten.com/bukken/bukkens/402188) · [temposmart 220222](https://www.temposmart.jp/estates/220222) |
| **2/10** | **Kotobashi 4-chome Compact 1F**<br>3 min JR Kinshicho | 1F · **17.00 m²** (5.14 坪) | **¥350,000** (¥330k + ¥20k) | **2/10:** expensive for its size, no photos. | [inshokuten 400209](https://www.inshokuten.com/bukken/bukkens/400209) · [temposmart 217341](https://www.temposmart.jp/estates/217341) |
| **5/10** | **Bellgreen Kinshicho 103** (`Kotobashi 4-10-13`) | 1F · **49.58 m²** (15.0 坪) | **¥374,000** | **5/10:** wide ~6.35 m Basha-dori frontage, café/light F&B allowed, ¥0 buyout. | [athome 6991387815](https://www.athome.co.jp/rent_store/6991387815/) · [sonomama 74149](https://www.sonomama.net/app/?action=public_property_detail&pid=74149) · [temposmart 210455](https://www.temposmart.jp/estates/210455) |
| **4/10** | **LUMIEC KINSHICHO 1F** (`Kotobashi 2-8-7`) | 1F · **41.08 m²** (12.4 坪) | **¥385,000** | **4/10:** annoying to reach and a bit too expensive. | [TEMPOLY O-13508287-1](https://tempoly.jp/property/O-13508287-1) · [i-tenpo t100963](https://www.i-tenpo.com/t100963) |
| **6/10** | **Kotobashi 1 Bistro 1F** | 1F · **30.66 m²** (9.27 坪) | **¥220k–¥231k** | **6/10:** slightly annoying to reach. | [sonomama 75050](https://www.sonomama.net/app/?action=public_property_detail&pid=75050) |
| **5/10** | **Kotobashi 4 Chinese 居抜き 1F** | 1F · **42.77 m²** (12.94 坪) | **¥231,000** | **5/10 (downgraded 2026-11-26):** pricey, poor walkability, Kotobashi nightlife/hostess-bar area. | [temposmart 228490](https://www.temposmart.jp/estates/228490) |
| **6/10** | **Green Plaza Kinshicho 101** (`Kotobashi 2-5-1`) | 1F corner · **46.86 m²** (14 坪) | **¥338,800** | **6/10:** a bit annoying to reach and slightly expensive; F&B unconfirmed. | [TEMPOLY](https://tempoly.jp/property/O-013508251-101) |

#### Chome Hidden Behind Login (Sumida-ku, 7 min from Kinshicho Sta.)

| Status | Unit & Access | Floor & Area | Monthly Rent | Notes | Link |
| --- | --- | --- | --- | --- | --- |
| **Pass** | **Transfer Case No.12898** (Sumida-ku, 7 min Kinshicho) | 1F · **19.84 m²** (6.0 坪) | **¥77,000** | **Authenticated check (2026-11-26):** Former Italian, `3 mo` dep, **¥4.0M upfront (`¥3M` buyout + `¥1M` fee)**, tiny `19.8 m²`, exact chome locked behind paid Premium. (`No.12799` also checked — **disqualified**: upper-floor girls' bar with `¥7.0M` buyout.) | [inshokuten 12898](https://www.inshokuten.com/bukken/transfer/detail/12898) |

### J. Uncapped South Skytree / Oshiage Complete Inventory — Batch 11 (2026-11-25 — NO Price Cap)

*Exhaustive scan with no rent ceiling across 9 portals (`athome`, `homes`, `tempoly`, `hatomark`, `inshokuten`, `temposmart`, `i-tenpo`, `inuki-ichiba`, `sonomama`) for every live 1F F&B-eligible storefront in **Yokogawa 1–5**, **Narihira 1–5**, and **Oshiage 1** (plus **Oshiage 2** separately). **Yokogawa 1–5** and **Oshiage 1** have **0** live 1F F&B units (all 1F hits there are `飲食店不可`: Matsushita-tei 1F, Dai-2 Nagashima Bldg 101, `temposmart 206872`).*

| Status | Property & Block | Floor & Area | Monthly Total | Frontage, F&B & Terms | Links |
| --- | --- | --- | --- | --- | --- |
| **1/10** | **JU SKY CRYSTAL OSHIAGE 1F** (`Narihira 1-21-10`, across Asakusa-dori from Skytree)<br>2 min Oshiage Sta. | 1F (2025-09 8F steel) · **51.70 m²** (16.0 坪) | **¥816,723** (¥773.7k + ¥43.0k mgmt, tax incl.) | **1/10:** way out of budget (decent location, fairly easy by bus). Heavy & light F&B allowed, skeleton. | [TEMPOLY O-01351512110-1](https://tempoly.jp/property/O-01351512110-1) |
| **4/10** | **Narihira 4-chome 1F**<br>3 min Oshiage B1 | 1F · **71.28 m²** (21.56 坪) | **¥345k–¥379k** (mgmt ¥0) | **4/10:** bad foot traffic and expensive (moderately convenient to reach). | [temposmart 227207](https://www.temposmart.jp/estates/227207) · [227168](https://www.temposmart.jp/estates/227168) · [i-tenpo t62821](https://www.i-tenpo.com/t62821) |
| **6/10** | **BASE OSHIAGE 1F** (`Narihira 5`)<br>4 min Oshiage | 1F corner · **22.76 m²** (6.88 坪) | **¥225,000** (`~¥249k/mo` 3-yr eff.; ¥200k + tax + ¥5k) | Previously rated **6/10** (modern layout, too small). Light F&B consultable (no oil cooking), 2 mo deposit (1 mo lost), 1 mo key money, 3-yr fixed lease. Re-posted `2026-11-30` & `2026-12-01`. | [athome 1193534124](https://www.athome.co.jp/rent_store/1193534124/) · [athome 1148288934](https://www.athome.co.jp/rent_store/1148288934/) · [temposmart 231667](https://www.temposmart.jp/estates/231667) · [inshokuten 409298](https://www.inshokuten.com/bukken/bukkens/409298) · [i-tenpo t49209](https://www.i-tenpo.com/t49209) |
| **Pass (4/10)** | **Yokogawa 2-chome 101 Corner 1F** *(near Oyokogawa Water Park & Kasuga-dori)*<br>11 min Oshiage / 18 min Kinshicho | 1F corner · **65.70 m²** (19.87 坪) | **¥297,000** (mgmt ¥0, tax incl.) | **Rejected 2026-11-26:** quiet dead zone between stations (still a bit of a walk from home), and ¥297k/mo rent requires ~¥3.0M/mo (~¥125k/day) in sales that this pocket cannot support. Also cross-listed as non-F&B on `temposmart 202046`. | [athome 6990666735](https://www.athome.co.jp/rent_store/6990666735/) |
| **3/10** *(Oshiage 2)* | **Oshiage 2-chome Corner 1F** (secondary block, north of Skytree)<br>2 min Skytree / 4 min Oshiage | 1F corner · **94.22 m²** (28.50 坪) | **¥561,000** (reduced from ¥594k; mgmt ¥0) | **3/10:** a bit out of budget; location is not great because it is north of Skytree (¥3.85M buyout). | [sonomama 74553](https://www.sonomama.net/app/?action=public_property_detail&pid=74553) · [inshokuten 398215](https://www.inshokuten.com/bukken/bukkens/398215) |

### K. Main-Road Kameido & Unchecked Portals Sweep — Batch 12 (2026-11-25 — ≤ ¥450k/mo)

*Checked 15 portals (`athome`, `homes`, `tempoly`, `hatomark`, `inshokuten`, `temposmart`, `i-tenpo`, `inuki-ichiba`, `sonomama`, `ielove`, `inuki-honpo`, `rooooots`, `abc-tenpo`, `bukenavi`, `start-line`/`s-agent`) for `Kameido 1–7` (focus on main roads and `4–7`) plus unchecked local/secondary portals across the full 3-area box. `tenpoinfo.com` failed DNS; `rooooots.com` had 0 commercial listings; `abc-tenpo.com` had 0 active listings; `bukenavi.jp` had 0 active 1F listings in-box.*

| # | Property & Zone | Floor & Area | Monthly Total | Frontage, F&B & Key Catch | Links |
| --- | --- | --- | --- | --- | --- |
| **Unavailable** | **La Bertie Kinshi Koen 1F** (`Yokogawa 3-2-10`, ~4–5 min walk from Olinas) | 1F · **52.92 m²** (16.01 坪) | **¥144,100** (¥138.6k + ¥5.5k) | **Confirmed unavailable (2026-11-26):** still occupied by `Patisserie maru's` (stale `ielove` listing). Modeled locally; keep the hybrid inset-alcove + bi-fold window + timber-runways render as a design reference for future units. | [ielove c2-215128041](https://www.ielove.co.jp/chintai_tempo/c2-215128041/) |
| **3/10** | **Lupinus 0101** (`Kameido 5-21-16`, Kameido Chuo-dori Shotengai, 5 min Kameido) | 1F · **60.47 m²** (18.29 坪) | **¥330,000** (mgmt ¥0) | **3/10:** double size not needed. | [HOME'S b-37051880031426](https://www.homes.co.jp/chintai/b-37051880031426/) |
| **?** | **Kameido 5 Chuo-dori Shotengai 1F** (`Kameido 5-21-14`, `コーポ本山` 1F — next door to Lupinus 5-21-16)<br>~6 min (400 m) JR Kameido | 1F · **26.71 m²** (8.08 坪) | **¥242,000** (mgmt ¥0) | **Exact pin verified:** north side of `亀戸中央通り商店街` beside `亀戸五丁目美容館`, ~30–50 m west of MaxValu Express & east arch gate. Heavy & light F&B allowed, ¥0 buyout, takeout window; 10 mo deposit (3 mo lost), foreign nationals NG. | [sonomama 75314](https://sonomama.net/app/?action=public_property_detail&pid=75314) · [Map](https://www.google.com/maps/search/?api=1&query=5-21-14+Kameido+Koto-ku+Tokyo) |
| **4/10** | **Shoei Bldg II 101** (`Kameido 6`, Keiyo-doro 30 m corner near Kameido Clock, 5 min Kameido) | 1F corner · **51.60 m²** (15.60 坪) | **¥253,000** (mgmt ¥0) | **4/10:** poor location and expensive for the location. | [athome 6992939843](https://www.athome.co.jp/rent_store/6992939843/) |
| **6/10** | **Kameido 7 Main-Road Glass 1F** (6 min Kameido-Suijin) | 1F · **28.00 m²** (8.47 坪) | **¥198,000** (mgmt/key behind login) | **6/10:** a bit hard to reach, but modern storefront facing a busy road. | [inuki-ichiba 50918](https://inuki-ichiba.jp/rent/50918) |
| **6.5/10** | **Ryu Bldg 1F Corner** (`Kameido 6`, 3 min Kameido) | 1F corner · **24.73 m²** (7.48 坪) | **¥151,800** (mgmt ¥0) | **6.5/10:** small, near Kameido Clock, possibly OK foot traffic (¥1.045M buyout). | [sonomama 73404](https://sonomama.net/app/?action=public_property_detail&pid=73404) · [inuki-honpo](https://www.inuki-honpo.jp/rent/11513131608/) |
| **6/10** | **Kameido 6 Meiji-dori New-Build Corner 1F** (3 min Kameido) | 1F corner · **44.86 m²** (13.57 坪) | **¥374,094** (mgmt ¥0) | **6/10:** looks like a decent location, but too expensive (ready Sep 2027). | [temposmart 227918](https://www.temposmart.jp/estates/227918) · [inshokuten 407628](https://www.inshokuten.com/bukken/bukkens/407628) |
| **4/10** | **Kotobashi Square Bldg 1F** (`Kotobashi 3`, 6 min Kinshicho) | 1F · **28.79 m²** (8.71 坪) | **¥319,000** (¥297k + ¥22k) | **4/10:** small, expensive, and no images. | [ielove c2-634552286](https://www.ielove.co.jp/chintai_tempo/c2-634552286/) |
| **9** | **Kameido 6 Station-Front Office-Spec 1F** (1 min Kameido) | 1F · **35.20 m²** (10.64 坪) | **¥253,000** (terms behind login) | Light F&B allowed, ¥0 buyout, 3 mo deposit; solid door + frosted high-sill windows as-is. | [inuki-ichiba 40755](https://inuki-ichiba.jp/rent/40755) |
| **10** | **Kameido 6 Route 14 Skeleton 1F** (7 min Kameido) | 1F · **50.00 m²** (15.12 坪) | **¥242,000** (mgmt ¥0) | Skeleton w/ 2 new ACs + WC on Route 14; F&B unstated; narrow corridor entry. | [athome 6992666147](https://www.athome.co.jp/rent_store/6992666147/) · [hatomark 5104907767](https://www.hatomarksite.com/search/zentaku/bukken/5104907767) |

*Additional caveated Kameido units logged and filtered down:* **Kameido 6-60-4 Whole Bldg 1F–2F** (39.66 m², ¥429k/mo + **¥6.6M buyout**, 1954 wood, 3.18 m wide: [sonomama 75640](https://sonomama.net/app/?action=public_property_detail&pid=75640)), **Casa Daio 1F106** (`Kameido 7-5-6`, 33.00 m², ¥135k–¥155k/mo, long narrow 11.3 × 2.95 m bar, foreign nationals NG: [sonomama 73346](https://sonomama.net/app/?action=public_property_detail&pid=73346)), and **Kameido 6 Keiyo-doro 1F** (60.99 m², rent negotiable, F&B allowed: [temposmart 153974](https://www.temposmart.jp/estates/153974)).

### L. Deep Untapped Portals & 48-Hour Fresh Drops Sweep — Batch 13 (2026-11-26)

*Swept 48-hour newest listings (`新着順`) across 8 core portals + untapped boutique/F&B/direct portals (`realtokyoestate.co.jp`, `diyp.jp`, `tenpos-ft.com`, `place-m.co.jp`, `app.t-kaitori.com`, `tokyo-tenant.com`, `jmty.jp`, `myhome.nifty.com`, `pitat.com`, `ph-tdh.jp`, `canaeru.usen.com`). **Zero** new affordable 1F F&B units exist in `Kinshi 1–4`, `Taihei 1–4`, `Yokogawa 1–5`, `Narihira 1–5`, or `Oshiage 1`. `athome 6992220752` (Kameido 5, 59.4 m², ¥286k, posted 2026-11-26) was visually audited and **disqualified** (2.1 m ceiling, recessed parking piloti, adjacent love hotel `HOTEL WILL BAY CITY`).*

| # | Property & Zone | Floor & Area | Monthly Total | Frontage, F&B & Key Catch | Links |
| --- | --- | --- | --- | --- | --- |
| **NEW 1** | **Kameido 1 Skeleton 1F** *(closest Kameido chome to Kinshicho/Olinas)*<br>4 min JR Kameido | 1F · **36.08 m²** (10.91 坪) | **¥213,400** | Light F&B permitted (`軽飲食可`), café/bakery recommended, **¥0 key money**, 4 mo deposit, ¥0 buyout. Exact banchi & photos behind free `t-kaitori` login. | [t-kaitori](https://app.t-kaitori.com/kanto/properties/2J23BiEhvUDUPd7ZUttW32) |
| **NEW 2** | **Kameido 2 Inuki 1F** *(east of Kinshi Park)*<br>7 min JR Kameido | 1F · **39.66 m²** (12.01 坪) | **¥275,000** | Heavy & light F&B permitted (`重飲食可`), 6 mo dep, 1 mo key, ¥0 buyout listed. Exact banchi/photos behind login. | [t-kaitori](https://app.t-kaitori.com/kanto/properties/2AIa6eyUWnjfTgu009CIvv) |
| **NEW 3** | **Kameido 6 Skeleton 1F**<br>4 min JR Kameido | 1F · **50.00 m²** (15.15 坪) | **¥285,000** | Light F&B permitted (`軽飲食可`), café/takeout recommended, 5 mo dep, 1 mo key, ¥0 buyout. | [t-kaitori](https://app.t-kaitori.com/kanto/properties/2BRe82QaQ4Cl1jv1RvmTzj) |
| **NEW 4** | **Kameido 6 Inuki 1F**<br>5 min JR Kameido | 1F · **51.00 m²** (15.43 坪) | **¥247,500** | Heavy F&B consultable, 6 mo dep, **¥0 key money** (verify distinct from Shoei Bldg II 51.6 m²). | [t-kaitori](https://app.t-kaitori.com/kanto/properties/3XpF99ylrJeeIXO0tBopgB) |
| **NEW 5** | **Kameido 5 Inuki 1F**<br>4 min JR Kameido | 1F · **38.39 m²** (11.63 坪) | **¥308,000** | Café/restaurant consultable, 8 mo dep, 3 mo key. | [t-kaitori](https://app.t-kaitori.com/kanto/properties/6fKhi3QdTuY2EKFn0dFph0) |
| **NEW 6** | **Kameido 6 Wide Corner 1F**<br>5 min JR Kameido / 5 min Kameido-Suijin | 1F corner · **69.99 m²** (21.17 坪) | **¥418,000** (¥396k + ¥22k) | **Exterior verified:** wide wrap-around dark-glass corner storefront + continuous sloped awning; F&B allowed, **2 mo deposit, ¥0 key money**, 3-yr ordinary lease. Big & pricey, strong street presence. | [inshokuten 407461](https://www.inshokuten.com/bukken/bukkens/407461) · [i-tenpo t102061](https://www.i-tenpo.com/t102061) · [temposmart 214036](https://www.temposmart.jp/estates/214036) |
| **NEW 7** | **Kameido 6 Station-Front 1F**<br>1 min JR Kameido | 1F · **39.67 m²** (12.00 坪) | **¥360,000** | 1 min from station, all F&B allowed (`何業も可`), former izakaya, signboard OK, terms/photos behind login. | [inshokuten 407239](https://www.inshokuten.com/bukken/bukkens/407239) · [temposmart 227148](https://www.temposmart.jp/estates/227148) |
| **Pricey** | **Kinshi 3 Station-Front 1F** *(North Exit, 1 min)* | 1F · **36.16 m²** (10.93 坪) | **¥957,000** | Heavy F&B allowed, skeleton, 2 mo dep, 2 mo key; prime North Exit but nearly ¥1M/mo. | [t-kaitori](https://app.t-kaitori.com/kanto/properties/7zglxww4HUa0Z8urDdbMJP) |
| **Pricey** | **Kotobashi 2 Inuki 1F** *(2 min JR Kinshicho)* | 1F · **33.32 m²** (10.08 坪) | **¥473,000** | Heavy F&B allowed, 8 mo dep, 2 mo key, buyout negotiable. | [t-kaitori](https://app.t-kaitori.com/kanto/properties/6ASX2dLh731Z4W4tbabwwS) |
| **Disq.** | **Kameido 5 Piloti Corner 1F** *(posted 2026-11-26)* | 1F · **59.40 m²** (17.96 坪) | **¥286,000** | **Disqualified on photo review:** 2.1 m ceiling, recessed parking piloti, love hotel (`HOTEL WILL BAY CITY`) next door. | [athome 6992220752](https://www.athome.co.jp/rent_store/6992220752/) |

*Additional high-buyout Kameido 6 finds:* `35.34 m²` ¥235.4k + ¥2.75M buyout ([t-kaitori](https://app.t-kaitori.com/kanto/properties/7irmfDUXQNErDpNaFxBG57)), `31.96 m²` ¥253k + ¥4.4M buyout ([t-kaitori](https://app.t-kaitori.com/kanto/properties/2sg8CxkDzfeUUplSD6WGSV)), `Kameido 1` `21.24 m²` ¥208k + ¥3.3M buyout ([inshokuten 408619](https://www.inshokuten.com/bukken/bukkens/408619)).

*Active local off-portal brokers for Day-1 REINS alerts (Kinshicho / Kameido):*
1. **（有）近代建物 (Kindai Tatemono)** — `Kinshi 2-4-10` (1 min Kinshicho North Exit, TEL `03-3622-6671`) — 45-yr local family broker with off-portal Kinshicho North Exit mandates.
2. **ピタットハウス錦糸町店 (`ph-tdh.jp`)** — `Kotobashi 4-20-5` (TEL `03-5637-7700`) — local Kinshicho commercial brokerage & management.
3. **（有）プレイス・マツモト (`place-m.co.jp`)** — 50-yr Kameido/Kinshicho independent agency (TEL `03-3685-1080`).
4. **（有）エステートタナカ** — `Kameido 2-11-10` (TEL `03-3684-1255`) — holds direct `専任媒介` 1F Kameido mandates.

*Adjacent architectural bonus (outside strict 3-area box — 2 Hanzomon stops away in Kiyosumi-Shirakawa):*
- **Rejected — Tokyo R-Estate / DIYP Mint-Green Detached Corner 1–2F** (`Shirakawa`, `37.0 m²`, ¥298,000/mo): **Rejected 2026-11-26** (expensive, ugly, poor value). [realtokyoestate 27859](https://www.realtokyoestate.co.jp/estate.php?n=27859)
- **DIYP Kiyosumi-Shirakawa Café Inuki 1F** (`Miyoshi 4-6`, `39.73 m²`, **¥209,000/mo** + ¥4M buyout): [DIYP 10433](https://www.diyp.jp/room/10433)

### M. Off-Portal, `間借り`, Licensed Share-Kitchen & Hidden-Category Sweep — Batch 14 (2026-11-26, Strictly North Kinshicho + South Skytree)

*Checked 500+ listings across `athome`/`homes`/`suumo` (`貸事務所`, `店舗付住宅`, `貸倉庫` -> **0** new viable 1F leases in the 10 blocks), `号外NET 墨田区` / `kumin.news` / `TRANBI` / `BATONZ` / `Relay`, and `share-restaurant.biz` / `plat295.com` / `spacemarket.com` / `instabase.jp` / `shopcounter.jp` / `business.nokisaki.com`.*

| Channel | Name & Exact Location | Hours / Size | Cost | Permit & Why It Matters | URL |
| --- | --- | --- | --- | --- | --- |
| **Share Kitchen (1F)** | **ATELIER295** (`業平1-7-9`, 4 min Tokyo Skytree Sta.) | `06:00–22:00` (`06:00–09:00` prep) · **30 m²** 1F streetfront, 10 seats, full-open windows + outdoor bench | Early bake `¥3,300/3h`; member `¥16,500/mo` + `¥1,760–¥2,200/h` | **BOTH `菓子製造業許可` + `飲食店営業許可`!** 2 ovens, 3-burner stove; legally bake packaged pies AND run 1F pop-up café days with ¥0 deposit/build-out. | [plat295](https://www.plat295.com/atelier295) · [instabase](https://www.instabase.jp/space/8328198807) |
| **Daytime `間借り`** | **押上 Bar CURA** (`業平`, 5 min Oshiage Sta.) | **`05:00–19:00` (7 days/wk)** · **30 m²**, 15 seats | Rent behind free login (`¥0` dep/key/brokerage, utilities incl.) | Oven, cold table, 2-basin sink; explicitly welcomes café/sweets/bakery. Verify `菓子製造業` vs café-only at viewing. | [share-restaurant](https://share-restaurant.biz/space/bar-cura/) |
| **1F Street Pop-Up** | **Tower View-dori 1F** (`錦糸2-6-3 第一荒木ビル`, 2 min Kinshicho North Exit / 1 min Arcakit) | Daily · ~6 m² covered 1F streetfront | **`¥5,500/day`** | Water, power, roof, toilet; pairs cleanly with `ATELIER295` (`菓子製造業許可`) for weekend pie pop-ups right by Arcakit. | [nokisaki 8277](https://business.nokisaki.com/spaces/detail/8277) |
| **Daytime `間借り` (1F)** | **余白のスペース** (`業平5-10-2`, 4 min Oshiage Sta.) | Hourly/daily · **30 m²** 1F renovated kominka café-bar | `¥924–¥1,155/h` (`¥16,170/day`) | `飲食店営業許可` licensed, espresso machine on site. | [spacemarket](https://www.spacemarket.com/spaces/p3xttl2iqdahuu-i/) |
| **Direct `間借り` Leads** | **Bar.楠** (`錦糸3-5-6 1F`) & **縁苑** (`太平4-9-13 1F`) | Daytime hours (direct outreach) | Negotiable | `Bar.楠`'s prior daytime `間借り` (`氷屋 白`) ended 2026-09-30 (daytime slot may be open); `縁苑` hosts Taihei 4 daytime coffee/bagel pop-ups. | [goguynet](https://sumida.goguynet.jp/) |
| **Closed Shop Lead** | **蕎麦 旨酒 一ゆう** (`太平4-8-2` カスタードビル 1F+2F) | Closed `2026-08-28`, no replacement yet | Check if 1F splits from `inshokuten 406710` (`¥530k` whole bldg) | Prime Taihei 4 intersection near Olinas & San-ikukai Hospital; existing F&B kitchen. | [goguynet](https://sumida.goguynet.jp/2026/09/09/ichiyu-close/) |

### N. Bus-Corridor Sweep (`都08`, `上26`, `草24`, ≤ ¥260k/mo) & Kameido 4-18-19 Audit — Batch 15 (2026-11-26)

*Expanded search along Toei Bus `都08` (`Azumabashi–Asakusa`), `上26` (`Kameido–Honjo–Kuramae–Kojima`), and `草24` (`Ojima–Kameido–Honjo–Kuramae–Asakusa`) for viable standalone permanent 1F leases `≤ ¥260k/mo` (`22–60 m²`). Note: `Kuramae MORI Bldg` (`athome 6992879590`) was verified as a **mislisted 3F non-F&B** unit.*

- **Kameido 4-18-19 Toilet & Lease Audit (`athome 1192035724` / `HOME'S b-1476500009556` / `temposmart 216180`):** Former 1F garage (`車庫`, 2011 5F steel), raw concrete slab with wheel stops, 1 front-left cold faucet + small utility basin, 1 small wall fan, **no toilet, no floor drain, no visible gas meter**, `定期借家 3年`, `5 mo` dep, `2 mo` key, `重飲食不可`, operating-hour restrictions (`営業時間制限有`), landlord not invoice-registered. Toilet installation (`汚水管` access & exit restoration) is undisclosed — verify with **スタートライングループ (`03-6264-2762`, Ref `847543`)**.

| Bus Line | Property & Area | Floor & Area | Monthly Total | Terms, Frontage & F&B | Links |
| --- | --- | --- | --- | --- | --- |
| **Pass (2/10)** | **Torigoe 2 Whole Bldg** (`台東区鳥越2丁目`, 5 min Kuramae Sta.) | 1F–2F · **45.36 m²** (13.72 坪) | **¥165,000–¥181,500** (`¥0` mgmt) | **Rejected 2026-11-26 (2/10):** 8-min walk after getting off the bus (not close to route) and terrible storefront facade (just a door and small windows). | [temposmart 227438](https://www.temposmart.jp/estates/227438) · [i-tenpo t103344](https://www.i-tenpo.com/t103344) |
| **Pass** | **Kojima 2 Red-Brick 1F** (`台東区小島2`, 3 min Shin-Okachimachi) | 1F · **29.13 m²** (8.82 坪) | **¥198,000** | **Rejected 2026-11-26:** too far for daily 5 AM commute; `app.t-kaitori.com` also permanently dropped (hides locations). | [t-kaitori 5Sy8](https://app.t-kaitori.com/kanto/properties/5Sy8ColsMpINgmScJslBJC) |
| **Pass** | **Ojima 4-16-8 High-Ceiling 1F** (`江東区大島4-16-8`) | 1F · **50.22 m²** (15.18 坪) | **¥242,000** (`¥0` mgmt) | **Rejected 2026-11-26:** too far and pricey; brutal daily commute (walk 10 min + bus + walk 8 min) despite decent layout. | [HOME'S](https://www.homes.co.jp/chintai/b-1081470006170/) |
| **草24** | **Ojima 3 1F–2F** (visible from Shin-Ohashi-dori) | 1F–2F · **34.68 m²** (10.49 坪) | **¥209,000** (`¥0` mgmt) | Ordinary 3-yr lease, duct + buried grease trap, ¥660k buyout, F&B OK (foreign nationals NG). | [sonomama 75278](https://www.sonomama.net/app/?action=public_property_detail&pid=75278) |
| **都08 (T08)** | **Kaminarimon 1 1F** (`台東区雷門1`, 5 min Tawaramachi) | 1F · **41.85 m²** (12.64 坪) | **¥214,500** (+ mgmt gated) | `軽飲食可` (café recommended), ¥0 key, 10 mo dep; `NO IMAGE` exterior — frontage & mgmt gated behind login. | [t-kaitori](https://app.t-kaitori.com/kanto/properties/5DTHdu0s0mFeY5MvWJCyBi) |

### O. Deep Toei Bus 都08 (T08) Corridor Sweep (Azumabashi → Asakusa → Oku-Asakusa → Ryusen) — Batch 16 (2026-11-26)

*Exhaustive sweep across 8 clean portals (`athome`, `homes`, `inshokuten`, `temposmart`, `sonomama`, `i-tenpo`, `inuki-ichiba`, `tempoly` — zero `app.t-kaitori.com`) strictly within 2–3 min walk of a **都08 (T08)** stop (`~11–18 min` single-bus ride from `Taihei 3`, every 9 min).*

| Rank | Property & Exact T08 Stop | Floor & Area | Monthly Total | Upfront, Frontage, F&B & Sales Fit | Links |
| --- | --- | --- | --- | --- | --- |
| **Pass (6/10)** | **Tangerine Asakusa 101 (`タンジェリン浅草 101`)**<br>`台東区浅草3-15-2` · **84 m (1 min) to `奥浅草` T08 stop** | 1F (2020 steel, Oct 2025 full reform) · **42.25 m²** (12.78 坪) | **¥312,000** (`¥297k + ¥15k`) | **Rejected 2026-11-26:** `¥312k/mo` rent is too expensive and creates too much profitability risk (needs `~¥130k/day` at 10% rent; prior `SANSOU CAFE` closed after 8 months). | [athome 6991889716](https://www.athome.co.jp/rent_store/6991889716/) |
| **6.5/10 (Hold)** | **Asakusa 4 Former Cake Shop (`浅草柳通り`)**<br>`台東区浅草4丁目` · ~2–4 min to `奥浅草` / `浅草三丁目` / `千束` T08 stops | 1F streetfront · **25.60 m²** (7.74 坪) | **¥198,000** (+ mgmt gated) | **6.5/10 (on hold):** Small for price, raised rear wet-kitchen platform (`嵩上げ床`) chops floor in half, unfamiliar area. Former cake shop on willow-lined Yanagi-dori, `4 mo` dep, `飲食可`. | [inuki-ichiba 51785](https://inuki-ichiba.jp/rent/51785) |
| **6.5/10 (Hold)** | **Asakusa 3 Kannon-ura 1F–2F Kominka**<br>`台東区浅草3-1〜3-2` *(triangulated SE corner by Kototoi-dori × Umamichi-dori)* · **95–170 m (1–3 min) to T08 `浅草二丁目` stop** | 1F–2F · **57.79 m²** (17.48 坪) | **¥148,500** (`¥135k` ex-tax, `¥0` mgmt) | **6.5/10 (highest upside if facade works):** Broker **TENTO Group株式会社** (`tnt-g.com`), `3 mo` dep (`1.5 mo` lost), `¥0` buyout, **10-yr fixed lease**, `重飲食可`. Triangulated to SE Asakusa 3 (`3-1`/`3-2`/`3-27S`, 500 m census `16,843`). Low `¥62k/day` break-even, but former residential house needs `¥5M–¥7.5M` build-out (photos gated). | [inshokuten 408396](https://www.inshokuten.com/bukken/bukkens/408396) · [temposmart 229740](https://www.temposmart.jp/estates/229740) |
| **Pass** | **Ryusen 1-chome 1F Skeleton**<br>`台東区竜泉1丁目` · 1–3 min to `下谷三丁目` / `竜泉` T08 stops | 1F (2009 RC) · **27.84 m²** (8.42 坪) | **¥112,200** (`¥0` mgmt) | **Pass (2026-11-26):** Too far even on T08 route. | [athome 6990203547](https://www.athome.co.jp/rent_store/6990203547/) |
| **Pass** | **MODELLISTA Honjo-Azumabashi 101 (`モデリスタ本所吾妻橋 101`)**<br>`墨田区本所4-25-12` | 1F (2023-08 RC) · **24.16 m²** (7.31 坪) | **¥166,500** (`¥161k + ¥5.5k`) | **Rejected 2026-11-26:** Poor daily commute (bus plus 11-min walk). | [ielove c2-642474066](https://www.ielove.co.jp/chintai_tempo/c2-642474066/) |
| **Pass** | **Asakusa 3-chome 1F Shop (`浅草3丁目店舗`)**<br>`台東区浅草3丁目` | 1F (1971 steel) · **36.13 m²** (10.93 坪) | **¥281,600** (`¥0` mgmt) | **Rejected 2026-11-26:** Expensive and heavy renovation (must rip out tatami mats and traditional Japanese interior). | [ielove c2-636672463](https://www.ielove.co.jp/chintai_tempo/c2-636672463/) |

### P. Toei Bus 都02 (T02) Corridor Sweep (Taihei → Yokoami → Kuramae → Shin-Okachimachi, ≤ ¥260k/mo) — Batch 17 (2026-11-27)

*Exhaustive sweep across 9 clean portals (`athome`, `homes`, `inshokuten`, `temposmart`, `sonomama`, `inuki-ichiba`, `i-tenpo`, `tempoly`, `hatomarksite`; zero `app.t-kaitori.com`). `都02` leaves `Taihei 2` starting `06:18 AM` (every 9 min; `5–6 min` to Kuramae, `~10 min` to Shin-Okachimachi). **Zero** new qualifying 1F units exist in the Sumida T02 stretch (`Yokoami`, `Ishiwara`, `Honjo 1–2`, `Kamezawa 1–4`, `Taihei 1–2` beyond `6992995548`) or in `Kuramae 1–3` / `Misuji 1–2` / `Torigoe 1` / `Motoasakusa 1`.*

| Status | Property & Exact T02 Stop | Floor & Area | Monthly Total | Terms, Frontage & Key Catch | Links |
| --- | --- | --- | --- | --- | --- |
| **Pass** | **Clair Taito 101 (`クレール台東 101`)**<br>`台東区台東4-23-5` | 1F (2027-06 new steel) · **36.27 m²** (10.97 坪) | **¥211,200** (`¥0` mgmt) | **Rejected 2026-11-27** (July 2027 handover, skeleton, Shin-Okachimachi). | [HOME'S](https://www.homes.co.jp/chintai/b-1247780004652/) |
| **Pass** | **Seki Kensetsu Bldg 1F (`関建設ビル 1F`)**<br>`台東区台東4丁目` | 1F (1978 RC) · **35.32 m²** (10.68 坪) | **¥198,000** (`¥0` mgmt) | **Rejected 2026-11-27** (elevated half-level via steps, no toilet, Shin-Okachimachi). | [athome 6990382642](https://www.athome.co.jp/rent_store/6990382642/) · [inshokuten 401842](https://www.inshokuten.com/bukken/kanto/bukkens/401842) |

### Q. Adjacent Transit Hubs & Friday Fresh-Drop Sweep — Batch 18 (2026-11-27)

*Checked 8–9 clean portals (`athome`, `homes`, `inshokuten`, `temposmart`, `sonomama`, `inuki-ichiba`, `i-tenpo`, `hatomarksite`, `tempoly`; zero `app.t-kaitori.com`) across four unswept areas with direct transit from Kinshicho / Taihei 3, plus Sumida Friday afternoon fresh drops (`2026-11-27` 18:00 JST). **Zero** qualifying permanent 1F streetfront bakery/café leases `25–65 m²`, `≤ ¥240k/mo` headline (`≤ ¥260k/mo` 3-yr effective).*

- **Sumida Friday Afternoon Fresh Drops (8 portals, page 1 `新着順`):** `0` new qualifying units (only already-seen/rejected `6992995548` / `231129` / `sonomama 76013` Taihei 1, `406710` Taihei 4 `¥53万`, `5104861880` Higashi-Komagata 1 `> ¥260k` effective, `5104898181`, `5104170432`, `5104867633`).
- **Yotsume-dori South (`東22`: Mori, Sarue, Sumiyoshi, Sengoku, Ogibashi) & Kiyosumi-Shirakawa / Morishita (9 portals):** `0` qualifying clean streetfront 1F leases `≤ ¥240k/mo`.
- **Bakurocho / Higashi-Nihonbashi / Kodenmacho / Higashi-Kanda / Iwamotocho / Asakusabashi / Yanagibashi (JR Sobu 2 stops, 8 portals):** `0` qualifying units. Rejected near-misses: `athome 6992794148` / `temposmart 225838` (`飲食店不可`), `athome 1083520682` / `temposmart 229326` (Asakusabashi 2, 30 m², `¥176k`, narrow shuttered tube with no gas), `inshokuten 407416` (`14.88 m²`), `319840` (`6.7 m²`), `inuki-ichiba 52504` (`5.08 m²`), `i-tenpo t87769` (`飲食不可`).
- **Kiba 1–6 & Toyo 1–6 (`東22` bus south, 8 portals):** `0` qualifying units. Rejected near-misses: `athome 6992154173` / `hatomark 5104744174` (Kiba 5, 32 m², `¥140k`, 1954 3K wooden residential house), `athome 6992130672` / `hatomark 5104924571` (Kiba 3, 41.5 m², `¥180k`, 10 min walk to Kiba Sta. off `東22`), `inshokuten 402593` (`23.8 m²` bar), `inshokuten 403271` (`¥280k` shuttered garage).
- **Toei Bus `都08` (T08) Full Re-Sweep (`2026-11-30`, 9 portals, stopping before Ryusen):** `0` new qualifying 1F units `22–80 m²`, `≤ ¥250k/mo` headline (`≤ ¥265k/mo` 3-yr effective). Sumida T08 (`Azumabashi 1–3`, `Higashi-Komagata 1–4`, `Mukojima 1`, `Honjo 3–4`): rejected `temposmart 221962` (`Patria Azumabashi 1F`, 19.16 m² `< 22 m²`, use restricted) and `inshokuten 402478` (`Azumabashi 3`, 75 m², rent undisclosed). Taito T08 (`Hanakawado 1–2`, `Asakusa 1–5`, `Kaminarimon 1–2`, `Nishiasakusa 1–3`, `Senzoku 1–3`): rejected `HOME'S b-37052510015074` (`グラン和草 0101`, interior EV-hall office, no streetfront), `inshokuten 404721` / `temposmart 223609` (Asakusa 3, sushi-only restriction), and `inshokuten 397072` / `inuki-ichiba 51988` (west Nishiasakusa 1 on Kappabashi `> 4 min` from T08). Only previously logged `Asakusa 3 Kominka` (`408396`) and `Asakusa 4 Cake Shop` (`51785`) remain on hold.

### R. Kinshicho, Kameido & Koto-ku Sweep — Batch 19 (2026-12-01)

*Checked all 9 clean portals (`athome`, `homes`, `inshokuten`, `temposmart`, `sonomama`, `inuki-ichiba`, `i-tenpo`, `tempoly`, `hatomarksite`; zero `app.t-kaitori.com`). **Kinshicho & Kameido:** `0` brand-new qualifying 1F units (`inshokuten 409298` / `i-tenpo t49209` are re-posts of `BASE OSHIAGE 1F`; `athome 6988633142` / `temposmart 210435` / `sonomama 71606` / `i-tenpo t89713` are already-eliminated `Kushida Heights 1F`; `inshokuten 404628` is `~¥286k/mo` effective and foreign-national banned). **Koto-ku (Morishita / Monzen-Nakacho / Furuishiba / Senda / Sumiyoshi):** surfaced 3 clean qualifying units + 2 login/F&B-check leads.*

| Rank | Property & Koto-ku Access | Floor & Area | Monthly Total (3-Yr Eff.) | Terms, Frontage, Utilities & Key Catch | Links |
| --- | --- | --- | --- | --- | --- |
| **NEW 1** | **Otsuboya Bldg 1F (`大坪屋ビル 1階`)**<br>`江東区森下4丁目` · **3 min Kikukawa / 7 min Morishita / 10 min Kiyosumi-Shirakawa** | 1F corner (1987 RC) · **29.58 m²** (8.94 坪) | **¥187,000** (`~¥204.1k/mo` 3-yr eff., `¥0` mgmt) | **Best overall value:** ordinary 3-yr lease (`普通借家`), `4 mo` dep (`¥0` cut), `1 mo` key, `¥0` planning fee, **`¥0` buyout**. Café / low-smoke F&B explicitly OK. **Already has rooftop duct, 3-phase power, city gas, ceiling AC, washlet WC**, step-free corner windows. Catch: former *koryoriya* counter + tatami *koagari* needs floor/interior refresh. | [athome 6992623937](https://www.athome.co.jp/rent_store/6992623937/) |
| **NEW 2** | **Furuishiba 1 New-Build 1F (`古石場1丁目 新築1F`)**<br>`江東区古石場1丁目` · **4 min Etchujima / 7 min Monzen-Nakacho** (`東22` corridor) | 1F corner (**2026-02 new build**) · **33.30 m²** (10.07 坪) | **¥225,800** (`~¥246.5k/mo` 3-yr eff., `¥0` mgmt) | **Best new glass skeleton:** explicitly permits **bakery, cake shop, café, takeout**. `3.5 × 8.2 m` plan, `1.97 × 2.31 m` glass slider + `1.3 m` tiled apron, wall vent; `3 mo` dep (`1 mo` cut), **`¥0` key**, 5-yr fixed lease. Catch: full skeleton capex, `2.34 m` beam soffit (`2.64 m` max). **Use `athome`, NOT `temposmart 209716` (fee-padded).** | [athome 6992502747](https://www.athome.co.jp/rent_store/6992502747/) |
| **NEW 3** | **Senda 5-10 1F (`千田5-10 1F`)**<br>On Yotsume-dori · **2 min to `東22` `千田` bus stop** (12 min Sumiyoshi/Toyocho Sta.) | 1F · **39.40 m²** (11.92 坪) | **¥220,000** (`~¥240.2k/mo` 3-yr eff., `¥0` mgmt) | Former eel shop, `重飲食相談可`, ordinary 3-yr lease, `¥0` buyout, 3-phase power + 16-go gas. **Big catch:** explicit **`外国籍不可`** (foreign nationals banned); bus-dependent. | [sonomama 74180](https://www.sonomama.net/app/?action=public_property_detail&pid=74180) |
| **Check** | **Furuishiba 1-11-8 1F** (7 min Monzen-Nakacho) & **Botan 3 1F** (8 min Monzen-Nakacho) | 1F · **53.14 m²** / **29.09 m²** | **¥201.5k** (`~¥225k–247k` eff.) / **¥137.5k** | `Furuishiba 1-11-8` has 3-phase power, AC, WC (F&B unstated); `Botan 3` is `飲食可` skeleton (key money & photos gated). *(Also logged & skipped as too small/no gas: `Sumiyoshi 2-2-5` `athome 1065111087`, 22.54 m², ¥165k, Feb 2027, no gas.)* | [HOME'S](https://www.homes.co.jp/chintai/b-1577300000301/) · [inuki-ichiba 49319](https://inuki-ichiba.jp/rent/49319) |

### S. Suitengumae/Ningyocho/Hamacho & Hirai/Shin-Koiwa Sweep — Batch 20 (2026-12-02)

*Checked all 9 clean portals (`athome`, `homes`, `inshokuten`, `temposmart`, `sonomama`, `inuki-ichiba`, `i-tenpo`, `tempoly`, `hatomarksite`; zero `app.t-kaitori.com`). **Sumida Wednesday afternoon (`2026-12-02`):** `0` new drops in North Kinshicho / South Skytree. **Nihonbashi East (3 Hanzomon stops / 6 min from Kinshicho):** surfaced 2 strong 1F units in `Nihonbashi Kakigaracho 1` (Suitengumae 3–4 min). **Hirai / Shin-Koiwa (`≤ 5 min`):** `0` unblocked winners (`athome 6992739523` / `inshokuten 401780` Hirai 3 rejected as fee-padded `~¥295k/mo` effective; `inshokuten 407943` Shin-Koiwa rejected on `¥1.7M` buyout; `sonomama 75787` Hirai 4 rejected on `外国籍不可` + 6 min walk).*

| Rank | Property & Transit Access | Floor & Area | Monthly Total (3-Yr Eff.) | Terms, Frontage, Utilities & Key Catch | Links |
| --- | --- | --- | --- | --- | --- |
| **NEW 1** | **Nihonbashi Kakigaracho 1 1F (`日本橋蛎殻町1丁目 1F`)**<br>**3 min Suitengumae Sta.** (3 direct Hanzomon stops from Kinshicho) | 1F / 12F (2002 SRC) · **33.53 m²** (10.14 坪) | **¥189,618** (`~¥211.2k–221.7k/mo` 3-yr eff., `¥0` mgmt) | **Best new Chuo-ku find:** ordinary 2-yr lease (`普通借家`), `1.1 mo` key, `¥0` planning fee, `¥0` buyout, double entry doors + front window + L-kitchen + WC in strong specialty bakery/café district. **Catches:** `10 mo` deposit (`¥1.90M`), `償却` is `ご相談`, and portal conflict (`inshokuten`: `居抜き・重飲食不可` vs `temposmart`: `スケルトン・重飲食可`). | [inshokuten 407596](https://www.inshokuten.com/bukken/bukkens/407596) · [temposmart 227843](https://www.temposmart.jp/estates/227843) |
| **NEW 2** | **Gala Residence Nihonbashi Suitengu 102 (`ガーラ・レジデンス日本橋水天宮 102`)**<br>`日本橋蛎殻町1-19-2` · **4 min Suitengumae Sta.** | 1F / 7F (2009 RC) · **24.56 m²** (7.43 坪) | **¥242,000** (`~¥262.2k/mo` 3-yr eff., `¥0` mgmt) | **Turnkey free-buyout café, `外国籍可`:** explicitly allows **bakery/cake/café**; `3 mo` dep (`¥0` cut), **`¥0` key**, **`¥0` planning**, **`¥0` buyout** (existing café counter, 3-burner gas kitchen, AC, WC included free); available **mid-Jan 2027**. **Catches:** compact `24.56 m²`, 2-yr recontractable fixed lease, `08:00–22:00` hours. | [athome 6992943991](https://www.athome.co.jp/rent_store/6992943991/) · [sonomama 75627](https://www.sonomama.net/app/?action=public_property_detail&pid=75627) · [inshokuten 407232](https://www.inshokuten.com/bukken/bukkens/407232) |
| **Cond.** | **Hirai 5 1F Light-F&B Inuki** (3 min Hirai) & **b'CASA Shin-Koiwa 1F** (6 min Shin-Koiwa) | 1F · **25.53 m²** / **37.57 m²** | **¥198k** (`~¥237k+` eff.) / **¥220k** | `Hirai 5` has undisclosed `相談` mgmt/buyout and small `4-go` gas meter; `b'CASA Shin-Koiwa` is a Dec 2026 new-build light-F&B skeleton 1 min outside our 5-min walk cap. | [inshokuten 400379](https://www.inshokuten.com/bukken/bukkens/400379) |

---

## 4. 3D Room Asset & Exterior Modeling Pipeline

### Current Repo State
- **Modeled rooms:** `asakusabashi-t101940`, `kinshicho-6992842011` (with full Hata Bldg streetfront exterior + `-front.png` + Portal WebGL 1F awning/lintel/street line), `yokogawa-215128041` (La Bertie Kinshi Koen 1F, 52.92 m² L-shape, modeled locally in Blender & Three.js with the warm walnut/bronze/brass jewel-box surround, 2.38 m full-height clear glass, lit 2700K golden pie showcase, terracotta threshold, `Fresh Pies at 11:00` A-frame, tall olive tree beside the maroon outdoor stairs, and `-front.png`), `machiya-sun-reve` (`hongo-8257562` and `reference` deleted).
- **Artifacts per room (`assets/bakery-rooms/<room-id>/`):** `.blend`, `.glb`, `-top.png`, `-iso.png`, plus `-front.png` on `kinshicho-6992842011` and `yokogawa-215128041`.
- **R2 sync:** Local `kinshicho-6992842011` and `yokogawa-215128041` exterior assets are built and verified locally; R2 upload is still to do: run `node scripts/repo-binaries.mjs upload` with a Wrangler sign-in to the Purin Industries account, which owns `purin-artifacts`.
- **Production deploy:** Not yet run for `66835d55` (do not deploy unless requested).

### Exterior Modeling Standard (To Implement)
Currently `scripts/bakery-mujoco/build_floor_plan_rooms.py` and `apps/portal/src/features/workflow-simulator/spatial/floor-plan-fixtures.ts` model only a cutaway interior plus a generic sidewalk apron, curb, mat, planters, and A-frame menu board.

For every active and new shop location, extend the room model to include:
1. Full street-facing ground-floor facade framing (piers, lintel/fascia signboard, awning or shutter box, building cladding material matching the actual property photo).
2. A short upper-facade context band (where helpful to judge street presence without blocking top-down or cutaway orbit views in Portal).
3. A dedicated street-level exterior render (`<room-id>-front.png`) generated alongside `-iso.png` and `-top.png`.

### Files to Update When Adding or Replacing a Room
1. `packages/production-simulation/src/floor/bakery-room.ts`
2. `packages/production-simulation/src/floor/appliance-catalogue.ts`
3. `packages/bakery-model/src/bakery-surface.ts`
4. `services/platform/src/agent-tools/bakery/surface.ts`
5. `apps/portal/src/features/production-run/factory-physics-view.tsx`
6. `apps/portal/src/features/workflow-simulator/bakery-appliance-layout.ts`
7. `scripts/bakery-mujoco/build_floor_plan_rooms.py`
8. `scripts/bakery-robots/verify-store-layout-browser.js`
9. `scripts/plan-81/browser-kitchen-run.js` and `scripts/plan-81/kitchen-provider.mjs`

### Build, Sync & Verification Commands
```bash
/Applications/Blender.app/Contents/MacOS/Blender --background --python scripts/bakery-mujoco/build_floor_plan_rooms.py -- --plan <room-id>
node scripts/repo-binaries.mjs upload assets/bakery-rooms && node scripts/repo-binaries.mjs check
pnpm --filter @seams/platform check:types
pnpm --filter @seams/portal build
node scripts/bakery-robots/browser-acceptance.mjs --journey scripts/bakery-robots/verify-store-layout-browser.js --mode webgl
```

---

## 5. Searched Sites Directory (All Portals Checked Through 2026-11-26)

### Tier 1 — Core Daily Sweep (10 Active Tokyo Commercial & F&B Portals)
1. **at home 貸店舗** — https://www.athome.co.jp/rent_store/ *(Sumida-ku, sort by `新着順`)*
2. **LIFULL HOME'S 貸店舗** — https://www.homes.co.jp/chintai/tempo/ *(Sumida-ku, sort by `新着順`; note `/tempo/`, not `/tenpo/`)*
3. **飲食店ドットコム (inshokuten.com)** — https://www.inshokuten.com/bukken/ & https://www.inshokuten.com/bukken/transfer/list/ *(Sumida-ku, sort by `新着順`)*
4. **テンポスマート (temposmart.jp)** — https://www.temposmart.jp/ *(Sumida-ku, sort by `公開新着順`)*
5. **店舗そのままオークション (sonomama.net)** — https://www.sonomama.net/ *(Sumida-ku, sort by `登録順`)*
6. **居抜き市場 (inuki-ichiba.jp)** — https://inuki-ichiba.jp/ *(Sumida-ku 1F, sort by `新着順`)*
7. **アイテンポ (i-tenpo.com)** — https://www.i-tenpo.com/ *(Sumida-ku, sort by `登録日の新しい順`)*
8. **TEMPOLY** — https://tempoly.jp/ *(Sumida-ku, sort by `新着順`)*
9. **ハトマークサイト (hatomarksite.com)** — https://www.hatomarksite.com/ *(Sumida-ku `貸店舗`)*
10. **錦糸不動産 (kinshi-fudousan.jp)** — https://www.kinshi-fudousan.jp/ *(local North Kinshicho broker)*

*(Permanently skipped per user rule 2026-11-26: `app.t-kaitori.com` — hides exact building locations even after login.)*

### Tier 2 — Secondary / Weekly Sweep (15 Reachable Tokyo Portals & Local Brokers)
11. **いえらぶ 貸店舗 (ielove.co.jp)** — https://www.ielove.co.jp/chintai_tempo/ *(verify live vacancy — prone to stale listings)*
12. **東京テナント (tokyo-tenant.com)** — https://www.tokyo-tenant.com/
13. **居抜き本舗 (inuki-honpo.jp)** — https://www.inuki-honpo.jp/
14. **テンポスフィナンシャルトラスト (tenpos-ft.com)** — https://property.tenpos-ft.com/
15. **東京R不動産 (realtokyoestate.co.jp)** — https://www.realtokyoestate.co.jp/
16. **DIYP (diyp.jp)** — https://www.diyp.jp/
17. **ジモティー 東京 貸店舗 (jmty.jp)** — https://jmty.jp/tokyo/est-rent
18. **ニフティ不動産 (myhome.nifty.com)** — https://myhome.nifty.com/
19. **全日ラビーネット (zennichi.net)** — https://www.zennichi.net/
20. **不動産ジャパン (fudousan.or.jp)** — https://www.fudousan.or.jp/
21. **錦糸不動産 (kinshi-fudousan.jp)** — https://www.kinshi-fudousan.jp/ *(local North Kinshicho broker)*
22. **ピタットハウス錦糸町 (ph-tdh.jp / pitat.com)** — https://www.ph-tdh.jp/
23. **プレイス・マツモト (place-m.co.jp)** — https://place-m.co.jp/
24. **USEN canaeru (canaeru.usen.com)** — https://canaeru.usen.com/
25. **tenant-shop.com / chintai-jimusho.com / start-line / s-agent** *(checked in earlier sweeps; low Sumida 1F turnover)*

### Tier 3 — Dead, Non-Tokyo, or Empty Sites (Skip in Automated Sweeps)
- **DNS unreachable:** `tenpoinfo.com`, `inukiya.com`, `inukisokuho.jp`, `tenpo-good.com`, `tenpo-shien.com`, `inuki-s.com`, `bukken.inshokuten.com`, `c-fudousan.jp`
- **Osaka / Kumamoto only:** `tenpo-ichiba.com`, `inuki-tenpo.com`, `tenpo-navi.net`, `tenpo-bukken.com`
- **Empty / residential-only / redirect:** `rooooots.com`, `abc-tenpo.com`, `bukenavi.jp`, `realestate.yahoo.co.jp`, `tenpokaigyo.com`, `tenpo.biz`, `tenpodesign.com`

---

## 6. Daily `/schedule` Search Instructions

Copy and paste the prompt below with `/schedule` (for example, once a day at 9:00 AM JST):

```text
/schedule every day at 9:00 AM JST:
Read /Users/pta/Dev/purin-labs/pantry/docs/store-locations.md first to load the already-seen listing IDs and the hard area boundary.

Search ONLY these two zones in Sumida-ku (ZERO exceptions — reject Kotobashi, Kameido, Oshiage 2–3, and every other area):
- North Kinshicho: Kinshi 1–4 (錦糸1〜4), Taihei 1–4 (太平1〜4)
- South Skytree: Yokogawa 1–5 (横川1〜5), Narihira 1–5 (業平1〜5), Oshiage 1 (押上1)

Hard filters:
- Floor: street-level 1F ONLY (reject B1F, 2F-only, piloti parking setback, and ceilings under 2.4 m).
- Use: pastry, bakery, café, or light F&B permitted or consultable (reject explicit 飲食店不可 and salon-only units).
- Size: 22–65 m² ideal (flag any standout unit up to 80 m²).
- Price: no hard cap, but flag anything over ¥450,000/mo clearly.

Sort by newest (新着順 / 公開新着順 / 登録順) across the 9 Tier 1 portals listed in Section 5 of docs/store-locations.md (athome, homes, inshokuten, temposmart, sonomama, inuki-ichiba, i-tenpo, tempoly, hatomarksite) plus kinshi-fudousan.jp (never use app.t-kaitori.com). Skip every listing ID already recorded in docs/store-locations.md.

For any genuinely NEW 1F unit:
1. Open the listing page to inspect exterior photos, floor plan, ceiling height, frontage width, and nearby street context.
2. Append the new unit to docs/store-locations.md with today's date.
3. Report only genuinely new qualifying units (address/chome, m², monthly total, deposit/key/buyout, frontage & ceiling notes, F&B status, and direct URL). If zero new units appeared today, reply with one short line saying zero new 1F units appeared in North Kinshicho or South Skytree.
```
