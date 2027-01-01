import { env } from "cloudflare:workers";
import { fixtureDatabase } from "./organisation-database";
import { expect, it, vi, type TestContext } from "vitest";
import {
  planAccessChanges,
  settleAccessChanges,
  type AccessChange,
} from "@kiji-kinetics/authority/access-control/access-changes";
import { readAccessGrant } from "@kiji-kinetics/authority/data/access-grants";
import {
  readControlMutationReplay,
  type ControlMutation,
} from "@kiji-kinetics/tenancy/data/control-mutation";
import { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import { parseUserId, type UserId } from "@kiji-kinetics/control-api/ids";
import {
  completeRetainedPlacement,
  interceptPlacementSession,
  type PlacementRace,
} from "./placement-race-support";
import {
  installDiscoveryActorFixture,
  ORGANISATION_ID,
  OTHER_ORGANISATION_ID,
} from "./slack-journey-support";

it(
  "settles grants atomically across cleanup failure, freeze and relocation",
  grantPlacementJourney,
  90_000,
);

async function grantPlacementJourney({ task }: TestContext) {
  await installDiscoveryActorFixture();
  const operator = await operatorId();
  const source = await currentScope();
  const supplier = await readAccessGrant({
    db: fixtureDatabase(),
    organisationId: ORGANISATION_ID,
    grantId: "grant_e2e_supplier_file",
  });
  if (!supplier.ok) throw new Error(supplier.error.code);
  const otherBefore = await organisationEvidence(OTHER_ORGANISATION_ID);
  const initialRevision = await revision();
  const allow: AccessChange = {
    kind: "grant",
    subject: supplier.value.subject,
    target: supplier.value.target,
  };
  const revokeSupplier: AccessChange = {
    kind: "revoke",
    grantId: supplier.value.grantId,
  };

  const first = await planned(source, [revokeSupplier]);
  const beforeCleanup = await organisationEvidence(ORGANISATION_ID);
  await fixtureDatabase()
    .prepare(
      `CREATE TRIGGER grant_cleanup_failure BEFORE UPDATE ON context_projection
    WHEN NEW.superseded_reason = 'grant_revoked'
    BEGIN SELECT RAISE(ABORT, 'grant_cleanup_failure'); END`,
    )
    .run();
  const failed = settlement(operator, "revoke_supplier");
  try {
    expect(
      await settleAccessChanges({
        scope: source,
        plan: first,
        mutation: failed,
      }),
    ).toEqual({ ok: false, error: "access_write_failed" });
  } finally {
    await fixtureDatabase().prepare("DROP TRIGGER grant_cleanup_failure").run();
  }
  expect(await organisationEvidence(ORGANISATION_ID)).toEqual(beforeCleanup);
  expect(await receiptReplay(failed)).toEqual({ kind: "absent" });

  expect(
    await settleAccessChanges({ scope: source, plan: first, mutation: failed }),
  ).toEqual({ ok: true, value: [] });
  expect(await revision()).toBe(initialRevision + 1);
  expect(await grantSyncCount(supplier.value.grantId)).toBe(0);
  expect(
    await fixtureDatabase()
      .prepare(
        "SELECT count(*) AS count FROM file_grant_admission WHERE organisation_id = ? AND grant_id = ?",
      )
      .bind(ORGANISATION_ID, supplier.value.grantId)
      .first(),
  ).toEqual({ count: 0 });
  expect(
    await fixtureDatabase()
      .prepare(
        "SELECT lifecycle, superseded_reason FROM context_projection WHERE organisation_id = ? AND source_kind = 'file_segment'",
      )
      .bind(ORGANISATION_ID)
      .first(),
  ).toEqual({ lifecycle: "superseded", superseded_reason: "grant_revoked" });
  expect(await receiptReplay(failed)).toMatchObject({
    kind: "replay",
    receipt: { responseBody: { revoked: [supplier.value.grantId] } },
  });
  const afterRevoke = await organisationEvidence(ORGANISATION_ID);
  expect(
    await settleAccessChanges({
      scope: source,
      plan: first,
      mutation: settlement(operator, "stale_revoke"),
    }),
  ).toEqual({ ok: false, error: "access_conflict" });
  expect(await organisationEvidence(ORGANISATION_ID)).toEqual(afterRevoke);

  const creation = settlement(operator, "create");
  const created = await settleAccessChanges({
    scope: source,
    plan: await planned(source, [allow]),
    mutation: creation,
  });
  const grantId = created.ok ? created.value[0]?.grantId : undefined;
  if (grantId === undefined) throw new Error(JSON.stringify(created));
  expect(await revision()).toBe(initialRevision + 2);
  expect(await grantSyncCount(grantId)).toBe(1);
  expect(await receiptReplay(creation)).toMatchObject({
    kind: "replay",
    receipt: { responseStatus: 200, responseBody: { grants: [{ grantId }] } },
  });
  const afterCreate = await organisationEvidence(ORGANISATION_ID);

  const revokeCreated: AccessChange = { kind: "revoke", grantId };
  const relocationId = await freezeDuring(source, [revokeCreated], operator);
  expect(await organisationEvidence(ORGANISATION_ID)).toEqual(afterCreate);
  await completeRetainedPlacement(relocationId);
  expect(
    await settleAccessChanges({
      scope: source,
      plan: await planned(source, [revokeCreated]),
      mutation: settlement(operator, "retired_revoke"),
    }),
  ).toMatchObject({ ok: false });
  const target = await currentScope();
  const secondRelocationId = await freezeDuring(
    target,
    [revokeCreated, allow],
    operator,
  );
  expect(await organisationEvidence(ORGANISATION_ID)).toEqual(afterCreate);
  await completeRetainedPlacement(secondRelocationId);
  const live = await currentScope();
  expect(
    await settleAccessChanges({
      scope: live,
      plan: await planned(live, [revokeCreated]),
      mutation: settlement(operator, "target_revoke"),
    }),
  ).toEqual({ ok: true, value: [] });
  expect(await revision()).toBe(initialRevision + 3);
  expect(await grantSyncCount(grantId)).toBe(0);
  expect(await organisationEvidence(OTHER_ORGANISATION_ID)).toEqual(
    otherBefore,
  );
  Object.assign(task.meta, {
    grantPlacementEvidence: {
      create:
        "grant, file sync, revision, receipt and audit committed together",
      replay:
        "committed create and revoke have a receipt; a stale plan has no effects",
      cleanupFailure:
        "projection failure rolls back revocation, cleanup, revision, receipt and audit",
      freeze: "changes rejected after the plan was read; no dependent writes",
      recovery:
        "retired scope rejected; fresh scope completed revocation after two relocations",
      isolation: "other organisation unchanged",
      final: await organisationEvidence(ORGANISATION_ID),
    },
  });
}

async function planned(
  scope: OrganisationExecutionScope,
  changes: readonly AccessChange[],
) {
  const plan = await planAccessChanges({ scope, changes });
  if (!plan.ok) throw new Error(plan.error);
  return plan.value;
}

async function freezeDuring(
  scope: OrganisationExecutionScope,
  changes: readonly AccessChange[],
  operator: UserId,
) {
  const plan = await planned(scope, changes);
  const race: PlacementRace = {
    organisationId: ORGANISATION_ID,
    phase: { kind: "waiting" },
  };
  const withSession = fixtureDatabase().withSession.bind(fixtureDatabase());
  const intercepted = vi
    .spyOn(fixtureDatabase(), "withSession")
    .mockImplementation(
      interceptPlacementSession.bind(null, race, withSession),
    );
  try {
    expect(
      await settleAccessChanges({
        scope,
        plan,
        mutation: settlement(operator, `frozen_${scope.fenceToken}`),
      }),
    ).toEqual({ ok: false, error: "access_conflict" });
  } finally {
    intercepted.mockRestore();
    await env.DB.prepare(
      "DROP TRIGGER IF EXISTS lifecycle_interrupt_publication",
    ).run();
  }
  if (race.phase.kind !== "frozen")
    throw new Error("The change never reached its commit race");
  return race.phase.relocationId;
}

function settlement(
  userId: UserId,
  name: string,
): ControlMutation<"unversioned"> {
  return {
    scope: {
      userId,
      organisationScope: ORGANISATION_ID,
      route: "operation:access.change",
      operation: "access.change",
    },
    boundary: {
      kind: "unversioned",
      idempotencyKey: `p55_grant_${name}`,
      requestHash: `p55_grant_${name}`,
    },
    identity: {
      receiptId: `receipt_p55_grant_${name}`,
      auditEventId: `audit_p55_grant_${name}`,
      correlationId: "p55_grant",
      causationId: "p55_grant",
      portalSubjectHash: "p55_grant",
      createdAt: Date.now(),
    },
  };
}
async function currentScope() {
  const resolved = await OrganisationExecutionScope.resolve(
    env,
    ORGANISATION_ID,
  );
  if (!resolved.ok) throw new Error(resolved.error.code);
  return resolved.value;
}
async function operatorId() {
  const parsed = parseUserId("user_ddea8ec2-b424-5505-a2f4-8f66b89b13ab");
  if (!parsed.ok) throw new Error(parsed.error.code);
  await env.DB.prepare(
    `INSERT OR IGNORE INTO app_user (user_id, issuer, subject, email, display_name, email_verified, created_at, last_authenticated_at)
    VALUES (?, 'https://e2e.example', 'p55-grants', 'grants@example.test', 'Grant operator', 1, ?, ?)`,
  )
    .bind(parsed.value, Date.now(), Date.now())
    .run();
  return parsed.value;
}
async function revision() {
  const row = await fixtureDatabase()
    .prepare(
      "SELECT projection_revision FROM organisation_onboarding WHERE organisation_id = ?",
    )
    .bind(ORGANISATION_ID)
    .first<{ projection_revision: number }>();
  if (!row) throw new Error("Missing onboarding state");
  return row.projection_revision;
}
async function grantSyncCount(grantId: string) {
  return (
    await fixtureDatabase()
      .prepare(
        "SELECT count(*) AS count FROM file_grant_sync WHERE organisation_id = ? AND grant_id = ?",
      )
      .bind(ORGANISATION_ID, grantId)
      .first<{ count: number }>()
  )?.count;
}
function receiptReplay({ scope, boundary }: ControlMutation<"unversioned">) {
  return readControlMutationReplay({ db: fixtureDatabase(), scope, boundary });
}
async function organisationEvidence(organisationId: typeof ORGANISATION_ID) {
  const [grants, onboarding, receipts, audits, admissions, sync, projections] =
    await fixtureDatabase().batch([
      fixtureDatabase()
        .prepare(
          "SELECT grant_id, lifecycle, revision, provenance_json FROM access_grant WHERE organisation_id = ? ORDER BY grant_id",
        )
        .bind(organisationId),
      fixtureDatabase()
        .prepare(
          "SELECT configuration_version, projection_revision FROM organisation_onboarding WHERE organisation_id = ?",
        )
        .bind(organisationId),
      fixtureDatabase()
        .prepare(
          "SELECT receipt_id FROM control_mutation_receipt WHERE organisation_scope = ? ORDER BY receipt_id",
        )
        .bind(organisationId),
      fixtureDatabase()
        .prepare(
          "SELECT audit_event_id FROM onboarding_audit_event WHERE organisation_id = ? ORDER BY audit_event_id",
        )
        .bind(organisationId),
      fixtureDatabase()
        .prepare(
          "SELECT grant_id, provider_file_id FROM file_grant_admission WHERE organisation_id = ? ORDER BY grant_id, provider_file_id",
        )
        .bind(organisationId),
      fixtureDatabase()
        .prepare(
          "SELECT grant_id, state FROM file_grant_sync WHERE organisation_id = ? ORDER BY grant_id",
        )
        .bind(organisationId),
      fixtureDatabase()
        .prepare(
          "SELECT source_key, lifecycle, superseded_reason FROM context_projection WHERE organisation_id = ? ORDER BY source_key",
        )
        .bind(organisationId),
    ]);
  return {
    grants: statementRows(grants),
    onboarding: statementRows(onboarding),
    receipts: statementRows(receipts),
    audits: statementRows(audits),
    admissions: statementRows(admissions),
    sync: statementRows(sync),
    projections: statementRows(projections),
  };
}
function statementRows(result: D1Result | undefined) {
  if (!result) throw new Error("Missing evidence query result");
  return result.results;
}
