import type { SingleDatabase } from "@kiji-kinetics/kernel/database-handles";
import { describe, expect, it } from "vitest";

import {
  applyAgentOperation,
  readAgentOperations,
} from "@kiji-kinetics/agent/data/agent-operations";
import {
  installMerchantAgent,
  merchantAgentDefaultSkills,
  merchantAgentInstallationId,
} from "@kiji-kinetics/area-commerce/server/data/merchant-agent-preset";
import { merchantAgentAgentId } from "@kiji-kinetics/agent/data/merchant-agent-ids";
import { createAgentOperationsDatabase } from "./agent-operations-database";
import { requireOrganisationId } from "./test-ids";

const ORGANISATION = requireOrganisationId("organisation_boundary");
const OTHER_ORGANISATION = requireOrganisationId("organisation_boundary_other");
const OWNER = "user_fbe449f6-7995-538c-a3a8-81b0623a641e";
const NOW = 1_000;

describe("Urk release boundaries", () => {
  it("keeps an installed Urk to the access it was granted", async () => {
    const db = await installedDatabase();
    const snapshot = await readAgentOperations(db, ORGANISATION);
    const installation = snapshot.installations[0];
    expect(installation?.grantedCapabilities).toEqual([
      "commerce.entity_plane.context",
    ]);

    await applyAgentOperation(db, ORGANISATION, {
      kind: "publish_agent_definition_revision",
      agentDefinitionId: merchantAgentAgentId(ORGANISATION),
      expectedRevision: 1,
      instructions: "Also propose commerce actions.",
      requestedCapabilities: [
        "commerce.entity_plane.context",
        "commerce.action.propose",
      ],
      skillRefs: snapshot.definitions[0]?.currentRevision.skillRefs ?? [],
      operationId: "agent_urk_widened",
      actorUserId: OWNER,
      now: NOW,
    });
    const widened = await applyAgentOperation(db, ORGANISATION, {
      kind: "activate_agent_definition_revision",
      installationId: merchantAgentInstallationId(ORGANISATION),
      expectedDefinitionRevision: 1,
      definitionRevision: 2,
      skillRefs: snapshot.definitions[0]?.currentRevision.skillRefs ?? [],
      operationId: "activation_widened",
      actorUserId: OWNER,
      now: NOW,
    });
    expect(widened).toEqual({
      ok: false,
      error: { code: "agent_operation_invalid", field: "grantedCapabilities" },
    });
    expect(
      (await readAgentOperations(db, ORGANISATION)).installations[0]
        ?.definitionRevision,
    ).toBe(1);
  });
});

async function installedDatabase(): Promise<SingleDatabase> {
  const db = createAgentOperationsDatabase(ORGANISATION);
  db.prepare(
    `INSERT INTO organisation (organisation_id, name, plan, created_at, status)
     VALUES (?, 'Other', 'beta', 1, 'active')`,
  )
    .bind(OTHER_ORGANISATION)
    .run();
  const installed = await installMerchantAgent({
    db,
    organisationId: ORGANISATION,
    actorUserId: OWNER,
    policyRevision: 1,
    skills: merchantAgentDefaultSkills(),
    now: 100,
  });
  if (!installed.ok)
    throw new Error(`Urk install failed: ${installed.error.code}`);
  return db;
}
