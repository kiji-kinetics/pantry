import { expect, it } from "vitest";
import { newConversationId } from "@kiji-kinetics/control-api";
import {
  parseLedgerDocumentList,
  type LedgerDocumentList,
} from "@kiji-kinetics/ledger-contracts";
import { parseBooksDocumentView } from "@kiji-kinetics/area-books-contract/ui/books-view";

import { writeArtifact } from "./bake-support";
import {
  addReceipt,
  books,
  booksDate,
  confirm,
  draftOf,
  month,
  postedEntry,
  photo,
  toolValue,
  view,
} from "./books-support";
import {
  installMemoryFixture,
  joinMember,
  post,
  type Member,
  type MemoryFixture,
} from "./memory-support";
import {
  installScriptedModel,
  lastScriptedOutput,
  scriptedChat,
} from "./scripted-agent-support";

it(
  "adds receipts with who paid, marks a small or late photo as a copy, posts No receipt with its invoice state, and finds a receipt by date, amount and counterparty",
  { timeout: 300_000 },
  async (): Promise<void> => {
    const fixture = await installMemoryFixture();
    const { author: owner, viewer } = fixture;
    const admin = await joinMember(
      fixture.organisationId,
      "books-admin",
      "admin",
    );
    const operator = await joinMember(
      fixture.organisationId,
      "books-register",
      "operator",
    );
    const now = new Date();
    const today = booksDate(now);
    const late = booksDate(
      new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 5, 3)),
    );
    const setUp = await books(fixture, owner, "POST", "/setup", {
      form: "company",
      businessYearStartMonth: 4,
      firstMonth: booksDate(
        new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 12, 1)),
      ).slice(0, 7),
      taxMethod: "standard",
      openingMemo: "Opening balances",
      openingLines: [
        {
          accountCode: "cash",
          subAccountCode: "drawer",
          side: "debit",
          amount: 50_000,
        },
        { accountCode: "capital_stock", side: "credit", amount: 50_000 },
      ],
    });
    expect(setUp.status, JSON.stringify(setUp.body)).toBe(200);

    const fromRegister = await addReceipt(
      fixture,
      operator,
      photo(2_000, 2_000, 1),
      today,
      "drawer",
    );
    expect(fromRegister.status, JSON.stringify(fromRegister.body)).toBe(200);
    const registerRow = draftOf(fromRegister.body);
    const registerDocument = registerRow.documentIds[0] ?? "";
    expect(registerRow).toMatchObject({
      state: "waiting",
      actor: { kind: "person", id: operator.userId },
      lines: [
        { side: "debit", accountCode: null, amount: null },
        { side: "credit", accountCode: "suspense_payments", amount: null },
      ],
    });
    const operatorReads = await Promise.all(
      [
        "",
        `/months/${today.slice(0, 7)}`,
        `/documents/${registerDocument}`,
        `/documents?from=${today}`,
      ].map(
        async (path) => (await books(fixture, operator, "GET", path)).status,
      ),
    );
    expect(operatorReads.every((status) => status !== 200)).toBe(true);
    const viewerAdd = await addReceipt(
      fixture,
      viewer,
      photo(2_000, 2_000, 9),
      today,
      "drawer",
    );
    expect(viewerAdd.status).not.toBe(200);

    const adminRow = draftOf(
      (await addReceipt(fixture, admin, photo(1, 1, 2), today, "me")).body,
    );
    const adminCredit = adminRow.lines[1];
    expect(adminCredit).toMatchObject({
      side: "credit",
      accountCode: "other_payables",
    });
    expect(adminCredit?.subAccountCode).toMatch(/^member-/u);
    const chart = await view(fixture, owner);
    if (chart.state !== "set_up") throw new Error("The books are not set up");
    const memberAccount = chart.accounts
      .find((account) => account.code === "other_payables")
      ?.subAccounts.find((sub) => sub.code === adminCredit?.subAccountCode);
    expect(memberAccount?.role).toBe("person");
    const ownerRow = draftOf(
      (await addReceipt(fixture, owner, photo(2_000, 2_000, 3), today, "me"))
        .body,
    );
    expect(ownerRow.lines[1]).toMatchObject({
      side: "credit",
      accountCode: "officer_loans",
      subAccountCode: null,
    });

    const registerEntry = await confirm(fixture, owner, registerRow.draftId, {
      bookDate: today,
      memo: "Piping bags",
      counterparty: "合羽橋 道具店",
      amount: 2_860,
      credit: { accountCode: "suspense_payments" },
    });
    expect(registerEntry).toMatchObject({
      counterparty: "合羽橋 道具店",
      documentIds: [registerDocument],
      confirmer: { kind: "person", id: owner.userId },
    });
    expect(await documentMark(fixture, owner, registerDocument)).toEqual({
      mark: "original",
      copyReasons: [],
      pixelCount: 4_000_000,
    });
    const edited = await books(
      fixture,
      owner,
      "POST",
      `/entries/${registerEntry.entryId}/correct`,
      {
        reason: "The memo names the tips too",
        bookDate: today,
        memo: "Piping bags and tips",
        lines: [
          { accountCode: "supplies", side: "debit", amount: 2_860 },
          { accountCode: "suspense_payments", side: "credit", amount: 2_860 },
        ],
      },
      `books-fix-${crypto.randomUUID()}`,
    );
    expect(edited.status, JSON.stringify(edited.body)).toBe(200);
    const editedEntry = await postedEntry(fixture, owner, edited.body);
    expect(editedEntry).toMatchObject({
      replacesEntryId: registerEntry.entryId,
      counterparty: "合羽橋 道具店",
      documentIds: [registerDocument],
    });

    const smallEntry = await confirm(fixture, owner, adminRow.draftId, {
      bookDate: today,
      memo: "Lemons",
      counterparty: "Yaoya Tanaka",
      amount: 640,
      credit: {
        accountCode: "other_payables",
        subAccountCode: adminCredit?.subAccountCode ?? "",
      },
    });
    expect(smallEntry.lines[1]?.subAccountCode).toBe(
      adminCredit?.subAccountCode,
    );
    expect(
      await documentMark(fixture, owner, adminRow.documentIds[0] ?? ""),
    ).toEqual({ mark: "copy", copyReasons: ["pixels"], pixelCount: 1 });

    const lateRow = draftOf(
      (await addReceipt(fixture, owner, photo(2_000, 2_000, 4), late, "drawer"))
        .body,
    );
    const lateEntry = await confirm(fixture, owner, lateRow.draftId, {
      bookDate: late,
      memo: "Baking paper",
      counterparty: "Cuoca",
      amount: 1_100,
      credit: { accountCode: "suspense_payments" },
    });
    expect(lateEntry.bookDate).toBe(late);
    expect(
      await documentMark(fixture, owner, lateRow.documentIds[0] ?? ""),
    ).toEqual({ mark: "copy", copyReasons: ["late"], pixelCount: 4_000_000 });

    const milkKey = `no-receipt-${crypto.randomUUID()}`;
    const milkRequest = {
      bookDate: today,
      payee: "Corner shop",
      purpose: "Milk for the café",
      amount: 800,
      accountCode: "supplies",
      paidBy: "drawer",
    };
    const milk = await books(
      fixture,
      owner,
      "POST",
      "/no-receipt",
      milkRequest,
      milkKey,
    );
    expect(milk.status, JSON.stringify(milk.body)).toBe(200);
    const milkAgain = await books(
      fixture,
      owner,
      "POST",
      "/no-receipt",
      milkRequest,
      milkKey,
    );
    expect((await postedEntry(fixture, owner, milkAgain.body)).entryId).toBe(
      (await postedEntry(fixture, owner, milk.body)).entryId,
    );
    expect(await postedEntry(fixture, owner, milk.body)).toMatchObject({
      source: { kind: "no_receipt" },
      counterparty: "Corner shop",
      memo: "Milk for the café",
      documentIds: [],
      lines: [
        {
          accountCode: "supplies",
          side: "debit",
          amount: 800,
          taxCategory: "purchase_10",
          taxAmount: 72,
          invoiceState: "small_amount",
        },
        { accountCode: "suspense_payments", side: "credit", amount: 800 },
      ],
    });
    const repair = await books(
      fixture,
      owner,
      "POST",
      "/no-receipt",
      {
        ...milkRequest,
        payee: "Oven repairer",
        purpose: "Repair of the deck oven door",
        amount: 12_000,
      },
      `no-receipt-${crypto.randomUUID()}`,
    );
    expect(
      (await postedEntry(fixture, owner, repair.body)).lines[0]?.invoiceState,
    ).toBe("no_credit");
    const byOperator = await books(
      fixture,
      operator,
      "POST",
      "/no-receipt",
      milkRequest,
      `no-receipt-${crypto.randomUUID()}`,
    );
    expect(byOperator.status).not.toBe(200);

    const byDateAndAmount = await search(
      fixture,
      owner,
      `from=${today}&to=${today}&minAmount=2000&maxAmount=3000`,
    );
    expect(found(byDateAndAmount)).toEqual([registerDocument]);
    expect(byDateAndAmount.documents[0]).toMatchObject({
      bookDate: today,
      amount: 2_860,
      counterparty: "合羽橋 道具店",
    });
    expect(found(await search(fixture, owner, "counterparty=道具"))).toEqual([
      registerDocument,
    ]);
    expect(
      found(await search(fixture, owner, `from=${late}&to=${late}`)),
    ).toEqual([lateRow.documentIds[0]]);
    expect(found(await search(fixture, owner, "minAmount=100000"))).toEqual([]);
    const invalid = await books(
      fixture,
      owner,
      "GET",
      "/documents?minAmount=lots",
    );
    expect(invalid.status).toBe(422);

    const journey = installScriptedModel({
      FINDRECEIPT: {
        tool: "ledger_read",
        args: {
          view: "documents",
          month: null,
          accountCode: null,
          sourceKind: null,
          sourceId: null,
          from: null,
          to: null,
          minAmount: null,
          maxAmount: null,
          counterparty: "道具",
        },
        ask: ["books.ledger.read"],
      },
      STAGEMILK: {
        tool: "ledger_draft_propose",
        args: {
          bookDate: today,
          memo: "Milk for the café",
          counterparty: "Corner shop",
          paidBy: "drawer",
          lines: [
            { accountCode: "supplies", taxCategory: null, amount: 1_200 },
          ],
          receiptFile: null,
        },
        ask: ["books.entry.propose"],
      },
    });
    await scriptedChat(fixture, owner, "FINDRECEIPT");
    expect(toolValue(lastScriptedOutput(journey, "FINDRECEIPT"))).toMatchObject(
      {
        documents: [
          {
            document: { documentId: registerDocument, mark: "original" },
            amount: 2_860,
            counterparty: "合羽橋 道具店",
          },
        ],
      },
    );

    await scriptedChat(fixture, owner, "STAGEMILK");
    expect(lastScriptedOutput(journey, "STAGEMILK")).toContain(
      "waits on the Books page",
    );
    const stagedRow = (
      await month(fixture, owner, today.slice(0, 7))
    ).drafts.find((each) => each.source.kind === "message");
    expect(stagedRow).toMatchObject({
      memo: "Milk for the café",
      counterparty: "Corner shop",
      actor: { kind: "agent", id: owner.userId },
      lines: [
        { side: "debit", accountCode: "supplies", amount: 1_200 },
        { side: "credit", accountCode: "suspense_payments", amount: 1_200 },
      ],
    });
    const viewerChat = await post(viewer, fixture.paths.chat, {
      kind: "message",
      conversationId: newConversationId(),
      requestId: "request_viewer_books",
      model: fixture.route.model,
      text: "VIEWERSTAGE now.",
      browserContext: { kind: "unavailable" },
    });
    expect(await viewerChat.json()).toMatchObject({
      error: "organisation_role_insufficient",
    });
    expect(journey.outputs.VIEWERSTAGE).toBeUndefined();

    const drawerMonth = await month(fixture, owner, today.slice(0, 7));
    await writeArtifact("plan-110/books-receipts.json", {
      register: {
        draftId: registerRow.draftId,
        creditLine: registerRow.lines[1],
        operatorReads,
        viewerAdd: viewerAdd.status,
        entry: registerEntry,
        edited: editedEntry,
      },
      whoPaid: {
        admin: adminCredit,
        adminSubAccount: memberAccount,
        owner: ownerRow.lines[1],
      },
      marks: {
        small: await documentMark(
          fixture,
          owner,
          adminRow.documentIds[0] ?? "",
        ),
        late: await documentMark(fixture, owner, lateRow.documentIds[0] ?? ""),
        original: await documentMark(fixture, owner, registerDocument),
      },
      noReceipt: {
        milk: await postedEntry(fixture, owner, milk.body),
        repair: await postedEntry(fixture, owner, repair.body),
        operator: byOperator.status,
      },
      search: byDateAndAmount,
      staged: stagedRow,
      suspensePayments: drawerMonth.trialBalance.rows.find(
        (row) => row.accountCode === "suspense_payments",
      ),
    });
  },
);

async function documentMark(
  fixture: MemoryFixture,
  person: Member,
  documentId: string,
) {
  const read = await books(fixture, person, "GET", `/documents/${documentId}`);
  const parsed = parseBooksDocumentView(read.body);
  if (!parsed.ok) throw new Error(JSON.stringify(read.body));
  const { mark, copyReasons, pixelCount } = parsed.value;
  return { mark, copyReasons, pixelCount };
}

async function search(
  fixture: MemoryFixture,
  person: Member,
  query: string,
): Promise<LedgerDocumentList> {
  const read = await books(fixture, person, "GET", `/documents?${query}`);
  expect(read.status, JSON.stringify(read.body)).toBe(200);
  const parsed = parseLedgerDocumentList(read.body);
  if (!parsed.ok) throw new Error(JSON.stringify(read.body));
  return parsed.value;
}

function found(list: LedgerDocumentList): string[] {
  return list.documents.map((each) => each.document.documentId);
}
