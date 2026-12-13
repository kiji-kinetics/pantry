// Plan 113 phase 6: the yearly return of depreciable assets (償却資産申告書)
// of a company in the 23 wards of Tokyo, through the control routes of the
// Books page. The business year starts in April, so the return of the year
// is the one of the 1 January inside it.
//
// The rule table starts with the return of 1 January 2027 (令和9年度). Call
// that year R; the last year is R − 1. From 2027 on, R is this year, so each
// date of the last year is in the past.
//
// The expected numbers are calculated by hand from the guide of the Tokyo
// tax office for 令和9年度 (https://www.tax.metro.tokyo.lg.jp/documents/d/
// tax/R9_shinkokutebiki_mihiraki) and 地方税法, read on 14 December 2026:
// - Not in the return: the register in three equal years (地方税法施行令
//   第49条; guide page 7), and a sign that the shop bought and retired in the
//   last year. The mixer of the small-company rule IS in the return (guide
//   page 7). The fit-out that the shop installed as a tenant is 構築物
//   (guide page 3).
// - The value on 1 January (guide page 10): the cost × A for an asset of the
//   last year, then × B for each year after, each time to the yen under it.
//   A purchase on 1 January counts in the December before.
//   Fit-out, 15 years (A 0.929, B 0.858), June R − 2: 2,400,000 × 0.929 =
//   2,229,600; × 0.858 = 1,912,996.8, so 1,912,996.
//   Oven, 10 years (A 0.897, B 0.794), October R − 2: 1,614,600; × 0.794 =
//   1,281,992.4, so 1,281,992.
//   Tables, 5 years (A 0.815, B 0.631), 1 January R − 1, so December R − 2:
//   326,000; × 0.631 = 205,706.
//   Showcase, 6 years (A 0.840), May R − 1: 756,000.
//   Mixer, 10 years (A 0.897), June R − 1: 313,950.
// - (イ) the assets of 1 January R − 1: 2,400,000 | 1,800,000 | tables
//   400,000 + fridge 600,000. (ロ) the fridge, retired in September R − 1.
//   (ハ) the mixer 350,000 | the showcase 900,000.
// - (ホ) 1,912,996 + 1,595,942 + 961,706 = 4,470,644; the tax base drops the
//   yen under 1,000: 4,470,000 (地方税法 第20条の4の2). It is over the exempt
//   base of 1,800,000 (第351条), so the tax is 4,470,000 × 1.4% = 62,580,
//   to 62,500 (第350条; guide page 11).
import { expect, it } from "vitest";
import {
  ledgerLocalDate,
  parseLedgerFixedAsset,
} from "@kiji-kinetics/ledger-contracts";

import { writeArtifact } from "./bake-support";
import { books, readReturn, returnBoxes } from "./books-support";
import { installMemoryFixture, joinMember } from "./memory-support";

const BANK = "ordinary_deposits";

it(
  "gives the return of depreciable assets of 1 January by kind, with the value of each asset and the fixed asset tax, and leaves out the assets that the law leaves out",
  { timeout: 300_000 },
  async (): Promise<void> => {
    const today = ledgerLocalDate(new Date().toISOString(), "Asia/Tokyo");
    const returnYear = Math.max(2027, Number(today.slice(0, 4)));
    const lastYear = returnYear - 1;
    const yearBefore = returnYear - 2;
    const year = `${lastYear}-04`;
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
      firstMonth: `${yearBefore}-04`,
      taxMethod: "exempt",
      openingMemo: "Opening balances",
      openingLines: [
        { accountCode: BANK, side: "debit", amount: 10_000_000 },
        { accountCode: "capital_stock", side: "credit", amount: 10_000_000 },
      ],
    });
    expect(setUp.status, JSON.stringify(setUp.body)).toBe(200);

    // A shop with no asset needs no return.
    expect(await readReturn(fixture, admin, year, "assets")).toMatchObject({
      kind: "local_tax",
      state: "not_needed",
      forms: [],
    });

    /** A purchase from the bank and its asset; the answer is the asset id. */
    const buy = async (
      purchase: Readonly<{
        name: string;
        classCode: string;
        rule: string;
        cost: number;
        date: string;
        account: string;
      }>,
    ): Promise<string> => {
      const posted = await books(
        fixture,
        admin,
        "POST",
        "/entries",
        {
          bookDate: purchase.date,
          memo: purchase.name,
          lines: [
            {
              accountCode: purchase.account,
              side: "debit",
              amount: purchase.cost,
            },
            { accountCode: BANK, side: "credit", amount: purchase.cost },
          ],
        },
        crypto.randomUUID(),
      );
      expect(posted.status, JSON.stringify(posted.body)).toBe(200);
      const added = await books(
        fixture,
        admin,
        "POST",
        "/assets",
        {
          name: purchase.name,
          classCode: purchase.classCode,
          rule: purchase.rule,
          cost: purchase.cost,
          acquiredOn: purchase.date,
          inUseOn: purchase.date,
          sourceEntryId: (posted.body as { entryId: string }).entryId,
          fromAccountCode: purchase.account,
        },
        crypto.randomUUID(),
      );
      expect(added.status, JSON.stringify(added.body)).toBe(200);
      const asset = parseLedgerFixedAsset(added.body);
      if (!asset.ok) throw new Error(JSON.stringify(added.body));
      return asset.value.assetId;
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

    await buy({
      name: "店舗内装 電気設備工事",
      classCode: "fixture_electrical",
      rule: "straight_line",
      cost: 2_400_000,
      date: `${yearBefore}-06-01`,
      account: "facilities",
    });
    await buy({
      name: "デッキオーブン",
      classCode: "machinery_food_production",
      rule: "declining_balance",
      cost: 1_800_000,
      date: `${yearBefore}-10-01`,
      account: "machinery",
    });
    const fridge = await buy({
      name: "業務用冷蔵庫",
      classCode: "tool_fridge_gas",
      rule: "declining_balance",
      cost: 600_000,
      date: `${yearBefore}-08-01`,
      account: "tools_and_fixtures",
    });
    await buy({
      name: "客席テーブル",
      classCode: "tool_furniture_guest",
      rule: "declining_balance",
      cost: 400_000,
      date: `${lastYear}-01-01`,
      account: "tools_and_fixtures",
    });
    await buy({
      name: "冷蔵ショーケース",
      classCode: "tool_showcase_cooled",
      rule: "declining_balance",
      cost: 900_000,
      date: `${lastYear}-05-15`,
      account: "tools_and_fixtures",
    });
    await buy({
      name: "ミキサー",
      classCode: "machinery_food_production",
      rule: "small_company",
      cost: 350_000,
      date: `${lastYear}-06-10`,
      account: "machinery",
    });
    await buy({
      name: "レジスター",
      classCode: "tool_register",
      rule: "three_year",
      cost: 150_000,
      date: `${lastYear}-07-01`,
      account: "supplies",
    });
    const sign = await buy({
      name: "催事用看板",
      classCode: "tool_sign",
      rule: "declining_balance",
      cost: 500_000,
      date: `${lastYear}-03-01`,
      account: "tools_and_fixtures",
    });
    await retire(fridge, `${lastYear}-09-30`);
    await retire(sign, `${lastYear}-11-30`);

    const view = await readReturn(fixture, admin, year, "assets");
    expect(view).toMatchObject({
      year,
      kind: "local_tax",
      state: "ready",
      reason: null,
      dueDate: `${returnYear}-01-31`,
      totals: [{ code: "fixed_asset_tax", amount: 62_500 }],
    });
    expect(returnBoxes(view, "local_depreciable_assets")).toEqual({
      "1イ": 2_400_000,
      "1ロ": 0,
      "1ハ": 0,
      "1ニ": 2_400_000,
      "1ホ": 1_912_996,
      "1ヘ": 1_912_996,
      "1ト": 1_912_996,
      ...emptyKind(3),
      ...emptyKind(4),
      ...emptyKind(5),
      "2イ": 1_800_000,
      "2ロ": 0,
      "2ハ": 350_000,
      "2ニ": 2_150_000,
      "2ホ": 1_595_942,
      "2ヘ": 1_595_942,
      "2ト": 1_595_942,
      "6イ": 1_000_000,
      "6ロ": 600_000,
      "6ハ": 900_000,
      "6ニ": 1_300_000,
      "6ホ": 961_706,
      "6ヘ": 961_706,
      "6ト": 961_706,
      "7イ": 5_200_000,
      "7ロ": 600_000,
      "7ハ": 1_250_000,
      "7ニ": 5_850_000,
      "7ホ": 4_470_644,
      "7ヘ": 4_470_644,
      "7ト": 4_470_000,
      税額: 62_500,
    });
    const texts = (code: string) =>
      Object.fromEntries(
        (view.forms.find((each) => each.code === code)?.boxes ?? [])
          .filter((each) => each.amount === null)
          .map((each) => [each.box, each.text]),
      );
    expect(texts("local_depreciable_assets")).toMatchObject({
      年度: `令和${returnYear - 2018}年度`,
      "1件数": "1",
      "2件数": "2",
      "6件数": "2",
      "7件数": "5",
      "13": "定率法・定額法",
    });
    // 種類別明細書: each asset held on 1 January, by kind and date.
    expect(returnBoxes(view, "depreciable_assets_detail")).toEqual({
      "イ-01": 2_400_000,
      "ロ-01": 1_912_996,
      "課税標準額-01": 1_912_996,
      "イ-02": 1_800_000,
      "ロ-02": 1_281_992,
      "課税標準額-02": 1_281_992,
      "イ-03": 350_000,
      "ロ-03": 313_950,
      "課税標準額-03": 313_950,
      "イ-04": 400_000,
      "ロ-04": 205_706,
      "課税標準額-04": 205_706,
      "イ-05": 900_000,
      "ロ-05": 756_000,
      "課税標準額-05": 756_000,
      "イ-小計": 5_850_000,
      "ロ-小計": 4_470_644,
      "課税標準額-小計": 4_470_644,
    });
    const era = (calendarYear: number, month: number) =>
      `令和${calendarYear - 2018}年${month}月`;
    const detail = texts("depreciable_assets_detail");
    expect(
      ["01", "02", "03", "04", "05"].map((line) => [
        detail[`種類-${line}`],
        detail[`名称-${line}`],
        detail[`取得年月-${line}`],
        detail[`耐用年数-${line}`],
        detail[`減価残存率-${line}`],
      ]),
    ).toEqual([
      ["1", "店舗内装 電気設備工事", era(yearBefore, 6), "15", "0.858"],
      ["2", "デッキオーブン", era(yearBefore, 10), "10", "0.794"],
      ["2", "ミキサー", era(lastYear, 6), "10", "0.897"],
      ["6", "客席テーブル", era(yearBefore, 12), "5", "0.631"],
      ["6", "冷蔵ショーケース", era(lastYear, 5), "6", "0.840"],
    ]);
    expect(detail["枚目"]).toBe("1枚のうち1枚目");

    // An operator reads no return.
    expect(
      (await books(fixture, operator, "GET", `/years/${year}/returns/assets`))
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
