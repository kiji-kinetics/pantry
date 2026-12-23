import type { CommerceAdminClient } from "@kiji-kinetics/commerce-client";
import type { Env } from "@kiji-kinetics/kernel/env";
import {
  eventWatchRuns,
  wakeWatches,
} from "@kiji-kinetics/operations/event-watch";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";

type DeclinedPayment = Readonly<{ paymentAttemptId: string; at: number }>;

const MINUTE_MS = 60_000;
/**
 * The engine lists a declined retry in the run of the first decline, and a run
 * is in a window when it starts there. All tries of a run are in one buyer
 * session of 30 minutes, so the read starts that much earlier.
 */
const LONGEST_RUN_MS = 30 * MINUTE_MS;
/** A provider can tell the shop about a declined payment this much later. */
const LATE_RESULT_MS = 10 * MINUTE_MS;

/** The payments that a provider declined at or after `from` and before `to`. */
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

/** The feed event of a payment that a provider captured or declined. */
const PAYMENT_RESOLVED = "checkout.payment_resolved";

/**
 * Tells the event watches about the declined payments of one drain of the
 * shop's feed. The feed says that a payment has its result, and the engine
 * says which one: a watch counts each payment one time, so the window can be
 * wide. With no such event it reads nothing, and with no watch it asks the
 * engine nothing.
 */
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
