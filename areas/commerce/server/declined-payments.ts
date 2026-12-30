import type { CommerceAdminClient } from "@kiji-kinetics/commerce-client";
import type { Env } from "@kiji-kinetics/kernel/env";
import {
  eventWatchRuns,
  wakeWatches,
} from "@kiji-kinetics/operations/event-watch";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";

type DeclinedPayment = Readonly<{ paymentAttemptId: string; at: number }>;

const MINUTE_MS = 60_000;
const LONGEST_RUN_MS = 30 * MINUTE_MS;
const LATE_RESULT_MS = 10 * MINUTE_MS;

export async function readDeclinedPayments(
  client: Pick<CommerceAdminClient, "readFailedPayments">,
  merchantId: string,
  { from, to }: Readonly<{ from: number; to: number }>,
): Promise<Readonly<{
  payments: readonly DeclinedPayment[];
  truncated: boolean;
}> | null> {
  const failed = await client.readFailedPayments(merchantId, {
    start: new Date(from - LONGEST_RUN_MS).toISOString(),
    end: new Date(to).toISOString(),
  });
  if (!failed.ok) return null;
  return {
    payments: failed.value.steps
      .filter(({ state }) => state === "declined")
      .map(({ paymentAttemptId, at }) => ({
        paymentAttemptId,
        at: Date.parse(at),
      }))
      .filter(({ at }) => at >= from && at < to),
    truncated: failed.value.truncated,
  };
}

const PAYMENT_RESOLVED = "checkout.payment_resolved";

export async function wakeDeclinedPaymentWatches(
  input: Readonly<{
    env: Env;
    scope: OrganisationExecutionScope;
    client: Pick<CommerceAdminClient, "readFailedPayments">;
    merchantId: string;
    events: readonly Readonly<{ kind: string; occurredAt: string }>[];
    now: number;
  }>,
): Promise<void> {
  const { env, scope, now } = input;
  const resolved = input.events.flatMap(({ kind, occurredAt }) =>
    kind === PAYMENT_RESOLVED ? [Date.parse(occurredAt)] : [],
  );
  if (
    resolved.length === 0 ||
    !(await eventWatchRuns(scope, "payment.declined", now))
  )
    return;
  const declined = await readDeclinedPayments(input.client, input.merchantId, {
    from: Math.min(...resolved) - LATE_RESULT_MS,
    to: Math.max(now, ...resolved) + 1,
  });
  await wakeWatches(
    env,
    scope,
    (declined?.payments ?? []).map(({ paymentAttemptId, at }) => ({
      kind: "payment.declined",
      eventId: `declined:${paymentAttemptId}`,
      subjectId: paymentAttemptId,
      at,
    })),
    now,
  );
}
