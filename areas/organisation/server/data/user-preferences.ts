import type { GlobalDatabase } from "@kiji-kinetics/kernel/database-handles";
import {
  applyPreferenceEdit,
  defaultPreferenceDocument,
  parseUserPreferenceDocument,
  type PreferenceArea,
  type PreferenceSaveResult,
  type UserId,
  type UserPreferenceDocument,
  type UserPreferenceEdit,
} from "@kiji-kinetics/control-api";
import { canonicalJson } from "@kiji-kinetics/std";
import { DEFAULT_LANGUAGE, type Language } from "@kiji-kinetics/std/language";

export class PreferenceStorageError extends Error {
  constructor(
    readonly code: "preferences_invalid" | "preferences_version_unsupported",
  ) {
    super(code);
  }
}
type PreferenceRow = Readonly<{
  schema_version: unknown;
  revision: unknown;
  updated_at: unknown;
  values_json: unknown;
}>;

export async function readUserPreferences(
  db: GlobalDatabase,
  userId: UserId,
  area: PreferenceArea,
): Promise<UserPreferenceDocument> {
  const defaults = defaultPreferenceDocument(userId, area, Date.now());
  // One batch: the read follows the insert of the defaults in one round trip.
  const session = db.withSession("first-primary");
  const [, read] = await session.batch<PreferenceRow>([
    session
      .prepare(
        `INSERT OR IGNORE INTO user_preferences
    (user_id, area, schema_version, revision, values_json, updated_at) VALUES (?, ?, 1, 1, ?, ?)`,
      )
      .bind(userId, area, JSON.stringify(defaults.values), defaults.updatedAt),
    session
      .prepare(
        "SELECT schema_version, revision, values_json, updated_at FROM user_preferences WHERE user_id = ? AND area = ?",
      )
      .bind(userId, area),
  ]);
  const row = read?.results[0] ?? null;
  if (row === null) throw new PreferenceStorageError("preferences_invalid");
  const parsed = preferenceDocumentOfRow(userId, area, row);
  if (!parsed.ok) throw new PreferenceStorageError(parsed.code);
  return parsed.value;
}

function preferenceDocumentOfRow(
  userId: UserId,
  area: PreferenceArea,
  row: PreferenceRow,
): ReturnType<typeof parseUserPreferenceDocument> {
  if (typeof row.values_json !== "string")
    return { ok: false, code: "preferences_invalid" };
  let values: unknown;
  try {
    values = JSON.parse(row.values_json);
  } catch {
    return { ok: false, code: "preferences_invalid" };
  }
  return parseUserPreferenceDocument({
    userId,
    area,
    schemaVersion: row.schema_version,
    revision: row.revision,
    updatedAt: row.updated_at,
    values,
  });
}

/**
 * The language that a person chose for Kiji Pantry, for Sous Chef's answers
 * (Plan 101, D8). It is one read and no write: a person who never opened the
 * choice has no row and gets the default, and so does a row that does not
 * parse. An agent turn must not stop for a display preference.
 */
export async function readPersonLanguage(
  db: GlobalDatabase,
  userId: UserId,
): Promise<Language> {
  // The primary: a turn that follows the choice at once must see it.
  const row = await db
    .withSession("first-primary")
    .prepare(
      "SELECT schema_version, revision, values_json, updated_at FROM user_preferences WHERE user_id = ? AND area = 'language'",
    )
    .bind(userId)
    .first<PreferenceRow>();
  if (row === null) return DEFAULT_LANGUAGE;
  const parsed = preferenceDocumentOfRow(userId, "language", row);
  return parsed.ok && parsed.value.area === "language"
    ? parsed.value.values.language
    : DEFAULT_LANGUAGE;
}

export async function updateUserPreferences(
  db: GlobalDatabase,
  userId: UserId,
  edit: UserPreferenceEdit,
  expectedRevision: number,
): Promise<PreferenceSaveResult> {
  const current = await readUserPreferences(db, userId, edit.area);
  if (current.revision !== expectedRevision)
    return { kind: "conflict", document: current };
  const next = applyPreferenceEdit(current, edit);
  if (canonicalJson(next.values) === canonicalJson(current.values))
    return { kind: "saved", document: current };
  const result = await db
    .prepare(
      `UPDATE user_preferences SET values_json = ?, revision = revision + 1, updated_at = ?
    WHERE user_id = ? AND area = ? AND revision = ? AND schema_version = 1`,
    )
    .bind(
      JSON.stringify(next.values),
      Date.now(),
      userId,
      edit.area,
      expectedRevision,
    )
    .run();
  const document = await readUserPreferences(db, userId, edit.area);
  return result.meta.changes === 1
    ? { kind: "saved", document }
    : { kind: "conflict", document };
}
