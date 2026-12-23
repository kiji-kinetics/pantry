import type { RequestAuthority } from "@kiji-kinetics/contracts";
import {
  AGENT_ACTION_EFFECTS,
  AGENT_ACTION_REFERENCE_KINDS,
  AGENT_ACTION_STATUSES,
  type AgentActionCall,
  type AgentActionEffect,
  type AgentActionOutcome,
  type AgentActionReference,
  type AgentActionStatus,
} from "@kiji-kinetics/agent-tools/action-record";
import { encodeContextVisibility } from "@kiji-kinetics/authority/authorization/access-grants/visibility";
import { sourceReaderForAuthority } from "@kiji-kinetics/authority/policy/information-flow/source-readers";
import type { OrganisationDatabase } from "@kiji-kinetics/kernel/database-handles";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import { isNonNegativeInteger, sha256Hex } from "@kiji-kinetics/std";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";

/**
 * The store of the agent's own actions (FND-09): the table `agent_action` of
 * the regional D1. One line is one tool call that is not a read. A line holds
 * names of the tool list, a status, ids and times, and no text of a person or
 * of a record.
 *
 * A turn reads only the lines of its own reader: the context reader of the
 * authority that asked, as the Case journal keeps it for each entry
 * (`sourceReaderForAuthority`). So a person gets the lines of their own
 * requests, and the turns of one Slack channel share the lines of that channel.
 */
export type AgentAction = Readonly<{
  actionId: string;
  caseId: string;
  sessionId: string;
  turnId: string;
  callId: string;
  /** The Code Mode execution of a call that a script made. */
  executionId: string | null;
  tool: string;
  effect: AgentActionEffect;
  status: AgentActionStatus;
  reference: AgentActionReference | null;
  startedAt: number;
  settledAt: number | null;
}>;

/** The most lines that one read returns. */
const AGENT_ACTION_READ_LIMIT = 50;
/** The lines that each step of a Portal chat gets of its own chat. */
export const AGENT_ACTION_PROMPT_LINES = 20;
/** A line stays this long after its call started. */
const AGENT_ACTION_RETENTION_MS = 90 * 24 * 60 * 60 * 1_000;
/** One daily pass deletes at most this many lines of one Organisation. */
const AGENT_ACTION_DELETE_PAGE = 1_000;

const COLUMNS = `action_id AS actionId, case_id AS caseId,
  session_id AS sessionId, turn_id AS turnId, call_id AS callId,
  execution_id AS executionId, tool, effect, status, ref_kind AS refKind,
  ref_id AS refId, started_at AS startedAt, settled_at AS settledAt`;

const PLACEMENT_FENCE = `EXISTS (SELECT 1 FROM organisation_placement
  WHERE organisation_id = ? AND placement_epoch = ? AND placement_cell_id = ?
    AND fence_token = ? AND status = 'active')`;

/** The reader key of the lines that a turn of this authority writes and reads. */
export function agentActionReaderKey(authority: RequestAuthority): string {
  return encodeContextVisibility(sourceReaderForAuthority(authority));
}

/** The turn that makes the calls, as the Session knows it. */
export type AgentActionTurn = Readonly<{
  scope: OrganisationExecutionScope;
  caseId: string;
  sessionId: string;
  turnId: string;
  authority: RequestAuthority;
}>;

/**
 * Writes the line of a call that starts, with the status `unknown`, and
 * returns the function that writes its outcome. A call that runs again after
 * a lost process has the same id: the first line stays, and its outcome is
 * written when the call returns.
 */
export async function beginAgentAction(
  turn: AgentActionTurn,
  call: AgentActionCall,
  now: () => number = Date.now,
): Promise<(outcome: AgentActionOutcome) => Promise<void>> {
  const { scope } = turn;
  const actionId = `act_${(
    await sha256Hex(JSON.stringify([turn.sessionId, turn.turnId, call.callId]))
  ).slice(0, 32)}`;
  const fence = [
    scope.organisationId,
    scope.placement.placementEpoch,
    scope.placement.placementCellId,
    scope.fenceToken,
  ];
  const inserted = await scope.database
    .prepare(
      `INSERT INTO agent_action (
         organisation_id, action_id, case_id, session_id, turn_id, call_id,
         execution_id, reader_key, tool, effect, status, started_at
       ) SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'unknown', ?
       WHERE ${PLACEMENT_FENCE}
       ON CONFLICT (organisation_id, action_id) DO NOTHING`,
    )
    .bind(
      scope.organisationId,
      actionId,
      turn.caseId,
      turn.sessionId,
      turn.turnId,
      call.callId,
      call.executionId,
      agentActionReaderKey(turn.authority),
      call.tool,
      call.effect,
      now(),
      ...fence,
    )
    .run();
  // No new row: an earlier run of this call wrote the line.
  const repeated = inserted.meta.changes === 0;
  return async (outcome) => {
    // A repeated call that is refused says nothing about the first run, which
    // possibly made the change: the line keeps what it says.
    if (repeated && outcome.status === "failed") return;
    // A line that says `done` or `staged` keeps it: a call that runs again
    // and fails does not undo the first outcome.
    await scope.database
      .prepare(
        `UPDATE agent_action
            SET status = ?1, ref_kind = ?2, ref_id = ?3,
                settled_at = max(?4, started_at)
          WHERE organisation_id = ?5 AND action_id = ?6
            AND (status = 'unknown' OR ?1 IN ('done', 'staged'))
            AND EXISTS (SELECT 1 FROM organisation_placement
              WHERE organisation_id = ?5 AND placement_epoch = ?7
                AND placement_cell_id = ?8 AND fence_token = ?9
                AND status = 'active')`,
      )
      .bind(
        outcome.status,
        outcome.reference?.kind ?? null,
        outcome.reference?.id ?? null,
        now(),
        scope.organisationId,
        actionId,
        scope.placement.placementEpoch,
        scope.placement.placementCellId,
        scope.fenceToken,
      )
      .run();
  };
}

export type AgentActionFilter = Readonly<{
  db: OrganisationDatabase;
  organisationId: OrganisationId;
  /** The reader of the turn that asks. */
  readerKey: string;
  /** Only the lines of this Case. Null: each Case of the reader. */
  caseId: string | null;
  status?: AgentActionStatus | null;
  /** An action id, or the id of a reference. */
  id?: string | null;
  since?: number | null;
  until?: number | null;
  /**
   * False leaves out the commands to a page (effect `surface`). A page
   * command saves nothing, and each message carries the page as it is now.
   */
  pageCommands?: boolean;
  /** Leaves out the lines that this Session wrote. */
  exceptSessionId?: string | null;
  limit: number;
}>;

/** The lines of one reader, newest first. It writes nothing. */
export async function listAgentActions(
  filter: AgentActionFilter,
): Promise<readonly AgentAction[]> {
  const limit = Math.min(Math.max(1, filter.limit), AGENT_ACTION_READ_LIMIT);
  const rows = await filter.db
    .prepare(
      `SELECT ${COLUMNS} FROM agent_action
        WHERE organisation_id = ?1 AND reader_key = ?2
          AND (?3 IS NULL OR case_id = ?3)
          AND (?4 IS NULL OR status = ?4)
          AND (?5 IS NULL OR action_id = ?5 OR ref_id = ?5)
          AND (?6 IS NULL OR started_at >= ?6)
          AND (?7 IS NULL OR started_at <= ?7)
          AND (?8 = 1 OR effect <> 'surface')
          AND (?9 IS NULL OR session_id <> ?9)
        ORDER BY started_at DESC, action_id DESC
        LIMIT ?10`,
    )
    .bind(
      filter.organisationId,
      filter.readerKey,
      filter.caseId,
      filter.status ?? null,
      filter.id ?? null,
      filter.since ?? null,
      filter.until ?? null,
      filter.pageCommands === false ? 0 : 1,
      filter.exceptSessionId ?? null,
      limit,
    )
    .all<Record<string, unknown>>();
  return (rows.results ?? []).flatMap((row) => {
    const action = parseAgentAction(row);
    return action === null ? [] : [action];
  });
}

/** The statement that deletes the lines of one Case, for the erase of a chat. */
export function deleteCaseAgentActionsStatement(
  db: OrganisationDatabase,
  organisationId: string,
  caseId: string,
): D1PreparedStatement {
  return db
    .prepare(
      "DELETE FROM agent_action WHERE organisation_id = ? AND case_id = ?",
    )
    .bind(organisationId, caseId);
}

/**
 * Deletes the lines of the Organisation that are older than 90 days, oldest
 * first. The daily pass of the Organisation calls it. With no line that old,
 * it reads an index and writes nothing.
 */
export async function deleteOldAgentActions(
  input: Readonly<{
    db: OrganisationDatabase;
    organisationId: OrganisationId;
    now: number;
  }>,
): Promise<void> {
  await input.db
    .prepare(
      `DELETE FROM agent_action
        WHERE organisation_id = ?1 AND action_id IN (
          SELECT action_id FROM agent_action
           WHERE organisation_id = ?1 AND started_at < ?2
           ORDER BY started_at LIMIT ?3)`,
    )
    .bind(
      input.organisationId,
      input.now - AGENT_ACTION_RETENTION_MS,
      AGENT_ACTION_DELETE_PAGE,
    )
    .run();
}

function parseAgentAction(row: Record<string, unknown>): AgentAction | null {
  const effect = AGENT_ACTION_EFFECTS.find((entry) => entry === row.effect);
  const status = AGENT_ACTION_STATUSES.find((entry) => entry === row.status);
  const refKind = AGENT_ACTION_REFERENCE_KINDS.find(
    (entry) => entry === row.refKind,
  );
  if (
    typeof row.actionId !== "string" ||
    typeof row.caseId !== "string" ||
    typeof row.sessionId !== "string" ||
    typeof row.turnId !== "string" ||
    typeof row.callId !== "string" ||
    typeof row.tool !== "string" ||
    effect === undefined ||
    status === undefined ||
    !isNonNegativeInteger(row.startedAt)
  )
    return null;
  return {
    actionId: row.actionId,
    caseId: row.caseId,
    sessionId: row.sessionId,
    turnId: row.turnId,
    callId: row.callId,
    executionId: typeof row.executionId === "string" ? row.executionId : null,
    tool: row.tool,
    effect,
    status,
    reference:
      refKind !== undefined && typeof row.refId === "string"
        ? { kind: refKind, id: row.refId }
        : null,
    startedAt: row.startedAt,
    settledAt: isNonNegativeInteger(row.settledAt) ? row.settledAt : null,
  };
}
