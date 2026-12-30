// Plan 200, wave 4: the postings of each day are operations (FND-12, BKS-01).
// The owner asks Sous Chef to post a bill of the dairy, and then to pay each
// open bill of the dairy from the bank. Each step waits on one card of the
// owner: another admin, an operator and a viewer cannot answer it, and
// nothing posts before the answer. The books calculate the total of the
// payment. While the card of the payment waits, the admin pays one of the
// bills on the Books page: the owner's answer then posts nothing, the card
// shows the new total, and the second answer pays only the bill that is
// open. The trial balance agrees after each step. A second send of one
// request posts one entry, and the same key with other values is refused. A
// date before the books, an account that the chart does not have and a
// person with a lower role post nothing, and each refusal has words in
// English and Japanese. The model answers from a script and only chooses the
// tool call: product code reads the books, makes the cards and posts.
import { expect, it } from "vitest";
import { parseLedgerOpenItemList } from "@kiji-kinetics/ledger-contracts";

import { writeArtifact } from "./bake-support";
import { books, booksDate, month, postedEntry, row } from "./books-support";
import {
  installMemoryFixture,
  joinMember,
  type MemoryFixture,
  type Member,
} from "./memory-support";
import {
  agentKnowsTheEnd,
  decideOperation,
  operate,
  waitingOperations,
} from "./operation-support";
import { openReadShop } from "./read-journey-support";
import { DAIRY, booksMonths, openBooks } from "./read-shops/books";
import {
  installScriptedModel,
  lastScriptedOutput,
  scriptedChat,
} from "./scripted-agent-support";

const DAIRY_ACCOUNT = `supplier-${DAIRY}`;

it(
  "posts a supplier's bill and pays the open bills on the owner's cards, pays only what is open after a payment on the page, posts one entry for one request, and refuses a wrong date, a wrong account and a lower role",
  { timeout: 300_000 },
  async (): Promise<void> => {
    const fixture = await installMemoryFixture();
    const { author: owner, reviewer: admin, viewer, organisationId } = fixture;
    const operator = await joinMember(organisationId, "books-ops", "operator");
    await openReadShop(owner);
    await openBooks(fixture);
    const { ended, year } = booksMonths();
    const today = booksDate();
    const thisMonth = today.slice(0, 7);

    // 1. The shop owes the dairy one bill of last month.
    const before = await openBills(fixture, owner);
    expect(before.map((bill) => bill.openAmount)).toEqual([8_640]);
    const olderBill = before[0]!;

    const billArgs = {
      bookDate: today,
      supplierId: DAIRY,
      memo: "Cream for the weekend",
      lines: [
        {
          accountCode: "purchases",
          taxCategory: "purchase_8_reduced",
          amount: 5_400,
        },
      ],
      lots: null,
    };
    const journey = installScriptedModel({
      POSTBILL: {
        tool: "books_bill_post",
        args: billArgs,
        ask: ["books.entry.post"],
      },
      PAYDAIRY: {
        tool: "books_bill_pay",
        args: {
          bookDate: today,
          subAccountCode: DAIRY_ACCOUNT,
          bills: null,
          paidFrom: "bank",
          bankCode: null,
          fee: 220,
        },
        ask: ["books.bills.pay"],
      },
    });

    // 2. The owner asks for the bill. The card names the supplier and the
    //    total, and nothing posts. Only the owner answers the card.
    const billChat = await scriptedChat(fixture, owner, "POSTBILL");
    expect(lastScriptedOutput(journey, "POSTBILL")).toContain(
      "operation_staged",
    );
    // The agent gets the card without the text of a person.
    expect(lastScriptedOutput(journey, "POSTBILL")).not.toContain(
      "Corner Dairy",
    );
    const [billCard, ...otherCards] = await waitingOperations(fixture, owner);
    if (billCard === undefined) throw new Error("No card waits for the owner");
    expect(otherCards).toEqual([]);
    expect(billCard).toMatchObject({
      operation: "books_bill.post",
      level: 2,
      title: { en: "Post a supplier's bill", ja: "仕入先の請求書を記帳" },
    });
    expect(billCard.facts).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          label: { en: "Date", ja: "日付" },
          after: today,
        }),
        expect.objectContaining({
          label: { en: "Supplier", ja: "仕入先" },
          after: "Corner Dairy",
          written: true,
        }),
        expect.objectContaining({
          label: { en: "Memo", ja: "摘要" },
          after: "Cream for the weekend",
          written: true,
        }),
        expect.objectContaining({
          label: { en: "Total", ja: "合計" },
          after: "¥5,400",
        }),
      ]),
    );
    expect(await openBills(fixture, owner)).toHaveLength(1);
    for (const person of [admin, operator, viewer])
      expect(
        (await decideOperation(fixture, person, billCard, "allow")).status,
      ).toBe(404);
    expect(await openBills(fixture, owner)).toHaveLength(1);
    const billAllowed = await decideOperation(
      fixture,
      owner,
      billCard,
      "allow",
    );
    expect(billAllowed.status, JSON.stringify(billAllowed.body)).toBe(200);
    await agentKnowsTheEnd(owner, billChat);
    const billEntry = await postedEntry(
      fixture,
      owner,
      (billAllowed.body as { outcome: unknown }).outcome,
    );
    expect(billEntry).toMatchObject({
      bookDate: today,
      memo: "Cream for the weekend",
      counterparty: "Corner Dairy",
      source: { kind: "bill" },
      actor: { kind: "person", id: owner.userId },
    });
    expect(
      billEntry.lines.map((line) => [
        line.accountCode,
        line.subAccountCode,
        line.side,
        line.amount,
      ]),
    ).toEqual([
      ["purchases", null, "debit", 5_400],
      ["accounts_payable", DAIRY_ACCOUNT, "credit", 5_400],
    ]);
    const owed = await openBills(fixture, owner);
    expect(owed.map((bill) => bill.openAmount).sort()).toEqual([5_400, 8_640]);

    // 3. The owner asks to pay each open bill of the dairy. The books
    //    calculate the total of the card.
    const payChat = await scriptedChat(fixture, owner, "PAYDAIRY");
    expect(lastScriptedOutput(journey, "PAYDAIRY")).toContain(
      "operation_staged",
    );
    const [payCard] = await waitingOperations(fixture, owner);
    if (payCard === undefined) throw new Error("No card waits for the owner");
    const payFacts = (card: typeof payCard) =>
      Object.fromEntries(card.facts.map((each) => [each.label.en, each.after]));
    expect(payCard.operation).toBe("books_bill.pay");
    expect(payFacts(payCard)).toMatchObject({
      Bills: "2",
      Total: "¥14,040",
      "Transfer fee": "¥220",
      "Paid from": { en: "A bank account" },
      Date: today,
    });

    // 4. The admin pays the older bill on the Books page while the card
    //    waits. The owner's answer posts nothing: the card has the values of
    //    now, and the owner answers again. Only the open bill is paid.
    const onPage = await books(
      fixture,
      admin,
      "POST",
      "/bills/pay",
      {
        bookDate: today,
        subAccountCode: DAIRY_ACCOUNT,
        bills: [{ entryId: olderBill.entryId, lineNo: olderBill.lineNo }],
        paidFrom: { kind: "bank" },
        fee: 0,
      },
      `books-ops-pay-${crypto.randomUUID()}`,
    );
    expect(onPage.status, JSON.stringify(onPage.body)).toBe(200);
    const payments = async () =>
      (await month(fixture, owner, thisMonth)).entries.filter((entry) =>
        entry.lines.some(
          (line) =>
            line.accountCode === "accounts_payable" && line.side === "debit",
        ),
      );
    expect(await payments()).toHaveLength(1);
    const stale = await decideOperation(fixture, owner, payCard, "allow");
    expect(stale).toMatchObject({
      status: 409,
      body: { error: "operation_values_changed" },
    });
    expect(await payments()).toHaveLength(1);
    const [newCard, ...noOther] = await waitingOperations(fixture, owner);
    if (newCard === undefined) throw new Error("The card does not wait");
    expect(noOther).toEqual([]);
    expect(payFacts(newCard)).toMatchObject({ Bills: "1", Total: "¥5,400" });
    const paid = await decideOperation(fixture, owner, newCard, "allow");
    expect(paid.status, JSON.stringify(paid.body)).toBe(200);
    await agentKnowsTheEnd(owner, payChat);
    const payment = await postedEntry(
      fixture,
      owner,
      (paid.body as { outcome: unknown }).outcome,
    );
    expect(
      payment.lines.map((line) => [
        line.accountCode,
        line.subAccountCode,
        line.side,
        line.amount,
      ]),
    ).toEqual([
      ["accounts_payable", DAIRY_ACCOUNT, "debit", 5_400],
      ["fees", null, "debit", 220],
      ["ordinary_deposits", null, "credit", 5_620],
    ]);
    expect(await openBills(fixture, owner)).toEqual([]);
    const afterPayments = await month(fixture, owner, thisMonth);
    expect(afterPayments.trialBalance.debitTotal).toBe(
      afterPayments.trialBalance.creditTotal,
    );
    // The bill of this month and its payment leave nothing owed here.
    expect(row(afterPayments, "accounts_payable")).toMatchObject({
      debit: 5_400 + 8_640,
      credit: 5_400,
    });

    // 5. One request posts one entry, also when the page sends it two
    //    times. The same key with other values posts nothing.
    const expense = {
      bookDate: today,
      payee: "Corner shop",
      purpose: "Milk for the café",
      amount: 800,
      accountCode: "supplies",
      taxCategory: null,
      paidBy: "drawer",
      cardCode: null,
      statementLineId: null,
    };
    const key = `books-ops-milk-${crypto.randomUUID()}`;
    const first = await operate(
      fixture,
      owner,
      "no_receipt_expense.post",
      expense,
      key,
    );
    const second = await operate(
      fixture,
      owner,
      "no_receipt_expense.post",
      expense,
      key,
    );
    expect(first.status, JSON.stringify(first.body)).toBe(200);
    expect(second.body).toEqual(first.body);
    const otherValues = await operate(
      fixture,
      owner,
      "no_receipt_expense.post",
      { ...expense, amount: 900 },
      key,
    );
    expect(otherValues).toMatchObject({
      status: 409,
      body: { error: "idempotency_key_conflict" },
    });
    expect(
      (await month(fixture, owner, thisMonth)).entries.filter(
        (entry) => entry.source.kind === "no_receipt",
      ),
    ).toHaveLength(1);

    // 6. What the books refuse posts nothing, and says why in both
    //    languages: a date before the first month, and an account that the
    //    chart does not have.
    const entries = async () =>
      (await month(fixture, owner, thisMonth)).entries.length;
    const count = await entries();
    const early = await operate(fixture, owner, "no_receipt_expense.post", {
      ...expense,
      bookDate: `${String(Number(year.slice(0, 4)) - 1)}-01-15`,
    });
    const noAccount = await operate(fixture, owner, "no_receipt_expense.post", {
      ...expense,
      accountCode: "no_such_account",
    });
    expect([early.status, early.body]).toMatchObject([
      422,
      {
        error: "period_before_books",
        words: {
          en: "The date is before the first month of the books. Nothing was posted.",
          ja: "日付が帳簿の最初の月より前です。仕訳は記帳されていません。",
        },
      },
    ]);
    expect(noAccount.status).not.toBe(200);
    expect(await entries()).toBe(count);

    // 7. A lower role posts nothing: the request of an operator and of a
    //    viewer is refused, and no card waits for anybody.
    for (const person of [operator, viewer])
      expect(
        await operate(fixture, person, "books_bill.post", billArgs),
      ).toMatchObject({
        status: 404,
        body: { error: "organisation_role_insufficient" },
      });
    expect(await waitingOperations(fixture, operator)).toEqual([]);
    expect(await waitingOperations(fixture, owner)).toEqual([]);
    expect(await entries()).toBe(count);
    expect(await openBills(fixture, owner)).toEqual([]);

    await writeArtifact("plan-200/books-operations.json", {
      months: { ended, thisMonth },
      billCard: { title: billCard.title, facts: billCard.facts },
      payCard: {
        first: payFacts(payCard),
        afterPagePayment: payFacts(newCard),
      },
      staleAnswer: stale.body,
      payment: payment.lines.map((line) => [
        line.accountCode,
        line.side,
        line.amount,
      ]),
      repeat: {
        sameEntry: JSON.stringify(second.body) === JSON.stringify(first.body),
        otherValues: otherValues.body,
      },
      refusals: { early: early.body, noAccount: noAccount.body },
      trialBalance: {
        debitTotal: afterPayments.trialBalance.debitTotal,
        creditTotal: afterPayments.trialBalance.creditTotal,
      },
    });
  },
);

/** The open bills of the dairy, as the Accounts sheet reads them. */
async function openBills(fixture: MemoryFixture, person: Member) {
  const read = await books(
    fixture,
    person,
    "GET",
    `/open-items?subAccountCode=${DAIRY_ACCOUNT}`,
  );
  expect(read.status, JSON.stringify(read.body)).toBe(200);
  const parsed = parseLedgerOpenItemList(read.body);
  if (!parsed.ok) throw new Error(JSON.stringify(read.body));
  return parsed.value.items.filter((item) => item.side === "credit");
}
