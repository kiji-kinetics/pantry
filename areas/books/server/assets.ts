// The fixed assets of the books (Plan 113 phase 2). An admin adds an asset
// from a purchase: an oven, the fit-out, a founding cost. Books reads the
// ways that the law lets its cost become an expense from the rule table
// (`contract/ui/assets.ts`), the largest write-off of the first year first,
// and gives the engine the terms of the way that the person chose. The
// engine keeps the asset (migration step 9) and posts the write-off of a
// business year one time, with the asset and the year as its source.
//   small_company      the asset account, the whole cost in the year of use
//   three_year         一括償却資産, in 36 equal months
//   declining_balance  the asset account against 減価償却累計額
//   straight_line      the asset account against 減価償却累計額
//   deferred           創立費 or 開業費, any amount in any year
// A purchase that the entry booked on another account moves to the asset
// account with one entry (source `books.asset`).
import {
  LEDGER_FIXED_ASSET_RETIRE_SOURCE,
  LEDGER_FIXED_ASSET_SOURCE,
  LEDGER_FIXED_ASSET_TRANSFER_SOURCE,
  ledgerEntryStatus,
  type LedgerFixedAsset,
} from "@kiji-kinetics/ledger-contracts";
import {
  BOOKS_ASSET_ACCOUNTS,
  BOOKS_ASSET_RULES,
  BOOKS_DEPRECIATION_ACCOUNT,
  BOOKS_RETIREMENT_LOSS_ACCOUNT,
  booksAssetOptions,
  booksAssetUseYear,
  booksSmallAssetLimit,
  type BooksAssetRequest,
  type BooksAssetRow,
  type BooksAssetRule,
  type BooksAssetsView,
  type BooksWriteOffResult,
} from "@kiji-kinetics/area-books-contract/ui/assets";

import {
  boundLedger,
  ensureAccounts,
  failure,
  fromLedger,
  personActor,
  type BooksFailure,
  type BooksResult,
  type BooksScope,
} from "./ledger-scope";
import { setUpState } from "./receipts";

/**
 * The source kind of the entry that moved a purchase to its asset account
 * before the engine moved it in the add of the asset
 * (LEDGER_FIXED_ASSET_TRANSFER_SOURCE); the books keep such entries.
 */
const ASSET_TRANSFER_SOURCE = "books.asset";

const RULE_INVALID: BooksFailure = {
  code: "books_asset_rule_invalid",
  status: 422,
};
/** Another request under the key of an asset that the books have. */
const KEY_CONFLICT: BooksFailure = {
  code: "fixed_asset_key_conflict",
  status: 409,
};

/** Whether the asset of a key is the one that this request asks for. */
function sameAsset(asset: LedgerFixedAsset, request: BooksAssetRequest) {
  return (
    asset.name === request.name &&
    asset.classCode === request.classCode &&
    asset.ruleCode === request.rule &&
    asset.acquiredOn === request.acquiredOn &&
    asset.terms.cost === request.cost &&
    asset.terms.inUseOn === request.inUseOn &&
    asset.sourceEntryId === (request.sourceEntryId ?? null)
  );
}

function ruleOf(asset: LedgerFixedAsset): BooksAssetRule | null {
  return BOOKS_ASSET_RULES.find((each) => each === asset.ruleCode) ?? null;
}

/** The cost of the assets of the small-company rule that went into use in a year. */
function smallAssetTotal(
  assets: readonly LedgerFixedAsset[],
  year: Readonly<{ firstMonth: string; lastMonth: string }>,
): number {
  return assets
    .filter((each) => {
      const month = each.terms.inUseOn.slice(0, 7);
      return (
        each.ruleCode === "small_company" &&
        month >= year.firstMonth &&
        month <= year.lastMonth
      );
    })
    .reduce((sum, each) => sum + each.terms.cost, 0);
}

/**
 * The Assets sheet of a business year: each asset with its write-off in
 * that year, and the purchases on an asset account that no asset names.
 */
export async function readBooksAssets(
  scope: BooksScope,
  year: string,
): Promise<BooksResult<BooksAssetsView>> {
  const bound = await boundLedger(scope);
  if (!bound.ok) return bound;
  const { ledger, booksId } = bound.value;
  const state = await setUpState(ledger, booksId);
  if (!state.ok) return state;
  const [listed, plan, read] = await Promise.all([
    ledger.listFixedAssets(booksId),
    ledger.readDepreciation(booksId, year),
    ledger.readYear(booksId, year),
  ]);
  if (!listed.ok) return { ok: false, error: failure(listed) };
  if (!plan.ok) return { ok: false, error: failure(plan) };
  if (!read.ok) return { ok: false, error: failure(read) };
  const assets = listed.value.fixedAssets;
  const named = new Set(assets.map((each) => each.sourceEntryId));
  const purchases: BooksAssetsView["purchases"][number][] = [];
  for (const accountCode of BOOKS_ASSET_ACCOUNTS) {
    if (!state.value.accounts.some((each) => each.code === accountCode))
      continue;
    let cursor: string | undefined;
    do {
      const page = await ledger.listEntries(booksId, {
        accountCode,
        ...(cursor === undefined ? {} : { cursor }),
      });
      if (!page.ok) return { ok: false, error: failure(page) };
      for (const entry of page.value.entries) {
        if (
          ledgerEntryStatus(entry) !== "live" ||
          named.has(entry.entryId) ||
          entry.source.kind === ASSET_TRANSFER_SOURCE ||
          entry.source.kind === LEDGER_FIXED_ASSET_TRANSFER_SOURCE ||
          entry.source.kind === LEDGER_FIXED_ASSET_SOURCE ||
          entry.source.kind === LEDGER_FIXED_ASSET_RETIRE_SOURCE
        )
          continue;
        const amount = entry.lines
          .filter(
            (line) => line.accountCode === accountCode && line.side === "debit",
          )
          .reduce((sum, line) => sum + line.amount, 0);
        if (amount > 0)
          purchases.push({
            entryId: entry.entryId,
            bookDate: entry.bookDate,
            memo: entry.memo,
            counterparty: entry.counterparty,
            accountCode,
            amount,
          });
      }
      cursor = page.value.nextCursor ?? undefined;
    } while (cursor !== undefined);
  }
  const rows = assets.map((asset): BooksAssetRow => {
    const row = plan.value.rows.find((each) => each.assetId === asset.assetId);
    return {
      assetId: asset.assetId,
      name: asset.name,
      classCode: asset.classCode,
      rule: ruleOf(asset),
      acquiredOn: asset.acquiredOn,
      inUseOn: asset.terms.inUseOn,
      cost: asset.terms.cost,
      lifeYears: asset.lifeYears,
      state: asset.state,
      retiredOn: asset.retiredOn,
      writeOff:
        row === undefined
          ? null
          : {
              openingBookValue: row.openingBookValue,
              limit: row.limit,
              posted: row.posted,
              entryId: row.entryId,
              closingBookValue: row.closingBookValue,
            },
    };
  });
  const { form } = state.value.books;
  return {
    ok: true,
    value: {
      form,
      year: {
        year: read.value.year,
        firstMonth: read.value.firstMonth,
        lastMonth: read.value.lastMonth,
        months: read.value.months,
        state: read.value.state,
        ended: read.value.ended,
      },
      assets: rows,
      purchases: purchases.sort((left, right) =>
        left.bookDate.localeCompare(right.bookDate),
      ),
      smallAssetTotal: smallAssetTotal(assets, read.value),
      smallAssetLimit: booksSmallAssetLimit(form, read.value) ?? null,
    },
  };
}

/**
 * Adds a fixed asset for the person. The rule must be one that the law
 * allows for this asset now (`books_asset_rule_invalid`); `expense` adds no
 * asset. The key is the form (`form:<key>`) or the card (`card:<draft
 * id>`): a repeat answers the first asset.
 */
export async function addBooksAsset(
  scope: BooksScope,
  input: Readonly<{
    userId: string;
    requestKey: string;
    request: BooksAssetRequest;
  }>,
): Promise<BooksResult<LedgerFixedAsset>> {
  const { request } = input;
  const bound = await boundLedger(scope);
  if (!bound.ok) return bound;
  const { ledger, booksId } = bound.value;
  const state = await setUpState(ledger, booksId);
  if (!state.ok) return state;
  const listed = await ledger.listFixedAssets(booksId);
  if (!listed.ok) return { ok: false, error: failure(listed) };
  const requestKey = `asset:${input.requestKey}`;
  const earlier = listed.value.fixedAssets.find(
    (each) => each.requestKey === requestKey,
  );
  // A repeat answers the first asset; another request under the key is
  // refused. The rule is not chosen again: the first asset may have used
  // the yearly limit that it would check.
  if (earlier !== undefined)
    return sameAsset(earlier, request)
      ? { ok: true, value: earlier }
      : { ok: false, error: KEY_CONFLICT };
  const { books, accounts } = state.value;
  const year = booksAssetUseYear(books, request.inUseOn);
  const chosen = booksAssetOptions({
    form: books.form,
    classCode: request.classCode,
    cost: request.cost,
    acquiredOn: request.acquiredOn,
    inUseOn: request.inUseOn,
    year,
    smallAssetTotal: smallAssetTotal(listed.value.fixedAssets, year),
  }).find((each) => each.rule === request.rule);
  if (
    chosen === undefined ||
    chosen.terms === null ||
    chosen.assetAccountCode === null ||
    chosen.creditAccountCode === null
  )
    return { ok: false, error: RULE_INVALID };
  const ensured = await ensureAccounts(
    ledger,
    booksId,
    { form: books.form, accounts },
    [
      chosen.assetAccountCode,
      chosen.creditAccountCode,
      BOOKS_DEPRECIATION_ACCOUNT,
    ],
  );
  if (!ensured.ok) return ensured;
  const from = request.fromAccountCode;
  return fromLedger(
    await ledger.addFixedAsset(booksId, {
      requestKey,
      name: request.name,
      classCode: request.classCode,
      ruleCode: request.rule,
      acquiredOn: request.acquiredOn,
      ...(chosen.lifeYears === null ? {} : { lifeYears: chosen.lifeYears }),
      terms: chosen.terms,
      asset: { accountCode: chosen.assetAccountCode },
      expense: { accountCode: BOOKS_DEPRECIATION_ACCOUNT },
      credit: { accountCode: chosen.creditAccountCode },
      ...(request.sourceEntryId === undefined
        ? {}
        : { sourceEntryId: request.sourceEntryId }),
      // The purchase stays as it was posted, with its tax; the entry of the
      // add only moves its cost, outside the tax, in the same transaction.
      ...(from === undefined || from === chosen.assetAccountCode
        ? {}
        : {
            transfer: {
              from: { accountCode: from },
              taxCategory: "outside_scope",
            },
          }),
      actor: personActor(input.userId),
    }),
  );
}

/**
 * Takes an asset out of use on a date: the rest of its value goes to
 * 固定資産除却損. A repeat with the same date answers the asset.
 */
export async function retireBooksAsset(
  scope: BooksScope,
  input: Readonly<{ userId: string; assetId: string; date: string }>,
): Promise<BooksResult<LedgerFixedAsset>> {
  const bound = await boundLedger(scope);
  if (!bound.ok) return bound;
  const { ledger, booksId } = bound.value;
  const state = await setUpState(ledger, booksId);
  if (!state.ok) return state;
  const ensured = await ensureAccounts(
    ledger,
    booksId,
    { form: state.value.books.form, accounts: state.value.accounts },
    [BOOKS_RETIREMENT_LOSS_ACCOUNT],
  );
  if (!ensured.ok) return ensured;
  return fromLedger(
    await ledger.retireFixedAsset(booksId, input.assetId, {
      date: input.date,
      loss: { accountCode: BOOKS_RETIREMENT_LOSS_ACCOUNT },
      actor: personActor(input.userId),
    }),
  );
}

/**
 * Posts the write-off of a business year that has ended, for the person
 * who asked. An asset in the books already writes nothing.
 */
export async function postYearWriteOff(
  scope: BooksScope,
  input: Readonly<{
    userId: string;
    year: string;
    amounts?: readonly Readonly<{ assetId: string; amount: number }>[];
  }>,
): Promise<BooksResult<BooksWriteOffResult>> {
  const bound = await boundLedger(scope);
  if (!bound.ok) return bound;
  const posted = await bound.value.ledger.postDepreciation(
    bound.value.booksId,
    input.year,
    {
      actor: personActor(input.userId),
      ...(input.amounts === undefined ? {} : { amounts: [...input.amounts] }),
    },
  );
  if (!posted.ok) return { ok: false, error: failure(posted) };
  return {
    ok: true,
    value: {
      year: input.year,
      posted: posted.value.posted,
      inBooks: posted.value.entries.length - posted.value.posted,
    },
  };
}
