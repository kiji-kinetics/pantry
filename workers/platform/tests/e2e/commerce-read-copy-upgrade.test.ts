import { runInDurableObject } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { expect, it, vi, type TestContext } from "vitest";
import { requireActiveOrganisationActor } from "@kiji-kinetics/actor-runtime/actors/actor-router";
import { ensureCreatedOrganisationActor } from "@kiji-kinetics/agent/control/organisation-runtime";
import {
  parseOrganisationId,
  type OrganisationId,
} from "@kiji-kinetics/kernel/ids";
import {
  commerceClient,
  commerceWorkspace,
  connectCommerceFixture,
  drainCommerceFeed,
} from "./commerce-support";
import { organisationDatabase } from "./organisation-database";
import { PlanJourney } from "./production-plan-support";

declare module "vitest" {
  interface TaskMeta {
    commerceReadCopyUpgrade?: Record<string, unknown>;
  }
}

/** The Organisation Actor schema of the Platform before Refactor 19 step 5. */
const SCHEMA_BEFORE = 10;
/** The end of the native id of the cue that the Platform before did not send. */
const UNSENT = ":unsent";

/** What the Platform before step 5 kept of the shop: tables, then views. */
const READ_COPY_TABLES = [
  "commerce_projection",
  "commerce_projection_tombstone",
  "commerce_projection_watermark",
  "commerce_projection_sync",
  "commerce_projection_relation_text",
  "commerce_event_receipt",
  "commerce_delivery_receipt",
  "commerce_lab_state",
  "commerce_relationship_relation_index",
  "commerce_entity_attribute_relation_index",
  "shopify_location_observation",
] as const;
/** The tables of the copy other than the records and their search text. */
const RECEIPT_TABLES = READ_COPY_TABLES.filter(
  (table) =>
    table !== "commerce_projection" &&
    table !== "commerce_projection_relation_text",
);
const READ_COPY_VIEWS = [
  "commerce_entity",
  "commerce_relationship_relation",
  "commerce_entity_attribute_relation",
] as const;

it(
  "opens an Organisation Actor that holds the read copy of the shop at the new schema, and sends its unsent cue",
  { timeout: 180_000 },
  readCopyUpgradeJourney,
);

/**
 * Refactor 19 step 5. The Platform before this step kept a read copy of the
 * shop's records in the Organisation Actor. A café's Actor still holds that
 * copy, and a low-stock cue that it recorded and did not send yet. The
 * Platform of step 5 wakes the Actor: the copy, its views and the versions of
 * its schema plans are gone, the counter pieces of the copy stay for the bake
 * levels of Kitchen, the unsent cue is kept and the next drain of the feed
 * sends it, and the next low-stock crossing of the shop makes a new cue.
 * The registry still names the schema of the Platform before, as production
 * does until an operator advances it.
 */
async function readCopyUpgradeJourney({ task }: TestContext): Promise<void> {
  const owner = await commerceClient(`upgrade-owner-${crypto.randomUUID()}`);
  const organisationId = await commerceWorkspace(owner, "Upgrade café");
  const parsedOrganisationId = parseOrganisationId(organisationId);
  if (!parsedOrganisationId.ok) throw new Error("invalid organisation id");
  await ensureCreatedOrganisationActor({
    env,
    organisationId,
    now: Date.now(),
  });
  const merchantId = `merchant_upgrade_${crypto.randomUUID().replaceAll("-", "")}`;
  await connectCommerceFixture(
    organisationId,
    owner.identity.userId,
    merchantId,
  );
  const shop = new PlanJourney(organisationId, merchantId, owner.session);
  const provisioned = await shop.native.provisionDemo({
    schemaVersion: "commerce.provision-demo.v2",
    externalReference: organisationId,
    merchantId,
    profile: "cafe_patisserie",
    createdAt: new Date().toISOString(),
  });
  expect(provisioned.ok, JSON.stringify(provisioned)).toBe(true);
  await drained(organisationId);

  // 1. Staff count the oat milk below its reorder point. The drain records
  //    one low-stock cue and sends it, and the cue queue settles it.
  await shop.countOatMilk(7_000);
  await drained(organisationId);
  const organisation = await organisationActor(parsedOrganisationId.value);
  const [sent] = await settledCues(organisation, 1, "step 1");
  if (sent === undefined) throw new Error("no low-stock cue");

  // 2. The Actor goes back to what the Platform before step 5 left: the read
  //    copy with its rows and views, the plan versions of that copy, and the
  //    outbox with the lab's column and one more cue that it recorded and
  //    did not send. The registry and the Actor's activation name the schema
  //    before.
  const before = await runInDurableObject(organisation, restoreReadCopy);
  expect(before).toMatchObject({
    readCopy: [...READ_COPY_TABLES, ...READ_COPY_VIEWS].sort(),
    plans: [
      { key: "commerce_projection", value: 17 },
      { key: "commerce_query", value: 5 },
    ],
    counterMemory: null,
  });
  expect(before.outboxColumns).toContain("lab_run_id");
  await organisationDatabase(organisationId)
    .prepare(
      `UPDATE durable_object_registry SET schema_version = ?
       WHERE organisation_id = ? AND object_kind = 'organisation'`,
    )
    .bind(SCHEMA_BEFORE, organisationId)
    .run();
  await expect(runInDurableObject(organisation, stopActor)).rejects.toThrow();

  // 3. The next drain wakes the Actor on the new Platform. It finds no new
  //    event of the shop and sends the unsent cue, and the cue queue settles
  //    it. The cue that was sent before stays as it was.
  expect(await drained(organisationId)).toMatchObject({
    acknowledged: 0,
    replayed: 0,
  });
  const woken = await organisationActor(parsedOrganisationId.value);
  const after = await runInDurableObject(woken, readSchema);
  expect(after).toEqual({
    readCopy: [],
    plans: [{ key: "commerce_cue", value: 1 }],
    outboxColumns: [
      "organisation_id",
      "native_id",
      "event_id",
      "integration_account_id",
      "event_type",
      "fact_json",
      "event_json",
      "state",
      "created_at",
      "enqueued_at",
    ],
    // The counter pieces of the copy, so that the next sale of the croissants
    // still has the pieces before it. The flour is not counted in pieces.
    counterMemory: [
      {
        inventoryItemId: "commerce:shop:inventory_croissant",
        locationId: "commerce:shop:location_counter",
        positionRevision: 4,
        pieces: 5,
      },
    ],
  });
  const kept = await settledCues(woken, 2, "step 3");
  expect(kept).toContainEqual(sent);
  expect(kept).toContainEqual({
    ...sent,
    nativeId: `${sent.nativeId}${UNSENT}`,
    enqueuedAt: expect.any(Number),
  });

  // 4. The oat milk is refilled and then counted low again: a new crossing
  //    makes a third cue, and the cues before stay as they were.
  await shop.countOatMilk(9_000);
  await drained(organisationId);
  await shop.countOatMilk(7_000);
  await drained(organisationId);
  const cues = await settledCues(woken, 3, "step 4");
  for (const cue of kept) expect(cues).toContainEqual(cue);

  task.meta.commerceReadCopyUpgrade = {
    registrySchema: SCHEMA_BEFORE,
    before,
    after,
    cues: cues.map((cue) => ({
      eventType: cue.eventType,
      state: cue.state,
      settled: cue.settled === 1,
    })),
  };
}

/** A stub of the Organisation Actor; a stopped Actor needs a new one. */
function organisationActor(organisationId: OrganisationId) {
  return requireActiveOrganisationActor({
    env,
    organisationId,
    now: Date.now(),
  });
}

async function drained(organisationId: string) {
  const run = await drainCommerceFeed(organisationId);
  expect(run, JSON.stringify(run)).toMatchObject({
    kind: "drained",
    rejected: 0,
  });
  return run;
}

type CueRow = Readonly<{
  nativeId: string;
  eventType: string;
  state: string;
  createdAt: number;
  enqueuedAt: number | null;
  settled: number;
}>;

/** The cues of the outbox, once the cue queue has settled `count` of them. */
async function settledCues(
  organisation: DurableObjectStub,
  count: number,
  step: string,
): Promise<CueRow[]> {
  return vi.waitFor(
    async () => {
      const cues = await runInDurableObject(organisation, readCues);
      expect(cues).toHaveLength(count);
      for (const cue of cues)
        expect(cue, `${step} ${JSON.stringify(cues)}`).toMatchObject({
          state: "enqueued",
          settled: 1,
        });
      return cues;
    },
    { timeout: 30_000, interval: 200 },
  );
}

function readCues(_actor: unknown, state: DurableObjectState): CueRow[] {
  return state.storage.sql
    .exec<CueRow>(
      `SELECT outbox.native_id AS nativeId, outbox.event_type AS eventType,
              outbox.state, outbox.created_at AS createdAt,
              outbox.enqueued_at AS enqueuedAt,
              EXISTS (
                SELECT 1 FROM commerce_cue_settlement AS settlement
                WHERE settlement.organisation_id = outbox.organisation_id
                  AND settlement.native_id = outbox.native_id
              ) AS settled
       FROM commerce_cue_outbox AS outbox
       ORDER BY outbox.created_at, outbox.native_id`,
    )
    .toArray();
}

/**
 * The storage of an Organisation Actor from before step 5, made from the
 * current one. Answers the tables, views and plan versions that it holds.
 */
function restoreReadCopy(_actor: unknown, state: DurableObjectState) {
  const sql = state.storage.sql;
  sql.exec(`CREATE TABLE commerce_projection (
    organisation_id TEXT NOT NULL, projection_kind TEXT NOT NULL,
    canonical_id TEXT NOT NULL, integration_account_id TEXT NOT NULL,
    revision INTEGER NOT NULL, updated_at INTEGER NOT NULL,
    projection_json TEXT NOT NULL, lab_run_id TEXT,
    PRIMARY KEY (organisation_id, projection_kind, canonical_id))`);
  sql.exec(`CREATE TABLE commerce_projection_relation_text (
    organisation_id TEXT NOT NULL, projection_kind TEXT NOT NULL,
    canonical_id TEXT NOT NULL, display_name_folded TEXT,
    search_text_folded TEXT)`);
  for (const table of RECEIPT_TABLES)
    sql.exec(`CREATE TABLE ${table} (organisation_id TEXT, payload TEXT)`);
  sql.exec(`CREATE VIEW commerce_entity AS
    SELECT projection.integration_account_id AS merchant_id,
           projection.canonical_id AS entity_id,
           relation_text.display_name_folded
      FROM commerce_projection AS projection
      LEFT JOIN commerce_projection_relation_text AS relation_text
        ON relation_text.canonical_id = projection.canonical_id`);
  sql.exec(`CREATE VIEW commerce_relationship_relation AS
    SELECT organisation_id, payload FROM commerce_relationship_relation_index`);
  sql.exec(`CREATE VIEW commerce_entity_attribute_relation AS
    SELECT organisation_id, payload FROM commerce_entity_attribute_relation_index`);
  const organisationId = sql
    .exec<{ organisationId: string }>(
      "SELECT organisation_id AS organisationId FROM commerce_cue_outbox LIMIT 1",
    )
    .one().organisationId;
  sql.exec(
    `INSERT INTO commerce_projection VALUES (?, 'product', 'commerce:shop:oat_latte',
       'account', 3, 1, '{"projection":{"title":"Oat latte"}}', NULL)`,
    organisationId,
  );
  for (const [item, revision, available] of [
    ["croissant", 4, { amount: 5, scale: 0, unit: "each" }],
    ["flour", 9, { amount: 2_500, scale: 0, unit: "gram" }],
  ] as const)
    sql.exec(
      `INSERT INTO commerce_projection VALUES (?, 'inventory_position', ?,
         'account', ?, 1, ?, NULL)`,
      organisationId,
      `commerce:shop:position_${item}`,
      revision,
      JSON.stringify({
        projection: {
          inventoryItemId: `commerce:shop:inventory_${item}`,
          locationId: "commerce:shop:location_counter",
          balance: { available },
        },
      }),
    );
  sql.exec(
    `INSERT INTO commerce_projection_relation_text VALUES (?, 'product',
       'commerce:shop:oat_latte', 'oat latte', 'oat latte')`,
    organisationId,
  );
  for (const table of RECEIPT_TABLES)
    sql.exec(`INSERT INTO ${table} VALUES (?, '{}')`, organisationId);
  sql.exec("ALTER TABLE commerce_cue_outbox ADD COLUMN lab_run_id TEXT");
  sql.exec(
    `INSERT INTO commerce_cue_outbox (
       organisation_id, native_id, event_id, integration_account_id,
       event_type, fact_json, event_json, state, created_at, enqueued_at,
       lab_run_id
     )
     SELECT organisation_id, native_id || ?1, event_id, integration_account_id,
            event_type, fact_json,
            json_set(event_json, '$.nativeId', native_id || ?1), 'pending',
            created_at, NULL, NULL
     FROM commerce_cue_outbox`,
    UNSENT,
  );
  sql.exec("DROP TABLE bake_counter_memory");
  sql.exec("DELETE FROM do_schema_meta WHERE key = 'commerce_cue'");
  sql.exec("DELETE FROM do_schema_migration WHERE key = 'commerce_cue'");
  sql.exec(
    "INSERT INTO do_schema_meta (key, value) VALUES ('commerce_projection', 17), ('commerce_query', 5)",
  );
  sql.exec(
    "UPDATE state_object_activation SET schema_version = ?",
    SCHEMA_BEFORE,
  );
  return readSchema(_actor, state);
}

function stopActor(_actor: unknown, state: DurableObjectState): void {
  state.abort("the Platform of step 5 replaces the Platform before it");
}

function readSchema(_actor: unknown, state: DurableObjectState) {
  const sql = state.storage.sql;
  const names = [...READ_COPY_TABLES, ...READ_COPY_VIEWS];
  return {
    readCopy: sql
      .exec<{ name: string }>(
        `SELECT name FROM sqlite_master
         WHERE name IN (${names.map(() => "?").join(", ")}) ORDER BY name`,
        ...names,
      )
      .toArray()
      .map((row) => row.name),
    plans: sql
      .exec<{ key: string; value: number }>(
        `SELECT key, value FROM do_schema_meta
         WHERE key IN ('commerce_cue', 'commerce_projection', 'commerce_query')
         ORDER BY key`,
      )
      .toArray(),
    outboxColumns: sql
      .exec<{ name: string }>(
        "SELECT name FROM pragma_table_info('commerce_cue_outbox') ORDER BY cid",
      )
      .toArray()
      .map((row) => row.name),
    counterMemory:
      sql
        .exec(
          "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'bake_counter_memory'",
        )
        .toArray().length === 1
        ? sql
            .exec(
              `SELECT inventory_item_id AS inventoryItemId,
                      location_id AS locationId,
                      position_revision AS positionRevision, pieces
               FROM bake_counter_memory ORDER BY inventory_item_id`,
            )
            .toArray()
        : null,
  };
}
