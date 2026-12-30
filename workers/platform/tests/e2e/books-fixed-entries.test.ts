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
// admin confirms it, and an operator cannot confirm it. The shop then has two
// bank accounts: the card names the second as the one that pays, the
// insurance posts on it, and its line on the statement of that bank matches.
// The engine journey proves the end, the closed month and the export
// (ledger-engine.test.ts).
import { expect, it } from "vitest";
import {
  ledgerPreviousMonth,
  parseLedgerFixedEntry,
  parseLedgerFixedEntryList,
  type LedgerEntry,
} from "@kiji-kinetics/ledger-contracts";
import { parseBooksFixedEntriesPostResult } from "@kiji-kinetics/area-books-contract/ui/fixed-entries";

import { writeArtifact } from "./bake-support";
import {
  addFixedEntryWithContract,
  books,
  booksDate,
  month,
  row,
  uploadStatement,
  utf8Csv,
} from "./books-support";
import {
  agentKnowsTheEnd,
  decideOperation,
  waitingOperations,
} from "./operation-support";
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
    const thisMonth = booksDate().slice(0, 7);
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
    const rent = await addFixedEntryWithContract(fixture, admin, {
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

    // 7. The shop names two bank accounts. The admin asks the agent for
    //    the insurance of the shop, paid from the second. The card adds
    //    nothing until the admin confirms it; an operator cannot.
    for (const name of ["みずほ銀行 普通", "りそな銀行 普通"]) {
      const named = await books(fixture, admin, "POST", "/statement-accounts", {
        kind: "bank",
        name,
      });
      expect(named.status, JSON.stringify(named.body)).toBe(200);
    }
    const journey = installScriptedModel({
      ADDINSURANCE: {
        tool: "books_fixed_entry_add",
        args: {
          kind: "insurance",
          memo: "Shop insurance",
          counterparty: "Tokio Insurance",
          registrationNumber: null,
          amount: 12_000,
          dayOfMonth: 10,
          firstMonth: lastMonth,
          endMonth: null,
          scheduleCsv: null,
          bankSubAccountCode: "bank-2",
        },
        ask: ["books.settings.change"],
      },
    });
    const chat = await scriptedChat(fixture, admin, "ADDINSURANCE");
    expect(lastScriptedOutput(journey, "ADDINSURANCE")).toContain(
      "operation_staged",
    );
    // The agent gets the card without the text of a person.
    expect(lastScriptedOutput(journey, "ADDINSURANCE")).not.toContain(
      "りそな銀行",
    );
    const [card, ...otherCards] = await waitingOperations(fixture, admin);
    if (card === undefined) throw new Error("No card waits for the admin");
    expect(otherCards).toEqual([]);
    expect(card).toMatchObject({
      operation: "books_fixed_entry.add",
      level: 2,
      title: { en: "Add a fixed entry", ja: "固定仕訳を追加" },
    });
    expect(card.facts).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          label: { en: "Contract", ja: "契約" },
          after: "Shop insurance",
          written: true,
        }),
        expect.objectContaining({
          label: { en: "Each month", ja: "毎月" },
          after: expect.objectContaining({ en: "¥12,000 on day 10" }),
        }),
        expect.objectContaining({
          label: { en: "Paid from", ja: "支払口座" },
          after: "りそな銀行 普通",
          written: true,
        }),
      ]),
    );
    expect(await memos(fixture, admin)).not.toContain("Shop insurance");
    // An operator cannot answer the card of the admin.
    expect(
      (await decideOperation(fixture, operator, card, "allow")).status,
    ).toBe(404);
    expect(await memos(fixture, admin)).not.toContain("Shop insurance");
    const confirmed = await decideOperation(fixture, admin, card, "allow");
    expect(confirmed.status, JSON.stringify(confirmed.body)).toBe(200);
    await agentKnowsTheEnd(admin, chat);
    const listed = await list(fixture, admin);
    const insurance = listed.find((each) => each.memo === "Shop insurance");
    expect(insurance).toMatchObject({
      debit: { accountCode: "insurance", invoiceState: null },
      credit: { accountCode: "ordinary_deposits", subAccountCode: "bank-2" },
      amount: 12_000,
      firstMonth: lastMonth,
      state: "active",
      actor: { kind: "person" },
    });
    expect(listed.map((each) => each.memo)).toEqual([
      "Rent of the shop",
      "Phone line",
      "Loan of the bank",
      "Shop insurance",
    ]);

    // 8. Last month posts the insurance on the second bank account, and its
    //    line on the statement of that bank matches it.
    const third = await postMonth(fixture, admin, lastMonth);
    expect(third).toEqual({ month: lastMonth, posted: 1, inBooks: 3 });
    const moved = await books(
      fixture,
      admin,
      "POST",
      "/entries",
      {
        bookDate: `${lastMonth}-01`,
        memo: "To the second bank account",
        lines: [
          {
            accountCode: "ordinary_deposits",
            subAccountCode: "bank-2",
            side: "debit",
            amount: 100_000,
          },
          { accountCode: "ordinary_deposits", side: "credit", amount: 100_000 },
        ],
      },
      "fixed-journey-transfer",
    );
    expect(moved.status, JSON.stringify(moved.body)).toBe(200);
    const slashed = (day: number) =>
      `${lastMonth}/${String(day).padStart(2, "0")}`.replaceAll("-", "/");
    const statementOfBank = await uploadStatement(
      fixture,
      admin,
      `/statements/bank-2/${lastMonth}`,
      utf8Csv([
        ["日付", "摘要", "お引出し", "お預入れ", "残高"],
        [slashed(1), "振替", "", "100,000", "100,000"],
        [slashed(10), "ﾄｳｷｮｳｶｲｼﾞｮｳ", "12,000", "", "88,000"],
      ]),
    );
    if (statementOfBank.outcome !== "read") throw new Error("The file waits");
    expect(
      statementOfBank.statement.lines.map((each) => [each.text, each.state]),
    ).toEqual([
      ["振替", "matched"],
      ["ﾄｳｷｮｳｶｲｼﾞｮｳ", "matched"],
    ]);

    await writeArtifact("plan-110/fixed-entries.json", {
      secondBank: {
        insuranceCredit: insurance?.credit,
        post: third,
        lines: statementOfBank.statement.lines.map((each) => [
          each.text,
          each.state,
        ]),
      },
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
      card: { operation: card.operation, level: card.level, facts: card.facts },
    });
  },
);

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
