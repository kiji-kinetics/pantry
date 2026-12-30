import { expect, it } from "vitest";
import { newConversationId } from "@kiji-kinetics/control-api";
import type { IssuedControlSession } from "@kiji-kinetics/tenancy/data/control-plane";

import {
  NO_FILTER,
  RECORD_HEADING,
  linesIn,
  recordLines,
  type ActionView,
} from "./agent-action-record-support";
import {
  REFUND_STEPS,
  cookieOrderShop,
  ledgerActionState,
  refundStep,
  sendChatMessage,
  settledChatWork,
} from "./approval-wait-support";
import { writeArtifact } from "./bake-support";
import {
  choosePantryPlatform,
  CONVERSATION_ID,
  preparePortalChatJourney,
} from "./chat-journey-support";
import { ChatSteps, lastToolText, type Step } from "./chat-steps-support";
import {
  answeringApprovalFollowUps,
  postControl,
} from "./pi-sdk-effect-support";

it(
  "gives the state of a commerce proposal to another chat of the same person, before and after the person rejects the card",
  { timeout: 300_000 },
  async (): Promise<void> => {
    const { session, fixture } = await preparePortalChatJourney();
    await choosePantryPlatform();
    const order = await cookieOrderShop(fixture.selectedIntegrationAccountId);
    const model = new ChatSteps();
    const followUps: string[] = [];
    model.install((respond) => answeringApprovalFollowUps(respond, followUps));
    let turns = 0;
    const turn = async (
      conversationId: string,
      text: string,
      turnSteps: readonly Step[],
    ): Promise<string> => {
      turns += 1;
      const first = model.requests.length;
      model.add(...turnSteps);
      const sent = await sendChatMessage(
        session,
        conversationId,
        `request_action_record_${String(turns)}`,
        text,
      );
      expect(sent.status, await sent.clone().text()).toBe(200);
      expect(await settledChatWork(session, conversationId)).toMatchObject({
        kind: "ready",
      });
      expect(model.left()).toBe(0);
      return model.requests[first] ?? "";
    };
    const readRecord = (
      filter: Record<string, unknown>,
      answer: string,
    ): Step[] => [
      model.find("activity_read"),
      model.call("activity_read", { ...NO_FILTER, ...filter }),
      model.reply(answer),
    ];

    let proposal = "";
    await turn(
      CONVERSATION_ID,
      "Refund the burnt cookie.",
      Array.from({ length: REFUND_STEPS }, (_step, index): Step => {
        return (body) => {
          if (index === REFUND_STEPS - 1) proposal = lastToolText(body);
          return refundStep(
            index,
            order,
            body,
            "action_record",
            "ACTION_RECORD_CARD",
          );
        };
      }),
    );
    const nonce = /"nonce":"([^"]+)"/u.exec(proposal.replaceAll("\\", ""))?.[1];
    if (nonce === undefined) throw new Error("The proposal names no nonce");
    expect(await ledgerActionState(nonce)).toBe("proposed");

    const otherChat = newConversationId();
    const otherPrompt = await turn(
      otherChat,
      "What did you propose for me, and is it approved?",
      readRecord({ scope: "organisation" }, "The refund waits."),
    );
    expect(otherPrompt).not.toContain(RECORD_HEADING);
    const waiting = linesIn(model.lastOutput()).filter(ofAnAgent);
    expect(waiting).toEqual([
      expect.objectContaining({
        tool: "commerce_propose_refund",
        status: "staged",
        reference: { kind: "commerce_action", id: nonce },
        thisChat: false,
        current: expect.objectContaining({
          store: "action_ledger",
          state: "proposed",
          meaning:
            "Waits for the approval of an owner or admin. Nothing changed yet.",
        }),
      }),
    ]);

    await reject(session, nonce);
    await expect.poll(() => followUps.length, { timeout: 45_000 }).toBe(1);
    expect(await settledChatWork(session, CONVERSATION_ID)).toMatchObject({
      kind: "ready",
    });
    await turn(
      otherChat,
      "And now?",
      readRecord(
        { scope: "organisation", id: nonce },
        "You rejected the refund.",
      ),
    );
    const rejected = linesIn(model.lastOutput()).filter(ofAnAgent);
    expect(rejected).toEqual([
      expect.objectContaining({
        reference: { kind: "commerce_action", id: nonce },
        current: expect.objectContaining({
          store: "action_ledger",
          state: "rejected",
          meaning: "A person rejected it. Nothing changed.",
        }),
      }),
    ]);

    const firstChatPrompt = await turn(
      CONVERSATION_ID,
      "What became of the refund?",
      readRecord({}, "The refund was rejected."),
    );
    expect(recordLines(firstChatPrompt)).toEqual([
      expect.objectContaining({
        tool: "commerce_propose_refund",
        status: "staged",
        commerce_action: nonce,
      }),
    ]);
    expect(linesIn(model.lastOutput())).toEqual([
      expect.objectContaining({
        thisChat: true,
        reference: { kind: "commerce_action", id: nonce },
        current: expect.objectContaining({ state: "rejected" }),
      }),
    ]);

    await writeArtifact("agent-action-record/ledger.json", {
      substituted: ["model provider (a script that only chooses tool calls)"],
      real: [
        "Pantry Worker",
        "Session and Case Actors",
        "action ledger of the Organisation Actor",
        "Commerce fixture",
        "regional D1 (activity)",
      ],
      nonce,
      otherChatWhileTheCardWaits: waiting,
      otherChatAfterTheRejection: rejected,
      firstChatPromptLines: recordLines(firstChatPrompt),
    });
  },
);

async function reject(
  session: IssuedControlSession,
  nonce: string,
): Promise<void> {
  const declined = await postControl(
    session,
    `/${nonce}/rejection`,
    { reason: "merchant_declined" },
    "action-record-reject",
  );
  expect(declined.status, await declined.clone().text()).toBe(200);
  expect(await ledgerActionState(nonce)).toBe("rejected");
}

function ofAnAgent({ by }: ActionView): boolean {
  return by === "agent";
}
