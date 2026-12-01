// Pantry, installed on the café as an app, reads the event feed with its own
// consumer `pantry` beside the accounting system, which reads it with an API
// key of `events:read` and the consumer `books`. Only Pantry's installation
// and the operator token move Pantry's cursor and settle a delivery: two API
// keys with every scope that a key may hold, one from the operator and one
// from Pantry, and another installed app are refused and change nothing. The
// accounting system moves its own cursor, also before Pantry first moves its
// own, and Pantry still reads every event once, from the first. Pantry rejects
// a delivery that can never apply, and the operator settles another one. Set
// PANTRY_FEED_ARTIFACT_DIR to keep the run's evidence; the file repeats byte
// for byte for the same commit.
import type { CommerceAdminClient } from "@kiji-kinetics/commerce-client";
import { expect, it } from "vitest";

import {
  Buyer,
  NOW,
  StaffDesk,
  catalogLine,
  merchantId,
  required,
  startBackend,
  writeEvidence,
  type Evidence,
} from "./journey-support.ts";
import { allRefused, eachCaller, startCallers } from "./pantry-callers.ts";

const PANTRY = "pantry";
const BOOKS = "books";
const ATTEMPTS = ["move the cursor", "settle", "reject"];

it(
  "lets only Pantry and the operator move Pantry's cursor and settle a delivery",
  { timeout: 60_000 },
  pantryFeed,
);

async function pantryFeed(): Promise<void> {
  const backend = await startBackend();
  const evidence: Evidence = { clock: NOW, merchantId };
  try {
    const { admin, buyer } = backend;
    await new StaffDesk(admin, "staff").createTea();
    const { pantry, others } = await startCallers(backend);
    const order = async (name: string) =>
      (await Buyer.start(buyer, name)).buyLines([
        catalogLine("variant_tea_small_sencha"),
      ]);
    await order("mio");
    const start = await cursorOf(pantry, PANTRY);
    const first = await readAll(admin, start);
    expect(first.length).toBeGreaterThan(0);

    // 1. Nobody else moves Pantry's cursor or settles a delivery, before
    // Pantry has moved its cursor for the first time.
    const before = await attemptAll(others, first);
    expect(before).toEqual(allRefused(others, ATTEMPTS));

    // 2. The accounting system reads everything with its own consumer. Pantry
    // still starts at the first event.
    const head = last(first).cursor;
    expect(await move(others.operatorsKey, BOOKS, head)).toBe(head);
    expect(await cursorOf(pantry, PANTRY)).toBe(start);
    expect(await cursorOf(others.operatorsKey, BOOKS)).toBe(head);

    // 3. Pantry reads the same events, rejects one that can never apply, and
    // moves its cursor to the last one.
    const rejected = await required(
      pantry.acknowledgeDelivery(
        settlement(first[0], { reason: "unknown_product" }),
      ),
    );
    expect(rejected.outcome).toBe("rejected");
    const applied = await readAll(pantry, start);
    expect(applied).toEqual(first);
    expect(await move(pantry, PANTRY, head)).toBe(head);
    // Both readers passed these events, so they count as acknowledged.
    const passed = await required(
      pantry.acknowledgeDelivery(settlement(last(first))),
    );
    expect(passed.outcome).toBe("already_acknowledged");

    // 4. More orders come. Nobody else moves the cursor past them or settles
    // them, and Pantry reads them once.
    await order("kai");
    await order("noa");
    const second = await readAll(admin, head);
    expect(second.length).toBeGreaterThan(1);
    const during = await attemptAll(others, second);
    expect(during).toEqual(allRefused(others, ATTEMPTS));
    expect(await cursorOf(pantry, PANTRY)).toBe(head);
    const operatorSettled = await required(
      admin.acknowledgeDelivery(settlement(second[0])),
    );
    expect(operatorSettled.outcome).toBe("acknowledged");
    const pantrySettled = await required(
      pantry.acknowledgeDelivery(settlement(second[1])),
    );
    expect(pantrySettled.outcome).toBe("acknowledged");
    const end = last(second).cursor;
    expect(await readAll(pantry, await cursorOf(pantry, PANTRY))).toEqual(
      second,
    );
    expect(await move(pantry, PANTRY, end)).toBe(end);

    // 5. The operator may move Pantry's cursor, and each reader may read it.
    await order("lea");
    const third = last(await readAll(admin, end)).cursor;
    expect(await move(admin, PANTRY, third)).toBe(third);
    expect(await cursorOf(others.operatorsKey, PANTRY)).toBe(third);
    expect(await move(others.otherApp, "partner_reader", third)).toBe(third);

    Object.assign(evidence, {
      beforePantryMoved: before,
      afterPantryMoved: during,
      events: { first: first.length, second: second.length },
      rejected: rejected.outcome,
      passed: passed.outcome,
      operatorSettled: operatorSettled.outcome,
      pantrySettled: pantrySettled.outcome,
      cursors: { start, head, end, third },
    });
  } finally {
    writeEvidence("PANTRY_FEED_ARTIFACT_DIR", "pantry-feed", evidence);
    backend.close();
  }
}

type FeedEvent = Readonly<{ eventId: string; kind: string; cursor: string }>;

/** What the others answer to a write of Pantry's cursor and of a delivery. */
function attemptAll(
  callers: Readonly<Record<string, CommerceAdminClient>>,
  events: readonly FeedEvent[],
) {
  return eachCaller(callers, (caller) => [
    [
      "move the cursor",
      caller.advanceFeedConsumer(merchantId, PANTRY, last(events).cursor),
    ],
    ["settle", caller.acknowledgeDelivery(settlement(last(events)))],
    [
      "reject",
      caller.acknowledgeDelivery(
        settlement(events[0], { reason: "not_wanted" }),
      ),
    ],
  ]);
}

function settlement(
  event: FeedEvent | undefined,
  rejection?: Readonly<{ reason: string }>,
) {
  if (event === undefined) throw new Error("The feed has no event");
  return {
    schemaVersion: "commerce.acknowledge-commerce-delivery.v2" as const,
    merchantId,
    deliveryId: event.eventId,
    acknowledgedAt: NOW,
    ...(rejection === undefined ? {} : { rejection }),
  };
}

function last(events: readonly FeedEvent[]): FeedEvent {
  const event = events.at(-1);
  if (event === undefined) throw new Error("The feed has no event");
  return event;
}

async function cursorOf(
  reader: CommerceAdminClient,
  consumerId: string,
): Promise<string> {
  return (await required(reader.readFeedConsumer(merchantId, consumerId)))
    .cursor;
}

async function move(
  reader: CommerceAdminClient,
  consumerId: string,
  cursor: string,
): Promise<string> {
  return (
    await required(reader.advanceFeedConsumer(merchantId, consumerId, cursor))
  ).cursor;
}

/** Every event after `after`, as a reader sees it. */
async function readAll(
  reader: CommerceAdminClient,
  after: string,
): Promise<readonly FeedEvent[]> {
  const events: FeedEvent[] = [];
  let cursor = after;
  for (;;) {
    const page = await required(
      reader.readEvents(merchantId, { after: cursor, limit: 100 }),
    );
    events.push(
      ...page.events.map(({ eventId, kind, cursor: at }) => ({
        eventId,
        kind,
        cursor: at,
      })),
    );
    if (page.nextCursor === null || page.events.length < 100) return events;
    cursor = page.nextCursor;
  }
}
