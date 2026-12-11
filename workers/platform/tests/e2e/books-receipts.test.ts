// Plan 110 phase 5, without the model read: receipts and "No receipt". An
// operator adds a receipt from the Register, paid from the drawer; it waits
// for the owner, and the operator reads no books. Who paid names the credit
// line: the drawer is 仮払金, the owner's own money is 役員借入金 of a company,
// and an admin's own money is 未払金 of that person, a sub-account that the
// first payment makes. A photo with too few pixels, or one added after the
// input period, posts its entry, and its document gets the mark copy; a large
// photo on time stays the original. "No receipt" posts an expense with no
// document: 少額特例 under ¥10,000, 控除不可 above, one time for one request.
// The search of the documents finds a receipt by a date range and an amount
// range together, and by part of its counterparty; the agent finds it the
// same way. The agent puts an expense in the books from the owner's words as
// a row that waits, with the line of who paid; a viewer's chat message never
// reaches it.
import { expect, it } from "vitest";
import { newConversationId } from "@kiji-kinetics/control-api";
import {
  parseLedgerDocumentList,
  type LedgerDocumentList,
  type LedgerEntry,
} from "@kiji-kinetics/ledger-contracts";
import {
  parseBooksDocumentView,
  parseBooksEntryView,
} from "@kiji-kinetics/area-books-contract/ui/books-view";

import { writeArtifact } from "./bake-support";
import {
  addReceipt,
  books,
  draftOf,
  month,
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
    const today = isoDate(now);
    const late = isoDate(
      new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 5, 3)),
    );
    const setUp = await books(fixture, owner, "POST", "/setup", {
      form: "company",
      businessYearStartMonth: 4,
      firstMonth: isoDate(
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

    // 1. The Register: an operator adds a receipt paid from the drawer. It
    //    waits with 仮払金 as its credit line. The operator reads no books,
    //    no row and no file, and a viewer adds no receipt.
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

    // 2. Who paid with their own money: an admin gets a sub-account of 未払金
    //    on the first payment; the owner of a company gets 役員借入金.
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

    // 3. The owner confirms the receipt of the Register with its counterparty.
    //    The large photo on time stays the original.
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
    // An edit of the entry keeps its receipt: the reversal and the corrected
    // entry post in one step, and the corrected entry proves the same file.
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
    const editedEntry = entryOf(edited.body);
    expect(editedEntry).toMatchObject({
      replacesEntryId: registerEntry.entryId,
      counterparty: "合羽橋 道具店",
      documentIds: [registerDocument],
    });

    // 4. A photo of too few pixels posts its entry; its document is a copy.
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

    // 5. A photo added five months after its date posts its entry all the
    //    same; its document is a copy because it is late.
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

    // 6. "No receipt": cash from the drawer with a payee and a purpose posts
    //    an expense with no document. Under ¥10,000 it keeps its input tax
    //    (少額特例); above, it has none (控除不可). A second send of the same
    //    request posts nothing, and an operator posts none.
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
    expect(entryOf(milkAgain.body).entryId).toBe(entryOf(milk.body).entryId);
    expect(entryOf(milk.body)).toMatchObject({
      source: { kind: "no_receipt", id: milkKey },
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
    expect(entryOf(repair.body).lines[0]?.invoiceState).toBe("no_credit");
    const byOperator = await books(
      fixture,
      operator,
      "POST",
      "/no-receipt",
      milkRequest,
      `no-receipt-${crypto.randomUUID()}`,
    );
    expect(byOperator.status).not.toBe(200);

    // 7. The search of the documents: a date range and an amount range
    //    together, part of the counterparty, and a range that fits nothing.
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

    // 8. The agent finds the receipt the same way.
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

    // 9. The agent puts an expense in the books from the owner's words: it
    //    waits as a row with the line of who paid, and it posts nothing. A
    //    viewer's chat message does not reach the agent.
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
        milk: entryOf(milk.body),
        repair: entryOf(repair.body),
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

/**
 * A PNG that states width × height pixels. The engine reads only the header,
 * so the image needs no pixel data; `salt` makes each file new.
 */
function photo(width: number, height: number, salt: number): Uint8Array {
  const bytes = new Uint8Array(34);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
  const header = new DataView(bytes.buffer);
  header.setUint32(8, 13);
  bytes.set([0x49, 0x48, 0x44, 0x52], 12);
  header.setUint32(16, width);
  header.setUint32(20, height);
  bytes[24] = 8;
  bytes[25] = 2;
  bytes[33] = salt;
  return bytes;
}

function isoDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/** Confirms a waiting row as one expense of supplies and its credit line. */
async function confirm(
  fixture: MemoryFixture,
  person: Member,
  draftId: string,
  row: Readonly<{
    bookDate: string;
    memo: string;
    counterparty: string;
    amount: number;
    credit: Readonly<{ accountCode: string; subAccountCode?: string }>;
  }>,
): Promise<LedgerEntry> {
  const confirmed = await books(
    fixture,
    person,
    "POST",
    `/drafts/${draftId}/confirm`,
    {
      version: 1,
      bookDate: row.bookDate,
      memo: row.memo,
      counterparty: row.counterparty,
      lines: [
        { accountCode: "supplies", side: "debit", amount: row.amount },
        { ...row.credit, side: "credit", amount: row.amount },
      ],
    },
  );
  expect(confirmed.status, JSON.stringify(confirmed.body)).toBe(200);
  const draft = draftOf(confirmed.body);
  const entries = (await month(fixture, person, row.bookDate.slice(0, 7)))
    .entries;
  const entry = entries.find((each) => each.entryId === draft.entryId);
  if (entry === undefined) throw new Error(`No entry for ${draftId}`);
  return entry;
}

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

function entryOf(body: unknown): LedgerEntry {
  const parsed = parseBooksEntryView(body);
  if (!parsed.ok) throw new Error(`No entry: ${JSON.stringify(body)}`);
  return parsed.value;
}
