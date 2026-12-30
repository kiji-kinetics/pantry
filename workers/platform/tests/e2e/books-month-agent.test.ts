// Plan 200, the gate of wave 4: a month of the books goes from its first bill
// to the closed month with the agent alone and one person who decides
// (FND-12, BKS-01). The owner asks Sous Chef in words for each step: a bill
// of the dairy, its payment from the bank, the rent as a fixed entry, the
// post of the fixed entries and of the payouts, the close of the first month
// of the books, and the close of the month that ended. Each step waits on one
// card of the owner, and nothing posts before the answer. A close is a card
// of level 3, and an operator cannot answer it. While the month before is
// open, and while a row waits, the close gets no card but the check that
// fails. The closed month has a trial balance that agrees, takes no new
// entry, and a second close changes nothing. An operator and a viewer close
// nothing. The model answers from a script and only chooses the tool call:
// product code reads the books, makes the cards, posts and closes.
import { expect, it } from "vitest";
import { parseBooksMonthCloseView } from "@kiji-kinetics/area-books-contract/ui/month-close";

import { writeArtifact } from "./bake-support";
import { books, month } from "./books-support";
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

it(
  "takes a month from its first bill to its close on the owner's cards, gives a close with a failing check no card, closes each month one time, and refuses a person without the role",
  { timeout: 300_000 },
  async (): Promise<void> => {
    const fixture = await installMemoryFixture();
    const { author: owner, viewer, organisationId } = fixture;
    const operator = await joinMember(
      organisationId,
      "books-close",
      "operator",
    );
    await openReadShop(owner);
    await openBooks(fixture);
    // The books start with the month before last; last month has ended.
    const { ended, year: firstMonth } = booksMonths();

    const close = (value: string, safeCount: number) => ({
      month: value,
      safeCount,
      postSafeDifference: false,
    });
    const journey = installScriptedModel({
      POSTBILL: {
        tool: "books_bill_post",
        args: {
          bookDate: `${ended}-20`,
          supplierId: DAIRY,
          memo: "Cream for the month end",
          lines: [
            {
              accountCode: "purchases",
              taxCategory: "purchase_8_reduced",
              amount: 5_400,
            },
          ],
          lots: null,
        },
        ask: ["books.entry.post"],
      },
      PAYDAIRY: {
        tool: "books_bill_pay",
        args: {
          bookDate: `${ended}-25`,
          subAccountCode: `supplier-${DAIRY}`,
          bills: null,
          paidFrom: "bank",
          bankCode: null,
          fee: 220,
        },
        ask: ["books.bills.pay"],
      },
      ADDRENT: {
        tool: "books_fixed_entry_add",
        args: {
          kind: "rent",
          memo: "Rent of the shop",
          counterparty: "Sakura Estate",
          registrationNumber: null,
          amount: 100_000,
          dayOfMonth: 25,
          firstMonth: ended,
          endMonth: null,
          scheduleCsv: null,
          bankSubAccountCode: null,
        },
        ask: ["books.settings.change"],
      },
      POSTRENT: {
        tool: "month_fixed_entries_post",
        args: { month: ended },
        ask: [],
      },
      PAYOUTS: {
        tool: "books_payouts_post",
        args: { month: ended },
        ask: ["books.payouts.post"],
      },
      CLOSEEARLY: {
        tool: "books_month_close",
        args: close(ended, 0),
        ask: ["books.month.close"],
      },
      CLOSEFIRST: {
        tool: "books_month_close",
        args: close(firstMonth, 0),
        ask: [],
      },
      CLOSEWAITS: {
        tool: "books_month_close",
        args: close(ended, 0),
        ask: [],
      },
      CLOSEENDED: {
        tool: "books_month_close",
        args: close(ended, 0),
        ask: [],
      },
      CLOSEAGAIN: {
        tool: "books_month_close",
        args: close(ended, 0),
        ask: [],
      },
    });

    /**
     * The owner asks for one step. One card waits; the owner answers it, the
     * server runs the step, and the agent learns the end.
     */
    const cards: Record<string, unknown> = {};
    const step = async (
      word: string,
      operation: string,
      level: number,
    ): Promise<Readonly<Record<string, unknown>>> => {
      const chat = await scriptedChat(fixture, owner, word);
      expect(lastScriptedOutput(journey, word)).toContain("operation_staged");
      const [card, ...others] = await waitingOperations(fixture, owner);
      if (card === undefined) throw new Error(`No card waits for ${word}`);
      expect(others).toEqual([]);
      expect(card).toMatchObject({ operation, level });
      cards[word] = { title: card.title, level: card.level, facts: card.facts };
      // A person with a lower role cannot answer, and nothing changes.
      expect(
        (await decideOperation(fixture, operator, card, "allow")).status,
      ).toBe(404);
      const allowed = await decideOperation(fixture, owner, card, "allow");
      expect(allowed.status, JSON.stringify(allowed.body)).toBe(200);
      await agentKnowsTheEnd(owner, chat);
      return (allowed.body as { outcome: Record<string, unknown> }).outcome;
    };
    /** The owner asks for a step that the books refuse today: no card. */
    const refusedStep = async (word: string): Promise<string> => {
      await scriptedChat(fixture, owner, word);
      const answer = lastScriptedOutput(journey, word);
      expect(answer).not.toContain("operation_staged");
      expect(await waitingOperations(fixture, owner)).toEqual([]);
      return answer;
    };

    // 1. The bill of the dairy and the payment of each open bill of the
    //    dairy: 8,640 of the month before and 5,400 of this bill, with a
    //    transfer fee.
    const entriesBefore = (await month(fixture, owner, ended)).entries.length;
    await step("POSTBILL", "books_bill.post", 2);
    await step("PAYDAIRY", "books_bill.pay", 2);

    // 2. The rent is a fixed entry from the month that ended. It posts
    //    nothing by itself: the post of the month posts it one time.
    const rent = await step("ADDRENT", "books_fixed_entry.add", 2);
    expect(rent).toMatchObject({ firstMonth: ended, endMonth: null });
    expect(await step("POSTRENT", "month_fixed_entries.post", 2)).toEqual({
      month: ended,
      posted: 1,
      inBooks: 0,
    });
    // The shop has no payout in the month: the post answers its counts.
    expect(await step("PAYOUTS", "books_payouts.post", 2)).toMatchObject({
      month: ended,
      posted: 0,
    });

    // 3. The month before is open: the close of the month that ended gets
    //    no card, and the agent learns the check that fails.
    expect(await refusedStep("CLOSEEARLY")).toContain(
      `Close ${firstMonth} first.`,
    );
    expect(await stateOf(fixture, owner, ended)).toBe("open");

    // 4. The close of the first month of the books is a card of level 3.
    expect(await step("CLOSEFIRST", "books_month.close", 3)).toMatchObject({
      month: firstMonth,
      closed: true,
      failed: [],
    });
    expect(await stateOf(fixture, owner, firstMonth)).toBe("closed");

    // 5. A receipt of the month still waits for a person: no card again.
    //    The owner sets the row aside on the Books page.
    expect(await refusedStep("CLOSEWAITS")).toContain("row(s) wait");
    const [waiting] = (await month(fixture, owner, ended)).drafts;
    if (waiting === undefined) throw new Error("No row waits");
    const setAside = await books(
      fixture,
      owner,
      "POST",
      `/drafts/${waiting.draftId}/dismiss`,
      { version: waiting.version, reason: "Not for the shop" },
      crypto.randomUUID(),
    );
    expect(setAside.status, JSON.stringify(setAside.body)).toBe(200);

    // 6. The close of the month that ended. The card shows the count and
    //    the balance of the safe; the owner's answer closes the month.
    const view = await closeView(fixture, owner, ended);
    expect(view.checks.filter((check) => check.state === "fail")).toEqual([]);
    expect(await step("CLOSEENDED", "books_month.close", 3)).toMatchObject({
      month: ended,
      closed: true,
      postingStarted: true,
      failed: [],
    });
    expect(await stateOf(fixture, owner, ended)).toBe("closed");

    // 7. The closed month: its trial balance agrees, the entries of the
    //    agent's steps name the owner, and it takes no new entry.
    const closedMonth = await month(fixture, owner, ended);
    expect(closedMonth.trialBalance.debitTotal).toBe(
      closedMonth.trialBalance.creditTotal,
    );
    const posted = closedMonth.entries.filter((entry) =>
      ["bill", "bill_payment", "fixed_entry"].includes(entry.source.kind),
    );
    expect(
      closedMonth.entries.filter(
        (entry) => entry.source.kind === "fixed_entry",
      ),
    ).toHaveLength(1);
    expect(closedMonth.entries.length).toBeGreaterThanOrEqual(
      entriesBefore + 3,
    );
    for (const entry of posted)
      expect(entry.actor.kind, entry.memo).toBe("person");
    const late = await books(
      fixture,
      owner,
      "POST",
      "/entries",
      {
        bookDate: `${ended}-28`,
        memo: "Too late",
        lines: [
          { accountCode: "supplies", side: "debit", amount: 1_000 },
          { accountCode: "ordinary_deposits", side: "credit", amount: 1_000 },
        ],
      },
      crypto.randomUUID(),
    );
    expect(late).toMatchObject({
      status: 409,
      body: { error: "period_closed" },
    });

    // 8. A second close changes nothing: the agent gets no card, and two
    //    sends of one request of the page answer the same closed month.
    expect(await refusedStep("CLOSEAGAIN")).toContain(
      "The month is closed already.",
    );
    const key = `close-${crypto.randomUUID()}`;
    const again = await operate(
      fixture,
      owner,
      "books_month.close",
      close(ended, 0),
      key,
    );
    const repeat = await operate(
      fixture,
      owner,
      "books_month.close",
      close(ended, 0),
      key,
    );
    expect(again).toMatchObject({
      status: 200,
      body: { outcome: { closed: true, postingStarted: false } },
    });
    expect(repeat.body).toEqual(again.body);
    expect((await month(fixture, owner, ended)).entries.length).toBe(
      closedMonth.entries.length,
    );

    // 9. A person with a lower role closes nothing, and nobody gets a card.
    for (const person of [operator, viewer])
      expect(
        await operate(fixture, person, "books_month.close", close(ended, 0)),
      ).toMatchObject({
        status: 404,
        body: { error: "organisation_role_insufficient" },
      });
    expect(await waitingOperations(fixture, owner)).toEqual([]);

    await writeArtifact("plan-200/books-month-agent.json", {
      months: { firstMonth, ended },
      cards,
      closed: {
        state: await stateOf(fixture, owner, ended),
        entries: closedMonth.entries.map((entry) => ({
          bookDate: entry.bookDate,
          source: entry.source.kind,
          actor: entry.actor.kind,
        })),
        trialBalance: {
          debitTotal: closedMonth.trialBalance.debitTotal,
          creditTotal: closedMonth.trialBalance.creditTotal,
        },
      },
      lateEntry: late.body,
      secondClose: again.body,
    });
  },
);

/** The state of a month, as the Books page shows it. */
async function stateOf(
  fixture: MemoryFixture,
  person: Member,
  value: string,
): Promise<string> {
  const read = await books(fixture, person, "GET", "");
  const { periods } = read.body as {
    periods: { month: string; state: string }[];
  };
  return periods.find((each) => each.month === value)?.state ?? "none";
}

/** The checks of a month close, as the Close sheet reads them. */
async function closeView(
  fixture: MemoryFixture,
  person: Member,
  value: string,
) {
  const read = await books(fixture, person, "GET", `/months/${value}/close`);
  expect(read.status, JSON.stringify(read.body)).toBe(200);
  const parsed = parseBooksMonthCloseView(read.body);
  if (!parsed.ok) throw new Error(JSON.stringify(read.body));
  return parsed.value;
}
