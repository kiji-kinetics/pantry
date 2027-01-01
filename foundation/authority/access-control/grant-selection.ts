import type { CapabilityDefinition } from "@kiji-kinetics/contracts";
import type {
  AccessHolder,
  AccessPlace,
} from "@kiji-kinetics/control-api/portal/access-changes";
import { resolveIntegrationAccount } from "@kiji-kinetics/connections/data/integration-account";
import { resolveOrganisationCommerceSystemAuthority } from "@kiji-kinetics/connections/data/organisation-commerce-system";
import type { Env } from "@kiji-kinetics/kernel/env";
import { parseIntegrationAccountId } from "@kiji-kinetics/kernel/ids";
import type { Result } from "@kiji-kinetics/kernel/result";
import { assertNever } from "@kiji-kinetics/std";
import { listOrganisationMembers } from "@kiji-kinetics/tenancy/data/control-plane";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import type { Variant } from "@kiji-kinetics/type-utils";
import { fileGrantParts } from "../authorization/access-grants/file-grant-parts";
import type {
  AccessGrantTarget,
  GrantSubject,
} from "../authorization/access-grants/types";
import {
  CAPABILITY_KEYS,
  EMAIL_OPERATIONAL_RESOURCE_SCOPE,
  SLACK_MESSAGE_RESOURCE_SCOPE,
} from "../authorization/capability-catalogue";
import { commerceAccessTargets } from "./commerce-access-targets";
import {
  resolveGrantSubjectReference,
  resolveGrantTargetReference,
} from "./decision-explanation";

export type GrantTargetError =
  "access_target_invalid" | "access_target_unavailable";

type GrantTarget = Result<AccessGrantTarget, GrantTargetError>;

type Selection<Kind extends AccessPlace["kind"]> = Readonly<{
  env: Env;
  scope: OrganisationExecutionScope;
  definition: CapabilityDefinition;
  place: Variant<AccessPlace, Kind>;
}>;

const INVALID = { ok: false, error: "access_target_invalid" } as const;
const UNAVAILABLE = { ok: false, error: "access_target_unavailable" } as const;

export async function resolveGrantHolder(
  { database: db, organisationId }: OrganisationExecutionScope,
  holder: AccessHolder,
): Promise<GrantSubject | null> {
  if ("role" in holder) return { kind: "organisation_role", role: holder.role };
  if ("personId" in holder) {
    const { personId } = holder;
    const members = await listOrganisationMembers({ db, organisationId });
    return members.some((member) => member.personId === personId)
      ? { kind: "person", personId }
      : null;
  }
  const subject = await resolveGrantSubjectReference({
    db,
    organisationId,
    subjectRef: holder,
  });
  return subject.ok ? subject.value : null;
}

export async function resolveGrantTarget(
  env: Env,
  scope: OrganisationExecutionScope,
  definition: CapabilityDefinition,
  place: AccessPlace | undefined,
): Promise<GrantTarget> {
  if (place === undefined)
    return definition.target === "platform"
      ? {
          ok: true,
          value: { kind: "platform_capability", ...capabilityOf(definition) },
        }
      : INVALID;
  switch (place.kind) {
    case "commerce_entity_type":
    case "commerce_list":
      return commerceReadTarget({ env, scope, definition, place });
    case "existing_target":
      return existingTarget({ env, scope, definition, place });
    case "published_commerce_target":
      return publishedCommerceTarget({ env, scope, definition, place });
    case "provider_resource":
      return providerResourceTarget({ env, scope, definition, place });
    case "file_resource":
      return definition.target === "file_resource"
        ? usableTarget(env, scope, {
            kind: "file_resource",
            ...capabilityOf(definition),
            integrationAccountId: referenceValue(place.integrationRef),
            scope: place.scope,
          })
        : INVALID;
    default:
      return assertNever(place);
  }
}

async function commerceReadTarget({
  scope,
  definition,
  place,
}: Selection<"commerce_entity_type" | "commerce_list">): Promise<GrantTarget> {
  if (definition.target !== "commerce_read") return INVALID;
  const authority = await resolveOrganisationCommerceSystemAuthority({
    db: scope.database,
    organisationId: scope.organisationId,
  });
  if (!authority.ok || authority.value.provider !== "commerce")
    return UNAVAILABLE;
  const commerce = commerceAccessTargets.use();
  const read = { kind: "commerce_read", ...capabilityOf(definition) } as const;
  if (place.kind === "commerce_list") {
    const listId = commerce.parseListReadId(place.listId);
    return listId === null
      ? INVALID
      : {
          ok: true,
          value: { ...read, scope: { kind: "commerce_list", listId } },
        };
  }
  const entityTypeId = commerce.parseEntityTypeId(place.entityTypeId);
  return entityTypeId === null
    ? INVALID
    : {
        ok: true,
        value: { ...read, scope: { kind: "entity_type", entityTypeId } },
      };
}

async function existingTarget({
  env,
  scope,
  definition,
  place,
}: Selection<"existing_target">): Promise<GrantTarget> {
  if (isPublishedEntryPatch(definition)) return INVALID;
  const target = await resolveGrantTargetReference({
    db: scope.database,
    organisationId: scope.organisationId,
    targetRef: place.targetRef,
  });
  return target.ok &&
    target.value.capabilityId === definition.capabilityId &&
    target.value.capabilityVersion === definition.capabilityVersion
    ? usableTarget(env, scope, target.value)
    : UNAVAILABLE;
}

async function publishedCommerceTarget({
  env,
  scope,
  definition,
  place,
}: Selection<"published_commerce_target">): Promise<GrantTarget> {
  const entryPatch =
    isPublishedEntryPatch(definition) &&
    definition.target === "commerce_command";
  const action =
    isCommerceActionPropose(definition) &&
    definition.target === "provider_resource";
  if (!entryPatch && !action) return INVALID;
  const target = await commerceAccessTargets.use().resolvePublishedTarget({
    env,
    organisationId: scope.organisationId,
    targetRef: place.targetRef,
  });
  if (!target.ok) return UNAVAILABLE;
  if (action) return usableTarget(env, scope, target.value.providerTarget);
  return target.value.kind === "list_entry"
    ? { ok: true, value: target.value.target }
    : INVALID;
}

async function providerResourceTarget({
  env,
  scope,
  definition,
  place,
}: Selection<"provider_resource">): Promise<GrantTarget> {
  const { capabilityId, target } = definition;
  if (target !== "provider_resource") return INVALID;
  const integrationAccountId = referenceValue(place.integrationRef);
  const resourceScope = referenceValue(place.resourceRef);
  if (
    (capabilityId === CAPABILITY_KEYS.emailOperationalPropose &&
      resourceScope !== EMAIL_OPERATIONAL_RESOURCE_SCOPE) ||
    (capabilityId === CAPABILITY_KEYS.slackMessagePropose) !==
      (resourceScope === SLACK_MESSAGE_RESOURCE_SCOPE)
  )
    return INVALID;
  if (isCommerceActionPropose(definition)) {
    const authority = await resolveOrganisationCommerceSystemAuthority({
      db: scope.database,
      organisationId: scope.organisationId,
    });
    if (!authority.ok) return UNAVAILABLE;
    if (
      (authority.value.provider === "commerce" && resourceScope !== "*") ||
      authority.value.integrationAccountId !== integrationAccountId
    )
      return INVALID;
  }
  return usableTarget(env, scope, {
    kind: "provider_resource",
    ...capabilityOf(definition),
    integrationAccountId,
    resourceScope,
  });
}

async function usableTarget(
  env: Env,
  scope: OrganisationExecutionScope,
  target: AccessGrantTarget,
): Promise<GrantTarget> {
  switch (target.kind) {
    case "platform_capability":
    case "commerce_read":
    case "commerce_command":
      return { ok: true, value: target };
    case "provider_resource":
      return (await providerAccountIsActive(scope, target))
        ? { ok: true, value: target }
        : UNAVAILABLE;
    case "file_resource": {
      const validated = await fileGrantParts.use().validateFileGrantTarget({
        env,
        scope,
        target,
        now: Date.now(),
      });
      return validated.ok ? validated : UNAVAILABLE;
    }
    default:
      return assertNever(target);
  }
}

async function providerAccountIsActive(
  { database: db, organisationId }: OrganisationExecutionScope,
  target: Variant<AccessGrantTarget, "provider_resource">,
): Promise<boolean> {
  if (target.capabilityId === CAPABILITY_KEYS.commerceActionPropose) {
    const authority = await resolveOrganisationCommerceSystemAuthority({
      db,
      organisationId,
    });
    if (
      authority.ok &&
      authority.value.provider === "commerce" &&
      authority.value.integrationAccountId === target.integrationAccountId
    )
      return true;
  }
  const integrationAccountId = parseIntegrationAccountId(
    target.integrationAccountId,
  );
  if (!integrationAccountId.ok) return false;
  const account = await resolveIntegrationAccount({
    db,
    organisationId,
    integrationAccountId: integrationAccountId.value,
  });
  return account.ok && account.value.lifecycle.kind === "active";
}

function capabilityOf({
  capabilityId,
  capabilityVersion,
}: CapabilityDefinition) {
  return { capabilityId, capabilityVersion };
}

function referenceValue(reference: string): string {
  return reference.slice(reference.indexOf(":") + 1);
}

function isPublishedEntryPatch({ capabilityId }: CapabilityDefinition) {
  return capabilityId === "commerce.list_entry.patch";
}

function isCommerceActionPropose({ capabilityId }: CapabilityDefinition) {
  return capabilityId === CAPABILITY_KEYS.commerceActionPropose;
}
