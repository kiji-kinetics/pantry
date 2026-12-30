import {
  parseFloorLayoutDocument,
  type FloorLayoutDocument,
} from "@kiji-kinetics/bakery-model/bakery-floor-layout";
import { KITCHEN_SCENARIO_TEXTS } from "@kiji-kinetics/control-api/texts/kitchen-scenarios";
import type { KitchenFloorLayoutSummary } from "@kiji-kinetics/kitchen-control-api";
import type { OrganisationDatabase } from "@kiji-kinetics/kernel/database-handles";
import type { Env } from "@kiji-kinetics/kernel/env";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import type { Result } from "@kiji-kinetics/kernel/result";
import { canonicalJson, sha256Hex } from "@kiji-kinetics/std";

/**
 * Plan 107 (Phase 2): Tenant floor layouts backed by regional D1
 * (`kitchen_floor_layout`) and content-addressed R2 (`bakery-layouts/<orgId>/<digest>`).
 * Registered in `KITCHEN_PURGE_ENTRIES` and `PURGE_R2_PREFIXES`.
 */

// Each refusal that the Simulator shows has its Japanese in
// `KITCHEN_SCENARIO_TEXTS` (Plan 101). The mark changes no text.
const kitchenScenarioText = KITCHEN_SCENARIO_TEXTS.text;

const MAX_FLOOR_LAYOUT_BYTES = 512 * 1024;
const LAYOUT_ID_PATTERN = /^[a-z0-9][a-z0-9-]{0,127}$/u;

function bakeryLayoutPrefix(organisationId: OrganisationId): string {
  return `bakery-layouts/${encodeURIComponent(organisationId)}/`;
}

type LayoutRow = Readonly<{
  layout_id: string;
  location_id: string;
  title: string;
  current_revision: number;
  current_digest: string;
  updated_by: string;
  updated_at: number;
}>;

function mapSummary(row: LayoutRow): KitchenFloorLayoutSummary {
  return {
    layoutId: row.layout_id,
    locationId: row.location_id,
    title: row.title,
    currentRevision: row.current_revision,
    currentDigest: row.current_digest,
    updatedBy: row.updated_by,
    updatedAt: row.updated_at,
  };
}

export async function listFloorLayouts(
  db: OrganisationDatabase,
  organisationId: OrganisationId,
  locationId: string | null = null,
): Promise<readonly KitchenFloorLayoutSummary[]> {
  const query =
    locationId !== null
      ? db
          .prepare(
            `SELECT layout_id, location_id, title, current_revision, current_digest, updated_by, updated_at
               FROM kitchen_floor_layout
              WHERE organisation_id = ? AND location_id = ?
              ORDER BY updated_at DESC, layout_id ASC
              LIMIT 200`,
          )
          .bind(organisationId, locationId)
      : db
          .prepare(
            `SELECT layout_id, location_id, title, current_revision, current_digest, updated_by, updated_at
               FROM kitchen_floor_layout
              WHERE organisation_id = ?
              ORDER BY updated_at DESC, layout_id ASC
              LIMIT 200`,
          )
          .bind(organisationId);
  const rows = await query.all<LayoutRow>();
  return rows.results.map(mapSummary);
}

export type StoredFloorLayout = Readonly<{
  summary: KitchenFloorLayoutSummary;
  document: FloorLayoutDocument;
}>;

export async function readFloorLayout(
  env: Pick<Env, "ARCHIVE">,
  db: OrganisationDatabase,
  organisationId: OrganisationId,
  layoutId: string,
): Promise<StoredFloorLayout | null> {
  if (!LAYOUT_ID_PATTERN.test(layoutId)) return null;
  const row = await db
    .prepare(
      `SELECT layout_id, location_id, title, current_revision, current_digest, updated_by, updated_at
         FROM kitchen_floor_layout
        WHERE organisation_id = ? AND layout_id = ?`,
    )
    .bind(organisationId, layoutId)
    .first<LayoutRow>();
  if (row === null) return null;
  const object = await env.ARCHIVE.get(
    bakeryLayoutPrefix(organisationId) + row.current_digest,
  );
  if (object === null) {
    throw new Error(`Floor layout body missing for ${layoutId}.`);
  }
  const content = await object.text();
  if ((await sha256Hex(content)) !== row.current_digest) {
    throw new Error(`Floor layout body digest mismatch for ${layoutId}.`);
  }
  const parsed = parseFloorLayoutDocument(JSON.parse(content));
  if (!parsed.ok) {
    throw new Error(`Stored floor layout ${layoutId} is invalid.`);
  }
  return { summary: mapSummary(row), document: parsed.value };
}

/** A save. `changed` false: the store had this document, and no revision is new. */
export type SavedFloorLayout = StoredFloorLayout &
  Readonly<{ changed: boolean }>;

export type FloorLayoutSaveError = Readonly<{
  code: "floor_layout_invalid" | "floor_layout_stale";
  message: string;
}>;

export type FloorLayoutDeleteError = Readonly<{
  code: "floor_layout_not_found" | "floor_layout_stale" | "floor_layout_in_use";
  message: string;
}>;

/**
 * Deletes one floor layout at the revision that the caller saw: its row and
 * the body of its current revision. A layout that a saved scenario names is
 * refused, with the titles of those scenarios, so no scenario points at a
 * floor that is gone. A job that checked the layout keeps its recording.
 */
export async function deleteFloorLayout(
  env: Pick<Env, "ARCHIVE">,
  db: OrganisationDatabase,
  organisationId: OrganisationId,
  layoutId: string,
  expectedRevision: number,
): Promise<
  Result<
    Readonly<{ summary: KitchenFloorLayoutSummary }>,
    FloorLayoutDeleteError
  >
> {
  const notFound = {
    ok: false,
    error: {
      code: "floor_layout_not_found",
      message: kitchenScenarioText("Floor layout {layoutId} was not found.", {
        layoutId,
      }),
    },
  } as const;
  if (!LAYOUT_ID_PATTERN.test(layoutId)) return notFound;
  const row = await db
    .prepare(
      `SELECT layout_id, location_id, title, current_revision, current_digest, updated_by, updated_at
         FROM kitchen_floor_layout
        WHERE organisation_id = ? AND layout_id = ?`,
    )
    .bind(organisationId, layoutId)
    .first<LayoutRow>();
  if (row === null) return notFound;
  if (row.current_revision !== expectedRevision) {
    return {
      ok: false,
      error: {
        code: "floor_layout_stale",
        message: kitchenScenarioText(
          "Floor layout {layoutId} changed (expected revision {expected}, current {current}).",
          {
            layoutId,
            expected: String(expectedRevision),
            current: row.current_revision,
          },
        ),
      },
    };
  }
  const users = await db
    .prepare(
      `SELECT title FROM kitchen_scenario
        WHERE organisation_id = ? AND layout_id = ?
        ORDER BY title LIMIT 4`,
    )
    .bind(organisationId, layoutId)
    .all<Readonly<{ title: string }>>();
  if (users.results.length > 0) {
    const titles = users.results.slice(0, 3).map((user) => user.title);
    return {
      ok: false,
      error: {
        code: "floor_layout_in_use",
        message: kitchenScenarioText(
          titles.length === 1
            ? "Floor layout {layoutId} is used by the scenario {titles}."
            : users.results.length > 3
              ? "Floor layout {layoutId} is used by the scenarios {titles} and others."
              : "Floor layout {layoutId} is used by the scenarios {titles}.",
          { layoutId, titles: titles.join(", ") },
        ),
      },
    };
  }
  const deleted = await db
    .prepare(
      `DELETE FROM kitchen_floor_layout
        WHERE organisation_id = ? AND layout_id = ? AND current_revision = ?`,
    )
    .bind(organisationId, layoutId, expectedRevision)
    .run();
  if ((deleted.meta?.changes ?? 0) === 0) {
    return {
      ok: false,
      error: {
        code: "floor_layout_stale",
        message: kitchenScenarioText(
          "Floor layout {layoutId} changed concurrently.",
          { layoutId },
        ),
      },
    };
  }
  // The body is addressed by its digest, and the digest covers the layout id,
  // so no other layout names it.
  await env.ARCHIVE.delete(
    bakeryLayoutPrefix(organisationId) + row.current_digest,
  );
  return { ok: true, value: { summary: mapSummary(row) } };
}

export async function saveFloorLayout(
  env: Pick<Env, "ARCHIVE">,
  db: OrganisationDatabase,
  organisationId: OrganisationId,
  rawDocument: unknown,
  expectedRevision: number | null,
  actor: string,
  now: number,
): Promise<Result<SavedFloorLayout, FloorLayoutSaveError>> {
  const parsed = parseFloorLayoutDocument(rawDocument);
  if (!parsed.ok) {
    return {
      ok: false,
      error: { code: "floor_layout_invalid", message: parsed.message },
    };
  }
  const document = parsed.value;
  const serialized = canonicalJson(document);
  if (
    new TextEncoder().encode(serialized).byteLength > MAX_FLOOR_LAYOUT_BYTES
  ) {
    return {
      ok: false,
      error: {
        code: "floor_layout_invalid",
        message: kitchenScenarioText(
          "Floor layout exceeds the 512 KiB size limit.",
        ),
      },
    };
  }
  const digest = await sha256Hex(serialized);

  const existing = await db
    .prepare(
      `SELECT layout_id, location_id, title, current_revision, current_digest, updated_by, updated_at
         FROM kitchen_floor_layout
        WHERE organisation_id = ? AND layout_id = ?`,
    )
    .bind(organisationId, document.layoutId)
    .first<LayoutRow>();

  if (existing === null) {
    if (expectedRevision !== null) {
      return {
        ok: false,
        error: {
          code: "floor_layout_stale",
          message: kitchenScenarioText(
            "Floor layout {layoutId} does not exist yet.",
            { layoutId: document.layoutId },
          ),
        },
      };
    }
    await env.ARCHIVE.put(
      bakeryLayoutPrefix(organisationId) + digest,
      serialized,
      {
        httpMetadata: { contentType: "application/json; charset=utf-8" },
      },
    );
    const inserted = await db
      .prepare(
        `INSERT OR IGNORE INTO kitchen_floor_layout (
           organisation_id, location_id, layout_id, title,
           current_revision, current_digest, updated_by, updated_at
         ) VALUES (?, ?, ?, ?, 1, ?, ?, ?)`,
      )
      .bind(
        organisationId,
        document.locationId,
        document.layoutId,
        document.title,
        digest,
        actor,
        now,
      )
      .run();
    if ((inserted.meta?.changes ?? 0) === 0) {
      return {
        ok: false,
        error: {
          code: "floor_layout_stale",
          message: kitchenScenarioText(
            "Floor layout {layoutId} was created concurrently.",
            { layoutId: document.layoutId },
          ),
        },
      };
    }
    return {
      ok: true,
      value: {
        summary: {
          layoutId: document.layoutId,
          locationId: document.locationId,
          title: document.title,
          currentRevision: 1,
          currentDigest: digest,
          updatedBy: actor,
          updatedAt: now,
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
        code: "floor_layout_stale",
        message: kitchenScenarioText(
          "Floor layout {layoutId} changed (expected revision {expected}, current {current}).",
          {
            layoutId: document.layoutId,
            expected: String(expectedRevision),
            current: existing.current_revision,
          },
        ),
      },
    };
  }

  // The same document again writes nothing: no revision is new.
  if (existing.current_digest === digest)
    return {
      ok: true,
      value: { summary: mapSummary(existing), document, changed: false },
    };

  await env.ARCHIVE.put(
    bakeryLayoutPrefix(organisationId) + digest,
    serialized,
    {
      httpMetadata: { contentType: "application/json; charset=utf-8" },
    },
  );
  const nextRevision = existing.current_revision + 1;
  const updated = await db
    .prepare(
      `UPDATE kitchen_floor_layout
          SET location_id = ?, title = ?, current_revision = ?,
              current_digest = ?, updated_by = ?, updated_at = ?
        WHERE organisation_id = ? AND layout_id = ? AND current_revision = ?`,
    )
    .bind(
      document.locationId,
      document.title,
      nextRevision,
      digest,
      actor,
      now,
      organisationId,
      document.layoutId,
      existing.current_revision,
    )
    .run();
  if ((updated.meta?.changes ?? 0) === 0) {
    return {
      ok: false,
      error: {
        code: "floor_layout_stale",
        message: kitchenScenarioText(
          "Floor layout {layoutId} changed concurrently.",
          { layoutId: document.layoutId },
        ),
      },
    };
  }

  return {
    ok: true,
    value: {
      summary: {
        layoutId: document.layoutId,
        locationId: document.locationId,
        title: document.title,
        currentRevision: nextRevision,
        currentDigest: digest,
        updatedBy: actor,
        updatedAt: now,
      },
      document,
      changed: true,
    },
  };
}
