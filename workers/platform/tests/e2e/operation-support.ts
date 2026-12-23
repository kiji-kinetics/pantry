// The parts that the journeys of operations share (FND-12): a change as a
// page sends it, the decisions that wait for a person, and the answer of that
// person.
import { expect } from "vitest";
import type {
  PendingDecisionList,
  PendingOperation,
} from "@kiji-kinetics/control-api";

import { controlBase, send } from "./device-fleet-support";
import type { Member } from "./memory-support";
import { organisationDatabase } from "./organisation-database";

type Shop = Readonly<{ organisationId: string }>;
type Answer = Readonly<{ status: number; body: unknown }>;

/** Runs one operation for a person, as each page does. */
export function operate(
  shop: Shop,
  person: Pick<Member, "session">,
  operation: string,
  input: unknown,
  through?: "voice",
): Promise<Answer> {
  return send(
    `${controlBase(shop.organisationId)}/operations/${operation}`,
    person.session,
    "POST",
    { input, ...(through === undefined ? {} : { through }) },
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

/** The person allows the newest operation that waits for them. */
export async function allowWaitingOperation(
  shop: Shop,
  person: Pick<Member, "session">,
): Promise<Answer> {
  const [decision] = await waitingOperations(shop, person);
  if (decision === undefined) throw new Error("No operation waits");
  return decideOperation(shop, person, decision, "allow");
}

/** How many lines the activity holds of one caller, by operation and status. */
export async function activityCounts(
  shop: Shop,
  caller: "page" | "voice" | "agent" | "workflow",
): Promise<unknown> {
  const rows = await organisationDatabase(shop.organisationId)
    .prepare(
      "SELECT operation, status, COUNT(*) AS n FROM activity WHERE organisation_id = ? AND caller = ? AND operation IS NOT NULL GROUP BY operation, status ORDER BY operation, status",
    )
    .bind(shop.organisationId, caller)
    .all();
  return rows.results;
}

/** The value of a tool, which the model receives as JSON inside JSON. */
export function toolValue<Value>(raw: string): Value {
  const message = JSON.parse(JSON.parse(raw) as string) as { output: string };
  return JSON.parse(message.output) as Value;
}
