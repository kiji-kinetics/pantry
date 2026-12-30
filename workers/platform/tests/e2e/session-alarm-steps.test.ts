import { env, exports } from "cloudflare:workers";
import { runInDurableObject } from "cloudflare:test";
import { http } from "msw";
import { expect, it, type TestContext } from "vitest";

import { SessionTurnRecovery } from "@kiji-kinetics/agent/actors/session/session-turn-recovery";
import { network } from "./network";
import { fixtureDatabase } from "./organisation-database";
import {
  ORGANISATION_ID,
  ROOT_TS,
  installSlackActorFixture,
  openRouterText,
  signedSlackRequest,
  slackEnvelope,
  slackSimulator,
} from "./slack-journey-support";
import {
  readAlarm,
  readDamagedSurfaceEffects,
  seedDamagedSurfaceEffects,
} from "./case-execution-support";
import { runArmedAlarm } from "./durable-object-alarm-support";

it(
  "runs the Session's later alarm work when an earlier alarm step fails",
  failingAlarmStepJourney,
  60_000,
);

const DAMAGED_EFFECTS = 3;

async function failingAlarmStepJourney(test: TestContext): Promise<void> {
  await installSlackActorFixture();
  const slack = slackSimulator();
  network.use(
    http.post("https://openrouter.ai/api/v1/chat/completions", () =>
      openRouterText("Tomorrow's order holds 120 croissants.", "answer"),
    ),
    slack.handler,
  );
  const asked = await exports.default.fetch(
    await signedSlackRequest(
      slackEnvelope({
        eventType: "app_mention",
        eventId: "EvR15AlarmSteps",
        messageTs: ROOT_TS,
        threadTs: ROOT_TS,
        text: "<@U0PANTRY> check tomorrow's croissant order",
      }),
    ),
  );
  expect(asked.status).toBe(200);
  await expect
    .poll(() => slack.visibleMessageCount(), { timeout: 30_000 })
    .toBeGreaterThan(0);
  const registry = await fixtureDatabase()
    .prepare(
      "SELECT physical_object_name AS name FROM durable_object_registry WHERE organisation_id = ? AND object_kind = 'session' AND lifecycle_status = 'active'",
    )
    .bind(ORGANISATION_ID)
    .first<{ name: string }>();
  if (registry === null) throw new Error("Session Actor missing");
  const session = env.SESSION.getByName(registry.name);

  await runInDurableObject(
    session,
    seedDamagedSurfaceEffects(ORGANISATION_ID, DAMAGED_EFFECTS),
  );
  test.onTestFinished(failCheckpointCompletion());

  const ranAt = Date.now();
  await runArmedAlarm(session);
  expect(await runInDurableObject(session, readDamagedSurfaceEffects)).toEqual({
    candidates: 0,
    quarantined: DAMAGED_EFFECTS,
  });
  const alarmAt = await runInDurableObject(session, readAlarm);
  expect(alarmAt).not.toBeNull();
  expect(alarmAt ?? 0).toBeGreaterThanOrEqual(ranAt + 10_000);
  Object.assign(test.task.meta, {
    sessionAlarmSteps: {
      damaged: DAMAGED_EFFECTS,
      retryInMs: (alarmAt ?? 0) - ranAt,
    },
  });
}

function failCheckpointCompletion(): () => void {
  const prototype = SessionTurnRecovery.prototype as unknown as Record<
    string,
    unknown
  >;
  const original = prototype.resumeAcceptedCheckpointFinalization;
  if (typeof original !== "function")
    throw new Error("Missing checkpoint completion");
  Object.defineProperty(prototype, "resumeAcceptedCheckpointFinalization", {
    value: function failingCompletion(): Promise<void> {
      return Promise.reject(new Error("checkpoint completion unavailable"));
    },
    configurable: true,
    writable: true,
  });
  return () =>
    Object.defineProperty(prototype, "resumeAcceptedCheckpointFinalization", {
      value: original,
      configurable: true,
      writable: true,
    });
}
