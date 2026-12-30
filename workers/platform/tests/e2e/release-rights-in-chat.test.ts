import { env } from "cloudflare:workers";
import { expect, it } from "vitest";
import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";

import { runScheduledOnboardingReconciliation } from "../../src/onboarding-reconciliation-runner";
import { installMemoryFixture } from "./memory-support";
import { organisationDatabase } from "./organisation-database";
import { WEEK } from "./outside-app-support";
import {
  openReadShop,
  ReadAgent,
  type AskedRead,
} from "./read-journey-support";

const HOURS: AskedRead = {
  question: "What are the shop hours this week?",
  tool: "shop_hours_read",
  input: WEEK,
};

it(
  "brings the rights that a release patch writes into the chats at the next scheduled run, and publishes nothing when they are the same",
  { timeout: 180_000 },
  async (): Promise<void> => {
    const fixture = await installMemoryFixture();
    const { author, organisationId } = fixture;
    await openReadShop(author);
    const agent = new ReadAgent();
    agent.listen();
    const atStart = await publishedCopies(organisationId);

    await patchPageReads(organisationId, "disabled");
    await scheduledRun();
    const closed = await agent.ask(fixture, author, HOURS);
    expect(closed.found).not.toContain(HOURS.tool);
    expect(await publishedCopies(organisationId)).toBe(atStart + 1);

    await patchPageReads(organisationId, "enabled");
    await scheduledRun();
    const open = await agent.ask(fixture, author, HOURS);
    expect(open.found).toContain(HOURS.tool);
    expect(open.answer).toMatchObject({ days: expect.any(Array) });
    expect(await publishedCopies(organisationId)).toBe(atStart + 2);

    await scheduledRun();
    await organisationDatabase(organisationId)
      .prepare(
        `INSERT INTO organisation_capability_policy (
           organisation_id, capability_id, capability_version, mode,
           provenance_json, revision, changed_at
         ) SELECT organisation_id, 'later.release.read', 1, mode,
             provenance_json, 1, changed_at
           FROM organisation_capability_policy
          WHERE organisation_id = ? AND capability_id = ?`,
      )
      .bind(organisationId, CAPABILITY_KEYS.portalPagesRead)
      .run();
    await scheduledRun();
    expect(await publishedCopies(organisationId)).toBe(atStart + 2);
    const later = await agent.ask(fixture, author, HOURS);
    expect(later.answer).toEqual(open.answer);

    const written = await env.JOURNEY_ARTIFACTS.fetch(
      "http://artifacts/plan-200/release-rights-in-chat.json",
      {
        method: "PUT",
        body: JSON.stringify({
          status: "passed",
          question: HOURS.question,
          foundWithoutTheRight: closed.found,
          foundWithTheRight: open.found,
          answer: open.answer,
          publishedCopies: 2,
        }),
      },
    );
    expect(written.status).toBe(200);
  },
);

async function patchPageReads(
  organisationId: OrganisationId,
  mode: "enabled" | "disabled",
): Promise<void> {
  const patched = await organisationDatabase(organisationId)
    .prepare(
      `UPDATE organisation_capability_policy
          SET mode = ?, revision = revision + 1, changed_at = unixepoch() * 1000
        WHERE organisation_id = ? AND capability_id = ?`,
    )
    .bind(mode, organisationId, CAPABILITY_KEYS.portalPagesRead)
    .run();
  expect(patched.meta.changes).toBe(1);
}

function scheduledRun(): Promise<void> {
  return runScheduledOnboardingReconciliation(env, Date.now());
}

async function publishedCopies(
  organisationId: OrganisationId,
): Promise<number> {
  const row = await organisationDatabase(organisationId)
    .prepare(
      "SELECT count(*) AS copies FROM policy_snapshot WHERE organisation_id = ?",
    )
    .bind(organisationId)
    .first<{ copies: number }>();
  return row?.copies ?? 0;
}
