// The holder of a card and the one-time question of Sous Chef for a missing
// receipt (Plan 110 phase 7). Books owns `books_card_holder` and
// `books_receipt_ask`; the lines themselves are in the engine.
import type { OrganisationDatabase } from "@kiji-kinetics/kernel/database-handles";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import type { MemberMessageChannel } from "@kiji-kinetics/conversation/member-message";

/** The holder of each card that has one, by the card's sub-account. */
export async function readCardHolders(
  db: OrganisationDatabase,
  organisationId: OrganisationId,
): Promise<ReadonlyMap<string, string>> {
  const rows = await db
    .prepare(
      "SELECT sub_account_code AS subAccountCode, user_id AS userId FROM books_card_holder WHERE organisation_id = ?",
    )
    .bind(organisationId)
    .all<{ subAccountCode: string; userId: string }>();
  return new Map(rows.results.map((row) => [row.subAccountCode, row.userId]));
}

/**
 * Sets or clears the holder of a card. The same holder again writes
 * nothing; the answer says whether the holder changed.
 */
export async function writeCardHolder(
  db: OrganisationDatabase,
  input: Readonly<{
    organisationId: OrganisationId;
    subAccountCode: string;
    userId: string | null;
    setBy: string;
    now: number;
  }>,
): Promise<boolean> {
  const written =
    input.userId === null
      ? await db
          .prepare(
            "DELETE FROM books_card_holder WHERE organisation_id = ? AND sub_account_code = ?",
          )
          .bind(input.organisationId, input.subAccountCode)
          .run()
      : await db
          .prepare(
            `INSERT INTO books_card_holder (organisation_id, sub_account_code, user_id, set_at, set_by_user_id)
             VALUES (?, ?, ?, ?, ?)
             ON CONFLICT (organisation_id, sub_account_code) DO UPDATE SET
               user_id = excluded.user_id, set_at = excluded.set_at, set_by_user_id = excluded.set_by_user_id
             WHERE books_card_holder.user_id != excluded.user_id`,
          )
          .bind(
            input.organisationId,
            input.subAccountCode,
            input.userId,
            input.now,
            input.setBy,
          )
          .run();
  return (written.meta.changes ?? 0) > 0;
}

/** Sous Chef's question for the receipt of one line. */
export type ReceiptAsk = Readonly<{
  lineId: string;
  /** The holder of the card; null asked the admins and the owner. */
  askedUserId: string | null;
  channel: MemberMessageChannel;
  askedAt: number;
}>;

/** The questions of the lines that have one. */
export async function readReceiptAsks(
  db: OrganisationDatabase,
  organisationId: OrganisationId,
  lineIds: readonly string[],
): Promise<ReadonlyMap<string, ReceiptAsk>> {
  if (lineIds.length === 0) return new Map();
  const rows = await db
    .prepare(
      `SELECT line_id AS lineId, asked_user_id AS askedUserId, channel, asked_at AS askedAt
       FROM books_receipt_ask
       WHERE organisation_id = ? AND line_id IN (SELECT value FROM json_each(?))`,
    )
    .bind(organisationId, JSON.stringify(lineIds))
    .all<ReceiptAsk>();
  return new Map(rows.results.map((row) => [row.lineId, row]));
}

/** The lines that Sous Chef asked one member about. */
export async function readLinesAskedOf(
  db: OrganisationDatabase,
  organisationId: OrganisationId,
  userId: string,
): Promise<ReadonlySet<string>> {
  const rows = await db
    .prepare(
      "SELECT line_id AS lineId FROM books_receipt_ask WHERE organisation_id = ? AND asked_user_id = ?",
    )
    .bind(organisationId, userId)
    .all<{ lineId: string }>();
  return new Set(rows.results.map((row) => row.lineId));
}

/**
 * Keeps the questions of a message that went out: one row for each line.
 * A line that has one keeps its first.
 */
export async function markReceiptAsks(
  db: OrganisationDatabase,
  organisationId: OrganisationId,
  asks: readonly ReceiptAsk[],
): Promise<void> {
  if (asks.length === 0) return;
  await db.batch(
    asks.map((ask) =>
      db
        .prepare(
          `INSERT INTO books_receipt_ask (organisation_id, line_id, asked_user_id, channel, asked_at)
           VALUES (?, ?, ?, ?, ?)
           ON CONFLICT (organisation_id, line_id) DO NOTHING`,
        )
        .bind(
          organisationId,
          ask.lineId,
          ask.askedUserId,
          ask.channel,
          ask.askedAt,
        ),
    ),
  );
}
