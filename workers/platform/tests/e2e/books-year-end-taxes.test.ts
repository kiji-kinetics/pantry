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
      expect(liveConsumption.map(entries.amount)).toEqual(
        consumptionTax === 0 ? [] : [consumptionTax],
      );
      expect(liveIncome.map(entries.amount)).toEqual([incomeTaxes]);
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

    await postTaxes();
    const first = await read();
    expect(first.consumptionTax).toBeGreaterThan(0);

    const firstPurchase = await purchase();
    await postTaxes();
    const second = await read();
    expect(second.consumptionTax).toBe(0);
    expect(second.incomeTaxes).toBeLessThan(first.incomeTaxes);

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

    await purchase();
    await postTaxes();
    const fourth = await read();
    expect(fourth).toMatchObject({
      consumptionTax: 0,
      incomeTaxes: second.incomeTaxes,
    });
    const before = fourth.entries.of("income_taxes").length;
    await postTaxes();
    expect((await taxEntries(fixture, admin)).of("income_taxes").length).toBe(
      before,
    );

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
    const lossLines = november.entries
      .filter((entry) => ledgerEntryStatus(entry) === "live")
      .flatMap((entry) => entry.lines)
      .filter((line) => line.accountCode === "miscellaneous_loss");
    expect(lossLines).toMatchObject([{ side: "debit", amount: 30_000 }]);
    expect(row(november, "cash_over_short")?.closing ?? 0).toBe(0);
    const closed = await read();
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
      dueDate: "2026-03-31",
    });
    expect(total(consumption, ["consumption_total"])).toBeGreaterThan(0);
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
