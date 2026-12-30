// Plan 110 phase 1: the books of a shop in the ledger engine, through Pantry.
// The owner sets up the books with an opening entry; a setup whose opening
// does not balance keeps nothing in the engine. The owner posts a manual
// entry, and a second send of the same request posts nothing. An operator
// reads no books. The Portal chat agent reads an entry and proposes its
// reversal on a card; nothing changes until the owner confirms it, and an
// operator cannot confirm it. An entry edited in place on the page becomes
// its reversal and a corrected entry that replaces it, one time for one
// save; the agent proposes the same correction on a card. A receipt that the
// owner adds waits as a row of the journal with its file; the confirm posts it
// with the file as its document, one time, and a row that is not for the shop
// is set aside. A setup that stopped before the engine made the books shows
// the setup again and goes on with the same books. The purge of an
// Organisation with set-up books does not start: the books are legal records,
// and the owner has not answered after the archive (phase 4,
// books-month-pack.test.ts). The model answers from a
// script and only chooses the tool call: product code reads the books, stages
// the card and posts the reversal.
import { env } from "cloudflare:workers";
import { expect, it } from "vitest";
import { LedgerClient } from "@kiji-kinetics/ledger-client";
import { ledgerEntryStatus } from "@kiji-kinetics/ledger-contracts";
import { parseBooksDocumentView } from "@kiji-kinetics/area-books-contract/ui/books-view";

import { writeArtifact } from "./bake-support";
import {
  addReceipt,
  books,
  documentFile,
  draftOf,
  entryId,
  month,
  row,
  toolValue,
  view,
} from "./books-support";
import { installMemoryFixture, joinMember } from "./memory-support";
import {
  agentKnowsTheEnd,
  decideOperation,
  waitingOperations,
} from "./operation-support";
import { archiveAsOwner, deleteAndRunPurge } from "./purge-support";
import { requireOrganisationExecutionScope } from "../organisation-execution-fixture";
import {
  installScriptedModel,
  lastScriptedOutput,
  scriptedChat,
  type ScriptedTools,
} from "./scripted-agent-support";

const OPENING = [
  { accountCode: "ordinary_deposits", side: "debit", amount: 3_000_000 },
  { accountCode: "capital_stock", side: "credit", amount: 3_000_000 },
];

const RENT = {
  bookDate: "2026-11-25",
  memo: "Rent of December",
  lines: [
    { accountCode: "rent", side: "debit", amount: 150_000 },
    { accountCode: "ordinary_deposits", side: "credit", amount: 150_000 },
  ],
};

const ELECTRICITY = {
  bookDate: "2026-11-28",
  memo: "Electricity of November",
  lines: [
    { accountCode: "utilities", side: "debit", amount: 8_520 },
    { accountCode: "ordinary_deposits", side: "credit", amount: 8_520 },
  ],
};

const WATER = {
  bookDate: "2026-11-27",
  memo: "Water of November",
  lines: [
    { accountCode: "utilities", side: "debit", amount: 8_800 },
    { accountCode: "ordinary_deposits", side: "credit", amount: 8_800 },
  ],
};

it(
  "sets up the books, posts a manual entry one time, refuses an operator, and reverses an entry only after the owner confirms the agent's card",
  { timeout: 300_000 },
  async (): Promise<void> => {
    const fixture = await installMemoryFixture();
    const { author: owner, viewer } = fixture;
    const operator = await joinMember(
      fixture.organisationId,
      "books-operator",
      "operator",
    );

    // 1. No books yet. An operator and a viewer read none. A setup that
    //    stopped after the binding, before the engine made the books, shows
    //    the setup form again.
    expect(await view(fixture, owner)).toEqual({ state: "not_set_up" });
    for (const person of [operator, viewer])
      expect((await books(fixture, person, "GET", "")).status).not.toBe(200);
    const stoppedBooksId = `books_${"0".repeat(31)}1`;
    const scope = await requireOrganisationExecutionScope(
      env,
      fixture.organisationId,
    );
    await scope.database
      .prepare(
        "INSERT INTO books_binding (organisation_id, books_id, created_at, created_by_user_id) VALUES (?, ?, ?, ?)",
      )
      .bind(fixture.organisationId, stoppedBooksId, Date.now(), owner.userId)
      .run();
    expect(await view(fixture, owner)).toEqual({ state: "not_set_up" });

    // 2. A setup whose opening entry does not balance keeps nothing: the
    //    engine rolls the chart and the books row back with the opening.
    const unbalanced = await books(fixture, owner, "POST", "/setup", {
      ...setup(),
      openingLines: [OPENING[0], { ...OPENING[1], amount: 2_999_000 }],
    });
    expect(unbalanced).toMatchObject({
      status: 422,
      body: { error: "entry_unbalanced" },
    });
    expect(await view(fixture, owner)).toEqual({ state: "not_set_up" });

    // 3. The setup with a balanced opening entry works on the same books.
    const setUp = await books(fixture, owner, "POST", "/setup", setup());
    expect(setUp.status, JSON.stringify(setUp.body)).toBe(200);
    // A repeat of the same setup, after a lost answer, answers the books.
    const setUpAgain = await books(fixture, owner, "POST", "/setup", setup());
    expect(setUpAgain).toEqual(setUp);
    const ready = await view(fixture, owner);
    // The setup went on with the books of the stopped setup.
    expect(ready.state === "set_up" && ready.books.booksId).toBe(
      stoppedBooksId,
    );
    if (ready.state !== "set_up") throw new Error("The books are not set up");
    expect(ready.books).toMatchObject({
      form: "company",
      businessYearStartMonth: 4,
      firstMonth: "2026-04",
      currency: "JPY",
      pack: "jp",
      retainedEarningsAccountCode: "retained_earnings",
    });
    expect(ready.accounts.map((account) => account.code)).toEqual(
      expect.arrayContaining(["cash", "sales", "rent", "retained_earnings"]),
    );

    // 4. A manual entry posts one time for one request; an entry that does
    //    not balance is refused; an operator posts none.
    const key = `books-rent-${crypto.randomUUID()}`;
    const rent = await books(fixture, owner, "POST", "/entries", RENT, key);
    const again = await books(fixture, owner, "POST", "/entries", RENT, key);
    expect(rent.status, JSON.stringify(rent.body)).toBe(200);
    const rentEntryId = entryId(rent.body);
    expect(entryId(again.body)).toBe(rentEntryId);
    const wrong = await books(fixture, owner, "POST", "/entries", {
      ...RENT,
      lines: [RENT.lines[0], { ...RENT.lines[1], amount: 149_000 }],
    });
    expect(wrong).toMatchObject({
      status: 422,
      body: { error: "entry_unbalanced" },
    });
    const byOperator = await books(fixture, operator, "POST", "/entries", RENT);
    expect(byOperator.status).not.toBe(200);
    // A different request under a used key is refused.
    const conflict = await books(
      fixture,
      owner,
      "POST",
      "/entries",
      { ...RENT, memo: "Rent of January" },
      key,
    );
    expect(conflict).toMatchObject({
      status: 409,
      body: { error: "idempotency_key_conflict" },
    });
    const november = await month(fixture, owner, "2026-11");
    expect(november.entries.map((entry) => entry.entryId)).toEqual([
      rentEntryId,
    ]);
    expect(row(november, "ordinary_deposits")).toEqual({
      accountCode: "ordinary_deposits",
      opening: 3_000_000,
      debit: 0,
      credit: 150_000,
      closing: 2_850_000,
    });
    expect(november.entries[0]?.lines[0]).toMatchObject({
      accountCode: "rent",
      taxCategory: "purchase_10",
      taxAmount: 13_636,
    });

    // 5. The agent reads the books as the page shows them, and proposes the
    //    reversal of the rent on a card. Nothing changes until the owner
    //    confirms it; an operator cannot confirm it.
    const journey = installScriptedModel(scripts(rentEntryId));
    await scriptedChat(fixture, owner, "READBOOKS");
    const agentRead = toolValue(lastScriptedOutput(journey, "READBOOKS"));
    expect(agentRead).toMatchObject({
      entries: [
        {
          entryId: rentEntryId,
          memo: RENT.memo,
          status: "live",
          reversedByEntryId: null,
        },
      ],
    });
    const chat = await scriptedChat(fixture, owner, "REVERSERENT");
    expect(lastScriptedOutput(journey, "REVERSERENT")).toContain(
      "operation_staged",
    );
    const [card, ...otherCards] = await waitingOperations(fixture, owner);
    if (card === undefined) throw new Error("No card waits for the owner");
    expect(otherCards).toEqual([]);
    expect(card).toMatchObject({
      operation: "ledger_entry.reverse",
      level: 2,
      title: { en: "Reverse an entry of the books", ja: "仕訳を取り消す" },
      facts: [
        { label: { en: "Date" }, after: "2026-11-25" },
        { label: { en: "Memo" }, after: "Rent of December", written: true },
        { label: { en: "Total" }, after: "¥150,000" },
        {
          label: { en: "Reason" },
          after: "Paid twice by mistake",
          written: true,
        },
      ],
    });
    expect((await month(fixture, owner, "2026-11")).entries).toHaveLength(1);
    const byStaff = await decideOperation(fixture, operator, card, "allow");
    expect(byStaff.status).toBe(404);
    expect((await month(fixture, owner, "2026-11")).entries).toHaveLength(1);
    const confirmed = await decideOperation(fixture, owner, card, "allow");
    expect(confirmed.status, JSON.stringify(confirmed.body)).toBe(200);
    await agentKnowsTheEnd(owner, chat);

    // 6. The month keeps the rent and its reversal; the bank is whole again.
    const after = await month(fixture, owner, "2026-11");
    const reversal = after.entries.find(
      (entry) => entry.reversesEntryId === rentEntryId,
    );
    expect(reversal).toMatchObject({
      memo: "Paid twice by mistake",
      // A reversal has the source of its entry.
      source: after.entries.find((entry) => entry.entryId === rentEntryId)
        ?.source,
      actor: { kind: "person", id: owner.userId },
    });
    expect(row(after, "ordinary_deposits")).toMatchObject({
      debit: 150_000,
      credit: 150_000,
      closing: 3_000_000,
    });
    expect(row(after, "rent")).toMatchObject({ closing: 0 });
    expect(after.trialBalance.debitTotal).toBe(after.trialBalance.creditTotal);

    // 7. Only a live entry can be reversed. On the page, a second reversal
    //    of the rent and a reversal of the reversal are refused, and the
    //    month stays as it was. The agent makes no card for them.
    const reverseAgain = await books(
      fixture,
      owner,
      "POST",
      `/entries/${rentEntryId}/reverse`,
      { memo: "Paid twice by mistake" },
      crypto.randomUUID(),
    );
    const reverseReversal = await books(
      fixture,
      owner,
      "POST",
      `/entries/${reversal!.entryId}/reverse`,
      { memo: "Undo the correction" },
      crypto.randomUUID(),
    );
    expect([
      [reverseAgain.status, reverseAgain.body],
      [reverseReversal.status, reverseReversal.body],
    ]).toMatchObject([
      [409, { ok: false, error: "entry_already_reversed" }],
      [409, { ok: false, error: "entry_is_reversal" }],
    ]);
    expect((await month(fixture, owner, "2026-11")).entries).toHaveLength(2);
    await scriptedChat(fixture, owner, "REVERSEAGAIN");
    expect(lastScriptedOutput(journey, "REVERSEAGAIN")).toContain(
      "already reversed",
    );

    // 8. A card that waits while a person reverses the same entry on the
    //    page: its confirmation says that the entry is reversed already, and
    //    nothing changes. A repeat of the page's request answers its
    //    reversal.
    const water = await books(fixture, owner, "POST", "/entries", WATER);
    const waterEntryId = entryId(water.body);
    const waterJourney = installScriptedModel({
      REVERSEWATER: {
        tool: "ledger_entry_reverse",
        args: {
          entryId: waterEntryId,
          reason: "The bill was for another shop",
        },
        ask: [],
      },
    });
    const waterChat = await scriptedChat(fixture, owner, "REVERSEWATER");
    expect(lastScriptedOutput(waterJourney, "REVERSEWATER")).toContain(
      "operation_staged",
    );
    const [waterCard] = await waitingOperations(fixture, owner);
    if (waterCard === undefined) throw new Error("No card waits");
    const pageKey = `books-water-${crypto.randomUUID()}`;
    const onPage = await books(
      fixture,
      owner,
      "POST",
      `/entries/${waterEntryId}/reverse`,
      { memo: "Sent to us by mistake" },
      pageKey,
    );
    const onPageAgain = await books(
      fixture,
      owner,
      "POST",
      `/entries/${waterEntryId}/reverse`,
      { memo: "Sent to us by mistake" },
      pageKey,
    );
    expect(onPage.status, JSON.stringify(onPage.body)).toBe(200);
    expect(entryId(onPageAgain.body)).toBe(entryId(onPage.body));
    const staleConfirm = await decideOperation(
      fixture,
      owner,
      waterCard,
      "allow",
    );
    const staleAnswer = JSON.stringify(staleConfirm.body);
    expect(staleConfirm.status, staleAnswer).toBe(409);
    expect(staleAnswer).toContain("entry_already_reversed");
    await agentKnowsTheEnd(owner, waterChat);
    expect(
      (await month(fixture, owner, "2026-11")).entries.filter(
        (entry) => entry.reversesEntryId === waterEntryId,
      ),
    ).toHaveLength(1);

    // 9. An entry edited in place on the page: the save posts the reversal
    //    of the entry and the corrected entry, which has the same source
    //    and replaces it. A repeat of the save posts nothing more; a second
    //    save of the replaced entry and an operator's save are refused. The
    //    trial balance counts only the corrected amount.
    const electricity = await books(
      fixture,
      owner,
      "POST",
      "/entries",
      ELECTRICITY,
      `books-power-${crypto.randomUUID()}`,
    );
    const electricityId = entryId(electricity.body);
    const correction = {
      reason: "The bill was 8,250, not 8,520",
      bookDate: "2026-11-28",
      memo: "Electricity of November",
      lines: [
        { accountCode: "utilities", side: "debit", amount: 8_250 },
        { accountCode: "ordinary_deposits", side: "credit", amount: 8_250 },
      ],
    };
    const saveKey = `books-fix-${crypto.randomUUID()}`;
    const saved = await books(
      fixture,
      owner,
      "POST",
      `/entries/${electricityId}/correct`,
      correction,
      saveKey,
    );
    const savedAgain = await books(
      fixture,
      owner,
      "POST",
      `/entries/${electricityId}/correct`,
      correction,
      saveKey,
    );
    expect(saved.status, JSON.stringify(saved.body)).toBe(200);
    expect(entryId(savedAgain.body)).toBe(entryId(saved.body));
    const savedTwice = await books(
      fixture,
      owner,
      "POST",
      `/entries/${electricityId}/correct`,
      { ...correction, reason: "Another try" },
      `books-fix-${crypto.randomUUID()}`,
    );
    const savedByOperator = await books(
      fixture,
      operator,
      "POST",
      `/entries/${electricityId}/correct`,
      correction,
      `books-fix-${crypto.randomUUID()}`,
    );
    expect([savedTwice.status, savedTwice.body]).toMatchObject([
      409,
      { ok: false, error: "entry_already_reversed" },
    ]);
    expect(savedByOperator.status).not.toBe(200);
    const corrected = await month(fixture, owner, "2026-11");
    const first = corrected.entries.find(
      (entry) => entry.entryId === electricityId,
    );
    const replacement = corrected.entries.find(
      (entry) => entry.replacesEntryId === electricityId,
    );
    expect(
      corrected.entries.filter(
        (entry) => entry.reversesEntryId === electricityId,
      ),
    ).toHaveLength(1);
    expect(first === undefined ? null : ledgerEntryStatus(first)).toBe(
      "replaced",
    );
    expect(replacement).toMatchObject({
      entryId: entryId(saved.body),
      source: first?.source,
      memo: "Electricity of November",
      lines: [
        expect.objectContaining({ accountCode: "utilities", amount: 8_250 }),
        expect.objectContaining({
          accountCode: "ordinary_deposits",
          amount: 8_250,
        }),
      ],
    });
    // The water was reversed in step 8, so only the corrected bill counts.
    expect(row(corrected, "utilities")?.closing).toBe(8_250);

    // 10. The agent proposes a correction on a card, as an edit on the page
    //     does. Nothing changes until the owner confirms it; then the books
    //     get the reversal and the corrected entry, which replaces the
    //     entry. A corrected entry can be corrected again.
    const correctedId = entryId(saved.body);
    const fixJourney = installScriptedModel({
      CORRECTPOWER: {
        tool: "ledger_entry_correct",
        args: {
          entryId: correctedId,
          reason: "The bill was 8,205",
          bookDate: "2026-11-28",
          memo: "Electricity of November",
          registrationNumber: "keep",
          lines: [
            agentLine("utilities", "debit", 8_205),
            agentLine("ordinary_deposits", "credit", 8_205),
          ],
          keepEntryTax: true,
        },
        ask: [],
      },
    });
    const fixChat = await scriptedChat(fixture, owner, "CORRECTPOWER");
    expect(lastScriptedOutput(fixJourney, "CORRECTPOWER")).toContain(
      "operation_staged",
    );
    const [fixCard] = await waitingOperations(fixture, owner);
    if (fixCard === undefined) throw new Error("No card waits");
    expect(fixCard).toMatchObject({
      operation: "ledger_entry.correct",
      level: 2,
      title: { en: "Correct an entry of the books" },
      facts: [
        { label: { en: "Date" }, before: "2026-11-28", after: "2026-11-28" },
        { label: { en: "Memo" }, written: true },
        { label: { en: "Total of the entry before" }, after: "¥8,250" },
        { label: { en: "Reason" }, after: "The bill was 8,205", written: true },
        { label: { en: "Debit" }, after: { en: "Utilities · ¥8,205" } },
        {
          label: { en: "Credit" },
          after: { en: "Ordinary deposits · ¥8,205" },
        },
        { label: { en: "Total" }, after: "¥8,205" },
      ],
    });
    const beforeConfirm = await month(fixture, owner, "2026-11");
    expect(
      beforeConfirm.entries.some(
        (entry) => entry.replacesEntryId === correctedId,
      ),
    ).toBe(false);
    const fixConfirmed = await decideOperation(
      fixture,
      owner,
      fixCard,
      "allow",
    );
    expect(fixConfirmed.status, JSON.stringify(fixConfirmed.body)).toBe(200);
    await agentKnowsTheEnd(owner, fixChat);
    const afterFix = await month(fixture, owner, "2026-11");
    const agentReplacement = afterFix.entries.find(
      (entry) => entry.replacesEntryId === correctedId,
    );
    expect(agentReplacement?.lines.map((line) => line.amount)).toEqual([
      8_205, 8_205,
    ]);
    expect(row(afterFix, "utilities")?.closing).toBe(8_205);

    // 11. Add a receipt: the file becomes a document of the books and a row
    //     that waits in the journal of its date. The same file a second time
    //     adds nothing, and a viewer adds none (an operator may: the Register
    //     route, in books-receipts.test.ts).
    const added = await addReceipt(fixture, owner, RECEIPT_PNG, "2026-11-29");
    expect(added.status, JSON.stringify(added.body)).toBe(200);
    const receipt = draftOf(added.body);
    const documentId = receipt.documentIds[0] ?? "";
    expect(receipt).toMatchObject({
      state: "waiting",
      version: 1,
      bookDate: "2026-11-29",
      source: { kind: "receipt", id: documentId },
      actor: { kind: "person", id: owner.userId },
    });
    const addedAgain = await addReceipt(
      fixture,
      owner,
      RECEIPT_PNG,
      "2026-11-29",
    );
    expect(draftOf(addedAgain.body).draftId).toBe(receipt.draftId);
    const addedByViewer = await addReceipt(
      fixture,
      viewer,
      OTHER_RECEIPT_PNG,
      "2026-11-29",
    );
    expect(addedByViewer.status).not.toBe(200);
    expect(
      (await month(fixture, owner, "2026-11")).drafts.map(
        (draft) => draft.draftId,
      ),
    ).toEqual([receipt.draftId]);
    // The page shows the file from its bytes, as the engine stored them.
    const facts = await books(
      fixture,
      owner,
      "GET",
      `/documents/${documentId}`,
    );
    const document = parseBooksDocumentView(facts.body);
    if (!document.ok) throw new Error(JSON.stringify(facts.body));
    expect(document.value).toMatchObject({
      kind: "receipt_photo",
      fileName: "receipt.png",
      contentType: "image/png",
      byteSize: RECEIPT_PNG.byteLength,
      entryIds: [],
    });
    const file = await documentFile(fixture, owner, documentId);
    expect(file.status).toBe(200);
    expect(file.headers.get("content-type")).toBe("image/png");
    expect(file.headers.get("content-disposition")).toBe("attachment");
    expect(new Uint8Array(await file.arrayBuffer())).toEqual(RECEIPT_PNG);
    expect((await documentFile(fixture, operator, documentId)).status).not.toBe(
      200,
    );

    // 12. The agent reads what waits, as the page shows it.
    const draftsJourney = installScriptedModel({
      READDRAFTS: {
        tool: "ledger_read",
        args: {
          view: "drafts",
          month: null,
          accountCode: null,
          sourceKind: null,
          sourceId: null,
          from: null,
          to: null,
          minAmount: null,
          maxAmount: null,
          counterparty: null,
        },
        ask: [],
      },
    });
    await scriptedChat(fixture, owner, "READDRAFTS");
    expect(
      toolValue(lastScriptedOutput(draftsJourney, "READDRAFTS")),
    ).toMatchObject({
      drafts: [
        {
          draftId: receipt.draftId,
          bookDate: "2026-11-29",
          documentCount: 1,
          addedBy: "person",
        },
      ],
    });

    // 13. The owner fills in the row and confirms it. A confirm of a version
    //     that the row no longer has, and lines that do not balance, change
    //     nothing. The confirm posts the entry with the file as its document
    //     and the owner as its confirmer; a repeat posts nothing more.
    const confirmation = {
      version: 1,
      bookDate: "2026-11-29",
      memo: "Milk for the café",
      lines: [
        {
          accountCode: "purchases",
          taxCategory: "purchase_8_reduced",
          side: "debit",
          amount: 1_280,
        },
        {
          accountCode: "cash",
          subAccountCode: "drawer",
          side: "credit",
          amount: 1_280,
        },
      ],
    };
    const confirmPath = `/drafts/${receipt.draftId}/confirm`;
    const stale = await books(fixture, owner, "POST", confirmPath, {
      ...confirmation,
      version: 2,
    });
    expect(stale).toMatchObject({
      status: 409,
      body: { error: "decision_stale" },
    });
    const unbalancedRow = await books(fixture, owner, "POST", confirmPath, {
      ...confirmation,
      lines: [
        confirmation.lines[0],
        { ...confirmation.lines[1], amount: 1_200 },
      ],
    });
    expect(unbalancedRow).toMatchObject({
      status: 422,
      body: { error: "entry_unbalanced" },
    });
    expect((await month(fixture, owner, "2026-11")).drafts).toHaveLength(1);
    const confirmedByOperator = await books(
      fixture,
      operator,
      "POST",
      confirmPath,
      confirmation,
    );
    expect(confirmedByOperator.status).not.toBe(200);
    const rowConfirmed = await books(
      fixture,
      owner,
      "POST",
      confirmPath,
      confirmation,
    );
    expect(rowConfirmed.status, JSON.stringify(rowConfirmed.body)).toBe(200);
    const postedRow = draftOf(rowConfirmed.body);
    expect(postedRow).toMatchObject({
      state: "posted",
      decidedBy: { kind: "person", id: owner.userId },
    });
    const confirmedAgain = await books(
      fixture,
      owner,
      "POST",
      confirmPath,
      confirmation,
    );
    expect(draftOf(confirmedAgain.body).entryId).toBe(postedRow.entryId);
    const withReceipt = await month(fixture, owner, "2026-11");
    expect(withReceipt.drafts).toEqual([]);
    const receiptEntries = withReceipt.entries.filter(
      (entry) => entry.source.kind === "receipt",
    );
    expect(receiptEntries).toHaveLength(1);
    expect(receiptEntries[0]).toMatchObject({
      entryId: postedRow.entryId,
      memo: "Milk for the café",
      source: { kind: "receipt", id: documentId },
      actor: { kind: "person", id: owner.userId },
      confirmer: { kind: "person", id: owner.userId },
      documentIds: [documentId],
      lines: [
        {
          accountCode: "purchases",
          taxCategory: "purchase_8_reduced",
          taxAmount: 94,
          amount: 1_280,
        },
        { accountCode: "cash", subAccountCode: "drawer", amount: 1_280 },
      ],
    });
    const provedBy = parseBooksDocumentView(
      (await books(fixture, owner, "GET", `/documents/${documentId}`)).body,
    );
    expect(provedBy.ok ? provedBy.value.entryIds : null).toEqual([
      postedRow.entryId,
    ]);

    // 14. A receipt that is not for the shop is set aside: its row stops
    //     waiting, its file stays, and a confirm of it is refused.
    const second = draftOf(
      (await addReceipt(fixture, owner, OTHER_RECEIPT_PNG, "2026-11-30")).body,
    );
    const dismissed = await books(
      fixture,
      owner,
      "POST",
      `/drafts/${second.draftId}/dismiss`,
      { version: 1, reason: "Not for the shop" },
    );
    expect(dismissed.status, JSON.stringify(dismissed.body)).toBe(200);
    expect(draftOf(dismissed.body)).toMatchObject({
      state: "dismissed",
      dismissReason: "Not for the shop",
      entryId: null,
    });
    expect((await month(fixture, owner, "2026-11")).drafts).toEqual([]);
    expect(
      (
        await books(
          fixture,
          owner,
          "GET",
          `/documents/${second.documentIds[0] ?? ""}`,
        )
      ).status,
    ).toBe(200);
    const confirmSetAside = await books(
      fixture,
      owner,
      "POST",
      `/drafts/${second.draftId}/confirm`,
      { ...confirmation, memo: "Not for the shop" },
    );
    expect(confirmSetAside).toMatchObject({
      status: 409,
      body: { error: "draft_not_waiting" },
    });

    // 15. The export of the books runs in pages. Between two pages, the
    //     owner's form sends the rent of step 4 again under its key: the
    //     repeat changes nothing, so the next page reads on. A new entry
    //     changes the books, and the next page is stale.
    const booksId = ready.books.booksId;
    const operatorClient = new LedgerClient({
      fetcher: env.LEDGER,
      baseUrl: "https://pantry-ledger",
      token: env.LEDGER_SERVICE_TOKEN ?? "",
    });
    const firstPage = await operatorClient.exportBooks(booksId);
    if (!firstPage.ok || firstPage.value.nextCursor === null)
      throw new Error(`The export has one page: ${JSON.stringify(firstPage)}`);
    const cursor = firstPage.value.nextCursor;
    const rentAgain = await books(
      fixture,
      owner,
      "POST",
      "/entries",
      RENT,
      key,
    );
    expect(entryId(rentAgain.body)).toBe(rentEntryId);
    const secondPage = await operatorClient.exportBooks(booksId, cursor);
    expect(secondPage.ok, JSON.stringify(secondPage)).toBe(true);
    const newEntry = await books(
      fixture,
      owner,
      "POST",
      "/entries",
      { ...RENT, memo: "Rent of the store room" },
      `books-store-${crypto.randomUUID()}`,
    );
    expect(newEntry.status, JSON.stringify(newEntry.body)).toBe(200);
    const stalePage = await operatorClient.exportBooks(booksId, cursor);
    expect(stalePage.ok ? null : stalePage.code).toBe("export_stale");
    // A path segment that does not decode matches no route, on the Books
    // routes and on the engine: not found, not a server error.
    const badPath = await books(fixture, owner, "GET", "/entries/%E0%A4%A");
    expect(badPath.status).toBe(404);
    const badEnginePath = await env.LEDGER.fetch(
      `https://pantry-ledger/v1/books/${booksId}/entries/%E0%A4%A`,
      {
        headers: {
          authorization: `Bearer ${env.LEDGER_SERVICE_TOKEN ?? ""}`,
        },
      },
    );
    expect(badEnginePath.status).toBe(404);

    // 16. The owner archives and deletes the Organisation, but the purge
    //     does not start: its books are set up, and they are legal records
    //     until the owner answers after the archive. The books and their
    //     files stay.
    const subject = {
      organisationId: fixture.organisationId,
      userId: owner.userId,
    };
    await archiveAsOwner(subject);
    const purge = await deleteAndRunPurge(subject);
    expect(purge).toBe("pending_purge");
    const kept = await operatorClient.readBooks(booksId);
    expect(kept.ok && kept.value.state).toBe("set_up");

    await writeArtifact("plan-110/ledger-core.json", {
      booksId,
      export: {
        afterRepeat: secondPage.ok ? "next page" : secondPage.code,
        afterNewEntry: stalePage.ok ? "next page" : stalePage.code,
      },
      malformedPath: { books: badPath.status, engine: badEnginePath.status },
      refusals: {
        unbalancedSetup: "entry_unbalanced",
        unbalancedEntry: "entry_unbalanced",
        operatorPost: byOperator.status,
        operatorConfirm: byStaff.status,
        secondReversal: reverseAgain.body,
        reversalOfReversal: reverseReversal.body,
        otherRequestUnderKey: conflict.body,
        cardAfterPageReversal: staleAnswer,
        secondCorrection: savedTwice.body,
        operatorCorrection: savedByOperator.status,
      },
      correction: {
        entryId: electricityId,
        replacement: replacement?.entryId,
        statusOfFirst: first === undefined ? null : ledgerEntryStatus(first),
        utilitiesClosing: row(corrected, "utilities")?.closing,
        agentCard: { title: fixCard.title, facts: fixCard.facts },
        agentReplacement: agentReplacement?.entryId,
        utilitiesClosingAfterAgent: row(afterFix, "utilities")?.closing,
      },
      receipt: {
        draftId: receipt.draftId,
        documentId,
        viewerAdd: addedByViewer.status,
        operatorConfirm: confirmedByOperator.status,
        stale: stale.body,
        unbalanced: unbalancedRow.body,
        entry: receiptEntries[0],
        setAside: dismissed.body,
        confirmSetAside: confirmSetAside.body,
      },
      card: { title: card.title, facts: card.facts },
      trialBalanceAfterReversal: after.trialBalance,
      entries: after.entries.map((entry) => ({
        entryId: entry.entryId,
        memo: entry.memo,
        reversesEntryId: entry.reversesEntryId,
      })),
      purgeHeldWithBooks: purge === "pending_purge",
    });
  },
);

/** A photo of one pixel: the engine keeps any bytes of an allowed type. */
const RECEIPT_PNG = Uint8Array.from(
  atob(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  ),
  (char) => char.charCodeAt(0),
);
const OTHER_RECEIPT_PNG = Uint8Array.from([...RECEIPT_PNG, 0]);

/** One line as the agent gives it: the books fill in the tax. */
function agentLine(accountCode: string, side: string, amount: number) {
  return {
    accountCode,
    subAccountCode: null,
    side,
    amount,
    taxCategory: null,
    taxAmount: null,
    invoiceState: null,
    memo: null,
  };
}

function setup() {
  return {
    form: "company",
    businessYearStartMonth: 4,
    firstMonth: "2026-04",
    taxMethod: "standard",
    openingMemo: "Opening balances",
    openingLines: OPENING,
  };
}

function scripts(rentEntryId: string): ScriptedTools {
  return {
    READBOOKS: {
      tool: "ledger_read",
      args: {
        view: "entries",
        month: "2026-11",
        accountCode: null,
        sourceKind: null,
        sourceId: null,
        from: null,
        to: null,
        minAmount: null,
        maxAmount: null,
        counterparty: null,
      },
      ask: ["books.ledger.read"],
    },
    REVERSERENT: {
      tool: "ledger_entry_reverse",
      args: { entryId: rentEntryId, reason: "Paid twice by mistake" },
      ask: ["books.entry.reverse"],
    },
    REVERSEAGAIN: {
      tool: "ledger_entry_reverse",
      args: { entryId: rentEntryId, reason: "Paid twice by mistake" },
      ask: [],
    },
  };
}
