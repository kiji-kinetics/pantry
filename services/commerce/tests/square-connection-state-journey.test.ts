import { isRecord } from "@kiji-kinetics/std";
import { expect, it } from "vitest";

import {
  FakeSquare,
  SQUARE_LOCATION,
  SQUARE_OAUTH,
  SQUARE_SCOPES,
} from "./fake-square.ts";
import {
  BASE_URL,
  NOW,
  SERVICE_TOKEN,
  merchantId,
  startBackend,
  writeEvidence,
  type Evidence,
} from "./journey-support.ts";

const DAY = 86_400_000;
const WITHOUT_PAYOUTS = SQUARE_SCOPES.filter(
  (scope) => scope !== "PAYOUTS_READ",
);

type Backend = Awaited<ReturnType<typeof startBackend>>;

it(
  "names a missing scope, a refused refresh and a removed application on the Square connection and its payouts read",
  { timeout: 60_000 },
  async () => {
    let clock = Date.parse(NOW);
    const square = new FakeSquare(() => clock);
    const backend = await startBackend({
      square: { fetch: square.fetch, oauth: SQUARE_OAUTH },
      now: () => new Date(clock).toISOString(),
    });
    const evidence: Evidence = { clock: NOW, merchantId };
    const payouts = async (): Promise<unknown> => {
      const day = (at: number) => new Date(at).toISOString().slice(0, 10);
      const answer = await call(
        backend,
        "GET",
        `reports/bank-payouts?start=${day(clock - 10 * DAY)}&end=${day(clock + DAY)}`,
      );
      expect(answer.status).toBe(200);
      return isRecord(answer.body) ? answer.body.sources : undefined;
    };
    const connection = async (): Promise<unknown> => {
      const answer = await call(backend, "GET", "square/connection");
      return isRecord(answer.body)
        ? { state: answer.body.state, scopes: answer.body.scopes }
        : answer.status;
    };
    try {
      square.scopes = WITHOUT_PAYOUTS;
      square.payouts = "no_scope";
      await connect(backend, "code-without-payouts");
      const link = await call(backend, "PUT", "payment-accounts/square", {
        paymentProviderBindingId: "payment_binding_square",
        locationId: SQUARE_LOCATION,
      });
      expect(link.status).toBe(200);
      const withoutScope = {
        connection: await connection(),
        sources: await payouts(),
      };
      expect(withoutScope).toEqual({
        connection: { state: "scope_missing", scopes: WITHOUT_PAYOUTS },
        sources: [{ provider: "square", state: "scope_missing" }],
      });
      evidence.withoutScope = withoutScope;

      square.scopes = SQUARE_SCOPES;
      square.payouts = "ok";
      await connect(backend, "code-with-payouts");
      const connected = {
        connection: await connection(),
        sources: await payouts(),
      };
      expect(connected).toEqual({
        connection: { state: "connected", scopes: SQUARE_SCOPES },
        sources: [{ provider: "square", state: "read" }],
      });
      evidence.connected = connected;

      square.refuseRefresh = true;
      clock += 29.5 * DAY;
      const lastDay = {
        sources: await payouts(),
        connection: await connection(),
      };
      clock += DAY;
      const payoutCalls = square.payoutCalls;
      const expired = {
        sources: await payouts(),
        connection: await connection(),
        payoutCallsToSquare: square.payoutCalls - payoutCalls,
      };
      expect({ lastDay, expired }).toEqual({
        lastDay: {
          sources: [{ provider: "square", state: "read" }],
          connection: { state: "refresh_failed", scopes: SQUARE_SCOPES },
        },
        expired: {
          sources: [{ provider: "square", state: "refresh_failed" }],
          connection: { state: "refresh_failed", scopes: SQUARE_SCOPES },
          payoutCallsToSquare: 0,
        },
      });
      evidence.refusedRefresh = { lastDay, expired };

      square.refuseRefresh = false;
      await connect(backend, "code-after-refresh");
      square.payouts = "revoked";
      const removed = await payouts();
      const callsAfterRemoval = square.payoutCalls;
      const removedAgain = await payouts();
      const locations = await call(backend, "GET", "square/locations");
      const afterRemoval = {
        removed,
        removedAgain,
        connection: await connection(),
        payoutCallsToSquare: square.payoutCalls - callsAfterRemoval,
        locations: locations.status,
      };
      expect(afterRemoval).toEqual({
        removed: [{ provider: "square", state: "revoked" }],
        removedAgain: [{ provider: "square", state: "revoked" }],
        connection: { state: "revoked", scopes: SQUARE_SCOPES },
        payoutCallsToSquare: 0,
        locations: 409,
      });
      evidence.applicationRemoved = afterRemoval;

      writeEvidence(
        "SQUARE_CONNECTION_STATE_ARTIFACT_DIR",
        "square-connection-state",
        evidence,
      );
    } finally {
      backend.close();
    }
  },
);

async function connect(backend: Backend, code: string): Promise<void> {
  const answer = await call(backend, "PUT", "square/connection", {
    environment: "production",
    grant: {
      kind: "authorization_code",
      code,
      redirectUri: "https://pantry.example/callback",
    },
  });
  if (answer.status !== 200)
    throw new Error(`The connection answered ${String(answer.status)}`);
}

async function call(
  backend: Backend,
  method: "GET" | "PUT",
  path: string,
  body?: unknown,
): Promise<Readonly<{ status: number; body: unknown }>> {
  const response = await backend.fetch(
    `${BASE_URL}/v1/admin/merchants/${merchantId}/${path}`,
    {
      method,
      headers: {
        authorization: `Bearer ${SERVICE_TOKEN}`,
        ...(body === undefined ? {} : { "content-type": "application/json" }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    },
  );
  return { status: response.status, body: await response.json() };
}
