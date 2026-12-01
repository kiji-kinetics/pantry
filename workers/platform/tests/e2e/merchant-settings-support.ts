// Steps that the journeys of a shop's settings share: a café with an owner, an
// admin, an operator and a viewer, a control request of one of them, a receiver
// of the shop's webhook posts, and the search for a secret that Pantry must
// not keep.
import { env, exports } from "cloudflare:workers";
import { listDurableObjectIds, runInDurableObject } from "cloudflare:test";
import { http, type HttpHandler } from "msw";
import { expect, vi } from "vitest";
import { isRecord } from "@kiji-kinetics/std";
import { ensureCreatedOrganisationActor } from "@kiji-kinetics/agent/control/organisation-runtime";
import type { IssuedControlSession } from "@kiji-kinetics/tenancy/data/control-plane";
import {
  commerceClient,
  commerceWorkspace,
  connectCommerceFixture,
} from "./commerce-support";
import {
  configurationHeaders,
  memberStatements,
} from "./commerce-journey-support";
import { organisationDatabase } from "./organisation-database";
import { PlanJourney } from "./production-plan-support";

const ORIGIN = "https://localhost";

/** A café with a person in each role, and its merchant in the engine. */
export async function openSettingsShop(name: string) {
  const person = (role: string) =>
    commerceClient(`${name}-${role}-${crypto.randomUUID()}`);
  const owner = await person("owner");
  const admin = await person("admin");
  const operator = await person("operator");
  const viewer = await person("viewer");
  const organisationId = await commerceWorkspace(owner, `${name} café`);
  await ensureCreatedOrganisationActor({
    env,
    organisationId,
    now: Date.now(),
  });
  const merchantId = `merchant_${name}_${crypto.randomUUID().replaceAll("-", "")}`;
  await connectCommerceFixture(
    organisationId,
    owner.identity.userId,
    merchantId,
  );
  await organisationDatabase(organisationId).batch([
    ...memberStatements(organisationId, admin.identity.userId, "admin"),
    ...memberStatements(organisationId, operator.identity.userId, "operator"),
    ...memberStatements(organisationId, viewer.identity.userId, "viewer"),
  ]);
  const kitchen = new PlanJourney(organisationId, merchantId, owner.session);
  const provisioned = await kitchen.native.provisionDemo({
    schemaVersion: "commerce.provision-demo.v2",
    externalReference: organisationId,
    merchantId,
    profile: "cafe_patisserie",
    createdAt: new Date().toISOString(),
  });
  expect(provisioned.ok, JSON.stringify(provisioned)).toBe(true);
  return {
    organisationId,
    merchantId,
    kitchen,
    owner: owner.session,
    admin: admin.session,
    operator: operator.session,
    viewer: viewer.session,
  };
}

type Answer = Readonly<{
  status: number;
  body: Record<string, unknown>;
  cacheControl: string | null;
}>;

/** One control request under `/commerce` of an Organisation. */
export async function commerceRequest(
  organisationId: string,
  session: IssuedControlSession,
  method: "GET" | "POST" | "PUT",
  path: string,
  body?: unknown,
  idempotencyKey: string = crypto.randomUUID(),
): Promise<Answer> {
  const response = await exports.default.fetch(
    `${ORIGIN}/v1/control/organisations/${organisationId}/commerce/${path}`,
    {
      method,
      headers: configurationHeaders(session, idempotencyKey),
      ...(method === "GET" ? {} : { body: JSON.stringify(body) }),
    },
  );
  const answer: unknown = await response.json();
  if (!isRecord(answer)) throw new Error(`Not a record: ${String(answer)}`);
  return {
    status: response.status,
    body: answer,
    cacheControl: response.headers.get("cache-control"),
  };
}

type WebhookPost = Readonly<{
  kind: string;
  timestamp: string;
  signatures: readonly string[];
  body: string;
}>;

/** A system of the shop's own that takes its webhook posts. It only records. */
export class WebhookReceiver {
  /** The posts that it took. */
  readonly posts: WebhookPost[] = [];
  /** When set, it answers 503 and takes no post. */
  down = false;
  constructor(readonly url: string) {}

  handler(): HttpHandler {
    return http.post(this.url, async ({ request }) => {
      if (this.down) return new Response(null, { status: 503 });
      this.posts.push({
        kind: request.headers.get("x-commerce-event-kind") ?? "",
        timestamp: request.headers.get("x-commerce-timestamp") ?? "",
        signatures: (request.headers.get("x-commerce-signature") ?? "").split(
          ",",
        ),
        body: await request.text(),
      });
      return new Response(null, { status: 204 });
    });
  }

  /** Which signature of the post a secret made: 0, 1, … or -1 for none. */
  async signedBy(post: WebhookPost, secret: string): Promise<number> {
    const encoder = new TextEncoder();
    const key = await crypto.subtle.importKey(
      "raw",
      encoder.encode(secret),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign"],
    );
    const mac = await crypto.subtle.sign(
      "HMAC",
      key,
      encoder.encode(`${post.timestamp}.${post.body}`),
    );
    const hex = [...new Uint8Array(mac)]
      .map((byte) => byte.toString(16).padStart(2, "0"))
      .join("");
    return post.signatures.indexOf(`v1=${hex}`);
  }
}

/** Makes the engine's record what 48 hours of refused posts make it. */
export async function failWebhook(
  merchantId: string,
  subscriptionId: string,
): Promise<void> {
  const failed = await env.COMMERCE.fetch(
    `http://commerce.test/v1/admin/merchants/${merchantId}/test-fixture`,
    {
      method: "POST",
      headers: {
        authorization: "Bearer commerce-e2e-token",
        "content-type": "application/json",
      },
      body: JSON.stringify({
        kind: "fail_webhook_subscription",
        subscriptionId,
      }),
    },
  );
  expect(failed.status, await failed.clone().text()).toBe(200);
}

/** Every line that the Worker writes to the console while the journey runs. */
export function captureLogs() {
  const lines: string[] = [];
  const spies = (["log", "info", "warn", "error", "debug"] as const).map(
    (level) =>
      vi.spyOn(console, level).mockImplementation((...args: unknown[]) => {
        lines.push(args.map((arg) => safeText(arg)).join(" "));
      }),
  );
  return {
    lines: () => [...lines],
    restore: () => {
      for (const spy of spies) spy.mockRestore();
    },
  };
}

function safeText(value: unknown): string {
  if (typeof value === "string") return value;
  try {
    return JSON.stringify(value) ?? String(value);
  } catch {
    return String(value);
  }
}

/**
 * The tables and keys of Pantry's actors that hold one of `needles`: every
 * Organisation, Case, Session and Slack connector that the journey made.
 */
export async function actorRowsHolding(
  needles: readonly string[],
): Promise<readonly string[]> {
  const found: string[] = [];
  for (const namespace of [
    env.ORGANISATION,
    env.CASE,
    env.SESSION,
    env.CONNECTOR,
  ] as DurableObjectNamespace[])
    for (const id of await listDurableObjectIds(namespace))
      found.push(
        ...(await runInDurableObject(
          namespace.get(id),
          (_instance: unknown, state: DurableObjectState) =>
            storageHolding(state, needles),
        )),
      );
  return found;
}

async function storageHolding(
  state: DurableObjectState,
  needles: readonly string[],
): Promise<string[]> {
  const found: string[] = [];
  const holds = (value: unknown): boolean =>
    needles.some((needle) => safeText(value).includes(needle));
  const tables = state.storage.sql
    .exec<{
      name: string;
    }>(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%'",
    )
    .toArray();
  for (const { name } of tables)
    for (const row of state.storage.sql.exec(`SELECT * FROM "${name}"`))
      if (holds(row)) found.push(name);
  for (const [key, value] of await state.storage.list())
    if (holds(value)) found.push(key);
  return found;
}

export function record(value: unknown): Record<string, unknown> {
  if (!isRecord(value)) throw new Error(`Not a record: ${String(value)}`);
  return value;
}

export function records(value: unknown): Record<string, unknown>[] {
  if (!Array.isArray(value)) throw new Error("Not a list");
  return value.map(record);
}

/** The shop's webhooks, as the Webhooks page reads them. */
export function webhooksOf(answer: Answer): Record<string, unknown>[] {
  return records(record(answer.body.webhooks).subscriptions);
}

export async function writeJourneyArtifact(
  name: string,
  evidence: unknown,
): Promise<void> {
  const written = await env.JOURNEY_ARTIFACTS.fetch(
    `http://artifacts/plan-98/${name}`,
    { method: "PUT", body: JSON.stringify(evidence, null, 2) },
  );
  expect(written.status).toBe(200);
}
