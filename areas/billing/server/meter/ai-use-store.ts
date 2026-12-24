import type { AiCurrency } from "@kiji-kinetics/control-api/portal/ai-balance";
import type { AiWork } from "@kiji-kinetics/control-api/portal/ai-use";
import type { PlatformModelUse } from "@kiji-kinetics/agent/models/platform-model-use";
import { convertMicro } from "../prices/charge";

/**
 * The use of Kiji AI in the SQLite of the Organisation Actor: one row for each
 * run of a turn. A row names no text of the turn. It keeps the member, the
 * Case, the kind of work, the model, the tokens, what they cost Kiji and what
 * the wallet paid.
 */

/** Called inside the owning Actor's synchronous schema transaction. */
export function createAiUseSchema(sql: SqlStorage): void {
  sql.exec(`CREATE TABLE IF NOT EXISTS ai_use (
    run_id TEXT PRIMARY KEY,
    turn_id TEXT NOT NULL,
    case_id TEXT NOT NULL,
    person_id TEXT,
    work TEXT NOT NULL,
    model TEXT NOT NULL,
    calls INTEGER NOT NULL CHECK (calls > 0),
    new_input_tokens INTEGER NOT NULL CHECK (new_input_tokens >= 0),
    cached_input_tokens INTEGER NOT NULL CHECK (cached_input_tokens >= 0),
    cache_write_tokens INTEGER NOT NULL CHECK (cache_write_tokens >= 0),
    output_tokens INTEGER NOT NULL CHECK (output_tokens >= 0),
    cost_microusd INTEGER NOT NULL CHECK (cost_microusd >= 0),
    started_at INTEGER NOT NULL,
    charge_micro INTEGER CHECK (charge_micro >= 0)
  ) WITHOUT ROWID`);
  // An Actor from before the wallet has the table without the charge.
  if (
    sql
      .exec(
        "SELECT 1 FROM pragma_table_info('ai_use') WHERE name = 'charge_micro'",
      )
      .toArray().length === 0
  )
    sql.exec(
      "ALTER TABLE ai_use ADD COLUMN charge_micro INTEGER CHECK (charge_micro >= 0)",
    );
  sql.exec("CREATE INDEX IF NOT EXISTS ai_use_started ON ai_use (started_at)");
}

/** What a run cost Kiji, and what the wallet paid for it. */
export type AiUseMoney = Readonly<{
  costMicrousd: number;
  /** Null: the Organisation had no wallet, so the run was free. */
  chargeMicro: number | null;
}>;

/** The last count of a run, or null before its first one. */
export function readAiUseOfRun(
  sql: SqlStorage,
  runId: string,
): (AiUseMoney & Readonly<{ calls: number }>) | null {
  return (
    sql
      .exec<AiUseMoney & { calls: number }>(
        `SELECT calls, cost_microusd AS costMicrousd, charge_micro AS chargeMicro
         FROM ai_use WHERE run_id = ?`,
        runId,
      )
      .toArray()[0] ?? null
  );
}

/** The charges so far, after the first payment changed the currency of the wallet. */
export function convertAiUseCharges(
  sql: SqlStorage,
  from: AiCurrency,
  to: AiCurrency,
): void {
  // Only the trial paid until then, so the rows are few.
  const rows = sql
    .exec<{ runId: string; charge: number }>(
      "SELECT run_id AS runId, charge_micro AS charge FROM ai_use WHERE charge_micro > 0",
    )
    .toArray();
  for (const { runId, charge } of rows)
    sql.exec(
      "UPDATE ai_use SET charge_micro = ? WHERE run_id = ?",
      convertMicro(charge, from, to),
      runId,
    );
}

/** Stores the whole use of a run so far. The first count sets its time. */
export function writeAiUse(
  sql: SqlStorage,
  use: PlatformModelUse,
  money: AiUseMoney,
  now: number,
): void {
  sql.exec(
    `INSERT INTO ai_use (run_id, turn_id, case_id, person_id, work, model, calls,
       new_input_tokens, cached_input_tokens, cache_write_tokens, output_tokens,
       cost_microusd, charge_micro, started_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (run_id) DO UPDATE SET
       calls = excluded.calls,
       new_input_tokens = excluded.new_input_tokens,
       cached_input_tokens = excluded.cached_input_tokens,
       cache_write_tokens = excluded.cache_write_tokens,
       output_tokens = excluded.output_tokens,
       cost_microusd = excluded.cost_microusd,
       charge_micro = excluded.charge_micro`,
    use.runId,
    use.turnId,
    use.caseId,
    use.personId,
    use.work,
    use.model,
    use.calls,
    use.tokens.newInput,
    use.tokens.cachedInput,
    use.tokens.cacheWrite,
    use.tokens.output,
    money.costMicrousd,
    money.chargeMicro,
    now,
  );
}

/** The use of one member in one Case for one kind of work. */
export type AiUseSum = Readonly<{
  personId: string | null;
  caseId: string;
  work: AiWork;
  /** The turns. A turn that started again is one answer. */
  answers: number;
  costMicrousd: number;
  chargeMicro: number;
}>;

/** The sums of a time window, for one member or, with null, for all. */
export function readAiUseSums(
  sql: SqlStorage,
  window: Readonly<{ start: number; end: number; personId: string | null }>,
): readonly AiUseSum[] {
  return sql
    .exec<AiUseSum>(
      `SELECT person_id AS personId, case_id AS caseId, work,
         COUNT(DISTINCT turn_id) AS answers, SUM(cost_microusd) AS costMicrousd,
         COALESCE(SUM(charge_micro), 0) AS chargeMicro
       FROM ai_use
       WHERE started_at >= ? AND started_at < ? AND (?3 IS NULL OR person_id = ?3)
       GROUP BY person_id, case_id, work`,
      window.start,
      window.end,
      window.personId,
    )
    .toArray();
}
