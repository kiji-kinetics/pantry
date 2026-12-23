import type { GlobalDatabase } from "@kiji-kinetics/kernel/database-handles";
import {
  applyPreferenceEdit,
  DEFAULT_PREFERENCES,
  defaultPreferenceDocument,
  isPreferenceArea,
  parseUserPreferenceDocument,
  type PreferenceArea,
  type PreferenceSaveResult,
  type PreferenceValues,
  type UserId,
  type UserPreferenceDocument,
  type UserPreferenceEdit,
} from "@kiji-kinetics/control-api";
import { canonicalJson } from "@kiji-kinetics/std";
import type { Language } from "@kiji-kinetics/std/language";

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
 * What a person chose for Kiji Pantry, with the default for each area that
 * they never changed and for a row that does not parse. It is one read and no
 * write: an agent turn must not stop for a display preference.
 */
export async function readChosenPreferences(
  db: GlobalDatabase,
  userId: UserId,
): Promise<PreferenceValues> {
  // The primary: a turn that follows the choice at once must see it.
  const { results } = await db
    .withSession("first-primary")
    .prepare(
      "SELECT area, schema_version, revision, values_json, updated_at FROM user_preferences WHERE user_id = ?",
    )
    .bind(userId)
    .all<PreferenceRow & Readonly<{ area: unknown }>>();
  let chosen = DEFAULT_PREFERENCES;
  for (const { area, ...row } of results) {
    if (!isPreferenceArea(area)) continue;
    const parsed = preferenceDocumentOfRow(userId, area, row);
    if (parsed.ok) chosen = { ...chosen, [area]: parsed.value.values };
  }
  return chosen;
}

/** The language of a person, for Sous Chef's answers (Plan 101, D8). */
export async function readPersonLanguage(
  db: GlobalDatabase,
  userId: UserId,
): Promise<Language> {
  return (await readChosenPreferences(db, userId)).language.language;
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
