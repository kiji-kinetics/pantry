import {
  parseCustomerScenarioDocument,
  parseCustomerScenarioSweepRequest,
  type CustomerScenarioDocument,
  type CustomerScenarioSweepRequest,
} from "@kiji-kinetics/bakery-model/bakery-customer-scenario";
import { parseScenarioCopy } from "@kiji-kinetics/bakery-model/bakery-scenario";
import { lateOrders } from "@kiji-kinetics/bakery-workflow/findings";
import {
  applySweepVariantToScenario,
  compileCustomerScenario,
  type CompiledCustomerScenarioMeta,
} from "@kiji-kinetics/production-simulation/customer-scenario-compiler";
import { starterFloorLayoutFromRoom } from "@kiji-kinetics/production-simulation/floor/walk-graph";
import { deterministicInspectionOutcome } from "@kiji-kinetics/production-simulation/analytics-demand";
import {
  runRecordedSchedule,
  type RecordedScheduleReport,
} from "@kiji-kinetics/production-simulation/recorded-execution";
import {
  createCommerceClient,
  createCommerceEntityPlaneClient,
} from "@kiji-kinetics/area-commerce-contract/server/client";
import { resolveCurrentOrganisationCommerceMerchantBinding } from "@kiji-kinetics/connections/data/commerce-merchant-binding";
import { KITCHEN_SCENARIO_TEXTS } from "@kiji-kinetics/control-api/texts/kitchen-scenarios";
import type { OrganisationDatabase } from "@kiji-kinetics/kernel/database-handles";
import type { Env } from "@kiji-kinetics/kernel/env";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import type { Result } from "@kiji-kinetics/kernel/result";
import {
  projectSimulationToCosts,
  type CostsOverview,
  type KitchenScenarioRevisionSummary,
  type KitchenScenarioSummary,
  type KitchenScenarioSweepResponse,
  type KitchenScenarioSweepVariantResult,
  type SimulationCostProjection,
  type SimulationEquipmentDutyInput,
  type SimulationProductOutcomeInput,
} from "@kiji-kinetics/kitchen-control-api";
import { canonicalJson, sha256Hex } from "@kiji-kinetics/std";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import { r2PhysicsSummaryStore } from "../bakery/physics-summaries";
import { readCostsOverview } from "../cost-commands";
import {
  readFloorLayout,
  saveFloorLayout,
  type StoredFloorLayout,
} from "./floor-layouts";

/**
 * Plan 107 (Phase 2): Named customer scenarios (`kitchen_scenario` +
 * `kitchen_scenario_revision` + R2 `bakery-scenarios/<orgId>/<digest>`),
 * legacy entity-plane scenario one-way import (D8), bounded Tier-1 sweeps
 * (up to 16 variants), and Plan 86 Costs & margins simulation projection.
 */

const MAX_SCENARIO_BYTES = 1024 * 1024;
const SCENARIO_ID_PATTERN = /^[a-z0-9][a-z0-9-]{0,127}$/u;
const DEFAULT_HOURLY_LABOR_MINOR = 1_400;
const DEFAULT_ELECTRICITY_RATE_MINOR = 32;
// Each delete refusal has its Japanese in `KITCHEN_SCENARIO_TEXTS` (Plan 101).
const kitchenScenarioText = KITCHEN_SCENARIO_TEXTS.text;

function bakeryScenarioPrefix(organisationId: OrganisationId): string {
  return `bakery-scenarios/${encodeURIComponent(organisationId)}/`;
}

type ScenarioRow = Readonly<{
  scenario_id: string;
  location_id: string;
  title: string;
  layout_id: string;
  demand_kind:
    "manual" | "historical_day" | "weekday_curve" | "production_plan";
  current_revision: number;
  current_digest: string;
  scenario_digest: string;
  applied_by: string;
  applied_at: number;
}>;

function mapScenarioSummary(row: ScenarioRow): KitchenScenarioSummary {
  return {
    scenarioId: row.scenario_id,
    locationId: row.location_id,
    title: row.title,
    layoutId: row.layout_id,
    demandKind: row.demand_kind,
    currentRevision: row.current_revision,
    currentDigest: row.current_digest,
    scenarioDigest: row.scenario_digest,
    appliedBy: row.applied_by,
    appliedAt: row.applied_at,
  };
}

export async function listCustomerScenarios(
  db: OrganisationDatabase,
  organisationId: OrganisationId,
  locationId: string | null = null,
  limit = 200,
): Promise<readonly KitchenScenarioSummary[]> {
  const query =
    locationId !== null
      ? db
          .prepare(
            `SELECT scenario_id, location_id, title, layout_id, demand_kind,
                    current_revision, current_digest, scenario_digest, applied_by, applied_at
               FROM kitchen_scenario
              WHERE organisation_id = ? AND location_id = ?
              ORDER BY applied_at DESC, scenario_id ASC
              LIMIT ?`,
          )
          .bind(organisationId, locationId, limit)
      : db
          .prepare(
            `SELECT scenario_id, location_id, title, layout_id, demand_kind,
                    current_revision, current_digest, scenario_digest, applied_by, applied_at
               FROM kitchen_scenario
              WHERE organisation_id = ?
              ORDER BY applied_at DESC, scenario_id ASC
              LIMIT ?`,
          )
          .bind(organisationId, limit);
  const rows = await query.all<ScenarioRow>();
  return rows.results.map(mapScenarioSummary);
}

export type StoredCustomerScenario = Readonly<{
  summary: KitchenScenarioSummary;
  document: CustomerScenarioDocument;
}>;

async function readScenarioDocumentByDigest(
  env: Pick<Env, "ARCHIVE">,
  organisationId: OrganisationId,
  scenarioId: string,
  digest: string,
): Promise<CustomerScenarioDocument> {
  const object = await env.ARCHIVE.get(
    bakeryScenarioPrefix(organisationId) + digest,
  );
  if (object === null) {
    throw new Error(`Customer scenario body missing for ${scenarioId}.`);
  }
  const content = await object.text();
  if ((await sha256Hex(content)) !== digest) {
    throw new Error(
      `Customer scenario body digest mismatch for ${scenarioId}.`,
    );
  }
  const parsed = parseCustomerScenarioDocument(JSON.parse(content));
  if (!parsed.ok) {
    throw new Error(`Stored customer scenario ${scenarioId} is invalid.`);
  }
  return parsed.value;
}

export async function readCustomerScenario(
  env: Pick<Env, "ARCHIVE">,
  db: OrganisationDatabase,
  organisationId: OrganisationId,
  scenarioId: string,
): Promise<StoredCustomerScenario | null> {
  if (!SCENARIO_ID_PATTERN.test(scenarioId)) return null;
  const row = await db
    .prepare(
      `SELECT scenario_id, location_id, title, layout_id, demand_kind,
              current_revision, current_digest, scenario_digest, applied_by, applied_at
         FROM kitchen_scenario
        WHERE organisation_id = ? AND scenario_id = ?`,
    )
    .bind(organisationId, scenarioId)
    .first<ScenarioRow>();
  if (row === null) return null;
  const document = await readScenarioDocumentByDigest(
    env,
    organisationId,
    scenarioId,
    row.current_digest,
  );
  return { summary: mapScenarioSummary(row), document };
}

type ScenarioRevisionRow = Readonly<{
  revision: number;
  digest: string;
  base_digest: string | null;
  scenario_digest: string;
  applied_by: string;
  applied_at: number;
}>;

function workflowCriticalPathMinutes(
  steps: CustomerScenarioDocument["workflows"][number]["steps"],
): number {
  const byKey = new Map(steps.map((s) => [s.stepKey, s]));
  const finish = new Map<string, number>();
  const walk = (key: string, visiting: Set<string>): number => {
    const cached = finish.get(key);
    if (cached !== undefined) return cached;
    if (visiting.has(key)) return 0;
    const step = byKey.get(key);
    if (step === undefined) return 0;
    visiting.add(key);
    let prereqMax = 0;
    for (const prereq of step.prerequisites) {
      prereqMax = Math.max(prereqMax, walk(prereq, visiting));
    }
    visiting.delete(key);
    const total = prereqMax + step.durationSeconds;
    finish.set(key, total);
    return total;
  };
  let maxSeconds = 0;
  for (const step of steps) {
    maxSeconds = Math.max(maxSeconds, walk(step.stepKey, new Set()));
  }
  return Math.max(0, Math.round(maxSeconds / 60));
}

type CustomerScenarioRevisionList = Readonly<{
  scenarioId: string;
  currentRevision: number;
  revisions: readonly KitchenScenarioRevisionSummary[];
}>;

/**
 * Lists saved revisions of one customer scenario (newest first, up to
 * `limit`), enriched with compact summary metadata. Each one is a read of its
 * stored JSON snapshot.
 */
export async function listCustomerScenarioRevisions(
  env: Pick<Env, "ARCHIVE">,
  db: OrganisationDatabase,
  organisationId: OrganisationId,
  scenarioId: string,
  limit = 50,
): Promise<CustomerScenarioRevisionList | null> {
  if (!SCENARIO_ID_PATTERN.test(scenarioId)) return null;
  const head = await db
    .prepare(
      `SELECT current_revision
         FROM kitchen_scenario
        WHERE organisation_id = ? AND scenario_id = ?`,
    )
    .bind(organisationId, scenarioId)
    .first<Readonly<{ current_revision: number }>>();
  if (head === null) return null;

  const rows = await db
    .prepare(
      `SELECT revision, digest, base_digest, scenario_digest, applied_by, applied_at
         FROM kitchen_scenario_revision
        WHERE organisation_id = ? AND scenario_id = ?
        ORDER BY revision DESC
        LIMIT ?`,
    )
    .bind(organisationId, scenarioId, limit)
    .all<ScenarioRevisionRow>();

  const uniqueDigests = [...new Set(rows.results.map((r) => r.digest))];
  const docsByDigest = new Map<string, CustomerScenarioDocument>(
    await Promise.all(
      uniqueDigests.map(
        async (
          digest,
        ): Promise<readonly [string, CustomerScenarioDocument]> => [
          digest,
          await readScenarioDocumentByDigest(
            env,
            organisationId,
            scenarioId,
            digest,
          ),
        ],
      ),
    ),
  );

  const revisions: KitchenScenarioRevisionSummary[] = rows.results.map(
    (row) => {
      const doc = docsByDigest.get(row.digest)!;
      const analyticsDemand = doc.demand.kind === "manual" ? null : doc.demand;
      const totalStepCount = doc.workflows.reduce(
        (sum, wf) => sum + wf.steps.length,
        0,
      );
      return {
        revision: row.revision,
        digest: row.digest,
        baseDigest: row.base_digest,
        scenarioDigest: row.scenario_digest,
        appliedBy: row.applied_by,
        appliedAt: row.applied_at,
        title: doc.title,
        layoutId: doc.floorLayoutId,
        staffCount: doc.staff.length,
        workflowCount: doc.workflows.length,
        totalStepCount,
        demandKind: doc.demand.kind,
        demandScalePct: analyticsDemand?.demandScalePct ?? null,
        workflows: doc.workflows.map((wf) => ({
          workflowId: wf.workflowId,
          productName: wf.productName,
          stepCount: wf.steps.length,
          criticalPathMinutes: workflowCriticalPathMinutes(wf.steps),
        })),
      };
    },
  );

  return {
    scenarioId,
    currentRevision: head.current_revision,
    revisions,
  };
}

/**
 * Restores a historical scenario revision by appending it as a new revision
 * (`current_revision + 1`) so history stays append-only. Refreshes
 * `floorLayoutDigest` to the current stored layout digest before admission.
 */
export async function restoreCustomerScenarioRevision(
  env: Pick<Env, "ARCHIVE">,
  db: OrganisationDatabase,
  organisationId: OrganisationId,
  scenarioId: string,
  targetRevision: number,
  expectedRevision: number,
  actor: string,
  now: number,
): Promise<Result<SavedCustomerScenario, CustomerScenarioError>> {
  if (!SCENARIO_ID_PATTERN.test(scenarioId)) {
    return {
      ok: false,
      error: {
        code: "customer_scenario_not_found",
        message: kitchenScenarioText("Scenario {scenarioId} was not found.", {
          scenarioId,
        }),
      },
    };
  }
  const existing = await db
    .prepare(
      `SELECT current_revision
         FROM kitchen_scenario
        WHERE organisation_id = ? AND scenario_id = ?`,
    )
    .bind(organisationId, scenarioId)
    .first<Readonly<{ current_revision: number }>>();
  if (existing === null) {
    return {
      ok: false,
      error: {
        code: "customer_scenario_not_found",
        message: kitchenScenarioText("Scenario {scenarioId} was not found.", {
          scenarioId,
        }),
      },
    };
  }
  if (existing.current_revision !== expectedRevision) {
    return {
      ok: false,
      error: {
        code: "customer_scenario_stale",
        message: kitchenScenarioText(
          "Scenario {scenarioId} changed (expected revision {expected}, current {current}).",
          {
            scenarioId,
            expected: String(expectedRevision),
            current: existing.current_revision,
          },
        ),
      },
    };
  }
  const target = await db
    .prepare(
      `SELECT revision, digest, base_digest, scenario_digest, applied_by, applied_at
         FROM kitchen_scenario_revision
        WHERE organisation_id = ? AND scenario_id = ? AND revision = ?`,
    )
    .bind(organisationId, scenarioId, targetRevision)
    .first<ScenarioRevisionRow>();
  if (target === null) {
    return {
      ok: false,
      error: {
        code: "customer_scenario_not_found",
        message: kitchenScenarioText(
          "Scenario {scenarioId} revision {revision} was not found.",
          { scenarioId, revision: targetRevision },
        ),
      },
    };
  }
  const historicalDoc = await readScenarioDocumentByDigest(
    env,
    organisationId,
    scenarioId,
    target.digest,
  );
  const currentLayout = await readFloorLayout(
    env,
    db,
    organisationId,
    historicalDoc.floorLayoutId,
  );
  const restoredDoc: CustomerScenarioDocument =
    currentLayout === null
      ? historicalDoc
      : {
          ...historicalDoc,
          floorLayoutDigest: currentLayout.summary.currentDigest,
        };
  return saveCustomerScenario(
    env,
    db,
    organisationId,
    restoredDoc,
    expectedRevision,
    actor,
    now,
  );
}

/** A save. `changed` false: the store had this document, and no version is new. */
export type SavedCustomerScenario = StoredCustomerScenario &
  Readonly<{ changed: boolean }>;

export type CustomerScenarioError = Readonly<{
  code:
    | "customer_scenario_invalid"
    | "customer_scenario_stale"
    | "customer_scenario_not_found"
    | "floor_layout_not_found";
  message: string;
}>;

export async function saveCustomerScenario(
  env: Pick<Env, "ARCHIVE">,
  db: OrganisationDatabase,
  organisationId: OrganisationId,
  rawDocument: unknown,
  expectedRevision: number | null,
  actor: string,
  now: number,
): Promise<Result<SavedCustomerScenario, CustomerScenarioError>> {
  const parsed = parseCustomerScenarioDocument(rawDocument);
  if (!parsed.ok) {
    return {
      ok: false,
      error: { code: "customer_scenario_invalid", message: parsed.message },
    };
  }
  const document = parsed.value;
  const serialized = canonicalJson(document);
  if (new TextEncoder().encode(serialized).byteLength > MAX_SCENARIO_BYTES) {
    return {
      ok: false,
      error: {
        code: "customer_scenario_invalid",
        message: "Customer scenario exceeds the 1 MiB size limit.",
      },
    };
  }

  const storedLayout = await readFloorLayout(
    env,
    db,
    organisationId,
    document.floorLayoutId,
  );
  if (storedLayout === null) {
    return {
      ok: false,
      error: {
        code: "floor_layout_not_found",
        message: `Floor layout ${document.floorLayoutId} was not found.`,
      },
    };
  }
  if (storedLayout.summary.currentDigest !== document.floorLayoutDigest) {
    return {
      ok: false,
      error: {
        code: "customer_scenario_invalid",
        message: `Scenario floorLayoutDigest does not match current digest of ${document.floorLayoutId}.`,
      },
    };
  }

  // Compile & admit before storing so invalid schedules never persist.
  const compiled = await compileCustomerScenario(
    document,
    storedLayout.document,
  );
  if (!compiled.ok) {
    return {
      ok: false,
      error: { code: "customer_scenario_invalid", message: compiled.message },
    };
  }

  const digest = await sha256Hex(serialized);
  const existing = await db
    .prepare(
      `SELECT scenario_id, location_id, title, layout_id, demand_kind,
              current_revision, current_digest, scenario_digest, applied_by, applied_at
         FROM kitchen_scenario
        WHERE organisation_id = ? AND scenario_id = ?`,
    )
    .bind(organisationId, document.scenarioId)
    .first<ScenarioRow>();

  if (existing === null) {
    if (expectedRevision !== null) {
      return {
        ok: false,
        error: {
          code: "customer_scenario_stale",
          message: `Scenario ${document.scenarioId} does not exist yet.`,
        },
      };
    }
    await env.ARCHIVE.put(
      bakeryScenarioPrefix(organisationId) + digest,
      serialized,
      {
        httpMetadata: { contentType: "application/json; charset=utf-8" },
      },
    );
    const inserted = await db
      .prepare(
        `INSERT OR IGNORE INTO kitchen_scenario (
           organisation_id, location_id, scenario_id, title, layout_id, demand_kind,
           current_revision, current_digest, scenario_digest, applied_by, applied_at
         ) VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?)`,
      )
      .bind(
        organisationId,
        document.locationId,
        document.scenarioId,
        document.title,
        document.floorLayoutId,
        document.demand.kind,
        digest,
        compiled.scenarioDigest,
        actor,
        now,
      )
      .run();
    if ((inserted.meta?.changes ?? 0) === 0) {
      return {
        ok: false,
        error: {
          code: "customer_scenario_stale",
          message: `Scenario ${document.scenarioId} was created concurrently.`,
        },
      };
    }
    await db
      .prepare(
        `INSERT OR IGNORE INTO kitchen_scenario_revision (
           organisation_id, scenario_id, revision, digest, base_digest,
           scenario_digest, applied_by, applied_at
         ) VALUES (?, ?, 1, ?, NULL, ?, ?, ?)`,
      )
      .bind(
        organisationId,
        document.scenarioId,
        digest,
        compiled.scenarioDigest,
        actor,
        now,
      )
      .run();
    return {
      ok: true,
      value: {
        summary: {
          scenarioId: document.scenarioId,
          locationId: document.locationId,
          title: document.title,
          layoutId: document.floorLayoutId,
          demandKind: document.demand.kind,
          currentRevision: 1,
          currentDigest: digest,
          scenarioDigest: compiled.scenarioDigest,
          appliedBy: actor,
          appliedAt: now,
        },
        document,
        changed: true,
      },
    };
  }

  if (expectedRevision !== existing.current_revision) {
    return {
      ok: false,
      error: {
        code: "customer_scenario_stale",
        message: `Scenario ${document.scenarioId} changed (expected revision ${String(expectedRevision)}, current ${existing.current_revision}).`,
      },
    };
  }

  // The same document again writes nothing: no version is new.
  if (existing.current_digest === digest)
    return {
      ok: true,
      value: {
        summary: mapScenarioSummary(existing),
        document,
        changed: false,
      },
    };

  await env.ARCHIVE.put(
    bakeryScenarioPrefix(organisationId) + digest,
    serialized,
    {
      httpMetadata: { contentType: "application/json; charset=utf-8" },
    },
  );
  const nextRevision = existing.current_revision + 1;
  const updated = await db
    .prepare(
      `UPDATE kitchen_scenario
          SET location_id = ?, title = ?, layout_id = ?, demand_kind = ?,
              current_revision = ?, current_digest = ?, scenario_digest = ?,
              applied_by = ?, applied_at = ?
        WHERE organisation_id = ? AND scenario_id = ? AND current_revision = ?`,
    )
    .bind(
      document.locationId,
      document.title,
      document.floorLayoutId,
      document.demand.kind,
      nextRevision,
      digest,
      compiled.scenarioDigest,
      actor,
      now,
      organisationId,
      document.scenarioId,
      existing.current_revision,
    )
    .run();
  if ((updated.meta?.changes ?? 0) === 0) {
    return {
      ok: false,
      error: {
        code: "customer_scenario_stale",
        message: `Scenario ${document.scenarioId} changed concurrently.`,
      },
    };
  }
  await db
    .prepare(
      `INSERT INTO kitchen_scenario_revision (
         organisation_id, scenario_id, revision, digest, base_digest,
         scenario_digest, applied_by, applied_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      organisationId,
      document.scenarioId,
      nextRevision,
      digest,
      existing.current_digest,
      compiled.scenarioDigest,
      actor,
      now,
    )
    .run();

  return {
    ok: true,
    value: {
      summary: {
        scenarioId: document.scenarioId,
        locationId: document.locationId,
        title: document.title,
        layoutId: document.floorLayoutId,
        demandKind: document.demand.kind,
        currentRevision: nextRevision,
        currentDigest: digest,
        scenarioDigest: compiled.scenarioDigest,
        appliedBy: actor,
        appliedAt: now,
      },
      document,
      changed: true,
    },
  };
}

export type CustomerScenarioDeleteError = Readonly<{
  code: "customer_scenario_not_found" | "customer_scenario_stale";
  message: string;
}>;

/**
 * Deletes one customer scenario and its revision rows at `expectedRevision`,
 * removing its stored JSON bodies from R2.
 */
export async function deleteCustomerScenario(
  env: Pick<Env, "ARCHIVE">,
  db: OrganisationDatabase,
  organisationId: OrganisationId,
  scenarioId: string,
  expectedRevision: number,
): Promise<
  Result<
    Readonly<{ summary: KitchenScenarioSummary }>,
    CustomerScenarioDeleteError
  >
> {
  const notFound = {
    ok: false,
    error: {
      code: "customer_scenario_not_found",
      message: kitchenScenarioText("Scenario {scenarioId} was not found.", {
        scenarioId,
      }),
    },
  } as const;
  if (!SCENARIO_ID_PATTERN.test(scenarioId)) return notFound;
  const row = await db
    .prepare(
      `SELECT scenario_id, location_id, title, layout_id, demand_kind,
              current_revision, current_digest, scenario_digest, applied_by, applied_at
         FROM kitchen_scenario
        WHERE organisation_id = ? AND scenario_id = ?`,
    )
    .bind(organisationId, scenarioId)
    .first<ScenarioRow>();
  if (row === null) return notFound;
  if (row.current_revision !== expectedRevision) {
    return {
      ok: false,
      error: {
        code: "customer_scenario_stale",
        message: kitchenScenarioText(
          "Scenario {scenarioId} changed (expected revision {expected}, current {current}).",
          {
            scenarioId,
            expected: String(expectedRevision),
            current: row.current_revision,
          },
        ),
      },
    };
  }
  const revisions = await db
    .prepare(
      `SELECT DISTINCT digest FROM kitchen_scenario_revision
        WHERE organisation_id = ? AND scenario_id = ?`,
    )
    .bind(organisationId, scenarioId)
    .all<Readonly<{ digest: string }>>();
  const digests = new Set<string>([row.current_digest]);
  for (const rev of revisions.results) {
    digests.add(rev.digest);
  }
  const results = await db.batch([
    db
      .prepare(
        `DELETE FROM kitchen_scenario_revision
          WHERE organisation_id = ? AND scenario_id = ?
            AND EXISTS (
              SELECT 1 FROM kitchen_scenario
               WHERE organisation_id = ? AND scenario_id = ? AND current_revision = ?
            )`,
      )
      .bind(
        organisationId,
        scenarioId,
        organisationId,
        scenarioId,
        expectedRevision,
      ),
    db
      .prepare(
        `DELETE FROM kitchen_scenario
          WHERE organisation_id = ? AND scenario_id = ? AND current_revision = ?`,
      )
      .bind(organisationId, scenarioId, expectedRevision),
  ]);
  const deletedScenario = results[1];
  if ((deletedScenario?.meta?.changes ?? 0) === 0) {
    return {
      ok: false,
      error: {
        code: "customer_scenario_stale",
        message: kitchenScenarioText(
          "Scenario {scenarioId} changed concurrently.",
          { scenarioId },
        ),
      },
    };
  }
  const prefix = bakeryScenarioPrefix(organisationId);
  // Each body digest hashes the canonical document including scenarioId, so no
  // other scenario shares these R2 keys.
  await Promise.all(
    [...digests].map((digest) => env.ARCHIVE.delete(prefix + digest)),
  );
  return { ok: true, value: { summary: mapScenarioSummary(row) } };
}

/**
 * Plan 107 D8: one-way importer converting a legacy `ScenarioCopy`
 * (`bakery_scenario` entity-plane shape) into a tenant `FloorLayoutDocument`
 * + `CustomerScenarioDocument` persisted in `kitchen_scenario`.
 */
export async function importLegacyScenarioToKitchenScenario(
  input: Readonly<{
    env: Pick<Env, "ARCHIVE">;
    db: OrganisationDatabase;
    organisationId: OrganisationId;
    locationId: string;
    legacyCopy: Readonly<Record<string, unknown>>;
    actor: string;
    now: number;
  }>,
): Promise<Result<StoredCustomerScenario, CustomerScenarioError>> {
  const parsedCopy = parseScenarioCopy(input.legacyCopy);
  if (parsedCopy === null) {
    return {
      ok: false,
      error: {
        code: "customer_scenario_invalid",
        message: "Legacy bakery_scenario payload is invalid.",
      },
    };
  }
  const settings = parsedCopy.settings;
  const slug =
    parsedCopy.id
      .toLowerCase()
      .replace(/[^a-z0-9-]+/gu, "-")
      .replace(/^-+|-+$/gu, "")
      .slice(0, 96) || "legacy-scenario";
  const layoutId = `legacy-layout-${slug}`.slice(0, 120);

  let storedLayout: StoredFloorLayout | null = await readFloorLayout(
    input.env,
    input.db,
    input.organisationId,
    layoutId,
  );
  if (storedLayout === null) {
    const starter = starterFloorLayoutFromRoom(
      "asakusabashi-t101940",
      input.locationId,
      layoutId,
    );
    const adjusted = {
      ...starter,
      title: `${parsedCopy.name} layout`,
      equipment: starter.equipment.map((eq) =>
        eq.instanceId === "bake"
          ? { ...eq, capacity: Math.max(1, settings.ovenTrays) }
          : eq.instanceId === "cool"
            ? { ...eq, capacity: Math.max(1, settings.rackTrays) }
            : eq,
      ),
    };
    const savedLayout = await saveFloorLayout(
      input.env,
      input.db,
      input.organisationId,
      adjusted,
      null,
      input.actor,
      input.now,
    );
    if (!savedLayout.ok) {
      return {
        ok: false,
        error: {
          code: "customer_scenario_invalid",
          message: savedLayout.error.message,
        },
      };
    }
    storedLayout = savedLayout.value;
  }

  const workers = Array.from(
    { length: Math.max(1, settings.workerCount) },
    (_, i) => ({
      workerId: `baker-${i + 1}`,
      label: `Baker ${i + 1}`,
      initialStationId: "stage",
      shiftStartMinute: 360,
      shiftEndMinute: 840,
      hourlyRateMinor: DEFAULT_HOURLY_LABOR_MINOR,
    }),
  );
  const workerIds = workers.map((w) => w.workerId);
  const batchYieldPieces = Math.max(
    1,
    settings.traysPerBatch * settings.piecesPerTray,
  );

  const document: CustomerScenarioDocument = {
    schema: "customer_scenario.v1",
    scenarioId: `imported-${slug}`.slice(0, 120),
    locationId: input.locationId,
    title: parsedCopy.name,
    note: parsedCopy.note,
    floorLayoutId: storedLayout.summary.layoutId,
    floorLayoutDigest: storedLayout.summary.currentDigest,
    walkSpeedPreset: "standard",
    shiftStartMinute: 360,
    shiftHorizonSeconds: 28_800,
    staff: workers,
    workflows: [
      {
        workflowId: "imported-financier",
        productId: "financier",
        productName: parsedCopy.name,
        commerceInventoryItemId: null,
        batchYieldPieces,
        outputDestinationId: "packed-pieces",
        outputDestinationRole: "packed",
        steps: [
          {
            stepKey: "stage",
            label: "Stage batter",
            kind: "work",
            semanticRole: "prep",
            durationSeconds: Math.max(1, settings.stage * 60),
            equipmentIds: ["stage"],
            stationId: "stage",
            workerIds,
            prerequisites: [],
          },
          {
            stepKey: "portion",
            label: "Portion moulds",
            kind: "work",
            semanticRole: "prep",
            durationSeconds: Math.max(1, settings.portion * 60),
            equipmentIds: ["portion"],
            stationId: "portion",
            workerIds,
            prerequisites: ["stage"],
          },
          {
            stepKey: "bake",
            label: "Bake in oven",
            kind: "wait",
            semanticRole: "bake",
            durationSeconds: Math.max(1, settings.bake * 60),
            equipmentIds: ["bake"],
            stationId: "bake",
            workerIds: [],
            prerequisites: ["portion"],
          },
          {
            stepKey: "cool",
            label: "Cool on rack",
            kind: "wait",
            semanticRole: "cool",
            durationSeconds: Math.max(1, settings.cool * 60),
            equipmentIds: ["cool"],
            stationId: "cool",
            workerIds: [],
            prerequisites: ["bake"],
          },
          {
            stepKey: "pack",
            label: "Pack pieces",
            kind: "work",
            semanticRole: "pack",
            durationSeconds: Math.max(1, settings.pack * 60),
            equipmentIds: ["pack"],
            stationId: "pack",
            workerIds,
            prerequisites: ["cool"],
          },
        ],
      },
    ],
    demand: {
      kind: "manual",
      arrivals: [
        {
          workflowId: "imported-financier",
          offsetSeconds: 0,
          batches: Math.max(1, settings.batchCount),
        },
      ],
    },
    calibration: {
      rejectRatePct: 0,
      shelfWastePct: 0,
      orderSlaSeconds: 900,
      electricityRateMinorPerKwh: DEFAULT_ELECTRICITY_RATE_MINOR,
      seed: 107,
    },
  };

  const existing = await readCustomerScenario(
    input.env,
    input.db,
    input.organisationId,
    document.scenarioId,
  );
  return saveCustomerScenario(
    input.env,
    input.db,
    input.organisationId,
    document,
    existing?.summary.currentRevision ?? null,
    input.actor,
    input.now,
  );
}

type ScenarioCostOverview = Pick<
  CostsOverview,
  "currency" | "products" | "costPlan"
>;

/** The overview of a shop with no prices: the projection takes its defaults. */
const NO_COST_OVERVIEW: ScenarioCostOverview = {
  currency: "JPY",
  products: [],
  costPlan: {
    revision: null,
    dailyLaborMinor: 0,
    dailyRentMinor: 0,
    products: [],
  },
};

/**
 * The prices of the shop for a projection, and where they come from. `none`:
 * the shop has no commerce. `unavailable`: its commerce did not answer.
 */
async function resolveOptionalCostOverview(
  env: Env,
  scope: OrganisationExecutionScope,
  actor: string,
  now: number,
): Promise<
  Readonly<{
    prices: "shop" | "none" | "unavailable";
    overview: ScenarioCostOverview;
  }>
> {
  const binding = await resolveCurrentOrganisationCommerceMerchantBinding({
    db: scope.database,
    organisationId: scope.organisationId,
  });
  if (!binding.ok) return { prices: "none", overview: NO_COST_OVERVIEW };
  const caller = {
    kind: "organisation",
    organisationId: scope.organisationId,
    actor,
  } as const;
  const client = createCommerceClient(env, undefined, caller);
  const plane = createCommerceEntityPlaneClient(env, undefined, caller);
  if (client === null || plane === null)
    return { prices: "unavailable", overview: NO_COST_OVERVIEW };
  const overview = await readCostsOverview({
    adminClient: client,
    entityPlaneClient: plane,
    organisationId: scope.organisationId,
    merchantId: binding.value.merchantId,
    nowMs: now,
    db: scope.database,
  });
  return overview.ok
    ? { prices: "shop", overview: overview.value }
    : { prices: "unavailable", overview: NO_COST_OVERVIEW };
}

function buildRejectSchedule(
  rejectRatePct: number,
  seed: number,
): readonly boolean[] {
  const clamped = Math.max(0, Math.min(100, rejectRatePct));
  if (clamped <= 0) return Array.from({ length: 64 }, () => false);
  let state = seed >>> 0 || 1;
  return Array.from({ length: 64 }, () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return (state / 0x1_0000_0000) * 100 < clamped;
  });
}

function extractCostProjectionFromRun(
  scenarioDoc: CustomerScenarioDocument,
  layout: StoredFloorLayout["document"],
  meta: CompiledCustomerScenarioMeta,
  report: RecordedScheduleReport,
  costOverview: Pick<CostsOverview, "currency" | "products" | "costPlan">,
): Readonly<{
  projection: SimulationCostProjection;
  lateOrderCount: number;
  maxWaitSeconds: number;
  producedPieces: number;
}> {
  const workerIds = new Set(scenarioDoc.staff.map((s) => s.workerId));
  const equipmentById = new Map(layout.equipment.map((e) => [e.instanceId, e]));

  let totalWorkerBusySeconds = 0;
  let totalWorkerCapacitySeconds = 0;
  const handsOnSecondsByWorkflow = new Map<string, number>();
  const equipmentDuty: SimulationEquipmentDutyInput[] = [];

  for (const usage of report.results.resources) {
    const resId = String(usage.resource);
    if (workerIds.has(resId)) {
      totalWorkerBusySeconds += usage.occupiedUnitSeconds;
      totalWorkerCapacitySeconds += usage.capacityUnitSeconds;
      for (const iv of usage.intervals) {
        const taskStr = String(iv.task);
        const hashIdx = taskStr.indexOf("#");
        const prefix = hashIdx > 0 ? taskStr.slice(0, hashIdx) : taskStr;
        const wfId = prefix.startsWith("demand-")
          ? prefix.slice("demand-".length)
          : prefix;
        const durationSec = Math.max(0, (iv.end - iv.start) / 1_000_000);
        handsOnSecondsByWorkflow.set(
          wfId,
          (handsOnSecondsByWorkflow.get(wfId) ?? 0) + durationSec,
        );
      }
    } else {
      const eq = equipmentById.get(resId);
      if (eq !== undefined) {
        equipmentDuty.push({
          equipmentId: eq.instanceId,
          label: eq.label,
          activeSeconds: usage.occupiedUnitSeconds,
          ratedKw: eq.ratedKw,
        });
      }
    }
  }

  // Produced pieces per destination from report.reported.
  const producedByDestination = new Map<string, number>();
  for (const entry of report.reported) {
    const destId = String(entry.destination);
    producedByDestination.set(
      destId,
      (producedByDestination.get(destId) ?? 0) + entry.amount,
    );
  }

  // Demanded batches per workflow from demand.arrivals.
  const demandedBatchesByWf = new Map<string, number>();
  for (const arrival of scenarioDoc.demand.arrivals) {
    demandedBatchesByWf.set(
      arrival.workflowId,
      (demandedBatchesByWf.get(arrival.workflowId) ?? 0) + arrival.batches,
    );
  }

  let totalProducedPieces = 0;
  const productOutcomes: SimulationProductOutcomeInput[] =
    scenarioDoc.workflows.map((wf) => {
      const demandedPieces =
        (demandedBatchesByWf.get(wf.workflowId) ?? 0) * wf.batchYieldPieces;
      const producedPieces =
        producedByDestination.get(wf.outputDestinationId) ?? 0;
      totalProducedPieces += producedPieces;
      const stockoutPieces = Math.max(0, demandedPieces - producedPieces);
      return {
        workflowId: wf.workflowId,
        productId: wf.productId,
        productName: wf.productName,
        commerceInventoryItemId: wf.commerceInventoryItemId,
        demandedPieces,
        producedPieces,
        rejectedPieces: 0,
        stockoutPieces,
        handsOnWorkerSeconds: handsOnSecondsByWorkflow.get(wf.workflowId) ?? 0,
      };
    });

  // Compute late orders and max wait via semantic destinations + SLA.
  const lateFindings = lateOrders(
    report.view,
    report.scenario,
    meta.semanticDestinations,
  );
  let maxWaitSeconds = 0;
  let slaLateCount = 0;
  for (const order of report.results.orders) {
    if (order.kind === "completed") {
      const waitSec = Math.max(0, Number(order.leadTime) / 1_000_000);
      if (waitSec > maxWaitSeconds) maxWaitSeconds = waitSec;
      if (waitSec > scenarioDoc.calibration.orderSlaSeconds) slaLateCount += 1;
    } else {
      slaLateCount += 1;
    }
  }
  const lateOrderCount = Math.max(lateFindings.length, slaLateCount);

  const avgHourlyRate =
    scenarioDoc.staff.reduce(
      (sum, s) => sum + (s.hourlyRateMinor ?? DEFAULT_HOURLY_LABOR_MINOR),
      0,
    ) / Math.max(1, scenarioDoc.staff.length);

  const projection = projectSimulationToCosts({
    scenarioId: scenarioDoc.scenarioId,
    scenarioTitle: scenarioDoc.title,
    completedAtSeconds: report.completedAtSeconds,
    standardShiftSeconds: scenarioDoc.shiftHorizonSeconds,
    totalWorkerBusySeconds,
    totalWorkerCapacitySeconds,
    hourlyLaborRateMinor: Math.round(avgHourlyRate),
    electricityRateMinorPerKwh:
      scenarioDoc.calibration.electricityRateMinorPerKwh ??
      DEFAULT_ELECTRICITY_RATE_MINOR,
    shelfWastePct: scenarioDoc.calibration.shelfWastePct,
    products: productOutcomes,
    equipmentDuty,
    costOverview,
  });

  return {
    projection,
    lateOrderCount,
    maxWaitSeconds: Number(maxWaitSeconds.toFixed(1)),
    producedPieces: totalProducedPieces,
  };
}

async function loadScenarioAndLayout(
  env: Pick<Env, "ARCHIVE">,
  db: OrganisationDatabase,
  organisationId: OrganisationId,
  scenarioId: string,
): Promise<
  Result<
    Readonly<{
      storedScenario: StoredCustomerScenario;
      storedLayout: StoredFloorLayout;
    }>,
    CustomerScenarioError
  >
> {
  const storedScenario = await readCustomerScenario(
    env,
    db,
    organisationId,
    scenarioId,
  );
  if (storedScenario === null) {
    return {
      ok: false,
      error: {
        code: "customer_scenario_not_found",
        message: `Scenario ${scenarioId} was not found.`,
      },
    };
  }
  const storedLayout = await readFloorLayout(
    env,
    db,
    organisationId,
    storedScenario.document.floorLayoutId,
  );
  if (storedLayout === null) {
    return {
      ok: false,
      error: {
        code: "floor_layout_not_found",
        message: `Floor layout ${storedScenario.document.floorLayoutId} was not found.`,
      },
    };
  }
  return { ok: true, value: { storedScenario, storedLayout } };
}

function refusedSweepVariant(
  variant: Readonly<{
    variantId: string;
    label: string;
    demandScalePct: number;
  }>,
  staffCount: number,
  status: string,
  currency: string,
): KitchenScenarioSweepVariantResult {
  return {
    variantId: variant.variantId,
    label: variant.label,
    staffCount,
    demandScalePct: variant.demandScalePct,
    status,
    completedAtSeconds: 0,
    ordersCompleted: 0,
    ordersTotal: 0,
    lateOrders: 0,
    maxWaitSeconds: 0,
    producedPieces: 0,
    stockoutPieces: 0,
    predictedWastePieces: 0,
    workerUtilizationPct: 0,
    energyKwh: 0,
    estimatedImpactMinor: 0,
    currency,
    bottlenecks: [],
    verifiedNativeTasks: 0,
    unverifiedNativeTasks: 0,
    unverifiedBanner: null,
  };
}

/**
 * Plan 107 Phase 2: runs up to 16 scenario variants on the Tier-1 recorded
 * engine in one bounded request and returns a structured comparison matrix.
 */
export async function runCustomerScenarioSweep(
  input: Readonly<{
    env: Env;
    scope: OrganisationExecutionScope;
    actor: string;
    scenarioId: string;
    rawRequest: unknown;
    now?: number;
  }>,
): Promise<Result<KitchenScenarioSweepResponse, CustomerScenarioError>> {
  const parsedRequest: CustomerScenarioSweepRequest | null =
    parseCustomerScenarioSweepRequest(input.rawRequest);
  if (parsedRequest === null) {
    return {
      ok: false,
      error: {
        code: "customer_scenario_invalid",
        message:
          "Sweep request must specify 1 to 16 variants with unique variantId values.",
      },
    };
  }
  const loaded = await loadScenarioAndLayout(
    input.env,
    input.scope.database,
    input.scope.organisationId,
    input.scenarioId,
  );
  if (!loaded.ok) return loaded;
  const { storedScenario, storedLayout } = loaded.value;

  const now = input.now ?? Date.now();
  const { overview: costOverview } = await resolveOptionalCostOverview(
    input.env,
    input.scope,
    input.actor,
    now,
  );
  const summaryStore = r2PhysicsSummaryStore(
    input.env,
    input.scope.organisationId,
  );
  const rejectSchedule = buildRejectSchedule(
    storedScenario.document.calibration.rejectRatePct,
    storedScenario.document.calibration.seed,
  );

  const variantResults: KitchenScenarioSweepVariantResult[] = [];
  for (const variant of parsedRequest.variants) {
    const mutated = applySweepVariantToScenario(
      storedScenario.document,
      storedLayout.document,
      variant,
    );
    const compiled = await compileCustomerScenario(
      mutated.scenario,
      mutated.layout,
    );
    if (!compiled.ok) {
      variantResults.push(
        refusedSweepVariant(
          variant,
          mutated.scenario.staff.length,
          `refused:${compiled.message.slice(0, 80)}`,
          costOverview.currency,
        ),
      );
      continue;
    }

    const ran = await runRecordedSchedule(compiled.scenario, {
      summaryStore,
      horizonSeconds: mutated.scenario.shiftHorizonSeconds,
      inspectionOutcome: (_task, index) =>
        deterministicInspectionOutcome(rejectSchedule, index),
    });
    if (!ran.ok) {
      variantResults.push(
        refusedSweepVariant(
          variant,
          mutated.scenario.staff.length,
          `refused:${ran.error.kind}`,
          costOverview.currency,
        ),
      );
      continue;
    }

    const report = ran.value;
    const metrics = extractCostProjectionFromRun(
      mutated.scenario,
      mutated.layout,
      compiled.meta,
      report,
      costOverview,
    );

    variantResults.push({
      variantId: variant.variantId,
      label: variant.label,
      staffCount: mutated.scenario.staff.length,
      demandScalePct: variant.demandScalePct,
      status: report.status,
      completedAtSeconds: report.completedAtSeconds,
      ordersCompleted: report.ordersCompleted,
      ordersTotal: report.ordersTotal,
      lateOrders: metrics.lateOrderCount,
      maxWaitSeconds: metrics.maxWaitSeconds,
      producedPieces: metrics.producedPieces,
      stockoutPieces: metrics.projection.totalStockoutPieces,
      predictedWastePieces: metrics.projection.totalPredictedWastePieces,
      workerUtilizationPct: metrics.projection.workerUtilizationPct,
      energyKwh: metrics.projection.totalEnergyKwh,
      estimatedImpactMinor: metrics.projection.totalSimulatedImpactMinor,
      currency: metrics.projection.currency,
      bottlenecks: report.bottlenecks.slice(0, 5).map((b) => ({
        resource: b.resource,
        capacity: b.capacity,
        claimedShare: b.claimedShare,
        occupiedSeconds: b.occupiedSeconds,
      })),
      verifiedNativeTasks: report.verification.verifiedNativeTasks,
      unverifiedNativeTasks: report.verification.unverifiedNativeTasks,
      unverifiedBanner: report.verification.unverifiedBanner,
    });
  }

  return {
    ok: true,
    value: {
      ok: true,
      scenarioId: storedScenario.summary.scenarioId,
      scenarioTitle: storedScenario.summary.title,
      scenarioRevision: storedScenario.summary.currentRevision,
      layoutId: storedLayout.summary.layoutId,
      variants: variantResults,
    },
  };
}

/**
 * Projects a saved customer scenario's baseline Tier-1 run directly into Plan 86
 * Costs & margins (for the Simulated scenario overlay). It writes nothing.
 */
export async function projectCustomerScenarioToCosts(
  input: Readonly<{
    env: Env;
    scope: OrganisationExecutionScope;
    actor: string;
    scenarioId: string;
    now?: number;
  }>,
): Promise<
  Result<
    Readonly<{
      projection: SimulationCostProjection;
      /** `shop`: the prices of the shop. Else the projection has default prices. */
      prices: "shop" | "none" | "unavailable";
    }>,
    CustomerScenarioError
  >
> {
  const loaded = await loadScenarioAndLayout(
    input.env,
    input.scope.database,
    input.scope.organisationId,
    input.scenarioId,
  );
  if (!loaded.ok) return loaded;
  const { storedScenario, storedLayout } = loaded.value;
  const compiled = await compileCustomerScenario(
    storedScenario.document,
    storedLayout.document,
  );
  if (!compiled.ok) {
    return {
      ok: false,
      error: { code: "customer_scenario_invalid", message: compiled.message },
    };
  }
  const { prices, overview } = await resolveOptionalCostOverview(
    input.env,
    input.scope,
    input.actor,
    input.now ?? Date.now(),
  );
  const rejectSchedule = buildRejectSchedule(
    storedScenario.document.calibration.rejectRatePct,
    storedScenario.document.calibration.seed,
  );
  const ran = await runRecordedSchedule(compiled.scenario, {
    summaryStore: r2PhysicsSummaryStore(input.env, input.scope.organisationId),
    horizonSeconds: storedScenario.document.shiftHorizonSeconds,
    inspectionOutcome: (_task, index) =>
      deterministicInspectionOutcome(rejectSchedule, index),
  });
  if (!ran.ok) {
    return {
      ok: false,
      error: {
        code: "customer_scenario_invalid",
        message: `Simulation failed with ${ran.error.kind}.`,
      },
    };
  }
  const extracted = extractCostProjectionFromRun(
    storedScenario.document,
    storedLayout.document,
    compiled.meta,
    ran.value,
    overview,
  );
  return { ok: true, value: { projection: extracted.projection, prices } };
}
