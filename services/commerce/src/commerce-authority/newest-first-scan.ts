// The reads of a time window (the sales timeline, the order times, the
// product sales and the sell-outs) scan one merchant's rows newest first by
// insertion, and stop at the first row that is older than the window. So a
// read stays small however long the merchant has sold. The scan reads pages,
// so it holds at most one page of rows beyond the window.
import type { CommerceDatabase } from "../database.ts";

const PAGE_ROWS = 500;

type ScannedRow<Row> = Row & Readonly<{ scanRowid: number }>;

export type NewestFirstScan<Row> = Readonly<{
  /** The rows of the window, newest first. */
  rows: readonly Row[];
  /** True when the scan read `limit` rows before it passed the window's start. */
  truncated: boolean;
}>;

/**
 * Reads one merchant's rows of `table` (as `alias`), newest first, and keeps
 * the rows whose time `at(row)` (epoch milliseconds) is in `[start, end)`.
 * `columns` may name the alias. The scan ends at the first row older than
 * `start`, or after `limit` rows.
 */
export function scanNewestFirst<Row extends object>(
  database: CommerceDatabase,
  query: Readonly<{
    table: "commerce_order" | "stock_movement";
    alias: string;
    columns: string;
    merchantId: string;
  }>,
  window: Readonly<{ start: number; end: number }>,
  at: (row: Row) => number,
  limit: number,
): NewestFirstScan<Row> {
  const { alias } = query;
  const statement = database.prepare(
    `SELECT ${query.columns}, ${alias}.rowid AS scanRowid
     FROM ${query.table} ${alias}
     WHERE ${alias}.merchant_id = ? AND ${alias}.rowid < ?
     ORDER BY ${alias}.rowid DESC LIMIT ?`,
  );
  const rows: Row[] = [];
  let before: number = Number.MAX_SAFE_INTEGER;
  let read = 0;
  for (;;) {
    const size = Math.min(PAGE_ROWS, limit - read);
    const page: readonly ScannedRow<Row>[] = statement.all<ScannedRow<Row>>(
      query.merchantId,
      before,
      size,
    );
    for (const row of page) {
      const time = at(row);
      if (time < window.start) return { rows, truncated: false };
      if (time < window.end) rows.push(row);
    }
    read += page.length;
    const last: ScannedRow<Row> | undefined = page.at(-1);
    if (last === undefined || page.length < size)
      return { rows, truncated: false };
    if (read >= limit) return { rows, truncated: true };
    before = last.scanRowid;
  }
}
