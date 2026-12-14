// Plan 113 phase 6: the yearly return of depreciable assets (償却資産申告書)
// of a company in the 23 wards of Tokyo, through the control routes of the
// Books page. The business year starts in April, so the return of the year
// 2025-04 is the one of 1 January 2026 (令和8年度), which the rule table
// holds from its start in 2020.
//
// The expected numbers are calculated by hand from the guide of the Tokyo
// tax office (https://www.tax.metro.tokyo.lg.jp/documents/d/tax/
// R9_shinkokutebiki_mihiraki; the method and the 減価残存率 table are the
// same for 令和8年度) and 地方税法, read on 14 December 2026:
// - Not in the return: the register in three equal years (地方税法施行令
//   第49条; guide page 7), and a sign that the shop bought and retired in
//   2025. The mixer of the small-company rule IS in the return (guide page
//   7). The fit-out that the shop installed as a tenant is 構築物 (guide
//   page 3).
// - The value on 1 January 2026 (guide page 10): the cost × A for an asset
//   of 2025, then × B for each year after, each time to the yen under it,
//   and never under 5% of the cost. A purchase on 1 January counts in the
//   December before.
//   Fit-out, 15 years (A 0.929, B 0.858), June 2024: 2,400,000 × 0.929 =
//   2,229,600; × 0.858 = 1,912,996.8, so 1,912,996.
//   Oven, 10 years (A 0.897, B 0.794), October 2024: 1,614,600; × 0.794 =
//   1,281,992.4, so 1,281,992.
//   Tables, 5 years (A 0.815, B 0.631), 1 January 2025, so December 2024:
//   326,000; × 0.631 = 205,706.
//   Showcase, 6 years (A 0.840), May 2025: 756,000.
//   Mixer, 10 years, June 2025: 280,000 × 0.897 = 251,160 (under the limit
//   of 300,000 of a purchase before 1 April 2026, 租税特別措置法 第67条の5).
//   Neon sign from before the books, 3 years (A 0.732, B 0.464), March 2019
//   (平成31年3月): 732,000 (2020), 339,648, 157,596, 73,124, then 33,929 is
//   under the floor 50,000 (2024), so 50,000 in 2024, 2025 and 2026; the
//   前年度評価額 of 2026 is 50,000.
// - Two assets have no rate in the table, so their value is a hand entry
//   and the totals leave it out: a reinforced concrete structure of 60 years
//   (別表第一 構築物 鉄筋コンクリート造 その他のもの; the table ends at 52) and
//   a used bread machine with no life.
// - (イ) the assets of 1 January 2025: 2,400,000 + 3,000,000 | 1,800,000 |
//   fridge 600,000 + tables 400,000 + neon sign 1,000,000. (ロ) the fridge,
//   retired in September 2025. (ハ) the bread machine 500,000 + the mixer
//   280,000 | the showcase 900,000.
// - (ホ) 1,912,996 + 1,533,152 + 1,011,706 = 4,457,854; the tax base drops
//   the yen under 1,000: 4,457,000 (地方税法 第20条の4の2). It is over the
//   exempt base of 1,500,000 of 令和8年度 (第351条), so the tax is 4,457,000
//   × 1.4% = 62,398, to 62,300 (第350条; guide page 11).
import { expect, it } from "vitest";
import { parseLedgerFixedAsset } from "@kiji-kinetics/ledger-contracts";

import { writeArtifact } from "./bake-support";
import {
  addEngineAsset,
  books,
  readReturn,
  returnBoxes,
  returnTexts,
} from "./books-support";
import { installMemoryFixture, joinMember } from "./memory-support";

const BANK = "ordinary_deposits";
const YEAR = "2025-04";
const HAND = "（手で記入）";

it(
  "gives the return of depreciable assets of 1 January 2026 by kind, with the value of each asset, the floor, an era before 令和, the assets whose value is a hand entry and the fixed asset tax",
  { timeout: 300_000 },
  async (): Promise<void> => {
    const fixture = await installMemoryFixture();
    const admin = await joinMember(
      fixture.organisationId,
      "assets-admin",
      "admin",
    );
    const operator = await joinMember(
      fixture.organisationId,
      "assets-register",
      "operator",
    );
    const setUp = await books(fixture, fixture.author, "POST", "/setup", {
      form: "company",
      businessYearStartMonth: 4,
      firstMonth: "2024-04",
      taxMethod: "exempt",
      openingMemo: "Opening balances",
      openingLines: [
        { accountCode: BANK, side: "debit", amount: 10_000_000 },
        { accountCode: "tools_and_fixtures", side: "debit", amount: 1_000_000 },
        {
          accountCode: "accumulated_depreciation",
          side: "credit",
          amount: 999_999,
        },
        { accountCode: "capital_stock", side: "credit", amount: 10_000_000 },
        { accountCode: "retained_earnings", side: "credit", amount: 1 },
      ],
    });
    expect(setUp.status, JSON.stringify(setUp.body)).toBe(200);

    // A shop with no asset needs no return.
    expect(await readReturn(fixture, admin, YEAR, "assets")).toMatchObject({
      kind: "local_tax",
      state: "not_needed",
      forms: [],
    });

    /** A purchase from the bank; the answer is the entry id. */
    const purchase = async (
      name: string,
      account: string,
      cost: number,
      date: string,
    ): Promise<string> => {
      const posted = await books(
        fixture,
        admin,
        "POST",
        "/entries",
        {
          bookDate: date,
          memo: name,
          lines: [
            { accountCode: account, side: "debit", amount: cost },
            { accountCode: BANK, side: "credit", amount: cost },
          ],
        },
        crypto.randomUUID(),
      );
      expect(posted.status, JSON.stringify(posted.body)).toBe(200);
      return (posted.body as { entryId: string }).entryId;
    };
    /** A purchase and its asset through the asset route; the answer is the asset id. */
    const buy = async (
      asset: Readonly<{
        name: string;
        classCode: string;
        rule: string;
        cost: number;
        date: string;
        account: string;
      }>,
    ): Promise<string> => {
      const entry = await purchase(
        asset.name,
        asset.account,
        asset.cost,
        asset.date,
      );
      const added = await books(
        fixture,
        admin,
        "POST",
        "/assets",
        {
          name: asset.name,
          classCode: asset.classCode,
          rule: asset.rule,
          cost: asset.cost,
          acquiredOn: asset.date,
          inUseOn: asset.date,
          sourceEntryId: entry,
          fromAccountCode: asset.account,
        },
        crypto.randomUUID(),
      );
      expect(added.status, JSON.stringify(added.body)).toBe(200);
      const parsed = parseLedgerFixedAsset(added.body);
      if (!parsed.ok) throw new Error(JSON.stringify(added.body));
      return parsed.value.assetId;
    };
    const retire = async (assetId: string, date: string): Promise<void> => {
      const retired = await books(
        fixture,
        admin,
        "POST",
        `/assets/${assetId}/retire`,
        { date },
      );
      expect(retired.status, JSON.stringify(retired.body)).toBe(200);
    };
    /** An asset on the straight line through the engine: the route knows no such life. */
    const straightLine = (
      cost: number,
      inUseOn: string,
      ratePerMille: number,
    ) => ({
      terms: { method: "straight_line" as const, cost, inUseOn, ratePerMille },
      expense: { accountCode: "depreciation" },
      credit: { accountCode: "accumulated_depreciation" },
    });

    await buy({
      name: "店舗内装 電気設備工事",
      classCode: "fixture_electrical",
      rule: "straight_line",
      cost: 2_400_000,
      date: "2024-06-01",
      account: "facilities",
    });
    await buy({
      name: "デッキオーブン",
      classCode: "machinery_food_production",
      rule: "declining_balance",
      cost: 1_800_000,
      date: "2024-10-01",
      account: "machinery",
    });
    const fridge = await buy({
      name: "業務用冷蔵庫",
      classCode: "tool_fridge_gas",
      rule: "declining_balance",
      cost: 600_000,
      date: "2024-08-01",
      account: "tools_and_fixtures",
    });
    await buy({
      name: "客席テーブル",
      classCode: "tool_furniture_guest",
      rule: "declining_balance",
      cost: 400_000,
      date: "2025-01-01",
      account: "tools_and_fixtures",
    });
    await buy({
      name: "冷蔵ショーケース",
      classCode: "tool_showcase_cooled",
      rule: "declining_balance",
      cost: 900_000,
      date: "2025-05-15",
      account: "tools_and_fixtures",
    });
    await buy({
      name: "ミキサー",
      classCode: "machinery_food_production",
      rule: "small_company",
      cost: 280_000,
      date: "2025-06-10",
      account: "machinery",
    });
    await buy({
      name: "レジスター",
      classCode: "tool_register",
      rule: "three_year",
      cost: 150_000,
      date: "2025-07-01",
      account: "supplies",
    });
    const sign = await buy({
      name: "催事用看板",
      classCode: "tool_sign",
      rule: "declining_balance",
      cost: 500_000,
      date: "2025-03-01",
      account: "tools_and_fixtures",
    });
    await retire(fridge, "2025-09-30");
    await retire(sign, "2025-11-30");
    // The neon sign from before the books, written off to 1 yen in them.
    await addEngineAsset(fixture, admin, {
      name: "ネオン看板",
      classCode: "tool_sign",
      ruleCode: "declining_balance",
      acquiredOn: "2019-03-25",
      lifeYears: 3,
      terms: {
        method: "declining_balance",
        cost: 1_000_000,
        inUseOn: "2019-03-25",
        ratePerMille: 667,
        revisedRatePerMille: 1000,
        guaranteePer100k: 11_089,
        residual: 1,
        openingAccumulated: 999_999,
      },
      asset: { accountCode: "tools_and_fixtures" },
      expense: { accountCode: "depreciation" },
      credit: { accountCode: "accumulated_depreciation" },
    });
    await addEngineAsset(fixture, admin, {
      name: "鉄筋コンクリート造の擁壁",
      ruleCode: "straight_line",
      acquiredOn: "2024-12-10",
      lifeYears: 60,
      asset: { accountCode: "facilities" },
      sourceEntryId: await purchase(
        "鉄筋コンクリート造の擁壁",
        "facilities",
        3_000_000,
        "2024-12-10",
      ),
      ...straightLine(3_000_000, "2024-12-10", 17),
    });
    await addEngineAsset(fixture, admin, {
      name: "製パン機（中古）",
      ruleCode: "straight_line",
      acquiredOn: "2025-02-10",
      asset: { accountCode: "machinery" },
      sourceEntryId: await purchase(
        "製パン機（中古）",
        "machinery",
        500_000,
        "2025-02-10",
      ),
      ...straightLine(500_000, "2025-02-10", 100),
    });

    const view = await readReturn(fixture, admin, YEAR, "assets");
    expect(view).toMatchObject({
      year: YEAR,
      kind: "local_tax",
      state: "ready",
      reason: null,
      dueDate: "2026-01-31",
      totals: [{ code: "fixed_asset_tax", amount: 62_300 }],
    });
    expect(returnBoxes(view, "local_depreciable_assets")).toEqual({
      "1イ": 5_400_000,
      "1ロ": 0,
      "1ハ": 0,
      "1ニ": 5_400_000,
      "1ホ": 1_912_996,
      "1ヘ": 1_912_996,
      "1ト": 1_912_996,
      ...emptyKind(3),
      ...emptyKind(4),
      ...emptyKind(5),
      "2イ": 1_800_000,
      "2ロ": 0,
      "2ハ": 780_000,
      "2ニ": 2_580_000,
      "2ホ": 1_533_152,
      "2ヘ": 1_533_152,
      "2ト": 1_533_152,
      "6イ": 2_000_000,
      "6ロ": 600_000,
      "6ハ": 900_000,
      "6ニ": 2_300_000,
      "6ホ": 1_011_706,
      "6ヘ": 1_011_706,
      "6ト": 1_011_706,
      "7イ": 9_200_000,
      "7ロ": 600_000,
      "7ハ": 1_680_000,
      "7ニ": 10_280_000,
      "7ホ": 4_457_854,
      "7ヘ": 4_457_854,
      "7ト": 4_457_000,
      税額: 62_300,
    });
    expect(returnTexts(view, "local_depreciable_assets")).toMatchObject({
      年度: "令和8年度",
      "1件数": "2",
      "2件数": "3",
      "6件数": "3",
      "7件数": "8",
      "13": "定率法・定額法",
      "手入力-1": "鉄筋コンクリート造の擁壁：耐用年数60年は減価残存率表にない",
      "手入力-2": "製パン機（中古）：耐用年数がない",
    });
    const main = view.forms.find(
      (each) => each.code === "local_depreciable_assets",
    );
    const formula = (box: string) =>
      main?.boxes.find((each) => each.box === box)?.formula ?? "";
    // The totals with a hand entry say so; the exempt base is the one of 2026.
    expect(formula("1ホ")).toContain("評価額を手で記入する資産を含まない");
    expect(formula("6ホ")).not.toContain("手で記入");
    expect(formula("税額")).toContain("150万円未満");
    // 種類別明細書: each asset held on 1 January, by kind and date.
    expect(returnBoxes(view, "depreciable_assets_detail")).toEqual({
      "イ-01": 2_400_000,
      "ロ-01": 1_912_996,
      "課税標準額-01": 1_912_996,
      "イ-02": 3_000_000,
      "イ-03": 1_800_000,
      "ロ-03": 1_281_992,
      "課税標準額-03": 1_281_992,
      "イ-04": 500_000,
      "イ-05": 280_000,
      "ロ-05": 251_160,
      "課税標準額-05": 251_160,
      "イ-06": 1_000_000,
      "ロ-06": 50_000,
      "課税標準額-06": 50_000,
      "イ-07": 400_000,
      "ロ-07": 205_706,
      "課税標準額-07": 205_706,
      "イ-08": 900_000,
      "ロ-08": 756_000,
      "課税標準額-08": 756_000,
      "イ-小計": 10_280_000,
      "ロ-小計": 4_457_854,
      "課税標準額-小計": 4_457_854,
    });
    const detail = returnTexts(view, "depreciable_assets_detail");
    expect(
      ["01", "02", "03", "04", "05", "06", "07", "08"].map((line) => [
        detail[`種類-${line}`],
        detail[`名称-${line}`],
        detail[`取得年月-${line}`],
        detail[`耐用年数-${line}`],
        detail[`減価残存率-${line}`],
      ]),
    ).toEqual([
      ["1", "店舗内装 電気設備工事", "令和6年6月", "15", "0.858"],
      ["1", "鉄筋コンクリート造の擁壁", "令和6年12月", "60", HAND],
      ["2", "デッキオーブン", "令和6年10月", "10", "0.794"],
      ["2", "製パン機（中古）", "令和7年2月", HAND, HAND],
      ["2", "ミキサー", "令和7年6月", "10", "0.897"],
      ["6", "ネオン看板", "平成31年3月", "3", "0.464"],
      ["6", "客席テーブル", "令和6年12月", "5", "0.631"],
      ["6", "冷蔵ショーケース", "令和7年5月", "6", "0.840"],
    ]);
    expect([detail["ロ-02"], detail["ロ-04"], detail["枚目"]]).toEqual([
      HAND,
      HAND,
      "1枚のうち1枚目",
    ]);
    // The neon sign is at the floor, and so was its value of 2025.
    const neon = view.forms
      .find((each) => each.code === "depreciable_assets_detail")
      ?.boxes.find((each) => each.box === "ロ-06");
    expect(neon).toMatchObject({
      formula: "取得価額×5%（評価額の最低限度）",
      inputs: [
        { label: "取得価額", amount: 1_000_000 },
        { label: "前年度評価額", amount: 50_000 },
      ],
      ruleKey: "local.depreciable_assets.value_floor_percent",
    });

    // An operator reads no return.
    expect(
      (await books(fixture, operator, "GET", `/years/${YEAR}/returns/assets`))
        .status,
    ).toBe(404);

    await writeArtifact("plan-113/books-assets-return.json", { view });
  },
);

/** The boxes of a kind with no asset. */
function emptyKind(kind: number): Record<string, number> {
  return Object.fromEntries(
    ["イ", "ロ", "ハ", "ニ", "ホ", "ヘ", "ト"].map((column) => [
      `${kind}${column}`,
      0,
    ]),
  );
}
