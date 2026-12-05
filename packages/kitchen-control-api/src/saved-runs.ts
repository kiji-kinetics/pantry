import { Type, type Static, type TSchema } from "typebox";
import { Value } from "typebox/value";

/**
 * The shapes of a saved Kitchen run and its artifacts (Refactor 18, step 19;
 * F40). The control routes of the platform reply with them, and the Portal
 * reads each reply with them.
 */

/** A stored run: a run file of 16 MiB of recordings and 64 KiB of state, and its name. */
export const MAX_RUN_SNAPSHOT_BYTES = 16 * 1024 * 1024 + 65_536 + 1024;
const MAX_RUN_PAGE = 25;
const MAX_CURSOR = 2048;

const Sha256 = Type.String({ pattern: "^[a-f0-9]{64}$" });

// Lengths in UTF-16 code units, as the Portal and the routes measured them.
const lengthBetween = (min: number, max: number) =>
  Type.Refine(
    Type.String(),
    (text) => text.length >= min && text.length <= max,
    () => `Expected ${min} to ${max} UTF-16 code units`,
  );

const RunSnapshotKindSchema = Type.Union([
  Type.Literal("rehearsal"),
  Type.Literal("production"),
  Type.Literal("appliance"),
  Type.Literal("persistent-production"),
  Type.Literal("linea"),
  Type.Literal("eagle"),
]);
export type RunSnapshotKind = Static<typeof RunSnapshotKindSchema>;

const RunSnapshotSummarySchema = Type.Object({
  id: Sha256,
  name: lengthBetween(1, 80),
  kind: RunSnapshotKindSchema,
  savedAt: Type.Refine(
    Type.String(),
    (text) => Number.isFinite(Date.parse(text)),
    () => "Expected a date",
  ),
  bytes: Type.Integer({ minimum: 1, maximum: MAX_RUN_SNAPSHOT_BYTES }),
});
export type RunSnapshotSummary = Readonly<
  Static<typeof RunSnapshotSummarySchema>
>;

const CursorSchema = Type.Union([Type.Null(), lengthBetween(1, MAX_CURSOR)]);

const RunSnapshotPageSchema = Type.Object(
  {
    snapshots: Type.Immutable(
      Type.Array(RunSnapshotSummarySchema, { maxItems: MAX_RUN_PAGE }),
    ),
    nextCursor: CursorSchema,
  },
  { additionalProperties: false },
);
export type RunSnapshotPage = Readonly<Static<typeof RunSnapshotPageSchema>>;

/** The reply to a save: the summary of the stored run. */
const SavedRunReplySchema = Type.Object({
  ok: Type.Literal(true),
  snapshot: RunSnapshotSummarySchema,
});

/** The reply to a prepared run: the artifacts that are not stored yet. */
const PreparedRunReplySchema = Type.Object({
  ok: Type.Literal(true),
  id: Sha256,
  missing: Type.Immutable(Type.Array(Sha256)),
});

/** The reply to a staged artifact: what the store holds. */
const StagedArtifactReplySchema = Type.Object({
  ok: Type.Literal(true),
  digest: Sha256,
  byteLength: Type.Integer({ minimum: 0 }),
});

/** The reply to a read of an artifact: its content. */
const RunArtifactReplySchema = Type.Object({
  digest: Sha256,
  content: Type.String(),
});

const checked =
  <Schema extends TSchema>(schema: Schema) =>
  (value: unknown): Readonly<Static<Schema>> | null =>
    Value.Check(schema, value) ? value : null;

export function isRunSnapshotId(value: unknown): value is string {
  return Value.Check(Sha256, value);
}

export function isRunSnapshotCursor(value: unknown): value is string | null {
  return Value.Check(CursorSchema, value);
}

/** The summary of a stored run; keys of a later version are left out. */
export function parseRunSnapshotSummary(
  value: unknown,
): RunSnapshotSummary | null {
  if (!Value.Check(RunSnapshotSummarySchema, value)) return null;
  const { id, name, kind, savedAt, bytes } = value;
  return { id, name, kind, savedAt, bytes };
}

export function parseRunSnapshotPage(value: unknown): RunSnapshotPage | null {
  if (!Value.Check(RunSnapshotPageSchema, value)) return null;
  const snapshots: RunSnapshotSummary[] = [];
  for (const summary of value.snapshots) {
    const parsed = parseRunSnapshotSummary(summary);
    if (parsed === null) return null;
    snapshots.push(parsed);
  }
  return { snapshots, nextCursor: value.nextCursor };
}

/** The reply to a list: one page and the `ok` flag. */
export function parseRunSnapshotPageReply(
  value: unknown,
): RunSnapshotPage | null {
  if (
    typeof value !== "object" ||
    value === null ||
    !("ok" in value) ||
    value.ok !== true
  )
    return null;
  const { ok: _ok, ...page } = value;
  return parseRunSnapshotPage(page);
}

export function parseSavedRunReply(value: unknown): RunSnapshotSummary | null {
  return Value.Check(SavedRunReplySchema, value)
    ? parseRunSnapshotSummary(value.snapshot)
    : null;
}

export const parsePreparedRunReply = checked(PreparedRunReplySchema);
export const parseStagedArtifactReply = checked(StagedArtifactReplySchema);
export const parseRunArtifactReply = checked(RunArtifactReplySchema);
