import { copyFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

import {
  CommerceAdminClient,
  CommerceStorefrontClient,
} from "@kiji-kinetics/commerce-client";
import {
  ObjectStoppedError,
  SimulatedDurableObject,
  SeededRandom,
  Simulation,
  chooseFaults,
  type FaultRates,
  type SimulatedObjectMemory,
} from "@kiji-kinetics/std/simulation";

import { seedLocalCommerce } from "../../scripts/seed-local-commerce.ts";
import type { SystemSources } from "../../src/system-sources.ts";
import worker, { CommerceMerchantDO, type Env } from "../../src/worker.ts";
import { FakeKomoju } from "../fake-komoju.ts";
import {
  BASE_URL,
  NOW,
  SERVICE_TOKEN,
  StaffDesk,
  journeySigningKey,
  merchantId,
  required,
} from "../journey-support.ts";
import {
  BINDING,
  PUBLISHABLE_KEY,
  SECRET_KEY,
  WEBHOOK_SECRET,
  admin,
  routeMethods,
  type CafeCalls,
} from "../komoju-desk.ts";
import { isExpectedError } from "./expected-errors.ts";
import { RefusalJudge } from "./refusals.ts";

const SITE = "https://shop.kiji.test";
const HOOK = "https://hooks.pantry.example/commerce";
export const METHODS = ["card", "konbini", "paypay"] as const;

type SimulatedEnv = Env & Readonly<{ SIMULATED_SOURCES: SystemSources }>;

class SimulatedMerchantDO extends CommerceMerchantDO {
  protected override sources(): SystemSources {
    return (this.env as SimulatedEnv).SIMULATED_SOURCES;
  }
}

export type CafeTemplate = Readonly<{
  directory: string;
  databasePath: string;
  memory: SimulatedObjectMemory;
  startAtMs: number;
}>;

type RefundPost = Readonly<{
  refundAttemptId: string;
  state: string;
  ageMs: number;
}>;

type StopAtRefund = {
  lengthMs: number | null;
  refundIsMade: boolean;
};

export type SimulatedCafe = Readonly<{
  simulation: Simulation;
  object: SimulatedDurableObject<SimulatedMerchantDO>;
  database: DatabaseSync;
  komoju: FakeKomoju;
  posted: ReadonlySet<string>;
  unexpected: readonly string[];
  report: (error: string, sinceMs: number) => void;
  refundPosts: readonly RefundPost[];
  stopAtRefund: StopAtRefund;
  refundsByHand: Map<string, string>;
  calls: (actor: string) => CafeCalls;
  notifyKomoju: (
    event: Readonly<{ body: string; signature: string }>,
  ) => Promise<number>;
}>;

function openCafe(
  simulation: Simulation,
  database: DatabaseSync,
  memory?: SimulatedObjectMemory,
): SimulatedCafe {
  const komoju = new FakeKomoju(simulation.nowIso);
  komoju.cancelFindsNothing = simulation.random("komoju").chance(0.5);
  const posted = new Set<string>();
  const unexpected: string[] = [];
  const refundPosts: RefundPost[] = [];
  const stopAtRefund: StopAtRefund = { lengthMs: null, refundIsMade: false };
  const askKomoju: typeof fetch = async (input, init) => {
    const { pathname } = new URL(
      input instanceof Request ? input.url : String(input),
    );
    const isRefund =
      init?.method === "POST" && /\/payments\/[^/]+\/refund$/u.test(pathname);
    const { lengthMs, refundIsMade } = stopAtRefund;
    if (isRefund)
      refundPosts.push(readRefundPost(database, init.body, simulation.nowMs()));
    if (isRefund && lengthMs !== null) {
      stopAtRefund.lengthMs = null;
      if (refundIsMade) await komoju.fetch(input, init);
      object.stop(lengthMs);
      return new Response(null, { status: 504 });
    }
    const response = await komoju.fetch(input, init);
    if (komoju.losesAnswers) simulation.disturb("komoju");
    return response;
  };
  const sources: SystemSources = {
    nowMs: simulation.nowMs,
    newId: () => simulation.nextId("session"),
    randomBytes: (length) => {
      const random = simulation.random(simulation.nextId("bytes"));
      return Uint8Array.from({ length }, () => random.between(0, 255));
    },
    fetch: (input, init) => {
      const url = String(input instanceof Request ? input.url : input);
      return url === HOOK
        ? object.outside("pantry", async () => {
            const eventId = new Headers(init?.headers).get(
              "x-commerce-event-id",
            );
            if (eventId !== null) posted.add(eventId);
            return new Response(null, { status: 200 });
          })
        : object.outside("komoju", () => askKomoju(input, init));
    },
  };
  const env = {
    COMMERCE_SERVICE_TOKEN: SERVICE_TOKEN,
    COMMERCE_BUYER_SESSION_SECRET: "simulation_buyer_session_secret_32b",
    COMMERCE_SIGNING_KEY_ID: "key_simulation",
    COMMERCE_SIGNING_PRIVATE_KEY_PKCS8_B64:
      journeySigningKey("key_simulation").toString("base64url"),
    JAPAN_CARRIER_SIGNING_KEY: "simulation-carrier-signing-key",
    KIJI_SITE_ORIGINS: SITE,
    COMMERCE_MERCHANT: {
      getByName: () => ({
        fetch: (request: Request) =>
          object.call((merchant) => merchant.fetch(request)),
      }),
    },
    SIMULATED_SOURCES: sources,
  } as unknown as SimulatedEnv;
  const object = new SimulatedDurableObject<SimulatedMerchantDO>({
    simulation,
    name: "merchant",
    database,
    create: (state) =>
      new SimulatedMerchantDO(state as DurableObjectState, env),
    ...(memory === undefined ? {} : { memory }),
  });
  const judge =
    memory === undefined
      ? undefined
      : new RefusalJudge({ database, komoju, nowMs: simulation.nowMs });
  const report = (error: string, sinceMs: number) => {
    if (!isExpectedError({ simulation, object }, error, sinceMs))
      unexpected.push(error);
  };
  const send = (channel: string, make: () => Request) =>
    simulation.request(channel, async () => {
      const request = make();
      const sinceMs = simulation.nowMs();
      try {
        if (judge === undefined) return await worker.fetch(request, env);
        const watched = await judge.watch(request, () =>
          worker.fetch(request, env),
        );
        if (watched.unexpected !== undefined)
          report(watched.unexpected, sinceMs);
        return watched.response;
      } catch (error) {
        if (!(error instanceof ObjectStoppedError))
          report(
            `${request.method} ${request.url} threw ${String(error)}`,
            sinceMs,
          );
        throw error;
      }
    });
  return {
    simulation,
    object,
    database,
    komoju,
    posted,
    unexpected,
    report,
    refundPosts,
    stopAtRefund,
    refundsByHand: new Map(),
    calls: (actor) => {
      const service: typeof fetch = (input, init) =>
        send(actor, () => new Request(input, init));
      const fetcher: typeof fetch = (input, init) => {
        const headers = new Headers(init?.headers);
        headers.set("origin", SITE);
        return service(input, { ...init, headers });
      };
      return {
        now: simulation.nowIso,
        backend: {
          admin: new CommerceAdminClient({
            baseUrl: BASE_URL,
            serviceToken: SERVICE_TOKEN,
            fetch: service,
          }),
          buyer: new CommerceStorefrontClient({
            baseUrl: BASE_URL,
            fetch: fetcher,
          }),
          fetch: service as CafeCalls["backend"]["fetch"],
        },
      };
    },
    notifyKomoju: async (event) => {
      const response = await send(
        "komoju_webhook",
        () =>
          new Request(
            `${BASE_URL}/v1/providers/komoju/webhooks/${merchantId}/${BINDING}`,
            {
              method: "POST",
              headers: { "x-komoju-signature": event.signature },
              body: event.body,
            },
          ),
      );
      return response.status;
    },
  };
}

function readRefundPost(
  database: DatabaseSync,
  body: unknown,
  nowMs: number,
): RefundPost {
  const refundAttemptId = String(
    (JSON.parse(String(body)) as Record<string, unknown>).description,
  );
  const row = database
    .prepare(
      `SELECT attempt.lifecycle_state AS state,
                json_extract(command.command_json, '$.requestedAt')
                  AS requestedAt
         FROM refund_attempt AS attempt
         JOIN refund_command AS command USING (merchant_id, refund_attempt_id)
         WHERE attempt.refund_attempt_id = ?`,
    )
    .get(refundAttemptId);
  if (row === undefined) throw new Error(`No refund ${refundAttemptId}`);
  return {
    refundAttemptId,
    state: String(row.state),
    ageMs: nowMs - Date.parse(String(row.requestedAt)),
  };
}

const settle = () => new Promise<void>((resolve) => setImmediate(resolve));

export async function createCafeTemplate(): Promise<CafeTemplate> {
  const directory = mkdtempSync(join(tmpdir(), "commerce-simulation-"));
  const databasePath = join(directory, "template.sqlite3");
  const simulation = new Simulation({
    seed: "template",
    startAtMs: Date.parse(NOW),
    settle,
  });
  const database = new DatabaseSync(":memory:");
  const cafe = openCafe(simulation, database);
  simulation.spawn("setup", async () => {
    const calls = cafe.calls("setup");
    await seedLocalCommerce(calls.backend.admin, calls.backend.buyer);
    await new StaffDesk(calls.backend.admin, "simulation").createTea();
    const linked = await admin(
      calls.backend,
      "PUT",
      "payment-accounts/komoju",
      {
        paymentProviderBindingId: BINDING,
        publishableKey: PUBLISHABLE_KEY,
        secretKey: SECRET_KEY,
        webhookSecret: WEBHOOK_SECRET,
        methods: METHODS,
        offlinePaymentDays: 3,
      },
    );
    const routed = await routeMethods(
      calls,
      "simulation",
      METHODS.map((method) => ({ method, paymentProviderBindingId: BINDING })),
    );
    if (linked.status !== 200 || routed.activated?.status !== 200)
      throw new Error(`Setup failed: ${JSON.stringify({ linked, routed })}`);
    await required(
      calls.backend.admin.createWebhookSubscription({
        merchantId,
        idempotencyKey: "simulation_subscribe_pantry",
        subscriptionId: "pantry",
        url: HOOK,
        topics: ["*"],
      }),
    );
  });
  await simulation.run({
    untilMs: Date.parse(NOW) + 60 * 60_000,
    maxSteps: 20_000,
  });
  database.exec(`VACUUM INTO '${databasePath}'`);
  database.close();
  return {
    directory,
    databasePath,
    memory: cafe.object.memory(),
    startAtMs: simulation.nowMs(),
  };
}

export function removeCafeTemplate(template: CafeTemplate): void {
  rmSync(template.directory, { recursive: true, force: true });
}

export async function withSimulatedCafe<Value>(
  template: CafeTemplate,
  options: Readonly<{ seed: string; keep: ReadonlySet<string> | undefined }>,
  rates: FaultRates,
  use: (cafe: SimulatedCafe) => Promise<Value>,
): Promise<Value> {
  const directory = mkdtempSync(join(template.directory, "run-"));
  const databasePath = join(directory, "cafe.sqlite3");
  copyFileSync(template.databasePath, databasePath);
  const database = new DatabaseSync(databasePath);
  database.exec("PRAGMA journal_mode = MEMORY; PRAGMA synchronous = OFF");
  try {
    return await use(
      openCafe(
        new Simulation({
          ...options,
          startAtMs: template.startAtMs,
          settle,
          faultRates: chooseFaults(
            new SeededRandom(`${options.seed}/faults`),
            rates,
          ),
        }),
        database,
        template.memory,
      ),
    );
  } finally {
    database.close();
    rmSync(directory, { recursive: true, force: true });
  }
}
