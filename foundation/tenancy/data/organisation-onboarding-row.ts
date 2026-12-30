type Database = Pick<D1Database, "prepare">;

type OnboardingRow = Readonly<{
  environment: unknown;
  lifecycle: unknown;
  configurationVersion: unknown;
  projectionRevision: unknown;
}>;

export function readOnboardingRow(
  db: Database,
  organisationId: string,
): Promise<OnboardingRow | null> {
  return db
    .prepare(
      `SELECT environment, lifecycle,
              configuration_version AS configurationVersion,
              projection_revision AS projectionRevision
         FROM organisation_onboarding WHERE organisation_id = ?`,
    )
    .bind(organisationId)
    .first<OnboardingRow>();
}

export async function hasActiveOrganisationOnboarding(
  db: Database,
  organisationId: string,
): Promise<boolean> {
  const row = await db
    .prepare(
      `SELECT 1 AS present
         FROM organisation
         JOIN organisation_onboarding AS onboarding
           ON onboarding.organisation_id = organisation.organisation_id
        WHERE organisation.organisation_id = ?
          AND organisation.status = 'active'
          AND onboarding.lifecycle = 'active'
        LIMIT 1`,
    )
    .bind(organisationId)
    .first<{ readonly present: number }>();
  return row !== null;
}

export function prepareProjectionRevisionBump(
  db: Database,
  organisationId: string,
  options: Readonly<{ updatedAt?: number; atConfigurationVersion?: number }> = {},
): D1PreparedStatement {
  const stamp = options.updatedAt === undefined ? "" : ", updated_at = ?";
  const fence =
    options.atConfigurationVersion === undefined
      ? ""
      : " AND configuration_version = ?";
  return db
    .prepare(
      `UPDATE organisation_onboarding
       SET projection_revision = projection_revision + 1${stamp}
       WHERE organisation_id = ?${fence}`,
    )
    .bind(
      ...(options.updatedAt === undefined ? [] : [options.updatedAt]),
      organisationId,
      ...(options.atConfigurationVersion === undefined
        ? []
        : [options.atConfigurationVersion]),
    );
}

export function prepareConfigurationVersionBump(
  db: Database,
  organisationId: string,
  now: number,
  options: Readonly<{ atConfigurationVersion?: number }> = {},
): D1PreparedStatement {
  const fence =
    options.atConfigurationVersion === undefined
      ? ""
      : " AND configuration_version = ?";
  return db
    .prepare(
      `UPDATE organisation_onboarding
       SET configuration_version = configuration_version + 1,
           projection_revision = projection_revision + 1, updated_at = ?
       WHERE organisation_id = ?${fence}`,
    )
    .bind(
      now,
      organisationId,
      ...(options.atConfigurationVersion === undefined
        ? []
        : [options.atConfigurationVersion]),
    );
}

type PlacementFence = Readonly<{
  placementEpoch: number;
  placementCellId: string;
  fenceToken: string;
}>;

export function prepareAccessDefaultsRevision(
  db: Database,
  input: Readonly<{
    increment: number;
    now: number;
    organisationId: string;
    expectedProjectionRevision: number;
    placement: PlacementFence;
  }>,
): D1PreparedStatement {
  return db
    .prepare(
      `UPDATE organisation_onboarding SET configuration_version = configuration_version + ?,
      projection_revision = projection_revision + ?, updated_at = CASE WHEN ? = 1 THEN ? ELSE updated_at END
      WHERE organisation_id = ? AND projection_revision = ? AND EXISTS (SELECT 1 FROM organisation_placement
        WHERE organisation_id = ? AND placement_epoch = ? AND placement_cell_id = ? AND fence_token = ? AND status = 'active')`,
    )
    .bind(
      input.increment,
      input.increment,
      input.increment,
      input.now,
      input.organisationId,
      input.expectedProjectionRevision,
      input.organisationId,
      input.placement.placementEpoch,
      input.placement.placementCellId,
      input.placement.fenceToken,
    );
}

export function prepareAccessChangeRevision(
  db: Database,
  input: Readonly<{
    organisationId: string;
    expectedProjectionRevision: number;
    updatedAt?: number;
  }>,
): D1PreparedStatement {
  if (input.updatedAt !== undefined) {
    return db
      .prepare(
        `UPDATE organisation_onboarding
        SET configuration_version = configuration_version + 1,
            projection_revision = projection_revision + 1,
            updated_at = ?
      WHERE organisation_id = ? AND projection_revision = ? AND changes() = 1`,
      )
      .bind(
        input.updatedAt,
        input.organisationId,
        input.expectedProjectionRevision,
      );
  }
  return db
    .prepare(
      `UPDATE organisation_onboarding
        SET configuration_version = configuration_version + 1,
            projection_revision = projection_revision + 1
      WHERE organisation_id = ? AND projection_revision = ? AND changes() = 1`,
    )
    .bind(input.organisationId, input.expectedProjectionRevision);
}

export function prepareActivationProjectionBump(
  db: Database,
  input: Readonly<{ now: number; activationAttemptId: string }>,
): D1PreparedStatement {
  return db
    .prepare(
      `UPDATE organisation_onboarding
       SET projection_revision = projection_revision + 1, updated_at = ?
       WHERE activation_attempt_id = ?`,
    )
    .bind(input.now, input.activationAttemptId);
}

export function prepareRepairConfigurationBump(
  db: Database,
  organisationId: string,
  now: number,
): D1PreparedStatement {
  return db
    .prepare(
      `UPDATE organisation_onboarding
     SET configuration_version = configuration_version + 1,
         projection_revision = projection_revision + 1,
         updated_at = ?
     WHERE organisation_id = ? AND lifecycle NOT IN ('archived', 'purging', 'purged')`,
    )
    .bind(now, organisationId);
}

export function configurationVersionPredicate(
  organisationId: string,
  configurationVersion: number,
): Readonly<{ sql: string; bindings: readonly (string | number)[] }> {
  return {
    sql: `EXISTS (SELECT 1 FROM organisation_onboarding
      WHERE organisation_id = ? AND configuration_version = ?)`,
    bindings: [organisationId, configurationVersion],
  };
}

export function prepareInferenceSelectionRevision(
  db: Database,
  input: Readonly<{
    nextConfigurationVersion: number;
    nextProjectionRevision: number;
    invalidateReadiness: boolean;
    now: number;
    organisationId: string;
    configurationVersion: number;
  }>,
): D1PreparedStatement {
  return db
    .prepare(
      `UPDATE organisation_onboarding
       SET configuration_version = ?, projection_revision = ?,
           readiness_version = CASE WHEN ? = 1 THEN NULL ELSE readiness_version END,
           activation_attempt_id = CASE WHEN ? = 1 THEN NULL ELSE activation_attempt_id END,
           activation_receipt_id = CASE WHEN ? = 1 THEN NULL ELSE activation_receipt_id END,
           activated_at = CASE WHEN ? = 1 THEN NULL ELSE activated_at END,
           updated_at = ?
       WHERE organisation_id = ? AND configuration_version = ?`,
    )
    .bind(
      input.nextConfigurationVersion,
      input.nextProjectionRevision,
      input.invalidateReadiness ? 1 : 0,
      input.invalidateReadiness ? 1 : 0,
      input.invalidateReadiness ? 1 : 0,
      input.invalidateReadiness ? 1 : 0,
      input.now,
      input.organisationId,
      input.configurationVersion,
    );
}

export function preparePublicationRevision(
  db: Database,
  input: Readonly<{
    nextConfigurationVersion: number;
    nextProjectionRevision: number;
    now: number;
    organisationId: string;
    configurationVersion: number;
    projectionRevision: number;
    placement: PlacementFence;
  }>,
): D1PreparedStatement {
  return db
    .prepare(
      `UPDATE organisation_onboarding
          SET configuration_version = ?, projection_revision = ?, updated_at = ?
        WHERE organisation_id = ? AND configuration_version = ? AND projection_revision = ?
          AND lifecycle IN ('configuring', 'active') AND EXISTS (SELECT 1 FROM organisation_placement
            WHERE organisation_id = ? AND placement_epoch = ? AND placement_cell_id = ? AND fence_token = ? AND status = 'active')`,
    )
    .bind(
      input.nextConfigurationVersion,
      input.nextProjectionRevision,
      input.now,
      input.organisationId,
      input.configurationVersion,
      input.projectionRevision,
      input.organisationId,
      input.placement.placementEpoch,
      input.placement.placementCellId,
      input.placement.fenceToken,
    );
}

export function prepareGuardedConfigurationVersionFence(
  db: Database,
  input: Readonly<{
    organisationId: string;
    version: number;
    guard: Readonly<{ condition: string; bindings: readonly unknown[] }>;
  }>,
): D1PreparedStatement {
  return db
    .prepare(
      `UPDATE organisation_onboarding SET updated_at = updated_at
        WHERE organisation_id = ? AND configuration_version = ? AND ${input.guard.condition}`,
    )
    .bind(input.organisationId, input.version, ...input.guard.bindings);
}

export function prepareUnfencedConfigurationBump(
  db: Database,
  organisationId: string,
): D1PreparedStatement {
  return db
    .prepare(
      `UPDATE organisation_onboarding
     SET configuration_version = configuration_version + 1,
         projection_revision = projection_revision + 1
     WHERE organisation_id = ?`,
    )
    .bind(organisationId);
}

export function prepareGuardedProjectionBump(
  db: Database,
  input: Readonly<{
    organisationId: string;
    guard: Readonly<{ condition: string; bindings: readonly unknown[] }>;
  }>,
): D1PreparedStatement {
  return db
    .prepare(
      `UPDATE organisation_onboarding
         SET projection_revision = projection_revision + 1
         WHERE organisation_id = ? AND ${input.guard.condition}`,
    )
    .bind(input.organisationId, ...input.guard.bindings);
}
