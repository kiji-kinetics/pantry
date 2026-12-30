import { env } from "cloudflare:workers";
import { runInDurableObject } from "cloudflare:test";
import { expect, it, type TestContext } from "vitest";

import { inspectOrganisationCutoverQuiescence } from "@kiji-kinetics/tenancy/actors/organisation-cutover-quiescence";
import { ensureCreatedOrganisationActor } from "@kiji-kinetics/agent/control/organisation-runtime";
import { CUE_DELIVERY_LEASE_MS } from "@kiji-kinetics/surface-webhooks/server/gateway/cue-delivery";
import { fixtureDatabase } from "./organisation-database";
import {
  ORGANISATION_ID,
  installSlackActorFixture,
} from "./slack-journey-support";
import { runArmedAlarm } from "./durable-object-alarm-support";

it(
  "ends a Cue claim that nothing completes and frees the Organisation's cutover",
  abandonedCueClaimJourney,
  60_000,
);

const ELAPSED_MS = 60 * 60_000;

async function abandonedCueClaimJourney(test: TestContext): Promise<void> {
  await installSlackActorFixture();
  await ensureCreatedOrganisationActor({
    env,
    organisationId: ORGANISATION_ID,
    now: Date.now(),
  });
  const registry = await fixtureDatabase()
    .prepare(
      "SELECT physical_object_name AS name FROM durable_object_registry WHERE organisation_id = ? AND object_kind = 'organisation' AND lifecycle_status = 'active'",
    )
    .bind(ORGANISATION_ID)
    .first<{ name: string }>();
  if (registry === null) throw new Error("Organisation Actor missing");
  const organisation = env.ORGANISATION.getByName(registry.name);
  const cue = {
    organisationId: ORGANISATION_ID,
    subscriptionId: "commerce-inventory-low-stock",
    source: "commerce",
    nativeId: "commerce:low_stock:movement_1001",
    debounceMs: 0,
    maxPerHour: 20,
    leaseDurationMs: CUE_DELIVERY_LEASE_MS,
  } as const;

  const claimed = await organisation.claimCueDelivery({
    ...cue,
    now: Date.now(),
  });
  expect(claimed).toMatchObject({ ok: true, value: { kind: "claimed" } });
  await runInDurableObject(organisation, ageCueClaims);
  expect(await runInDurableObject(organisation, readCueState)).toMatchObject({
    claimedCues: 1,
    cues: [{ state: "claimed", outcome: null }],
  });

  await runArmedAlarm(organisation);
  const after = await runInDurableObject(organisation, readCueState);
  expect(after).toEqual({
    claimedCues: 0,
    cues: [{ state: "delivered", outcome: "failed" }],
  });

  const replayed = await organisation.claimCueDelivery({
    ...cue,
    now: Date.now(),
  });
  expect(replayed).toMatchObject({ ok: true, value: { kind: "duplicate" } });
  Object.assign(test.task.meta, {
    cueClaimSweep: { claimed, after, replayed },
  });
}

function ageCueClaims(_actor: unknown, state: DurableObjectState): void {
  state.storage.sql.exec(
    `UPDATE cue_delivery
     SET claimed_at = claimed_at - ?, lease_expires_at = lease_expires_at - ?
     WHERE state = 'claimed'`,
    ELAPSED_MS,
    ELAPSED_MS,
  );
}

async function readCueState(
  _actor: unknown,
  state: DurableObjectState,
): Promise<{
  claimedCues: number;
  cues: { state: unknown; outcome: unknown }[];
}> {
  const inspection = inspectOrganisationCutoverQuiescence({
    sql: state.storage.sql,
    organisationId: ORGANISATION_ID,
    inspectedAt: Date.now(),
    alarmAt: null,
  });
  if (!inspection.ok) throw new Error(inspection.error.code);
  let claimedCues = 0;
  for (const blocker of inspection.value.blockers)
    if (blocker.kind === "claimed_cues") claimedCues += blocker.count;
  const cues = state.storage.sql
    .exec<{ state: string; outcome: string | null }>(
      "SELECT state, outcome FROM cue_delivery ORDER BY claimed_at",
    )
    .toArray()
    .map((row) => ({ state: row.state, outcome: row.outcome }));
  return { claimedCues, cues };
}
