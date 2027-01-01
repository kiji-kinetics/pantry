import type { UserId } from "@kiji-kinetics/control-api/ids";
import type { Env } from "@kiji-kinetics/kernel/env";
import { canonicalJson, sha256Hex } from "@kiji-kinetics/std";
import {
  hashPortalSubject,
  newControlMutationIdentity,
  type ControlMutationBoundary,
  type ControlMutationIdentity,
  type ControlMutationReceiptScope,
} from "@kiji-kinetics/tenancy/data/control-mutation";
import { resolveUser } from "@kiji-kinetics/tenancy/data/control-plane";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import type { Variant } from "@kiji-kinetics/type-utils";

type OperationStep = Readonly<{
  env: Pick<Env, "DB">;
  scope: OrganisationExecutionScope;
  actor: Readonly<{ member: Readonly<{ userId: UserId }> }>;
  key: string;
  now: number;
}>;

type OperationMutation<Kind extends ControlMutationBoundary["kind"]> =
  Readonly<{
    boundary: Variant<ControlMutationBoundary, Kind>;
    scope: ControlMutationReceiptScope;
    identity: ControlMutationIdentity;
  }>;

export async function operationMutation(
  step: OperationStep,
  operation: string,
  input: unknown,
): Promise<OperationMutation<"unversioned">> {
  const { env, scope, actor, key, now } = step;
  const { userId } = actor.member;
  const [user, requestHash, keyHash] = await Promise.all([
    resolveUser({ db: env.DB, userId }),
    sha256Hex(canonicalJson(input)),
    sha256Hex(key),
  ]);
  if (user === null) throw new Error("The member of an operation has no user");
  const idempotencyKey = `operation-${keyHash}`;
  return {
    boundary: { kind: "unversioned", idempotencyKey, requestHash },
    scope: {
      userId,
      organisationScope: scope.organisationId,
      route: `operation:${operation}`,
      operation,
    },
    identity: newControlMutationIdentity({
      portalSubjectHash: await hashPortalSubject(user.issuer, user.subject),
      causationId: idempotencyKey,
      now,
    }),
  };
}

export async function versionedOperationMutation(
  step: OperationStep,
  operation: string,
  input: unknown,
): Promise<OperationMutation<"configuration_versioned">> {
  const [mutation, row] = await Promise.all([
    operationMutation(step, operation, input),
    step.scope.database
      .prepare(
        `SELECT configuration_version AS version FROM organisation_onboarding
          WHERE organisation_id = ?`,
      )
      .bind(step.scope.organisationId)
      .first<{ version: number }>(),
  ]);
  if (row === null) throw new Error("The Organisation has no configuration");
  return {
    ...mutation,
    boundary: {
      ...mutation.boundary,
      kind: "configuration_versioned",
      expectedConfigurationVersion: row.version,
    },
  };
}
