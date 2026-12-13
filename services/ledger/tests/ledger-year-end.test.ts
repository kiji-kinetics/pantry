// The year end of the ledger engine (Plan 113 phase 2, proofs 1 and 4 at the
// engine): a company with a short first year, one asset for each write-off
// method, the write-off of each year, the statements, the year close and a
// retirement. It runs the built Worker and talks HTTP through the client.
//
// The expected numbers follow the law as read on 13 December 2026:
// - 法人税法施行令 第48条の2 (the methods), 第59条 (the months of use of the
//   first year), 第61条 (1 yen stays), 第133条の2 (36 equal months).
// - 耐用年数省令 第5条 and 耐用年数通達 5-1-1: a year under 12 months takes
//   the rate times its months over 12, rounded up at the third decimal.
// - The declining balance of ten years is the worked example of the tax
//   agency (タックスアンサー No.2106, https://www.nta.go.jp/taxes/shiraberu/
//   taxanswer/shotoku/2106.htm): cost 1,000,000, rate 0.200, revised rate
//   0.250, guarantee rate 0.06552.
//
// The artifact is output/plan-113/ledger-year-end.json.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import {
  LedgerClient,
  ledgerAppInstallationToken,
} from "@kiji-kinetics/ledger-client";
import type {
  AddLedgerFixedAsset,
  LedgerActor,
  LedgerLineInput,
  LedgerStatements,
} from "@kiji-kinetics/ledger-contracts";
import { afterAll, beforeAll, expect, test } from "vitest";

import {
  startLedgerTestWorker,
  type LedgerTestWorker,
} from "./ledger-test-worker.ts";

const BASE = "https://ledger.test";
const OWNER: LedgerActor = { kind: "person", id: "person_owner" };
const BOOKS = "books_year_end";

let worker: LedgerTestWorker;

beforeAll(async () => {
  worker = await startLedgerTestWorker();
}, 120_000);

afterAll(async () => {
  await worker?.dispose();
});

async function testClock(booksId: string, at: string) {
  const response = await worker.fetch(
    new Request(`${BASE}/__test/books/${booksId}/clock`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${worker.operatorToken}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ at }),
    }),
  );
  expect(response.status).toBe(200);
}

const line = (
  accountCode: string,
  side: "debit" | "credit",
  amount: number,
): LedgerLineInput => ({ accountCode, side, amount });

function amountOf(lines: LedgerStatements["balanceSheet"], code: string) {
  return lines.find((each) => each.code === code)?.amount;
}

test("a company writes off its assets by each method, reads its statements, closes its first year and retires an oven", async () => {
  const operator = new LedgerClient({
    fetcher: worker,
    baseUrl: BASE,
    token: worker.operatorToken,
  });
  await operator.provision(BOOKS, {
    appId: "pantry",
    externalReference: "shop-year-end",
  });
  const app = new LedgerClient({
    fetcher: worker,
    baseUrl: BASE,
    token: await ledgerAppInstallationToken(worker.operatorToken, {
      appId: "pantry",
      booksId: BOOKS,
      externalReference: "shop-year-end",
    }),
  });
  // 10:00 on 10 April 2027 in Tokyo. The company began in August 2026 with
  // a business year from April: its first year has 8 months.
  await testClock(BOOKS, "2027-04-10T01:00:00.000Z");
  const setUp = await app.setUp(BOOKS, {
    form: "company",
    businessYearStartMonth: 4,
    firstMonth: "2026-08",
    currency: "JPY",
    taxMethod: "exempt",
    pack: "jp",
    opening: {
      memo: "開始残高",
      lines: [
        line("ordinary_deposits", "debit", 5_000_000),
        line("capital_stock", "credit", 5_000_000),
      ],
    },
    actor: OWNER,
  });
  expect(setUp.ok ? "set_up" : setUp.code).toBe("set_up");

  let entryNumber = 0;
  const post = async (
    bookDate: string,
    memo: string,
    lines: LedgerLineInput[],
  ) => {
    entryNumber += 1;
    const entry = await app.post(BOOKS, {
      bookDate,
      source: { kind: "manual", id: `year-end-${entryNumber}` },
      memo,
      actor: OWNER,
      lines,
    });
    if (!entry.ok) throw new Error(`${memo}: ${entry.code}`);
    return entry.value;
  };
  const bank = (amount: number) => line("ordinary_deposits", "credit", amount);
  const fitOut = await post("2026-08-01", "内装工事", [
    line("facilities", "debit", 3_000_000),
    bank(3_000_000),
  ]);
  await post("2026-09-15", "オーブン", [
    line("machinery", "debit", 1_200_000),
    bank(1_200_000),
  ]);
  await post("2026-10-01", "パソコン", [
    line("tools_and_fixtures", "debit", 350_000),
    bank(350_000),
  ]);
  await post("2027-02-10", "冷蔵ショーケース", [
    line("lump_sum_assets", "debit", 150_000),
    bank(150_000),
  ]);
  await post("2026-08-01", "設立費用", [
    line("founding_costs", "debit", 240_000),
    line("officer_loans", "credit", 240_000),
  ]);
  await post("2027-03-31", "売上", [
    line("ordinary_deposits", "debit", 2_400_000),
    line("sales", "credit", 2_400_000),
  ]);
  await post("2027-03-31", "仕入", [
    line("purchases", "debit", 900_000),
    bank(900_000),
  ]);
  await post("2027-03-31", "家賃", [
    line("rent", "debit", 800_000),
    bank(800_000),
  ]);

  const accumulated = { accountCode: "accumulated_depreciation" };
  const expense = { accountCode: "depreciation" };
  const asset = (
    key: string,
    name: string,
    more: Pick<AddLedgerFixedAsset, "acquiredOn" | "terms" | "asset"> &
      Partial<AddLedgerFixedAsset>,
  ): AddLedgerFixedAsset => ({
    requestKey: `asset:${key}`,
    name,
    expense,
    credit: accumulated,
    actor: OWNER,
    ...more,
  });
  const fitOutInput = asset("fit-out", "内装工事", {
    classCode: "building_fixtures.shop",
    ruleCode: "ordinary",
    acquiredOn: "2026-08-01",
    lifeYears: 15,
    terms: {
      method: "straight_line",
      cost: 3_000_000,
      inUseOn: "2026-08-01",
      ratePerMille: 67,
      residual: 1,
      shortYearRateDecimals: 3,
    },
    asset: { accountCode: "facilities" },
    sourceEntryId: fitOut.entryId,
  });
  const inputs = [
    fitOutInput,
    asset("oven", "オーブン", {
      acquiredOn: "2026-09-10",
      lifeYears: 10,
      terms: {
        method: "declining_balance",
        cost: 1_200_000,
        inUseOn: "2026-09-15",
        ratePerMille: 200,
        revisedRatePerMille: 250,
        guaranteePer100k: 6552,
        residual: 1,
        shortYearRateDecimals: 3,
      },
      asset: { accountCode: "machinery" },
    }),
    // The small-asset rule: the whole cost in the year of use.
    asset("computer", "パソコン", {
      ruleCode: "small_asset",
      acquiredOn: "2026-10-01",
      terms: { method: "immediate", cost: 350_000, inUseOn: "2026-10-01" },
      asset: { accountCode: "tools_and_fixtures" },
      credit: { accountCode: "tools_and_fixtures" },
    }),
    // Three equal years, whatever the day of use.
    asset("showcase", "冷蔵ショーケース", {
      ruleCode: "lump_sum",
      acquiredOn: "2027-02-10",
      terms: {
        method: "equal_months",
        cost: 150_000,
        inUseOn: "2027-02-10",
        months: 36,
      },
      asset: { accountCode: "lump_sum_assets" },
      credit: { accountCode: "lump_sum_assets" },
    }),
    // A deferred asset: any amount in any year.
    asset("founding", "創立費", {
      acquiredOn: "2026-08-01",
      terms: { method: "immediate", cost: 240_000, inUseOn: "2026-08-01" },
      asset: { accountCode: "founding_costs" },
      credit: { accountCode: "founding_costs" },
    }),
  ];
  const ids: Record<string, string> = {};
  for (const input of inputs) {
    const added = await app.addFixedAsset(BOOKS, input);
    if (!added.ok) throw new Error(`${input.name}: ${added.code}`);
    ids[input.requestKey.slice(6)] = added.value.assetId;
  }
  // A repeat answers the first asset; a different asset under the key and
  // terms that do not fit the method are refused.
  const again = await app.addFixedAsset(BOOKS, fitOutInput);
  expect(again.ok && again.value.assetId).toBe(ids["fit-out"]);
  const conflict = await app.addFixedAsset(BOOKS, {
    ...fitOutInput,
    name: "内装工事 2",
  });
  expect(conflict.ok ? "added" : conflict.code).toBe(
    "fixed_asset_key_conflict",
  );
  const noRate = await app.addFixedAsset(
    BOOKS,
    asset("no-rate", "Mixer", {
      acquiredOn: "2026-08-01",
      terms: { method: "straight_line", cost: 500_000, inUseOn: "2026-08-01" },
      asset: { accountCode: "machinery" },
    }),
  );
  expect(noRate.ok ? "added" : noRate.code).toBe("fixed_asset_invalid");
  const noAccount = await app.addFixedAsset(
    BOOKS,
    asset("no-account", "Mixer", {
      acquiredOn: "2026-08-01",
      terms: { method: "immediate", cost: 500_000, inUseOn: "2026-08-01" },
      asset: { accountCode: "no_such_account" },
    }),
  );
  expect(noAccount.ok ? "added" : noAccount.code).toBe("account_unknown");

  // The first year: August 2026 to March 2027.
  const years = await app.listYears(BOOKS);
  expect(years.ok && years.value.years.map((each) => each.year)).toEqual([
    "2027-04",
    "2026-04",
  ]);
  const firstYear = years.ok ? years.value.years[1]! : undefined;
  expect(firstYear).toMatchObject({
    firstMonth: "2026-08",
    lastMonth: "2027-03",
    months: 8,
    state: "open",
    ended: true,
  });
  const plan = await app.readDepreciation(BOOKS, "2026-04");
  if (!plan.ok) throw new Error(plan.code);
  const limitOf = (rows: typeof plan.value.rows, key: string) =>
    rows.find((each) => each.assetId === ids[key])?.limit;
  // The fit-out: 0.067 × 8 / 12 = 0.0447, rounded up to 0.045.
  expect(limitOf(plan.value.rows, "fit-out")).toBe(135_000);
  // The oven: 0.200 × 8 / 12 rounded up to 0.134 gives 160,800 for the
  // year, and 7 of its 8 months (September to March) give 140,700.
  expect(limitOf(plan.value.rows, "oven")).toBe(140_700);
  expect(
    plan.value.rows.find((each) => each.assetId === ids.oven),
  ).toMatchObject({
    yearMonths: 8,
    useMonths: 7,
    rateNumerator: 134,
    rateDenominator: 1000,
    adjustedAmount: 240_000,
    guaranteeAmount: 78_624,
    revisedBase: null,
  });
  expect(limitOf(plan.value.rows, "computer")).toBe(350_000);
  // 150,000 × 8 / 36.
  expect(limitOf(plan.value.rows, "showcase")).toBe(33_333);
  expect(limitOf(plan.value.rows, "founding")).toBe(240_000);

  // An amount above the limit is refused, and nothing posts.
  const over = await app.postDepreciation(BOOKS, "2026-04", {
    actor: OWNER,
    amounts: [{ assetId: ids.founding!, amount: 240_001 }],
  });
  expect(over.ok ? "posted" : over.code).toBe("depreciation_over_limit");
  // The company takes 100,000 of the founding costs in its loss year.
  const posted = await app.postDepreciation(BOOKS, "2026-04", {
    actor: OWNER,
    amounts: [{ assetId: ids.founding!, amount: 100_000 }],
  });
  if (!posted.ok) throw new Error(posted.code);
  expect(posted.value.posted).toBe(5);
  expect(
    posted.value.entries.every((each) => each.entry.bookDate === "2027-03-31"),
  ).toBe(true);
  const repeat = await app.postDepreciation(BOOKS, "2026-04", { actor: OWNER });
  expect(repeat.ok && repeat.value.posted).toBe(0);
  expect(repeat.ok && repeat.value.entries.length).toBe(5);

  const statements = await app.readStatements(BOOKS, "2026-04");
  if (!statements.ok) throw new Error(statements.code);
  const { balanceSheet, incomeStatement } = statements.value;
  // Sales 2,400,000, purchases 900,000, rent 800,000 and a write-off of
  // 140,700 + 135,000 + 350,000 + 33,333 + 100,000.
  expect(amountOf(incomeStatement, "gross_profit")).toBe(1_500_000);
  expect(amountOf(incomeStatement, "selling_and_administrative")).toBe(
    1_559_033,
  );
  expect(statements.value.netIncome).toBe(-59_033);
  expect(amountOf(balanceSheet, "cash_and_deposits")).toBe(1_000_000);
  expect(amountOf(balanceSheet, "accumulated_depreciation")).toBe(-275_700);
  expect(amountOf(balanceSheet, "lump_sum_assets")).toBe(116_667);
  expect(amountOf(balanceSheet, "tools_and_fixtures")).toBe(0);
  expect(amountOf(balanceSheet, "founding_costs")).toBe(140_000);
  expect(statements.value.totalAssets).toBe(5_180_967);
  expect(amountOf(balanceSheet, "retained_earnings")).toBe(-59_033);
  expect(amountOf(balanceSheet, "total_liabilities_and_net_assets")).toBe(
    5_180_967,
  );
  expect(
    statements.value.equity.find(
      (each) => each.accountCode === "retained_earnings",
    ),
  ).toEqual({
    accountCode: "retained_earnings",
    opening: 0,
    change: 0,
    netIncome: -59_033,
    closing: -59_033,
  });

  // The year close: each guard refuses in its turn.
  const proof = {
    netIncome: -59_033,
    totalAssets: 5_180_967,
    checks: [{ code: "zero_accounts", state: "ok" as const, detail: "" }],
  };
  const monthsOpen = await app.closeYear(BOOKS, "2026-04", {
    actor: OWNER,
    proof,
  });
  expect(monthsOpen.ok ? "closed" : monthsOpen.code).toBe("year_months_open");
  const draft = await app.createDraft(BOOKS, {
    bookDate: "2027-03-20",
    source: { kind: "receipt", id: "year-end-receipt" },
    memo: "レシート",
    lines: [{ side: "debit" }, { side: "credit" }],
    actor: OWNER,
  });
  if (!draft.ok) throw new Error(draft.code);
  for (const month of [
    "2026-08",
    "2026-09",
    "2026-10",
    "2026-11",
    "2026-12",
    "2027-01",
    "2027-02",
    "2027-03",
  ]) {
    const closed = await app.closePeriod(BOOKS, month, { actor: OWNER });
    expect(closed.ok ? "closed" : closed.code).toBe("closed");
  }
  const draftWaits = await app.closeYear(BOOKS, "2026-04", {
    actor: OWNER,
    proof,
  });
  expect(draftWaits.ok ? "closed" : draftWaits.code).toBe(
    "year_drafts_waiting",
  );
  const dismissed = await app.dismissDraft(BOOKS, draft.value.draftId, {
    version: draft.value.version,
    reason: "Not for the shop",
    actor: OWNER,
  });
  expect(dismissed.ok).toBe(true);
  const checkOpen = await app.closeYear(BOOKS, "2026-04", {
    actor: OWNER,
    proof: {
      ...proof,
      checks: [{ code: "zero_accounts", state: "todo", detail: "仮払金" }],
    },
  });
  expect(checkOpen.ok ? "closed" : checkOpen.code).toBe("year_checks_open");
  const stale = await app.closeYear(BOOKS, "2026-04", {
    actor: OWNER,
    proof: { ...proof, netIncome: 0 },
  });
  expect(stale.ok ? "closed" : stale.code).toBe("close_proof_mismatch");
  const closedYear = await app.closeYear(BOOKS, "2026-04", {
    actor: OWNER,
    proof,
  });
  expect(closedYear.ok && closedYear.value).toMatchObject({
    year: "2026-04",
    state: "closed",
    closedBy: OWNER,
    proof,
    openMonths: [],
  });
  // A repeat answers the closed year, also with another proof.
  const closedAgain = await app.closeYear(BOOKS, "2026-04", {
    actor: OWNER,
    proof: { ...proof, netIncome: 1 },
  });
  expect(closedAgain.ok && closedAgain.value.closedAt).toBe(
    closedYear.ok ? closedYear.value.closedAt : "",
  );
  const afterClose = await app.postDepreciation(BOOKS, "2026-04", {
    actor: OWNER,
  });
  expect(afterClose.ok ? "posted" : afterClose.code).toBe("year_closed");

  // The second year has 12 months. A new oven of 1,000,000 goes into use on
  // its first day: the worked example of the tax agency.
  const exampleEntry = await post("2027-04-01", "デッキオーブン", [
    line("machinery", "debit", 1_000_000),
    bank(1_000_000),
  ]);
  const example = await app.addFixedAsset(
    BOOKS,
    asset("deck-oven", "デッキオーブン", {
      acquiredOn: "2027-04-01",
      lifeYears: 10,
      terms: {
        method: "declining_balance",
        cost: 1_000_000,
        inUseOn: "2027-04-01",
        ratePerMille: 200,
        revisedRatePerMille: 250,
        guaranteePer100k: 6552,
        residual: 1,
        shortYearRateDecimals: 3,
      },
      asset: { accountCode: "machinery" },
      sourceEntryId: exampleEntry.entryId,
    }),
  );
  if (!example.ok) throw new Error(example.code);
  ids["deck-oven"] = example.value.assetId;
  const notEnded = await app.postDepreciation(BOOKS, "2027-04", {
    actor: OWNER,
  });
  expect(notEnded.ok ? "posted" : notEnded.code).toBe("period_not_ended");

  await testClock(BOOKS, "2028-04-10T01:00:00.000Z");
  const secondYear = await app.postDepreciation(BOOKS, "2027-04", {
    actor: OWNER,
  });
  if (!secondYear.ok) throw new Error(secondYear.code);
  const amountIn = (
    entries: typeof secondYear.value.entries,
    key: string,
  ): number | undefined =>
    entries.find((each) => each.assetId === ids[key])?.entry.lines[0]?.amount;
  expect(amountIn(secondYear.value.entries, "fit-out")).toBe(201_000);
  // (1,200,000 - 140,700) × 0.200.
  expect(amountIn(secondYear.value.entries, "oven")).toBe(211_860);
  expect(amountIn(secondYear.value.entries, "showcase")).toBe(50_000);
  // The rest of the founding costs; the computer has nothing left.
  expect(amountIn(secondYear.value.entries, "founding")).toBe(140_000);
  expect(amountIn(secondYear.value.entries, "computer")).toBeUndefined();
  expect(amountIn(secondYear.value.entries, "deck-oven")).toBe(200_000);

  // The fit-out has a write-off in the second year, so it cannot leave the
  // books inside that year. The first oven leaves in June 2028, before the
  // write-off of the third year.
  const tooEarly = await app.retireFixedAsset(BOOKS, ids["fit-out"]!, {
    date: "2027-12-01",
    loss: { accountCode: "asset_retirement_loss" },
    actor: OWNER,
  });
  expect(tooEarly.ok ? "retired" : tooEarly.code).toBe(
    "fixed_asset_written_off",
  );
  await testClock(BOOKS, "2028-07-05T01:00:00.000Z");
  const retired = await app.retireFixedAsset(BOOKS, ids.oven!, {
    date: "2028-06-30",
    loss: { accountCode: "asset_retirement_loss" },
    memo: "オーブン 除却",
    actor: OWNER,
  });
  if (!retired.ok) throw new Error(retired.code);
  expect(retired.value).toMatchObject({
    state: "retired",
    retiredOn: "2028-06-30",
  });
  const retireEntry = await app.readEntry(
    BOOKS,
    retired.value.retireEntryId ?? "",
  );
  expect(
    retireEntry.ok &&
      retireEntry.value.lines.map((each) => [
        each.accountCode,
        each.side,
        each.amount,
      ]),
  ).toEqual([
    ["accumulated_depreciation", "debit", 352_560],
    ["asset_retirement_loss", "debit", 847_440],
    ["machinery", "credit", 1_200_000],
  ]);
  const retiredAgain = await app.retireFixedAsset(BOOKS, ids.oven!, {
    date: "2028-06-30",
    loss: { accountCode: "asset_retirement_loss" },
    actor: OWNER,
  });
  expect(retiredAgain.ok && retiredAgain.value.retireEntryId).toBe(
    retired.value.retireEntryId,
  );

  // The deck oven to its last year: the figures of the tax agency.
  const example10: number[] = [200_000];
  for (let year = 2028; year <= 2036; year += 1) {
    await testClock(BOOKS, `${year + 1}-04-10T01:00:00.000Z`);
    const each = await app.postDepreciation(BOOKS, `${year}-04`, {
      actor: OWNER,
    });
    if (!each.ok) throw new Error(`${year}: ${each.code}`);
    expect(amountIn(each.value.entries, "oven")).toBeUndefined();
    example10.push(amountIn(each.value.entries, "deck-oven") ?? 0);
  }
  expect(example10).toEqual([
    200_000, 160_000, 128_000, 102_400, 81_920, 65_536, 65_536, 65_536, 65_536,
    65_535,
  ]);
  const seventh = await app.readDepreciation(BOOKS, "2033-04");
  expect(
    seventh.ok &&
      seventh.value.rows.find((each) => each.assetId === ids["deck-oven"]),
  ).toMatchObject({
    openingBookValue: 262_144,
    adjustedAmount: 52_428,
    guaranteeAmount: 65_520,
    revisedBase: 262_144,
    rateNumerator: 250,
    limit: 65_536,
  });
  const last = await app.readDepreciation(BOOKS, "2037-04");
  expect(
    last.ok &&
      last.value.rows.find((each) => each.assetId === ids["deck-oven"]),
  ).toMatchObject({ openingBookValue: 1, limit: 0 });

  // The export carries the assets and the closed year.
  const exported = await app.exportBooks(BOOKS);
  expect(exported.ok && exported.value.head?.fixedAssets.length).toBe(6);
  expect(
    exported.ok && exported.value.head?.years.map((each) => each.year),
  ).toEqual(["2026-04"]);

  writeArtifact("plan-113/ledger-year-end.json", {
    firstYear: {
      plan: plan.value.rows,
      netIncome: statements.value.netIncome,
      totalAssets: statements.value.totalAssets,
      balanceSheet: balanceSheet.filter((each) => each.amount !== 0),
      incomeStatement: incomeStatement.filter((each) => each.amount !== 0),
      close: closedYear.ok ? closedYear.value : null,
    },
    secondYear: secondYear.value.entries.map((each) => ({
      assetId: each.assetId,
      amount: each.entry.lines[0]?.amount,
    })),
    retirement: retireEntry.ok ? retireEntry.value.lines : null,
    decliningBalanceOfTenYears: example10,
  });
}, 120_000);

function writeArtifact(path: string, value: unknown): void {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
  const target = join(root, "output", path);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, `${JSON.stringify(value, null, 2)}\n`);
}
