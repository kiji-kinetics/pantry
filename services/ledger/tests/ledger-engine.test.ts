// The journey of the ledger engine alone (Plan 110, proof 1): a shop outside
// Japan with the `plain` pack, its own chart and Australian dollars, and no
// Pantry code. It runs the built Worker and talks HTTP through the client.
// The artifact is output/plan-110/ledger-engine.json.
import {
  LedgerClient,
  ledgerAppInstallationToken,
} from "@kiji-kinetics/ledger-client";
import {
  ledgerEntryStatus,
  type LedgerActor,
  type LedgerExportPage,
  type LedgerLineInput,
} from "@kiji-kinetics/ledger-contracts";
import { canonicalJson, sha256Hex } from "@kiji-kinetics/std";
import { afterAll, beforeAll, expect, test } from "vitest";

import {
  startLedgerTestWorker,
  writeLedgerArtifact,
  type LedgerTestWorker,
} from "./ledger-test-worker.ts";

const BASE = "https://ledger.test";
const OWNER: LedgerActor = { kind: "person", id: "person_owner" };
const BOOKS = "books_engine_journey";
const OTHER_BOOKS = "books_engine_other";
const ERASE_BOOKS = "books_engine_erase";
const JP_BOOKS = "books_engine_jp";
const RULE_BOOKS = "books_engine_office_rule";
const OPEN_BOOKS = "books_engine_open_items";
const FIXED_BOOKS = "books_engine_fixed_entries";
const CLOSE_BOOKS = "books_engine_month_close";
/** The key of the close attempts of the month close journey. */
const CLOSE_KEY = "close-attempt-1";
const STATEMENT_BOOKS = "books_engine_statements";

let worker: LedgerTestWorker;

beforeAll(async () => {
  worker = await startLedgerTestWorker();
}, 120_000);

afterAll(async () => {
  await worker?.dispose();
});

function client(token: string) {
  return new LedgerClient({ fetcher: worker, baseUrl: BASE, token });
}

async function testSql(booksId: string, statement: string) {
  const response = await worker.hook(booksId, "sql", { statement });
  return (await response.json()) as {
    ok: boolean;
    error?: string;
    rows?: unknown[];
  };
}

async function testMigrate(booksId: string, through: "note" | "broken") {
  const response = await worker.hook(booksId, "migrate", { through });
  return (await response.json()) as {
    ok: boolean;
    error?: string;
    result?: { from: number; to: number; applied: number[] };
  };
}

const line = (
  accountCode: string,
  side: "debit" | "credit",
  amount: number,
): LedgerLineInput => ({ accountCode, side, amount });

test("the engine keeps the books of a shop outside Japan with no Pantry code", async () => {
  const operator = client(worker.operatorToken);
  const provisioned = await operator.provision(BOOKS, {
    appId: "corner-shop",
    externalReference: "shop-42",
  });
  expect(provisioned).toEqual({ ok: true, value: { state: "not_set_up" } });
  await operator.provision(OTHER_BOOKS, {
    appId: "corner-shop",
    externalReference: "shop-43",
  });
  const token = await ledgerAppInstallationToken(worker.operatorToken, {
    appId: "corner-shop",
    booksId: BOOKS,
    externalReference: "shop-42",
  });
  const app = client(token);

  // The app token of one set of books opens no other.
  const foreign = await app.readBooks(OTHER_BOOKS);
  expect(foreign.ok ? "opened" : foreign.code).toBe("unauthorized");
  // Only the operator erases books.
  const erase = await app.erase(BOOKS);
  expect(erase.ok ? "erased" : erase.code).toBe("forbidden");

  // A setup whose opening entry does not balance keeps nothing: the chart,
  // the books row and the opening go back together, and a second try works.
  const failedSetUp = await app.setUp(BOOKS, {
    form: "sole_proprietor",
    businessYearStartMonth: 7,
    firstMonth: "2026-07",
    currency: "AUD",
    taxMethod: "standard",
    pack: "plain",
    retainedEarningsAccountCode: "capital",
    accounts: [
      { code: "cash", nameJa: "現金", nameEn: "Cash", kind: "asset" },
      { code: "capital", nameJa: "元入金", nameEn: "Capital", kind: "equity" },
    ],
    opening: {
      memo: "Opening balances that do not balance",
      lines: [line("cash", "debit", 50_000), line("capital", "credit", 40_000)],
    },
    actor: OWNER,
  });
  expect(failedSetUp.ok ? "set up" : failedSetUp.code).toBe("entry_unbalanced");
  const afterFailure = await app.readBooks(BOOKS);
  expect(afterFailure.ok && afterFailure.value.state).toBe("not_set_up");
  const leftRows = await testSql(BOOKS, "SELECT code FROM ledger_account");
  expect(leftRows.rows).toEqual([]);

  const setUpRequest = {
    form: "sole_proprietor" as const,
    businessYearStartMonth: 7,
    firstMonth: "2026-07",
    currency: "AUD" as const,
    taxMethod: "standard" as const,
    pack: "plain" as const,
    retainedEarningsAccountCode: "capital",
    accounts: [
      { code: "cash", nameJa: "現金", nameEn: "Cash", kind: "asset" as const },
      { code: "bank", nameJa: "預金", nameEn: "Bank", kind: "asset" as const },
      {
        code: "capital",
        nameJa: "元入金",
        nameEn: "Owner's capital",
        kind: "equity" as const,
      },
      {
        code: "sales",
        nameJa: "売上",
        nameEn: "Sales",
        kind: "revenue" as const,
      },
      {
        code: "rent",
        nameJa: "家賃",
        nameEn: "Rent",
        kind: "expense" as const,
      },
    ],
    subAccounts: [
      {
        accountCode: "bank",
        code: "everyday",
        nameJa: "普通",
        nameEn: "Everyday",
        role: "bank_account" as const,
      },
    ],
    opening: {
      memo: "Opening balances",
      lines: [
        line("cash", "debit", 50_000),
        { ...line("bank", "debit", 450_000), subAccountCode: "everyday" },
        line("capital", "credit", 500_000),
      ],
    },
    actor: OWNER,
  };
  const setUp = await app.setUp(BOOKS, setUpRequest);
  expect(setUp.ok && setUp.value.state).toBe("set_up");
  // A repeat of the setup answers the books; a different setup is refused.
  const setUpAgain = await app.setUp(BOOKS, setUpRequest);
  expect(setUpAgain).toEqual(setUp);
  const otherSetUp = await app.setUp(BOOKS, {
    ...setUpRequest,
    businessYearStartMonth: 4,
  });
  expect(otherSetUp.ok ? "set up" : otherSetUp.code).toBe(
    "books_already_set_up",
  );
  const state =
    setUp.ok && setUp.value.state === "set_up" ? setUp.value : undefined;
  expect(state?.taxCategories.map((each) => each.code)).toEqual(["none"]);
  // The books keep the version of the pack that they started with.
  expect(state?.books.packVersion).toBe(1);

  const saleRequest = {
    bookDate: "2026-07-03",
    source: { kind: "corner.sale_day", id: "2026-07-03" },
    memo: "Sales of 3 July",
    actor: OWNER,
    lines: [line("cash", "debit", 12_500), line("sales", "credit", 12_500)],
  };
  const sale = await app.post(BOOKS, saleRequest);
  expect(sale.ok).toBe(true);
  // A repeat of the same request, after a lost answer, answers the first
  // entry and posts nothing.
  const saleAgain = await app.post(BOOKS, saleRequest);
  expect(saleAgain.ok && saleAgain.value.entryId).toBe(
    sale.ok ? sale.value.entryId : "",
  );
  const saleEntry = sale.ok ? sale.value : undefined;
  expect(saleEntry?.lines.map((each) => each.taxCategory)).toEqual([
    "none",
    "none",
  ]);

  const unbalanced = await app.post(BOOKS, {
    bookDate: "2026-07-04",
    source: { kind: "manual", id: "unbalanced" },
    memo: "Rent",
    actor: OWNER,
    lines: [line("rent", "debit", 20_000), line("bank", "credit", 19_000)],
  });
  expect(unbalanced.ok ? "posted" : unbalanced.code).toBe("entry_unbalanced");

  const again = await app.post(BOOKS, {
    bookDate: "2026-07-03",
    source: { kind: "corner.sale_day", id: "2026-07-03" },
    memo: "Sales of 3 July, a second time",
    actor: OWNER,
    lines: [line("cash", "debit", 12_500), line("sales", "credit", 12_500)],
  });
  expect(again.ok ? "posted" : again.code).toBe("source_conflict");

  // A posted row never changes, also for a statement on the SQLite.
  const update = await testSql(
    BOOKS,
    "UPDATE ledger_line SET amount = 1 WHERE line_no = 1",
  );
  const remove = await testSql(BOOKS, "DELETE FROM ledger_line");
  const removeEntry = await testSql(BOOKS, "DELETE FROM ledger_entry");
  expect([update.ok, remove.ok, removeEntry.ok]).toEqual([false, false, false]);
  expect(update.error).toContain("ledger_row_immutable");
  expect(remove.error).toContain("ledger_row_immutable");

  // An account under a posted line keeps its code, its kind and its side,
  // and it stays, so each line reads as it was posted. A rename works, and
  // an account with no line can still change.
  const kindChange = await testSql(
    BOOKS,
    "UPDATE ledger_account SET kind = 'expense', normal_side = 'debit' WHERE code = 'sales'",
  );
  const accountRemove = await testSql(
    BOOKS,
    "DELETE FROM ledger_account WHERE code = 'cash'",
  );
  const subAccountRemove = await testSql(
    BOOKS,
    "DELETE FROM ledger_sub_account WHERE account_code = 'bank' AND code = 'everyday'",
  );
  expect(
    [kindChange, accountRemove, subAccountRemove].map((each) => each.error),
  ).toEqual([
    expect.stringContaining("account_has_lines"),
    expect.stringContaining("account_has_lines"),
    expect.stringContaining("account_has_lines"),
  ]);
  const renamed = await app.renameAccount(BOOKS, "cash", {
    nameJa: "現金",
    nameEn: "Cash in the till",
  });
  expect(
    renamed.ok &&
      renamed.value.state === "set_up" &&
      renamed.value.accounts.find((each) => each.code === "cash")?.nameEn,
  ).toBe("Cash in the till");
  await app.addAccount(BOOKS, {
    code: "spare",
    nameJa: "予備",
    nameEn: "Spare",
    kind: "expense",
  });
  const spareChange = await testSql(
    BOOKS,
    "UPDATE ledger_account SET kind = 'asset' WHERE code = 'spare'",
  );
  expect(spareChange.ok).toBe(true);

  // The correction: a reversal, then a replacement for the same source.
  const reverseRequest = {
    requestKey: "form-reverse-sale-1",
    actor: OWNER,
    memo: "Wrong total",
  };
  const reversal = await app.reverse(BOOKS, saleEntry!.entryId, reverseRequest);
  expect(reversal.ok && reversal.value.lines.map((each) => each.side)).toEqual([
    "credit",
    "debit",
  ]);
  // A repeat with the same key answers the reversal; a request with another
  // key finds the entry reversed.
  const reverseAgain = await app.reverse(
    BOOKS,
    saleEntry!.entryId,
    reverseRequest,
  );
  expect(reverseAgain.ok && reverseAgain.value.entryId).toBe(
    reversal.ok ? reversal.value.entryId : "",
  );
  const second = await app.reverse(BOOKS, saleEntry!.entryId, {
    requestKey: "form-reverse-sale-2",
    actor: OWNER,
  });
  expect(second.ok ? "reversed" : second.code).toBe("entry_already_reversed");
  const replacementRequest = {
    bookDate: "2026-07-03",
    source: { kind: "corner.sale_day", id: "2026-07-03" },
    memo: "Sales of 3 July, corrected",
    actor: OWNER,
    replacesEntryId: saleEntry!.entryId,
    lines: [line("cash", "debit", 12_000), line("sales", "credit", 12_000)],
  };
  const replacement = await app.post(BOOKS, replacementRequest);
  const replacementAgain = await app.post(BOOKS, replacementRequest);
  expect(replacementAgain.ok && replacementAgain.value.entryId).toBe(
    replacement.ok ? replacement.value.entryId : "",
  );
  expect(replacement.ok && replacement.value.replacesEntryId).toBe(
    saleEntry!.entryId,
  );
  const secondReplacement = await app.post(BOOKS, {
    bookDate: "2026-07-03",
    source: { kind: "corner.sale_day", id: "2026-07-03" },
    memo: "A second replacement",
    actor: OWNER,
    replacesEntryId: saleEntry!.entryId,
    lines: [line("cash", "debit", 12_000), line("sales", "credit", 12_000)],
  });
  expect(secondReplacement.ok ? "posted" : secondReplacement.code).toBe(
    "entry_already_replaced",
  );

  // Only a live entry can be reversed, and only a reversed one replaced. A
  // reversal is neither. A replacement is a live entry, so it is corrected
  // in the same way.
  const reversalId = reversal.ok ? reversal.value.entryId : "";
  const reverseReversal = await app.reverse(BOOKS, reversalId, {
    requestKey: "form-reverse-reversal",
    actor: OWNER,
  });
  expect(reverseReversal.ok ? "reversed" : reverseReversal.code).toBe(
    "entry_is_reversal",
  );
  const replaceReversal = await app.post(BOOKS, {
    bookDate: "2026-07-03",
    source: { kind: "corner.sale_day", id: "2026-07-03" },
    memo: "A replacement of the reversal",
    actor: OWNER,
    replacesEntryId: reversalId,
    lines: [line("cash", "debit", 12_000), line("sales", "credit", 12_000)],
  });
  expect(replaceReversal.ok ? "posted" : replaceReversal.code).toBe(
    "entry_is_reversal",
  );
  const replacementId = replacement.ok ? replacement.value.entryId : "";
  const replaceLive = await app.post(BOOKS, {
    bookDate: "2026-07-03",
    source: { kind: "corner.sale_day", id: "2026-07-03" },
    memo: "A replacement before the reversal",
    actor: OWNER,
    replacesEntryId: replacementId,
    lines: [line("cash", "debit", 12_000), line("sales", "credit", 12_000)],
  });
  expect(replaceLive.ok ? "posted" : replaceLive.code).toBe(
    "entry_not_reversed",
  );
  await app.reverse(BOOKS, replacementId, {
    requestKey: "form-reverse-replacement",
    actor: OWNER,
    memo: "Counted again",
  });
  const recount = await app.post(BOOKS, {
    bookDate: "2026-07-03",
    source: { kind: "corner.sale_day", id: "2026-07-03" },
    memo: "Sales of 3 July, counted again",
    actor: OWNER,
    replacesEntryId: replacementId,
    lines: [line("cash", "debit", 12_000), line("sales", "credit", 12_000)],
  });
  expect(recount.ok && recount.value.replacesEntryId).toBe(replacementId);
  const chain = await app.listEntries(BOOKS, {
    sourceKind: "corner.sale_day",
    sourceId: "2026-07-03",
  });
  const statuses = chain.ok ? chain.value.entries.map(ledgerEntryStatus) : [];
  expect(statuses).toEqual([
    "replaced",
    "reversal",
    "replaced",
    "reversal",
    "live",
  ]);

  // One document proves two entries.
  const rent = await app.post(BOOKS, {
    bookDate: "2026-07-05",
    source: { kind: "manual", id: "rent-july" },
    memo: "Rent of July",
    actor: OWNER,
    lines: [
      line("rent", "debit", 20_000),
      { ...line("bank", "credit", 20_000), subAccountCode: "everyday" },
    ],
  });
  const lease = new TextEncoder().encode(
    "%PDF-1.7 lease of the shop, July and August",
  );
  const document = await app.addDocument(BOOKS, {
    bytes: lease,
    contentType: "application/pdf",
    fileName: "lease.pdf",
    kind: "bill",
    actor: OWNER,
  });
  const sameBytes = await app.addDocument(BOOKS, {
    bytes: lease,
    contentType: "application/pdf",
    fileName: "lease-again.pdf",
    kind: "bill",
    actor: OWNER,
  });
  expect(document.ok && sameBytes.ok && sameBytes.value.documentId).toBe(
    document.ok ? document.value.documentId : "",
  );
  const documentId = document.ok ? document.value.documentId : "";
  const august = await app.post(BOOKS, {
    bookDate: "2026-08-05",
    source: { kind: "manual", id: "rent-august" },
    memo: "Rent of August",
    actor: OWNER,
    documentIds: [documentId],
    lines: [
      line("rent", "debit", 20_000),
      { ...line("bank", "credit", 20_000), subAccountCode: "everyday" },
    ],
  });
  const linked = await app.linkDocument(
    BOOKS,
    rent.ok ? rent.value.entryId : "",
    {
      documentId,
      actor: OWNER,
    },
  );
  expect(linked.ok && linked.value.documentIds).toEqual([documentId]);
  const shared = await app.readDocument(BOOKS, documentId);
  expect(shared.ok && [...shared.value.entryIds].sort()).toEqual(
    [
      rent.ok ? rent.value.entryId : "",
      august.ok ? august.value.entryId : "",
    ].sort(),
  );
  const file = await app.readDocumentFile(BOOKS, documentId);
  expect(file.ok && new Uint8Array(await file.value.arrayBuffer())).toEqual(
    lease,
  );

  // A closed month takes no entry.
  const closed = await app.closePeriod(BOOKS, "2026-07", { actor: OWNER });
  expect(
    closed.ok &&
      closed.value.periods.find((each) => each.month === "2026-07")?.state,
  ).toBe("closed");
  const late = await app.post(BOOKS, {
    bookDate: "2026-07-31",
    source: { kind: "manual", id: "late" },
    memo: "Late",
    actor: OWNER,
    lines: [line("rent", "debit", 100), line("cash", "credit", 100)],
  });
  expect(late.ok ? "posted" : late.code).toBe("period_closed");
  // A closed month does not open again: a repeat of the close answers the
  // months. A month closes only after its end.
  const closeAgain = await app.closePeriod(BOOKS, "2026-07", { actor: OWNER });
  expect(closeAgain).toEqual(closed);
  const thisMonth = new Date().toISOString().slice(0, 7);
  const early = await app.closePeriod(BOOKS, thisMonth, { actor: OWNER });
  expect(early.ok ? "closed" : early.code).toBe("period_not_ended");

  const july = await app.trialBalance(BOOKS, "2026-07");
  const august2 = await app.trialBalance(BOOKS, "2026-08");
  const ledger = await app.accountLedger(BOOKS, "cash", "2026-07");
  expect(july.ok && july.value.debitTotal).toBe(
    july.ok ? july.value.creditTotal : -1,
  );
  const julyRows = july.ok ? july.value.rows : [];
  // Each entry and its reversal give zero; the last replacement stays.
  expect(julyRows.find((row) => row.accountCode === "sales")).toEqual({
    accountCode: "sales",
    opening: 0,
    debit: 24_500,
    credit: 36_500,
    closing: 12_000,
  });
  expect(julyRows.find((row) => row.accountCode === "cash")?.closing).toBe(
    62_000,
  );
  expect(ledger.ok && ledger.value.rows.map((row) => row.balance)).toEqual([
    50_000, 62_500, 50_000, 62_000, 50_000, 62_000,
  ]);
  const augustBank = august2.ok
    ? august2.value.rows.find((row) => row.accountCode === "bank")
    : undefined;
  expect(augustBank).toEqual({
    accountCode: "bank",
    opening: 430_000,
    debit: 0,
    credit: 20_000,
    closing: 410_000,
  });

  // The next business year starts in July 2027. The sales and the rent
  // start again at zero, and the loss of the first year (sales 12,000 less
  // rent 40,000) opens in the owner's capital, so the balances still agree.
  await app.post(BOOKS, {
    bookDate: "2027-07-02",
    source: { kind: "corner.sale_day", id: "2027-07-02" },
    memo: "Sales of 2 July 2027",
    actor: OWNER,
    lines: [line("cash", "debit", 3_000), line("sales", "credit", 3_000)],
  });
  const nextYear = await app.trialBalance(BOOKS, "2027-07");
  const nextRows = nextYear.ok ? nextYear.value.rows : [];
  expect(
    Object.fromEntries(nextRows.map((row) => [row.accountCode, row.opening])),
  ).toEqual({ cash: 62_000, bank: 410_000, capital: 472_000, sales: 0 });
  const closingOf = (code: string) =>
    nextRows.find((row) => row.accountCode === code)?.closing ?? 0;
  expect(closingOf("cash") + closingOf("bank")).toBe(
    closingOf("capital") + closingOf("sales"),
  );
  const capitalLedger = await app.accountLedger(BOOKS, "capital", "2027-07");
  expect(capitalLedger.ok && capitalLedger.value.opening).toBe(472_000);

  // A month of more than one page: the list says where the next page starts.
  const busyDays = Array.from({ length: 505 }, (_, index) => index);
  for (let start = 0; start < busyDays.length; start += 50)
    await Promise.all(
      busyDays.slice(start, start + 50).map((index) =>
        app.post(BOOKS, {
          bookDate: `2027-08-${String((index % 28) + 1).padStart(2, "0")}`,
          source: { kind: "corner.sale", id: `sale-${index}` },
          memo: `Sale ${index}`,
          actor: OWNER,
          lines: [line("cash", "debit", 10), line("sales", "credit", 10)],
        }),
      ),
    );
  const firstPage = await app.listEntries(BOOKS, { month: "2027-08" });
  const nextCursor = firstPage.ok ? firstPage.value.nextCursor : null;
  expect(firstPage.ok && firstPage.value.entries.length).toBe(500);
  expect(nextCursor).not.toBeNull();
  const lastPage = await app.listEntries(BOOKS, {
    month: "2027-08",
    cursor: nextCursor ?? "",
  });
  expect(lastPage.ok && lastPage.value.entries.length).toBe(5);
  expect(lastPage.ok && lastPage.value.nextCursor).toBeNull();
  const listed = new Set(
    [
      ...(firstPage.ok ? firstPage.value.entries : []),
      ...(lastPage.ok ? lastPage.value.entries : []),
    ].map((entry) => entry.source.id),
  );
  expect(listed.size).toBe(505);

  // A migration step adds a column to the posted lines and fills it: it
  // lifts the triggers of the table inside its own transaction, and the
  // triggers refuse a change again after it. A second call on current books
  // applies no step. A step that fails leaves the books as they were.
  const before = await testSql(BOOKS, "SELECT version FROM ledger_schema");
  const from = (before.rows?.[0] as { version: number }).version;
  const migrated = await testMigrate(BOOKS, "note");
  expect(migrated).toEqual({
    ok: true,
    result: { from, to: from + 1, applied: [from + 1] },
  });
  const wrongNotes = await testSql(
    BOOKS,
    "SELECT COUNT(*) AS wrong FROM ledger_line WHERE test_note <> account_code || ':' || amount",
  );
  expect(wrongNotes.rows).toEqual([{ wrong: 0 }]);
  const noteChange = await testSql(
    BOOKS,
    "UPDATE ledger_line SET test_note = 'changed'",
  );
  expect(noteChange.error).toContain("ledger_row_immutable");
  const current = await testMigrate(BOOKS, "note");
  expect(current.result).toEqual({ from: from + 1, to: from + 1, applied: [] });
  const broken = await testMigrate(BOOKS, "broken");
  expect(broken.ok ? "migrated" : broken.error).toContain(
    "test_broken fails half way",
  );
  const afterBroken = await testSql(
    BOOKS,
    "SELECT (SELECT version FROM ledger_schema) AS version, (SELECT COUNT(*) FROM pragma_table_info('ledger_entry') WHERE name = 'test_broken') AS brokenColumns",
  );
  expect(afterBroken.rows).toEqual([{ version: from + 1, brokenColumns: 0 }]);
  const entryChange = await testSql(
    BOOKS,
    "UPDATE ledger_entry SET memo = 'changed'",
  );
  expect(entryChange.error).toContain("ledger_row_immutable");
  // The engine posts and reads the migrated books as before.
  const afterMigration = await app.post(BOOKS, {
    bookDate: "2027-09-01",
    source: { kind: "corner.sale_day", id: "2027-09-01" },
    memo: "Sales of 1 September 2027",
    actor: OWNER,
    lines: [line("cash", "debit", 700), line("sales", "credit", 700)],
  });
  expect(afterMigration.ok).toBe(true);
  const september = await app.trialBalance(BOOKS, "2027-09");
  expect(september.ok && september.value.debitTotal).toBe(700);

  // The export gives the whole books in pages of entries in `seq` order:
  // the reversal, the replacement and the linked document are in it. Two
  // exports agree, and one more entry changes the digest.
  const firstExport = await exportAll(app, BOOKS);
  const head = firstExport[0]?.head;
  const exported = firstExport.flatMap((page) => page.entries);
  const end = firstExport.at(-1)?.end;
  expect(firstExport.length).toBeGreaterThan(1);
  expect(head?.books.booksId).toBe(BOOKS);
  expect(
    firstExport
      .flatMap((page) => page.documents)
      .map((each) => each.documentId),
  ).toEqual([documentId]);
  expect(head?.periods.find((each) => each.month === "2026-07")?.state).toBe(
    "closed",
  );
  expect(end?.entryCount).toBe(exported.length);
  expect(
    exported.every(
      (entry, index) => index === 0 || entry.seq > exported[index - 1]!.seq,
    ),
  ).toBe(true);
  expect(exported.some((entry) => entry.reversesEntryId !== null)).toBe(true);
  expect(exported.some((entry) => entry.replacesEntryId !== null)).toBe(true);
  expect(
    exported.filter((entry) =>
      entry.links.some((link) => link.documentId === documentId),
    ),
  ).toHaveLength(2);
  const secondExport = await exportAll(app, BOOKS);
  expect(secondExport.at(-1)?.end).toEqual(end);
  await app.post(BOOKS, {
    bookDate: "2027-09-02",
    source: { kind: "corner.sale_day", id: "2027-09-02" },
    memo: "Sales of 2 September 2027",
    actor: OWNER,
    lines: [line("cash", "debit", 900), line("sales", "credit", 900)],
  });
  const thirdExport = await exportAll(app, BOOKS);
  const thirdEnd = thirdExport.at(-1)?.end;
  expect(thirdEnd?.entryCount).toBe((end?.entryCount ?? 0) + 1);
  expect(thirdEnd?.digest).not.toBe(end?.digest);

  // The end of the books: the operator erases the object and its files. The
  // books keep a tombstone: a repeat of the erase answers the first result,
  // and the id is never used again.
  const erased = await operator.erase(BOOKS);
  expect(erased).toEqual({
    ok: true,
    value: { booksId: BOOKS, erasedFiles: 1, erasedAt: expect.any(String) },
  });
  const eraseAgain = await operator.erase(BOOKS);
  expect(eraseAgain).toEqual(erased);
  expect(await worker.files(`books/${BOOKS}/`)).toEqual([]);
  const gone = await operator.readBooks(BOOKS);
  expect(gone.ok ? "found" : gone.code).toBe("books_erased");
  const goneFile = await operator.readDocumentFile(BOOKS, documentId);
  expect(goneFile.ok ? "found" : goneFile.code).toBe("books_erased");
  const reused = await operator.provision(BOOKS, {
    appId: "corner-shop",
    externalReference: "shop-42",
  });
  expect(reused.ok ? "provisioned" : reused.code).toBe("books_erased");

  writeLedgerArtifact("plan-110/ledger-engine.json", {
    status: "passed",
    pack: "plain",
    currency: "AUD",
    refusals: {
      unbalanced: "entry_unbalanced",
      secondFirstEntry: "source_conflict",
      secondReversal: "entry_already_reversed",
      secondReplacement: "entry_already_replaced",
      reverseReversal: "entry_is_reversal",
      replaceReversal: "entry_is_reversal",
      replaceLiveEntry: "entry_not_reversed",
      closeAgain: "the months, as the first close",
      setUpAgain: otherSetUp.ok ? null : otherSetUp.code,
      reuseOfErasedId: "books_erased",
      closeBeforeEnd: "period_not_ended",
      accountUnderLines: kindChange.error,
      closedMonth: "period_closed",
      foreignToken: "unauthorized",
      triggerUpdate: update.error,
      triggerDelete: remove.error,
    },
    failedSetUp: failedSetUp.ok ? null : failedSetUp.code,
    trialBalanceJuly: julyRows,
    trialBalanceNextYear: nextRows,
    pagedMonth: { entries: listed.size, firstPage: 500 },
    statusesOfOneSource: statuses,
    migration: {
      step: migrated.result,
      again: current.result,
      failedStep: broken.error,
    },
    cashLedgerJuly: ledger.ok ? ledger.value : null,
    sharedDocument: shared.ok ? shared.value : null,
    export: {
      pages: firstExport.length,
      end,
      afterOneMoreEntry: thirdEnd,
    },
    erasure: erased.ok ? erased.value : null,
  });
}, 60_000);

test("the books of a Japanese sole proprietor follow the shop's clock, empty 現金過不足, close the owner accounts each year, correct an entry in one step and export one state", async () => {
  const operator = client(worker.operatorToken);
  await operator.provision(JP_BOOKS, {
    appId: "pantry",
    externalReference: "shop-jp",
  });
  const app = client(
    await ledgerAppInstallationToken(worker.operatorToken, {
      appId: "pantry",
      booksId: JP_BOOKS,
      externalReference: "shop-jp",
    }),
  );
  const drawer = (side: "debit" | "credit", amount: number) => ({
    accountCode: "cash",
    subAccountCode: "drawer",
    side,
    amount,
  });
  const outside = (
    accountCode: string,
    side: "debit" | "credit",
    amount: number,
  ): LedgerLineInput => ({
    accountCode,
    side,
    amount,
    taxCategory: "outside_scope",
  });
  // 07:00 on 1 December 2025 in Tokyo, which is still 30 November in UTC.
  await worker.setClock(JP_BOOKS, "2025-11-30T22:00:00.000Z");
  const setUp = await app.setUp(JP_BOOKS, {
    form: "sole_proprietor",
    businessYearStartMonth: 1,
    firstMonth: "2025-11",
    currency: "JPY",
    taxMethod: "standard",
    pack: "jp",
    opening: {
      memo: "開始残高",
      lines: [
        drawer("debit", 100_000),
        line("owner_capital", "credit", 100_000),
      ],
    },
    actor: OWNER,
  });
  expect(setUp.ok ? "set_up" : setUp.code).toBe("set_up");

  // The month of today in Tokyo is in the list from its first day.
  const periods = await app.listPeriods(JP_BOOKS);
  const months = periods.ok
    ? periods.value.periods.map((each) => each.month)
    : [];
  expect(months).toEqual(["2025-12", "2025-11"]);

  // November: the drawer is ¥500 short, and flour is bought with a receipt.
  const short = await app.post(JP_BOOKS, {
    bookDate: "2025-11-25",
    source: { kind: "manual", id: "short-1125" },
    memo: "レジの不足",
    actor: OWNER,
    lines: [line("cash_over_short", "debit", 500), drawer("credit", 500)],
  });
  expect(short.ok).toBe(true);
  const receipt = await app.addDocument(JP_BOOKS, {
    kind: "receipt_photo",
    fileName: "flour.jpg",
    contentType: "image/jpeg",
    actor: OWNER,
    bytes: new TextEncoder().encode("the flour receipt"),
  });
  if (!receipt.ok) throw new Error(receipt.code);
  const receiptId = receipt.value.documentId;
  const flour = await app.post(JP_BOOKS, {
    bookDate: "2025-11-20",
    source: { kind: "manual", id: "flour-1120" },
    memo: "小麦粉",
    actor: OWNER,
    lines: [outside("supplies", "debit", 3_300), drawer("credit", 3_300)],
    documentIds: [receiptId],
  });
  if (!flour.ok) throw new Error(flour.code);

  // At 07:00 on 1 December in Tokyo November has ended, so it closes. The
  // close moves the shortage of 現金過不足 to 雑損失 on 30 November.
  const closed = await app.closePeriod(JP_BOOKS, "2025-11", { actor: OWNER });
  expect(closed.ok ? "closed" : closed.code).toBe("closed");
  const november = await app.trialBalance(JP_BOOKS, "2025-11");
  if (!november.ok) throw new Error(november.code);
  const novemberRow = (code: string) =>
    november.value.rows.find((row) => row.accountCode === code);
  expect(novemberRow("cash_over_short")?.closing).toBe(0);
  expect(novemberRow("miscellaneous_loss")?.closing).toBe(500);
  const closeEntries = await app.listEntries(JP_BOOKS, {
    sourceKind: "period_close",
    sourceId: "2025-11.cash_over_short",
  });
  const moved = closeEntries.ok ? closeEntries.value.entries[0] : undefined;
  expect(moved?.bookDate).toBe("2025-11-30");
  expect(
    moved?.lines.map((each) => [each.accountCode, each.side, each.amount]),
  ).toEqual([
    ["miscellaneous_loss", "debit", 500],
    ["cash_over_short", "credit", 500],
  ]);

  // A correction of the flour entry into the closed month is refused and
  // changes nothing: the entry stays live, with its receipt.
  const correction = {
    reason: "金額の誤り",
    memo: "小麦粉",
    lines: [outside("supplies", "debit", 3_520), drawer("credit", 3_520)],
    actor: OWNER,
  };
  const intoClosed = await app.correct(JP_BOOKS, flour.value.entryId, {
    ...correction,
    requestKey: "form:flour-fix-closed",
    bookDate: "2025-11-20",
  });
  expect(intoClosed.ok ? "corrected" : intoClosed.code).toBe("period_closed");
  const still = await app.readEntry(JP_BOOKS, flour.value.entryId);
  expect(still.ok && ledgerEntryStatus(still.value)).toBe("live");
  // In December the correction reverses the entry on today's date in Tokyo
  // and posts the replacement with the receipt, in one step. A repeat
  // answers the same replacement.
  const fix = {
    ...correction,
    requestKey: "form:flour-fix-december",
    bookDate: "2025-12-01",
  };
  const corrected = await app.correct(JP_BOOKS, flour.value.entryId, fix);
  if (!corrected.ok) throw new Error(corrected.code);
  expect(corrected.value.replacesEntryId).toBe(flour.value.entryId);
  expect(corrected.value.documentIds).toEqual([receiptId]);
  const again = await app.correct(JP_BOOKS, flour.value.entryId, fix);
  expect(again.ok && again.value.entryId).toBe(corrected.value.entryId);
  const replaced = await app.readEntry(JP_BOOKS, flour.value.entryId);
  if (!replaced.ok) throw new Error(replaced.code);
  const reversal = await app.readEntry(
    JP_BOOKS,
    replaced.value.reversedByEntryId ?? "",
  );
  expect(reversal.ok && reversal.value.bookDate).toBe("2025-12-01");

  // December: the owner puts in ¥30,000 and takes out ¥10,000.
  for (const [id, lines] of [
    [
      "owner-in-1205",
      [drawer("debit", 30_000), line("owner_contributions", "credit", 30_000)],
    ],
    [
      "owner-out-1210",
      [line("owner_drawings", "debit", 10_000), drawer("credit", 10_000)],
    ],
  ] as const) {
    const posted = await app.post(JP_BOOKS, {
      bookDate: id === "owner-in-1205" ? "2025-12-05" : "2025-12-10",
      source: { kind: "manual", id },
      memo: id,
      actor: OWNER,
      lines: [...lines],
    });
    expect(posted.ok).toBe(true);
  }
  // January 2026 opens a new business year: 事業主借 and 事業主貸 open at
  // zero, and 元入金 opens with them and the loss of 2025 (¥500 + ¥3,520).
  const january = await app.trialBalance(JP_BOOKS, "2026-01");
  if (!january.ok) throw new Error(january.code);
  const januaryRow = (code: string) =>
    january.value.rows.find((row) => row.accountCode === code);
  expect(januaryRow("owner_contributions")).toBeUndefined();
  expect(januaryRow("owner_drawings")).toBeUndefined();
  expect(januaryRow("owner_capital")?.opening).toBe(
    100_000 + 30_000 - 10_000 - 500 - 3_520,
  );
  const december = await app.trialBalance(JP_BOOKS, "2025-12");
  if (!december.ok) throw new Error(december.code);
  expect(
    december.value.rows.find((row) => row.accountCode === "owner_contributions")
      ?.closing,
  ).toBe(30_000);

  // The export: the entries, then the receipt on its own page. A change
  // between two pages refuses the next page, and the head is in the digest.
  const first = await app.exportBooks(JP_BOOKS);
  if (!first.ok) throw new Error(first.code);
  expect(first.value.documents).toEqual([]);
  expect(first.value.nextCursor).not.toBeNull();
  await app.addSubAccount(JP_BOOKS, {
    accountCode: "cash",
    code: "till-2",
    nameJa: "レジ2",
    nameEn: "Till 2",
    role: "cash_place",
  });
  const stale = await app.exportBooks(
    JP_BOOKS,
    first.value.nextCursor ?? undefined,
  );
  expect(stale.ok ? "page" : stale.code).toBe("export_stale");
  const whole = await exportAll(app, JP_BOOKS);
  const end = whole.at(-1)?.end;
  expect(
    whole.flatMap((page) => page.documents).map((each) => each.documentId),
  ).toEqual([receiptId]);
  expect(end?.documentCount).toBe(1);
  await app.addSubAccount(JP_BOOKS, {
    accountCode: "cash",
    code: "till-3",
    nameJa: "レジ3",
    nameEn: "Till 3",
    role: "cash_place",
  });
  const afterChart = (await exportAll(app, JP_BOOKS)).at(-1)?.end;
  expect(afterChart?.entryCount).toBe(end?.entryCount);
  expect(afterChart?.digest).not.toBe(end?.digest);

  await worker.setClock(JP_BOOKS, null);
  writeLedgerArtifact("plan-110/ledger-engine-jp.json", {
    status: "passed",
    clock: "2025-11-30T22:00:00Z (07:00 on 1 December in Tokyo)",
    months,
    novemberClose: {
      cashOverShort: novemberRow("cash_over_short"),
      miscellaneousLoss: novemberRow("miscellaneous_loss"),
      movingEntry: moved,
    },
    correction: {
      intoClosedMonth: intoClosed.ok ? null : intoClosed.code,
      entryAfterRefusal: still.ok ? ledgerEntryStatus(still.value) : null,
      replacement: corrected.value,
      reversalDate: reversal.ok ? reversal.value.bookDate : null,
    },
    january: january.value.rows,
    export: {
      staleAfterChange: stale.ok ? null : stale.code,
      end,
      afterChartChange: afterChart,
    },
  });
}, 60_000);

test("a receipt photo has about 7 business days, and the office rule gives the business cycle to each entry from its first day", async () => {
  const operator = client(worker.operatorToken);
  await operator.provision(RULE_BOOKS, {
    appId: "pantry",
    externalReference: "shop-rule",
  });
  const app = client(
    await ledgerAppInstallationToken(worker.operatorToken, {
      appId: "pantry",
      booksId: RULE_BOOKS,
      externalReference: "shop-rule",
    }),
  );
  // 09:00 on Wednesday 1 April 2026 in Tokyo.
  await worker.setClock(RULE_BOOKS, "2026-04-01T00:00:00.000Z");
  const setUp = await app.setUp(RULE_BOOKS, {
    form: "sole_proprietor",
    businessYearStartMonth: 1,
    firstMonth: "2026-03",
    currency: "JPY",
    taxMethod: "standard",
    pack: "jp",
    opening: {
      memo: "開始残高",
      lines: [
        line("cash", "debit", 50_000),
        line("owner_capital", "credit", 50_000),
      ],
    },
    actor: OWNER,
  });
  expect(setUp.ok ? "set_up" : setUp.code).toBe("set_up");
  const ruleOf = async () => {
    const books = await app.readBooks(RULE_BOOKS);
    return books.ok && books.value.state === "set_up"
      ? books.value.officeRule
      : undefined;
  };
  expect(await ruleOf()).toBeNull();

  // A photo of a receipt and the expense that it proves; the photo arrives
  // at the time of the clock. The photo has no pixels to count, so only the
  // input period decides its mark.
  let posted = 0;
  const expenseWithPhoto = async (bookDate: string) => {
    posted += 1;
    const photo = await app.addDocument(RULE_BOOKS, {
      kind: "receipt_photo",
      fileName: `receipt-${posted}.jpg`,
      contentType: "image/jpeg",
      actor: OWNER,
      bytes: new TextEncoder().encode(`the receipt of ${bookDate}, ${posted}`),
    });
    if (!photo.ok) throw new Error(photo.code);
    const entry = await app.post(RULE_BOOKS, {
      bookDate,
      source: { kind: "manual", id: `expense-${posted}` },
      memo: "消耗品",
      actor: OWNER,
      lines: [line("supplies", "debit", 1_100), line("cash", "credit", 1_100)],
      documentIds: [photo.value.documentId],
    });
    if (!entry.ok) throw new Error(entry.code);
    return photo.value.documentId;
  };
  const markOf = async (documentId: string) => {
    const document = await app.readDocument(RULE_BOOKS, documentId);
    if (!document.ok) throw new Error(document.code);
    return [document.value.mark, ...document.value.copyReasons].join(" ");
  };

  // With no office rule, a photo has about 7 business days. The receipt of
  // Friday 20 March had them until Tuesday 31 March, so on 1 April its photo
  // is a copy; the receipt of Wednesday 25 March has them until 3 April.
  const lateWithoutRule = await expenseWithPhoto("2026-03-20");
  const onTime = await expenseWithPhoto("2026-03-25");
  expect(await markOf(lateWithoutRule)).toBe("copy late");
  expect(await markOf(onTime)).toBe("original");

  // The shop adopts its office rule on 1 April: the rule is a document of
  // the books, and its first day is 1 April on the clock of the books.
  const adopted = await app.addDocument(RULE_BOOKS, {
    kind: "office_rule",
    fileName: "office-rule-2026-04-01.txt",
    contentType: "text/plain; charset=utf-8",
    actor: OWNER,
    bytes: new TextEncoder().encode("スキャナによる電子化保存規程 第1版"),
  });
  if (!adopted.ok) throw new Error(adopted.code);
  expect(adopted.value).toMatchObject({ mark: "original", copyReasons: [] });
  expect(await ruleOf()).toEqual({
    fromDate: "2026-04-01",
    documentId: adopted.value.documentId,
  });
  // The rule does not reach back: the receipt of 20 March stays a copy.
  expect(await markOf(lateWithoutRule)).toBe("copy late");

  // Friday 29 May: the receipt of 2 April has the business cycle (to 2 June)
  // and then 7 business days (to 11 June), so its photo is the original.
  // Without the rule its days ended on 13 April.
  await worker.setClock(RULE_BOOKS, "2026-05-29T00:00:00.000Z");
  const inCycle = await expenseWithPhoto("2026-04-02");
  expect(await markOf(inCycle)).toBe("original");

  // Monday 15 June: the receipt of 1 April, the first day of the rule, had
  // its days until 10 June, so its photo is a copy.
  await worker.setClock(RULE_BOOKS, "2026-06-15T00:00:00.000Z");
  const afterCycle = await expenseWithPhoto("2026-04-01");
  expect(await markOf(afterCycle)).toBe("copy late");

  // A second version of the rule, such as new names, is the rule now; its
  // first day stays 1 April.
  const revised = await app.addDocument(RULE_BOOKS, {
    kind: "office_rule",
    fileName: "office-rule-2026-06-15.txt",
    contentType: "text/plain; charset=utf-8",
    actor: OWNER,
    bytes: new TextEncoder().encode("スキャナによる電子化保存規程 第2版"),
  });
  if (!revised.ok) throw new Error(revised.code);
  const ruleNow = await ruleOf();
  expect(ruleNow).toEqual({
    fromDate: "2026-04-01",
    documentId: revised.value.documentId,
  });
  expect(await markOf(inCycle)).toBe("original");

  await worker.setClock(RULE_BOOKS, null);
  writeLedgerArtifact("plan-110/ledger-engine-office-rule.json", {
    status: "passed",
    withoutRule: {
      "2026-03-20 photo on 2026-04-01": await markOf(lateWithoutRule),
      "2026-03-25 photo on 2026-04-01": await markOf(onTime),
    },
    officeRule: ruleNow,
    withRule: {
      "2026-04-02 photo on 2026-05-29": await markOf(inCycle),
      "2026-04-01 photo on 2026-06-15": await markOf(afterCycle),
    },
  });
}, 60_000);

test("an erase refuses each request in its middle and leaves no file", async () => {
  const operator = client(worker.operatorToken);
  await operator.provision(ERASE_BOOKS, {
    appId: "corner-shop",
    externalReference: "shop-44",
  });
  const app = client(
    await ledgerAppInstallationToken(worker.operatorToken, {
      appId: "corner-shop",
      booksId: ERASE_BOOKS,
      externalReference: "shop-44",
    }),
  );
  await app.setUp(ERASE_BOOKS, {
    form: "sole_proprietor",
    businessYearStartMonth: 1,
    firstMonth: "2026-01",
    currency: "AUD",
    taxMethod: "standard",
    pack: "plain",
    retainedEarningsAccountCode: "capital",
    accounts: [
      { code: "cash", nameJa: "現金", nameEn: "Cash", kind: "asset" },
      { code: "capital", nameJa: "元入金", nameEn: "Capital", kind: "equity" },
    ],
    opening: {
      memo: "Opening balances",
      lines: [line("cash", "debit", 1_000), line("capital", "credit", 1_000)],
    },
    actor: OWNER,
  });
  const receipt = await app.addDocument(ERASE_BOOKS, {
    kind: "receipt_photo",
    fileName: "first.txt",
    contentType: "text/plain",
    actor: OWNER,
    bytes: new TextEncoder().encode("the first receipt"),
  });
  expect(receipt.ok).toBe(true);

  // The erase lists the files slowly. A post and a document that arrive in
  // its middle are refused, and no file stays after it.
  const erasing = operator.erase(ERASE_BOOKS);
  await new Promise((resolve) => setTimeout(resolve, 100));
  const [late, lateDocument] = await Promise.all([
    app.post(ERASE_BOOKS, {
      bookDate: "2026-01-05",
      source: { kind: "manual", id: "late" },
      memo: "Late",
      actor: OWNER,
      lines: [line("cash", "debit", 10), line("capital", "credit", 10)],
    }),
    app.addDocument(ERASE_BOOKS, {
      kind: "receipt_photo",
      fileName: "late.txt",
      contentType: "text/plain",
      actor: OWNER,
      bytes: new TextEncoder().encode("a late receipt"),
    }),
  ]);
  const erased = await erasing;
  expect([
    late.ok ? "posted" : late.code,
    lateDocument.ok ? "added" : lateDocument.code,
  ]).toEqual(["books_erasing", "books_erasing"]);
  expect(erased).toEqual({
    ok: true,
    value: {
      booksId: ERASE_BOOKS,
      erasedFiles: 1,
      erasedAt: expect.any(String),
    },
  });
  expect(await worker.files(`books/${ERASE_BOOKS}/`)).toEqual([]);
  // A repeat answers the count of the first erase, not the files it found.
  const eraseAgain = await operator.erase(ERASE_BOOKS);
  expect(eraseAgain).toEqual(erased);
  const afterwards = await app.post(ERASE_BOOKS, {
    bookDate: "2026-01-06",
    source: { kind: "manual", id: "after" },
    memo: "After",
    actor: OWNER,
    lines: [line("cash", "debit", 10), line("capital", "credit", 10)],
  });
  expect(afterwards.ok ? "posted" : afterwards.code).toBe("books_erased");

  writeLedgerArtifact("plan-110/ledger-engine-erase.json", {
    status: "passed",
    duringErase: {
      post: late.ok ? null : late.code,
      addDocument: lateDocument.ok ? null : lateDocument.code,
    },
    erasure: erased.ok ? erased.value : null,
    filesLeft: 0,
    afterErase: afterwards.ok ? null : afterwards.code,
  });
}, 60_000);

test("the open items of 買掛金 follow the payments and their reversals, a document has one new version, and the export replays to the same digest", async () => {
  const operator = client(worker.operatorToken);
  await operator.provision(OPEN_BOOKS, {
    appId: "pantry",
    externalReference: "shop-open-items",
  });
  const app = client(
    await ledgerAppInstallationToken(worker.operatorToken, {
      appId: "pantry",
      booksId: OPEN_BOOKS,
      externalReference: "shop-open-items",
    }),
  );
  // 10:00 on 20 January 2027 in Tokyo.
  await worker.setClock(OPEN_BOOKS, "2027-01-20T01:00:00.000Z");
  const setUp = await app.setUp(OPEN_BOOKS, {
    form: "company",
    businessYearStartMonth: 4,
    firstMonth: "2027-01",
    currency: "JPY",
    taxMethod: "standard",
    pack: "jp",
    opening: {
      memo: "開始残高",
      lines: [
        { ...line("ordinary_deposits", "debit", 500_000) },
        { ...line("capital_stock", "credit", 500_000) },
      ],
    },
    actor: OWNER,
  });
  expect(setUp.ok ? "set_up" : setUp.code).toBe("set_up");
  for (const [code, name] of [
    ["supplier-mill", "製粉所"],
    ["supplier-dairy", "乳業"],
  ] as const) {
    const added = await app.addSubAccount(OPEN_BOOKS, {
      accountCode: "accounts_payable",
      code,
      nameJa: name,
      nameEn: name,
      role: "supplier",
    });
    expect(added.ok).toBe(true);
  }
  const payable = (
    subAccountCode: string,
    side: "debit" | "credit",
    amount: number,
  ): LedgerLineInput => ({
    accountCode: "accounts_payable",
    subAccountCode,
    side,
    amount,
  });
  const bill = async (id: string, sub: string, amount: number) => {
    const posted = await app.post(OPEN_BOOKS, {
      bookDate: "2027-01-10",
      source: { kind: "bill", id },
      memo: `Bill ${id}`,
      counterparty: sub,
      actor: OWNER,
      lines: [
        {
          accountCode: "purchases",
          side: "debit",
          amount,
          taxCategory: "purchase_8_reduced",
          invoiceState: "qualified",
        },
        payable(sub, "credit", amount),
      ],
    });
    if (!posted.ok) throw new Error(posted.code);
    return posted.value.entryId;
  };
  const payment = async (id: string, sub: string, amount: number) => {
    const posted = await app.post(OPEN_BOOKS, {
      bookDate: "2027-01-15",
      source: { kind: "payment", id },
      memo: `Payment ${id}`,
      actor: OWNER,
      lines: [
        payable(sub, "debit", amount),
        line("ordinary_deposits", "credit", amount),
      ],
    });
    if (!posted.ok) throw new Error(posted.code);
    return posted.value.entryId;
  };
  const open = async (subAccountCode?: string, date?: string) => {
    const listed = await app.listOpenItems(OPEN_BOOKS, {
      accountCode: "accounts_payable",
      ...(subAccountCode === undefined ? {} : { subAccountCode }),
      ...(date === undefined ? {} : { date }),
    });
    if (!listed.ok) throw new Error(listed.code);
    return listed.value.items.map((item) => ({
      entryId: item.entryId,
      side: item.side,
      openAmount: item.openAmount,
    }));
  };
  const millA = await bill("mill-a", "supplier-mill", 54_000);
  const millB = await bill("mill-b", "supplier-mill", 21_600);
  const millC = await bill("mill-c", "supplier-mill", 10_800);
  const dairy = await bill("dairy-a", "supplier-dairy", 32_400);

  // A part payment of the dairy's bill leaves the rest open.
  const partPay = await payment("pay-dairy", "supplier-dairy", 20_000);
  const part = await app.linkClearing(OPEN_BOOKS, {
    requestKey: "link-dairy-part",
    actor: OWNER,
    links: [
      {
        clearing: { entryId: partPay, lineNo: 1 },
        cleared: { entryId: dairy, lineNo: 2 },
        amount: 20_000,
      },
    ],
  });
  expect(
    part.ok ? part.value.links.map((each) => each.date) : part.code,
  ).toEqual(["2027-01-15"]);
  expect(await open("supplier-dairy")).toEqual([
    { entryId: dairy, side: "credit", openAmount: 12_400 },
  ]);
  // A repeat of the call adds nothing; a different call under its key is refused.
  const repeat = await app.linkClearing(OPEN_BOOKS, {
    requestKey: "link-dairy-part",
    actor: OWNER,
    links: [
      {
        clearing: { entryId: partPay, lineNo: 1 },
        cleared: { entryId: dairy, lineNo: 2 },
        amount: 20_000,
      },
    ],
  });
  expect(repeat).toEqual(part);
  const otherUnderKey = await app.linkClearing(OPEN_BOOKS, {
    requestKey: "link-dairy-part",
    actor: OWNER,
    links: [
      {
        clearing: { entryId: partPay, lineNo: 1 },
        cleared: { entryId: dairy, lineNo: 2 },
        amount: 1_000,
      },
    ],
  });
  expect(otherUnderKey.ok ? "linked" : otherUnderKey.code).toBe(
    "clearing_key_conflict",
  );

  // One payment of the mill's three bills: three links in one call.
  const millPay = await payment("pay-mill", "supplier-mill", 86_400);
  const three = await app.linkClearing(OPEN_BOOKS, {
    requestKey: "link-mill-three",
    actor: OWNER,
    links: [millA, millB, millC].map((entryId, index) => ({
      clearing: { entryId: millPay, lineNo: 1 },
      cleared: { entryId, lineNo: 2 },
      amount: [54_000, 21_600, 10_800][index]!,
    })),
  });
  expect(three.ok ? three.value.links.length : three.code).toBe(3);
  expect(await open("supplier-mill")).toEqual([]);

  // Refusals: an over-link, two lines of different suppliers, one side, a
  // line that does not exist.
  const extraPay = await payment("pay-mill-extra", "supplier-mill", 5_000);
  const overLink = await app.linkClearing(OPEN_BOOKS, {
    requestKey: "link-over",
    actor: OWNER,
    links: [
      {
        clearing: { entryId: extraPay, lineNo: 1 },
        cleared: { entryId: millC, lineNo: 2 },
        amount: 1,
      },
    ],
  });
  const otherSupplier = await app.linkClearing(OPEN_BOOKS, {
    requestKey: "link-other-supplier",
    actor: OWNER,
    links: [
      {
        clearing: { entryId: extraPay, lineNo: 1 },
        cleared: { entryId: dairy, lineNo: 2 },
        amount: 1_000,
      },
    ],
  });
  const oneSide = await app.linkClearing(OPEN_BOOKS, {
    requestKey: "link-one-side",
    actor: OWNER,
    links: [
      {
        clearing: { entryId: millA, lineNo: 2 },
        cleared: { entryId: millB, lineNo: 2 },
        amount: 1_000,
      },
    ],
  });
  const noLine = await app.linkClearing(OPEN_BOOKS, {
    requestKey: "link-no-line",
    actor: OWNER,
    links: [
      {
        clearing: { entryId: extraPay, lineNo: 9 },
        cleared: { entryId: millC, lineNo: 2 },
        amount: 1_000,
      },
    ],
  });
  const refusals = [overLink, otherSupplier, oneSide, noLine].map((each) =>
    each.ok ? "linked" : each.code,
  );
  expect(refusals).toEqual([
    "clearing_exceeds_line",
    "clearing_lines_mismatch",
    "clearing_lines_mismatch",
    "clearing_line_not_found",
  ]);

  // The reversal of the mill's payment opens its three bills again; the
  // reversed payment can no longer be linked. Before its date the
  // payment had no link yet.
  const reversed = await app.reverse(OPEN_BOOKS, millPay, {
    requestKey: "reverse-pay-mill",
    actor: OWNER,
  });
  expect(reversed.ok).toBe(true);
  expect(await open("supplier-mill")).toEqual([
    { entryId: millA, side: "credit", openAmount: 54_000 },
    { entryId: millB, side: "credit", openAmount: 21_600 },
    { entryId: millC, side: "credit", openAmount: 10_800 },
    { entryId: extraPay, side: "debit", openAmount: 5_000 },
  ]);
  const toReversed = await app.linkClearing(OPEN_BOOKS, {
    requestKey: "link-to-reversed",
    actor: OWNER,
    links: [
      {
        clearing: { entryId: millPay, lineNo: 1 },
        cleared: { entryId: millA, lineNo: 2 },
        amount: 1_000,
      },
    ],
  });
  expect(toReversed.ok ? "linked" : toReversed.code).toBe(
    "clearing_entry_not_live",
  );
  // The extra payment now clears part of a bill that the reversal opened.
  const relink = await app.linkClearing(OPEN_BOOKS, {
    requestKey: "link-extra",
    actor: OWNER,
    links: [
      {
        clearing: { entryId: extraPay, lineNo: 1 },
        cleared: { entryId: millC, lineNo: 2 },
        amount: 5_000,
      },
    ],
  });
  expect(relink.ok).toBe(true);
  const allOpen = await open();
  expect(allOpen).toEqual([
    { entryId: millA, side: "credit", openAmount: 54_000 },
    { entryId: millB, side: "credit", openAmount: 21_600 },
    { entryId: millC, side: "credit", openAmount: 5_800 },
    { entryId: dairy, side: "credit", openAmount: 12_400 },
  ]);
  expect(await open(undefined, "2027-01-12")).toEqual([
    { entryId: millA, side: "credit", openAmount: 54_000 },
    { entryId: millB, side: "credit", openAmount: 21_600 },
    { entryId: millC, side: "credit", openAmount: 10_800 },
    { entryId: dairy, side: "credit", openAmount: 32_400 },
  ]);

  // Document versions: a new scan replaces a bill's file one time.
  const file = (text: string, replacesDocumentId?: string) =>
    app.addDocument(OPEN_BOOKS, {
      kind: "bill",
      fileName: "mill-a.pdf",
      contentType: "application/pdf",
      actor: OWNER,
      bytes: new TextEncoder().encode(text),
      ...(replacesDocumentId === undefined ? {} : { replacesDocumentId }),
    });
  const first = await file("the mill's bill");
  if (!first.ok) throw new Error(first.code);
  const second = await file(
    "the mill's bill, scanned again",
    first.value.documentId,
  );
  expect(second.ok ? second.value.replacesDocumentId : second.code).toBe(
    first.value.documentId,
  );
  const third = await file("a third scan", first.value.documentId);
  expect(third.ok ? "added" : third.code).toBe("document_already_replaced");
  const unknown = await file("a scan of nothing", "doc_missing");
  expect(unknown.ok ? "added" : unknown.code).toBe("document_not_found");
  // The refused versions left no file in R2.
  expect(await worker.files(`books/${OPEN_BOOKS}/`)).toHaveLength(2);

  // The export carries the links and the version, and a replay of its pages
  // with the rule of the spec gives its digest.
  const pages = await exportAll(app, OPEN_BOOKS);
  const end = pages.at(-1)?.end;
  const entries = pages.flatMap((page) => page.entries);
  const documents = pages.flatMap((page) => page.documents);
  expect(
    entries.find((entry) => entry.entryId === millPay)?.clearings,
  ).toHaveLength(3);
  expect(
    documents.find(
      (each) => second.ok && each.documentId === second.value.documentId,
    )?.replacesDocumentId,
  ).toBe(first.value.documentId);
  const chain = await replayDigest(pages);
  expect(chain).toBe(end?.digest);
  expect((await exportAll(app, OPEN_BOOKS)).at(-1)?.end).toEqual(end);

  writeLedgerArtifact("plan-110/ledger-open-items.json", {
    status: "passed",
    partPayment: { paid: 20_000, open: 12_400 },
    threeBills: three.ok ? three.value.links : null,
    refusals: {
      overLink: refusals[0],
      otherSupplier: refusals[1],
      oneSide: refusals[2],
      noLine: refusals[3],
      reversedEntry: toReversed.ok ? null : toReversed.code,
      keyConflict: otherUnderKey.ok ? null : otherUnderKey.code,
      secondReplacement: third.ok ? null : third.code,
    },
    openAfterReversal: allOpen,
    export: { entries: entries.length, documents: documents.length, end },
    replayedDigest: chain,
  });
}, 60_000);

test("fixed entries post rent with tax, a subscription to its end and a loan split by its schedule, once for each month, and the export replays them", async () => {
  const operator = client(worker.operatorToken);
  await operator.provision(FIXED_BOOKS, {
    appId: "pantry",
    externalReference: "shop-fixed-entries",
  });
  const app = client(
    await ledgerAppInstallationToken(worker.operatorToken, {
      appId: "pantry",
      booksId: FIXED_BOOKS,
      externalReference: "shop-fixed-entries",
    }),
  );
  // 10:00 on 10 April 2027 in Tokyo: January to March have ended.
  await worker.setClock(FIXED_BOOKS, "2027-04-10T01:00:00.000Z");
  const setUp = await app.setUp(FIXED_BOOKS, {
    form: "company",
    businessYearStartMonth: 4,
    firstMonth: "2027-01",
    currency: "JPY",
    taxMethod: "standard",
    pack: "jp",
    opening: {
      memo: "開始残高",
      lines: [
        line("ordinary_deposits", "debit", 3_000_000),
        line("capital_stock", "credit", 1_000_000),
        line("loans_payable", "credit", 2_000_000),
      ],
    },
    actor: OWNER,
  });
  expect(setUp.ok ? "set_up" : setUp.code).toBe("set_up");
  const contract = await app.addDocument(FIXED_BOOKS, {
    bytes: new TextEncoder().encode("賃貸借契約書 2027"),
    contentType: "application/pdf",
    fileName: "lease.pdf",
    kind: "other",
    actor: OWNER,
  });
  if (!contract.ok) throw new Error(contract.code);
  const bank = { accountCode: "ordinary_deposits" };

  const rentInput = {
    requestKey: "fixed:rent-2027",
    memo: "Rent of the shop",
    counterparty: "大家不動産",
    registrationNumber: "T1234567890123",
    debit: {
      accountCode: "rent",
      taxCategory: "purchase_10",
      invoiceState: "qualified",
    },
    credit: bank,
    amount: 220_000,
    dayOfMonth: 25,
    firstMonth: "2027-01",
    documentIds: [contract.value.documentId],
    actor: OWNER,
  };
  const rent = await app.addFixedEntry(FIXED_BOOKS, rentInput);
  if (!rent.ok) throw new Error(rent.code);
  const rentAgain = await app.addFixedEntry(FIXED_BOOKS, rentInput);
  expect(rentAgain.ok ? rentAgain.value.fixedEntryId : rentAgain.code).toBe(
    rent.value.fixedEntryId,
  );
  const otherUnderKey = await app.addFixedEntry(FIXED_BOOKS, {
    ...rentInput,
    amount: 230_000,
  });
  expect(otherUnderKey.ok ? "added" : otherUnderKey.code).toBe(
    "fixed_entry_key_conflict",
  );
  const subscription = await app.addFixedEntry(FIXED_BOOKS, {
    requestKey: "fixed:phone-2027",
    memo: "Phone line",
    counterparty: "Telco",
    debit: { accountCode: "communication" },
    credit: bank,
    amount: 1_100,
    dayOfMonth: 31,
    firstMonth: "2027-01",
    endMonth: "2027-02",
    actor: OWNER,
  });
  if (!subscription.ok) throw new Error(subscription.code);
  const schedule = [
    {
      date: "2027-01-27",
      principal: 100_000,
      interest: 5_000,
      balance: 1_900_000,
    },
    {
      date: "2027-02-27",
      principal: 100_000,
      interest: 4_750,
      balance: 1_800_000,
    },
    {
      date: "2027-03-27",
      principal: 100_000,
      interest: 4_500,
      balance: 1_700_000,
    },
  ];
  const loanInput = {
    requestKey: "fixed:loan-2027",
    memo: "Loan of the bank",
    counterparty: "地方銀行",
    debit: { accountCode: "loans_payable" },
    credit: bank,
    interest: { accountCode: "interest_expense" },
    schedule,
    dayOfMonth: 27,
    firstMonth: "2027-01",
    actor: OWNER,
  };
  const badSchedule = await app.addFixedEntry(FIXED_BOOKS, {
    ...loanInput,
    requestKey: "fixed:loan-bad",
    schedule: schedule.map((row, index) =>
      index === 2 ? { ...row, balance: 1_750_000 } : row,
    ),
  });
  expect(badSchedule.ok ? "added" : badSchedule.code).toBe(
    "fixed_entry_schedule_invalid",
  );
  const noAccount = await app.addFixedEntry(FIXED_BOOKS, {
    ...loanInput,
    requestKey: "fixed:loan-no-account",
    interest: { accountCode: "no_such_account" },
  });
  expect(noAccount.ok ? "added" : noAccount.code).toBe("account_unknown");
  const loan = await app.addFixedEntry(FIXED_BOOKS, loanInput);
  if (!loan.ok) throw new Error(loan.code);
  expect(loan.value.endMonth).toBe("2027-03");

  // January closes with no post, so its fixed entries are refused.
  const january = await app.closePeriod(FIXED_BOOKS, "2027-01", {
    actor: OWNER,
  });
  expect(january.ok).toBe(true);
  const closedPost = await app.postFixedEntries(FIXED_BOOKS, "2027-01", {
    actor: OWNER,
  });
  expect(closedPost.ok ? "posted" : closedPost.code).toBe("period_closed");

  const revision = async () =>
    (
      (await testSql(FIXED_BOOKS, "SELECT revision FROM ledger_life")).rows as {
        revision: number;
      }[]
    )[0]!.revision;
  const february = await app.postFixedEntries(FIXED_BOOKS, "2027-02", {
    actor: OWNER,
  });
  if (!february.ok) throw new Error(february.code);
  expect(february.value.posted).toBe(3);
  const entryOf = (fixedEntryId: string) =>
    february.value.entries.find((each) => each.fixedEntryId === fixedEntryId)
      ?.entry;
  const rentEntry = entryOf(rent.value.fixedEntryId)!;
  expect(rentEntry.bookDate).toBe("2027-02-25");
  expect(rentEntry.source).toEqual({
    kind: "fixed_entry",
    id: `${rent.value.fixedEntryId}.2027-02`,
  });
  expect(rentEntry.registrationNumber).toBe("T1234567890123");
  expect(rentEntry.documentIds).toEqual([contract.value.documentId]);
  expect(
    rentEntry.lines.map((each) => [
      each.accountCode,
      each.side,
      each.amount,
      each.taxCategory,
      each.taxAmount,
      each.invoiceState,
    ]),
  ).toEqual([
    ["rent", "debit", 220_000, "purchase_10", 20_000, "qualified"],
    ["ordinary_deposits", "credit", 220_000, "outside_scope", 0, null],
  ]);
  // The last day of February takes the 31st.
  expect(entryOf(subscription.value.fixedEntryId)?.bookDate).toBe("2027-02-28");
  const loanEntry = entryOf(loan.value.fixedEntryId)!;
  expect(loanEntry.bookDate).toBe("2027-02-27");
  expect(
    loanEntry.lines.map((each) => [each.accountCode, each.side, each.amount]),
  ).toEqual([
    ["loans_payable", "debit", 100_000],
    ["interest_expense", "debit", 4_750],
    ["ordinary_deposits", "credit", 104_750],
  ]);

  // A second post of the month answers the same entries and writes nothing.
  const before = await revision();
  const repeat = await app.postFixedEntries(FIXED_BOOKS, "2027-02", {
    actor: OWNER,
  });
  if (!repeat.ok) throw new Error(repeat.code);
  expect(repeat.value.posted).toBe(0);
  expect(repeat.value.entries.map((each) => each.entry.entryId)).toEqual(
    february.value.entries.map((each) => each.entry.entryId),
  );
  expect(await revision()).toBe(before);

  // March: the subscription ended in February; the loan pays its last row.
  const march = await app.postFixedEntries(FIXED_BOOKS, "2027-03", {
    actor: OWNER,
  });
  if (!march.ok) throw new Error(march.code);
  expect(march.value.posted).toBe(2);
  expect(march.value.entries.map((each) => each.fixedEntryId).sort()).toEqual(
    [rent.value.fixedEntryId, loan.value.fixedEntryId].sort(),
  );
  const april = await app.postFixedEntries(FIXED_BOOKS, "2027-04", {
    actor: OWNER,
  });
  expect(april.ok ? "posted" : april.code).toBe("period_not_ended");
  const balance = await app.trialBalance(FIXED_BOOKS, "2027-03");
  if (!balance.ok) throw new Error(balance.code);
  const closing = (code: string) =>
    balance.value.rows.find((row) => row.accountCode === code)?.closing;
  expect(closing("loans_payable")).toBe(1_800_000);
  expect(closing("interest_expense")).toBe(9_250);
  expect(closing("rent")).toBe(440_000);

  // The end never removes a posted month: March has the rent, so the end
  // from March is refused, and the end from April stands.
  const endMarch = await app.endFixedEntry(
    FIXED_BOOKS,
    rent.value.fixedEntryId,
    { fromMonth: "2027-03", actor: OWNER },
  );
  expect(endMarch.ok ? "ended" : endMarch.code).toBe("fixed_entry_posted");
  const endApril = await app.endFixedEntry(
    FIXED_BOOKS,
    rent.value.fixedEntryId,
    { fromMonth: "2027-04", actor: OWNER },
  );
  if (!endApril.ok) throw new Error(endApril.code);
  expect([endApril.value.state, endApril.value.endMonth]).toEqual([
    "ended",
    "2027-03",
  ]);
  const beforeRepeatEnd = await revision();
  const endAgain = await app.endFixedEntry(
    FIXED_BOOKS,
    rent.value.fixedEntryId,
    { fromMonth: "2027-04", actor: OWNER },
  );
  expect(endAgain.ok ? endAgain.value.endedAt : endAgain.code).toBe(
    endApril.value.endedAt,
  );
  expect(await revision()).toBe(beforeRepeatEnd);
  const endLater = await app.endFixedEntry(
    FIXED_BOOKS,
    rent.value.fixedEntryId,
    { fromMonth: "2027-05", actor: OWNER },
  );
  expect(endLater.ok ? "ended" : endLater.code).toBe("fixed_entry_ended");

  // The terms and the schedule never change, and nothing deletes them.
  const triggers = await Promise.all(
    [
      `UPDATE ledger_fixed_entry SET amount = 1 WHERE fixed_entry_id = '${subscription.value.fixedEntryId}'`,
      `UPDATE ledger_fixed_entry SET state = 'active' WHERE fixed_entry_id = '${rent.value.fixedEntryId}'`,
      `DELETE FROM ledger_fixed_entry WHERE fixed_entry_id = '${loan.value.fixedEntryId}'`,
      `UPDATE ledger_fixed_entry_schedule SET interest = 0`,
    ].map((statement) => testSql(FIXED_BOOKS, statement)),
  );
  for (const result of triggers)
    expect(result.error ?? "").toContain("ledger_row_immutable");
  const listed = await app.listFixedEntries(FIXED_BOOKS);
  if (!listed.ok) throw new Error(listed.code);
  expect(
    listed.value.fixedEntries.map((each) => [each.memo, each.state]),
  ).toEqual([
    ["Rent of the shop", "ended"],
    ["Phone line", "active"],
    ["Loan of the bank", "active"],
  ]);

  // The export carries the fixed entries in its head, and a replay of its
  // pages gives the same digest twice.
  const pages = await exportAll(app, FIXED_BOOKS);
  const end = pages.at(-1)?.end;
  expect(pages[0]!.head?.fixedEntries).toEqual(listed.value.fixedEntries);
  const replayed = await replayDigest(pages);
  expect(replayed).toBe(end?.digest);
  expect((await exportAll(app, FIXED_BOOKS)).at(-1)?.end).toEqual(end);

  writeLedgerArtifact("plan-110/ledger-fixed-entries.json", {
    status: "passed",
    february: february.value.entries.map((each) => ({
      fixedEntryId: each.fixedEntryId,
      bookDate: each.entry.bookDate,
      lines: each.entry.lines.map((each) => [
        each.accountCode,
        each.side,
        each.amount,
        each.taxCategory,
        each.taxAmount,
      ]),
    })),
    repeat: { posted: repeat.value.posted, revisionUnchanged: true },
    march: march.value.posted,
    refusals: {
      closedMonth: closedPost.ok ? null : closedPost.code,
      notEnded: april.ok ? null : april.code,
      keyConflict: otherUnderKey.ok ? null : otherUnderKey.code,
      badSchedule: badSchedule.ok ? null : badSchedule.code,
      endOverPost: endMarch.ok ? null : endMarch.code,
      secondEnd: endLater.ok ? null : endLater.code,
    },
    trialBalance: {
      loansPayable: closing("loans_payable"),
      interestExpense: closing("interest_expense"),
      rent: closing("rent"),
    },
    export: { entries: end?.entryCount, digest: end?.digest, replayed },
  });
}, 60_000);

test("the month close is a lock: a failed proof posts nothing and leaves the month closing, a stop opens it, and a finish keeps the proof that the export replays", async () => {
  const operator = client(worker.operatorToken);
  await operator.provision(CLOSE_BOOKS, {
    appId: "pantry",
    externalReference: "shop-month-close",
  });
  const app = client(
    await ledgerAppInstallationToken(worker.operatorToken, {
      appId: "pantry",
      booksId: CLOSE_BOOKS,
      externalReference: "shop-month-close",
    }),
  );
  // 10:00 on 5 March 2027 in Tokyo: January and February have ended.
  await worker.setClock(CLOSE_BOOKS, "2027-03-05T01:00:00.000Z");
  const cash = (
    sub: "drawer" | "safe",
    side: "debit" | "credit",
    amount: number,
  ) => ({
    accountCode: "cash",
    subAccountCode: sub,
    side,
    amount,
  });
  const setUp = await app.setUp(CLOSE_BOOKS, {
    form: "company",
    businessYearStartMonth: 1,
    firstMonth: "2027-01",
    currency: "JPY",
    taxMethod: "standard",
    pack: "jp",
    opening: {
      memo: "開始残高",
      lines: [
        cash("drawer", "debit", 10_000),
        cash("safe", "debit", 50_000),
        line("capital_stock", "credit", 60_000),
      ],
    },
    actor: OWNER,
  });
  expect(setUp.ok ? "set_up" : setUp.code).toBe("set_up");
  // January: the drawer is ¥200 short at a day close.
  const short = await app.post(CLOSE_BOOKS, {
    bookDate: "2027-01-20",
    source: { kind: "pantry.day_close", id: "close-0120" },
    memo: "日計 2027-01-20",
    actor: OWNER,
    lines: [
      line("cash_over_short", "debit", 200),
      cash("drawer", "credit", 200),
    ],
  });
  expect(short.ok).toBe(true);
  const closeKinds = ["pantry.day_close", "month_close", "fixed_entry"];

  // February cannot begin its close before January closes; the month of
  // today cannot begin at all.
  const february = await app.beginClose(CLOSE_BOOKS, "2027-02", {
    sourceKinds: closeKinds,
    closeId: CLOSE_KEY,
    actor: OWNER,
  });
  expect(february.ok ? february.value.state : february.code).toBe(
    "period_not_open",
  );
  const march = await app.beginClose(CLOSE_BOOKS, "2027-03", {
    sourceKinds: closeKinds,
    closeId: CLOSE_KEY,
    actor: OWNER,
  });
  expect(march.ok ? march.value.state : march.code).toBe("period_not_ended");

  // January begins its close: a repeat answers the closing month.
  const revision = async () =>
    (await testSql(CLOSE_BOOKS, "SELECT revision FROM ledger_life")).rows;
  const began = await app.beginClose(CLOSE_BOOKS, "2027-01", {
    sourceKinds: closeKinds,
    closeId: CLOSE_KEY,
    actor: OWNER,
  });
  if (!began.ok) throw new Error(began.code);
  expect(began.value).toMatchObject({
    state: "closing",
    closeSourceKinds: ["fixed_entry", "month_close", "pantry.day_close"],
    proof: null,
  });
  const beforeRepeat = await revision();
  const beganAgain = await app.beginClose(CLOSE_BOOKS, "2027-01", {
    sourceKinds: closeKinds,
    closeId: CLOSE_KEY,
    actor: OWNER,
  });
  expect(beganAgain.ok ? beganAgain.value : beganAgain.code).toEqual(
    began.value,
  );
  expect(await revision()).toEqual(beforeRepeat);

  // A closing month takes only the entries of its close: a manual entry is
  // refused, an entry of a day close posts.
  const manual = await app.post(CLOSE_BOOKS, {
    bookDate: "2027-01-28",
    source: { kind: "manual", id: "late-0128" },
    memo: "Flour",
    actor: OWNER,
    lines: [line("supplies", "debit", 1_000), cash("drawer", "credit", 1_000)],
  });
  expect(manual.ok ? "posted" : manual.code).toBe("period_closing");
  const day = await app.post(CLOSE_BOOKS, {
    bookDate: "2027-01-31",
    source: { kind: "pantry.day_close", id: "close-0131" },
    memo: "日計 2027-01-31",
    actor: OWNER,
    lines: [cash("safe", "debit", 2_000), cash("drawer", "credit", 2_000)],
  });
  expect(day.ok ? "posted" : day.code).toBe("posted");

  // A proof whose safe count differs from the books is refused: nothing is
  // posted (現金過不足 keeps its ¥200), and the month stays closing.
  const entriesOfJanuary = async () => {
    const listed = await app.listEntries(CLOSE_BOOKS, { month: "2027-01" });
    if (!listed.ok) throw new Error(listed.code);
    return listed.value.entries.map((entry) => entry.source.id);
  };
  const before = await entriesOfJanuary();
  const proof = (safe: number) => ({
    balances: [
      {
        accountCode: "cash",
        subAccountCode: "drawer",
        balance: 7_800,
        basis: "next_float",
      },
      {
        accountCode: "cash",
        subAccountCode: "safe",
        balance: safe,
        basis: "counted",
      },
    ],
    checks: [
      { code: "opening", state: "ok" as const, detail: "1 January 2027" },
      { code: "bank", state: "todo" as const, detail: "Not checked yet" },
    ],
  });
  const wrong = await app.finishClose(CLOSE_BOOKS, "2027-01", {
    proof: proof(51_000),
    closeId: CLOSE_KEY,
    actor: OWNER,
  });
  expect(wrong.ok ? "closed" : wrong.code).toBe("close_proof_mismatch");
  expect(wrong.ok ? "" : wrong.message).toContain("cash/safe is 52000");
  expect(await entriesOfJanuary()).toEqual(before);
  const stillClosing = await app.readPeriod(CLOSE_BOOKS, "2027-01");
  expect(stillClosing.ok ? stillClosing.value.state : stillClosing.code).toBe(
    "closing",
  );

  // The app stops the close: the month opens again and takes each entry.
  // A second stop answers the open month.
  const stopped = await app.stopClose(CLOSE_BOOKS, "2027-01", {
    closeId: CLOSE_KEY,
    actor: OWNER,
  });
  expect(stopped.ok ? stopped.value : stopped.code).toMatchObject({
    state: "open",
    closeSourceKinds: [],
    proof: null,
  });
  const stoppedAgain = await app.stopClose(CLOSE_BOOKS, "2027-01", {
    closeId: CLOSE_KEY,
    actor: OWNER,
  });
  expect(stoppedAgain.ok ? stoppedAgain.value.state : stoppedAgain.code).toBe(
    "open",
  );
  const finishOpen = await app.finishClose(CLOSE_BOOKS, "2027-01", {
    proof: proof(52_000),
    closeId: CLOSE_KEY,
    actor: OWNER,
  });
  expect(finishOpen.ok ? "closed" : finishOpen.code).toBe("period_not_closing");
  const opened = await app.post(CLOSE_BOOKS, {
    bookDate: "2027-01-28",
    source: { kind: "manual", id: "late-0128" },
    memo: "Flour",
    actor: OWNER,
    lines: [line("supplies", "debit", 1_000), cash("drawer", "credit", 1_000)],
  });
  expect(opened.ok ? "posted" : opened.code).toBe("posted");

  // The second close: the proof holds, so the month closes, 現金過不足
  // moves to 雑損失 on 31 January, and the month keeps the proof.
  await app.beginClose(CLOSE_BOOKS, "2027-01", {
    sourceKinds: closeKinds,
    closeId: CLOSE_KEY,
    actor: OWNER,
  });
  const closedProof = {
    ...proof(52_000),
    balances: [
      {
        accountCode: "cash",
        subAccountCode: "drawer",
        balance: 6_800,
        basis: "next_float",
      },
      {
        accountCode: "cash",
        subAccountCode: "safe",
        balance: 52_000,
        basis: "counted",
      },
    ],
  };
  const finished = await app.finishClose(CLOSE_BOOKS, "2027-01", {
    proof: closedProof,
    closeId: CLOSE_KEY,
    actor: OWNER,
  });
  if (!finished.ok) throw new Error(`${finished.code}: ${finished.message}`);
  expect(finished.value).toMatchObject({
    state: "closed",
    closedAt: "2027-03-05T01:00:00.000Z",
    closedBy: OWNER,
    closeSourceKinds: [],
    proof: closedProof,
  });
  // The read of the month gives the balance of each sub-account at its end.
  const read = await app.readPeriod(CLOSE_BOOKS, "2027-01");
  expect(
    read.ok
      ? read.value.balances.filter((each) => each.accountCode === "cash")
      : read.code,
  ).toEqual([
    { accountCode: "cash", subAccountCode: "drawer", balance: 6_800 },
    { accountCode: "cash", subAccountCode: "safe", balance: 52_000 },
  ]);
  const january = await app.trialBalance(CLOSE_BOOKS, "2027-01");
  if (!january.ok) throw new Error(january.code);
  const closing = (code: string) =>
    january.value.rows.find((row) => row.accountCode === code)?.closing;
  expect(closing("cash_over_short")).toBe(0);
  expect(closing("miscellaneous_loss")).toBe(200);

  // Repeats: a finish, a begin and a stop of the closed month answer it or
  // refuse, and write nothing; a later entry of January is refused.
  const afterClose = await revision();
  const finishedAgain = await app.finishClose(CLOSE_BOOKS, "2027-01", {
    proof: closedProof,
    closeId: CLOSE_KEY,
    actor: OWNER,
  });
  expect(finishedAgain.ok ? finishedAgain.value : finishedAgain.code).toEqual(
    finished.value,
  );
  const beginClosed = await app.beginClose(CLOSE_BOOKS, "2027-01", {
    sourceKinds: closeKinds,
    closeId: CLOSE_KEY,
    actor: OWNER,
  });
  expect(beginClosed.ok ? beginClosed.value.state : beginClosed.code).toBe(
    "closed",
  );
  const stopClosed = await app.stopClose(CLOSE_BOOKS, "2027-01", {
    closeId: CLOSE_KEY,
    actor: OWNER,
  });
  expect(stopClosed.ok ? stopClosed.value.state : stopClosed.code).toBe(
    "period_closed",
  );
  expect(await revision()).toEqual(afterClose);
  const late = await app.post(CLOSE_BOOKS, {
    bookDate: "2027-01-29",
    source: { kind: "pantry.day_close", id: "close-0129" },
    memo: "日計 2027-01-29",
    actor: OWNER,
    lines: [cash("safe", "debit", 100), cash("drawer", "credit", 100)],
  });
  expect(late.ok ? "posted" : late.code).toBe("period_closed");

  // The export carries the proof of January, and a replay of its pages
  // gives the same digest.
  const pages = await exportAll(app, CLOSE_BOOKS);
  const end = pages.at(-1)?.end;
  expect(pages[0]!.head?.periods).toEqual([finished.value]);
  const replayed = await replayDigest(pages);
  expect(replayed).toBe(end?.digest);
  expect((await exportAll(app, CLOSE_BOOKS)).at(-1)?.end).toEqual(end);

  // February: an attempt begins its close, and its Worker stops before its
  // next call. While the attempt is live, a manual entry of February is
  // refused. Three minutes later the same entry stops the abandoned close
  // and posts; the attempt's finish then answers a month that is open.
  const abandoned = await app.beginClose(CLOSE_BOOKS, "2027-02", {
    sourceKinds: closeKinds,
    closeId: "close-attempt-abandoned",
    actor: OWNER,
  });
  expect(abandoned.ok ? abandoned.value.state : abandoned.code).toBe("closing");
  const flour = () =>
    app.post(CLOSE_BOOKS, {
      bookDate: "2027-02-25",
      source: { kind: "manual", id: "flour-0225" },
      memo: "Flour",
      actor: OWNER,
      lines: [
        line("supplies", "debit", 1_000),
        cash("drawer", "credit", 1_000),
      ],
    });
  const whileLive = await flour();
  expect(whileLive.ok ? "posted" : whileLive.code).toBe("period_closing");
  // The attempt began at 01:00:00; 01:03:01 is past its three minutes.
  await worker.setClock(CLOSE_BOOKS, "2027-03-05T01:03:01.000Z");
  const afterStale = await flour();
  if (!afterStale.ok) throw new Error(afterStale.code);
  expect(afterStale.value.bookDate).toBe("2027-02-25");
  const reopened = await app.readPeriod(CLOSE_BOOKS, "2027-02");
  expect(reopened.ok ? reopened.value.state : reopened.code).toBe("open");
  const lateFinish = await app.finishClose(CLOSE_BOOKS, "2027-02", {
    proof: { balances: [], checks: [] },
    closeId: "close-attempt-abandoned",
    actor: OWNER,
  });
  expect(lateFinish.ok ? lateFinish.value.state : lateFinish.code).toBe(
    "period_not_closing",
  );

  writeLedgerArtifact("plan-110/ledger-month-close.json", {
    status: "passed",
    refusals: {
      earlierMonthOpen: february.ok ? null : february.code,
      notEnded: march.ok ? null : march.code,
      entryWhileClosing: manual.ok ? null : manual.code,
      proofMismatch: wrong.ok ? null : wrong.message,
      finishOpenMonth: finishOpen.ok ? null : finishOpen.code,
      stopClosedMonth: stopClosed.ok ? null : stopClosed.code,
      entryAfterClose: late.ok ? null : late.code,
    },
    stoppedClosePostedNothing: true,
    abandonedClose: {
      entryWhileLive: whileLive.ok ? null : whileLive.code,
      entryAfterThreeMinutes: afterStale.value.entryId,
      monthAfter: reopened.ok ? reopened.value.state : null,
      finishOfAbandoned: lateFinish.ok ? null : lateFinish.code,
    },
    closed: finished.value,
    trialBalance: {
      cashOverShort: closing("cash_over_short"),
      miscellaneousLoss: closing("miscellaneous_loss"),
    },
    export: { entries: end?.entryCount, digest: end?.digest, replayed },
  });
}, 60_000);

test("statement lines are kept once over overlapping files, a file that does not continue is refused, one line matches many entries, and the export replays them", async () => {
  const operator = client(worker.operatorToken);
  await operator.provision(STATEMENT_BOOKS, {
    appId: "pantry",
    externalReference: "shop-statements",
  });
  const app = client(
    await ledgerAppInstallationToken(worker.operatorToken, {
      appId: "pantry",
      booksId: STATEMENT_BOOKS,
      externalReference: "shop-statements",
    }),
  );
  // 10:00 on 5 March 2027 in Tokyo: January and February have ended.
  await worker.setClock(STATEMENT_BOOKS, "2027-03-05T01:00:00.000Z");
  const bank = (side: "debit" | "credit", amount: number): LedgerLineInput => ({
    accountCode: "ordinary_deposits",
    subAccountCode: "mizuho",
    side,
    amount,
  });
  const card = (side: "debit" | "credit", amount: number): LedgerLineInput => ({
    accountCode: "other_payables",
    subAccountCode: "smbc",
    side,
    amount,
  });
  const setUp = await app.setUp(STATEMENT_BOOKS, {
    form: "company",
    businessYearStartMonth: 1,
    firstMonth: "2027-01",
    currency: "JPY",
    taxMethod: "standard",
    pack: "jp",
    opening: {
      memo: "開始残高",
      lines: [
        line("ordinary_deposits", "debit", 500_000),
        line("capital_stock", "credit", 500_000),
      ],
    },
    actor: OWNER,
  });
  expect(setUp.ok ? "set_up" : setUp.code).toBe("set_up");
  for (const sub of [
    { accountCode: "ordinary_deposits", code: "mizuho", role: "bank_account" },
    { accountCode: "other_payables", code: "smbc", role: "card" },
  ] as const) {
    const added = await app.addSubAccount(STATEMENT_BOOKS, {
      ...sub,
      nameJa: sub.code,
      nameEn: sub.code,
    });
    expect(added.ok).toBe(true);
  }
  // A card needs its closing day; a sub-account that does not exist has no
  // statements.
  const noDay = await app.setStatementAccount(STATEMENT_BOOKS, {
    accountCode: "other_payables",
    subAccountCode: "smbc",
    kind: "card",
    actor: OWNER,
  });
  expect(noDay.ok ? "set" : noDay.code).toBe("request_invalid");
  const bankAccount = await app.setStatementAccount(STATEMENT_BOOKS, {
    accountCode: "ordinary_deposits",
    subAccountCode: "mizuho",
    kind: "bank",
    columns: {
      date: "日付",
      text: "摘要",
      moneyOut: "お引出し",
      moneyIn: "お預入れ",
      amount: null,
      balance: "残高",
    },
    actor: OWNER,
  });
  expect(bankAccount.ok).toBe(true);
  const cardAccount = await app.setStatementAccount(STATEMENT_BOOKS, {
    accountCode: "other_payables",
    subAccountCode: "smbc",
    kind: "card",
    closingDay: 15,
    actor: OWNER,
  });
  expect(cardAccount.ok ? cardAccount.value.closingDay : cardAccount.code).toBe(
    15,
  );

  // Entries of February: a payment of two bills and its transfer fee, as
  // two entries that one bank line proves; rent; a card purchase.
  const post = async (
    id: string,
    bookDate: string,
    lines: LedgerLineInput[],
  ) => {
    const posted = await app.post(STATEMENT_BOOKS, {
      bookDate,
      source: { kind: "manual", id },
      memo: id,
      actor: OWNER,
      lines,
    });
    if (!posted.ok) throw new Error(posted.code);
    return posted.value.entryId;
  };
  const payment = await post("payment", "2027-02-10", [
    line("purchases", "debit", 33_000),
    bank("credit", 33_000),
  ]);
  const fee = await post("fee", "2027-02-10", [
    line("fees", "debit", 220),
    bank("credit", 220),
  ]);
  const rent = await post("rent", "2027-02-25", [
    line("rent", "debit", 110_000),
    bank("credit", 110_000),
  ]);
  const purchase = await post("card-purchase", "2027-02-12", [
    line("supplies", "debit", 4_378),
    card("credit", 4_378),
  ]);

  const documentOf = async (name: string, text: string) => {
    const added = await app.addDocument(STATEMENT_BOOKS, {
      bytes: new TextEncoder().encode(text),
      contentType: "text/csv",
      fileName: name,
      kind: "bank_file",
      actor: OWNER,
    });
    if (!added.ok) throw new Error(added.code);
    return added.value.documentId;
  };
  const first = await documentOf("mizuho-1.csv", "first");
  const second = await documentOf("mizuho-2.csv", "second");
  const wrong = await documentOf("mizuho-wrong.csv", "wrong");
  const bankLine = (
    date: string,
    text: string,
    amount: number,
    balance: number,
  ) => ({
    date,
    text,
    amount,
    balance,
  });
  const firstLines = [
    bankLine("2027-02-03", "ATM ご入金", 20_000, 520_000),
    bankLine("2027-02-10", "振込 ヒナタデイリー", -33_220, 486_780),
  ];
  const firstFile = await app.addStatementLines(STATEMENT_BOOKS, {
    accountCode: "ordinary_deposits",
    subAccountCode: "mizuho",
    month: "2027-02",
    documentId: first,
    actor: OWNER,
    lines: firstLines,
  });
  if (!firstFile.ok) throw new Error(firstFile.code);
  expect([firstFile.value.added, firstFile.value.known]).toEqual([2, 0]);

  // A second file over the same dates adds only its new lines, and the
  // same file again adds none and writes nothing.
  const secondLines = [
    ...firstLines,
    bankLine("2027-02-25", "振込 キヨスミビル", -110_000, 376_780),
    bankLine("2027-02-26", "ATM ご入金", 20_000, 396_780),
  ];
  const secondFile = await app.addStatementLines(STATEMENT_BOOKS, {
    accountCode: "ordinary_deposits",
    subAccountCode: "mizuho",
    month: "2027-02",
    documentId: second,
    actor: OWNER,
    lines: secondLines,
  });
  if (!secondFile.ok) throw new Error(secondFile.code);
  expect([secondFile.value.added, secondFile.value.known]).toEqual([2, 2]);
  const revision = async () =>
    (await testSql(STATEMENT_BOOKS, "SELECT revision FROM ledger_life")).rows;
  const before = await revision();
  const again = await app.addStatementLines(STATEMENT_BOOKS, {
    accountCode: "ordinary_deposits",
    subAccountCode: "mizuho",
    month: "2027-02",
    documentId: second,
    actor: OWNER,
    lines: secondLines,
  });
  expect(
    again.ok ? [again.value.added, again.value.known] : again.code,
  ).toEqual([0, 4]);
  expect(await revision()).toEqual(before);

  // A file whose first new line does not continue from the kept balance is
  // refused and adds nothing; so is a file whose lines do not add up.
  const gap = await app.addStatementLines(STATEMENT_BOOKS, {
    accountCode: "ordinary_deposits",
    subAccountCode: "mizuho",
    month: "2027-02",
    documentId: wrong,
    actor: OWNER,
    lines: [bankLine("2027-02-27", "振込 スクエア", 9_700, 500_000)],
  });
  expect(gap.ok ? "added" : gap.code).toBe("statement_lines_invalid");
  const sums = await app.addStatementLines(STATEMENT_BOOKS, {
    accountCode: "ordinary_deposits",
    subAccountCode: "mizuho",
    month: "2027-02",
    documentId: wrong,
    actor: OWNER,
    lines: [
      bankLine("2027-02-27", "振込 スクエア", 9_700, 406_480),
      bankLine("2027-02-28", "振込 スクエア", 1_000, 999_999),
    ],
  });
  expect(sums.ok ? "added" : sums.code).toBe("statement_lines_invalid");
  const stored = await testSql(
    STATEMENT_BOOKS,
    "SELECT COUNT(*) AS lines FROM ledger_statement_line",
  );
  expect(stored.rows).toEqual([{ lines: 4 }]);
  // The unique index is the second guard: an insert of a kept line fails.
  const duplicate = await testSql(
    STATEMENT_BOOKS,
    "INSERT INTO ledger_statement_line (line_id, seq, account_code, sub_account_code, line_date, amount, text, balance, place, document_id, actor_kind, actor_id, added_at) SELECT 'stl_copy', 99, account_code, sub_account_code, line_date, amount, text, balance, place, document_id, actor_kind, actor_id, added_at FROM ledger_statement_line WHERE seq = 1",
  );
  expect(duplicate.ok).toBe(false);
  const change = await testSql(
    STATEMENT_BOOKS,
    "UPDATE ledger_statement_line SET amount = 1 WHERE seq = 1",
  );
  expect(change.error).toContain("ledger_row_immutable");

  // One line matches two entries: the payment and its fee. A match past the
  // line's amount is refused; a repeat of the key adds nothing.
  const transfer = secondFile.value.lines[1]!;
  const rentLine = secondFile.value.lines[2]!;
  const matched = await app.linkStatementMatch(STATEMENT_BOOKS, {
    requestKey: "match:transfer",
    actor: OWNER,
    links: [
      { lineId: transfer.lineId, entryId: payment, amount: 33_000 },
      { lineId: transfer.lineId, entryId: fee, amount: 220 },
    ],
  });
  expect(matched.ok ? matched.value.matches.length : matched.code).toBe(2);
  const repeat = await app.linkStatementMatch(STATEMENT_BOOKS, {
    requestKey: "match:transfer",
    actor: OWNER,
    links: [
      { lineId: transfer.lineId, entryId: payment, amount: 33_000 },
      { lineId: transfer.lineId, entryId: fee, amount: 220 },
    ],
  });
  expect(repeat.ok ? repeat.value : repeat.code).toEqual(
    matched.ok ? matched.value : null,
  );
  const over = await app.linkStatementMatch(STATEMENT_BOOKS, {
    requestKey: "match:transfer-over",
    actor: OWNER,
    links: [{ lineId: transfer.lineId, entryId: rent, amount: 1 }],
  });
  expect(over.ok ? "linked" : over.code).toBe("statement_match_exceeds_line");
  const offAccount = await app.linkStatementMatch(STATEMENT_BOOKS, {
    requestKey: "match:card-entry",
    actor: OWNER,
    links: [{ lineId: rentLine.lineId, entryId: purchase, amount: 4_378 }],
  });
  expect(offAccount.ok ? "linked" : offAccount.code).toBe(
    "statement_entry_invalid",
  );
  const rentMatch = await app.linkStatementMatch(STATEMENT_BOOKS, {
    requestKey: "match:rent",
    actor: OWNER,
    links: [{ lineId: rentLine.lineId, entryId: rent, amount: 110_000 }],
  });
  expect(rentMatch.ok).toBe(true);

  // The statement of February: its files, its balances and each match. A
  // reversal of the fee opens the line again.
  const february = await app.listStatementLines(STATEMENT_BOOKS, {
    accountCode: "ordinary_deposits",
    subAccountCode: "mizuho",
    month: "2027-02",
  });
  if (!february.ok) throw new Error(february.code);
  expect(february.value.imports.map((each) => each.addedCount)).toEqual([2, 2]);
  expect([
    february.value.openingBalance,
    february.value.closingBalance,
  ]).toEqual([null, 396_780]);
  expect(february.value.lines.map((each) => each.matchedAmount)).toEqual([
    0, 33_220, 110_000, 0,
  ]);
  const reversed = await app.reverse(STATEMENT_BOOKS, fee, {
    requestKey: "reverse-fee",
    actor: OWNER,
  });
  expect(reversed.ok).toBe(true);
  const open = await app.listStatementLines(STATEMENT_BOOKS, {
    unmatched: true,
  });
  if (!open.ok) throw new Error(open.code);
  expect(
    open.value.lines.map((each) => [each.date, each.matchedAmount]),
  ).toEqual([
    ["2027-02-03", 0],
    ["2027-02-10", 33_000],
    ["2027-02-26", 0],
  ]);

  // A card: the balance of its cycle is the sum of its lines from the day
  // after the last closing day; a new cycle starts from 0.
  const cardFile = await documentOf("smbc.csv", "card");
  const cardLines = await app.addStatementLines(STATEMENT_BOOKS, {
    accountCode: "other_payables",
    subAccountCode: "smbc",
    month: "2027-02",
    documentId: cardFile,
    actor: OWNER,
    lines: [
      bankLine("2027-01-20", "カッパバシドウグテン", 8_800, 8_800),
      bankLine("2027-02-12", "AMAZON.CO.JP", 4_378, 13_178),
      bankLine("2027-02-20", "マルヤマストア", 2_640, 2_640),
    ],
  });
  if (!cardLines.ok) throw new Error(cardLines.code);
  const purchaseLine = cardLines.value.lines[1]!;
  const cardMatch = await app.linkStatementMatch(STATEMENT_BOOKS, {
    requestKey: "match:card",
    actor: OWNER,
    links: [{ lineId: purchaseLine.lineId, entryId: purchase, amount: 4_378 }],
  });
  expect(cardMatch.ok).toBe(true);
  const cycle = await app.listStatementLines(STATEMENT_BOOKS, {
    accountCode: "other_payables",
    subAccountCode: "smbc",
    month: "2027-02",
  });
  if (!cycle.ok) throw new Error(cycle.code);
  expect([
    cycle.value.from,
    cycle.value.to,
    cycle.value.closingBalance,
  ]).toEqual(["2027-01-16", "2027-02-15", 13_178]);
  const cardMoved = await app.setStatementAccount(STATEMENT_BOOKS, {
    accountCode: "other_payables",
    subAccountCode: "smbc",
    kind: "card",
    closingDay: 10,
    actor: OWNER,
  });
  expect(cardMoved.ok ? "set" : cardMoved.code).toBe(
    "statement_account_has_lines",
  );

  // A close proof may date a figure inside its month, such as a card on its
  // closing day; a figure that differs on that day stops the finish.
  await app.closePeriod(STATEMENT_BOOKS, "2027-01", { actor: OWNER });
  const begun = await app.beginClose(STATEMENT_BOOKS, "2027-02", {
    sourceKinds: ["month_close"],
    closeId: CLOSE_KEY,
    actor: OWNER,
  });
  expect(begun.ok ? begun.value.state : begun.code).toBe("closing");
  const cardFigure = (balance: number) => ({
    accountCode: "other_payables",
    subAccountCode: "smbc",
    balance,
    basis: "statement",
    date: "2027-02-15",
  });
  const wrongCard = await app.finishClose(STATEMENT_BOOKS, "2027-02", {
    proof: { balances: [cardFigure(-13_178)], checks: [] },
    closeId: CLOSE_KEY,
    actor: OWNER,
  });
  expect(wrongCard.ok ? "closed" : wrongCard.code).toBe("close_proof_mismatch");
  const finished = await app.finishClose(STATEMENT_BOOKS, "2027-02", {
    proof: {
      balances: [
        {
          accountCode: "ordinary_deposits",
          subAccountCode: "mizuho",
          balance: -143_000,
          basis: "statement",
        },
        cardFigure(-4_378),
      ],
      checks: [],
    },
    closeId: CLOSE_KEY,
    actor: OWNER,
  });
  expect(finished.ok ? finished.value.state : finished.code).toBe("closed");

  // The export carries the accounts, the files, each line with its matches
  // (the reversed one too), and a replay of its pages gives its digest.
  const pages = await exportAll(app, STATEMENT_BOOKS);
  const end = pages.at(-1)?.end;
  expect(pages[0]!.head?.statementAccounts.map((each) => each.kind)).toEqual([
    "bank",
    "card",
  ]);
  expect(pages[0]!.head?.statementImports).toHaveLength(3);
  const exported = pages.flatMap((page) => page.statementLines);
  expect(exported.map((each) => each.matches.length)).toEqual([
    0, 2, 1, 0, 0, 1, 0,
  ]);
  expect(end?.statementLineCount).toBe(7);
  const replayed = await replayDigest(pages);
  expect(replayed).toBe(end?.digest);
  expect((await exportAll(app, STATEMENT_BOOKS)).at(-1)?.end).toEqual(end);

  writeLedgerArtifact("plan-110/ledger-statements.json", {
    status: "passed",
    files: {
      first: [firstFile.value.added, firstFile.value.known],
      second: [secondFile.value.added, secondFile.value.known],
      again: [0, 4],
    },
    refusals: {
      cardWithoutClosingDay: noDay.ok ? null : noDay.code,
      gap: gap.ok ? null : gap.code,
      unbalanced: sums.ok ? null : sums.code,
      overMatch: over.ok ? null : over.code,
      entryOffAccount: offAccount.ok ? null : offAccount.code,
      closingDayWithLines: cardMoved.ok ? null : cardMoved.code,
      cardFigure: wrongCard.ok ? null : wrongCard.message,
    },
    oneLineManyEntries: matched.ok ? matched.value.matches : null,
    february: {
      closingBalance: february.value.closingBalance,
      openAfterReversal: open.value.lines.map((each) => each.lineId),
    },
    card: {
      from: cycle.value.from,
      to: cycle.value.to,
      closingBalance: cycle.value.closingBalance,
    },
    export: {
      statementLines: end?.statementLineCount,
      digest: end?.digest,
      replayed,
    },
  });
}, 60_000);

/**
 * The digest of an export from its pages alone, by the rule of the spec: a
 * chain from the schema and the head over each entry, then each document,
 * then each statement line.
 */
async function replayDigest(pages: readonly LedgerExportPage[]) {
  let chain = await sha256Hex(
    `ledger.export.v8\n${canonicalJson(pages[0]!.head)}`,
  );
  for (const each of [
    ...pages.flatMap((page) => page.entries),
    ...pages.flatMap((page) => page.documents),
    ...pages.flatMap((page) => page.statementLines),
  ])
    chain = await sha256Hex(`${chain}\n${canonicalJson(each)}`);
  return chain;
}

/** Each page of the export of a set of books. */
async function exportAll(app: LedgerClient, booksId: string) {
  const pages: LedgerExportPage[] = [];
  let cursor: string | undefined;
  do {
    const page = await app.exportBooks(booksId, cursor);
    if (!page.ok) throw new Error(`The export failed: ${page.code}`);
    pages.push(page.value);
    cursor = page.value.nextCursor ?? undefined;
  } while (cursor !== undefined);
  return pages;
}
