// Plan 113 proof 7: the year end of the books through the Portal chat agent.
// A company has a first business year of three months that ended with last
// month. Its computer of ¥350,000 is on 消耗品費 with no asset. An admin asks
// the agent for the year: the answer has the statements, the check that
// names the computer with its rule and the source of the rule, and the
// months that keep the year open. The agent proposes the computer as an
// asset in three equal years, which the law does not allow at that cost: the
// refusal names the allowed rules with the write-off of the first year of
// each. The agent proposes the small-company rule; the card adds nothing
// until the admin confirms it, and an operator cannot. The year close is
// refused while a month is open. The admin closes the months on the Books
// page. The agent's close is refused again while the admin did not accept
// the bank balance that has no proof; with the admin's answer, the card
// carries the figures of the statements, an operator cannot confirm it, and
// the admin's confirmation closes the year. An operator's agent has no tool
// of the year, and with the capability its read refuses the operator.
import { expect, it } from "vitest";
import { newConversationId } from "@kiji-kinetics/control-api";
import {
  ledgerLocalDate,
  ledgerPreviousMonth,
} from "@kiji-kinetics/ledger-contracts";
import { parseBooksAssetsView } from "@kiji-kinetics/area-books-contract/ui/assets";
import { parseBooksMonthCloseResult } from "@kiji-kinetics/area-books-contract/ui/month-close";
import {
  booksYearCheckKey,
  parseBooksYearView,
} from "@kiji-kinetics/area-books-contract/ui/year-end";

import { writeArtifact } from "./bake-support";
import { books, entryId, toolValue } from "./books-support";
import { draftAction, onlyDraft } from "./chat-journey-support";
import { ask, pausedRequest } from "./chat-permission-support";
import { registerObservation } from "./counter-register-support";
import {
  createConversation,
  installMemoryFixture,
  joinMember,
  workKind,
  type Member,
  type MemoryFixture,
} from "./memory-support";
import { allowAsPortal } from "./permission-request-support";
import {
  installScriptedModel,
  lastScriptedOutput,
  scriptedChat,
} from "./scripted-agent-support";

it(
  "gives an admin's agent the year with its checks, refuses an asset rule that the law does not allow and names the allowed ones, adds the asset and closes the year only from cards that the admin confirms, and gives an operator's agent no year",
  { timeout: 300_000 },
  async (): Promise<void> => {
    const fixture = await installMemoryFixture();
    const owner = fixture.author;
    const admin = await joinMember(
      fixture.organisationId,
      "year-agent-admin",
      "admin",
    );
    const operator = await joinMember(
      fixture.organisationId,
      "year-agent-register",
      "operator",
    );
    const thisMonth = ledgerLocalDate(
      new Date().toISOString(),
      "Asia/Tokyo",
    ).slice(0, 7);
    const third = ledgerPreviousMonth(thisMonth);
    const second = ledgerPreviousMonth(third);
    const first = ledgerPreviousMonth(second);
    // The business year starts with this month: the year before it ended
    // with last month, and the books hold its last three months.
    const year = `${Number(thisMonth.slice(0, 4)) - 1}-${thisMonth.slice(5)}`;
    const setUp = await books(fixture, owner, "POST", "/setup", {
      form: "company",
      businessYearStartMonth: Number(thisMonth.slice(5)),
      firstMonth: first,
      taxMethod: "exempt",
      openingMemo: "Opening balances",
      openingLines: [
        { accountCode: "ordinary_deposits", side: "debit", amount: 3_000_000 },
        { accountCode: "capital_stock", side: "credit", amount: 3_000_000 },
      ],
    });
    expect(setUp.status, JSON.stringify(setUp.body)).toBe(200);
    const entry = async (
      bookDate: string,
      memo: string,
      debit: string,
      credit: string,
      amount: number,
    ): Promise<string> => {
      const posted = await books(
        fixture,
        admin,
        "POST",
        "/entries",
        {
          bookDate,
          memo,
          lines: [
            { accountCode: debit, side: "debit", amount },
            { accountCode: credit, side: "credit", amount },
          ],
        },
        crypto.randomUUID(),
      );
      expect(posted.status, JSON.stringify(posted.body)).toBe(200);
      return entryId(posted.body);
    };
    const bank = "ordinary_deposits";
    // The computer went to 消耗品費 with its receipt.
    const computerEntry = await entry(
      `${first}-10`,
      "パソコン",
      "supplies",
      bank,
      350_000,
    );
    await entry(`${third}-28`, "売上", bank, "sales", 2_000_000);
    await entry(`${third}-28`, "仕入", "purchases", bank, 700_000);
    await entry(`${third}-28`, "家賃", "rent", bank, 600_000);
    const netIncome = 2_000_000 - 700_000 - 600_000 - 350_000;

    // 1. The admin asks the agent for the year. The answer has the figures
    //    of the statements, the purchase with no asset with its rule and
    //    the source of the rule, and the open months, which block the close.
    const yearArgs = { view: "year", year };
    const reads = installScriptedModel({
      READYEAR: {
        tool: "books_year_read",
        args: yearArgs,
        ask: ["books.ledger.read"],
      },
    });
    await scriptedChat(fixture, admin, "READYEAR");
    const agentYear = toolValue(lastScriptedOutput(reads, "READYEAR")) as {
      checks: { check: string; key: string; blocking: boolean }[];
      rules: { key: string; sources: string[] }[];
    };
    expect(agentYear).toMatchObject({
      year,
      firstMonth: first,
      lastMonth: third,
      state: "open",
      ended: true,
      openMonths: [first, second, third],
      netIncome,
    });
    const computerCheck = {
      check: "asset_limits",
      blocking: false,
      account: "supplies",
      amount: 350_000,
      ruleKey: "assets.expense.cost_limit",
      entryIds: [computerEntry],
    };
    expect(agentYear.checks).toContainEqual(
      expect.objectContaining(computerCheck),
    );
    expect(
      agentYear.checks
        .filter((each) => each.check === "months_open")
        .map((each) => [each.key, each.blocking]),
    ).toEqual([
      [first, true],
      [second, true],
      [third, true],
    ]);
    const expenseRule = agentYear.rules.find(
      (each) => each.key === "assets.expense.cost_limit",
    );
    expect(expenseRule?.sources.join(" ")).toContain("https://");

    // The agent reads the corporate return of the year as the Returns sheet
    // shows it: the boxes that are not 0, each with its number on the form.
    const returns = installScriptedModel({
      READRETURN: {
        tool: "books_year_read",
        args: { view: "return_corporate", year },
        ask: ["books.ledger.read"],
      },
    });
    await scriptedChat(fixture, admin, "READRETURN");
    const agentReturn = toolValue(
      lastScriptedOutput(returns, "READRETURN"),
    ) as {
      kind: string;
      state: string;
      forms: { code: string; boxes: { box: string; amount?: number }[] }[];
    };
    expect(agentReturn).toMatchObject({
      year,
      kind: "corporate_tax",
      state: "ready",
    });
    expect(agentReturn.forms.map((each) => each.code)).toContain("corporate_1");
    expect(
      agentReturn.forms
        .flatMap((each) => each.boxes)
        .some((box) => box.amount === 0),
    ).toBe(false);

    // 2. Three equal years are for an asset under ¥200,000: the agent's
    //    first proposal is refused with the rules that the law allows for
    //    this computer and the write-off of the first year of each (a year
    //    of three months). No card and no asset.
    const computer = {
      name: "パソコン",
      classCode: "tool_computer",
      cost: 350_000,
      acquiredOn: `${first}-10`,
      inUseOn: `${first}-10`,
      sourceEntryId: computerEntry,
      fromAccountCode: "supplies",
    };
    const assets = installScriptedModel({
      BADRULE: {
        tool: "books_asset_propose",
        args: { ...computer, rule: "three_year" },
        ask: ["books.settings.change"],
      },
      ADDASSET: {
        tool: "books_asset_propose",
        args: { ...computer, rule: "small_company" },
        ask: ["books.settings.change"],
      },
    });
    await scriptedChat(fixture, admin, "BADRULE");
    const badRule = refusal(lastScriptedOutput(assets, "BADRULE"));
    expect(badRule).toContain("does not allow the rule three_year");
    expect(badRule).toContain(
      "small_company (¥350,000 in the first year); declining_balance (¥43,750 in the first year); straight_line (¥22,050 in the first year)",
    );
    expect(badRule).not.toContain("configuration_drafted");
    expect((await assetsView(fixture, admin, year)).assets).toEqual([]);

    // 3. The agent proposes the rule that the admin chose. The card names
    //    the asset, the rule and the write-off of the first year; it adds
    //    nothing until the admin confirms it, and an operator cannot.
    const assetChat = await scriptedChat(fixture, admin, "ADDASSET");
    expect(lastScriptedOutput(assets, "ADDASSET")).toContain(
      "configuration_drafted",
    );
    const assetCard = await onlyDraft(fixture, admin, assetChat);
    expect(assetCard).toMatchObject({
      state: "pending",
      actionLabel: "Add the asset",
      staffMayConfirm: false,
    });
    expect(assetCard.summary).toContain('Add "パソコン" to the fixed assets');
    expect(assetCard.summary).toContain(
      `the whole cost in the year of first use (少額減価償却資産), ¥350,000 in the business year ${year}`,
    );
    expect(assetCard.summary).toContain(
      "the declining balance (定率法), ¥43,750 in that year",
    );
    expect((await assetsView(fixture, admin, year)).assets).toEqual([]);
    const assetByOperator = await draftAction(
      fixture,
      operator,
      assetChat,
      assetCard,
      "confirm",
    );
    expect(assetByOperator.status).not.toBe(200);
    expect((await assetsView(fixture, admin, year)).assets).toEqual([]);
    const assetConfirmed = await draftAction(
      fixture,
      admin,
      assetChat,
      assetCard,
      "confirm",
    );
    expect(assetConfirmed.status, await assetConfirmed.clone().text()).toBe(
      200,
    );
    expect(await assetConfirmed.json()).toMatchObject({
      draft: { state: "settled", receiptCode: "accepted" },
    });
    const sheet = await assetsView(fixture, admin, year);
    expect(sheet.assets).toMatchObject([
      {
        name: "パソコン",
        classCode: "tool_computer",
        rule: "small_company",
        cost: 350_000,
        inUseOn: `${first}-10`,
        writeOff: { limit: 350_000, posted: null },
      },
    ]);
    expect(sheet.smallAssetTotal).toBe(350_000);
    // The purchase has its asset now: the check of the year names it no more.
    expect((await yearView(fixture, admin, year)).checks).not.toContainEqual(
      expect.objectContaining({ check: "asset_limits" }),
    );

    // 4. The agent cannot stage the close while a month is open.
    const early = installScriptedModel({
      EARLYCLOSE: {
        tool: "books_year_close",
        args: { year, accepted: [] },
        ask: ["books.year.close"],
      },
    });
    await scriptedChat(fixture, admin, "EARLYCLOSE");
    const earlyAnswer = refusal(lastScriptedOutput(early, "EARLYCLOSE"));
    expect(earlyAnswer).toContain(`The business year ${year} cannot close yet`);
    expect(earlyAnswer).toContain(`months_open:${third}`);
    expect(earlyAnswer).not.toContain("configuration_drafted");

    // 5. The admin closes the three months on the Books page. The close of
    //    the last month posts the write-off of the computer.
    for (const month of [first, second, third]) {
      const closed = await books(
        fixture,
        admin,
        "POST",
        `/months/${month}/close`,
        { safeCount: 0, postSafeDifference: false },
        crypto.randomUUID(),
      );
      expect(closed.status, JSON.stringify(closed.body)).toBe(200);
      const result = parseBooksMonthCloseResult(closed.body);
      if (!result.ok) throw new Error(JSON.stringify(closed.body));
      expect(
        result.value.outcome,
        JSON.stringify(result.value.close.checks),
      ).toBe("closed");
    }
    const ready = await yearView(fixture, admin, year);
    expect(ready.checks.filter((each) => each.blocking)).toEqual([]);
    // What is left is for the admin to decide: the bank balance has no
    // proof in the close of the last month.
    const toAccept = ready.checks.map(booksYearCheckKey);
    expect(toAccept).toContain("unproved_balances:ordinary_deposits");
    // The close of the last month also posted the taxes of the year, on
    // an income of 350,000 in three months: corporate tax 52,500 (15%),
    // local corporate tax 5,300, inhabitant tax 3,600 and 17,500 per
    // capita, business tax 12,200 and special business tax 4,500.
    const afterTax = netIncome - 95_600;
    expect(ready.statements.netIncome).toBe(afterTax);

    // 6. The agent stages no close while the admin did not accept that
    //    item; with the admin's answer, it stages the card with the figures
    //    of the statements.
    const closes = installScriptedModel({
      OPENITEMS: {
        tool: "books_year_close",
        args: { year, accepted: [] },
        ask: ["books.year.close"],
      },
      YEARCLOSE: {
        tool: "books_year_close",
        args: { year, accepted: toAccept },
        ask: ["books.year.close"],
      },
    });
    await scriptedChat(fixture, admin, "OPENITEMS");
    const openItems = refusal(lastScriptedOutput(closes, "OPENITEMS"));
    expect(openItems).toContain("that the person did not accept");
    for (const key of toAccept) expect(openItems).toContain(key);
    expect(openItems).not.toContain("configuration_drafted");
    const closeChat = await scriptedChat(fixture, admin, "YEARCLOSE");
    expect(lastScriptedOutput(closes, "YEARCLOSE")).toContain(
      "configuration_drafted",
    );
    const closeCard = await onlyDraft(fixture, admin, closeChat);
    expect(closeCard).toMatchObject({
      state: "pending",
      actionLabel: "Close the year",
      staffMayConfirm: false,
    });
    expect(closeCard.summary).toContain(
      `Close the business year ${year}, which ended with ${third}: net income ¥254,400, total assets ¥${ready.statements.totalAssets.toLocaleString("en")}.`,
    );
    expect(closeCard.summary).toContain("unproved_balances:ordinary_deposits");
    expect((await yearView(fixture, admin, year)).year.state).toBe("open");

    // 7. An operator cannot confirm the card; the admin's confirmation
    //    closes the year with the figures of the card.
    const closeByOperator = await draftAction(
      fixture,
      operator,
      closeChat,
      closeCard,
      "confirm",
    );
    expect(closeByOperator.status).not.toBe(200);
    expect((await yearView(fixture, admin, year)).year.state).toBe("open");
    const closeConfirmed = await draftAction(
      fixture,
      admin,
      closeChat,
      closeCard,
      "confirm",
    );
    expect(closeConfirmed.status, await closeConfirmed.clone().text()).toBe(
      200,
    );
    expect(await closeConfirmed.json()).toMatchObject({
      draft: { state: "settled", receiptCode: "accepted" },
    });
    const closed = await yearView(fixture, admin, year);
    expect(closed.year).toMatchObject({
      state: "closed",
      closedBy: { kind: "person", id: admin.userId },
      proof: {
        netIncome: afterTax,
        totalAssets: ready.statements.totalAssets,
      },
    });

    // 8. A second close of the year is refused: it is closed already.
    const again = installScriptedModel({
      CLOSEAGAIN: {
        tool: "books_year_close",
        args: { year, accepted: toAccept },
        ask: [],
      },
    });
    await scriptedChat(fixture, admin, "CLOSEAGAIN");
    expect(lastScriptedOutput(again, "CLOSEAGAIN")).toContain(
      `The business year ${year} is closed already.`,
    );

    // 9. An operator asks the agent for the year from the Register page.
    //    The agent has no tool of the year: the chat waits for a permission.
    //    The owner allows the capability, and the operator asks again: the
    //    read still refuses the operator, and the model gets no figure.
    const staff = installScriptedModel({
      STAFFYEAR: {
        tool: "books_year_read",
        args: yearArgs,
        ask: ["books.ledger.read"],
      },
    });
    const staffAsks = async () => {
      const chat = newConversationId();
      await createConversation(operator, chat, fixture.route);
      await ask(
        operator,
        fixture.paths.chat,
        chat,
        fixture.route.model,
        "STAFFYEAR now.",
        "STAFFYEAR",
        registerObservation("Empty"),
      );
      return chat;
    };
    const pause = await pausedRequest(
      operator,
      fixture.paths.chat,
      await staffAsks(),
    );
    expect(JSON.stringify(pause.permission)).toContain("books.ledger.read");
    expect(staff.offered.has("books_year_read")).toBe(false);
    expect(staff.outputs.STAFFYEAR).toBeUndefined();
    const allowed = await allowAsPortal(
      owner.organisationId,
      owner.session,
      pause.id,
    );
    expect(allowed.status, await allowed.clone().text()).toBe(200);
    await expect
      .poll(workKind.bind(null, operator, await staffAsks()), {
        timeout: 60_000,
      })
      .toBe("ready");
    const staffAnswer = refusal(lastScriptedOutput(staff, "STAFFYEAR"));
    expect(staffAnswer).toContain(
      "Only an admin or the owner can read the year end of the books",
    );
    expect(staffAnswer).not.toContain("netIncome");

    await writeArtifact("plan-113/books-year-agent.json", {
      journey: "books-year-agent",
      year: { year, firstMonth: first, lastMonth: third },
      agentRead: {
        checks: agentYear.checks,
        expenseRule,
      },
      refusedRule: badRule,
      assetCard: {
        summary: assetCard.summary,
        actionLabel: assetCard.actionLabel,
        byOperator: assetByOperator.status,
      },
      asset: sheet.assets.map((each) => ({
        name: each.name,
        rule: each.rule,
        cost: each.cost,
        limit: each.writeOff?.limit ?? null,
      })),
      monthsOpen: earlyAnswer,
      notAccepted: openItems,
      closeCard: {
        summary: closeCard.summary,
        actionLabel: closeCard.actionLabel,
        byOperator: closeByOperator.status,
      },
      closed: {
        state: closed.year.state,
        closedBy: closed.year.closedBy,
        proof: closed.year.proof,
      },
      operatorAgent: staffAnswer,
    });
  },
);

/** The words of a refused call, which the model receives as JSON inside JSON. */
function refusal(raw: string): string {
  const message = JSON.parse(JSON.parse(raw) as string) as {
    output: string;
    success: boolean;
  };
  expect(message.success).toBe(false);
  return message.output;
}

async function assetsView(
  fixture: MemoryFixture,
  person: Member,
  year: string,
) {
  const read = await books(fixture, person, "GET", `/years/${year}/assets`);
  expect(read.status, JSON.stringify(read.body)).toBe(200);
  const parsed = parseBooksAssetsView(read.body);
  if (!parsed.ok) throw new Error(JSON.stringify(read.body));
  return parsed.value;
}

async function yearView(fixture: MemoryFixture, person: Member, year: string) {
  const read = await books(fixture, person, "GET", `/years/${year}`);
  expect(read.status, JSON.stringify(read.body)).toBe(200);
  const parsed = parseBooksYearView(read.body);
  if (!parsed.ok) throw new Error(JSON.stringify(read.body));
  return parsed.value;
}
