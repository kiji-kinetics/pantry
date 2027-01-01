import { exports } from "cloudflare:workers";
import { expect, it, type TestContext } from "vitest";
import { isRecord } from "@kiji-kinetics/std";

import type { IssuedControlSession } from "@kiji-kinetics/tenancy/data/control-plane";
import { commerceHeaders } from "./commerce-support";
import { network } from "./network";
import { fixtureDatabase } from "./organisation-database";
import { operateSignedIn } from "./passkey-support";
import {
  ORGANISATION_ID,
  ROOT_TS,
  installSlackActorFixture,
  replyingModel,
  signedSlackRequest,
  slackEnvelope,
  slackSimulator,
} from "./slack-journey-support";

declare module "vitest" {
  interface TaskMeta {
    organisationArchiveAccess?: Record<string, unknown>;
  }
}

it(
  "stops Slack work after an archive and keeps the owner's read and restore",
  archiveJourney,
  60_000,
);

async function archiveJourney(context: TestContext): Promise<void> {
  const { ownerSession } = await installSlackActorFixture();
  const model = replyingModel();
  const slack = slackSimulator();
  network.use(model.handler, slack.handler);

  const before = await mention("EvArchive_BEFORE", ROOT_TS);
  expect(before).toEqual({ status: 200, durableMode: "case_accepted" });
  await expect.poll(slack.visibleMessageCount, { timeout: 15_000 }).toBe(1);
  expect(model.requests).toBe(1);

  const archived = await operateSignedIn(
    ORGANISATION_ID,
    { session: ownerSession },
    "organisation.archive",
    {},
  );
  expect(archived.status, JSON.stringify(archived.body)).toBe(200);

  const during = await mention("EvArchive_DURING", "1787500300.000001");
  expect(during.status).toBe(200);
  expect(during.durableMode).not.toBe("case_accepted");
  const archivedRead = await readOrganisation(ownerSession);
  expect(archivedRead.status).toBe(200);
  expect(archivedRead.text).toContain('"archived"');

  const restored = await operateSignedIn(
    ORGANISATION_ID,
    { session: ownerSession },
    "organisation.restore",
    {},
  );
  expect(restored.status, JSON.stringify(restored.body)).toBe(200);
  const restoredRead = await readOrganisation(ownerSession);
  expect(restoredRead.status).toBe(200);
  const lifecycle = await fixtureDatabase()
    .prepare(
      "SELECT lifecycle FROM organisation_onboarding WHERE organisation_id = ?",
    )
    .bind(ORGANISATION_ID)
    .first<string>("lifecycle");
  expect(lifecycle).not.toBe("archived");

  expect(model.requests).toBe(1);
  expect(slack.visibleMessageCount()).toBe(1);
  context.task.meta.organisationArchiveAccess = {
    mentionBefore: before,
    archive: archived.status,
    mentionDuringArchive: during,
    ownerReadDuringArchive: archivedRead.status,
    restore: restored.status,
    ownerReadAfterRestore: restoredRead.status,
    lifecycleAfterRestore: lifecycle,
    modelRequests: model.requests,
    slackAnswers: slack.visibleMessageCount(),
  };
}

async function mention(
  eventId: string,
  ts: string,
): Promise<{ readonly status: number; readonly durableMode: string | null }> {
  const response = await exports.default.fetch(
    await signedSlackRequest(
      slackEnvelope({
        eventType: "app_mention",
        eventId,
        messageTs: ts,
        threadTs: ts,
        text: "<@U0PANTRY> what sold today?",
      }),
    ),
  );
  const body: unknown = await response.json();
  return {
    status: response.status,
    durableMode:
      isRecord(body) && typeof body.durableMode === "string"
        ? body.durableMode
        : null,
  };
}

async function readOrganisation(
  owner: IssuedControlSession,
): Promise<{ readonly status: number; readonly text: string }> {
  const response = await exports.default.fetch(
    `https://localhost/v1/control/organisations/${ORGANISATION_ID}`,
    { headers: commerceHeaders(owner) },
  );
  return { status: response.status, text: await response.text() };
}
