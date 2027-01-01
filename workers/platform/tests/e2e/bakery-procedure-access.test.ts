import {
  createCurrentObservedSourceFlowLabel,
  integrationResourceScopeForGrant,
} from "@kiji-kinetics/authority/policy/information-flow/index";
import { env } from "cloudflare:workers";
import { expect, it, type TestContext } from "vitest";
import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import type { AccessGrant } from "@kiji-kinetics/authority/authorization/access-grants/types";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import { parseCommerceGraphQuery } from "@kiji-kinetics/commerce-client";
import {
  commerceClient,
  commerceWorkspace,
  connectCommerceFixture,
} from "./commerce-support";
import {
  changeAccess,
  createGrant,
  enableCapability,
} from "./access-route-support";
import { activateOrganisation } from "./organisation-fixture";
import { requireOrganisationExecutionScope } from "../organisation-execution-fixture";
import { opaqueSubjectReference } from "@kiji-kinetics/authority/access-control/references";
import { listAccessGrants } from "@kiji-kinetics/authority/data/access-grants";
import {
  readActiveOrganisationMembershipRevision,
  readActiveOrganisationMembership,
  type IssuedControlSession,
} from "@kiji-kinetics/tenancy/data/control-plane";
import { buildControlAuthority } from "@kiji-kinetics/authority/request-authority/index";
import { readNamedCommerceQuery } from "@kiji-kinetics/area-commerce/server/entity-plane/context-read";
import { CommerceGraphReader } from "@kiji-kinetics/area-commerce/server/entity-plane/graph-reader";
import { CommerceEngineSource } from "@kiji-kinetics/area-commerce/server/entity-plane/commerce-source";
import { createCommerceEntityPlaneClient } from "@kiji-kinetics/area-commerce-contract/server/client";
import { resolveOrganisationCommerceSystemAuthority } from "@kiji-kinetics/connections/data/organisation-commerce-system";
import { createFinancierSample } from "@kiji-kinetics/area-kitchen/server/bakery/sample";

it(
  "grants a custom procedure source through Access, keeps one grant on a second press, and refuses reads after revocation",
  procedureAccessJourney,
  60000,
);

async function procedureAccessJourney({ task }: TestContext): Promise<void> {
  const owner = await commerceClient("procedure-source-owner");
  const organisationId = await commerceWorkspace(
    owner,
    "Procedure source access",
  );
  await activateOrganisation(organisationId);
  const merchantId = "merchant_bakery_c3_cursor_source";
  await connectCommerceFixture(
    organisationId,
    owner.identity.userId,
    merchantId,
  );
  const scope = await requireOrganisationExecutionScope(env, organisationId);
  const commerce = await resolveOrganisationCommerceSystemAuthority({
    db: scope.database,
    organisationId,
  });
  if (!commerce.ok || commerce.value.commerceSystem.kind !== "builtin_commerce")
    throw new Error("Missing commerce binding");
  const client = createCommerceEntityPlaneClient(env, undefined, {
    kind: "organisation",
    organisationId: String(organisationId),
  });
  if (client === null) throw new Error("Missing source client");
  const created = await createFinancierSample({
    client,
    organisationId,
    merchantId,
    principalId: owner.identity.userId,
    expiresAt: new Date(Date.now() + 60000).toISOString(),
  });
  expect(created.ok).toBe(true);
  const membership = await readActiveOrganisationMembership(
    scope.database,
    organisationId,
    owner.identity.userId,
  );
  const membershipRevision = await readActiveOrganisationMembershipRevision({
    db: scope.database,
    organisationId,
  });
  if (membership === null || membershipRevision === null)
    throw new Error("Missing membership");
  const authority = buildControlAuthority({
    organisationId,
    userId: owner.identity.userId,
    requesterPersonId: membership.personId,
    membershipRevision,
    role: "owner",
  }).requestAuthority;
  const query = parseCommerceGraphQuery({
    kind: "entity_by_ref",
    reference: {
      origin: "custom",
      typeId: "bakery_procedure",
      entityId: "financier-finishing-cooling-sample",
    },
    traversal: { maxDepth: 0, resultLimit: 1 },
    filter: null,
  });
  const reader = new CommerceGraphReader({
    organisationId,
    merchantId,
    commerce: new CommerceEngineSource({
      organisationId,
      merchantId,
      integrationAccountId: commerce.value.integrationAccountId,
      client,
    }),
  });
  const source = {
    organisationId,
    merchantId,
    requestAuthority: authority,
    causationId: "procedure-access-journey",
    query,
    allowedSensitivity: "internal" as const,
    reader,
  };
  expect(await readSource(scope, source)).toMatchObject({
    ok: false,
    error: { code: "commerce_context_authority_denied" },
  });
  await grantProcedureRead(organisationId, owner.session, "owner");
  await grantProcedureRead(organisationId, owner.session, "owner");
  const read = await readSource(scope, source);
  expect(read.ok).toBe(true);
  const grants = await listAccessGrants({ db: scope.database, organisationId });
  if (!grants.ok) throw new Error(grants.error.code);
  const selected = grants.value.filter(isProcedureGrant);
  expect(selected).toHaveLength(1);
  const grant = selected[0];
  if (grant === undefined) throw new Error("Missing granted source");
  await verifyEmptyRoleAudience(
    scope,
    owner.session,
    commerce.value.integrationAccountId,
    grant,
  );
  await changeAccess(organisationId, owner.session, [
    { kind: "revoke", grantId: grant.grantId },
  ]);
  expect(await readSource(scope, source)).toMatchObject({
    ok: false,
    error: { code: "commerce_context_authority_denied" },
  });
  Object.assign(task.meta, {
    procedureAccess: {
      organisationId,
      merchantId,
      grantId: grant.grantId,
      before: "denied",
      after: "read accepted",
      again: "one grant",
      revoked: "read denied",
    },
  });
}

async function readSource(
  scope: OrganisationExecutionScope,
  source: Omit<Parameters<typeof readNamedCommerceQuery>[0], "grants" | "now">,
) {
  const grants = await listAccessGrants({
    db: scope.database,
    organisationId: scope.organisationId,
  });
  if (!grants.ok) throw new Error(grants.error.code);
  return readNamedCommerceQuery({
    ...source,
    grants: grants.value,
    now: new Date().toISOString(),
  });
}

function isProcedureGrant(grant: AccessGrant): boolean {
  return (
    grant.target.kind === "commerce_read" &&
    grant.target.scope.kind === "entity_type" &&
    grant.target.scope.entityTypeId.origin === "custom" &&
    grant.target.scope.entityTypeId.typeId === "bakery_procedure"
  );
}

async function verifyEmptyRoleAudience(
  scope: OrganisationExecutionScope,
  session: IssuedControlSession,
  integrationAccountId: string,
  grant: AccessGrant,
): Promise<void> {
  await enableCapability(
    scope.organisationId,
    session,
    CAPABILITY_KEYS.commerceEntityRead,
  );
  await grantProcedureRead(scope.organisationId, session, "viewer");
  const resourceScope = integrationResourceScopeForGrant(grant);
  if (resourceScope === null) throw new Error("Missing source scope");
  const label = await createCurrentObservedSourceFlowLabel(scope.database, {
    kind: "integration_resource",
    organisationId: scope.organisationId,
    integrationAccountId,
    resourceScope,
  });
  expect(label.ok).toBe(true);
  if (!label.ok) throw new Error(label.error.code);
  expect(label.value.policies[0]?.readers).toEqual(
    expect.arrayContaining([
      { kind: "organisation_role", role: "owner" },
      { kind: "organisation_role", role: "viewer" },
    ]),
  );
}

async function grantProcedureRead(
  organisationId: OrganisationExecutionScope["organisationId"],
  session: IssuedControlSession,
  role: "owner" | "viewer",
): Promise<void> {
  await createGrant(organisationId, session, {
    subjectRef: {
      subjectRefId: await opaqueSubjectReference(organisationId, {
        kind: "organisation_role",
        firstId: role,
        secondId: null,
        revision: 1,
      }),
      revision: 1,
    },
    target: {
      kind: "commerce_entity_type",
      capabilityRef: {
        capabilityId: CAPABILITY_KEYS.commerceEntityRead,
        capabilityVersion: 1,
      },
      entityTypeId: { origin: "custom", typeId: "bakery_procedure" },
    },
  });
}
