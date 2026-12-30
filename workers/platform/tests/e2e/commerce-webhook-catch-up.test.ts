import { env, exports } from "cloudflare:workers";
import { fixtureDatabase } from "./organisation-database";
import { expect, it, type TestContext } from "vitest";
import { isRecord } from "@kiji-kinetics/std";
import { ensureCreatedOrganisationActor } from "@kiji-kinetics/agent/control/organisation-runtime";
import { runScheduledCommerceOutboxReconciliation } from "@kiji-kinetics/area-commerce/server/outbox-worker";
import {
  commerceClient,
  commerceWorkspace,
  connectCommerceFixture,
} from "./commerce-support";
import { commerceWebhookPosts } from "./commerce-network";
import { PlanJourney } from "./production-plan-support";

declare module "vitest" {
  interface TaskMeta {
    commerceWebhookCatchUp?: Record<string, unknown>;
  }
}

const OPERATOR = "Bearer commerce-e2e-token";

it(
  "catches up through signed webhook posts, refuses a post it cannot verify, and takes a new secret after losing its own",
  { timeout: 180_000 },
  webhookCatchUpJourney,
);

async function webhookCatchUpJourney({ task }: TestContext): Promise<void> {
  const owner = await commerceClient(`webhook-owner-${crypto.randomUUID()}`);
  const organisationId = await commerceWorkspace(owner, "Webhook café");
  await ensureCreatedOrganisationActor({
    env,
    organisationId,
    now: Date.now(),
  });
  const merchantId = `merchant_webhook_${crypto.randomUUID().replaceAll("-", "")}`;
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

  await runScheduledCommerceOutboxReconciliation(env, Date.now());
  const subscribed = await subscription(merchantId);
  expect(subscribed).toMatchObject({
    id: "pantry",
    url: `https://localhost/hook/commerce/${organisationId}`,
    topics: ["*"],
    state: "active",
  });
  const afterSetup = await consumer(merchantId);
  expect(await eventsAfter(merchantId, afterSetup)).toEqual([]);

  for (const slug of ["ginger_cookie", "taro_cookie"])
    await shop.describeProduct(slug);
  const changes = await eventsAfter(merchantId, afterSetup);
  expect(changes).toHaveLength(2);
  await expect
    .poll(() => consumer(merchantId), { timeout: 30_000 })
    .toBe(changes.at(-1));
  const posted = await subscription(merchantId);
  expect(posted).toMatchObject({ delivered: 3, pending: 0 });

  const deliveredBefore = (await subscription(merchantId)).delivered;
  const postsBefore = commerceWebhookPosts.length;
  await requestCounts(merchantId, "DELETE");
  const beforeBurst = await consumer(merchantId);
  for (let change = 0; change < 5; change += 1)
    await shop.describeProduct(
      change % 2 === 0 ? "ginger_cookie" : "taro_cookie",
    );
  const burst = await eventsAfter(merchantId, beforeBurst);
  expect(burst).toHaveLength(5);
  await expect
    .poll(() => consumer(merchantId), { timeout: 30_000 })
    .toBe(burst.at(-1));
  await expect
    .poll(async () => (await subscription(merchantId)).delivered, {
      timeout: 30_000,
    })
    .toBe(deliveredBefore + burst.length);
  await new Promise((resolve) => setTimeout(resolve, 5_000));
  const burstPosts = commerceWebhookPosts.slice(postsBefore);
  expect(burstPosts).toHaveLength(burst.length);
  expect(new Set(burstPosts).size).toBe(burst.length);
  const burstReads =
    ((await requestCounts(merchantId, "GET")).read_events ?? 0) - 1;
  expect(burstReads).toBeGreaterThan(0);
  expect(burstReads).toBeLessThan(burst.length);

  const forgedBody = JSON.stringify({
    schemaVersion: "commerce.webhook-event.v1",
    eventId: "event_forged",
    kind: "order.created",
    merchantId,
    merchantRevision: 1,
    occurredAt: new Date().toISOString(),
    resources: [],
  });
  const forged = await post(organisationId, forgedBody, "a-stranger-secret");
  expect(forged.status).toBe(401);

  await losePostSecret(organisationId);
  const beforeLoss = await consumer(merchantId);
  await shop.describeProduct("ginger_cookie");
  await expect
    .poll(async () => (await subscription(merchantId)).pending, {
      timeout: 30_000,
    })
    .toBe(1);
  expect(await consumer(merchantId)).toBe(beforeLoss);

  await runScheduledCommerceOutboxReconciliation(env, Date.now());
  const rotated = await subscription(merchantId);
  expect(rotated.revision).toBe(subscribed.revision + 1);
  const afterRotation = await consumer(merchantId);
  expect(await eventsAfter(merchantId, afterRotation)).toEqual([]);
  await shop.describeProduct("taro_cookie");
  const last = await eventsAfter(merchantId, afterRotation);
  expect(last).toHaveLength(1);
  await expect
    .poll(() => consumer(merchantId), { timeout: 30_000 })
    .toBe(last[0]);

  const bearer = `Bearer ${env.PANTRY_FAULT_INJECTION_TOKEN ?? ""}`;
  const unarmed = await faultRoute(organisationId, "POST", null);
  expect(unarmed.status).toBe(404);
  const forgedBearer = await faultRoute(organisationId, "POST", `${bearer}0`);
  expect(forgedBearer.status).toBe(404);
  expect((await readFault(organisationId, bearer)).fault).toBeNull();
  const armed = await faultRoute(organisationId, "POST", bearer);
  expect(armed.status, await armed.clone().text()).toBe(200);
  expect(await armed.json()).toMatchObject({
    ok: true,
    fault: { merchantId, queueConsumedAt: null },
  });
  const beforeFault = await consumer(merchantId);
  await shop.describeProduct("ginger_cookie");
  await expect
    .poll(
      async () =>
        (await readFault(organisationId, bearer)).fault?.queueConsumedAt ??
        null,
      { timeout: 30_000 },
    )
    .not.toBeNull();
  const faulted = await eventsAfter(merchantId, beforeFault);
  expect(faulted).toHaveLength(1);
  expect(await consumer(merchantId)).toBe(beforeFault);
  await runScheduledCommerceOutboxReconciliation(env, Date.now());
  await expect
    .poll(() => consumer(merchantId), { timeout: 30_000 })
    .toBe(faulted[0]);

  const activationPath = `/v1/organisations/${organisationId}/onboarding/activation-acceptance`;
  const activationUnread = await publicCall(activationPath, "GET", null);
  expect(activationUnread.status).toBe(404);
  const activationRead = await publicCall(activationPath, "GET", bearer);
  expect(await activationRead.json()).toEqual({
    ok: true,
    inspection: { kind: "absent" },
  });

  await seedShopsBefore(50);
  await losePostSecret(organisationId);
  const beforeCrowd = await consumer(merchantId);
  await shop.describeProduct("taro_cookie");
  const crowded = await eventsAfter(merchantId, beforeCrowd);
  expect(crowded).toHaveLength(1);
  const firstRun = await runScheduledCommerceOutboxReconciliation(
    env,
    Date.now(),
  );
  expect(firstRun).toHaveLength(50);
  await expect
    .poll(async () => eventsAfter(merchantId, await consumer(merchantId)), {
      timeout: 60_000,
    })
    .toEqual([]);

  task.meta.commerceWebhookCatchUp = {
    subscription: {
      url: "https://localhost/hook/commerce/:organisationId",
      topics: subscribed.topics,
    },
    changesByPost: changes.length,
    burst: { changes: burst.length, fewerReadsThanPosts: true },
    deliveredAfterChanges: posted.delivered,
    forgedStatus: forged.status,
    lostSecret: { pending: 1, cursorMoved: false },
    rotatedRevisionStep: rotated.revision - subscribed.revision,
    changeAfterRotationByPost: last.length,
    faultRoute: {
      withoutBearer: unarmed.status,
      wrongBearer: forgedBearer.status,
      withBearer: armed.status,
      activationWithoutBearer: activationUnread.status,
      activationWithBearer: activationRead.status,
    },
    faultedPostCaughtUpByRead: faulted.length,
    fiftyShopsBefore: {
      readInTheScheduledRun: firstRun.length,
      changeCaughtUpByTheQueue: crowded.length,
    },
  };
}

async function losePostSecret(organisationId: string): Promise<void> {
  await fixtureDatabase()
    .prepare(
      "UPDATE commerce_webhook_subscription SET sealed_secret = ? WHERE organisation_id = ?",
    )
    .bind("AAAAAAAAAAAAAAAA.AAAA", organisationId)
    .run();
}

async function seedShopsBefore(count: number): Promise<void> {
  const db = fixtureDatabase();
  for (let shop = 0; shop < count; shop += 1) {
    const id = `!${String(shop).padStart(3, "0")}`;
    const organisationId = `org_before_${crypto.randomUUID()}`;
    await db.batch([
      db
        .prepare(
          "INSERT INTO organisation (organisation_id, name, created_at) VALUES (?, ?, 1)",
        )
        .bind(organisationId, `Shop ${id}`),
      db
        .prepare(
          `INSERT INTO commerce_merchant_binding (
             binding_id, organisation_id, integration_account_id, merchant_id,
             environment, delivery_signing_key_id,
             delivery_signing_public_key_b64, revision, created_at, updated_at
           ) VALUES (?, ?, ?, ?, 'development', 'key_before', 'AA==', 1, 1, 1)`,
        )
        .bind(
          `commerce_binding_${id}`,
          organisationId,
          `integration_${crypto.randomUUID()}`,
          `merchant_before_${id}`,
        ),
      db
        .prepare(
          `INSERT INTO organisation_commerce_system (
             organisation_id, system_kind, commerce_binding_id, revision,
             selected_at, selected_by_user_id
           ) VALUES (?, 'builtin_commerce', ?, 1, 1, 'user_before')`,
        )
        .bind(organisationId, `commerce_binding_${id}`),
    ]);
  }
}

function faultRoute(
  organisationId: string,
  method: "POST" | "GET",
  authorization: string | null,
): Promise<Response> {
  return publicCall(
    `/v1/acceptance/organisations/${organisationId}/cafe-commerce-fault`,
    method,
    authorization,
  );
}

function publicCall(
  path: string,
  method: "POST" | "GET",
  authorization: string | null,
): Promise<Response> {
  return exports.default.fetch(
    new Request(`https://pantry.example${path}`, {
      method,
      headers: authorization === null ? {} : { authorization },
    }),
  );
}

async function readFault(
  organisationId: string,
  authorization: string,
): Promise<{ fault: { queueConsumedAt: number | null } | null }> {
  const response = await faultRoute(organisationId, "GET", authorization);
  const body: unknown = await response.json();
  if (!response.ok || !isRecord(body) || !("fault" in body))
    throw new Error(`Fault read failed: ${JSON.stringify(body)}`);
  return body as { fault: { queueConsumedAt: number | null } | null };
}

async function post(
  organisationId: string,
  body: string,
  secret: string,
): Promise<Response> {
  const timestamp = new Date().toISOString();
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = new Uint8Array(
    await crypto.subtle.sign(
      "HMAC",
      key,
      new TextEncoder().encode(`${timestamp}.${body}`),
    ),
  );
  return exports.default.fetch(
    new Request(`https://localhost/hook/commerce/${organisationId}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-commerce-timestamp": timestamp,
        "x-commerce-signature": `v1=${[...signature]
          .map((byte) => byte.toString(16).padStart(2, "0"))
          .join("")}`,
      },
      body,
    }),
  );
}

type Subscription = Readonly<{
  id: string;
  revision: number;
  url: string;
  topics: string[];
  state: string;
  delivered: number;
  pending: number;
}>;

async function subscription(merchantId: string): Promise<Subscription> {
  const response = await env.COMMERCE.fetch(
    `http://commerce.test/v1/admin/merchants/${merchantId}/webhook-subscriptions`,
    { headers: { authorization: OPERATOR } },
  );
  const body: unknown = await response.json();
  const list =
    isRecord(body) && Array.isArray(body.subscriptions)
      ? body.subscriptions
      : body;
  if (!Array.isArray(list) || list.length !== 1)
    throw new Error(`Subscription read failed: ${JSON.stringify(body)}`);
  return list[0] as Subscription;
}

async function consumer(merchantId: string): Promise<string> {
  const response = await env.COMMERCE.fetch(
    `http://commerce.test/v1/admin/merchants/${merchantId}/feed-consumers/pantry`,
    { headers: { authorization: OPERATOR } },
  );
  const body: unknown = await response.json();
  if (!isRecord(body) || typeof body.cursor !== "string")
    throw new Error(`Feed consumer read failed: ${JSON.stringify(body)}`);
  return body.cursor;
}

async function eventsAfter(
  merchantId: string,
  after: string,
): Promise<string[]> {
  const response = await env.COMMERCE.fetch(
    `http://commerce.test/v1/admin/merchants/${merchantId}/events?after=${encodeURIComponent(after)}&limit=200`,
    { headers: { authorization: OPERATOR } },
  );
  const body = (await response.json()) as { events: { cursor: string }[] };
  if (!Array.isArray(body.events))
    throw new Error(`Feed read failed: ${JSON.stringify(body)}`);
  return body.events.map((event) => event.cursor);
}

async function requestCounts(
  merchantId: string,
  method: "GET" | "DELETE",
): Promise<Record<string, number>> {
  const response = await env.COMMERCE.fetch(
    `http://commerce.test/v1/admin/merchants/${merchantId}/test-request-counts`,
    { method, headers: { authorization: OPERATOR } },
  );
  return (await response.json()) as Record<string, number>;
}
