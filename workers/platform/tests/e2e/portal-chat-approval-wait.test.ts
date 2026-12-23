// A Portal chat waits for a decision on its agent's approval card. In a
// Portal chat the agent proposes a refund, and the chat's Case waits for an
// owner. A new message while the card waits is refused in words that the
// person can act on, and no model request leaves. The card then expires
// before anybody decides it: the owner can no longer decline it, and a retry
// of the refused message runs. The agent then makes a new card, which waits
// for the owner. Production saw the missing half on 2026-11-05: after
// an unanswered price card expired, every message in that chat failed with
// "The selected AI could not finish this response".
import { http, type HttpResponseResolver } from "msw";
import { expect, it, type TestContext } from "vitest";
import { isRecord } from "@kiji-kinetics/std";
import {
  REFUND_STEPS,
  cookieOrderShop,
  expireAction,
  ledgerActionState,
  readPortalChat,
  refundStep,
  retryChatMessage,
  sendChatMessage,
  settledChatWork,
  type CookieOrder,
} from "./approval-wait-support";
import {
  choosePantryPlatform,
  CONVERSATION_ID,
  preparePortalChatJourney,
} from "./chat-journey-support";
import { network } from "./network";
import { listingNonce, postControl } from "./pi-sdk-effect-support";

const WAITING_MESSAGE =
  "This chat waits for a decision on its approval card. Approve or reject the card, then send your message again.";

it(
  "refuses a new Portal message while its approval card waits, and runs it again after the card expires",
  approvalWaitJourney,
  180_000,
);

async function approvalWaitJourney({ task }: TestContext): Promise<void> {
  const { session, fixture } = await preparePortalChatJourney();
  await choosePantryPlatform();
  const requests: Record<string, unknown>[] = [];
  const order = await cookieOrderShop(fixture.selectedIntegrationAccountId);
  network.use(
    http.post(
      "https://openrouter.ai/api/v1/chat/completions",
      respond.bind(null, requests, order),
    ),
  );

  // Turn 1: the agent proposes a refund. The chat ends; the card waits.
  expect(
    (
      await sendChatMessage(
        session,
        CONVERSATION_ID,
        "request_approval_wait_1",
        "Refund the burnt cookie.",
      )
    ).status,
  ).toBe(200);
  const first = await settledChatWork(session, CONVERSATION_ID);
  expect(first).toMatchObject({ kind: "ready" });
  const firstNonce = listingNonce(requests);
  expect(await ledgerActionState(firstNonce)).toBe("proposed");
  const firstTurnCalls = requests.length;

  // Turn 2 while the card waits: refused in words the person can act on,
  // and no model request leaves.
  expect(
    (
      await sendChatMessage(
        session,
        CONVERSATION_ID,
        "request_approval_wait_2",
        "Also check the stock.",
      )
    ).status,
  ).toBe(200);
  const refused = await settledChatWork(session, CONVERSATION_ID);
  expect(refused).toMatchObject({ kind: "failed", error: WAITING_MESSAGE });
  expect(requests).toHaveLength(firstTurnCalls);

  // Nobody decides the card before it expires. Then nobody can decline it.
  await expireAction(firstNonce);
  const decline = await postControl(
    session,
    `/${firstNonce}/rejection`,
    { reason: "merchant_declined" },
    "approval-wait-late-decline",
  );
  const declineBody = await decline.text();
  expect(decline.status, declineBody).toBe(409);
  expect(declineBody).toContain("action_expired");
  expect(await ledgerActionState(firstNonce)).toBe("expired");

  // The person retries the refused message, as Portal offers: the turn runs
  // again, and the agent makes a new card.
  const retried = await retryChatMessage(
    session,
    CONVERSATION_ID,
    "request_approval_wait_2",
  );
  expect(retried.status, await retried.clone().text()).toBe(200);
  const resumed = await settledChatWork(session, CONVERSATION_ID);
  expect(resumed).toMatchObject({ kind: "ready" });
  expect(requests.length).toBeGreaterThan(firstTurnCalls);
  const secondNonce = listingNonce(requests);
  expect(secondNonce).not.toBe(firstNonce);
  expect(await ledgerActionState(secondNonce)).toBe("proposed");
  const transcript = await (
    await readPortalChat(session, CONVERSATION_ID)
  ).text();
  expect(transcript).toContain("APPROVAL_WAIT_FIRST_CARD");
  expect(transcript).toContain("APPROVAL_WAIT_SECOND_CARD");

  Object.assign(task.meta, {
    portalChatApprovalWait: {
      substituted: ["model provider (deterministic OpenRouter transport)"],
      real: [
        "Pantry Worker",
        "Case Actor",
        "action ledger",
        "Commerce fixture",
      ],
      faultInjected: "the first card's expiry time moved to the past",
      firstCard: { nonce: firstNonce, stateAfterExpiry: "expired" },
      refusedWhileWaiting: refused,
      lateDecline: { status: decline.status, body: declineBody },
      resumedTurn: resumed,
      secondCard: { nonce: secondNonce, state: "proposed" },
      modelRequests: requests.length,
    },
  });
}

async function respond(
  requests: Record<string, unknown>[],
  order: CookieOrder,
  { request }: Parameters<HttpResponseResolver>[0],
): Promise<Response> {
  const body: unknown = await request.json();
  if (!isRecord(body)) throw new Error("Invalid model request");
  requests.push(body);
  // Each card turn makes the same five calls; the second turn's calls start
  // after the first turn's.
  const first = requests.length <= REFUND_STEPS;
  return refundStep(
    (requests.length - 1) % REFUND_STEPS,
    order,
    body,
    `approval_wait_${first ? "first" : "second"}`,
    first ? "APPROVAL_WAIT_FIRST_CARD" : "APPROVAL_WAIT_SECOND_CARD",
  );
}
