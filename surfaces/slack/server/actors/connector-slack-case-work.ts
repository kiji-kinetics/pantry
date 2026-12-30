import { isSideCaseProposalId } from "@kiji-kinetics/control-api";
import type { ConnectorIdentity } from "@kiji-kinetics/contracts";

import {
  parseConnectorId,
  parseOrganisationId,
  type RequestId,
} from "@kiji-kinetics/kernel/ids";
import {
  parseSlackCaseCommand,
  type SlackCaseCommand,
} from "../case-command-message";
import { parseStoredRequestAuthority } from "@kiji-kinetics/authority/request-authority/index";
import type { SlackEventId } from "../events";
import {
  acceptConnectorCaseWork,
  caseWorkPresence,
  countCaseWorkWithEventPrefix,
  parseIdentityRecord,
  readRunningCaseWorkCommand,
  type CaseWorkCodec,
  type ConnectorCaseWorkAcceptance,
  type ConnectorCaseWorkError,
  type ConnectorCaseWorkRequest,
} from "@kiji-kinetics/conversation/actors/connector-case-work";
import { APPROVAL_FOLLOW_UP_TEXT_LIMIT } from "@kiji-kinetics/conversation/actors/case/approval-follow-up";
import { ensureConnectorIdentity } from "@kiji-kinetics/conversation/actors/connector/ingress-parsers";
import type { ConnectorResult } from "@kiji-kinetics/conversation/actors/connector/types";
import {
  isNonBlankString,
  isPositiveInteger,
  isRecord,
  parseJsonOrNull,
} from "@kiji-kinetics/std";

export const SLACK_CASE_WORK: CaseWorkCodec<SlackCaseCommand> = {
  parse: parseSlackCaseCommand,
  eventId: slackCaseEventId,
  nativeMessageId: slackNativeMessageId,
  stableJson: stableSlackCaseCommandJson,
};

export type SlackCaseWorkRequest = ConnectorCaseWorkRequest<SlackCaseCommand>;

export function createSlackCaseWorkSchema(sql: SqlStorage): void {
  createConnectorParkedCaseWorkTable(sql);
  createConnectorSideCaseTable(sql);
}

export function acceptCaseWorkTransaction(
  sql: SqlStorage,
  input: SlackCaseWorkRequest,
): ConnectorResult<{
  readonly kind: "accepted" | "duplicate";
  readonly eventId: string;
}> {
  const identity = ensureConnectorIdentity(sql, input.identity);
  if (!identity.ok) return identity;
  return acceptConnectorCaseWork(SLACK_CASE_WORK, sql, input);
}

export const SLACK_FOLLOW_UP_TEXT =
  "Scheduled follow-up. Earlier in this thread you called schedule_follow_up, and its time has come. Read the note of that call, do the follow-up now and answer in this thread. If that call is not in your history, do what the person asked earlier in this thread.";

const MAX_PENDING_FOLLOW_UPS = 3;

const FOLLOW_UP_EVENT_PREFIX = "followup_";

export function isDeferredSlackCaseWork(eventId: string): boolean {
  return (
    eventId.startsWith(FOLLOW_UP_EVENT_PREFIX) ||
    eventId.startsWith(PERMISSION_EVENT_PREFIX) ||
    eventId.startsWith(APPROVAL_OUTCOME_EVENT_PREFIX) ||
    isSlackSideCaseWork(eventId)
  );
}

export type SlackFollowUpRequest = {
  readonly identity: ConnectorIdentity;
  readonly sourceEventId: string;
  readonly followUpId: string;
  readonly dueAt: number;
};

export type SlackFollowUpAcceptance =
  | { readonly kind: "scheduled" | "duplicate"; readonly dueAt: number }
  | { readonly kind: "limit_reached"; readonly dueAt?: never };

export function parseSlackFollowUpRequest(
  value: unknown,
): SlackFollowUpRequest | null {
  if (
    !isRecord(value) ||
    !isRecord(value.identity) ||
    !isNonBlankString(value.identity.organisationId) ||
    !isNonBlankString(value.identity.connectorId) ||
    !isNonBlankString(value.sourceEventId) ||
    typeof value.followUpId !== "string" ||
    !/^[0-9a-f]{32}$/u.test(value.followUpId) ||
    !isPositiveInteger(value.dueAt)
  )
    return null;
  const organisationId = parseOrganisationId(value.identity.organisationId);
  const connectorId = parseConnectorId(value.identity.connectorId);
  if (!organisationId.ok || !connectorId.ok) return null;
  return {
    identity: {
      organisationId: organisationId.value,
      connectorId: connectorId.value,
    },
    sourceEventId: value.sourceEventId,
    followUpId: value.followUpId,
    dueAt: value.dueAt,
  };
}

export function acceptSlackFollowUpTransaction(
  sql: SqlStorage,
  input: SlackFollowUpRequest,
): ConnectorResult<SlackFollowUpAcceptance> {
  const identity = ensureConnectorIdentity(sql, input.identity);
  if (!identity.ok) return identity;
  return acceptSlackFollowUp(sql, input);
}

function acceptSlackFollowUp(
  sql: SqlStorage,
  input: SlackFollowUpRequest,
):
  | { readonly ok: true; readonly value: SlackFollowUpAcceptance }
  | { readonly ok: false; readonly error: ConnectorCaseWorkError } {
  const eventId = `${FOLLOW_UP_EVENT_PREFIX}${input.followUpId}`;
  const present = caseWorkPresence(sql, eventId);
  if (present?.kind === "waiting")
    return { ok: true, value: { kind: "duplicate", dueAt: present.dueAt } };
  if (present?.kind === "settled")
    return { ok: true, value: { kind: "duplicate", dueAt: input.dueAt } };
  const sourceCommand = readRunningCaseWorkCommand(
    SLACK_CASE_WORK,
    sql,
    input.sourceEventId,
  );
  if (sourceCommand === null)
    return {
      ok: false,
      error: { code: "connector_follow_up_source_unavailable" },
    };
  if (
    countCaseWorkWithEventPrefix(
      sql,
      FOLLOW_UP_EVENT_PREFIX,
      sourceCommand.target.caseId,
    ) >= MAX_PENDING_FOLLOW_UPS
  )
    return { ok: true, value: { kind: "limit_reached" } };
  const followUp = parseSlackCaseCommand(
    parseJsonOrNull(
      JSON.stringify(
        slackFollowUpCommand(sourceCommand, eventId, input.dueAt, [
          { kind: "text", text: SLACK_FOLLOW_UP_TEXT },
        ]),
      ),
    ),
  );
  if (!followUp.ok)
    return { ok: false, error: { code: "connector_follow_up_invalid" } };
  const accepted = acceptConnectorCaseWork(SLACK_CASE_WORK, sql, {
    identity: input.identity,
    command: followUp.value,
  });
  if (!accepted.ok) return accepted;
  return {
    ok: true,
    value: {
      kind: accepted.value.kind === "accepted" ? "scheduled" : "duplicate",
      dueAt: input.dueAt,
    },
  };
}

function slackFollowUpCommand(
  source: SlackCaseCommand,
  eventId: string,
  dueAt: number,
  authored: SlackCaseCommand["event"]["authored"],
): SlackCaseCommand {
  const ts = `${Math.floor(dueAt / 1_000)}.${eventId.slice(-6).replace(/[^0-9]/gu, "0")}`;
  return {
    ...source,
    requestId: eventId as RequestId,
    receivedAt: dueAt,
    event: {
      ...source.event,
      trigger: "mention",
      eventId: eventId as SlackEventId,
      eventTs: ts,
      messageTs: ts,
      authored,
      files: [],
    },
  };
}

export const SLACK_PERMISSION_RESUME_TEXT =
  "Permission allowed. Earlier in this thread you asked an owner or admin for permission, and they allowed it. Do the person's request below now and answer in this thread. The request was:";

const PERMISSION_EVENT_PREFIX = "permission_";

type SlackPermissionParkRequest = {
  readonly identity: ConnectorIdentity;
  readonly sourceEventId: string;
  readonly requestId: string;
};

type SlackPermissionNotice = {
  readonly identity: ConnectorIdentity;
  readonly requestId: string;
  readonly noticeText: string;
  readonly card: boolean;
  readonly operationStep: string | null;
};

type SlackPermissionRelease = {
  readonly identity: ConnectorIdentity;
  readonly requestId: string;
  readonly decision: "allow" | "deny";
  readonly requestAuthority: SlackCaseCommand["requestAuthority"] | null;
  readonly noticeText: string;
  readonly card: boolean;
};

export function parseSlackPermissionParkRequest(
  value: unknown,
): SlackPermissionParkRequest | null {
  if (
    !isRecord(value) ||
    !isNonBlankString(value.sourceEventId) ||
    !isPermissionRequestId(value.requestId)
  )
    return null;
  const identity = parseIdentityRecord(value.identity);
  if (identity === null) return null;
  return {
    identity,
    sourceEventId: value.sourceEventId,
    requestId: value.requestId,
  };
}

export function parseSlackPermissionNotice(
  value: unknown,
): SlackPermissionNotice | null {
  if (
    !isRecord(value) ||
    !isPermissionRequestId(value.requestId) ||
    !isPermissionNoticeText(value.noticeText)
  )
    return null;
  const identity = parseIdentityRecord(value.identity);
  if (identity === null) return null;
  return {
    identity,
    requestId: value.requestId,
    noticeText: value.noticeText,
    card: value.card === true,
    operationStep:
      typeof value.operationStep === "string" &&
      /^[0-9a-z]{1,12}$/u.test(value.operationStep)
        ? value.operationStep
        : null,
  };
}

export function parseSlackPermissionRelease(
  value: unknown,
): SlackPermissionRelease | null {
  if (
    !isRecord(value) ||
    !isPermissionRequestId(value.requestId) ||
    (value.decision !== "allow" && value.decision !== "deny") ||
    !isPermissionNoticeText(value.noticeText)
  )
    return null;
  const identity = parseIdentityRecord(value.identity);
  if (identity === null) return null;
  const requestAuthority = parseSlackRequestAuthority(value.requestAuthority);
  if ((value.decision === "allow") !== (requestAuthority !== null)) return null;
  return {
    identity,
    requestId: value.requestId,
    decision: value.decision,
    requestAuthority,
    noticeText: value.noticeText,
    card: value.card === true,
  };
}

function parseSlackRequestAuthority(
  value: unknown,
): SlackCaseCommand["requestAuthority"] | null {
  const parsed = parseStoredRequestAuthority(value);
  if (!parsed.ok) return null;
  const authority = parsed.value.requestAuthority;
  return authority.kind === "direct_conversation" ||
    authority.kind === "shared_conversation"
    ? authority
    : null;
}

function isPermissionRequestId(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{32}$/u.test(value);
}

function isPermissionNoticeText(value: unknown): value is string {
  return isNonBlankString(value) && value.length <= 1_000;
}

function isFollowUpText(value: unknown): value is string {
  return (
    isNonBlankString(value) && value.length <= APPROVAL_FOLLOW_UP_TEXT_LIMIT
  );
}

function createConnectorParkedCaseWorkTable(sql: SqlStorage): void {
  sql.exec(`CREATE TABLE IF NOT EXISTS connector_parked_case_work (
    request_id TEXT PRIMARY KEY CHECK (length(request_id) = 32),
    payload TEXT NOT NULL CHECK (json_valid(payload)),
    created_at INTEGER NOT NULL CHECK (created_at >= 0),
    decision TEXT CHECK (decision IS NULL OR decision IN ('allow', 'deny')),
    decided_at INTEGER CHECK (decided_at IS NULL OR decided_at >= created_at),
    CHECK ((decision IS NULL) = (decided_at IS NULL))
  )`);
}

type ParkedCaseWorkRow = {
  readonly payload: string;
  readonly decision: string | null;
  readonly decided_at: number | null;
};

export type SlackPermissionParked = Readonly<{
  caseId: string;
  workspaceId: string;
  channelId: string;
  threadTs: string;
  requesterUserId: string | null;
}>;

export function parkSlackPermissionTransaction(
  sql: SqlStorage,
  input: SlackPermissionParkRequest,
  now: number,
): ReturnType<typeof parkSlackPermissionRequest> {
  const identity = ensureConnectorIdentity(sql, input.identity);
  if (!identity.ok) return identity;
  return parkSlackPermissionRequest(sql, input, now);
}

function parkSlackPermissionRequest(
  sql: SqlStorage,
  input: SlackPermissionParkRequest,
  now: number,
):
  | {
      readonly ok: true;
      readonly value: Readonly<{
        kind: "parked" | "duplicate";
        command: SlackCaseCommand;
      }>;
    }
  | { readonly ok: false; readonly error: ConnectorCaseWorkError } {
  const parked = readParkedCaseWork(sql, input.requestId);
  if (parked !== undefined) {
    const command = parseSlackCaseCommand(parseJsonOrNull(parked.payload));
    return command.ok
      ? { ok: true, value: { kind: "duplicate", command: command.value } }
      : { ok: false, error: { code: "connector_permission_invalid" } };
  }
  const sourceCommand = readRunningCaseWorkCommand(
    SLACK_CASE_WORK,
    sql,
    input.sourceEventId,
  );
  if (sourceCommand === null)
    return {
      ok: false,
      error: { code: "connector_permission_source_unavailable" },
    };
  if (
    sourceCommand.organisationId !== input.identity.organisationId ||
    sourceCommand.target.connectorId !== input.identity.connectorId
  )
    return {
      ok: false,
      error: { code: "connector_case_work_identity_mismatch" },
    };
  sql.exec(
    `INSERT INTO connector_parked_case_work (request_id, payload, created_at)
     VALUES (?, ?, ?)`,
    input.requestId,
    JSON.stringify(sourceCommand),
    now,
  );
  return { ok: true, value: { kind: "parked", command: sourceCommand } };
}

export function releaseSlackPermissionTransaction(
  sql: SqlStorage,
  input: SlackPermissionRelease,
  now: number,
): ReturnType<typeof releaseParkedSlackPermission> {
  const identity = ensureConnectorIdentity(sql, input.identity);
  if (!identity.ok) return identity;
  return releaseParkedSlackPermission(sql, input, now);
}

function releaseParkedSlackPermission(
  sql: SqlStorage,
  input: SlackPermissionRelease,
  now: number,
):
  | {
      readonly ok: true;
      readonly value: Readonly<{
        kind: "allowed" | "denied";
        command: SlackCaseCommand;
      }>;
    }
  | { readonly ok: false; readonly error: ConnectorCaseWorkError } {
  const parked = readParkedCaseWork(sql, input.requestId);
  if (parked === undefined)
    return { ok: false, error: { code: "connector_permission_not_found" } };
  const source = parseSlackCaseCommand(parseJsonOrNull(parked.payload));
  if (!source.ok)
    return { ok: false, error: { code: "connector_permission_invalid" } };
  let decision = parked.decision;
  let decidedAt = parked.decided_at;
  if (decision === null || decidedAt === null) {
    decision = input.decision;
    decidedAt = now;
    sql.exec(
      `UPDATE connector_parked_case_work SET decision = ?, decided_at = ?
       WHERE request_id = ? AND decision IS NULL`,
      decision,
      decidedAt,
      input.requestId,
    );
  }
  if (decision !== input.decision)
    return { ok: false, error: { code: "connector_permission_decided" } };
  if (decision === "deny")
    return { ok: true, value: { kind: "denied", command: source.value } };
  const eventId = `${PERMISSION_EVENT_PREFIX}${input.requestId}`;
  if (caseWorkPresence(sql, eventId) !== null)
    return { ok: true, value: { kind: "allowed", command: source.value } };
  const authority = input.requestAuthority;
  if (
    authority === null ||
    authority.kind !== source.value.requestAuthority.kind ||
    authority.requesterPersonId !==
      source.value.requestAuthority.requesterPersonId ||
    authority.connectorId !== source.value.requestAuthority.connectorId ||
    authority.integrationAccountId !==
      source.value.requestAuthority.integrationAccountId ||
    authority.conversationId !== source.value.requestAuthority.conversationId
  )
    return {
      ok: false,
      error: { code: "connector_permission_authority_invalid" },
    };
  const queued = queueDecidedCaseWork(sql, input.identity, {
    ...slackFollowUpCommand(source.value, eventId, decidedAt, [
      { kind: "text", text: SLACK_PERMISSION_RESUME_TEXT },
      ...source.value.event.authored,
    ]),
    requestAuthority: authority,
  });
  if (!queued.ok) return queued;
  return { ok: true, value: { kind: "allowed", command: source.value } };
}

function queueDecidedCaseWork(
  sql: SqlStorage,
  identity: ConnectorIdentity,
  command: SlackCaseCommand,
):
  | { readonly ok: true; readonly value: "queued" | "duplicate" }
  | { readonly ok: false; readonly error: ConnectorCaseWorkError } {
  if (caseWorkPresence(sql, String(command.event.eventId)) !== null)
    return { ok: true, value: "duplicate" };
  const checked = parseSlackCaseCommand(
    parseJsonOrNull(JSON.stringify(command)),
  );
  if (!checked.ok)
    return { ok: false, error: { code: "connector_permission_invalid" } };
  const accepted = acceptConnectorCaseWork(SLACK_CASE_WORK, sql, {
    identity,
    command: checked.value,
  });
  if (!accepted.ok) return accepted;
  return { ok: true, value: "queued" };
}

const APPROVAL_OUTCOME_EVENT_PREFIX = "outcome_";

type SlackApprovalOutcomeRelease = {
  readonly identity: ConnectorIdentity;
  readonly requestId: string;
  readonly text: string;
  readonly wakeId: string | null;
};

export function parseSlackApprovalOutcomeRelease(
  value: unknown,
): SlackApprovalOutcomeRelease | null {
  if (
    !isRecord(value) ||
    !isPermissionRequestId(value.requestId) ||
    !isFollowUpText(value.text) ||
    !(value.wakeId === null || isPermissionRequestId(value.wakeId))
  )
    return null;
  const identity = parseIdentityRecord(value.identity);
  if (identity === null) return null;
  return {
    identity,
    requestId: value.requestId,
    text: value.text,
    wakeId: value.wakeId,
  };
}

export function releaseSlackApprovalOutcomeTransaction(
  sql: SqlStorage,
  input: SlackApprovalOutcomeRelease,
  now: number,
):
  | {
      readonly ok: true;
      readonly value: "queued" | "duplicate" | "not_kept";
    }
  | { readonly ok: false; readonly error: ConnectorCaseWorkError } {
  const identity = ensureConnectorIdentity(sql, input.identity);
  if (!identity.ok) return identity;
  const parked = readParkedCaseWork(sql, input.requestId);
  if (parked === undefined) return { ok: true, value: "not_kept" };
  const source = parseSlackCaseCommand(parseJsonOrNull(parked.payload));
  if (!source.ok)
    return { ok: false, error: { code: "connector_permission_invalid" } };
  let releasedAt = input.wakeId === null ? parked.decided_at : now;
  if (releasedAt === null) {
    releasedAt = now;
    sql.exec(
      `UPDATE connector_parked_case_work SET decision = 'allow', decided_at = ?
       WHERE request_id = ? AND decision IS NULL`,
      releasedAt,
      input.requestId,
    );
  }
  return queueDecidedCaseWork(
    sql,
    input.identity,
    slackFollowUpCommand(
      source.value,
      `${APPROVAL_OUTCOME_EVENT_PREFIX}${input.wakeId ?? input.requestId}`,
      releasedAt,
      [{ kind: "text", text: input.text }],
    ),
  );
}

export function readParkedSlackPermission(
  sql: SqlStorage,
  requestId: string,
): SlackCaseCommand | null {
  const parked = readParkedCaseWork(sql, requestId);
  if (parked === undefined) return null;
  const command = parseSlackCaseCommand(parseJsonOrNull(parked.payload));
  return command.ok ? command.value : null;
}

function readParkedCaseWork(
  sql: SqlStorage,
  requestId: string,
): ParkedCaseWorkRow | undefined {
  return sql
    .exec<ParkedCaseWorkRow>(
      `SELECT payload, decision, decided_at FROM connector_parked_case_work
       WHERE request_id = ?`,
      requestId,
    )
    .toArray()[0];
}

const SIDE_CASE_EVENT_PREFIX = "sidecase_";

export function isSlackSideCaseWork(eventId: string): boolean {
  return eventId.startsWith(SIDE_CASE_EVENT_PREFIX);
}

function createConnectorSideCaseTable(sql: SqlStorage): void {
  sql.exec(`CREATE TABLE IF NOT EXISTS connector_side_case (
    proposal_id TEXT PRIMARY KEY CHECK (length(proposal_id) = 32),
    payload TEXT NOT NULL CHECK (json_valid(payload)),
    created_at INTEGER NOT NULL CHECK (created_at >= 0),
    proposal_ts TEXT,
    thread_ts TEXT,
    link_ts TEXT
  )`);
}

type SlackSideCaseParkRequest = {
  readonly identity: ConnectorIdentity;
  readonly sourceEventId: string;
  readonly proposalId: string;
};

export function parseSlackSideCaseParkRequest(
  value: unknown,
): SlackSideCaseParkRequest | null {
  if (
    !isRecord(value) ||
    !isNonBlankString(value.sourceEventId) ||
    !isSideCaseProposalId(value.proposalId)
  )
    return null;
  const identity = parseIdentityRecord(value.identity);
  if (identity === null) return null;
  return {
    identity,
    sourceEventId: value.sourceEventId,
    proposalId: value.proposalId,
  };
}

export type SlackSideCaseParked = Readonly<{
  caseId: string;
  workspaceId: string;
  channelId: string;
  threadTs: string;
  requesterPersonId: string;
}>;

export function parkSlackSideCaseTransaction(
  sql: SqlStorage,
  input: SlackSideCaseParkRequest,
  now: number,
): ReturnType<typeof parkSlackSideCaseCommand> {
  const identity = ensureConnectorIdentity(sql, input.identity);
  if (!identity.ok) return identity;
  return parkSlackSideCaseCommand(sql, input, now);
}

function parkSlackSideCaseCommand(
  sql: SqlStorage,
  input: SlackSideCaseParkRequest,
  now: number,
):
  | { readonly ok: true; readonly value: SlackCaseCommand }
  | { readonly ok: false; readonly error: ConnectorCaseWorkError } {
  const parked = readParkedSlackSideCase(sql, input.proposalId);
  if (parked !== null) return { ok: true, value: parked.command };
  const sourceCommand = readRunningCaseWorkCommand(
    SLACK_CASE_WORK,
    sql,
    input.sourceEventId,
  );
  if (sourceCommand === null)
    return {
      ok: false,
      error: { code: "connector_side_case_source_unavailable" },
    };
  if (
    sourceCommand.organisationId !== input.identity.organisationId ||
    sourceCommand.target.connectorId !== input.identity.connectorId
  )
    return {
      ok: false,
      error: { code: "connector_case_work_identity_mismatch" },
    };
  sql.exec(
    `INSERT INTO connector_side_case (proposal_id, payload, created_at)
     VALUES (?, ?, ?)`,
    input.proposalId,
    JSON.stringify(sourceCommand),
    now,
  );
  return { ok: true, value: sourceCommand };
}

export type ParkedSlackSideCase = Readonly<{
  command: SlackCaseCommand;
  proposalTs: string | null;
  threadTs: string | null;
  linkTs: string | null;
}>;

type SlackSideCasePost = "proposal" | "thread" | "link";

type ConnectorSideCaseRow = Record<string, SqlStorageValue> & {
  readonly payload: string;
  readonly proposal_ts: string | null;
  readonly thread_ts: string | null;
  readonly link_ts: string | null;
};

export function readParkedSlackSideCase(
  sql: SqlStorage,
  proposalId: string,
): ParkedSlackSideCase | null {
  const row = sql
    .exec<ConnectorSideCaseRow>(
      `SELECT payload, proposal_ts, thread_ts, link_ts FROM connector_side_case
       WHERE proposal_id = ?`,
      proposalId,
    )
    .toArray()[0];
  if (row === undefined) return null;
  const command = parseSlackCaseCommand(parseJsonOrNull(row.payload));
  if (!command.ok) throw new Error("connector_side_case_corrupt");
  return {
    command: command.value,
    proposalTs: row.proposal_ts,
    threadTs: row.thread_ts,
    linkTs: row.link_ts,
  };
}

export function recordSlackSideCasePost(
  sql: SqlStorage,
  proposalId: string,
  post: SlackSideCasePost,
  ts: string,
): void {
  const column = SIDE_CASE_POST_COLUMNS[post];
  sql.exec(
    `UPDATE connector_side_case SET ${column} = ?
     WHERE proposal_id = ? AND ${column} IS NULL`,
    ts,
    proposalId,
  );
}

const SIDE_CASE_POST_COLUMNS: Readonly<Record<SlackSideCasePost, string>> = {
  proposal: "proposal_ts",
  thread: "thread_ts",
  link: "link_ts",
};

export function slackSideCaseCommand(
  source: SlackCaseCommand,
  input: Readonly<{
    proposalId: string;
    brief: string;
    receivedAt: number;
    threadTs: string;
    thread: Pick<SlackCaseCommand["event"], "sessionId" | "threadKey">;
    starter: Pick<
      SlackCaseCommand,
      "principalId" | "userId" | "requestAuthority"
    > &
      Readonly<{ author: SlackCaseCommand["event"]["author"] }>;
    target: SlackCaseCommand["target"];
  }>,
): SlackCaseCommand {
  const eventId = `${SIDE_CASE_EVENT_PREFIX}${input.proposalId}`;
  return {
    ...source,
    requestId: eventId as RequestId,
    receivedAt: input.receivedAt,
    principalId: input.starter.principalId,
    userId: input.starter.userId,
    requestAuthority: input.starter.requestAuthority,
    event: {
      ...source.event,
      trigger: "mention",
      sessionId: input.thread.sessionId,
      threadKey: input.thread.threadKey,
      eventId: eventId as SlackEventId,
      eventTs: input.threadTs,
      messageTs: input.threadTs,
      threadTs: input.threadTs,
      author: input.starter.author,
      authored: [{ kind: "text", text: input.brief }],
      files: [],
    },
    target: input.target,
  };
}

export function acceptSlackSideCaseWork(
  sql: SqlStorage,
  identity: ConnectorIdentity,
  command: SlackCaseCommand,
):
  | { readonly ok: true; readonly value: ConnectorCaseWorkAcceptance }
  | { readonly ok: false; readonly error: ConnectorCaseWorkError } {
  if (!isSlackSideCaseWork(String(command.event.eventId)))
    return { ok: false, error: { code: "connector_side_case_invalid" } };
  const parsed = parseSlackCaseCommand(
    parseJsonOrNull(JSON.stringify(command)),
  );
  if (!parsed.ok)
    return { ok: false, error: { code: "connector_side_case_invalid" } };
  return acceptConnectorCaseWork(SLACK_CASE_WORK, sql, {
    identity,
    command: parsed.value,
  });
}

function slackCaseEventId(command: SlackCaseCommand): string {
  return command.event.eventId;
}

function stableSlackCaseCommandJson(command: SlackCaseCommand): string {
  return JSON.stringify({
    type: command.type,
    organisationId: command.organisationId,
    integrationAccountId: command.integrationAccountId,
    event: stableSlackCaseEvent(command),
    principalId: command.principalId,
    requestAuthority: command.requestAuthority,
    target: {
      caseId: command.target.caseId,
      connectorId: command.target.connectorId,
      sessionId: command.target.sessionId,
      assignmentId: command.target.assignmentId,
    },
  });
}

function slackNativeMessageId(command: SlackCaseCommand): string {
  const event = command.event;
  return `slack_message:${event.workspaceId}:${event.channelId}:${event.messageTs}`;
}

function stableSlackCaseEvent(
  command: SlackCaseCommand,
): Omit<SlackCaseCommand["event"], "eventId" | "trigger"> {
  const event = command.event;
  return {
    surfaceKind: event.surfaceKind,
    appId: event.appId,
    workspaceId: event.workspaceId,
    channelId: event.channelId,
    sessionId: event.sessionId,
    threadKey: event.threadKey,
    eventTs: event.eventTs,
    messageTs: event.messageTs,
    threadTs: event.threadTs,
    author: event.author,
    authored: event.authored,
    files: event.files,
  };
}
