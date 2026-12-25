// A release changes the rights of a shop with an SQL patch, as each D1 patch
// of a new default does. Nobody opens the Access page. The next scheduled run
// brings the change into the chats: a right that the patch takes away ends,
// and a right that it gives works, with no request to the owner. A run that
// finds the same rights publishes nothing, and rows of a release that this
// Worker does not know yet leave the shop as it is.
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

    // 1. A patch takes the reads of the pages away from the agents.
    await patchPageReads(organisationId, "disabled");
    await scheduledRun();
    const closed = await agent.ask(fixture, author, HOURS);
    expect(closed.found).not.toContain(HOURS.tool);
    expect(await publishedCopies(organisationId)).toBe(atStart + 1);

    // 2. The next patch gives them. The owner asks, and the agent answers with
    //    the hours: it asks nobody for a permission.
    await patchPageReads(organisationId, "enabled");
    await scheduledRun();
    const open = await agent.ask(fixture, author, HOURS);
    expect(open.found).toContain(HOURS.tool);
    expect(open.answer).toMatchObject({ days: expect.any(Array) });
    expect(await publishedCopies(organisationId)).toBe(atStart + 2);

    // 3. Nothing changed since, so a run publishes nothing. The patch of a
    //    later release adds a right that this Worker does not know: the run
    //    ends well, and the chats keep the rights that they have.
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

/** The part of a release patch that changes the mode of one capability. */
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

/** How many copies of the rights Pantry published for this shop. */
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
