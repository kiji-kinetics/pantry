// An operation that waits, in a Slack thread (FND-12). A member asks the
// agent to close the shop on a date, and the thread gets one card with the
// values and two buttons. A person whose Slack account is not linked presses
// Allow: only that person is told no. The hours change on the page before
// the member answers, so the press of the old card changes nothing and the
// card shows the new values. The next press runs the step, the card says so,
// and the agent answers in the thread. A second change holds a reason that a
// person wrote. The thread does not show that text: the card opens the
// Portal, and Refuse works in Slack.
//
// The model answers from a script and Slack is a simulator. The artifact is
// `output/operations/slack-card.json`.
import { exports } from "cloudflare:workers";
import { http, HttpResponse } from "msw";
import { expect, it } from "vitest";
import {
  addShopDays,
  parseShopHoursView,
  shopLocalTime,
} from "@kiji-kinetics/control-api";
import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import { isRecord } from "@kiji-kinetics/std";

import { writeArtifact } from "./bake-support";
import { ChatSteps } from "./chat-steps-support";
import { controlBase, send } from "./device-fleet-support";
import { network } from "./network";
import {
  SHOP_TIME_ZONE,
  activityCounts,
  grantToRoles,
  saveShopWeek,
} from "./operation-support";
import { givePortalHandles } from "./permission-request-support";
import { sendListingMessage } from "./pi-sdk-effect-support";
import { signedButtonClick } from "./slack-side-case-support";
import {
  CHANNEL_ID,
  ORGANISATION_ID,
  ROOT_TS,
  USER_ID,
  cardButtons,
  installSlackActorFixture,
  slackSimulator,
} from "./slack-journey-support";

const today = shopLocalTime(SHOP_TIME_ZONE, Date.now()).date;
const closedDay = addShopDays(today, 5);
const otherDay = addShopDays(today, 6);
const REASON = "The wedding of Mei";
const WAIT = { timeout: 45_000 } as const;

it(
  "asks for a change of the hours on one card of the thread, shows new values before it runs, and keeps the text of a person out of the thread",
  { timeout: 240_000 },
  async (): Promise<void> => {
    const { ownerSession } = await installSlackActorFixture();
    await givePortalHandles(ORGANISATION_ID);
    const owner = { organisationId: ORGANISATION_ID, session: ownerSession };
    await grantToRoles(owner, [CAPABILITY_KEYS.shopHoursPropose], ["operator"]);
    await saveShopWeek(owner, today, 8);
    const slack = slackSimulator();
    const onlyForClicker: string[] = [];
    network.use(
      slack.handler,
      http.post(
        "https://hooks.slack.com/actions/:team/:id/:token",
        async function recordAnswer({ request }) {
          const body: unknown = await request.json();
          if (!isRecord(body) || body.response_type !== "ephemeral")
            throw new Error("The answer of a press is not for its person only");
          onlyForClicker.push(String(body.text));
          return HttpResponse.text("ok");
        },
      ),
    );
    const model = new ChatSteps((text) => text);
    model.install();
    const closedDays = async (): Promise<readonly string[]> => {
      const read = await send(
        `${controlBase(ORGANISATION_ID)}/shop-hours`,
        ownerSession,
        "GET",
      );
      return (
        parseShopHoursView(read.body)?.hours?.specialDays.map(
          (day) => day.date,
        ) ?? []
      );
    };
    const askToClose = async (
      event: string,
      ts: string,
      date: string,
      reason: string,
    ): Promise<Record<string, string>> => {
      const before = slack.messages.length;
      model.add(
        model.find("shop_hours_change"),
        model.call("shop_hours_change", {
          change: {
            kind: "date",
            date,
            day: { closed: true, opensAtMinute: 480, closesAtMinute: 1080 },
            reason,
          },
        }),
        model.reply("The card above waits for you."),
      );
      await sendListingMessage(
        "app_mention",
        event,
        ts,
        `<@U0PANTRY> Close the shop on ${date}.`,
      );
      // The card, and the answer of the agent below it.
      await expect.poll(() => slack.messages.length, WAIT).toBe(before + 2);
      expect(model.lastOutput()).toContain("posted a card with the values");
      const card = slack.messages[before];
      if (card === undefined) throw new Error("The thread has no card");
      return card;
    };
    const press = async (
      card: Record<string, string>,
      actionId: string,
      user: string = USER_ID,
    ): Promise<void> => {
      const response = await exports.default.fetch(
        await signedButtonClick({
          actionId,
          value: buttonValue(card, actionId),
          user,
          channel: CHANNEL_ID,
          threadTs: ROOT_TS,
          proposalTs: card.ts ?? "",
        }),
      );
      expect(response.status).toBe(200);
    };

    // 1. The card has the values, and nothing changed yet.
    const card = await askToClose("EvOperationCard", ROOT_TS, closedDay, "");
    const asked = { ...card };
    expect(cardText(card)).toContain("Change the opening hours");
    expect(cardText(card)).toContain(`${closedDay}: 08:00–18:00 → closed`);
    expect(cardText(card)).toContain(
      "Nothing changes until the person who asked allows it.",
    );
    expect(cardButtons(card)).toEqual(["operation_allow", "operation_refuse"]);
    expect(await closedDays()).toEqual([]);

    // 2. A person with no linked account gets a private refusal.
    await press(card, "operation_allow", "U0NOTLINKED");
    await expect.poll(() => onlyForClicker.length, WAIT).toBe(1);
    expect(onlyForClicker[0]).toContain("linked to Kiji Pantry");
    expect(await closedDays()).toEqual([]);

    // 3. The hours change on the page. The press of the old card runs
    //    nothing, and the same card shows the new values.
    await saveShopWeek(owner, today, 9);
    await press(card, "operation_allow");
    await expect.poll(() => onlyForClicker.length, WAIT).toBe(2);
    expect(onlyForClicker[1]).toContain("The values changed");
    await expect
      .poll(() => cardText(card), WAIT)
      .toContain(`${closedDay}: 09:00–18:00 → closed`);
    expect(await closedDays()).toEqual([]);

    // 4. The next press runs the step. The card says so and has no button,
    //    and the agent answers in the thread.
    model.add(model.tell("The shop is closed that day."));
    await press(card, "operation_allow");
    await expect
      .poll(() => cardText(card), WAIT)
      .toContain("Allowed. Kiji Pantry made the change.");
    expect(cardButtons(card)).toEqual([]);
    expect(await closedDays()).toEqual([closedDay]);
    await expect
      .poll(() => slack.messages.at(-1)?.text, WAIT)
      .toContain("The shop is closed that day.");
    const told = model.requests.at(-1) ?? "";
    expect(told).toContain("the change happened");

    // 5. The reason of the second change is text that a person wrote. The
    //    thread does not show it, so the member allows it in the Portal only.
    const second = await askToClose(
      "EvOperationReason",
      "1787500300.000001",
      otherDay,
      REASON,
    );
    const askedAgain = { ...second };
    expect(cardText(second)).toContain("Reason: see the Portal");
    expect(cardButtons(second)).toEqual([
      "operation_review",
      "operation_refuse",
    ]);
    model.add(model.tell("The shop stays open that day."));
    await press(second, "operation_refuse");
    await expect
      .poll(() => cardText(second), WAIT)
      .toContain("Refused. Nothing changed.");
    await expect
      .poll(() => slack.messages.at(-1)?.text, WAIT)
      .toContain("The shop stays open that day.");
    expect(await closedDays()).toEqual([closedDay]);
    expect(JSON.stringify(slack.messages)).not.toContain(REASON);
    expect(onlyForClicker).toHaveLength(2);

    // 6. Each step has one line, and each card one message.
    const lines = await activityCounts(owner, "agent");
    expect(lines).toEqual([
      { operation: "shop_hours.change", status: "done", n: 1 },
      { operation: "shop_hours.change", status: "failed", n: 1 },
    ]);
    expect(slack.messages).toHaveLength(6);

    await writeArtifact("operations/slack-card.json", {
      substituted: [
        "model provider (a script that only chooses tool calls)",
        "Slack (signed events and presses, a recorder of posts)",
      ],
      real: [
        "Pantry Worker",
        "Connector, Session and Case Actors",
        "regional D1 (activity, operation_decision)",
      ],
      asked,
      askedAgain,
      onlyForClicker,
      thread: slack.messages,
      lines,
    });
  },
);

/** The words of a card, from its blocks. */
function cardText(card: Record<string, string>): string {
  const texts: string[] = [];
  collectText(JSON.parse(card.blocks ?? "[]"), texts);
  return texts.join("\n");
}

function collectText(value: unknown, texts: string[]): void {
  if (Array.isArray(value)) for (const part of value) collectText(part, texts);
  else if (isRecord(value))
    if (typeof value.text === "string") texts.push(value.text);
    else for (const part of Object.values(value)) collectText(part, texts);
}

/** The value of one button: the decision and the digest that it shows. */
function buttonValue(card: Record<string, string>, actionId: string): string {
  const blocks: unknown = JSON.parse(card.blocks ?? "[]");
  const elements = Array.isArray(blocks)
    ? blocks.flatMap((block: unknown) =>
        isRecord(block) && Array.isArray(block.elements) ? block.elements : [],
      )
    : [];
  const button = elements.find(
    (each: unknown) => isRecord(each) && each.action_id === actionId,
  );
  if (!isRecord(button) || typeof button.value !== "string")
    throw new Error(`The card has no ${actionId}`);
  return button.value;
}
