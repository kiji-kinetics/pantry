// Plan 110 phase 3, the rest: supplier bills from the Inbox (電子取引), the
// read of a bill photo, Pay on the Accounts sheet, and the ¥100M limit of
// 経過措置 (proof item 3 of the plan). A mail sender that an admin linked to
// a supplier in the Inbox sends a bill as a PDF and one as an image. A sender
// with no link sends a scanned bill with no text that names a known supplier
// (with no T-number); another sender with no link names no supplier of the
// shop. The mailbox agent's real turn stages each bill of the linked sender
// and the scan as rows that wait, with the file as the document, and nothing
// for the last sender. Sous Chef reads the two images once and fills their
// rows; the PDF waits for a person. The scan's row says that its sender is not
// linked to the supplier, and its confirm needs the person's check of the
// supplier; it posts with 経過措置 at the credit rate of its date. The image
// bill writes the lot cost that Kitchen reads, and the PDF bill crosses the
// yearly limit of 経過措置 of the dairy, so one line splits; its return line
// gives its yen back to the limit first. A repeat of a posted bill answers
// the same entry, as the limit does not count the bill itself. The scan
// prints a T-number that the Supplier Directory does not have: the bill keeps
// none and stays 経過措置, and the read of its long sender, its misread tax and
// a date before the books keeps the rest of the read. A non-taxable line of a
// bill gets no invoice state and does not count to the limit. Pay from a bank
// account with a transfer fee clears the dairy's bills (a bill that the
// request names twice is paid once), and the bank line of that payment
// matches the entry and posts nothing. A back-dated second payment of a paid
// bill and a manual entry whose clear has no line to pair with are refused
// and post nothing. A bill in a mail whose Date header says a year ago
// waits with the day that Gmail received it; a person sets it aside, and the
// same file in a new mail adds no row. After a run of the
// attachment collection (FND-05) past its grace period, each bill file still
// reads with the same SHA-256. Fake Gmail and a fake model provider only
// answer calls.
import { http, type HttpResponseResolver } from "msw";
import { env, runInDurableObject } from "cloudflare:test";
import { expect, it } from "vitest";
import { encodeBase64, isRecord, sha256Hex } from "@kiji-kinetics/std";
import {
  parseLedgerOpenItemList,
  type LedgerDraft,
  type LedgerEntry,
  type LedgerOpenItem,
} from "@kiji-kinetics/ledger-contracts";
import {
  parseBooksStatementAccounts,
  parseBooksStatementUploadResult,
} from "@kiji-kinetics/area-books-contract/ui/statements";
import { exports } from "cloudflare:workers";
import {
  ATTACHMENT_COLLECTION_GRACE_MS,
  collectOrganisationAttachments,
} from "@kiji-kinetics/conversation/messages/attachment-collection";

import {
  booksReason,
  readUnlinkedSender,
} from "@kiji-kinetics/area-books-contract/ui/books-view";

import { writeArtifact } from "./bake-support";
import {
  books,
  booksDate,
  documentFile,
  entryId,
  month,
  photo,
  view,
} from "./books-support";
import { commerceHeaders, connectCommerceFixture } from "./commerce-support";
import { readPortalCosts, saveCost } from "./costs-support";
import {
  FakeGmailMailbox,
  acceptMailboxModel,
  connectGmailMailbox,
  evaluateAt,
  finishReplyTurns,
  mailboxConnector,
  runDueMailWork,
  scheduledAt,
  type MailboxConnector,
  sendAs,
  setUpMailbox,
  checkMailbox,
} from "./gmail-mailbox-support";
import { installMemoryFixture, type MemoryFixture } from "./memory-support";
import { network } from "./network";
import { operate } from "./operation-support";
import { providerClient } from "./pi-sdk-effect-support";
import { openRouterText, openRouterToolCall } from "./slack-journey-support";
import { runAlarmHandler } from "./durable-object-alarm-support";
import { requireOrganisationExecutionScope } from "../organisation-execution-fixture";

const MERCHANT_ID = "merchant_books_purchases";
const SUPPLIER = "hinata-dairy";
const SUPPLIER_NAME = "Hinata Dairy";
const SUB = `supplier-${SUPPLIER}`;
const ADDRESS = "orders@shop.test";
const SENDER = "billing@hinata-dairy.test";
const STRANGER = "accounts@unknown-mill.test";
/** A supplier with no T-number whose sender nobody linked. */
const MILL = "kobayashi-mill";
const MILL_NAME = "Kobayashi Mill";
/** A long address: the reason of the row shortens it to fit. */
const MILL_SENDER =
  "accounts-payable-and-invoices-department@kobayashi-mill-and-flour-trading.test";
/** The T-number that the mill's scan prints; the directory has none. */
const MILL_PRINTED = "T5010001000012";
/** The earlier purchases of the year from the dairy: ¥10,000 under the limit. */
const EARLIER = 99_990_000;
const READ_INSTRUCTIONS = "You read one photo of a receipt";

/**
 * A bill that a scanner wrote as a JPEG: a frame of an A4 page at 300 dpi and
 * no text layer.
 */
function scan(salt: number): Uint8Array {
  return new Uint8Array([
    ...[0xff, 0xd8],
    ...[0xff, 0xfe, 0x00, 0x03, salt],
    ...[0xff, 0xc0, 0x00, 0x11, 0x08, 0x0d, 0xb4, 0x09, 0xb0, 0x03],
    ...[0x01, 0x22, 0x00, 0x02, 0x11, 0x01, 0x03, 0x11, 0x01],
    ...[0xff, 0xd9],
  ]);
}

/** A PDF of a bill, as the supplier's software writes it. */
function pdf(text: string): Uint8Array {
  return new TextEncoder().encode(
    `%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\n% ${text}\ntrailer << /Root 1 0 R >>\n%%EOF\n`,
  );
}

it(
  "stages supplier bills from the Inbox as rows that a person confirms, also a scanned bill that names a known supplier from an unknown sender, reads the images, pays the bills from the Accounts sheet, matches the bank line, splits a line over the ¥100M limit of 経過措置, and keeps each file through the attachment collection",
  { timeout: 480_000 },
  async (): Promise<void> => {
    const fixture = await installMemoryFixture();
    const owner = fixture.author;
    const admin = fixture.reviewer;
    const now = new Date();
    const today = booksDate(now);
    const thisMonth = today.slice(0, 7);
    // The tax period (the business year) starts in October, so the limit of
    // 経過措置 is ¥100M: the period starts on or after 1 October 2026.
    const year = Number(today.slice(0, 4));
    const periodStart = `${today.slice(5, 7) >= "10" ? year : year - 1}-10-01`;

    // 1. The shop: commerce with an ingredient in stock, a lot with no
    //    invoice cost, and the dairy (no T-number) that sells it.
    await connectCommerceFixture(
      owner.organisationId,
      owner.userId,
      MERCHANT_ID,
    );
    const demo = await providerClient().provisionDemo({
      schemaVersion: "commerce.provision-demo.v2",
      externalReference: owner.organisationId,
      merchantId: MERCHANT_ID,
      profile: "cafe_patisserie",
      createdAt: now.toISOString(),
    });
    if (!demo.ok) throw new Error(JSON.stringify(demo.error));
    const lotId = await receiveLot(fixture);
    expect(
      (
        await commercePost(fixture, "operations/purchasing.activate", {
          input: {},
        })
      ).status,
    ).toBe(200);
    const created = await operate(fixture, owner, "supplier.create", {
      invoiceRegistrationNumber: null,
      displayName: SUPPLIER_NAME,
      legalName: `${SUPPLIER_NAME} KK`,
      countryCode: "JP",
      contactName: null,
      email: SENDER,
      phone: null,
      leadTimeDays: 2,
      minimumOrderQuantity: null,
      minimumOrderUnit: null,
      purchasingNotes: null,
      inventoryItemIds: [lotId.itemId],
    });
    expect(created.status, JSON.stringify(created.body)).toBe(200);
    // The name gives the supplier its id.
    expect(created.body).toMatchObject({ outcome: { supplierId: SUPPLIER } });
    const setUp = await books(fixture, owner, "POST", "/setup", {
      form: "company",
      businessYearStartMonth: 10,
      firstMonth: periodStart.slice(0, 7),
      taxMethod: "standard",
      openingMemo: "Opening balances",
      openingLines: [
        { accountCode: "ordinary_deposits", side: "debit", amount: 1_000_000 },
        { accountCode: "capital_stock", side: "credit", amount: 1_000_000 },
      ],
    });
    expect(setUp.status, JSON.stringify(setUp.body)).toBe(200);
    const costs = await readPortalCosts(owner, fixture.paths.organisation);
    const ingredient = costs.items.find((item) => item.id === lotId.itemId)!;
    // The mill sells another ingredient of the shop.
    const flour = costs.items.find(
      (item) => item.category === "ingredient" && item.id !== lotId.itemId,
    )!;
    const mill = await operate(fixture, owner, "supplier.create", {
      invoiceRegistrationNumber: null,
      displayName: MILL_NAME,
      legalName: `${MILL_NAME} KK`,
      countryCode: "JP",
      contactName: null,
      email: null,
      phone: null,
      leadTimeDays: 3,
      minimumOrderQuantity: null,
      minimumOrderUnit: null,
      purchasingNotes: null,
      inventoryItemIds: [flour.id],
    });
    expect(mill.status, JSON.stringify(mill.body)).toBe(200);
    expect(mill.body).toMatchObject({ outcome: { supplierId: MILL } });
    const terms = await saveCost(
      owner,
      fixture.paths.organisation,
      "supply_cost.save",
      {
        inventoryItemId: ingredient.id,
        expectedEntryRevision: ingredient.costTerms?.entryRevision ?? null,
        currency: "JPY",
        packQuantity: 1_000,
        packUnit: ingredient.baseUnit,
        packPriceMinor: 1_200,
        supplierId: SUPPLIER,
        bulkTier: null,
        notes: null,
      },
    );
    expect(terms.status, await terms.clone().text()).toBe(200);
    const bank = await books(fixture, owner, "POST", "/statement-accounts", {
      kind: "bank",
      name: "みずほ銀行 普通",
    });
    expect(bank.status, JSON.stringify(bank.body)).toBe(200);
    const accounts = parseBooksStatementAccounts(bank.body);
    if (!accounts.ok) throw new Error(JSON.stringify(bank.body));
    expect(accounts.value.accounts.map((each) => each.subAccountCode)).toEqual([
      "bank-1",
    ]);

    // 2. The earlier purchases of the business year from the dairy, a bill
    //    with no file (the paper is the original): all of it is 経過措置.
    const earlier = await books(
      fixture,
      owner,
      "POST",
      "/bills",
      {
        bookDate: periodStart,
        supplierId: SUPPLIER,
        memo: "Milk of the year so far",
        lines: [
          {
            accountCode: "purchases",
            taxCategory: "purchase_8_reduced",
            amount: EARLIER,
          },
        ],
      },
      "bill-dairy-earlier-0001",
    );
    expect(earlier.status, JSON.stringify(earlier.body)).toBe(200);
    const earlierEntry = await entryIn(
      fixture,
      periodStart.slice(0, 7),
      entryId(earlier.body),
    );
    expect(lineFacts(earlierEntry)[0]).toEqual([
      "purchases",
      null,
      "debit",
      EARLIER,
      "purchase_8_reduced",
      "transitional",
    ]);
    // A repeat of the same bill (a lost answer) answers the same entry: the
    // limit does not count the bill that the first send posted.
    const earlierAgain = await books(
      fixture,
      owner,
      "POST",
      "/bills",
      {
        bookDate: periodStart,
        supplierId: SUPPLIER,
        memo: "Milk of the year so far",
        lines: [
          {
            accountCode: "purchases",
            taxCategory: "purchase_8_reduced",
            amount: EARLIER,
          },
        ],
      },
      "bill-dairy-earlier-0001",
    );
    expect(earlierAgain.status, JSON.stringify(earlierAgain.body)).toBe(200);
    expect(entryId(earlierAgain.body)).toBe(earlierEntry.entryId);

    // 3. The mailbox with its agent; an admin links the dairy's sender to
    //    the dairy. The other sender has no link.
    const gmail = new FakeGmailMailbox({
      address: ADDRESS,
      sender: `Hinata Dairy <${SENDER}>`,
      subject: "Your bills",
      text: "Please find our bills attached.",
    });
    gmail.serve();
    const agent = new BillAgent();
    network.use(
      http.post(
        "https://openrouter.ai/api/v1/chat/completions",
        agent.answer.bind(agent),
      ),
    );
    const account = await connectGmailMailbox(fixture.organisationId, owner, {
      label: "purchases",
      address: ADDRESS,
    });
    const mailboxPath = `${fixture.paths.organisation}/agent-mailboxes/${account}`;
    await setUpMailbox(owner, fixture.organisationId, account);
    const on = await sendAs(owner, `${mailboxPath}/policy`, {
      policy: {
        kind: "enabled",
        maxActiveCases: 5,
        maxMessagesPerHour: 20,
        dailyTokenBudget: 200_000,
        maxMessageBytes: 262_144,
        maxAttachmentBytes: 5_242_880,
        debounce: { kind: "push_triggered", coalesceSeconds: 30 },
        overflow: "pause_and_notify",
      },
    });
    expect(on).toMatchObject({ status: 200, body: { ok: true } });
    await acceptMailboxModel(fixture.organisationId, owner);
    const connector = await mailboxConnector(fixture.organisationId, account);
    await runAlarmHandler(connector);
    const linked = await sendAs(admin, `${mailboxPath}/sender-links`, {
      address: SENDER,
      supplierId: SUPPLIER,
      expectedRevision: 0,
    });
    expect(linked, JSON.stringify(linked)).toMatchObject({ status: 200 });

    // 4. The mail: the dairy's two bills (a PDF at 10%, a photo at 8%), the
    //    mill's scan from a sender with no link, and the other sender's PDF,
    //    which names no supplier of the shop.
    const files = {
      pdf: {
        attachmentId: "att_dairy_pdf",
        filename: "invoice-1207.pdf",
        mimeType: "application/pdf",
        bytes: pdf("Hinata Dairy invoice 1207, packaging 33,000 yen (10%)"),
      },
      photo: {
        attachmentId: "att_dairy_photo",
        filename: "delivery-note.png",
        mimeType: "image/png",
        bytes: photo(2_480, 3_508, 41),
      },
      scan: {
        attachmentId: "att_mill_scan",
        filename: "scan-0412.jpg",
        mimeType: "image/jpeg",
        bytes: scan(7),
      },
      cups: {
        attachmentId: "att_cups_pdf",
        filename: "invoice-1301.pdf",
        mimeType: "application/pdf",
        bytes: pdf("Hinata Dairy invoice 1301, paper cups 2,200 yen (10%)"),
      },
      stranger: {
        attachmentId: "att_stranger_pdf",
        filename: "invoice.pdf",
        mimeType: "application/pdf",
        bytes: pdf("Unknown Mill invoice 88, flour 22,000 yen"),
      },
    };
    // The agent reads the supplier that each mail of a sender with no link
    // names.
    agent.names("mill_message", MILL_NAME);
    agent.names("stranger_message", "Unknown Mill");
    // The scan is hard to read: a T-number that the directory does not
    // have, no tax, a total that is not the sum of the lines, and a year
    // before the books.
    agent.readAnswer(files.scan.bytes, {
      bookDate: `${Number(periodStart.slice(0, 4)) - 3}-04-12`,
      counterparty: "小林製粉",
      registrationNumber: MILL_PRINTED,
      lines: [{ ratePercent: 8, amount: 32_400, tax: null }],
      total: 32_500,
      accountCode: "purchases",
    });
    agent.readAnswer(files.photo.bytes, {
      bookDate: today,
      counterparty: "ひなた乳業",
      registrationNumber: null,
      lines: [{ ratePercent: 8, amount: 5_400, tax: 400 }],
      total: 5_400,
      accountCode: "purchases",
    });
    const deliver = async () => {
      const checked = await checkMailbox(owner, mailboxPath);
      return runInDurableObject(
        connector,
        evaluateAt.bind(null, fixture.organisationId, scheduledAt(checked)),
      );
    };
    gmail.arrive("dairy_message", "dairy_thread", {
      attachments: [files.pdf, files.photo],
    });
    gmail.arrive("mill_message", "mill_thread", {
      sender: `小林製粉 <${MILL_SENDER}>`,
      attachments: [files.scan],
    });
    gmail.arrive("stranger_message", "stranger_thread", {
      sender: `Unknown Mill <${STRANGER}>`,
      attachments: [files.stranger],
    });
    expect(await deliver()).toMatchObject({ kind: "evaluated", admitted: 3 });
    await turnsOf(connector, agent, [
      "dairy_thread",
      "mill_thread",
      "stranger_thread",
    ]);

    // 5. One row waits for each bill of the linked sender and for the scan
    //    that names the mill, and none for the other sender: the agent heard
    //    why.
    const inboxRows = async (): Promise<LedgerDraft[]> =>
      (await month(fixture, owner, thisMonth)).drafts.filter(
        (draft) => draft.source.kind === "inbox_bill",
      );
    const rowOf = async (fileName: string) => {
      const rows = await inboxRows();
      const documentId = (await documentsByFile(fixture, rows)).get(fileName);
      return rows.find((draft) => draft.documentIds[0] === documentId);
    };
    expect(await inboxRows()).toHaveLength(3);
    const staged = agent.stageResults();
    expect(staged.get("att_stranger_pdf")).toContain(
      "not linked to a supplier",
    );
    expect(staged.get("att_stranger_pdf")).toContain(
      'No one supplier of the Supplier Directory has the T-number or the name "Unknown Mill"',
    );
    expect(staged.get("att_mill_scan")).toContain(
      "The sender is not linked to the supplier, so the person checks the supplier first.",
    );
    expect(staged.get("att_dairy_pdf")).toContain("waits on the Books page");
    // The agent staged the PDF twice in its turn: the second call adds nothing.
    const repeatInTurn = agent.repeats.get("att_dairy_pdf");
    expect(repeatInTurn).toContain("waits on the Books page already");

    // 6. The stored bytes are the bytes of each attachment.
    const documents = await documentsByFile(fixture, await inboxRows());
    const stored: Record<
      string,
      Readonly<{ sha256: string; equal: boolean }>
    > = {};
    const billFiles = [files.pdf, files.photo, files.scan];
    for (const file of billFiles) {
      const documentId = documents.get(file.filename);
      if (documentId === undefined) throw new Error(`No ${file.filename}`);
      const response = await documentFile(fixture, owner, documentId);
      const bytes = new Uint8Array(await response.arrayBuffer());
      stored[file.filename] = {
        sha256: await sha256Hex(bytes),
        equal: (await sha256Hex(bytes)) === (await sha256Hex(file.bytes)),
      };
    }
    expect(Object.values(stored).every((each) => each.equal)).toBe(true);

    // 7. Sous Chef read the photo and the scan once each and filled their
    //    rows; the rows wait. The PDF waits for a person with its lines empty.
    for (const file of [files.photo, files.scan])
      await expect
        .poll(async () => (await rowOf(file.filename))?.version, {
          timeout: 60_000,
        })
        .toBe(2);
    const photoRow = (await rowOf(files.photo.filename))!;
    const pdfRow = (await rowOf(files.pdf.filename))!;
    expect(photoRow).toMatchObject({
      state: "waiting",
      counterparty: SUPPLIER_NAME,
      registrationNumber: null,
      lines: [
        {
          side: "debit",
          accountCode: "purchases",
          amount: 5_400,
          taxCategory: "purchase_8_reduced",
        },
        {
          side: "credit",
          accountCode: "accounts_payable",
          subAccountCode: SUB,
          amount: 5_400,
        },
      ],
    });
    expect(pdfRow).toMatchObject({
      state: "waiting",
      version: 1,
      counterparty: SUPPLIER_NAME,
      lines: [
        { side: "debit", accountCode: null, amount: null },
        {
          side: "credit",
          accountCode: "accounts_payable",
          subAccountCode: SUB,
        },
      ],
    });
    expect(agent.reads).toBe(2);
    // The scan's row is the mill's, and says that its sender is not linked.
    // The read filled it although its reason is long: the address gets
    // shorter, and the checks stay whole. The printed T-number is not the
    // directory's, so the row keeps none; the date before the books leaves
    // the row's own date.
    const scanRow = (await rowOf(files.scan.filename))!;
    const scanChecks = booksReason("receipt", [
      "tax",
      "amounts",
      "before_books",
      "registration_supplier",
    ]);
    expect(scanRow).toMatchObject({
      state: "waiting",
      version: 2,
      counterparty: MILL_NAME,
      registrationNumber: null,
      lines: [
        {
          side: "debit",
          accountCode: "purchases",
          amount: 32_400,
          taxCategory: "purchase_8_reduced",
        },
        {
          side: "credit",
          accountCode: "accounts_payable",
          subAccountCode: `supplier-${MILL}`,
          amount: 32_500,
        },
      ],
    });
    expect(scanRow.bookDate >= periodStart).toBe(true);
    expect(scanRow.reason.length).toBeLessThanOrEqual(200);
    expect(scanRow.reason.endsWith(` ${scanChecks}`)).toBe(true);
    expect(readUnlinkedSender(scanRow.reason)?.sender).toMatch(
      /^accounts-payable-.+…$/u,
    );

    // 8. A second delivery of the same mail adds no row.
    gmail.arrive("dairy_message", "dairy_thread", {
      attachments: [files.pdf, files.photo],
    });
    await deliver();
    await finishReplyTurns(connector);
    expect(agent.finished.filter((each) => each === "dairy_thread")).toEqual([
      "dairy_thread",
    ]);
    expect(await inboxRows()).toHaveLength(3);

    // 9. A person confirms the photo bill with the read's lines; it pays for
    //    the lot, whose cost Kitchen then reads. Under ¥10,000 with no
    //    T-number, it is 少額特例.
    const photoConfirmed = await books(
      fixture,
      owner,
      "POST",
      `/drafts/${photoRow.draftId}/confirm`,
      {
        version: photoRow.version,
        bookDate: today,
        memo: "Milk delivery",
        lines: [
          {
            accountCode: "purchases",
            side: "debit",
            amount: 5_400,
            taxCategory: "purchase_8_reduced",
          },
          {
            accountCode: "accounts_payable",
            subAccountCode: SUB,
            side: "credit",
            amount: 5_400,
          },
        ],
        lots: [{ lotId: lotId.lotId, invoiceTotalMinor: 5_400 }],
      },
    );
    expect(photoConfirmed.status, JSON.stringify(photoConfirmed.body)).toBe(
      200,
    );
    const photoEntry = await entryIn(
      fixture,
      thisMonth,
      draftEntryId(photoConfirmed.body),
    );
    const lotCost = (
      await readPortalCosts(owner, fixture.paths.organisation)
    ).lots?.find((each) => each.id === lotId.lotId)?.invoiceCost;
    expect(lotCost).toMatchObject({
      invoiceTotalMinor: 5_400,
      supplierId: SUPPLIER,
      invoiceReference: photoEntry.entryId,
    });

    // 10. A person confirms the PDF bill at 10%, with a return of ¥3,000 of
    //     packaging. The dairy's purchases with 経過措置 reach ¥100M in this
    //     bill: the return gives its ¥3,000 back first, so ¥13,000 of the
    //     purchase keeps 経過措置 and the net of the bill is ¥10,000 of it; the
    //     rest gets no credit (控除不可).
    const pdfConfirmRequest = {
      version: pdfRow.version,
      bookDate: today,
      memo: "Packaging",
      lines: [
        {
          accountCode: "purchases",
          side: "debit",
          amount: 36_000,
          taxCategory: "purchase_10",
        },
        {
          accountCode: "purchases",
          side: "credit",
          amount: 3_000,
          taxCategory: "purchase_return_10",
        },
        {
          accountCode: "accounts_payable",
          subAccountCode: SUB,
          side: "credit",
          amount: 33_000,
        },
      ],
    };
    const pdfConfirmed = await books(
      fixture,
      owner,
      "POST",
      `/drafts/${pdfRow.draftId}/confirm`,
      pdfConfirmRequest,
    );
    expect(pdfConfirmed.status, JSON.stringify(pdfConfirmed.body)).toBe(200);
    const pdfEntry = await entryIn(
      fixture,
      thisMonth,
      draftEntryId(pdfConfirmed.body),
    );
    expect(lineFacts(photoEntry)).toEqual([
      ["purchases", null, "debit", 5_400, "purchase_8_reduced", "small_amount"],
      ["accounts_payable", SUB, "credit", 5_400, "outside_scope", null],
    ]);
    expect(lineFacts(pdfEntry)).toEqual([
      ["purchases", null, "debit", 13_000, "purchase_10", "transitional"],
      ["purchases", null, "debit", 23_000, "purchase_10", "no_credit"],
      [
        "purchases",
        null,
        "credit",
        3_000,
        "purchase_return_10",
        "transitional",
      ],
      ["accounts_payable", SUB, "credit", 33_000, "outside_scope", null],
    ]);
    // A repeat of the confirm answers the posted row.
    const pdfAgain = await books(
      fixture,
      owner,
      "POST",
      `/drafts/${pdfRow.draftId}/confirm`,
      pdfConfirmRequest,
    );
    expect(pdfAgain.status, JSON.stringify(pdfAgain.body)).toBe(200);
    expect(draftEntryId(pdfAgain.body)).toBe(pdfEntry.entryId);
    expect(pdfEntry.documentIds).toEqual(pdfRow.documentIds);

    // 10b. The scan of the mill: a confirm with no check of the supplier
    //      posts nothing; with the check, it posts with 経過措置 (no
    //      T-number), at the credit rate of the bill's date.
    const scanConfirm = {
      version: scanRow.version,
      bookDate: today,
      memo: "Flour",
      lines: [
        {
          accountCode: "purchases",
          side: "debit",
          amount: 32_400,
          taxCategory: "purchase_8_reduced",
        },
        {
          accountCode: "accounts_payable",
          subAccountCode: `supplier-${MILL}`,
          side: "credit",
          amount: 32_400,
        },
      ],
    };
    const unchecked = await books(
      fixture,
      owner,
      "POST",
      `/drafts/${scanRow.draftId}/confirm`,
      scanConfirm,
    );
    expect(unchecked).toMatchObject({
      status: 409,
      body: { ok: false, error: "books_supplier_unchecked" },
    });
    expect((await rowOf(files.scan.filename))?.state).toBe("waiting");
    const scanConfirmed = await books(
      fixture,
      owner,
      "POST",
      `/drafts/${scanRow.draftId}/confirm`,
      { ...scanConfirm, supplierChecked: true },
    );
    expect(scanConfirmed.status, JSON.stringify(scanConfirmed.body)).toBe(200);
    const scanEntry = await entryIn(
      fixture,
      thisMonth,
      draftEntryId(scanConfirmed.body),
    );
    expect(lineFacts(scanEntry)).toEqual([
      [
        "purchases",
        null,
        "debit",
        32_400,
        "purchase_8_reduced",
        "transitional",
      ],
      [
        "accounts_payable",
        `supplier-${MILL}`,
        "credit",
        32_400,
        "outside_scope",
        null,
      ],
    ]);
    expect(scanEntry.documentIds).toEqual(scanRow.documentIds);
    expect(scanEntry.registrationNumber).toBeNull();
    // The credit of 経過措置 on the bill's date, by the steps of the law (the
    // 令和8年度 reform): 80% to 30 September 2026, 70% to 30 September 2028,
    // 50% to 30 September 2030, 30% to 30 September 2031, then none.
    const lawSteps: readonly (readonly [string, number])[] = [
      ["2026-09-30", 80],
      ["2028-09-30", 70],
      ["2030-09-30", 50],
      ["2031-09-30", 30],
    ];
    const lawRate = lawSteps.find(([until]) => until >= today)?.[1] ?? 0;
    const booksView = await view(fixture, owner);
    if (booksView.state !== "set_up")
      throw new Error("The books are not set up");
    const transitionalRate = booksView.invoiceStates
      .find((state) => state.code === "transitional")
      ?.creditSteps.find((step) => step.until >= today)?.creditPercent;
    expect(transitionalRate ?? 0).toBe(lawRate);
    // A delivery after the confirm answers that the bill is in the books.
    gmail.arrive("dairy_again", "dairy_thread_again", {
      attachments: [files.pdf],
    });
    await deliver();
    await turnsOf(connector, agent, ["dairy_thread_again"]);
    expect(agent.stageResults().get("att_dairy_pdf")).toContain(
      "in the books already",
    );
    expect(await inboxRows()).toHaveLength(0);

    // 10b. The dairy sends a bill for cups in a mail whose Date header says
    //      a year ago: the row takes the day that Gmail received the mail.
    //      A person sets it aside. The dairy sends the same file again in a
    //      new mail: no row comes back.
    gmail.arrive("cups_message", "cups_thread", {
      attachments: [files.cups],
      date: new Date(now.getTime() - 365 * 86_400_000).toUTCString(),
    });
    await deliver();
    await turnsOf(connector, agent, ["cups_thread"]);
    const cupsRows = await inboxRows();
    expect(cupsRows).toHaveLength(1);
    expect(cupsRows[0]).toMatchObject({ state: "waiting", bookDate: today });
    const setAside = await books(
      fixture,
      owner,
      "POST",
      `/drafts/${cupsRows[0]!.draftId}/dismiss`,
      { version: cupsRows[0]!.version, reason: "Not ours: the café next door" },
      crypto.randomUUID(),
    );
    expect(setAside.status, JSON.stringify(setAside.body)).toBe(200);
    gmail.arrive("cups_again", "cups_thread_again", {
      attachments: [files.cups],
    });
    await deliver();
    await turnsOf(connector, agent, ["cups_thread_again"]);
    expect(agent.stageResults().get("att_cups_pdf")).toContain(
      "set this bill aside",
    );
    expect(await inboxRows()).toHaveLength(0);

    // 11. The Accounts sheet reads the open bills of the dairy.
    const openBefore = await openBills(fixture);
    expect(openBefore.map(openFacts)).toEqual([
      [earlierEntry.entryId, EARLIER],
      [photoEntry.entryId, 5_400],
      [pdfEntry.entryId, 33_000],
    ]);

    // 12. Pay the two bills of the mail from the bank with a transfer fee:
    //     one entry clears both, also when the page names the photo bill
    //     twice. The same request again posts nothing new.
    const payRequest = {
      bookDate: today,
      subAccountCode: SUB,
      bills: [photoEntry, pdfEntry, photoEntry].map((entry) => ({
        entryId: entry.entryId,
        lineNo: entry.lines.find(
          (line) => line.accountCode === "accounts_payable",
        )!.lineNo,
      })),
      paidFrom: { kind: "bank", subAccountCode: "bank-1" },
      fee: 440,
    };
    const paid = await books(
      fixture,
      owner,
      "POST",
      "/bills/pay",
      payRequest,
      "pay-dairy-mail-0001",
    );
    expect(paid.status, JSON.stringify(paid.body)).toBe(200);
    const again = await books(
      fixture,
      owner,
      "POST",
      "/bills/pay",
      payRequest,
      "pay-dairy-mail-0001",
    );
    expect(entryId(again.body)).toBe(entryId(paid.body));
    const payment = await entryIn(fixture, thisMonth, entryId(paid.body));
    expect(lineFacts(payment).map((line) => line.slice(0, 4))).toEqual([
      ["accounts_payable", SUB, "debit", 38_400],
      ["fees", null, "debit", 440],
      ["ordinary_deposits", "bank-1", "credit", 38_840],
    ]);
    const openAfter = await openBills(fixture);
    expect(openAfter.map(openFacts)).toEqual([[earlierEntry.entryId, EARLIER]]);
    const paidTwice = await books(
      fixture,
      owner,
      "POST",
      "/bills/pay",
      payRequest,
      "pay-dairy-mail-0002",
    );
    expect(paidTwice).toMatchObject({
      status: 409,
      body: { ok: false, error: "books_bill_not_open" },
    });

    // 13. The bank's statement has the transfer: the line matches the entry
    //     of the payment and posts nothing.
    const entriesBefore = (await month(fixture, owner, thisMonth)).entries
      .length;
    const csv = new TextEncoder().encode(
      `﻿"日付","摘要","お引出し","お預入れ","残高"\r\n"${today.replaceAll("-", "/")}","振込 ヒナタニユウギヨウ","38,840","","961,160"\r\n`,
    );
    const uploaded = await uploadStatement(
      fixture,
      `/statements/bank-1/${thisMonth}`,
      csv,
    );
    expect(uploaded.outcome).toBe("read");
    if (uploaded.outcome !== "read") throw new Error("The bank file waits");
    const bankLine = uploaded.statement.lines[0]!;
    expect(bankLine).toMatchObject({ state: "matched" });
    expect(bankLine.entries.map((each) => each.entryId)).toEqual([
      payment.entryId,
    ]);
    const entriesAfter = (await month(fixture, owner, thisMonth)).entries
      .length;
    expect(entriesAfter).toBe(entriesBefore);

    // 13b. The earlier bill is paid today. A second payment of it,
    //      back-dated to the bill's day (before today's payment), is
    //      refused and posts nothing; so is a manual entry whose clear has
    //      no line on the bill's account.
    const earlierLine = {
      entryId: earlierEntry.entryId,
      lineNo: earlierEntry.lines.find(
        (line) => line.accountCode === "accounts_payable",
      )!.lineNo,
    };
    const payEarlier = {
      bookDate: today,
      subAccountCode: SUB,
      bills: [earlierLine],
      paidFrom: { kind: "bank", subAccountCode: "bank-1" },
      fee: 0,
    };
    const paidEarlier = await books(
      fixture,
      owner,
      "POST",
      "/bills/pay",
      payEarlier,
      "pay-dairy-earlier-0001",
    );
    expect(paidEarlier.status, JSON.stringify(paidEarlier.body)).toBe(200);
    const entryCount = async (value: string) =>
      (await month(fixture, owner, value)).entries.length;
    const startMonth = periodStart.slice(0, 7);
    const beforeBackDated = await entryCount(startMonth);
    const backDated = await books(
      fixture,
      owner,
      "POST",
      "/bills/pay",
      { ...payEarlier, bookDate: periodStart },
      "pay-dairy-earlier-0002",
    );
    expect(backDated).toMatchObject({
      status: 409,
      body: { ok: false, error: "books_bill_not_open" },
    });
    expect(await entryCount(startMonth)).toBe(beforeBackDated);
    const beforeBadClear = await entryCount(thisMonth);
    const badClear = await books(
      fixture,
      owner,
      "POST",
      "/entries",
      {
        bookDate: today,
        memo: "Paper towels",
        lines: [
          { accountCode: "supplies", side: "debit", amount: 1_000 },
          {
            accountCode: "ordinary_deposits",
            subAccountCode: "bank-1",
            side: "credit",
            amount: 1_000,
          },
        ],
        clears: [{ ...earlierLine, amount: 1_000 }],
      },
      "entry-bad-clear-0001",
    );
    expect(badClear).toMatchObject({
      status: 422,
      body: { ok: false, error: "books_clearing_line_missing" },
    });
    expect(await entryCount(thisMonth)).toBe(beforeBadClear);

    // 14. The attachment collection of FND-05 runs past its grace period: it
    //     deletes an object of the Organisation that no Case names, and each
    //     bill file of the books still reads with the same SHA-256.
    const orphanKey = `attachments/${fixture.organisationId}/slack/${"c".repeat(64)}`;
    await env.ARCHIVE.put(orphanKey, "unreferenced");
    const collection = await collectOrganisationAttachments({
      scope: await requireOrganisationExecutionScope(
        env,
        fixture.organisationId,
      ),
      archive: env.ARCHIVE,
      namespaces: env,
      now: Date.now() + ATTACHMENT_COLLECTION_GRACE_MS + 1_000,
    });
    expect(collection).toMatchObject({
      kind: "collected",
      receipt: { deleted: expect.arrayContaining([orphanKey]) },
    });
    expect(await env.ARCHIVE.get(orphanKey)).toBeNull();
    const afterCollection: Record<string, string> = {};
    for (const file of billFiles) {
      const response = await documentFile(
        fixture,
        owner,
        documents.get(file.filename)!,
      );
      expect(response.status).toBe(200);
      afterCollection[file.filename] = await sha256Hex(
        new Uint8Array(await response.arrayBuffer()),
      );
    }
    expect(afterCollection).toEqual(
      Object.fromEntries(
        Object.entries(stored).map(([name, each]) => [name, each.sha256]),
      ),
    );

    // 15. A bill of the mill with a non-taxable line (the insurance of the
    //     delivery): that line gets no invoice state, so it neither takes
    //     経過措置 nor counts to its limit; the flour keeps 経過措置.
    const insured = await books(
      fixture,
      owner,
      "POST",
      "/bills",
      {
        bookDate: today,
        supplierId: MILL,
        memo: "Flour with delivery insurance",
        lines: [
          {
            accountCode: "purchases",
            taxCategory: "purchase_non_taxable",
            amount: 4_000,
          },
          {
            accountCode: "purchases",
            taxCategory: "purchase_8_reduced",
            amount: 54_000,
          },
        ],
      },
      "bill-mill-insured-0001",
    );
    expect(insured.status, JSON.stringify(insured.body)).toBe(200);
    const insuredEntry = await entryIn(
      fixture,
      thisMonth,
      entryId(insured.body),
    );
    expect(lineFacts(insuredEntry)).toEqual([
      ["purchases", null, "debit", 4_000, "purchase_non_taxable", null],
      [
        "purchases",
        null,
        "debit",
        54_000,
        "purchase_8_reduced",
        "transitional",
      ],
      [
        "accounts_payable",
        `supplier-${MILL}`,
        "credit",
        58_000,
        "outside_scope",
        null,
      ],
    ]);

    await writeArtifact("plan-110/purchases.json", {
      payRefusals: {
        namedTwice: payRequest.bills.length,
        backDated: backDated.body,
        badClear: badClear.body,
      },
      substituted: ["Gmail", "the model provider (OpenRouter)"],
      real: [
        "Platform Worker and Actors",
        "the mailbox agent's turn and its stage_supplier_bill tool",
        "the one-time read of the bill photo",
        "the ledger engine",
        "Commerce and Kitchen lots",
        "the attachment collection pass of FND-05",
      ],
      inbox: {
        rowsOfLinkedSender: 2,
        rowsOfUnlinkedSenderOfKnownSupplier: 1,
        rowsOfOtherSender: 0,
        unlinkedSender: {
          agent: staged.get("att_mill_scan"),
          reason: scanRow.reason,
          confirmWithoutCheck: (unchecked.body as Record<string, unknown>)
            .error,
        },
        otherSender: staged.get("att_stranger_pdf"),
        repeatInTurn,
        afterConfirm: agent.stageResults().get("att_dairy_pdf"),
        sameFileAfterSetAside: agent.stageResults().get("att_cups_pdf"),
        storedFiles: stored,
        attachmentReads: gmail.attachmentReads.length,
      },
      imageReads: {
        reads: agent.reads,
        photo: photoRow.lines,
        scan: scanRow.lines,
      },
      confirmed: {
        photo: lineFacts(photoEntry),
        pdf: lineFacts(pdfEntry),
        scanWithNoTNumber: lineFacts(scanEntry),
        transitionalCreditPercentOnBillDate: transitionalRate,
      },
      limit: {
        periodStart,
        earlierTransitional: EARLIER,
        repeatOfEarlierBill: "same entry",
        splitWithReturn: lineFacts(pdfEntry).slice(0, 3),
        repeatOfConfirm: "same entry",
        nonTaxableLine: lineFacts(insuredEntry),
      },
      printedTNumberOfBill: {
        printed: MILL_PRINTED,
        directory: null,
        row: scanRow.registrationNumber,
        entry: scanEntry.registrationNumber,
        reason: scanRow.reason,
      },
      lotCost: lotCost ?? null,
      openBills: {
        before: openBefore.map(openFacts),
        after: openAfter.map(openFacts),
      },
      payment: {
        lines: lineFacts(payment).map((line) => line.slice(0, 4)),
        repeat: "same entry",
        again: (paidTwice.body as Record<string, unknown>).error,
      },
      statement: {
        line: [bankLine.text, bankLine.amount, bankLine.state],
        matchedEntry: bankLine.entries[0]?.entryId === payment.entryId,
        newEntries: entriesAfter - entriesBefore,
      },
      attachmentCollection: {
        outcome: collection.kind,
        orphanDeleted: true,
        billFilesAfter: afterCollection,
      },
      elsewhere: {
        payoutWithRefundAndFee: "books-payouts.test.ts",
        stockOfTwoMonths: "books-month-stock.test.ts",
      },
    });
  },
);

/**
 * The mailbox agent and the reader of a photo, with fixed scripts. A mailbox
 * turn reads its Case, stages each PDF or image attachment of each message
 * (the first file twice, to show that a repeat adds nothing), with the
 * supplier that the mail names when the journey gives one, and chooses no
 * reply. A read answers the fields of its photo.
 */
class BillAgent {
  reads = 0;
  /** Each thread whose turn ended, as many times as it ended. */
  readonly finished: string[] = [];
  /** The answer of the second call for the same file in one turn. */
  readonly repeats = new Map<string, string>();
  private readonly answers = new Map<string, string>();
  private readonly results = new Map<string, string>();
  /** The supplier that the mail of each message names, if any. */
  private readonly suppliers = new Map<string, string>();

  names(messageId: string, supplier: string): void {
    this.suppliers.set(messageId, supplier);
  }

  readAnswer(bytes: Uint8Array, answer: unknown): void {
    this.answers.set(encodeBase64(bytes), JSON.stringify(answer));
  }

  stageResults(): ReadonlyMap<string, string> {
    return this.results;
  }

  async answer({
    request,
  }: Parameters<HttpResponseResolver>[0]): Promise<Response> {
    const body: unknown = await request.json();
    const text = JSON.stringify(body);
    if (text.includes(READ_INSTRUCTIONS)) {
      const known = [...this.answers].find(([photo]) => text.includes(photo));
      if (known === undefined) throw new Error("A read of an unknown photo");
      this.reads += 1;
      return openRouterText(known[1], `bill_read_${this.reads}`);
    }
    const messages =
      isRecord(body) && Array.isArray(body.messages) ? body.messages : [];
    const tools = messages.filter(
      (message): message is Record<string, unknown> =>
        isRecord(message) && message.role === "tool",
    );
    if (tools.length === 0)
      return openRouterToolCall("read_email_case", {}, "bills_case");
    const cases = String(tools[0]!.content);
    const files = [...cases.matchAll(/\[message ([^\]]+)\]/gu)].flatMap(
      (match) => {
        const section = cases.slice(match.index).split("---")[0] ?? "";
        return [
          ...section.matchAll(/\(([a-z/]+), [0-9]+ bytes, id: ([a-z_]+)\)/gu),
        ]
          .filter((file) => /pdf|image/u.test(file[1]!))
          .map((file) => {
            const supplier = this.suppliers.get(match[1]!);
            return {
              messageId: match[1]!,
              attachmentId: file[2]!,
              ...(supplier === undefined ? {} : { supplier }),
            };
          });
      },
    );
    // The first PDF is staged twice.
    const calls = files.length === 0 ? [] : [...files, files[0]!];
    const done = tools.length - 1;
    for (const [index, result] of tools.slice(1).entries()) {
      const call = calls[index];
      if (call === undefined) continue;
      const output = String(result.content);
      if (index === files.length) this.repeats.set(call.attachmentId, output);
      else this.results.set(call.attachmentId, output);
    }
    const next = calls[done];
    if (next !== undefined)
      return openRouterToolCall(
        "stage_supplier_bill",
        next,
        `bills_stage_${done}`,
      );
    if (done === calls.length)
      return openRouterToolCall("email_no_reply", {}, "bills_no_reply");
    this.finished.push(/Gmail thread ([a-z_]+)/u.exec(text)?.[1] ?? "");
    return openRouterText("The bills wait in the books.", "bills_done");
  }
}

/** Runs the Connector's due mail work until the agent ended each thread's turn. */
async function turnsOf(
  connector: MailboxConnector,
  agent: BillAgent,
  threads: readonly string[],
): Promise<void> {
  await expect
    .poll(
      async () => {
        await runDueMailWork(connector);
        return threads.every((thread) => agent.finished.includes(thread));
      },
      { timeout: 90_000, interval: 500 },
    )
    .toBe(true);
  await finishReplyTurns(connector);
}

/** The account, sub-account, side, amount, tax category and invoice state of each line. */
function lineFacts(entry: LedgerEntry) {
  return entry.lines.map((line) => [
    line.accountCode,
    line.subAccountCode,
    line.side,
    line.amount,
    line.taxCategory,
    line.invoiceState,
  ]);
}

function openFacts(item: LedgerOpenItem) {
  return [item.entryId, item.openAmount];
}

function draftEntryId(body: unknown): string {
  if (!isRecord(body) || typeof body.entryId !== "string")
    throw new Error(`No posted row: ${JSON.stringify(body)}`);
  return body.entryId;
}

async function entryIn(
  fixture: MemoryFixture,
  value: string,
  id: string,
): Promise<LedgerEntry> {
  const entry = (await month(fixture, fixture.author, value)).entries.find(
    (each) => each.entryId === id,
  );
  if (entry === undefined) throw new Error(`No entry ${id}`);
  return entry;
}

/** The open bills of the dairy, as the Accounts sheet reads them. */
async function openBills(
  fixture: MemoryFixture,
): Promise<readonly LedgerOpenItem[]> {
  const read = await books(
    fixture,
    fixture.author,
    "GET",
    `/open-items?subAccountCode=${SUB}`,
  );
  expect(read.status, JSON.stringify(read.body)).toBe(200);
  const parsed = parseLedgerOpenItemList(read.body);
  if (!parsed.ok) throw new Error(JSON.stringify(read.body));
  return parsed.value.items;
}

/** The document of each file name of the rows that wait. */
async function documentsByFile(
  fixture: MemoryFixture,
  rows: readonly LedgerDraft[],
): Promise<ReadonlyMap<string, string>> {
  const named = new Map<string, string>();
  for (const documentId of rows.flatMap((row) => row.documentIds)) {
    const read = await books(
      fixture,
      fixture.author,
      "GET",
      `/documents/${documentId}`,
    );
    expect(read.status, JSON.stringify(read.body)).toBe(200);
    if (isRecord(read.body) && typeof read.body.fileName === "string")
      named.set(read.body.fileName, documentId);
  }
  return named;
}

/** A lot of an ingredient in stock with no invoice cost. */
async function receiveLot(
  fixture: MemoryFixture,
): Promise<Readonly<{ itemId: string; lotId: string }>> {
  const native = providerClient();
  const before = await readPortalCosts(
    fixture.author,
    fixture.paths.organisation,
  );
  const stock = await native.readStockSnapshot(MERCHANT_ID);
  if (!stock.ok) throw new Error("No stock snapshot");
  const positions = stock.value.commerce.resources.inventoryPositions;
  const ingredient = before.items.find(
    (item) =>
      item.category === "ingredient" &&
      positions.some((position) => position.inventoryItemId === item.id),
  );
  const stockItem = stock.value.commerce.resources.inventoryItems.find(
    (item) => item.id === ingredient?.id,
  );
  const position = positions.find(
    (each) => each.inventoryItemId === ingredient?.id,
  );
  if (
    ingredient === undefined ||
    stockItem === undefined ||
    position === undefined
  )
    throw new Error("The demo has no ingredient in stock");
  const now = new Date();
  const received = await native.receiveInventory({
    merchantId: MERCHANT_ID,
    expectedMerchantRevision: stock.value.commerce.merchantRevision,
    idempotencyKey: "books_purchases_lot_1",
    purchase: { kind: "unlinked" },
    receiptId: "receipt_books_purchases_lot_1",
    receiptLineId: "receipt_line_books_purchases_lot_1",
    inventoryItemId: stockItem.id,
    inventoryItemRevision: stockItem.revision,
    inventoryPositionId: position.id,
    inventoryPositionRevision: position.revision,
    locationId: position.locationId,
    receivedQuantity: { amount: 5, scale: 0, unit: ingredient.baseUnit },
    lot: {
      kind: "tracked",
      lotId: "lot_books_purchases_1",
      lotCode: "MAIL-LOT-1",
      expiry: {
        kind: "expires",
        expiresAt: new Date(now.getTime() + 30 * 86_400_000).toISOString(),
      },
    },
    receivedAt: now.toISOString(),
  });
  expect(received, JSON.stringify(received)).toMatchObject({
    ok: true,
    value: { outcome: "applied" },
  });
  return { itemId: stockItem.id, lotId: "lot_books_purchases_1" };
}

async function commercePost(
  fixture: MemoryFixture,
  path: string,
  body: unknown,
): Promise<Readonly<{ status: number; body: unknown }>> {
  const headers = commerceHeaders(fixture.author.session);
  headers.set("idempotency-key", crypto.randomUUID());
  const response = await exports.default.fetch(
    `https://localhost${fixture.paths.organisation}/${path}`,
    { method: "POST", headers, body: JSON.stringify(body) },
  );
  return { status: response.status, body: await response.json() };
}

/** A bank statement file, as the Close sheet sends it. */
async function uploadStatement(
  fixture: MemoryFixture,
  path: string,
  file: Uint8Array,
) {
  const form = new FormData();
  form.set("file", new File([file], "statement.csv", { type: "text/csv" }));
  const headers = commerceHeaders(fixture.author.session);
  headers.delete("content-type");
  headers.set("idempotency-key", crypto.randomUUID());
  const response = await exports.default.fetch(
    `https://localhost${fixture.paths.organisation}/books${path}`,
    { method: "POST", headers, body: form },
  );
  const body: unknown = await response.json();
  expect(response.status, JSON.stringify(body)).toBe(200);
  const parsed = parseBooksStatementUploadResult(body);
  if (!parsed.ok) throw new Error(JSON.stringify(body));
  return parsed.value;
}
