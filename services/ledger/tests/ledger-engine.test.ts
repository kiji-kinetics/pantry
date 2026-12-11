// The journey of the ledger engine alone (Plan 110, proof 1): a shop outside
// Japan with the `plain` pack, its own chart and Australian dollars, and no
// Pantry code. It runs the built Worker and talks HTTP through the client.
// The artifact is output/plan-110/ledger-engine.json.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import {
  LedgerClient,
  ledgerAppInstallationToken,
} from "@kiji-kinetics/ledger-client";
import type {
  LedgerActor,
  LedgerLineInput,
} from "@kiji-kinetics/ledger-contracts";
import { afterAll, beforeAll, expect, test } from "vitest";

import {
  startLedgerTestWorker,
  type LedgerTestWorker,
} from "./ledger-test-worker.ts";

const BASE = "https://ledger.test";
const OWNER: LedgerActor = { kind: "person", id: "person_owner" };
const BOOKS = "books_engine_journey";
const OTHER_BOOKS = "books_engine_other";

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
  const response = await worker.fetch(
    new Request(`${BASE}/__test/books/${booksId}/sql`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${worker.operatorToken}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ statement }),
    }),
  );
  return (await response.json()) as {
    ok: boolean;
    error?: string;
    rows?: unknown[];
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

  const setUp = await app.setUp(BOOKS, {
    form: "sole_proprietor",
    businessYearStartMonth: 7,
    firstMonth: "2026-07",
    currency: "AUD",
    taxMethod: "standard",
    pack: "plain",
    retainedEarningsAccountCode: "capital",
    accounts: [
      { code: "cash", nameJa: "現金", nameEn: "Cash", kind: "asset" },
      { code: "bank", nameJa: "預金", nameEn: "Bank", kind: "asset" },
      {
        code: "capital",
        nameJa: "元入金",
        nameEn: "Owner's capital",
        kind: "equity",
      },
      { code: "sales", nameJa: "売上", nameEn: "Sales", kind: "revenue" },
      { code: "rent", nameJa: "家賃", nameEn: "Rent", kind: "expense" },
    ],
    subAccounts: [
      {
        accountCode: "bank",
        code: "everyday",
        nameJa: "普通",
        nameEn: "Everyday",
        role: "bank_account",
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
  });
  expect(setUp.ok && setUp.value.state).toBe("set_up");
  const state =
    setUp.ok && setUp.value.state === "set_up" ? setUp.value : undefined;
  expect(state?.taxCategories.map((each) => each.code)).toEqual(["none"]);

  const sale = await app.post(BOOKS, {
    bookDate: "2026-07-03",
    source: { kind: "corner.sale_day", id: "2026-07-03" },
    memo: "Sales of 3 July",
    actor: OWNER,
    lines: [line("cash", "debit", 12_500), line("sales", "credit", 12_500)],
  });
  expect(sale.ok).toBe(true);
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
  expect(again.ok ? "posted" : again.code).toBe("source_already_posted");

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

  // The correction: a reversal, then a replacement for the same source.
  const reversal = await app.reverse(BOOKS, saleEntry!.entryId, {
    actor: OWNER,
    memo: "Wrong total",
  });
  expect(reversal.ok && reversal.value.lines.map((each) => each.side)).toEqual([
    "credit",
    "debit",
  ]);
  const second = await app.reverse(BOOKS, saleEntry!.entryId, { actor: OWNER });
  expect(second.ok ? "reversed" : second.code).toBe("entry_already_reversed");
  const replacement = await app.post(BOOKS, {
    bookDate: "2026-07-03",
    source: { kind: "corner.sale_day", id: "2026-07-03" },
    memo: "Sales of 3 July, corrected",
    actor: OWNER,
    replacesEntryId: saleEntry!.entryId,
    lines: [line("cash", "debit", 12_000), line("sales", "credit", 12_000)],
  });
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

  const july = await app.trialBalance(BOOKS, "2026-07");
  const august2 = await app.trialBalance(BOOKS, "2026-08");
  const ledger = await app.accountLedger(BOOKS, "cash", "2026-07");
  expect(july.ok && july.value.debitTotal).toBe(
    july.ok ? july.value.creditTotal : -1,
  );
  const julyRows = july.ok ? july.value.rows : [];
  // The sale and its reversal give zero; the replacement stays.
  expect(julyRows.find((row) => row.accountCode === "sales")).toEqual({
    accountCode: "sales",
    opening: 0,
    debit: 12_500,
    credit: 24_500,
    closing: 12_000,
  });
  expect(julyRows.find((row) => row.accountCode === "cash")?.closing).toBe(
    62_000,
  );
  expect(ledger.ok && ledger.value.rows.map((row) => row.balance)).toEqual([
    50_000, 62_500, 50_000, 62_000,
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

  // The end of the books: the operator erases the object and its files.
  const erased = await operator.erase(BOOKS);
  expect(erased).toEqual({
    ok: true,
    value: { booksId: BOOKS, erasedFiles: 1 },
  });
  const gone = await operator.readBooks(BOOKS);
  expect(gone.ok ? "found" : gone.code).toBe("books_not_found");
  const goneFile = await operator.readDocumentFile(BOOKS, documentId);
  expect(goneFile.ok ? "found" : goneFile.code).toBe("books_not_found");

  writeArtifact("plan-110/ledger-engine.json", {
    status: "passed",
    pack: "plain",
    currency: "AUD",
    refusals: {
      unbalanced: "entry_unbalanced",
      secondFirstEntry: "source_already_posted",
      secondReversal: "entry_already_reversed",
      secondReplacement: "entry_already_replaced",
      closedMonth: "period_closed",
      foreignToken: "unauthorized",
      triggerUpdate: update.error,
      triggerDelete: remove.error,
    },
    failedSetUp: failedSetUp.ok ? null : failedSetUp.code,
    trialBalanceJuly: julyRows,
    trialBalanceNextYear: nextRows,
    pagedMonth: { entries: listed.size, firstPage: 500 },
    cashLedgerJuly: ledger.ok ? ledger.value : null,
    sharedDocument: shared.ok ? shared.value : null,
    erasure: erased.ok ? erased.value : null,
  });
}, 60_000);

function writeArtifact(path: string, value: unknown): void {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
  const target = join(root, "output", path);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, `${JSON.stringify(value, null, 2)}\n`);
}
