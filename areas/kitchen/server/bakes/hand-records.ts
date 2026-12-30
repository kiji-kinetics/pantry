import {
  HAND_BAKE_FRESH_MS,
  type BakeHandRecordView,
} from "@kiji-kinetics/kitchen-control-api";
import type { OrganisationDatabase } from "@kiji-kinetics/kernel/database-handles";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import type { BakeDeciderRole } from "./records";

export type BakeHandState = BakeHandRecordView["state"];

export type UnsettledHandState = "recording" | "correcting" | "undoing";

export type BakeHandRecord = Readonly<
  BakeHandRecordView & {
    stockLocationId: string;
  }
>;

type HandRow = Readonly<{
  record_id: string;
  inventory_item_id: string;
  product_name: string;
  stock_location_id: string;
  state: BakeHandState;
  planned_pieces: number;
  good_pieces: number;
  target_pieces: number;
  revision: number;
  recorded_by: string;
  recorded_role: BakeDeciderRole;
  recorded_at: number;
  changed_by: string;
  changed_at: number;
  stock_receipt_id: string | null;
  undone_by: string | null;
  undone_at: number | null;
}>;

const COLUMNS = `record_id, inventory_item_id, product_name, stock_location_id,
  state, planned_pieces, good_pieces, target_pieces, revision, recorded_by,
  recorded_role, recorded_at, changed_by, changed_at, stock_receipt_id,
  undone_by, undone_at`;
const UNSETTLED = `state IN ('recording', 'correcting', 'undoing')`;
const blocks = (since: "?" | "?11"): string => `(${UNSETTLED}
  OR (state = 'recorded'
    AND CASE revision WHEN 1 THEN changed_at ELSE recorded_at END > ${since}))`;

function fromRow(row: HandRow): BakeHandRecord {
  return {
    recordId: row.record_id,
    inventoryItemId: row.inventory_item_id,
    productName: row.product_name,
    stockLocationId: row.stock_location_id,
    state: row.state,
    plannedPieces: row.planned_pieces,
    goodPieces: row.good_pieces,
    targetPieces: row.target_pieces,
    revision: row.revision,
    recordedBy: row.recorded_by,
    recordedRole: row.recorded_role,
    recordedAt: row.recorded_at,
    changedBy: row.changed_by,
    changedAt: row.changed_at,
    stockReceiptId: row.stock_receipt_id,
    undone:
      row.undone_by === null || row.undone_at === null
        ? null
        : { by: row.undone_by, at: row.undone_at },
  };
}

export function handRecordView(record: BakeHandRecord): BakeHandRecordView {
  const { stockLocationId: _location, ...view } = record;
  return view;
}

export function isUnsettled(state: BakeHandState): state is UnsettledHandState {
  return state === "recording" || state === "correcting" || state === "undoing";
}

export async function readHandRecord(
  db: OrganisationDatabase,
  organisationId: OrganisationId,
  recordId: string,
): Promise<BakeHandRecord | null> {
  const row = await db
    .prepare(
      `SELECT ${COLUMNS} FROM bake_hand_record
        WHERE organisation_id = ? AND record_id = ?`,
    )
    .bind(organisationId, recordId)
    .first<HandRow>();
  return row === null ? null : fromRow(row);
}

export async function listHandRecords(
  db: OrganisationDatabase,
  organisationId: OrganisationId,
  since: number,
): Promise<readonly BakeHandRecord[]> {
  const rows = await db
    .prepare(
      `SELECT ${COLUMNS} FROM bake_hand_record
        WHERE organisation_id = ?1 AND recorded_at >= ?2
       UNION
       SELECT ${COLUMNS} FROM bake_hand_record
        WHERE organisation_id = ?1 AND ${UNSETTLED}
        ORDER BY recorded_at DESC, record_id LIMIT 200`,
    )
    .bind(organisationId, since)
    .all<HandRow>();
  return rows.results.map(fromRow);
}

export type HandBakeYield = Readonly<{
  inventoryItemId: string;
  goodPieces: number;
  wastedPieces: number;
  recordedAt: number;
}>;

export async function readHandBakeYields(
  db: OrganisationDatabase,
  organisationId: string,
  since: number,
): Promise<readonly HandBakeYield[]> {
  const rows = await db
    .prepare(
      `SELECT inventory_item_id, good_pieces, recorded_at,
              MAX(planned_pieces - good_pieces, 0) AS wasted_pieces
         FROM bake_hand_record
        WHERE organisation_id = ? AND recorded_at >= ?
          AND state IN ('recorded', 'correcting', 'undoing')`,
    )
    .bind(organisationId, since)
    .all<{
      inventory_item_id: string;
      good_pieces: number;
      wasted_pieces: number;
      recorded_at: number;
    }>();
  return rows.results.map((row) => ({
    inventoryItemId: row.inventory_item_id,
    goodPieces: row.good_pieces,
    wastedPieces: row.wasted_pieces,
    recordedAt: row.recorded_at,
  }));
}

export type HandRecordDraft = Readonly<{
  recordId: string;
  inventoryItemId: string;
  productName: string;
  stockLocationId: string;
  plannedPieces: number;
  targetPieces: number;
  by: string;
  role: BakeDeciderRole;
  at: number;
}>;

export async function readBlockingHandRecord(
  db: OrganisationDatabase,
  organisationId: OrganisationId,
  inventoryItemId: string,
  now: number,
): Promise<BakeHandRecord | null> {
  const row = await db
    .prepare(
      `SELECT ${COLUMNS} FROM bake_hand_record
        WHERE organisation_id = ? AND inventory_item_id = ? AND ${blocks("?")}
        ORDER BY recorded_at DESC LIMIT 1`,
    )
    .bind(organisationId, inventoryItemId, now - HAND_BAKE_FRESH_MS)
    .first<HandRow>();
  return row === null ? null : fromRow(row);
}

export async function insertHandRecord(
  db: OrganisationDatabase,
  organisationId: OrganisationId,
  draft: HandRecordDraft,
): Promise<boolean> {
  const result = await db
    .prepare(
      `INSERT INTO bake_hand_record (
         organisation_id, record_id, inventory_item_id, product_name,
         stock_location_id, state, planned_pieces, good_pieces, target_pieces,
         revision, recorded_by, recorded_role, recorded_at, changed_by,
         changed_at)
       SELECT ?1, ?2, ?3, ?4, ?5, 'recording', ?6, 0, ?7, 1, ?8, ?9, ?10, ?8, ?10
        WHERE NOT EXISTS (
          SELECT 1 FROM bake_hand_record
           WHERE organisation_id = ?1 AND inventory_item_id = ?3
             AND ${blocks("?11")})
       ON CONFLICT (organisation_id, record_id) DO NOTHING`,
    )
    .bind(
      organisationId,
      draft.recordId,
      draft.inventoryItemId,
      draft.productName,
      draft.stockLocationId,
      draft.plannedPieces,
      draft.targetPieces,
      draft.by,
      draft.role,
      draft.at,
      draft.at - HAND_BAKE_FRESH_MS,
    )
    .run();
  return (result.meta.changes ?? 0) > 0;
}

export async function writeHandIntent(
  db: OrganisationDatabase,
  organisationId: OrganisationId,
  record: BakeHandRecord,
  intent: Readonly<{
    state: "correcting" | "undoing";
    targetPieces: number;
    by: string;
    at: number;
  }>,
): Promise<BakeHandRecord | null> {
  const result = await db
    .prepare(
      `UPDATE bake_hand_record
          SET state = ?, target_pieces = ?, revision = revision + 1,
              changed_by = ?, changed_at = ?
        WHERE organisation_id = ? AND record_id = ? AND state = 'recorded'
          AND revision = ?`,
    )
    .bind(
      intent.state,
      intent.targetPieces,
      intent.by,
      intent.at,
      organisationId,
      record.recordId,
      record.revision,
    )
    .run();
  return (result.meta.changes ?? 0) === 0
    ? null
    : {
        ...record,
        state: intent.state,
        targetPieces: intent.targetPieces,
        revision: record.revision + 1,
        changedBy: intent.by,
        changedAt: intent.at,
      };
}

export type HandIntentEnd =
  | Readonly<{ state: "recorded" | "undone"; receiptId: string | null }>
  | Readonly<{ state: "refused" }>
  | Readonly<{ state: "withdrawn" }>;

export async function writeHandEnd(
  db: OrganisationDatabase,
  organisationId: OrganisationId,
  record: BakeHandRecord,
  end: HandIntentEnd,
  at: number,
): Promise<void> {
  const from = [organisationId, record.recordId, record.state, record.revision];
  const WHERE = `WHERE organisation_id = ? AND record_id = ? AND state = ?
    AND revision = ?`;
  switch (end.state) {
    case "recorded":
      await db
        .prepare(
          `UPDATE bake_hand_record
              SET state = 'recorded', good_pieces = target_pieces,
                  stock_receipt_id = COALESCE(?, stock_receipt_id),
                  changed_at = ? ${WHERE}`,
        )
        .bind(end.receiptId, at, ...from)
        .run();
      return;
    case "undone":
      await db
        .prepare(
          `UPDATE bake_hand_record
              SET state = 'undone', good_pieces = 0,
                  stock_receipt_id = COALESCE(?, stock_receipt_id),
                  changed_at = ?, undone_by = changed_by, undone_at = ? ${WHERE}`,
        )
        .bind(end.receiptId, at, at, ...from)
        .run();
      return;
    case "refused":
      await db
        .prepare(
          `UPDATE bake_hand_record SET state = 'refused', changed_at = ? ${WHERE}`,
        )
        .bind(at, ...from)
        .run();
      return;
    case "withdrawn":
      await db
        .prepare(
          `UPDATE bake_hand_record
              SET state = 'recorded', target_pieces = good_pieces,
                  changed_at = ? ${WHERE}`,
        )
        .bind(at, ...from)
        .run();
  }
}
