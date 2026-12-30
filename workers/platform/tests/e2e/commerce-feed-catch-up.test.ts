import { env } from "cloudflare:workers";
import { expect, it, type TestContext } from "vitest";
import { isRecord } from "@kiji-kinetics/std";
import { ensureCreatedOrganisationActor } from "@kiji-kinetics/agent/control/organisation-runtime";
import {
  commerceClient,
  commerceSyncStatus,
  commerceWorkspace,
  drainCommerceFeed,
  lastSyncedAt,
  connectCommerceFixture,
} from "./commerce-support";
import { PlanJourney } from "./production-plan-support";
import { WriteMeter } from "./write-meter";

declare module "vitest" {
  interface TaskMeta {
    commerceFeedCatchUp?: Record<string, unknown>;
  }
}

const OPERATOR = "Bearer commerce-e2e-token";

it(
  "catches up from its feed cursor after a stop and a lost cursor move, with no lost and no repeated event",
  { timeout: 180_000 },
  feedCatchUpJourney,
);

async function feedCatchUpJourney({ task }: TestContext): Promise<void> {
  const owner = await commerceClient(`feed-owner-${crypto.randomUUID()}`);
  const organisationId = await commerceWorkspace(owner, "Feed catch-up café");
  await ensureCreatedOrganisationActor({
    env,
    organisationId,
    now: Date.now(),
  });
  const merchantId = `merchant_feed_catch_up_${crypto.randomUUID().replaceAll("-", "")}`;
  await connectCommerceFixture(
    organisationId,
    owner.identity.userId,
    merchantId,
  );
  const shop = new PlanJourney(organisationId, merchantId, owner.session);

  const provisioned = await shop.native.provisionDemo({
    schemaVersion: "commerce.provision-demo.v2",
    externalReference: organisationId,
    merchantId,
    profile: "cafe_patisserie",
    createdAt: new Date().toISOString(),
  });
  expect(provisioned.ok, JSON.stringify(provisioned)).toBe(true);
  const start = await consumer(merchantId);
  const firstBacklog = await eventsAfter(merchantId, start.cursor);
  expect(firstBacklog.length).toBeGreaterThan(4);
  const beforeFirstRead = await commerceSyncStatus(organisationId);
  expect(beforeFirstRead).toEqual({ ok: true, value: { kind: "syncing" } });

  let moves = 0;
  const losingFourthMove: typeof fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    if (url.pathname.includes("/feed-consumers/") && init?.method === "PUT") {
      moves += 1;
      if (moves === 4)
        return Response.json({ message: "lost" }, { status: 503 });
    }
    return env.COMMERCE.fetch(input, init);
  };
  const interrupted = await drainCommerceFeed(organisationId, {
    fetcher: losingFourthMove,
  });
  expect(interrupted).toMatchObject({
    kind: "retry",
    code: "commerce_feed_cursor_http_503",
  });
  const afterInterruption = await consumer(merchantId);
  expect(afterInterruption.cursor).toBe(firstBacklog[2]);
  const interruptedAt = Date.parse(afterInterruption.updatedAt ?? "");
  const waiting = await commerceSyncStatus(organisationId);
  const behind = await commerceSyncStatus(
    organisationId,
    Date.now() + 20 * 60_000,
  );
  expect({ waiting, behind }).toEqual({
    waiting: {
      ok: true,
      value: { kind: "ready", lastSyncedAt: interruptedAt },
    },
    behind: {
      ok: true,
      value: { kind: "delayed", lastSyncedAt: interruptedAt },
    },
  });

  for (const slug of ["ginger_cookie", "taro_cookie"])
    await shop.describeProduct(slug);
  await openMarket(shop, merchantId);
  const backlog = await eventsAfter(merchantId, afterInterruption.cursor);
  expect(backlog.length).toBeGreaterThan(firstBacklog.length - 3);

  const resumed = await drainCommerceFeed(organisationId);
  expect(resumed, JSON.stringify(resumed)).toMatchObject({
    kind: "drained",
    rejected: 0,
  });
  const counts = resumed as { acknowledged: number; replayed: number };
  expect(counts.acknowledged + counts.replayed).toBe(backlog.length);
  expect(counts.replayed).toBeLessThanOrEqual(1);
  const caughtUp = await consumer(merchantId);
  expect(caughtUp.cursor).toBe(backlog.at(-1));

  const idleAt = Date.now();
  let idle: unknown;
  const idleWrites = await new WriteMeter({
    commerceMerchantId: merchantId,
  }).during(async () => {
    idle = await drainCommerceFeed(organisationId);
  });
  expect(idleWrites["rows ORGANISATION"] ?? 0, JSON.stringify(idleWrites)).toBe(
    0,
  );
  expect(idle).toEqual({
    kind: "drained",
    acknowledged: 0,
    replayed: 0,
    rejected: 0,
  });
  const sync = await commerceSyncStatus(organisationId);
  expect(sync).toMatchObject({ ok: true, value: { kind: "ready" } });
  expect(lastSyncedAt(sync)).toBeGreaterThanOrEqual(idleAt);
  const outbox = await fixture(merchantId, { kind: "outbox_status" });
  expect(outbox).toEqual([
    { status: "delivered", reason: null, count: expect.any(Number) },
  ]);
  const meter = new WriteMeter({ commerceMerchantId: merchantId });
  await shop.describeProduct("ginger_cookie");
  const oneChange = await meter.during(() => drainOne(organisationId));
  expect(
    oneChange["rows ORGANISATION"] ?? 0,
    JSON.stringify(oneChange),
  ).toBe(0);

  const enough = await lowStockPolicies(shop);
  const counted = await meter.during(async () => {
    await shop.countOatMilk(7_000);
    await drained(organisationId);
  });
  const low = await lowStockPolicies(shop);
  await shop.countOatMilk(9_000);
  await drained(organisationId);
  const refilled = await lowStockPolicies(shop);
  expect({ enough, low, refilled }).toEqual({
    enough: 0,
    low: 1,
    refilled: 0,
  });

  task.meta.commerceFeedCatchUp = {
    firstBacklog: firstBacklog.length,
    interrupted: { kind: interrupted.kind, cursorAfter: "third event" },
    secondBacklog: backlog.length,
    resumed,
    idle,
    idleRun: {
      organisationRowsWritten: idleWrites["rows ORGANISATION"] ?? 0,
      sync: sync.ok ? sync.value.kind : sync,
    },
    syncStates: {
      beforeFirstRead: beforeFirstRead.ok ? beforeFirstRead.value : null,
      waiting: waiting.ok ? waiting.value.kind : null,
      behindAfter20Minutes: behind.ok ? behind.value.kind : null,
    },
    outbox,
    writes: { oneChange, counted },
    lowStockPolicies: { enough, low, refilled },
  };
  await env.JOURNEY_ARTIFACTS.fetch(
    "http://artifacts/commerce/feed-catch-up.json",
    { method: "PUT", body: JSON.stringify(task.meta.commerceFeedCatchUp) },
  );
}

async function drained(organisationId: string) {
  const run = await drainCommerceFeed(organisationId);
  expect(run, JSON.stringify(run)).toMatchObject({
    kind: "drained",
    rejected: 0,
  });
  return run;
}

async function drainOne(organisationId: string): Promise<void> {
  expect(await drained(organisationId)).toMatchObject({
    acknowledged: 1,
    replayed: 0,
  });
}

async function lowStockPolicies(shop: PlanJourney): Promise<unknown> {
  const answer = await shop.write("/graph", {
    query: {
      kind: "aggregation",
      source: {
        kind: "entity_type",
        entityTypeId: { origin: "system", typeId: "stock_policy" },
      },
      filter: {
        kind: "attribute",
        filter: {
          operator: "equals",
          attributeId: "low_stock",
          value: { kind: "boolean", value: true },
        },
      },
      aggregation: { kind: "count" },
    },
  });
  const result =
    isRecord(answer) && isRecord(answer.result) ? answer.result : {};
  const [count] = Array.isArray(result.aggregations) ? result.aggregations : [];
  return isRecord(count) ? Number(count.value) : answer;
}

async function openMarket(
  shop: PlanJourney,
  merchantId: string,
): Promise<void> {
  const snapshot = await shop.native.readSnapshot(merchantId);
  if (!snapshot.ok) throw new Error("Snapshot read failed");
  const key = `feed_market_${crypto.randomUUID()}`;
  const result = await shop.native.createMarket({
    merchantId,
    idempotencyKey: key,
    marketId: "market_sg",
    name: "Singapore",
    countries: ["SG"],
    currency: "SGD",
    storefrontIds: ["storefront_cafe"],
    pricing: {
      kind: "converted",
      rate: {
        value: "0.0090",
        setAt: new Date().toISOString(),
        source: "staff",
      },
      roundingIncrement: 5,
    },
  });
  expect(result.ok && result.value.outcome, JSON.stringify(result)).toBe(
    "applied",
  );
}

async function consumer(
  merchantId: string,
): Promise<{ cursor: string; updatedAt: string | null }> {
  const response = await env.COMMERCE.fetch(
    `http://commerce.test/v1/admin/merchants/${merchantId}/feed-consumers/pantry`,
    { headers: { authorization: OPERATOR } },
  );
  const body: unknown = await response.json();
  if (!isRecord(body) || typeof body.cursor !== "string")
    throw new Error(`Feed consumer read failed: ${JSON.stringify(body)}`);
  return {
    cursor: body.cursor,
    updatedAt: typeof body.updatedAt === "string" ? body.updatedAt : null,
  };
}

async function eventsAfter(
  merchantId: string,
  after: string,
): Promise<string[]> {
  const cursors: string[] = [];
  let next = after;
  for (;;) {
    const response = await env.COMMERCE.fetch(
      `http://commerce.test/v1/admin/merchants/${merchantId}/events?after=${encodeURIComponent(next)}&limit=200`,
      { headers: { authorization: OPERATOR } },
    );
    const body = (await response.json()) as {
      events: { cursor: string }[];
      nextCursor: string | null;
    };
    if (!Array.isArray(body.events))
      throw new Error(
        `Feed read failed: ${response.status} ${JSON.stringify(body)}`,
      );
    for (const event of body.events) cursors.push(event.cursor);
    if (body.nextCursor === null || body.events.length < 200) return cursors;
    next = body.nextCursor;
  }
}

async function fixture(merchantId: string, body: unknown): Promise<unknown> {
  const response = await env.COMMERCE.fetch(
    `http://commerce.test/v1/admin/merchants/${merchantId}/test-fixture`,
    {
      method: "POST",
      headers: { authorization: OPERATOR, "content-type": "application/json" },
      body: JSON.stringify(body),
    },
  );
  expect(response.status, await response.clone().text()).toBe(200);
  return response.json();
}
