# Daily & Weekly Store Search Instructions (North Kinshicho + South Skytree + Main-Road Kameido)

Reusable search playbook for `/schedule` jobs. Always read `/Users/pta/Dev/kiji-kinetics/pantry/docs/store-locations.md` first to load every already-seen listing ID and the current ledger.

---

## 1. Absolute Area Boundary (ZERO Exceptions)

Search **ONLY** these three zones:

1. **North Kinshicho (Sumida-ku):** `Kinshi 1–4` (`錦糸1〜4`), `Taihei 1–4` (`太平1〜4`)
2. **South Skytree (Sumida-ku):** `Yokogawa 1–5` (`横川1〜5`), `Narihira 1–5` (`業平1〜5`), `Oshiage 1` (`押上1`)
3. **Main-Road Kameido (Koto-ku):** `Kameido 1–7` (`亀戸1〜7`) — strictly along main roads (`明治通り`, `京葉道路/国道14号`, `蔵前橋通り`, `亀戸中央通り商店街`) or within `≤ 6 min` walk of JR Kameido Sta. / Kameido-Suijin Sta. (reject deep residential alleys, love-hotel blocks, and raw garages without toilets).

**Hard reject (NEVER include):** South Kinshicho (`Kotobashi 1–5`), `Shin-Koiwa` / across the Arakawa River, `Yahiro`, `Higashi-Mukojima`, `Oshiage 2–3`, and every other outside chome or ward.

---

## 2. Hard Property Filters

- **Floor:** Street-level **1F ONLY** (reject B1F, 2F-only, piloti parking setback, and ceilings under `2.4 m`).
- **Use:** Western pastry, bakery, café, or light F&B permitted or consultable (`洋菓子・パン・カフェ・軽飲食可・飲食相談`). Reject explicit `飲食店不可` and salon-only units.
- **Size:** `22–65 m²` (flag standout units up to `80 m²` only if rent stays within budget).
- **Price:** **≤ ¥250,000/mo headline total** (`¥120k–¥200k` ideal for side streets; up to `¥250k` only for high-foot-traffic blocks) and **≤ ¥260,000/mo true 3-year effective monthly cost**. Reject `¥280k+` units.
- **Quality gate:** Reject adjacent love hotels, narrow single-door tubes with no glass potential, and obvious stale occupied listings.

---

## 3. Tier 1 — Daily Core Sweep (10 Sites, Every Day ~9:30 AM JST)

Sort strictly by newest (`新着順` / `公開新着順` / `登録日の新しい順`) in Sumida-ku, filtered to 1F, and skip every listing ID already in `docs/store-locations.md` (**NEVER check `app.t-kaitori.com`** — permanently dropped because it hides exact addresses):

1. **at home 貸店舗** — https://www.athome.co.jp/rent_store/
2. **LIFULL HOME'S 貸店舗** — https://www.homes.co.jp/chintai/tempo/
3. **飲食店ドットコム (listings + transfers)** — https://www.inshokuten.com/bukken/ & https://www.inshokuten.com/bukken/transfer/list/
4. **テンポスマート** — https://www.temposmart.jp/
5. **店舗そのままオークション** — https://www.sonomama.net/
6. **居抜き市場** — https://inuki-ichiba.jp/
7. **アイテンポ** — https://www.i-tenpo.com/
8. **TEMPOLY** — https://tempoly.jp/
9. **ハトマークサイト** — https://www.hatomarksite.com/
10. **錦糸不動産** — https://www.kinshi-fudousan.jp/

---

## 4. Tier 2 — Weekly Secondary & Boutique Sweep (Every Sunday ~10:00 AM JST)

Check these slower-turnover reachable Tokyo portals once a week using the exact same boundary and filters:

1. **いえらぶ 貸店舗** — https://www.ielove.co.jp/chintai_tempo/ _(flag live-vacancy check needed)_
2. **東京テナント** — https://www.tokyo-tenant.com/
3. **居抜き本舗** — https://www.inuki-honpo.jp/
4. **テンポスフィナンシャルトラスト** — https://property.tenpos-ft.com/
5. **東京R不動産** — https://www.realtokyoestate.co.jp/
6. **DIYP** — https://www.diyp.jp/
7. **ジモティー 東京 貸店舗** — https://jmty.jp/tokyo/est-rent
8. **ニフティ不動産** — https://myhome.nifty.com/
9. **全日ラビーネット** — https://www.zennichi.net/
10. **不動産ジャパン** — https://www.fudousan.or.jp/
11. **ピタットハウス錦糸町** — https://www.ph-tdh.jp/
12. **プレイス・マツモト** — https://place-m.co.jp/
13. **USEN canaeru** — https://canaeru.usen.com/

_(Skip dead/non-Tokyo/empty sites: `tenpoinfo.com`, `inukiya.com`, `inukisokuho.jp`, `tenpo-good.com`, `tenpo-shien.com`, `inuki-s.com`, `bukken.inshokuten.com`, `c-fudousan.jp`, `tenpo-ichiba.com`, `inuki-tenpo.com`, `tenpo-navi.net`, `tenpo-bukken.com`, `rooooots.com`, `abc-tenpo.com`, `bukenavi.jp`, `realestate.yahoo.co.jp`, `tenpokaigyo.com`, `tenpo.biz`, `tenpodesign.com`.)_

---

## 5. Required Verification & Output Steps on Every Scheduled Run

For every genuinely **NEW** unseen 1F unit inside North Kinshicho or South Skytree:

1. Open the listing detail page with the `browser` subagent (`Model: "flash"`) to inspect exterior photos, floor plan, ceiling height, frontage width, and neighboring street context.
2. Append the verified new unit to `/Users/pta/Dev/kiji-kinetics/pantry/docs/store-locations.md` under a dated batch entry.
3. Report only genuinely new qualifying units in ASD-STE100 Simplified Technical English: exact chome/address, area (`m²` / `坪`), headline monthly total (`rent + mgmt + tax`), **true 3-year effective monthly cost** (`(36 × total monthly rent + all non-refundable upfront & renewal fees + buyout) ÷ 36`), frontage and ceiling notes, F&B status, and direct URL. Flag heavy fee-padding (`企画料`, `2+ mo` key money, `2+ mo` deposit cut) upfront.
4. If zero new qualifying 1F units appeared, reply with one short line confirming zero new 1F units in North Kinshicho, South Skytree, or Main-Road Kameido.
