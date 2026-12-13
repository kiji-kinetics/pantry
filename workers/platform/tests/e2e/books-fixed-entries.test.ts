// Plan 110 phase 6: the fixed entries of the books. An admin adds the rent of
// the shop with its contract file (a form with a PDF), a phone subscription
// that ends with last month, and a loan with the CSV of its bank's repayment
// schedule (返済予定表, Japanese headers and amounts with commas). A CSV whose
// principal does not sum to the drop of its balance is refused. The admin
// posts last month, which has ended: the journal has the three entries with
// the right accounts, the rent with its tax, its T-number and its contract,
// and the loan payment split into 借入金 and 支払利息 by the row of that
// month. A second post writes nothing, and this month, which has not ended,
// is refused. An operator can read, add or post none of it. The admin asks
// the chat agent for the shop's insurance: the card adds nothing until the
// admin confirms it, and an operator cannot confirm it. The engine journey
// proves the end, the closed month and the export (ledger-engine.test.ts).
import { exports } from "cloudflare:workers";
import { expect, it } from "vitest";
import {
  ledgerLocalDate,
  ledgerPreviousMonth,
  parseLedgerFixedEntry,
  parseLedgerFixedEntryList,
  type LedgerEntry,
} from "@kiji-kinetics/ledger-contracts";
import { parseBooksFixedEntriesPostResult } from "@kiji-kinetics/area-books-contract/ui/fixed-entries";

import { writeArtifact } from "./bake-support";
import { books, month, row } from "./books-support";
import { draftAction, onlyDraft } from "./chat-journey-support";
import { commerceHeaders } from "./commerce-support";
import { controlBase } from "./device-fleet-support";
import {
  installMemoryFixture,
  joinMember,
  type Member,
  type MemoryFixture,
} from "./memory-support";
import {
  installScriptedModel,
  lastScriptedOutput,
  scriptedChat,
} from "./scripted-agent-support";

it(
  "adds rent with its contract, a subscription with an end and a loan from its bank's schedule, posts a month that has ended one time with the loan split, refuses an operator, and adds the insurance from the agent's card that the admin confirms",
  { timeout: 300_000 },
  async (): Promise<void> => {
    const fixture = await installMemoryFixture();
    const owner = fixture.author;
    const admin = await joinMember(
      fixture.organisationId,
      "fixed-admin",
      "admin",
    );
    const operator = await joinMember(
      fixture.organisationId,
      "fixed-register",
      "operator",
    );
    const thisMonth = ledgerLocalDate(
      new Date().toISOString(),
      "Asia/Tokyo",
    ).slice(0, 7);
    const lastMonth = ledgerPreviousMonth(thisMonth);
    const firstMonth = ledgerPreviousMonth(lastMonth);
    const setUp = await books(fixture, owner, "POST", "/setup", {
      form: "company",
      businessYearStartMonth: 4,
      firstMonth,
      taxMethod: "standard",
      openingMemo: "Opening balances",
      openingLines: [
        { accountCode: "ordinary_deposits", side: "debit", amount: 3_000_000 },
        { accountCode: "capital_stock", side: "credit", amount: 1_000_000 },
        { accountCode: "loans_payable", side: "credit", amount: 2_000_000 },
      ],
    });
    expect(setUp.status, JSON.stringify(setUp.body)).toBe(200);

    // 1. The rent, with its contract as a PDF in the form.
    const rent = await addWithContract(fixture, admin, {
      kind: "rent",
      memo: "Rent of the shop",
      counterparty: "清澄ビル",
      registrationNumber: "T1234567890123",
      amount: 220_000,
      dayOfMonth: 25,
      firstMonth,
    });
    expect(rent.status, JSON.stringify(rent.body)).toBe(200);
    const rentEntry = parseLedgerFixedEntry(rent.body);
    if (!rentEntry.ok) throw new Error(JSON.stringify(rent.body));
    expect(rentEntry.value.documentIds).toHaveLength(1);
    expect(rentEntry.value.debit).toMatchObject({
      accountCode: "rent",
      invoiceState: "qualified",
    });

    // 2. A phone line that ends with last month, as JSON with no file.
    const phoneKey = crypto.randomUUID();
    const phoneRequest = {
      kind: "subscription",
      memo: "Phone line",
      counterparty: "Hikari Telecom",
      amount: 6_600,
      dayOfMonth: 31,
      firstMonth,
      endMonth: lastMonth,
    };
    const phone = await books(
      fixture,
      admin,
      "POST",
      "/fixed-entries",
      phoneRequest,
      phoneKey,
    );
    expect(phone.status, JSON.stringify(phone.body)).toBe(200);
    const phoneAgain = await books(
      fixture,
      admin,
      "POST",
      "/fixed-entries",
      phoneRequest,
      phoneKey,
    );
    expect(phoneAgain.body).toEqual(phone.body);

    // 3. The loan from the bank's CSV: three payments, one in each month.
    //    A CSV whose principal does not sum to the drop of its balance is
    //    refused.
    const scheduleCsv = [
      "返済日,元金,利息,残高",
      `${firstMonth.replace("-", "/")}/27,"100,000","5,000","1,900,000"`,
      `${lastMonth.replace("-", "/")}/27,"100,000","4,750","1,800,000"`,
      `${thisMonth.replace("-", "/")}/27,"100,000","4,500","1,700,000"`,
    ].join("\r\n");
    const badLoan = await books(
      fixture,
      admin,
      "POST",
      "/fixed-entries",
      {
        kind: "loan",
        memo: "Loan of the bank",
        firstMonth,
        scheduleCsv: scheduleCsv.replace('"1,700,000"', '"1,650,000"'),
      },
      crypto.randomUUID(),
    );
    expect(badLoan.status).toBe(422);
    expect(badLoan.body).toMatchObject({ error: "books_schedule_invalid" });
    const loan = await books(
      fixture,
      admin,
      "POST",
      "/fixed-entries",
      {
        kind: "loan",
        memo: "Loan of the bank",
        counterparty: "日本政策金融公庫",
        firstMonth,
        scheduleCsv,
      },
      crypto.randomUUID(),
    );
    expect(loan.status, JSON.stringify(loan.body)).toBe(200);
    const loanEntry = parseLedgerFixedEntry(loan.body);
    if (!loanEntry.ok) throw new Error(JSON.stringify(loan.body));
    expect(loanEntry.value.schedule).toHaveLength(3);
    expect(loanEntry.value.endMonth).toBe(thisMonth);

    // 4. An operator reads, adds and posts none of it.
    const operatorRead = await books(
      fixture,
      operator,
      "GET",
      "/fixed-entries",
    );
    const operatorAdd = await books(
      fixture,
      operator,
      "POST",
      "/fixed-entries",
      phoneRequest,
      crypto.randomUUID(),
    );
    const operatorPost = await books(
      fixture,
      operator,
      "POST",
      `/months/${lastMonth}/fixed-entries`,
      {},
    );
    for (const refused of [operatorRead, operatorAdd, operatorPost])
      expect([403, 404]).toContain(refused.status);

    // 5. The admin posts last month: one entry for each contract.
    const before = (await month(fixture, admin, lastMonth)).entries.length;
    const first = await postMonth(fixture, admin, lastMonth);
    expect(first).toEqual({ month: lastMonth, posted: 3, inBooks: 0 });
    const posted = (await month(fixture, admin, lastMonth)).entries.filter(
      (entry) => entry.source.kind === "fixed_entry",
    );
    expect(posted).toHaveLength(3);
    const of = (memo: string): LedgerEntry => {
      const found = posted.find((entry) => entry.memo === memo);
      if (found === undefined) throw new Error(`No entry ${memo}`);
      return found;
    };
    const lines = (entry: LedgerEntry) =>
      entry.lines.map((line) => [
        line.accountCode,
        line.side,
        line.amount,
        line.taxCategory,
        line.taxAmount,
        line.invoiceState,
      ]);
    const rentPosted = of("Rent of the shop");
    expect(rentPosted.bookDate).toBe(`${lastMonth}-25`);
    expect(rentPosted.registrationNumber).toBe("T1234567890123");
    expect(rentPosted.documentIds).toEqual(rentEntry.value.documentIds);
    expect(lines(rentPosted)).toEqual([
      ["rent", "debit", 220_000, "purchase_10", 20_000, "qualified"],
      ["ordinary_deposits", "credit", 220_000, "outside_scope", 0, null],
    ]);
    const phonePosted = of("Phone line");
    expect(phonePosted.bookDate.slice(0, 7)).toBe(lastMonth);
    expect(lines(phonePosted)[0]).toEqual([
      "communication",
      "debit",
      6_600,
      "purchase_10",
      600,
      "small_amount",
    ]);
    const loanPosted = of("Loan of the bank");
    expect(loanPosted.bookDate).toBe(`${lastMonth}-27`);
    expect(
      loanPosted.lines.map((line) => [
        line.accountCode,
        line.side,
        line.amount,
      ]),
    ).toEqual([
      ["loans_payable", "debit", 100_000],
      ["interest_expense", "debit", 4_750],
      ["ordinary_deposits", "credit", 104_750],
    ]);
    const after = await month(fixture, admin, lastMonth);
    expect(after.entries).toHaveLength(before + 3);
    expect(row(after, "loans_payable")?.closing).toBe(1_900_000);

    // 6. A second post writes nothing; this month has not ended.
    const second = await postMonth(fixture, admin, lastMonth);
    expect(second).toEqual({ month: lastMonth, posted: 0, inBooks: 3 });
    expect((await month(fixture, admin, lastMonth)).entries).toHaveLength(
      before + 3,
    );
    const early = await books(
      fixture,
      admin,
      "POST",
      `/months/${thisMonth}/fixed-entries`,
      {},
    );
    expect(early.body).toMatchObject({ error: "period_not_ended" });

    // 7. The admin asks the agent for the insurance of the shop. The card
    //    adds nothing until the admin confirms it; an operator cannot.
    const journey = installScriptedModel({
      ADDINSURANCE: {
        tool: "books_fixed_entry_propose",
        args: {
          kind: "insurance",
          memo: "Shop insurance",
          counterparty: "Tokio Insurance",
          registrationNumber: null,
          amount: 12_000,
          dayOfMonth: 10,
          firstMonth: thisMonth,
          endMonth: null,
          scheduleCsv: null,
        },
        ask: ["books.settings.change"],
      },
    });
    const chat = await scriptedChat(fixture, admin, "ADDINSURANCE");
    expect(lastScriptedOutput(journey, "ADDINSURANCE")).toContain(
      "configuration_drafted",
    );
    const card = await onlyDraft(fixture, admin, chat);
    expect(card).toMatchObject({
      state: "pending",
      actionLabel: "Add the fixed entry",
      staffMayConfirm: false,
    });
    expect(await memos(fixture, admin)).not.toContain("Shop insurance");
    const cardByOperator = await draftAction(
      fixture,
      operator,
      chat,
      card,
      "confirm",
    );
    expect(cardByOperator.status).not.toBe(200);
    const confirmed = await draftAction(fixture, admin, chat, card, "confirm");
    expect(confirmed.status, await confirmed.clone().text()).toBe(200);
    expect(await confirmed.json()).toMatchObject({
      draft: { state: "settled", receiptCode: "accepted" },
    });
    const listed = await list(fixture, admin);
    const insurance = listed.find((each) => each.memo === "Shop insurance");
    expect(insurance).toMatchObject({
      debit: { accountCode: "insurance", invoiceState: null },
      credit: { accountCode: "ordinary_deposits" },
      amount: 12_000,
      firstMonth: thisMonth,
      state: "active",
      actor: { kind: "person" },
    });
    expect(listed.map((each) => each.memo)).toEqual([
      "Rent of the shop",
      "Phone line",
      "Loan of the bank",
      "Shop insurance",
    ]);

    await writeArtifact("plan-110/fixed-entries.json", {
      months: { firstMonth, lastMonth, thisMonth },
      fixedEntries: listed.map((each) => ({
        memo: each.memo,
        account: each.debit.accountCode,
        amount: each.amount,
        schedule: each.schedule.length,
        months: [each.firstMonth, each.endMonth],
        contract: each.documentIds.length > 0,
      })),
      badSchedule: badLoan.body,
      operator: [operatorRead, operatorAdd, operatorPost].map(
        (each) => each.status,
      ),
      firstPost: first,
      journal: posted.map((entry) => ({
        memo: entry.memo,
        bookDate: entry.bookDate,
        source: entry.source,
        lines: lines(entry),
      })),
      secondPost: second,
      notEnded: early.body,
      card: { summary: card.summary, actionLabel: card.actionLabel },
      cardByOperator: cardByOperator.status,
    });
  },
);

/** A new fixed entry with its contract file, as the drawer sends it. */
async function addWithContract(
  fixture: MemoryFixture,
  person: Member,
  request: unknown,
): Promise<Readonly<{ status: number; body: unknown }>> {
  const form = new FormData();
  form.set("request", JSON.stringify(request));
  form.set(
    "contract",
    new File([new TextEncoder().encode("%PDF-1.4 lease 2026")], "lease.pdf", {
      type: "application/pdf",
    }),
  );
  const headers = commerceHeaders(person.session);
  headers.delete("content-type");
  headers.set("idempotency-key", crypto.randomUUID());
  const response = await exports.default.fetch(
    `${controlBase(fixture.organisationId)}/books/fixed-entries`,
    { method: "POST", headers, body: form },
  );
  return { status: response.status, body: await response.json() };
}

async function postMonth(
  fixture: MemoryFixture,
  person: Member,
  value: string,
) {
  const answer = await books(
    fixture,
    person,
    "POST",
    `/months/${value}/fixed-entries`,
    {},
  );
  expect(answer.status, JSON.stringify(answer.body)).toBe(200);
  const parsed = parseBooksFixedEntriesPostResult(answer.body);
  if (!parsed.ok) throw new Error(JSON.stringify(answer.body));
  return parsed.value;
}

async function list(fixture: MemoryFixture, person: Member) {
  const read = await books(fixture, person, "GET", "/fixed-entries");
  expect(read.status, JSON.stringify(read.body)).toBe(200);
  const parsed = parseLedgerFixedEntryList(read.body);
  if (!parsed.ok) throw new Error(JSON.stringify(read.body));
  return parsed.value.fixedEntries;
}

async function memos(fixture: MemoryFixture, person: Member) {
  return (await list(fixture, person)).map((each) => each.memo);
}
