import { env, exports } from "cloudflare:workers";
import { expect } from "vitest";
import { applyAccessRequests } from "@kiji-kinetics/authority/access-control/access-requests";
import { operationMutation } from "@kiji-kinetics/control/worker/admission/operation-mutation";
import {
  accessGrantRequest,
  type AccessChangeRequest,
} from "@kiji-kinetics/control-api/portal/access-changes";
import { isRecord } from "@kiji-kinetics/std";

import type { IssuedControlSession } from "@kiji-kinetics/tenancy/data/control-plane";
import { requireOrganisationExecutionScope } from "../organisation-execution-fixture";
import { requireOrganisationId } from "../test-ids";
import { commerceHeaders } from "./commerce-support";

export function accessControlPath(organisationId: string): string {
  return `https://localhost/v1/control/organisations/${organisationId}/access-control`;
}

export async function changeAccess(
  organisationId: string,
  session: IssuedControlSession,
  changes: readonly AccessChangeRequest[],
): Promise<void> {
  const scope = await requireOrganisationExecutionScope(
    env,
    requireOrganisationId(organisationId),
  );
  const applied = await applyAccessRequests(
    env,
    scope,
    changes,
    await operationMutation(
      {
        env,
        scope,
        actor: { member: { userId: session.session.userId } },
        key: crypto.randomUUID(),
        now: Date.now(),
      },
      "access.change",
      { changes },
    ),
  );
  expect(applied.ok, JSON.stringify({ changes, applied })).toBe(true);
}

export function enableCapability(
  organisationId: string,
  session: IssuedControlSession,
  capabilityId: string,
  mode: "enabled" | "approval_required" | "disabled" = "enabled",
): Promise<void> {
  return changeAccess(organisationId, session, [
    { kind: "mode", capabilityId, mode },
  ]);
}

export function createGrant(
  organisationId: string,
  session: IssuedControlSession,
  grant: unknown,
): Promise<void> {
  return changeAccess(organisationId, session, [
    accessGrantRequest(grant as Parameters<typeof accessGrantRequest>[0]),
  ]);
}

export function revokeProductRead(
  organisationId: string,
  session: IssuedControlSession,
  subjectKind: "organisation_role" | "conversation",
): Promise<void> {
  return revokeGrant(
    organisationId,
    session,
    "commerce.entity.read",
    subjectKind,
  );
}

export async function revokeGrant(
  organisationId: string,
  session: IssuedControlSession,
  capabilityId: string,
  subject:
    | "organisation_role"
    | "conversation"
    | Readonly<{ kind: "organisation_role"; label: string }>,
): Promise<void> {
  const view = await readAccess(organisationId, session);
  const grants =
    isRecord(view.grants) && Array.isArray(view.grants.items)
      ? view.grants.items
      : [];
  const grant = grants.find(
    (candidate: unknown) =>
      isRecord(candidate) &&
      isRecord(candidate.capability) &&
      candidate.capability.capabilityId === capabilityId &&
      isRecord(candidate.subject) &&
      (typeof subject === "string"
        ? candidate.subject.kind === subject
        : candidate.subject.kind === subject.kind &&
          candidate.subject.label === subject.label) &&
      isRecord(candidate.actions) &&
      candidate.actions.kind === "revoke_grant",
  );
  if (!isRecord(grant) || typeof grant.grantId !== "string")
    throw new Error(`${capabilityId} grant missing`);
  await changeAccess(organisationId, session, [
    { kind: "revoke", grantId: grant.grantId },
  ]);
}

export async function readAccess(
  organisationId: string,
  session: IssuedControlSession,
): Promise<Record<string, unknown>> {
  const response = await exports.default.fetch(
    accessControlPath(organisationId),
    {
      headers: commerceHeaders(session),
    },
  );
  expect(response.status).toBe(200);
  const body: unknown = await response.json();
  if (!isRecord(body)) throw new Error("Access view invalid");
  if (!isRecord(body.accessControl)) throw new Error("Access view invalid");
  return body.accessControl;
}

export function mutationHeaders(session: IssuedControlSession): Headers {
  const headers = commerceHeaders(session);
  headers.set("idempotency-key", `e2e-${crypto.randomUUID()}`);
  return headers;
}

export async function pendingDecisionsOf(
  organisationId: string,
  session: IssuedControlSession,
): Promise<readonly Readonly<{ kind: string; id: string }>[]> {
  const response = await exports.default.fetch(
    `https://localhost/v1/control/organisations/${organisationId}/decisions`,
    { headers: commerceHeaders(session) },
  );
  expect(response.status).toBe(200);
  const body: unknown = await response.json();
  if (!isRecord(body) || !Array.isArray(body.decisions))
    throw new Error("Pending decisions invalid");
  return body.decisions.filter(isRecord).map((decision) => ({
    kind: String(decision.kind),
    id: String(decision.id),
  }));
}
