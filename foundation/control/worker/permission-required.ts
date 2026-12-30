import type {
  PermissionRequired,
  PermissionRequiredGrantTarget,
} from "@kiji-kinetics/control-api";
import { opaqueSubjectReference } from "@kiji-kinetics/authority/access-control/references";
import {
  capabilityDefinitionById,
  type ActiveCapabilityId,
} from "@kiji-kinetics/authority/authorization/capability-catalogue";
import { readOrganisationCapabilityPolicies } from "@kiji-kinetics/authority/data/capability-policy";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import { controlJson } from "./http";

export async function personPermission(
  scope: OrganisationExecutionScope,
  capabilityId: ActiveCapabilityId,
  grant: Readonly<{
    personId: string;
    target: PermissionRequiredGrantTarget;
  }> | null,
): Promise<PermissionRequired | null> {
  const policies = await readOrganisationCapabilityPolicies({
    db: scope.database,
    organisationId: scope.organisationId,
  });
  if (!policies.ok) return null;
  const definition = capabilityDefinitionById(capabilityId);
  const policy = policies.value.find(
    (candidate) =>
      candidate.capabilityId === definition.capabilityId &&
      candidate.capabilityVersion === definition.capabilityVersion,
  );
  return {
    capabilityId: definition.capabilityId,
    capabilityVersion: definition.capabilityVersion,
    label: definition.label,
    description: definition.description,
    mode: policy?.mode ?? "disabled",
    grant:
      grant === null
        ? null
        : {
            subjectRef: {
              subjectRefId: await opaqueSubjectReference(scope.organisationId, {
                kind: "person",
                firstId: grant.personId,
                secondId: null,
                revision: 1,
              }),
              revision: 1,
            },
            target: grant.target,
          },
  };
}

export function permissionRequiredResponse(
  code: `${string}_permission_required`,
  permission: PermissionRequired,
): Response {
  return controlJson({ ok: false, error: code, permission }, 403);
}
