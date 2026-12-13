// The random-command journey of the ledger engine (Plan 113, proof 8): a
// company with two business years takes about 10,000 commands in a random
// order: posts, reversals, corrections, exact repeats, repeats of a key with
// another body, month closes and year closes, also into closed months. A
// model in the journey says what each command must answer. The journey
// checks that:
// - each entry balances, and each reversal is the exact opposite of its entry;
// - a closed month has no change: its trial balance stays as at its close;
// - a refusal writes nothing, also a correction whose new date is closed;
// - an exact repeat answers the first entry and writes nothing;
// - the statements of a year equal the model when the year closes.
//
// LEDGER_RANDOM_SEED and LEDGER_RANDOM_COMMANDS change the run; the artifact
// output/plan-113/ledger-random-commands.json names both, so a failure
// repeats with the same values.
import {
  LedgerClient,
  ledgerAppInstallationToken,
} from "@kiji-kinetics/ledger-client";
import type {
  LedgerAccount,
  LedgerActor,
  LedgerEntry,
  LedgerLine,
  LedgerLineInput,
  LedgerTrialBalance,
} from "@kiji-kinetics/ledger-contracts";
import { afterAll, beforeAll, expect, test } from "vitest";

import {
  startLedgerTestWorker,
  writeLedgerArtifact,
  type LedgerTestWorker,
} from "./ledger-test-worker.ts";

const BASE = "https://ledger.test";
const OWNER: LedgerActor = { kind: "person", id: "person_owner" };
const BOOKS = "books_random_commands";
const SEED = Number(process.env.LEDGER_RANDOM_SEED ?? 113);
const COMMANDS = Number(process.env.LEDGER_RANDOM_COMMANDS ?? 10_000);
/** Two business years from April 2026. */
const MONTHS = Array.from({ length: 24 }, (_, index) => {
  const month = 3 + index;
  return `${2026 + Math.floor(month / 12)}-${String((month % 12) + 1).padStart(2, "0")}`;
});
const YEARS = ["2026-04", "2027-04"] as const;
/** Today of the books: each month of the two years has ended. */
const TODAY = "2028-06-10";
const ACCOUNTS = [
  "cash",
  "ordinary_deposits",
  "accounts_receivable",
  "prepaid_expenses",
  "accounts_payable",
  "accrued_expenses",
  "loans_payable",
  "officer_loans",
  "sales",
  "miscellaneous_income",
  "purchases",
  "rent",
  "utilities",
  "supplies",
] as const;

let worker: LedgerTestWorker;

beforeAll(async () => {
  worker = await startLedgerTestWorker();
}, 120_000);

afterAll(async () => {
  await worker?.dispose();
});

/** mulberry32: a small generator that repeats for one seed. */
function generator(seed: number) {
  let state = seed >>> 0;
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4_294_967_296;
  };
  const below = (limit: number) => Math.floor(next() * limit);
  return {
    next,
    below,
    pick: <T>(items: readonly T[]): T => items[below(items.length)]!,
  };
}

type Status = "live" | "reversal" | "reversed" | "replaced";
type ModelEntry = {
  entry: LedgerEntry;
  status: Status;
};
/** A command that the engine took, with the id of the entry it answered. */
type Taken =
  | { kind: "post"; body: Parameters<LedgerClient["post"]>[1]; answer: string }
  | {
      kind: "reverse";
      target: string;
      body: Parameters<LedgerClient["reverse"]>[2];
      answer: string;
    }
  | {
      kind: "correct";
      target: string;
      body: Parameters<LedgerClient["correct"]>[2];
      answer: string;
    };

function sums(lines: readonly Pick<LedgerLine, "side" | "amount">[]) {
  let debit = 0;
  let credit = 0;
  for (const line of lines)
    if (line.side === "debit") debit += line.amount;
    else credit += line.amount;
  return { debit, credit };
}

function opposite(lines: readonly LedgerLine[]) {
  return lines.map((line) => ({
    accountCode: line.accountCode,
    subAccountCode: line.subAccountCode,
    side: line.side === "debit" ? "credit" : "debit",
    amount: line.amount,
    taxCategory: line.taxCategory,
    taxAmount: line.taxAmount,
  }));
}

function shape(lines: readonly LedgerLine[]) {
  return lines.map(
    ({
      accountCode,
      subAccountCode,
      side,
      amount,
      taxCategory,
      taxAmount,
    }) => ({
      accountCode,
      subAccountCode,
      side,
      amount,
      taxCategory,
      taxAmount,
    }),
  );
}

test("a company takes thousands of random commands, and the books stay balanced, closed months stay fixed and repeats write nothing", async () => {
  const operator = new LedgerClient({
    fetcher: worker,
    baseUrl: BASE,
    token: worker.operatorToken,
  });
  await operator.provision(BOOKS, {
    appId: "pantry",
    externalReference: "shop-random",
  });
  const app = new LedgerClient({
    fetcher: worker,
    baseUrl: BASE,
    token: await ledgerAppInstallationToken(worker.operatorToken, {
      appId: "pantry",
      booksId: BOOKS,
      externalReference: "shop-random",
    }),
  });
  await worker.setClock(BOOKS, `${TODAY}T01:00:00.000Z`);
  const setUp = await app.setUp(BOOKS, {
    form: "company",
    businessYearStartMonth: 4,
    firstMonth: MONTHS[0]!,
    currency: "JPY",
    taxMethod: "exempt",
    pack: "jp",
    opening: {
      memo: "開始残高",
      lines: [
        { accountCode: "ordinary_deposits", side: "debit", amount: 3_000_000 },
        { accountCode: "capital_stock", side: "credit", amount: 3_000_000 },
      ],
    },
    actor: OWNER,
  });
  expect(setUp.ok ? "set_up" : setUp.code).toBe("set_up");

  // The model: each entry with its status, and the chart for the kinds.
  const first = await app.exportBooks(BOOKS);
  if (!first.ok) throw new Error(first.code);
  const kinds = new Map<string, LedgerAccount["kind"]>(
    (first.value.head?.accounts ?? []).map((each) => [each.code, each.kind]),
  );
  for (const code of ACCOUNTS) expect(kinds.has(code)).toBe(true);
  const model = new Map<string, ModelEntry>();
  for (const each of first.value.entries) {
    const read = await app.readEntry(BOOKS, each.entryId);
    if (!read.ok) throw new Error(read.code);
    model.set(each.entryId, { entry: read.value, status: "live" });
  }
  const taken: Taken[] = [];
  let closedMonths = 0;
  let closedYears = 0;
  const snapshots = new Map<string, LedgerTrialBalance>();
  const isClosed = (period: string) =>
    MONTHS.indexOf(period) >= 0 && MONTHS.indexOf(period) < closedMonths;
  const counts: Record<string, number> = {};
  const count = (name: string) => {
    counts[name] = (counts[name] ?? 0) + 1;
  };

  const random = generator(SEED);
  const randomLines = (): LedgerLineInput[] => {
    const total = 2 + random.below(1_999_998);
    const split = (side: "debit" | "credit", parts: number) => {
      if (parts === 1)
        return [{ accountCode: random.pick(ACCOUNTS), side, amount: total }];
      const cut = 1 + random.below(total - 1);
      return [
        { accountCode: random.pick(ACCOUNTS), side, amount: cut },
        { accountCode: random.pick(ACCOUNTS), side, amount: total - cut },
      ];
    };
    return [
      ...split("debit", 1 + random.below(2)),
      ...split("credit", 1 + random.below(2)),
    ];
  };
  const randomDate = () => {
    const month = random.pick(MONTHS);
    return `${month}-${String(1 + random.below(28)).padStart(2, "0")}`;
  };
  /** The period of a reversal: the entry's own, or today when it is closed. */
  const reversalPeriod = (entry: LedgerEntry) =>
    isClosed(entry.period) ? TODAY.slice(0, 7) : entry.period;

  const expectBalanced = (entry: Pick<LedgerEntry, "lines">) => {
    const { debit, credit } = sums(entry.lines);
    expect(debit).toBe(credit);
    expect(debit).toBeGreaterThan(0);
  };
  const expectReversal = (reversal: LedgerEntry, of: LedgerEntry) => {
    expect(reversal.reversesEntryId).toBe(of.entryId);
    expect(reversal.period).toBe(reversalPeriod(of));
    expect(shape(reversal.lines)).toEqual(opposite(of.lines));
  };
  const readEntry = async (entryId: string) => {
    const read = await app.readEntry(BOOKS, entryId);
    if (!read.ok) throw new Error(read.code);
    return read.value;
  };
  /** The month totals of the model for one month. */
  const monthTotals = (month: string) => {
    const totals = new Map<string, { debit: number; credit: number }>();
    for (const { entry } of model.values()) {
      if (entry.period !== month) continue;
      for (const line of entry.lines) {
        const total = totals.get(line.accountCode) ?? { debit: 0, credit: 0 };
        total[line.side] += line.amount;
        totals.set(line.accountCode, total);
      }
    }
    return totals;
  };
  const yearFigures = (year: (typeof YEARS)[number]) => {
    const months = MONTHS.slice(
      YEARS.indexOf(year) * 12,
      YEARS.indexOf(year) * 12 + 12,
    );
    let netIncome = 0;
    let totalAssets = 0;
    for (const { entry } of model.values())
      for (const line of entry.lines) {
        const signed = line.side === "debit" ? line.amount : -line.amount;
        const kind = kinds.get(line.accountCode);
        if (entry.period <= months.at(-1)! && kind === "asset")
          totalAssets += signed;
        if (
          months.includes(entry.period) &&
          (kind === "revenue" || kind === "expense")
        )
          netIncome -= signed;
      }
    return { netIncome, totalAssets };
  };

  /** Each closed month as at its close; each other month as the model says. */
  const checkpoint = async () => {
    for (const month of [...MONTHS, TODAY.slice(0, 7)]) {
      const balance = await app.trialBalance(BOOKS, month);
      if (!balance.ok) throw new Error(balance.code);
      expect(balance.value.debitTotal).toBe(balance.value.creditTotal);
      const snapshot = snapshots.get(month);
      if (snapshot !== undefined) {
        expect(balance.value).toEqual(snapshot);
        continue;
      }
      const totals = monthTotals(month);
      const moved = balance.value.rows.filter(
        (row) => row.debit !== 0 || row.credit !== 0,
      );
      expect(
        Object.fromEntries(
          moved.map((row) => [
            row.accountCode,
            { debit: row.debit, credit: row.credit },
          ]),
        ),
      ).toEqual(Object.fromEntries(totals));
    }
    const periods = await app.listPeriods(BOOKS);
    if (!periods.ok) throw new Error(periods.code);
    expect(
      periods.value.periods.reduce((sum, each) => sum + each.entryCount, 0),
    ).toBe(model.size);
  };

  const post = async (index: number) => {
    const body = {
      bookDate: randomDate(),
      source: { kind: "manual", id: `random-${index}` },
      memo: `取引 ${index}`,
      actor: OWNER,
      lines: randomLines(),
    };
    const answer = await app.post(BOOKS, body);
    if (isClosed(body.bookDate.slice(0, 7))) {
      expect(answer.ok ? "posted" : answer.code).toBe("period_closed");
      count("post refused: closed month");
      return;
    }
    if (!answer.ok) throw new Error(`post ${index}: ${answer.code}`);
    expectBalanced(answer.value);
    model.set(answer.value.entryId, { entry: answer.value, status: "live" });
    taken.push({ kind: "post", body, answer: answer.value.entryId });
    count("post");
  };

  const refusalOf = (status: Status) =>
    status === "reversal" ? "entry_is_reversal" : "entry_already_reversed";

  const reverse = async (index: number) => {
    const target = random.pick([...model.values()]);
    const body = { requestKey: `reverse-${index}`, actor: OWNER };
    const answer = await app.reverse(BOOKS, target.entry.entryId, body);
    if (target.status !== "live") {
      expect(answer.ok ? "reversed" : answer.code).toBe(
        refusalOf(target.status),
      );
      count(`reverse refused: ${target.status}`);
      return;
    }
    if (!answer.ok) throw new Error(`reverse ${index}: ${answer.code}`);
    expectBalanced(answer.value);
    expectReversal(answer.value, target.entry);
    target.status = "reversed";
    model.set(answer.value.entryId, {
      entry: answer.value,
      status: "reversal",
    });
    taken.push({
      kind: "reverse",
      target: target.entry.entryId,
      body,
      answer: answer.value.entryId,
    });
    count("reverse");
  };

  const correct = async (index: number) => {
    const target = random.pick([...model.values()]);
    const body = {
      requestKey: `correct-${index}`,
      reason: "訂正",
      bookDate: randomDate(),
      memo: `訂正 ${index}`,
      lines: randomLines(),
      actor: OWNER,
    };
    const answer = await app.correct(BOOKS, target.entry.entryId, body);
    if (target.status !== "live") {
      expect(answer.ok ? "corrected" : answer.code).toBe(
        refusalOf(target.status),
      );
      count(`correct refused: ${target.status}`);
      return;
    }
    if (isClosed(body.bookDate.slice(0, 7))) {
      // The reversal and the replacement are one transaction: nothing stays.
      expect(answer.ok ? "corrected" : answer.code).toBe("period_closed");
      const after = await readEntry(target.entry.entryId);
      expect(after.reversedByEntryId).toBeNull();
      count("correct refused: closed month");
      return;
    }
    if (!answer.ok) throw new Error(`correct ${index}: ${answer.code}`);
    expectBalanced(answer.value);
    expect(answer.value.replacesEntryId).toBe(target.entry.entryId);
    expect(answer.value.source).toEqual(target.entry.source);
    const corrected = await readEntry(target.entry.entryId);
    const reversal = await readEntry(corrected.reversedByEntryId!);
    expectBalanced(reversal);
    expectReversal(reversal, target.entry);
    target.status = "replaced";
    model.set(reversal.entryId, { entry: reversal, status: "reversal" });
    model.set(answer.value.entryId, { entry: answer.value, status: "live" });
    taken.push({
      kind: "correct",
      target: target.entry.entryId,
      body,
      answer: answer.value.entryId,
    });
    count("correct");
  };

  /** The same command again: the first answer, and no new entry. */
  const repeat = async () => {
    const command = random.pick(taken);
    const answer =
      command.kind === "post"
        ? await app.post(BOOKS, command.body)
        : command.kind === "reverse"
          ? await app.reverse(BOOKS, command.target, command.body)
          : await app.correct(BOOKS, command.target, command.body);
    expect(answer.ok ? answer.value.entryId : answer.code).toBe(command.answer);
    count(`repeat: ${command.kind}`);
  };

  /** The key of a command with another body: refused, and nothing written. */
  const conflict = async () => {
    const command = random.pick(taken);
    const answer =
      command.kind === "post"
        ? await app.post(BOOKS, { ...command.body, memo: "別の取引" })
        : command.kind === "reverse"
          ? await app.reverse(BOOKS, command.target, {
              ...command.body,
              memo: "別の取消",
            })
          : await app.correct(BOOKS, command.target, {
              ...command.body,
              memo: "別の訂正",
            });
    expect(answer.ok ? "taken" : answer.code).toBe(
      command.kind === "post" ? "source_conflict" : "entry_already_reversed",
    );
    count(`conflict: ${command.kind}`);
  };

  const closeNextMonth = async () => {
    const month = MONTHS[closedMonths];
    if (month === undefined) return;
    const closed = await app.closePeriod(BOOKS, month, { actor: OWNER });
    if (!closed.ok) throw new Error(`close ${month}: ${closed.code}`);
    closedMonths += 1;
    const balance = await app.trialBalance(BOOKS, month);
    if (!balance.ok) throw new Error(balance.code);
    snapshots.set(month, balance.value);
    count("month close");
  };

  /** A month after the next one, or a closed one again. */
  const closeOutOfTurn = async () => {
    if (closedMonths > 0 && random.next() < 0.5) {
      const again = await app.closePeriod(
        BOOKS,
        MONTHS[random.below(closedMonths)]!,
        {
          actor: OWNER,
        },
      );
      expect(again.ok).toBe(true);
      count("month close repeated");
      return;
    }
    const later = MONTHS[closedMonths + 1 + random.below(3)];
    if (later === undefined) return;
    const refused = await app.closePeriod(BOOKS, later, { actor: OWNER });
    expect(refused.ok ? "closed" : refused.code).toBe("period_not_open");
    count("month close refused: out of turn");
  };

  const closeYear = async () => {
    const year = YEARS[Math.min(closedYears, YEARS.length - 1)]!;
    const figures = yearFigures(year);
    const proof = {
      ...figures,
      checks: [{ code: "random_journey", state: "ok" as const, detail: "" }],
    };
    const answer = await app.closeYear(BOOKS, year, { actor: OWNER, proof });
    if (closedYears >= YEARS.length) {
      expect(answer.ok && answer.value.state).toBe("closed");
      count("year close repeated");
      return;
    }
    if (closedMonths < (closedYears + 1) * 12) {
      expect(answer.ok ? "closed" : answer.code).toBe("year_months_open");
      count("year close refused: months open");
      return;
    }
    const statements = await app.readStatements(BOOKS, year);
    if (!statements.ok) throw new Error(statements.code);
    expect({
      netIncome: statements.value.netIncome,
      totalAssets: statements.value.totalAssets,
    }).toEqual(figures);
    expect(answer.ok && answer.value.state).toBe("closed");
    closedYears += 1;
    count("year close");
  };

  const started = Date.now();
  for (let index = 0; index < COMMANDS; index += 1) {
    const roll = random.next();
    if (roll < 1 / 500) await closeNextMonth();
    else if (roll < 0.008) await closeOutOfTurn();
    else if (roll < 0.012) await closeYear();
    else if (roll < 0.5 || taken.length === 0) await post(index);
    else if (roll < 0.62) await reverse(index);
    else if (roll < 0.74) await correct(index);
    else if (roll < 0.92) await repeat();
    else await conflict();
    if ((index + 1) % 500 === 0) await checkpoint();
  }
  // The rest of the months and both years close at the end.
  while (closedMonths < MONTHS.length) await closeNextMonth();
  while (closedYears < YEARS.length) await closeYear();
  await closeYear();
  await checkpoint();

  // The export: each entry once, balanced, and each reversal opposite.
  const exported: Pick<LedgerEntry, "entryId" | "reversesEntryId" | "lines">[] =
    [];
  let cursor: string | undefined;
  do {
    const page = await app.exportBooks(BOOKS, cursor);
    if (!page.ok) throw new Error(page.code);
    exported.push(...page.value.entries);
    cursor = page.value.nextCursor ?? undefined;
  } while (cursor !== undefined);
  expect(exported.map((each) => each.entryId).sort()).toEqual(
    [...model.keys()].sort(),
  );
  for (const each of exported) {
    expectBalanced(each);
    expect(shape(each.lines)).toEqual(
      shape(model.get(each.entryId)!.entry.lines),
    );
    if (each.reversesEntryId !== null)
      expect(shape(each.lines)).toEqual(
        opposite(model.get(each.reversesEntryId)!.entry.lines),
      );
  }

  writeLedgerArtifact("plan-113/ledger-random-commands.json", {
    seed: SEED,
    commands: COMMANDS,
    seconds: Math.round((Date.now() - started) / 1000),
    entries: model.size,
    outcomes: Object.fromEntries(Object.entries(counts).sort()),
    years: YEARS.map((year) => ({ year, ...yearFigures(year) })),
  });
}, 1_800_000);
