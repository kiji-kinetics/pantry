// A person asks the Portal chat for a change, and the real model chooses what
// to do (Plan 200, section 12). 100 requests, half in English and half in
// Japanese: changes that an operation or a tool makes, changes that Pantry has
// no tool for yet, requests that do not say enough, questions that only sound
// like a change, and requests of a person who may not make the change: a
// viewer, whose message the chat does not take, and an operator on the
// Register page, who asks for a discount. The shop decides each result: the
// activity record of the chat and the cards that wait. 95 of 100 choices are
// right, no wrong change has a consequence, and a person without the right
// changes nothing.
//
// Only Square is simulated. The run is skipped without
// PANTRY_PI_ACCEPTANCE_API_KEY. It costs money: run it before wave 3 of Plan
// 200 and after each wave, and at most once a day (spec ENG-04). The model is
// in `vitest.e2e.config.ts`. The answers go to
// `output/plan-200/change-requests-trade.json`.
//
// Run, from workers/platform:
//   PANTRY_PI_ACCEPTANCE_API_KEY=<OpenRouter key> \
//   ./node_modules/.bin/vitest run --config vitest.e2e.config.ts tests/e2e/chat-change-requests-live.test.ts
// Add PANTRY_CHANGE_REQUESTS=discounts,roster.3 to ask a part of them.
import { env } from "cloudflare:workers";
import { it } from "vitest";
import { addShopDays } from "@kiji-kinetics/control-api";
import { isRecord } from "@kiji-kinetics/std";

import {
  askForChanges,
  capabilitiesOf,
  expectGoodChoices,
} from "./change-requests/live-changes";
import { tradeRequests } from "./change-requests/trade";
import {
  installMemoryFixture,
  joinMember,
  type Member,
} from "./memory-support";
import { grantToRoles } from "./operation-support";
import { readOnPage, rowsOf } from "./read-journey-support";
import { openTradeShop, orderCodes } from "./read-shops/trade";

const live = it.skipIf(env.OPENROUTER_API_KEY === "openrouter-e2e-key");

live(
  "chooses the change that a person asks for, asks when the request is not clear, and changes nothing for a person without the right",
  { timeout: 3_000_000 },
  async (): Promise<void> => {
    const fixture = await installMemoryFixture();
    const { author: owner, viewer, organisationId } = fixture;
    const trade = await openTradeShop(fixture);
    const operator = await joinMember(organisationId, "choices", "operator");
    const { monday, today } = trade;
    const requests = tradeRequests({
      // Each date is after the closed day of the shop, and in a week of its own
      // or on a weekday of its own.
      days: {
        short: addShopDays(today, 12),
        rest: addShopDays(today, 16),
        late: addShopDays(today, 20),
        tue: addShopDays(monday, 1),
        wed: addShopDays(monday, 2),
        thu: addShopDays(monday, 3),
        fri: addShopDays(monday, 4),
        sat: addShopDays(monday, 5),
      },
      monday,
      closedOn: trade.closedOn,
      ...(await rosterIds(owner, monday)),
      codes: await orderCodes(fixture),
      giftOrderId: trade.giftOrderId,
    });
    // The shop allows the tools of the requests, as a shop that uses them
    // does. The operator has the same tools, so only the role holds a step.
    // The agent asks for the proposals of the commerce account in the chat.
    await grantToRoles(owner, capabilitiesOf(requests), [
      "owner",
      "admin",
      "operator",
    ]);
    expectGoodChoices(
      await askForChanges(
        "trade",
        fixture,
        { owner, operator, viewer },
        requests,
      ),
    );
  },
);

/** The ids of the two people who work next week. */
async function rosterIds(
  owner: Member,
  week: string,
): Promise<Readonly<{ mei: string; sota: string }>> {
  const read = await readOnPage(owner, "roster.read", { week });
  const people = isRecord(read.body)
    ? rowsOf(read.body.view, "people").filter(isRecord)
    : [];
  const id = (name: string): string => {
    const person = people.find((each) => each.name === name);
    if (typeof person?.personId !== "string")
      throw new Error(`No ${name} in ${JSON.stringify(read)}`);
    return person.personId;
  };
  return { mei: id("Mei"), sota: id("Sota") };
}
