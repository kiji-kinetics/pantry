// The record of the agent's own actions joins the action ledger (FND-09). In
// one Portal chat the agent proposes the refund of a burnt cookie, and the
// card waits for the owner. The owner asks in another chat what the agent
// proposed: the record of the Organisation names the proposal of the first
// chat by its ledger id, with the state "waits". The owner then rejects the
// card. Both chats now read the state "rejected", and the first chat, in a
// new Session, has the proposal in its prompt.
//
// The model answers from a script and only chooses the tool calls. Product
// code writes the record and reads the ledger.
import { http } from "msw";
import { expect, it } from "vitest";
import { newConversationId } from "@kiji-kinetics/control-api";
import type { IssuedControlSession } from "@kiji-kinetics/tenancy/data/control-plane";

import {
  NO_FILTER,
  RECORD_HEADING,
  actionsIn,
  lastToolText,
  nextStep,
  recordLines,
  type Step,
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
import { network } from "./network";
import {
  answeringApprovalFollowUps,
  postControl,
} from "./pi-sdk-effect-support";
import { openRouterText, openRouterToolCall } from "./slack-journey-support";

it(
  "gives the state of a commerce proposal to another chat of the same person, before and after the person rejects the card",
  { timeout: 300_000 },
  async (): Promise<void> => {
    const { session, fixture } = await preparePortalChatJourney();
    await choosePantryPlatform();
    const order = await cookieOrderShop(fixture.selectedIntegrationAccountId);
    const steps: Step[] = [];
    const requests: string[] = [];
    const outputs: string[] = [];
    const followUps: string[] = [];
    network.use(
      http.post(
        "https://openrouter.ai/api/v1/chat/completions",
        answeringApprovalFollowUps(
          nextStep.bind(null, steps, requests),
          followUps,
        ),
      ),
    );
    let turns = 0;
    const turn = async (
      conversationId: string,
      text: string,
      turnSteps: readonly Step[],
    ): Promise<string> => {
      turns += 1;
      const first = requests.length;
      steps.push(...turnSteps);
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
      expect(steps).toHaveLength(0);
      return requests[first] ?? "";
    };
    const readRecord = (
      id: string,
      filter: Record<string, unknown>,
      answer: string,
    ): Step[] => [
      () =>
        openRouterToolCall(
          "tool_search",
          { query: "agent_actions_read", limit: 1 },
          `search_${id}`,
        ),
      () =>
        openRouterToolCall(
          "agent_actions_read",
          { ...NO_FILTER, ...filter },
          `read_${id}`,
        ),
      (body) => {
        outputs.push(lastToolText(body));
        return openRouterText(
          JSON.stringify({ kind: "reply", text: answer }),
          `answer_${id}`,
        );
      },
    ];

    // 1. The agent proposes the refund. The card waits for the owner.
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

    // 2. The owner asks in another chat. Its prompt has no record of its
    //    own, and the record of the Organisation names the proposal of the
    //    first chat, which waits.
    const otherChat = newConversationId();
    const otherPrompt = await turn(
      otherChat,
      "What did you propose for me, and is it approved?",
      readRecord("waiting", { scope: "organisation" }, "The refund waits."),
    );
    expect(otherPrompt).not.toContain(RECORD_HEADING);
    const waiting = actionsIn(outputs.at(-1) ?? "");
    expect(waiting).toEqual([
      expect.objectContaining({
        tool: "commerce_propose_refund",
        effect: "proposal",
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

    // 3. The owner rejects the card. The other chat reads the proposal by
    //    its id: it is rejected.
    await reject(session, nonce);
    // The first chat learns the rejection in a follow-up turn of its own. The
    // other chat gets no turn, so it reads the record.
    await expect.poll(() => followUps.length, { timeout: 45_000 }).toBe(1);
    expect(await settledChatWork(session, CONVERSATION_ID)).toMatchObject({
      kind: "ready",
    });
    await turn(
      otherChat,
      "And now?",
      readRecord(
        "rejected",
        { scope: "organisation", id: nonce },
        "You rejected the refund.",
      ),
    );
    const rejected = actionsIn(outputs.at(-1) ?? "");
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

    // 4. The first chat no longer waits. Its next message runs in a new
    //    Session, whose prompt names the proposal, and its own record gives
    //    the same state.
    const firstChatPrompt = await turn(
      CONVERSATION_ID,
      "What became of the refund?",
      readRecord("first_chat", {}, "The refund was rejected."),
    );
    expect(recordLines(firstChatPrompt)).toEqual([
      expect.objectContaining({
        tool: "commerce_propose_refund",
        status: "staged",
        commerce_action: nonce,
      }),
    ]);
    expect(actionsIn(outputs.at(-1) ?? "")).toEqual([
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
        "regional D1 (agent_action)",
      ],
      nonce,
      otherChatWhileTheCardWaits: waiting,
      otherChatAfterTheRejection: rejected,
      firstChatPromptLines: recordLines(firstChatPrompt),
    });
  },
);

/** The owner declines the card, as the Reject button of the card does. */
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
