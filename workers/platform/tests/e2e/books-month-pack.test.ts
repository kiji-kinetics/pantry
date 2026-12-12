// Plan 110 phase 4: the pack of a month and the archive of the books. The
// owner sets up the books and posts the last month: a day of sales of five
// lines, a refund on a later day whose memo starts with "=", a rent entry and
// its reversal, and a receipt photo with its document. The kitchen discarded
// three eggs in that month, at a standing price. The month closes.
// The pack of the closed month is one ZIP file: the journal has one row for
// each line, the five rows of the day share one entry number, the debits and
// the credits equal the trial balance, the refund's memo runs no formula, the
// document is the same bytes under its SHA-256, and the waste list has the
// discard with its cost. An operator and a viewer get no pack. The chat
// agent of the owner names the pack and sends no file. Then the owner
// archives the shop: the delete is refused, and the purge of day 30 waits,
// until the owner answers after the archive; after the answer, the delete
// goes on and the purge erases the books in the engine. The ZIP file is an artifact, so `unzip -t` and any
// reader can check it.
import { env, exports } from "cloudflare:workers";
import { expect, it } from "vitest";
import { LedgerClient } from "@kiji-kinetics/ledger-client";
import {
  ledgerLocalDate,
  type LedgerEntry,
} from "@kiji-kinetics/ledger-contracts";
import { organisationLedger } from "@kiji-kinetics/area-books-contract/server/ledger-access";
import { sha256Hex } from "@kiji-kinetics/std";
import type { CostsOverview } from "@kiji-kinetics/kitchen-control-api";

import {
  openCountedItem,
  openCounterShop,
  writeArtifact,
} from "./bake-support";
import {
  addReceipt,
  books,
  confirm,
  entryId,
  month,
  photo,
  toolValue,
  view,
} from "./books-support";
import { commerceHeaders } from "./commerce-support";
import { fetchCosts, readPortalCosts } from "./costs-support";
import { controlBase, send } from "./device-fleet-support";
import { installMemoryFixture, joinMember } from "./memory-support";
import { archiveAsOwner, deleteAndRunPurge } from "./purge-support";
import {
  installScriptedModel,
  lastScriptedOutput,
  scriptedChat,
} from "./scripted-agent-support";
import { runScheduledOnboardingReconciliation } from "../../src/onboarding-reconciliation-runner";
import { requireOrganisationExecutionScope } from "../organisation-execution-fixture";

const EGGS = "inventory_pack_eggs";

it(
  "packs a closed month as one ZIP file with the journal, the trial balance, the documents and the waste, and holds the delete until the owner answers after the archive",
  { timeout: 300_000 },
  async (): Promise<void> => {
    const fixture = await installMemoryFixture();
    const { author: owner, viewer, organisationId } = fixture;
    const operator = await joinMember(
      organisationId,
      "pack-operator",
      "operator",
    );
    const shop = await openCounterShop(organisationId, owner.userId);

    // The last month on the clock of the books: it has ended, so it closes.
    const today = ledgerLocalDate(new Date().toISOString(), "Asia/Tokyo");
    const closedMonth = previousMonth(today.slice(0, 7));

    // 1. The books start in the last month, with the opening balances.
    const setUp = await books(fixture, owner, "POST", "/setup", {
      form: "company",
      businessYearStartMonth: 4,
      firstMonth: closedMonth,
      taxMethod: "standard",
      openingMemo: "Opening balances",
      openingLines: [
        { accountCode: "ordinary_deposits", side: "debit", amount: 3_000_000 },
        { accountCode: "capital_stock", side: "credit", amount: 3_000_000 },
      ],
    });
    expect(setUp.status, JSON.stringify(setUp.body)).toBe(200);
    const ready = await view(fixture, owner);
    if (ready.state !== "set_up") throw new Error("The books are not set up");
    const booksId = ready.books.booksId;

    // 2. The month: a day of sales of five lines, a refund on a later day,
    //    a rent entry and its reversal, and a receipt with its photo.
    const day = await post(fixture, owner, {
      bookDate: `${closedMonth}-05`,
      memo: "Sales of the 5th",
      lines: [
        {
          accountCode: "cash",
          subAccountCode: "drawer",
          side: "debit",
          amount: 5_500,
        },
        { accountCode: "accounts_receivable", side: "debit", amount: 10_800 },
        {
          accountCode: "sales",
          subAccountCode: "counter",
          side: "credit",
          amount: 5_500,
          taxCategory: "sales_10",
        },
        {
          accountCode: "sales",
          subAccountCode: "counter",
          side: "credit",
          amount: 5_400,
          taxCategory: "sales_8_reduced",
          memo: "Takeaway",
        },
        {
          accountCode: "sales",
          subAccountCode: "online",
          side: "credit",
          amount: 5_400,
          taxCategory: "sales_8_reduced",
        },
      ],
    });
    const refund = await post(fixture, owner, {
      bookDate: `${closedMonth}-20`,
      memo: "=Refund of the 5th",
      lines: [
        {
          accountCode: "sales",
          subAccountCode: "counter",
          side: "debit",
          amount: 1_100,
          taxCategory: "sales_return_10",
        },
        {
          accountCode: "cash",
          subAccountCode: "drawer",
          side: "credit",
          amount: 1_100,
        },
      ],
    });
    const rent = await post(fixture, owner, {
      bookDate: `${closedMonth}-25`,
      memo: "Rent of the next month",
      lines: [
        { accountCode: "rent", side: "debit", amount: 150_000 },
        { accountCode: "ordinary_deposits", side: "credit", amount: 150_000 },
      ],
    });
    const reversed = await books(
      fixture,
      owner,
      "POST",
      `/entries/${rent}/reverse`,
      { memo: "Paid twice by mistake" },
      crypto.randomUUID(),
    );
    expect(reversed.status, JSON.stringify(reversed.body)).toBe(200);
    const receiptPhoto = photo(2_480, 3_508, 7);
    const added = await addReceipt(
      fixture,
      owner,
      receiptPhoto,
      `${closedMonth}-10`,
    );
    expect(added.status, JSON.stringify(added.body)).toBe(200);
    const receipt: LedgerEntry = await confirm(
      fixture,
      owner,
      (added.body as { draftId: string }).draftId,
      {
        bookDate: `${closedMonth}-10`,
        memo: "Paper bags",
        counterparty: "Tsubame Paper",
        amount: 2_200,
        credit: { accountCode: "cash", subAccountCode: "drawer" },
      },
    );

    // 3. The kitchen discarded three eggs in the month, and the eggs have a
    //    standing price of 180 yen for a pack of six.
    await openCountedItem(shop.merchantId, {
      inventoryItemId: EGGS,
      positionId: "position_pack_eggs_cafe",
      merchantCode: "PACK-EGGS",
      name: "Eggs",
      category: "ingredient",
    });
    const costs: CostsOverview = await readPortalCosts(
      owner,
      fixture.paths.organisation,
    );
    const priced = await fetchCosts(owner, fixture.paths.organisation, "POST", {
      merchantRevision: costs.merchantRevision,
      requestedAt: new Date().toISOString(),
      inventoryItemId: EGGS,
      expectedEntryRevision: null,
      currency: "JPY",
      packQuantity: 6,
      packUnit: "each",
      packPriceMinor: 180,
      supplierId: null,
      bulkTier: null,
      notes: "Standing price",
    });
    expect(priced.status, await priced.clone().text()).toBe(200);
    const discarded = await env.COMMERCE.fetch(
      `http://commerce.test/v1/admin/merchants/${shop.merchantId}/test-fixture`,
      {
        method: "POST",
        headers: {
          authorization: "Bearer commerce-e2e-token",
          "content-type": "application/json",
        },
        body: JSON.stringify({
          kind: "past_stock_movements",
          movements: [
            {
              inventoryItemId: EGGS,
              kind: "waste",
              pieces: 3,
              at: `${closedMonth}-15T09:05:00.000Z`,
            },
          ],
        }),
      },
    );
    expect(discarded.status, await discarded.clone().text()).toBe(200);

    // 4. The month closes (the close of the Books page is phase 7).
    const pantryLedger = await organisationLedger(env, organisationId, booksId);
    if (pantryLedger === null) throw new Error("No ledger client");
    const closed = await pantryLedger.closePeriod(booksId, closedMonth, {
      actor: { kind: "person", id: owner.userId },
    });
    expect(closed.ok, JSON.stringify(closed)).toBe(true);
    const monthView = await month(fixture, owner, closedMonth);

    // 5. The pack of the closed month: one ZIP file.
    const download = await packOf(organisationId, owner.session, closedMonth);
    expect(download.status).toBe(200);
    expect(download.headers.get("content-type")).toBe("application/zip");
    expect(download.headers.get("content-disposition")).toBe(
      `attachment; filename="books-${closedMonth}.zip"`,
    );
    const zip = new Uint8Array(await download.arrayBuffer());
    const files = readZip(zip);
    const documentPaths = [...files.keys()].filter((path) =>
      path.startsWith("documents/"),
    );
    expect([...files.keys()].slice(0, 4)).toEqual([
      "journal.csv",
      "trial-balance.csv",
      "documents.csv",
      "waste.csv",
    ]);
    expect(documentPaths).toHaveLength(1);

    // The journal: one row for each line, in book order, with a BOM and CRLF.
    const journalText = text(files, "journal.csv");
    expect(journalText.startsWith("﻿")).toBe(true);
    expect(journalText.endsWith("\r\n")).toBe(true);
    const journal = csvRows(journalText);
    const header = journal[0]!;
    const column = (name: string) => header.indexOf(name);
    const rows = journal.slice(1);
    const entries = [day, refund, rent, receipt.entryId];
    expect(rows).toHaveLength(2 + 5 + 2 + 2 + 2 + 2);
    const dayRows = rows.filter((row) => row[column("仕訳ID")] === day);
    expect(dayRows.map((row) => row[column("行")])).toEqual([
      "1",
      "2",
      "3",
      "4",
      "5",
    ]);
    expect(new Set(dayRows.map((row) => row[column("伝票番号")])).size).toBe(1);
    const sum = (name: string) =>
      rows.reduce((total, row) => total + Number(row[column(name)] || "0"), 0);
    expect(sum("借方金額")).toBe(monthView.trialBalance.debitTotal);
    expect(sum("貸方金額")).toBe(monthView.trialBalance.creditTotal);
    expect(sum("借方金額")).toBe(sum("貸方金額"));
    const refundRow = rows.find((row) => row[column("仕訳ID")] === refund)!;
    expect(refundRow[column("摘要")]).toBe("'=Refund of the 5th");
    expect(refundRow[column("税区分")]).toBe("課税売上返還 10%");
    const rentRow = rows.find((row) => row[column("仕訳ID")] === rent)!;
    expect(rentRow[column("状態")]).toBe("取消済み");
    const reversalRow = rows.find(
      (row) => row[column("取消対象")] === rentRow[column("伝票番号")],
    )!;
    expect(reversalRow[column("状態")]).toBe("取消仕訳");

    // The trial balance file has the totals of the month's view.
    const balance = csvRows(text(files, "trial-balance.csv"));
    expect(balance.at(-1)?.slice(1, 6)).toEqual([
      "合計",
      "",
      "",
      String(monthView.trialBalance.debitTotal),
      String(monthView.trialBalance.creditTotal),
    ]);

    // The document is the photo, under its SHA-256, on the row of its entry.
    const documentRows = csvRows(text(files, "documents.csv"));
    const documentRow = documentRows[1]!;
    const documentPath = documentPaths[0]!;
    expect(documentRows).toHaveLength(2);
    expect(documentRow[documentRows[0]!.indexOf("ファイル")]).toBe(
      documentPath,
    );
    expect(documentRow[documentRows[0]!.indexOf("SHA-256")]).toBe(
      await sha256Hex(receiptPhoto),
    );
    expect(documentRow[documentRows[0]!.indexOf("取引先")]).toBe(
      "Tsubame Paper",
    );
    expect(files.get(documentPath)).toEqual(receiptPhoto);

    // The waste list: the discard with its standing cost, and no entry.
    const waste = csvRows(text(files, "waste.csv"));
    expect(waste).toHaveLength(2);
    expect(waste[1]!.slice(1, 7)).toEqual([
      "Eggs",
      "3",
      "個",
      "廃棄",
      "90",
      "標準の仕入単価",
    ]);
    expect(
      rows.some((row) => row[column("勘定科目コード")] === "waste_loss"),
    ).toBe(false);

    // 6. A second pack of the closed month has the same files.
    const again = readZip(
      new Uint8Array(
        await (
          await packOf(organisationId, owner.session, closedMonth)
        ).arrayBuffer(),
      ),
    );
    for (const path of ["journal.csv", "trial-balance.csv", "documents.csv"])
      expect(text(again, path)).toBe(text(files, path));

    // 7. An operator and a viewer get no pack.
    for (const person of [operator, viewer])
      expect(
        (await packOf(organisationId, person.session, closedMonth)).status,
      ).not.toBe(200);

    // 8. The owner's chat agent names the pack and sends no file.
    const chat = installScriptedModel({
      EXPORTMONTH: {
        tool: "books_month_export",
        args: { month: closedMonth },
        ask: ["books.ledger.read"],
      },
    });
    await scriptedChat(fixture, owner, "EXPORTMONTH");
    const agentPack = toolValue(lastScriptedOutput(chat, "EXPORTMONTH"));
    expect(agentPack).toMatchObject({
      month: closedMonth,
      state: "closed",
      entryCount: 6,
      lineCount: rows.length,
      documentCount: 1,
      files: [
        "journal.csv",
        "trial-balance.csv",
        "documents.csv",
        "waste.csv",
        "documents/",
      ],
    });

    // 9. The archive. The delete waits for the owner's answer, also before
    //    the archive; the archive belongs to the owner alone.
    const deleteBefore = await send(
      controlBase(organisationId),
      owner.session,
      "DELETE",
      {},
    );
    expect(deleteBefore).toMatchObject({
      status: 409,
      body: { error: "books_archive_required" },
    });
    const subject = { organisationId, userId: owner.userId };
    await archiveAsOwner(subject);
    // The pack of each month still downloads in the archive, waste and all.
    const archived = await packOf(organisationId, owner.session, closedMonth);
    expect(archived.status, await archived.clone().text()).toBe(200);
    const archivedFiles = readZip(new Uint8Array(await archived.arrayBuffer()));
    expect(text(archivedFiles, "waste.csv")).toBe(text(files, "waste.csv"));
    expect(text(archivedFiles, "journal.csv")).toBe(text(files, "journal.csv"));
    const archive = await books(fixture, owner, "GET", "/archive");
    expect(archive).toMatchObject({
      status: 200,
      body: { state: "set_up", release: null },
    });
    for (const person of [operator, viewer])
      expect((await books(fixture, person, "GET", "/archive")).status).not.toBe(
        200,
      );
    const deleteArchived = await send(
      controlBase(organisationId),
      owner.session,
      "DELETE",
      {},
    );
    expect(deleteArchived).toMatchObject({
      status: 409,
      body: { error: "books_archive_required" },
    });
    // The purge of day 30 after the archive waits too: the books stay. The
    //    journey moves the purge date of the archive to now, so the run that
    //    follows is due.
    const regional = await requireOrganisationExecutionScope(
      env,
      organisationId,
    );
    await regional.database
      .prepare(
        "UPDATE organisation_onboarding SET purge_after = ? WHERE organisation_id = ?",
      )
      .bind(Date.now() - 1, organisationId)
      .run();
    await runScheduledOnboardingReconciliation(env, Date.now());
    const operatorClient = new LedgerClient({
      fetcher: env.LEDGER,
      baseUrl: "https://pantry-ledger",
      token: env.LEDGER_SERVICE_TOKEN ?? "",
    });
    const kept = await operatorClient.readBooks(booksId);
    expect(kept.ok && kept.value.state).toBe("set_up");

    // 10. The owner answers; a repeat keeps the first answer. The delete
    //     then goes on, and the purge erases the books and their files in
    //     the engine.
    const answered = await books(fixture, owner, "POST", "/archive/release", {
      release: "downloaded",
    });
    expect(answered).toMatchObject({
      status: 200,
      body: { state: "set_up", release: { release: "downloaded" } },
    });
    const repeated = await books(fixture, owner, "POST", "/archive/release", {
      release: "kept_elsewhere",
    });
    expect(repeated.body).toEqual(answered.body);
    expect(await deleteAndRunPurge(subject)).toBe("purged");
    const erased = await operatorClient.readBooks(booksId);
    expect(erased.ok ? "kept" : erased.code).toBe("books_erased");

    const written = await env.JOURNEY_ARTIFACTS.fetch(
      `http://artifacts/plan-110/books-month-pack-${closedMonth}.zip`,
      { method: "PUT", body: zip },
    );
    expect(written.status).toBe(200);
    await writeArtifact("plan-110/books-month-pack.json", {
      month: closedMonth,
      zip: `books-month-pack-${closedMonth}.zip`,
      zipBytes: zip.length,
      files: [...files.keys()],
      journalRows: rows.length,
      entries,
      trialBalance: {
        debitTotal: monthView.trialBalance.debitTotal,
        creditTotal: monthView.trialBalance.creditTotal,
      },
      refundMemoCell: refundRow[column("摘要")],
      document: { path: documentPath, sha256: await sha256Hex(receiptPhoto) },
      waste: waste[1],
      refusals: {
        operatorPack: (
          await packOf(organisationId, operator.session, closedMonth)
        ).status,
        deleteBeforeAnswer: deleteArchived.body,
        purgeOfDay30BeforeAnswer: kept.ok ? kept.value.state : kept.code,
      },
      agentPack,
      answer: answered.body,
      booksAfterPurge: erased.ok ? "kept" : erased.code,
    });
  },
);

async function post(
  fixture: Parameters<typeof books>[0],
  person: Parameters<typeof books>[1],
  body: unknown,
): Promise<string> {
  const posted = await books(
    fixture,
    person,
    "POST",
    "/entries",
    body,
    crypto.randomUUID(),
  );
  expect(posted.status, JSON.stringify(posted.body)).toBe(200);
  return entryId(posted.body);
}

function packOf(
  organisationId: string,
  session: Parameters<typeof commerceHeaders>[0],
  value: string,
): Promise<Response> {
  return exports.default.fetch(
    `${controlBase(organisationId)}/books/months/${value}/pack`,
    { headers: commerceHeaders(session) },
  );
}

function previousMonth(value: string): string {
  const [year, number] = value.split("-").map(Number) as [number, number];
  return number === 1
    ? `${year - 1}-12`
    : `${year}-${String(number - 1).padStart(2, "0")}`;
}

/** The stored files of a ZIP file, by the central directory, in its order. */
function readZip(bytes: Uint8Array): Map<string, Uint8Array> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  const end = bytes.length - 22;
  expect(view.getUint32(end, true)).toBe(0x06054b50);
  const count = view.getUint16(end + 10, true);
  let at = view.getUint32(end + 16, true);
  const files = new Map<string, Uint8Array>();
  for (let index = 0; index < count; index += 1) {
    expect(view.getUint32(at, true)).toBe(0x02014b50);
    expect(view.getUint16(at + 10, true)).toBe(0);
    const size = view.getUint32(at + 24, true);
    const nameLength = view.getUint16(at + 28, true);
    const local = view.getUint32(at + 42, true);
    const name = new TextDecoder().decode(
      bytes.subarray(at + 46, at + 46 + nameLength),
    );
    const start =
      local +
      30 +
      view.getUint16(local + 26, true) +
      view.getUint16(local + 28, true);
    files.set(name, bytes.slice(start, start + size));
    at += 46 + nameLength;
  }
  return files;
}

function text(files: Map<string, Uint8Array>, path: string): string {
  const bytes = files.get(path);
  if (bytes === undefined) throw new Error(`No ${path} in the pack`);
  // Keep the byte order mark: the file must start with it. A byte that is
  // not UTF-8 fails the read.
  return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(
    bytes,
  );
}

/** The rows of a CSV file with fields in quotes, after its BOM. */
function csvRows(value: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  const body = value.replace(/^﻿/u, "");
  for (let index = 0; index < body.length; index += 1) {
    const char = body[index]!;
    if (quoted) {
      if (char === '"' && body[index + 1] === '"') {
        field += '"';
        index += 1;
      } else if (char === '"') quoted = false;
      else field += char;
    } else if (char === '"') quoted = true;
    else if (char === ",") {
      row.push(field);
      field = "";
    } else if (char === "\r" && body[index + 1] === "\n") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
      index += 1;
    } else field += char;
  }
  return rows;
}
