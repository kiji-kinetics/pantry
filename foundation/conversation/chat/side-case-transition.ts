import { ACTIVE_PLACEMENT_SQL } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import {
  machineTransition,
  type MachineState,
} from "@kiji-kinetics/std/state-machine";

import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import type { Result } from "@kiji-kinetics/kernel/result";
import { SIDE_CASE_MACHINE } from "./side-case.machine";

export const SIDE_CASE_START_LEASE_MS = 10 * 60 * 1000;

type SideCasePhase = MachineState<typeof SIDE_CASE_MACHINE>;

type SideCaseSource = "portal_chat" | "slack_thread";

type SideCaseRecord = Readonly<{
  proposalId: string;
  status: "open" | "starting" | "started" | "dismissed";
  decidedByUserId: string | null;
  decidedAt: number | null;
  expiresAt: number;
}>;

type SideCaseMove =
  | Readonly<{
      event: "claim";
      userId: string;
      slackUserId: string | null;
      destination: Readonly<{ conversationId: string; caseId: string }> | null;
    }>
  | Readonly<{ event: "start" }>
  | Readonly<{ event: "dismiss"; userId: string }>;

type SideCaseTransitionError =
  | "side_case_transition_invalid"
  | "side_case_transition_stale"
  | "side_case_placement_conflict";

export function sideCasePhase(
  record: SideCaseRecord,
  now: number,
): SideCasePhase {
  let phase: SideCasePhase = record.status;
  if (phase === "starting") {
    const released = machineTransition(SIDE_CASE_MACHINE, phase, "release", {
      start_lease_ended: () => startLeaseEnded(record, now),
    });
    if (released.allowed) phase = released.to;
  }
  if (phase === "open") {
    const expired = machineTransition(SIDE_CASE_MACHINE, phase, "expire", {
      lifetime_ended: () => record.expiresAt <= now,
    });
    if (expired.allowed) phase = expired.to;
  }
  return phase;
}

export function continuesOwnClaim(
  record: SideCaseRecord,
  userId: string,
): boolean {
  return record.status === "starting" && record.decidedByUserId === userId;
}

export async function writeSideCaseTransition(
  execution: OrganisationExecutionScope,
  source: SideCaseSource,
  record: SideCaseRecord,
  move: SideCaseMove,
  now: number,
): Promise<Result<SideCasePhase, SideCaseTransitionError>> {
  const phase =
    move.event === "start" ? record.status : sideCasePhase(record, now);
  const allowed = machineTransition(SIDE_CASE_MACHINE, phase, move.event);
  if (!allowed.allowed)
    return { ok: false, error: "side_case_transition_invalid" };
  const change = changeOf(source, move, now);
  const written = await execution.database
    .prepare(
      `UPDATE side_case_proposal SET ${change.set}
        WHERE organisation_id = ? AND proposal_id = ? AND source_kind = ?
          AND status = ? AND decided_by_user_id IS ? AND decided_at IS ?
          ${move.event === "start" ? "" : "AND expires_at > ?"}
          AND ${ACTIVE_PLACEMENT}`,
    )
    .bind(
      ...change.values,
      execution.organisationId,
      record.proposalId,
      source,
      record.status,
      record.decidedByUserId,
      record.decidedAt,
      ...(move.event === "start" ? [] : [now]),
      ...placementBindings(execution),
    )
    .run();
  if (!(await execution.isActive()))
    return { ok: false, error: "side_case_placement_conflict" };
  return written.meta.changes === 1
    ? { ok: true, value: allowed.to }
    : { ok: false, error: "side_case_transition_stale" };
}

function changeOf(
  source: SideCaseSource,
  move: SideCaseMove,
  now: number,
): Readonly<{ set: string; values: readonly (string | number | null)[] }> {
  switch (move.event) {
    case "claim":
      return source === "portal_chat"
        ? {
            set: `status = 'starting', decided_by_user_id = ?, decided_at = ?,
              destination_conversation_id = ?, destination_case_id = ?`,
            values: [
              move.userId,
              now,
              move.destination?.conversationId ?? null,
              move.destination?.caseId ?? null,
            ],
          }
        : {
            set: `status = 'starting', decided_by_user_id = ?,
              decided_by_slack_user_id = ?, decided_at = ?`,
            values: [move.userId, move.slackUserId, now],
          };
    case "start":
      return { set: "status = 'started'", values: [] };
    case "dismiss":
      return {
        set: `status = 'dismissed', decided_by_user_id = ?, decided_at = ?,
          destination_conversation_id = NULL, destination_case_id = NULL`,
        values: [move.userId, now],
      };
  }
}

function startLeaseEnded(record: SideCaseRecord, now: number): boolean {
  return (
    record.decidedAt === null ||
    record.decidedAt + SIDE_CASE_START_LEASE_MS <= now
  );
}

export const ACTIVE_PLACEMENT = ACTIVE_PLACEMENT_SQL;

export function placementBindings(execution: OrganisationExecutionScope) {
  return [
    execution.organisationId,
    execution.placement.placementEpoch,
    execution.placement.placementCellId,
    execution.fenceToken,
  ];
}

export function prepareSlackSideCaseProposal(
  execution: OrganisationExecutionScope,
  input: Readonly<{
    proposalId: string;
    sourceCaseId: string;
    sourceSessionId: string;
    sourceTurnId: string;
    connectorId: string;
    workspaceId: string;
    channelId: string;
    sourceThreadTs: string;
    requestedByPersonId: string;
    title: string;
    brief: string;
    contentDigest: string;
    flowBindingJson: string;
    now: number;
    expiresAt: number;
    openLimit: number;
  }>,
): D1PreparedStatement {
  return execution.database
    .prepare(
      `INSERT OR IGNORE INTO side_case_proposal (organisation_id, proposal_id, source_kind,
        source_case_id, source_session_id, source_turn_id, source_connector_id,
        source_workspace_id, source_channel_id, source_thread_ts, requested_by_person_id,
        title, brief, content_digest, flow_binding_json, status, created_at, expires_at)
      SELECT ?, ?, 'slack_thread', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', ?, ?
      WHERE (SELECT COUNT(*) FROM side_case_proposal WHERE organisation_id = ?
          AND source_case_id = ? AND status = 'open' AND expires_at > ?) < ?
        AND ${ACTIVE_PLACEMENT}`,
    )
    .bind(
      execution.organisationId,
      input.proposalId,
      input.sourceCaseId,
      input.sourceSessionId,
      input.sourceTurnId,
      input.connectorId,
      input.workspaceId,
      input.channelId,
      input.sourceThreadTs,
      input.requestedByPersonId,
      input.title,
      input.brief,
      input.contentDigest,
      input.flowBindingJson,
      input.now,
      input.expiresAt,
      execution.organisationId,
      input.sourceCaseId,
      input.now,
      input.openLimit,
      ...placementBindings(execution),
    );
}

export function prepareSlackSideCaseDestination(
  execution: OrganisationExecutionScope,
  input: Readonly<{
    threadTs: string;
    caseId: string;
    proposalId: string;
    decidedByUserId: string | null;
    decidedAt: number | null;
  }>,
): D1PreparedStatement {
  return execution.database
    .prepare(
      `UPDATE side_case_proposal SET destination_thread_ts = ?, destination_case_id = ?
      WHERE organisation_id = ? AND proposal_id = ? AND source_kind = 'slack_thread'
        AND status = 'starting' AND decided_by_user_id = ? AND decided_at = ?
        AND destination_case_id IS NULL AND ${ACTIVE_PLACEMENT}`,
    )
    .bind(
      input.threadTs,
      input.caseId,
      execution.organisationId,
      input.proposalId,
      input.decidedByUserId,
      input.decidedAt,
      ...placementBindings(execution),
    );
}
