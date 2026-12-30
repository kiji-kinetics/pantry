// The parts that the journeys of operations share (FND-12): a change as a
// page sends it, the decisions that wait for a person, and the answer of that
// person.
import { env } from "cloudflare:workers";
import { expect } from "vitest";
import type {
  PendingDecisionList,
  PendingOperation,
} from "@kiji-kinetics/control-api";
import { requireActiveOrganisationActor } from "@kiji-kinetics/actor-runtime/actors/actor-router";
import { createAccessGrant } from "@kiji-kinetics/authority/data/access-grants";
import { compilePublishAndActivateOrganisationPolicy } from "@kiji-kinetics/authority/policy-snapshot";
import type { ConversationId } from "@kiji-kinetics/control-api/ids";
import { approvalFollowUpOutcome } from "@kiji-kinetics/conversation/actors/case/approval-follow-up";

import { OPERATION_REGISTRY } from "../../src/operations";
import { requireOrganisationExecutionScope } from "../organisation-execution-fixture";
import { enableCapability } from "./access-route-support";
import { connectCommerceFixture } from "./commerce-support";
import { controlBase, send } from "./device-fleet-support";
import { storedConversation, type Member } from "./memory-support";
import { organisationDatabase } from "./organisation-database";
import { providerClient } from "./pi-sdk-effect-support";

export const SHOP_TIME_ZONE = "Asia/Tokyo";

type Shop = Readonly<{ organisationId: string }>;
type Answer = Readonly<{ status: number; body: unknown }>;

/** Runs one operation for a person, as each page does. */
export function operate(
  shop: Shop,
  person: Pick<Member, "session">,
  operation: string,
  input: unknown,
  /** The same key is the same request a second time. */
  key?: string,
): Promise<Answer> {
  return send(
    `${controlBase(shop.organisationId)}/operations/${operation}`,
    person.session,
    "POST",
    { input },
    key,
  );
}

/** Sends a sentence that voice control heard, as the Portal does. */
export function speak(
  shop: Shop,
  person: Pick<Member, "session">,
  text: string,
): Promise<Answer> {
  return send(
    `${controlBase(shop.organisationId)}/spoken-operations`,
    person.session,
    "POST",
    { text },
  );
}

/** Saves the whole week and the special dates, as the page does. */
export function saveShopHours(
  shop: Shop,
  person: Pick<Member, "session">,
  save: unknown,
): Promise<Answer> {
  return operate(shop, person, "shop_hours.change", {
    change: { kind: "all", save },
  });
}

/** The operations that wait for this person, newest first. */
export async function waitingOperations(
  shop: Shop,
  person: Pick<Member, "session">,
): Promise<readonly PendingOperation[]> {
  const read = await send(
    `${controlBase(shop.organisationId)}/decisions`,
    person.session,
    "GET",
  );
  expect(read.status, JSON.stringify(read.body)).toBe(200);
  return (read.body as PendingDecisionList).decisions.filter(
    (decision) => decision.kind === "operation",
  );
}

/** The answer of a person to one operation that waits. */
export function decideOperation(
  shop: Shop,
  person: Pick<Member, "session">,
  decision: Pick<PendingOperation, "id" | "digest">,
  answer: "allow" | "refuse",
): Promise<Answer> {
  return send(
    `${controlBase(shop.organisationId)}/operation-decisions/${decision.id}/${answer}`,
    person.session,
    "POST",
    { digest: decision.digest },
  );
}

/**
 * The person answers the one operation that waits for them, in the Portal.
 * Gives the card and the answer of the server.
 */
export async function answerOnlyCard(
  shop: Shop,
  person: Pick<Member, "session">,
  answer: "allow" | "refuse",
): Promise<Readonly<{ card: PendingOperation; body: unknown }>> {
  const [card, ...others] = await waitingOperations(shop, person);
  expect(others).toEqual([]);
  if (card === undefined) throw new Error("No card waits for this person");
  const decided = await decideOperation(shop, person, card, answer);
  expect(decided.status, JSON.stringify(decided.body)).toBe(200);
  return { card, body: decided.body };
}

/**
 * The person says the phrase of this exact card, as the Portal hears it, and
 * the Portal then sends the answer. Gives the phrase and the answer.
 */
export async function allowBySpeaking(
  shop: Shop,
  person: Pick<Member, "session">,
  decision: Pick<PendingOperation, "id" | "digest">,
  /** What the microphone heard, when it is not the phrase. */
  hears?: string,
): Promise<Answer & Readonly<{ phrase: string }>> {
  const voice = `${controlBase(shop.organisationId)}/voice/confirmations`;
  const conversationId = `conv_${crypto.randomUUID()}`;
  const issued = await send(voice, person.session, "POST", {
    conversationId,
    target: { kind: "operation", id: `${decision.id}.${decision.digest}` },
  });
  expect(issued.status, JSON.stringify(issued.body)).toBe(200);
  const { phrase } = issued.body as { phrase: string };
  const heard = await send(`${voice}/check`, person.session, "POST", {
    conversationId,
    transcript: hears ?? phrase,
    transcriptionPath: "shop_mac",
    transcriptionEngine: "whisper-large-v3-turbo",
  });
  expect(heard.status, JSON.stringify(heard.body)).toBe(200);
  const answer = await send(
    `${controlBase(shop.organisationId)}/operation-decisions/${decision.id}/allow`,
    person.session,
    "POST",
    { digest: decision.digest, phrase: true },
  );
  return { ...answer, phrase };
}

/**
 * The person allows the newest operation that waits for them, which the agent
 * asked for in `chat`. The agent then knows the end of it.
 */
export async function allowWaitingOperation(
  shop: Shop,
  person: Member,
  chat: ConversationId,
): Promise<Answer> {
  const [decision] = await waitingOperations(shop, person);
  if (decision === undefined) throw new Error("No operation waits");
  const answer = await decideOperation(shop, person, decision, "allow");
  await agentKnowsTheEnd(person, chat);
  return answer;
}

/**
 * Waits until the agent answered the turn that tells it the end of a card in
 * this chat, and the chat is at rest. A turn that fails, or that never
 * starts, fails the journey here. No turn then runs after the journey.
 */
export async function agentKnowsTheEnd(
  person: Member,
  chat: ConversationId,
): Promise<void> {
  await expect
    .poll(
      async () => {
        const stored = await storedConversation(person, chat);
        if (stored === null) return null;
        const { work, pendingInputs, completedRequests } = stored.conversation;
        return {
          work: work.kind,
          waiting: pendingInputs.length,
          told: completedRequests.some(
            (requestId) => approvalFollowUpOutcome(requestId) !== null,
          ),
        };
      },
      { timeout: 60_000 },
    )
    .toEqual({ work: "ready", waiting: 0, told: true });
}

/** How many lines the activity holds of one caller, by operation and status. */
export async function activityCounts(
  shop: Shop,
  caller: "page" | "voice" | "agent" | "workflow",
): Promise<unknown> {
  const rows = await organisationDatabase(shop.organisationId)
    .prepare(
      "SELECT operation, status, COUNT(*) AS n FROM activity WHERE organisation_id = ? AND caller = ? AND operation IN (SELECT value FROM json_each(?)) GROUP BY operation, status ORDER BY operation, status",
    )
    .bind(
      shop.organisationId,
      caller,
      JSON.stringify(OPERATION_REGISTRY.list.map(({ id }) => id)),
    )
    .all();
  return rows.results;
}

/** The commerce of a journey, with the products of the demo café; gives their ids. */
export async function openDemoShop(
  owner: Member,
  merchantId: string,
): Promise<readonly string[]> {
  await connectCommerceFixture(owner.organisationId, owner.userId, merchantId);
  const demo = await providerClient().provisionDemo({
    schemaVersion: "commerce.provision-demo.v2",
    externalReference: owner.organisationId,
    merchantId,
    profile: "cafe_patisserie",
    createdAt: new Date().toISOString(),
  });
  if (!demo.ok) throw new Error(JSON.stringify(demo.error));
  return demo.value.resources.products.map((product) => product.id);
}

type GrantedRole = "owner" | "admin" | "operator";

/** These roles hold the capabilities from now on, as the Access page grants. */
export async function grantToRoles(
  owner: Pick<Member, "organisationId" | "session">,
  capabilities: readonly string[],
  roles: readonly GrantedRole[] = ["owner", "admin"],
): Promise<void> {
  const scope = await requireOrganisationExecutionScope(
    env,
    owner.organisationId,
  );
  for (const capabilityId of new Set(capabilities)) {
    await enableCapability(owner.organisationId, owner.session, capabilityId);
    for (const role of roles) {
      const granted = await createAccessGrant({
        db: scope.database,
        organisationId: owner.organisationId,
        grantId: `grant_operation_${role}_${capabilityId}`,
        subject: { kind: "organisation_role", role },
        target: {
          kind: "platform_capability",
          capabilityId,
          capabilityVersion: 1,
        },
        provenance: {
          kind: "baseline",
          profile: "read_and_propose",
          profileVersion: 1,
          materializationReceiptId: `receipt_operation_${role}_${capabilityId}`,
        },
        now: Date.now(),
      });
      if (!granted.ok) throw new Error(granted.error.code);
    }
  }
  const organisation = await requireActiveOrganisationActor({
    env,
    organisationId: owner.organisationId,
    now: Date.now(),
  });
  const published = await compilePublishAndActivateOrganisationPolicy({
    bindings: { db: scope.database, kv: env.POLICY_KV },
    organisation,
    organisationId: owner.organisationId,
    now: Date.now(),
  });
  if (!published.ok) throw new Error(published.error.code);
}

/** A discount of 10% for the whole order, as the page sends it. */
export function discountDraft(code: string): Record<string, unknown> {
  return {
    title: `Offer ${code}`,
    code,
    offer: { kind: "percent", percent: 10 },
    productIds: null,
    minimumSubtotalMinor: null,
    startsAt: null,
    endsAt: null,
    usageLimit: null,
    oncePerCustomer: false,
  };
}

/** Each day of the week opens and closes at these hours. */
export async function saveShopWeek(
  owner: Pick<Member, "organisationId" | "session">,
  today: string,
  opens: number,
  closes = 18,
): Promise<void> {
  const day = {
    closed: false,
    opensAtMinute: opens * 60,
    closesAtMinute: closes * 60,
  };
  const saved = await saveShopHours(owner, owner, {
    hours: {
      timeZone: SHOP_TIME_ZONE,
      week: [day, day, day, day, day, day, day],
      specialDays: [],
    },
    specialDaysFrom: today,
  });
  expect(saved.status, JSON.stringify(saved.body)).toBe(200);
}

/** The shop has one baker, so a journey has a person to give a shift to. */
export async function addBaker(owner: Member, personId: string): Promise<void> {
  const added = await operate(owner, owner, "roster.people_set", {
    people: [
      {
        personId,
        before: null,
        after: { name: "Sota", role: "Baker", archived: false },
      },
    ],
  });
  expect(added.status, JSON.stringify(added.body)).toBe(200);
}
