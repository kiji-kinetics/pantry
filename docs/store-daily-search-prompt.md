# Daily & Weekly Store Search Instructions (6 Core & Direct-Transit Zones)

Reusable search playbook for `/schedule` jobs. Always read `/Users/pta/Dev/kiji-kinetics/pantry/docs/store-locations.md` first to load every already-seen listing ID and the current ledger.

---

## 1. Active Daily Search Boundary (6 Zones — Direct Transit From Taihei 3 / Kinshicho)

Search **ONLY** these six zones:

1. **North Kinshicho (Sumida-ku):** `Kinshi 1–4` (`錦糸1〜4`), `Taihei 1–4` (`太平1〜4`)
2. **South Skytree (Sumida-ku):** `Yokogawa 1–5` (`横川1〜5`), `Narihira 1–5` (`業平1〜5`), `Oshiage 1` (`押上1`)
3. **Main-Road Kameido (Koto-ku):** `Kameido 1–7` (`亀戸1〜7`) — strictly along main roads (`明治通り`, `京葉道路/国道14号`, `蔵前橋通り`, `亀戸中央通り商店街`) or within `≤ 6 min` walk of JR Kameido Sta. / Kameido-Suijin Sta. (reject deep residential alleys, love-hotel blocks, and raw garages without toilets).
4. **`東22` Bus & Hanzomon South (Koto-ku):** `Kiyosumi-Shirakawa` (`白河`, `清澄`, `三好`, `平野`), `Morishita` (`森下`), `Kikukawa` (`菊川`), `Sumiyoshi` (`住吉`, `毛利`, `猿江`), and `Monzen-Nakacho` (`門前仲町`, `古石場`, `富岡`, `深川`, `牡丹`) — within `≤ 6 min` walk of station or `東22` bus stop.
5. **Hanzomon West (Chuo-ku, 3 stops):** `Suitengumae` / `Ningyocho` / `Hamacho` (`日本橋蛎殻町`, `日本橋箱崎町`, `日本橋人形町`, `日本橋浜町`, `日本橋堀留町`, `日本橋久松町`) — within `≤ 6 min` walk of station.
6. **Toei Bus `都02` (T02) & `都08` (T08):** `Kuramae 1–4` (`蔵前`), `Torigoe 1` (`鳥越1`), `Misuji 1–2` (`三筋`), `Azumabashi 1–3` (`吾妻橋`), `Higashi-Komagata 1–4` (`東駒形`), `Mukojima 1–2` (`向島1〜2`, south/west side close to Honjo-Azumabashi / Sumida Park), `Hanakawado 1–2` (`花川戸`), `Asakusa 1–5` (`浅草1〜5`), and `Senzoku 1–2` (`千束1〜2`) — strictly `≤ 4 min` walk to a T02 or T08 stop or Honjo-Azumabashi Sta. (hard stop before `Ryusen`).

**Hard reject (NEVER include):** South Kinshicho (`Kotobashi 1–5`), `Shin-Koiwa` / across the Arakawa River, `Hirai`, `Yahiro`, `Higashi-Mukojima`, `Mukojima 3–5`, `Tachibana`, `Oshiage 2–3`, `Ryusen` / `Minowa` / `Nippori`, `Sendagi` / `Hongo` / `Kasuga` / `Yushima` / `Bunkyo-ku` west (too far), `Ojima 4–9`, `Kitasuna`, `Shiomi`, `Toyosu`, `Ariake`, and every other outside chome or ward.

---

## 2. Hard Property Filters

- **Floor:** Street-level **1F ONLY** (reject B1F, 2F-only, piloti parking setback, and ceilings under `2.4 m`).
- **Use:** Western pastry, bakery, café, or light F&B permitted or consultable (`洋菓子・パン・カフェ・軽飲食可・飲食相談`). Reject explicit `飲食店不可` and salon-only units.
- **Size:** **No minimum size floor** (include micro-shops `< 22 m²` through `~80 m²` so the user judges layout fit).
- **Price & Buyouts (Two-Tier True 3-Year Cost Rule):**
  - **Standard target:** **`≤ ¥250,000/mo` true 3-year effective monthly cost** (`rent + mgmt + tax` plus amortized non-refundable fees and buyout).
  - **Stretch tier (`¥250,000–¥300,000/mo` true 3-year effective cost):** Include **ONLY** if both **layout** (wide flush street-level glass, clean 1F footprint) and **location** (strong foot traffic, short commute) are standout.
  - **Hard ceiling:** Reject anything **over `¥300,000/mo` true 3-year effective cost** (including hidden buyouts or deposit cuts). Still include buyout units (`造作譲渡`) if their true 3-year effective cost stays within these caps, and auto-flag deceptive remarks (`備考`).
- **Commute / Walk Cap:** Total combined walk across the entire door-to-door commute from Taihei 3 must stay **`≤ 15 min`** (no `~20–25 min` total-walk commutes, including walks to Kinshicho Sta. + transfer walks + walk to the store).
- **Quality gate:** Reject adjacent love hotels, narrow single-door tubes with no glass potential, deceptive remarks (`備考` hidden buyouts/fees), and obvious stale occupied listings (always verify `ielove`-only units on Google Maps).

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

For every genuinely **NEW** unseen 1F unit inside the 6 active zones:

1. Open the listing detail page with the `browser` subagent (`Model: "flash"`) to inspect exterior photos, floor plan, ceiling height, frontage width, and neighboring street context.
2. Append the verified new unit to `/Users/pta/Dev/kiji-kinetics/pantry/docs/store-locations.md` under a dated batch entry.
3. Report only genuinely new qualifying units in ASD-STE100 Simplified Technical English: exact chome/address, area (`m²` / `坪`), headline monthly total (`rent + mgmt + tax`), **true 3-year effective monthly cost** (`(36 × total monthly rent + all non-refundable upfront & renewal fees + buyout) ÷ 36`), frontage and ceiling notes, F&B status, and direct URL. Flag heavy fee-padding (`企画料`, `2+ mo` key money, `2+ mo` deposit cut) upfront.
4. If zero new qualifying 1F units appeared, reply with one short line confirming zero new 1F units across all six active zones.
