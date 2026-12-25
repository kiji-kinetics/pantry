// A Portal chat whose Case waits for an approval card: a demo café with a
// paid order that has a Taro Cookie line, and the five model steps of a turn
// in which the agent proposes the cookie's refund. The card then waits for
// the owner.
import { env, exports } from "cloudflare:workers";
import { runInDurableObject } from "cloudflare:test";
import { expect } from "vitest";
import { isRecord } from "@kiji-kinetics/std";
import { requireActiveOrganisationActor } from "@kiji-kinetics/actor-runtime/actors/actor-router";
import { PLATFORM_DEFAULT_PI_MODEL } from "@kiji-kinetics/agent/actors/pi-model-transport";
import type { IssuedControlSession } from "@kiji-kinetics/tenancy/data/control-plane";
import {
  placeCafeOrder,
  publishCafeMenu,
  required,
} from "./cafe-order-support";
import {
  MERCHANT,
  installEffectAuthority,
  providerClient,
} from "./pi-sdk-effect-support";
import {
  ORGANISATION_ID,
  openRouterText,
  openRouterToolCall,
} from "./slack-journey-support";

/** The order of the refund, as the proposal names it. */
export type CookieOrder = {
  id: string;
  revision: number;
  cookieLineId: string;
};

/** The model steps of one refund turn. */
export const REFUND_STEPS = 5;

/**
 * The demo café of the Slack actor's Organisation, with the agent's effect
 * authority, a published menu and one placed order with a Taro Cookie.
 */
export async function cookieOrderShop(
  selectedIntegrationAccountId: string,
): Promise<CookieOrder> {
  await installEffectAuthority(selectedIntegrationAccountId, "plugin");
  const shop = await providerClient().provisionDemo({
    schemaVersion: "commerce.provision-demo.v2",
    externalReference: ORGANISATION_ID,
    merchantId: MERCHANT,
    profile: "cafe_patisserie",
    createdAt: new Date().toISOString(),
  });
  if (!shop.ok) throw new Error(JSON.stringify(shop.error));
  await publishCafeMenu(MERCHANT);
  const orderId = await placeCafeOrder(MERCHANT);
  const snapshot = await required(providerClient().readSnapshot(MERCHANT));
  const order = snapshot.resources.orders.find((item) => item.id === orderId);
  const cookie = order?.lineItems.find((line) => line.title === "Taro Cookie");
  if (order === undefined || cookie === undefined)
    throw new Error("No cookie line");
  return { id: order.id, revision: order.revision, cookieLineId: cookie.id };
}

/**
 * The model's answer at `step` (0 to 4) of a refund turn: find the tools,
 * read the order, propose the refund, then answer `card` once the proposal
 * is made. `id` prefixes the call ids.
 */
export function refundStep(
  step: number,
  order: CookieOrder,
  body: Record<string, unknown>,
  id: string,
  card: string,
): Response {
  switch (step) {
    case 0:
      return openRouterToolCall(
        "tool_search",
        { query: "commerce_entity_context", limit: 1 },
        `${id}_discover_read`,
      );
    case 1:
      return openRouterToolCall(
        "tool_search",
        {
          query:
            "commerce_entity_context commerce_propose_refund commerce_propose_action",
          limit: 3,
        },
        `${id}_discover`,
      );
    case 2:
      return readOrderCall(order.id, `${id}_read`);
    case 3:
      expect(toolOutput(body)).toContain("entities=1");
      return openRouterToolCall(
        "commerce_propose_refund",
        {
          orderId: order.id,
          expectedRevision: order.revision,
          reason: "The cookie was burnt.",
          refundLines: [{ orderLineId: order.cookieLineId, amountMinor: null }],
          amountMinor: null,
        },
        `${id}_refund`,
      );
    default:
      expect(toolOutput(body)).toContain("commerce_action_proposed");
      return openRouterText(
        JSON.stringify({ kind: "reply", text: card }),
        `${id}_reply`,
      );
  }
}

export function readOrderCall(orderId: string, callId: string): Response {
  const read = {
    selection: {
      kind: "entity_seeds",
      seeds: [{ origin: "system", typeId: "order", entityId: orderId }],
    },
    traversal: { maxDepth: 0, resultLimit: 1 },
    allowedSensitivity: "internal",
    allowedAttributeIds: [],
    freshnessRequirement: "current_only",
  };
  return openRouterToolCall(
    "codemode",
    {
      code: `const graph = await tools.commerce_entity_context({ request: ${JSON.stringify(read)} });\nif (!graph.ok) throw new Error(graph.error.message);\ntext("entities=" + graph.result.entities.length);`,
    },
    callId,
  );
}

export function toolOutput(body: Record<string, unknown>): string {
  const messages = Array.isArray(body.messages) ? body.messages : [];
  const tools = messages.filter(
    (message) => isRecord(message) && message.role === "tool",
  );
  const last = tools.at(-1);
  return isRecord(last) ? JSON.stringify(last.content) : "";
}

const CHAT_URL = `https://localhost/v1/control/organisations/${ORGANISATION_ID}/chat`;

/** The headers of a Portal chat request of the signed-in person. */
export function chatHeaders(
  session: IssuedControlSession,
): Record<string, string> {
  return {
    origin: "https://localhost",
    "content-type": "application/json",
    cookie: `pantry_session=${session.token}; pantry_csrf=${session.csrfToken}`,
    "x-pantry-csrf": session.csrfToken,
  };
}

/** One message of the person in a Portal chat, on Pantry's own model route. */
export function sendChatMessage(
  session: IssuedControlSession,
  conversationId: string,
  requestId: string,
  text: string,
): Promise<Response> {
  return exports.default.fetch(CHAT_URL, {
    method: "POST",
    headers: chatHeaders(session),
    body: JSON.stringify({
      kind: "message",
      conversationId,
      requestId,
      model: PLATFORM_DEFAULT_PI_MODEL,
      text,
    }),
  });
}

export function readPortalChat(
  session: IssuedControlSession,
  conversationId: string,
): Promise<Response> {
  return exports.default.fetch(`${CHAT_URL}?conversation=${conversationId}`, {
    headers: chatHeaders(session),
  });
}

/** The work of a chat when its turn ended: `ready` or `failed`. */
export async function settledChatWork(
  session: IssuedControlSession,
  conversationId: string,
): Promise<Record<string, unknown>> {
  let work: Record<string, unknown> = {};
  await expect
    .poll(
      async () => {
        const raw: unknown = await (
          await readPortalChat(session, conversationId)
        ).json();
        work =
          isRecord(raw) &&
          isRecord(raw.conversation) &&
          isRecord(raw.conversation.work)
            ? raw.conversation.work
            : {};
        return work.kind;
      },
      { timeout: 45_000, interval: 250 },
    )
    .toMatch(/^(ready|failed)$/u);
  return work;
}

/** The state of one action in the ledger of the Organisation. */
export async function ledgerActionState(nonce: string): Promise<string> {
  const organisation = await requireActiveOrganisationActor({
    env,
    organisationId: ORGANISATION_ID,
    now: Date.now(),
  });
  const action = await organisation.getAction({
    organisationId: ORGANISATION_ID,
    nonce,
    now: Date.now(),
  });
  if (!action.ok) throw new Error(action.error.code);
  return action.value.state;
}

/** Moves the action's expiry into the past, as 15 minutes of waiting does. */
export async function expireAction(nonce: string): Promise<void> {
  const organisation = await requireActiveOrganisationActor({
    env,
    organisationId: ORGANISATION_ID,
    now: Date.now(),
  });
  await runInDurableObject(organisation, (_actor, state) => {
    const created = state.storage.sql
      .exec<{ created_at: number }>(
        "SELECT created_at FROM action_ledger WHERE nonce = ?",
        nonce,
      )
      .one().created_at;
    state.storage.sql.exec(
      "UPDATE action_ledger SET expires_at = ? WHERE nonce = ?",
      created,
      nonce,
    );
  });
}

/** The retry of a failed turn of a Portal chat, as the Portal offers it. */
export function retryChatMessage(
  session: IssuedControlSession,
  conversationId: string,
  requestId: string,
): Promise<Response> {
  return exports.default.fetch(CHAT_URL, {
    method: "POST",
    headers: chatHeaders(session),
    body: JSON.stringify({
      kind: "retry",
      conversationId,
      requestId,
      model: PLATFORM_DEFAULT_PI_MODEL,
    }),
  });
}
