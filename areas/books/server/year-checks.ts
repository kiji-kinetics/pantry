// The checks of the year end (Plan 113). A check reads the books and the
// rule table and gives items; a check that finds nothing gives none. The
// first three are steps that the close needs. Each other check is a rule
// of the books or of the tax law, with the row of the rule table that it
// reads: no rate and no limit is a number in this file.
import type { LedgerClient } from "@kiji-kinetics/ledger-client";
import type {
  LedgerDepreciationRead,
  LedgerYearRead,
} from "@kiji-kinetics/ledger-contracts";
import type { BooksYearCheckItem } from "@kiji-kinetics/area-books-contract/ui/year-end";

import { failure, type BooksResult } from "./ledger-scope";
import type { SetUpState } from "./receipts";

/**
 * The accounts that hold no balance at a year end: money that left or came
 * with no account yet (仮払金), and the cash difference that each month
 * close empties (現金過不足).
 */
const ZERO_ACCOUNTS = ["suspense_payments", "cash_over_short"] as const;

type CheckFacts = Readonly<{
  ledger: LedgerClient;
  booksId: string;
  state: SetUpState;
  year: LedgerYearRead;
  writeOff: LedgerDepreciationRead;
}>;

function item(
  check: BooksYearCheckItem["check"],
  key: string,
  more: Partial<Omit<BooksYearCheckItem, "check" | "key">> = {},
): BooksYearCheckItem {
  return {
    check,
    key,
    blocking: false,
    accountCode: null,
    amount: null,
    limit: null,
    incomeEffect: null,
    entryIds: [],
    ruleKey: null,
    ...more,
  };
}

/** The steps that the close needs: the months, the drafts and the write-off. */
function stepItems(facts: CheckFacts): BooksYearCheckItem[] {
  const { year, writeOff } = facts;
  return [
    ...year.openMonths.map((month) =>
      item("months_open", month, { blocking: true }),
    ),
    ...(year.waitingDrafts > 0
      ? [
          item("drafts_waiting", year.year, {
            blocking: true,
            amount: year.waitingDrafts,
          }),
        ]
      : []),
    // An asset with a limit and no entry of the year. The shop may post
    // less than the limit, so the person can accept the item.
    ...writeOff.rows
      .filter((row) => row.limit > 0 && row.posted === null)
      .map((row) =>
        item("write_off_unposted", row.assetId, { limit: row.limit }),
      ),
  ];
}

/** An account that must be zero at the year end is not zero. */
async function zeroAccountItems(
  facts: CheckFacts,
): Promise<BooksResult<BooksYearCheckItem[]>> {
  const balance = await facts.ledger.trialBalance(
    facts.booksId,
    facts.year.lastMonth,
  );
  if (!balance.ok) return { ok: false, error: failure(balance) };
  return {
    ok: true,
    value: balance.value.rows
      .filter(
        (row) =>
          ZERO_ACCOUNTS.some((code) => code === row.accountCode) &&
          row.closing !== 0,
      )
      .map((row) =>
        item("zero_accounts", row.accountCode, {
          blocking: true,
          accountCode: row.accountCode,
          amount: row.closing,
        }),
      ),
  };
}

/** Each item of each check of a business year, in the order of the checks. */
export async function yearCheckItems(
  facts: CheckFacts,
): Promise<BooksResult<BooksYearCheckItem[]>> {
  const zero = await zeroAccountItems(facts);
  if (!zero.ok) return zero;
  return { ok: true, value: [...stepItems(facts), ...zero.value] };
}
