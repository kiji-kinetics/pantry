// Plan 113, the year-end taxes after changes of the books (the fixes of the
// review of 14 December 2026), through the control routes of the Books page.
//
// A company keeps its books from September 2026; its business year starts in
// December, so the year 2025-12 has the three months September to November
// 2026. The admin posts the tax entries of the year four times while the
// books change: a purchase comes, goes back (a reversal) and comes again. The
// consumption tax of the year goes to 0 with the purchase, back up, and to 0
// again; the corporate taxes go between two amounts and back. Then the close
// of the last month posts a safe difference. The journey checks what an
// owner reads after each step:
// - one live entry of each tax, always equal to the tax of the return that
//   the books give at that moment, and no entry of a tax of 0;
// - 別表四 4① and 別表五(二) 31 (the provision of the year) equal the live
//   provision, and 別表五(一) 26② and 別表五(二) 40 (a payment from the
//   provision) stay 0: a corrected or taken-back provision is no payment;
// - the close posts the taxes after the safe difference has gone from
//   現金過不足 to 雑損失, so the provision is the tax of the books that the
//   close keeps.
// A sole proprietor of the calendar year 2025 gets a consumption tax return:
// the rule table holds the rules of 2025.
import { expect, it } from "vitest";
import {
  ledgerEntryStatus,
  type LedgerEntry,
} from "@kiji-kinetics/ledger-contracts";
import { parseBooksMonthCloseResult } from "@kiji-kinetics/area-books-contract/ui/month-close";
import type { BooksReturnView } from "@kiji-kinetics/area-books-contract/ui/tax-return";

import { writeArtifact } from "./bake-support";
import {
  books,
  entryId,
  month,
  readReturn,
  returnBoxes,
  row,
} from "./books-support";
import {
  installMemoryFixture,
  joinMember,
  type Member,
  type MemoryFixture,
} from "./memory-support";

const YEAR = "2025-12";
const MONTHS = ["2026-09", "2026-10", "2026-11"] as const;
const BANK = "ordinary_deposits";
const YEAR_END_SOURCE = "books.year_end";

type Line = Readonly<{
  accountCode: string;
  subAccountCode?: string;
  side: "debit" | "credit";
  amount: number;
  taxCategory?: string;
  invoiceState?: string;
}>;

async function post(
  fixture: MemoryFixture,
  person: Member,
  bookDate: string,
  memo: string,
  lines: readonly Line[],
): Promise<string> {
  const posted = await books(
    fixture,
    person,
    "POST",
    "/entries",
    { bookDate, memo, lines },
    crypto.randomUUID(),
  );
  expect(posted.status, JSON.stringify(posted.body)).toBe(200);
  return entryId(posted.body);
}

/** Each entry of the year end in the months of the year, by its tax. */
async function taxEntries(fixture: MemoryFixture, person: Member) {
  const entries: LedgerEntry[] = [];
  for (const each of MONTHS)
    entries.push(
      ...(await month(fixture, person, each)).entries.filter(
        (entry) => entry.source.kind === YEAR_END_SOURCE,
      ),
    );
  const of = (tax: "consumption_tax" | "income_taxes") =>
    entries.filter((entry) => entry.source.id.startsWith(`${YEAR}.${tax}`));
  const live = (tax: "consumption_tax" | "income_taxes") =>
    of(tax).filter((entry) => ledgerEntryStatus(entry) === "live");
  const amount = (entry: LedgerEntry) =>
    entry.lines
      .filter((line) => line.side === "debit")
      .reduce((sum, line) => sum + line.amount, 0);
  return { of, live, amount };
}

function total(view: BooksReturnView, codes?: readonly string[]): number {
  return view.totals
    .filter((each) => codes === undefined || codes.includes(each.code))
    .reduce((sum, each) => sum + each.amount, 0);
}

it(
  "keeps one live entry of each tax of the year, equal to the return, while a purchase comes, goes and comes again; a corrected provision is no payment; the close posts the taxes after the safe difference",
  { timeout: 300_000 },
  async (): Promise<void> => {
    const fixture = await installMemoryFixture();
    const admin = await joinMember(
      fixture.organisationId,
      "year-end-taxes-admin",
      "admin",
    );
    const setUp = await books(fixture, fixture.author, "POST", "/setup", {
      form: "company",
      businessYearStartMonth: 12,
      firstMonth: MONTHS[0],
      taxMethod: "standard",
      openingMemo: "Opening balances",
      openingLines: [
        {
          accountCode: "cash",
          subAccountCode: "safe",
          side: "debit",
          amount: 50_000,
        },
        { accountCode: BANK, side: "debit", amount: 2_950_000 },
        { accountCode: "capital_stock", side: "credit", amount: 3_000_000 },
      ],
    });
    expect(setUp.status, JSON.stringify(setUp.body)).toBe(200);

    // The year: a taxable sale of 1,100,000 with tax (1,000,000 and 100,000
    // of tax at 10%), an export sale of 4,000,000 (taxable at 0%) and
    // director pay of 1,000,000 (outside the tax). The income stays under
    // the Tokyo limit of the standard rates for three months.
    await post(fixture, admin, "2026-10-31", "売上 10%", [
      { accountCode: BANK, side: "debit", amount: 1_100_000 },
      {
        accountCode: "sales",
        side: "credit",
        amount: 1_100_000,
        taxCategory: "sales_10",
      },
    ]);
    await post(fixture, admin, "2026-10-31", "輸出売上", [
      { accountCode: BANK, side: "debit", amount: 4_000_000 },
      {
        accountCode: "sales",
        side: "credit",
        amount: 4_000_000,
        taxCategory: "sales_export",
      },
    ]);
    await post(fixture, admin, "2026-10-25", "役員報酬", [
      { accountCode: "officer_pay", side: "debit", amount: 1_000_000 },
      { accountCode: BANK, side: "credit", amount: 1_000_000 },
    ]);
    // A purchase of 1,100,000 with a qualified invoice: its tax of 100,000
    // equals the tax of the sales, so the consumption tax of the year is 0
    // while it is in the books (消費税法 第30条).
    const purchase = (): Promise<string> =>
      post(fixture, admin, "2026-11-20", "仕入 10%", [
        {
          accountCode: "purchases",
          side: "debit",
          amount: 1_100_000,
          taxCategory: "purchase_10",
          invoiceState: "qualified",
        },
        { accountCode: BANK, side: "credit", amount: 1_100_000 },
      ]);

    const postTaxes = async () => {
      const posted = await books(
        fixture,
        admin,
        "POST",
        `/years/${YEAR}/tax-entries`,
        {},
      );
      expect(posted.status, JSON.stringify(posted.body)).toBe(200);
    };
    /** What the owner reads now: each live tax entry against its return. */
    const read = async () => {
      const entries = await taxEntries(fixture, admin);
      const consumption = await readReturn(fixture, admin, YEAR, "consumption");
      const corporate = await readReturn(fixture, admin, YEAR, "corporate");
      const local = await readReturn(fixture, admin, YEAR, "local");
      expect(consumption.state, `consumption: ${consumption.reason}`).toBe(
        "ready",
      );
      expect(corporate.state, `corporate: ${corporate.reason}`).toBe("ready");
      expect(local.state, `local: ${local.reason}`).toBe("ready");
      const consumptionTax = total(consumption, ["consumption_total"]);
      const incomeTaxes = total(corporate) + total(local);
      const liveConsumption = entries.live("consumption_tax");
      const liveIncome = entries.live("income_taxes");
      // One live entry of a tax above 0, none of a tax of 0.
      expect(liveConsumption.map(entries.amount)).toEqual(
        consumptionTax === 0 ? [] : [consumptionTax],
      );
      expect(liveIncome.map(entries.amount)).toEqual([incomeTaxes]);
      // 別表四 4① and 別表五(二) 31: the provision of the year is the live
      // one; 別表五(一) 26② and 別表五(二) 40: nothing was paid from it.
      expect(returnBoxes(corporate, "corporate_4")["4①"]).toBe(incomeTaxes);
      expect(returnBoxes(corporate, "corporate_5_1")).toMatchObject({
        "26②": 0,
        "26③": incomeTaxes,
      });
      expect(returnBoxes(corporate, "corporate_5_2")).toMatchObject({
        "31": incomeTaxes,
        "40": 0,
      });
      return { consumptionTax, incomeTaxes, entries };
    };

    // 1. The first post: both taxes.
    await postTaxes();
    const first = await read();
    expect(first.consumptionTax).toBeGreaterThan(0);

    // 2. The purchase: the consumption tax is 0, and its entry goes back;
    //    the corporate taxes fall.
    const firstPurchase = await purchase();
    await postTaxes();
    const second = await read();
    expect(second.consumptionTax).toBe(0);
    expect(second.incomeTaxes).toBeLessThan(first.incomeTaxes);

    // 3. The purchase goes back: the consumption tax and its entry come
    //    back, under the next source of the entry; the corporate taxes go
    //    back to the first amount.
    const reversed = await books(
      fixture,
      admin,
      "POST",
      `/entries/${firstPurchase}/reverse`,
      { memo: "Posted twice by mistake" },
      crypto.randomUUID(),
    );
    expect(reversed.status, JSON.stringify(reversed.body)).toBe(200);
    await postTaxes();
    const third = await read();
    expect(third).toMatchObject({
      consumptionTax: first.consumptionTax,
      incomeTaxes: first.incomeTaxes,
    });
    expect(
      third.entries.live("consumption_tax").map((entry) => entry.source.id),
    ).toEqual([`${YEAR}.consumption_tax.2`]);

    // 4. The purchase again: the second amount of the corporate taxes again.
    await purchase();
    await postTaxes();
    const fourth = await read();
    expect(fourth).toMatchObject({
      consumptionTax: 0,
      incomeTaxes: second.incomeTaxes,
    });
    // A second post with no change writes nothing.
    const before = fourth.entries.of("income_taxes").length;
    await postTaxes();
    expect((await taxEntries(fixture, admin)).of("income_taxes").length).toBe(
      before,
    );

    // 5. The close of the three months. The safe holds 50,000 at the ends
    //    of September and October; at the end of November the count is
    //    20,000, and the close posts the short 30,000 as a loss. The taxes of
    //    the year come after it.
    const close = async (value: string, safeCount: number) => {
      const closed = await books(
        fixture,
        admin,
        "POST",
        `/months/${value}/close`,
        { safeCount, postSafeDifference: true },
        crypto.randomUUID(),
      );
      expect(closed.status, JSON.stringify(closed.body)).toBe(200);
      const result = parseBooksMonthCloseResult(closed.body);
      if (!result.ok) throw new Error(JSON.stringify(closed.body));
      expect(
        result.value.outcome,
        JSON.stringify(result.value.close.checks),
      ).toBe("closed");
    };
    await close(MONTHS[0], 50_000);
    await close(MONTHS[1], 50_000);
    await close(MONTHS[2], 20_000);
    const november = await month(fixture, admin, MONTHS[2]);
    // The short 30,000 goes to 現金過不足, then to 雑損失 before the taxes.
    const lossLines = november.entries
      .filter((entry) => ledgerEntryStatus(entry) === "live")
      .flatMap((entry) => entry.lines)
      .filter((line) => line.accountCode === "miscellaneous_loss");
    expect(lossLines).toMatchObject([{ side: "debit", amount: 30_000 }]);
    expect(row(november, "cash_over_short")?.closing ?? 0).toBe(0);
    const closed = await read();
    // The loss of 30,000 lowers the corporate taxes, and the provision that
    // the close posted is the tax of the books after it.
    expect(closed.incomeTaxes).toBeLessThan(fourth.incomeTaxes);

    writeArtifact("plan-113/books-year-end-taxes.json", {
      year: YEAR,
      steps: {
        first: { consumption: first.consumptionTax, income: first.incomeTaxes },
        purchase: {
          consumption: second.consumptionTax,
          income: second.incomeTaxes,
        },
        reversed: {
          consumption: third.consumptionTax,
          income: third.incomeTaxes,
        },
        again: {
          consumption: fourth.consumptionTax,
          income: fourth.incomeTaxes,
        },
        closed: {
          consumption: closed.consumptionTax,
          income: closed.incomeTaxes,
        },
      },
      entries: {
        consumption: closed.entries.of("consumption_tax").map((entry) => ({
          source: entry.source.id,
          status: ledgerEntryStatus(entry),
          amount: closed.entries.amount(entry),
          memo: entry.memo,
        })),
        income: closed.entries.of("income_taxes").map((entry) => ({
          source: entry.source.id,
          status: ledgerEntryStatus(entry),
          amount: closed.entries.amount(entry),
          memo: entry.memo,
        })),
      },
    });
  },
);

it(
  "gives a sole proprietor of the calendar year 2025 a consumption tax return",
  { timeout: 120_000 },
  async (): Promise<void> => {
    const fixture = await installMemoryFixture();
    const admin = await joinMember(
      fixture.organisationId,
      "year-end-taxes-sole",
      "admin",
    );
    const setUp = await books(fixture, fixture.author, "POST", "/setup", {
      form: "sole_proprietor",
      businessYearStartMonth: 1,
      firstMonth: "2025-10",
      taxMethod: "standard",
      openingMemo: "Opening balances",
      openingLines: [
        { accountCode: BANK, side: "debit", amount: 1_000_000 },
        { accountCode: "owner_capital", side: "credit", amount: 1_000_000 },
      ],
    });
    expect(setUp.status, JSON.stringify(setUp.body)).toBe(200);
    await post(fixture, admin, "2025-11-30", "売上 10%", [
      { accountCode: BANK, side: "debit", amount: 2_200_000 },
      {
        accountCode: "sales",
        side: "credit",
        amount: 2_200_000,
        taxCategory: "sales_10",
      },
    ]);
    const consumption = await readReturn(
      fixture,
      admin,
      "2025-01",
      "consumption",
    );
    expect(consumption).toMatchObject({
      state: "ready",
      // 消費税法 第45条, 租税特別措置法 第86条の4: 31 March of the next year.
      dueDate: "2026-03-31",
    });
    expect(total(consumption, ["consumption_total"])).toBeGreaterThan(0);
    // Facts with a section of another shape, or a name that is no section,
    // are refused and change nothing.
    for (const facts of [
      { consumption: 5 },
      { consumption: [] },
      { consumtion: { interimNational: 1_000 } },
    ]) {
      const saved = await books(
        fixture,
        admin,
        "POST",
        "/years/2025-01/facts",
        facts,
      );
      expect(saved.status, JSON.stringify(facts)).toBe(422);
    }
    const kept = await books(fixture, admin, "GET", "/years/2025-01/facts");
    expect(kept.body).toMatchObject({ updatedAt: null });
    writeArtifact("plan-113/books-year-end-taxes-sole.json", { consumption });
  },
);

it(
  "counts a whole business year for a company that began before its books: the per-capita tax and the reduced rate of twelve months, a 2-year asset on the declining balance with its cost moved in one step",
  { timeout: 180_000 },
  async (): Promise<void> => {
    // The company began in April 2020; its business year starts in
    // December, and its books start in September 2026. The year 2025-12 is
    // a whole year of the business, so (as read on 14 December 2026):
    // - the per-capita tax of the 23 wards is 70,000 for 12 months (地方税法
    //   第52条 第3項, 第312条 第3項), not 17,500 for 3;
    // - the reduced rate takes the income up to 8,000,000 for 12 months
    //   (租税特別措置法 第42条の3の2), not 2,000,000 for 3.
    const fixture = await installMemoryFixture();
    const admin = await joinMember(
      fixture.organisationId,
      "year-end-taxes-existing",
      "admin",
    );
    const setUp = await books(fixture, fixture.author, "POST", "/setup", {
      form: "company",
      businessYearStartMonth: 12,
      firstMonth: MONTHS[0],
      businessStartMonth: "2020-04",
      taxMethod: "exempt",
      openingMemo: "Opening balances",
      openingLines: [
        { accountCode: BANK, side: "debit", amount: 5_000_000 },
        { accountCode: "capital_stock", side: "credit", amount: 3_000_000 },
        {
          accountCode: "retained_earnings",
          side: "credit",
          amount: 2_000_000,
        },
      ],
    });
    expect(setUp.status, JSON.stringify(setUp.body)).toBe(200);
    await post(fixture, admin, "2026-10-31", "売上", [
      { accountCode: BANK, side: "debit", amount: 4_000_000 },
      { accountCode: "sales", side: "credit", amount: 4_000_000 },
    ]);
    // Glass tableware for 400,000, posted as supplies. Its class has a life
    // of 2 years (耐用年数省令 別表第一): the declining balance has a rate
    // of 1.000 and no revised rate or guarantee (別表第十).
    const bought = await post(fixture, admin, "2026-09-10", "グラス食器", [
      { accountCode: "supplies", side: "debit", amount: 400_000 },
      { accountCode: BANK, side: "credit", amount: 400_000 },
    ]);
    const request = {
      name: "グラス食器",
      classCode: "tool_tableware_fragile",
      rule: "declining_balance",
      cost: 400_000,
      acquiredOn: "2026-09-10",
      inUseOn: "2026-09-10",
      sourceEntryId: bought,
      fromAccountCode: "supplies",
    };
    const key = crypto.randomUUID();
    const added = await books(fixture, admin, "POST", "/assets", request, key);
    expect(added.status, JSON.stringify(added.body)).toBe(200);
    // A repeat answers the same asset; another cost under the key is
    // refused, and nothing moves twice.
    const again = await books(fixture, admin, "POST", "/assets", request, key);
    expect(again.body).toEqual(added.body);
    const other = await books(
      fixture,
      admin,
      "POST",
      "/assets",
      { ...request, cost: 390_000 },
      key,
    );
    expect(other.status, JSON.stringify(other.body)).toBe(409);
    const september = await month(fixture, admin, MONTHS[0]);
    expect(row(september, "supplies")?.closing ?? 0).toBe(0);
    expect(row(september, "tools_and_fixtures")?.closing).toBe(400_000);

    // The write-off of the year: 400,000 × 1.000 × 3 / 12 = 100,000
    // (法人税法施行令 第48条の2, 第59条: the months of use in the year).
    const assets = await books(fixture, admin, "GET", `/years/${YEAR}/assets`);
    expect(assets.status, JSON.stringify(assets.body)).toBe(200);
    expect(assets.body).toMatchObject({
      year: { year: YEAR, firstMonth: MONTHS[0], months: 12 },
      assets: [{ name: "グラス食器", writeOff: { limit: 100_000 } }],
      purchases: [],
    });
    const writeOff = await books(
      fixture,
      admin,
      "POST",
      `/years/${YEAR}/write-off`,
      {},
    );
    expect(writeOff.status, JSON.stringify(writeOff.body)).toBe(200);

    // The income is 4,000,000 − 100,000 = 3,900,000, all of it under the
    // reduced rate of a whole year: 3,900,000 × 15% = 585,000.
    const corporate = await readReturn(fixture, admin, YEAR, "corporate");
    expect(corporate.state, corporate.reason ?? "").toBe("ready");
    expect(returnBoxes(corporate, "corporate_1")).toMatchObject({
      "1": 3_900_000,
      "74": 3_900_000,
      "76": 0,
      "2": 585_000,
    });
    const local = await readReturn(fixture, admin, YEAR, "local");
    expect(local.state, local.reason ?? "").toBe("ready");
    expect(returnBoxes(local, "local_tokyo_6")["⑱"]).toBe(70_000);
    writeArtifact("plan-113/books-year-end-taxes-existing.json", {
      assets: assets.body,
      corporate,
      local,
    });
  },
);
