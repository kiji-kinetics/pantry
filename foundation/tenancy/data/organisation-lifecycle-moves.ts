import type {
  MachineEvent,
  MachineState,
} from "@kiji-kinetics/std/state-machine";
import type {
  OrganisationDatabase,
  OrganisationDatabaseSession,
} from "@kiji-kinetics/kernel/database-handles";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import type { OrganisationQuerySource } from "./query-source";
import type { RowGuard } from "./shared-rows/organisation-row";
import { ORGANISATION_LIFECYCLE_MACHINE } from "./organisation-lifecycle.machine";

export type OrganisationLifecycleState = MachineState<
  typeof ORGANISATION_LIFECYCLE_MACHINE
>;
type OrganisationLifecycleEvent = MachineEvent<
  typeof ORGANISATION_LIFECYCLE_MACHINE
>;

const LIVE_ORGANISATION_LIFECYCLES = [
  "configuring",
  "activating",
  "active",
] as const satisfies readonly OrganisationLifecycleState[];

export type LifecyclePlacementStatus = "active" | "frozen";

export const ARCHIVE_CLEANUP_PLACEMENT_STATUSES = [
  "active",
  "frozen",
] as const satisfies readonly LifecyclePlacementStatus[];

export type LifecycleFence = Readonly<{
  organisationId: OrganisationId;
  placement: Readonly<{ placementEpoch: number; placementCellId: string }>;
  fenceToken: string;
  placementStatuses?: readonly LifecyclePlacementStatus[];
}>;

export function lifecycleFenceOf(
  scope: Readonly<{
    organisationId: OrganisationId;
    placement: LifecycleFence["placement"];
    fenceToken: string;
  }>,
): LifecycleFence {
  return {
    organisationId: scope.organisationId,
    placement: scope.placement,
    fenceToken: scope.fenceToken,
  };
}

function placementFenceGuard(fence: LifecycleFence): RowGuard {
  const statuses = fence.placementStatuses ?? ["active"];
  if (statuses.length === 0) throw new Error("placement fence has no state");
  return {
    sql: `EXISTS (SELECT 1 FROM organisation_placement
      WHERE organisation_id = ? AND placement_epoch = ? AND placement_cell_id = ?
        AND fence_token = ? AND status IN (${statuses.map(() => "?").join(", ")}))`,
    bindings: [
      fence.organisationId,
      fence.placement.placementEpoch,
      fence.placement.placementCellId,
      fence.fenceToken,
      ...statuses,
    ],
  };
}

export function liveOrganisationGuard(fence: LifecycleFence): RowGuard {
  const placement = placementFenceGuard({
    ...fence,
    placementStatuses: undefined,
  });
  return {
    sql: `EXISTS (SELECT 1 FROM organisation_onboarding
      WHERE organisation_id = ? AND lifecycle IN (${LIVE_ORGANISATION_LIFECYCLES.map(() => "?").join(", ")}))
      AND ${placement.sql}`,
    bindings: [
      fence.organisationId,
      ...LIVE_ORGANISATION_LIFECYCLES,
      ...placement.bindings,
    ],
  };
}

export function prepareOrganisationLifecycleMove<
  Event extends OrganisationLifecycleEvent,
>(
  db: OrganisationQuerySource,
  input: Readonly<{
    organisationId: OrganisationId;
    event: Event;
    from: readonly OrganisationLifecycleState[];
    fence: LifecycleFence;
    set?: RowGuard;
    guard?: RowGuard;
    now: number;
  }>,
): D1PreparedStatement {
  if (input.from.length === 0) throw new Error("lifecycle move has no state");
  const transition = ORGANISATION_LIFECYCLE_MACHINE.transitions.find(
    (candidate) => candidate.event === input.event,
  );
  for (const state of input.from)
    if (
      transition === undefined ||
      !(transition.from as readonly OrganisationLifecycleState[]).includes(
        state,
      )
    )
      throw new Error(
        `organisation lifecycle cannot ${input.event} from ${state}`,
      );
  if (transition === undefined) throw new Error("lifecycle move is unknown");
  const to: OrganisationLifecycleState = transition.to;
  const fence = placementFenceGuard(input.fence);
  const assignments = [
    "lifecycle = ?",
    ...(input.set === undefined ? [] : [input.set.sql]),
    "updated_at = ?",
  ];
  const conditions = [
    "organisation_id = ?",
    `lifecycle IN (${input.from.map(() => "?").join(", ")})`,
    fence.sql,
    ...(input.guard === undefined ? [] : [input.guard.sql]),
  ];
  return db
    .prepare(
      `UPDATE organisation_onboarding SET ${assignments.join(", ")} WHERE ${conditions.join(" AND ")}`,
    )
    .bind(
      to,
      ...(input.set?.bindings ?? []),
      input.now,
      input.organisationId,
      ...input.from,
      ...fence.bindings,
      ...(input.guard?.bindings ?? []),
    );
}

export function prepareConfiguringOnboardingRow(
  db: OrganisationQuerySource,
  input: Readonly<{
    organisationId: OrganisationId;
    environment: "development" | "production";
    capabilityProfile: string;
    now: number;
  }>,
): D1PreparedStatement {
  return db
    .prepare(
      `INSERT INTO organisation_onboarding (
       organisation_id, environment, lifecycle, capability_profile,
       configuration_version, projection_revision, activation_attempt_id,
       readiness_version, activation_receipt_id, activated_at,
       suspension_reason_code, suspended_at, archived_at, purge_after, updated_at
     ) VALUES (?, ?, 'configuring', ?, 1, 1, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, ?)`,
    )
    .bind(
      input.organisationId,
      input.environment,
      input.capabilityProfile,
      input.now,
    );
}

export function prepareInstalledOnboardingRow(
  db: OrganisationQuerySource,
  input: Readonly<{ organisationId: OrganisationId; installedAt: number }>,
): D1PreparedStatement {
  return db
    .prepare(
      `INSERT OR IGNORE INTO organisation_onboarding (
       organisation_id, environment, lifecycle, capability_profile,
       configuration_version, projection_revision, activation_attempt_id,
       readiness_version, activation_receipt_id, activated_at,
       suspension_reason_code, suspended_at, archived_at, purge_after, updated_at
     ) VALUES (
       ?, 'development', 'active', 'read_and_propose', 1, 1,
       NULL, NULL, ?, ?, NULL, NULL, NULL, NULL, ?
     )`,
    )
    .bind(
      input.organisationId,
      `system-install:${input.organisationId}`,
      input.installedAt,
      input.installedAt,
    );
}

export function prepareArchiveCleanupAwaitsPurge(
  db: OrganisationDatabase | OrganisationDatabaseSession,
  input: Readonly<{ now: number; organisationId: string; guard: RowGuard }>,
): D1PreparedStatement {
  return db
    .prepare(
      `UPDATE organisation_archive_cleanup
         SET status = 'pending_purge', updated_at = ?
         WHERE organisation_id = ? AND status = 'pending_provider_cleanup' AND ${input.guard.sql}`,
    )
    .bind(input.now, input.organisationId, ...input.guard.bindings);
}
