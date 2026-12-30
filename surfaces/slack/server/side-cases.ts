import type { OrganisationDatabase } from "@kiji-kinetics/kernel/database-handles";
import type { Env } from "@kiji-kinetics/kernel/env";
import {
  isSideCaseProposalId,
  isUserId,
  type UserId,
} from "@kiji-kinetics/control-api";
import type { HarnessTurnLease } from "@kiji-kinetics/contracts";
import { isNonNegativeInteger, isString } from "@kiji-kinetics/std";

import { decideStoredFlowConversationSink } from "@kiji-kinetics/conversation/actors/case-conversation-sink";
import {
  continuesOwnClaim,
  prepareSlackSideCaseDestination,
  prepareSlackSideCaseProposal,
  sideCasePhase,
  writeSideCaseTransition,
} from "@kiji-kinetics/conversation/chat/side-case-transition";
import {
  admitSideCaseObservation,
  isValidSideCaseContent,
  SIDE_CASE_LIFETIME_MS,
  SIDE_CASE_OPEN_LIMIT,
  sideCaseContentDigest,
  sideCaseProposalId,
} from "@kiji-kinetics/conversation/chat/side-cases";
import { parseStrictPersonId, type PersonId } from "@kiji-kinetics/kernel/ids";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import { FlowBinding } from "@kiji-kinetics/authority/policy/information-flow/index";
import { parseSlackUserId, type SlackUserId } from "./events";
import type { SessionSideCase } from "@kiji-kinetics/agent/actors/session/conversation-port";

export const SLACK_SIDE_CASE_START_ACTION = "pantry_side_case_start";

const SLACK_SIDE_CASE_HARNESS_INSTRUCTION =
  "This thread started from a side Case proposal in another Slack thread. The first message is that proposal's brief. Do the work that the brief describes. Approvals and effects in the other thread do not authorize actions here.";

type SlackSideCaseStatus = "open" | "starting" | "started";

export type SlackSideCaseProposal = Readonly<{
  proposalId: string;
  sourceCaseId: string;
  sourceSessionId: string;
  sourceTurnId: string;
  connectorId: string;
  workspaceId: string;
  channelId: string;
  sourceThreadTs: string;
  requestedByPersonId: PersonId;
  title: string;
  brief: string;
  contentDigest: string;
  flowBinding: FlowBinding;
  status: SlackSideCaseStatus;
  decidedByUserId: UserId | null;
  decidedBySlackUserId: SlackUserId | null;
  destinationThreadTs: string | null;
  destinationCaseId: string | null;
  createdAt: number;
  decidedAt: number | null;
  expiresAt: number;
}>;

export async function storeSlackSideCaseProposal(
  execution: OrganisationExecutionScope,
  input: Readonly<{
    sourceCaseId: string;
    sourceSessionId: string;
    sourceTurnId: string;
    connectorId: string;
    workspaceId: string;
    channelId: string;
    sourceThreadTs: string;
    requestedByPersonId: PersonId;
    title: string;
    brief: string;
    flowBinding: FlowBinding;
    now: number;
  }>,
): Promise<
  | Readonly<{ kind: "proposed"; proposal: SlackSideCaseProposal }>
  | Readonly<{ kind: "limit_reached" }>
> {
  if (!isValidSideCaseContent(input)) throw new Error("side_case_invalid");
  const proposalId = await sideCaseProposalId({
    sessionId: input.sourceSessionId,
    turnId: input.sourceTurnId,
    title: input.title,
    brief: input.brief,
  });
  await prepareSlackSideCaseProposal(execution, {
    proposalId,
    sourceCaseId: input.sourceCaseId,
    sourceSessionId: input.sourceSessionId,
    sourceTurnId: input.sourceTurnId,
    connectorId: input.connectorId,
    workspaceId: input.workspaceId,
    channelId: input.channelId,
    sourceThreadTs: input.sourceThreadTs,
    requestedByPersonId: input.requestedByPersonId,
    title: input.title,
    brief: input.brief,
    contentDigest: await sideCaseContentDigest(input),
    flowBindingJson: JSON.stringify(input.flowBinding.toJSON()),
    now: input.now,
    expiresAt: input.now + SIDE_CASE_LIFETIME_MS,
    openLimit: SIDE_CASE_OPEN_LIMIT,
  }).run();
  if (!(await execution.isActive()))
    throw new Error("side_case_placement_conflict");
  const stored = await readSlackSideCaseProposal(
    execution.database,
    execution.organisationId,
    proposalId,
  );
  if (stored === null) return { kind: "limit_reached" };
  if (
    stored.sourceCaseId !== input.sourceCaseId ||
    stored.sourceTurnId !== input.sourceTurnId ||
    stored.channelId !== input.channelId ||
    stored.sourceThreadTs !== input.sourceThreadTs
  )
    throw new Error("side_case_identity_conflict");
  return { kind: "proposed", proposal: stored };
}

export async function readSlackSideCaseProposal(
  db: OrganisationDatabase,
  organisationId: string,
  proposalId: string,
): Promise<SlackSideCaseProposal | null> {
  if (!isSideCaseProposalId(proposalId)) return null;
  const raw = await db
    .prepare(
      "SELECT * FROM side_case_proposal WHERE organisation_id = ? AND proposal_id = ? AND source_kind = 'slack_thread'",
    )
    .bind(organisationId, proposalId)
    .first();
  return raw === null ? null : parseSlackProposalRow(raw);
}

type SlackSideCaseStarter = Readonly<{
  userId: UserId;
  slackUserId: SlackUserId;
}>;

type SlackSideCaseClaim =
  | Readonly<{ ok: true; proposal: SlackSideCaseProposal }>
  | Readonly<{
      ok: false;
      code: "side_case_expired" | "side_case_started_by_another";
    }>;

export async function claimSlackSideCaseStart(
  execution: OrganisationExecutionScope,
  proposal: SlackSideCaseProposal,
  starter: SlackSideCaseStarter,
  now: number,
): Promise<SlackSideCaseClaim> {
  const phase = sideCasePhase(proposal, now);
  if (phase === "expired") return { ok: false, code: "side_case_expired" };
  if (phase === "open" && !continuesOwnClaim(proposal, starter.userId)) {
    const moved = await writeSideCaseTransition(
      execution,
      "slack_thread",
      proposal,
      {
        event: "claim",
        userId: starter.userId,
        slackUserId: starter.slackUserId,
        destination: null,
      },
      now,
    );
    if (!moved.ok && moved.error === "side_case_placement_conflict")
      throw new Error("side_case_placement_conflict");
  }
  const claimed = await readSlackSideCaseProposal(
    execution.database,
    execution.organisationId,
    proposal.proposalId,
  );
  if (claimed === null) throw new Error("side_case_unavailable");
  if (claimed.status === "open") return { ok: false, code: "side_case_expired" };
  return claimed.decidedByUserId === starter.userId &&
    claimed.decidedBySlackUserId === starter.slackUserId
    ? { ok: true, proposal: claimed }
    : { ok: false, code: "side_case_started_by_another" };
}

export async function recordSlackSideCaseDestination(
  execution: OrganisationExecutionScope,
  proposal: SlackSideCaseProposal,
  destination: Readonly<{ threadTs: string; caseId: string }>,
): Promise<SlackSideCaseProposal> {
  await prepareSlackSideCaseDestination(execution, {
    threadTs: destination.threadTs,
    caseId: destination.caseId,
    proposalId: proposal.proposalId,
    decidedByUserId: proposal.decidedByUserId,
    decidedAt: proposal.decidedAt,
  }).run();
  if (!(await execution.isActive()))
    throw new Error("side_case_placement_conflict");
  const recorded = await readSlackSideCaseProposal(
    execution.database,
    execution.organisationId,
    proposal.proposalId,
  );
  if (
    recorded === null ||
    recorded.destinationThreadTs !== destination.threadTs ||
    recorded.destinationCaseId !== destination.caseId
  )
    throw new Error("side_case_destination_conflict");
  return recorded;
}

export async function settleSlackSideCaseStart(
  execution: OrganisationExecutionScope,
  proposal: SlackSideCaseProposal,
  now: number,
): Promise<void> {
  const moved = await writeSideCaseTransition(
    execution,
    "slack_thread",
    proposal,
    { event: "start" },
    now,
  );
  if (!moved.ok && moved.error === "side_case_placement_conflict")
    throw new Error("side_case_placement_conflict");
}

async function admitSlackSideCaseInformationFlow(
  storage: DurableObjectStorage,
  lease: HarnessTurnLease,
  proposal: SlackSideCaseProposal,
  authorizeCommit: () => void | Promise<void>,
  env: Env,
): Promise<void> {
  const authority = lease.requestAuthority;
  if (
    (authority.kind !== "direct_conversation" &&
      authority.kind !== "shared_conversation") ||
    authority.conversationId !== proposal.channelId ||
    authority.connectorId !== proposal.connectorId
  )
    throw new Error("side_case_forbidden");
  const decision = await decideStoredFlowConversationSink(
    authority,
    proposal.flowBinding,
    proposal.channelId,
    env,
  );
  if (!decision.ok) throw new Error("side_case_forbidden");
  await admitSideCaseObservation(storage, lease, proposal, authorizeCommit);
}

export type SlackSideCaseMessage = Readonly<{
  text: string;
  blocks: readonly Record<string, unknown>[];
}>;

export function slackSideCaseProposalMessage(
  proposal: Pick<SlackSideCaseProposal, "proposalId" | "title" | "brief">,
): SlackSideCaseMessage {
  return {
    text: `Side Case proposed: ${escapeSlackText(proposal.title)}`,
    blocks: [
      contextBlock(
        "Sous Chef proposes this separate work. Start it to open a new thread for it.",
      ),
      { type: "header", text: plainText(proposal.title) },
      { type: "section", text: plainText(proposal.brief) },
      {
        type: "actions",
        elements: [
          {
            type: "button",
            action_id: SLACK_SIDE_CASE_START_ACTION,
            value: proposal.proposalId,
            style: "primary",
            text: plainText("Start thread"),
          },
        ],
      },
    ],
  };
}

export function slackSideCaseStartedMessage(
  proposal: Pick<SlackSideCaseProposal, "title" | "brief">,
  starter: SlackUserId,
  threadUrl: string,
): SlackSideCaseMessage {
  return {
    text: `Side Case started: ${escapeSlackText(proposal.title)}`,
    blocks: [
      { type: "header", text: plainText(proposal.title) },
      { type: "section", text: plainText(proposal.brief) },
      contextBlock(`<@${starter}> started this side Case in <${threadUrl}|a new thread>.`),
    ],
  };
}

export function slackSideCaseThreadMessage(
  proposal: Pick<SlackSideCaseProposal, "title" | "brief">,
  starter: SlackUserId,
  sourceThreadUrl: string,
): SlackSideCaseMessage {
  return {
    text: `Side Case: ${escapeSlackText(proposal.title)}`,
    blocks: [
      { type: "header", text: plainText(proposal.title) },
      { type: "section", text: plainText(proposal.brief) },
      contextBlock(
        `Proposed in <${sourceThreadUrl}|another thread>. <@${starter}> started it. Reply in this thread to continue.`,
      ),
    ],
  };
}

export function slackSideCaseLinkMessage(
  proposal: Pick<SlackSideCaseProposal, "title">,
  starter: SlackUserId,
  threadUrl: string,
): SlackSideCaseMessage {
  const line = `<@${starter}> started the side Case “${escapeSlackText(proposal.title)}” in <${threadUrl}|a new thread>.`;
  return { text: line, blocks: [{ type: "section", text: mrkdwn(line) }] };
}

function escapeSlackText(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

function plainText(text: string): Record<string, unknown> {
  return { type: "plain_text", text, emoji: false };
}

function mrkdwn(text: string): Record<string, unknown> {
  return { type: "mrkdwn", text };
}

function contextBlock(text: string): Record<string, unknown> {
  return { type: "context", elements: [mrkdwn(text)] };
}

export async function slackThreadSideCase(
  raw: Record<string, unknown>,
): Promise<SessionSideCase> {
  const proposal = await parseSlackProposalRow(raw);
  return {
    instruction: SLACK_SIDE_CASE_HARNESS_INSTRUCTION,
    admit: (input) =>
      admitSlackSideCaseInformationFlow(
        input.storage,
        input.lease,
        proposal,
        input.authorizeCommit,
        input.env,
      ),
  };
}

async function parseSlackProposalRow(
  raw: Record<string, unknown>,
): Promise<SlackSideCaseProposal> {
  const {
    proposal_id: proposalId,
    source_case_id: sourceCaseId,
    source_session_id: sourceSessionId,
    source_turn_id: sourceTurnId,
    source_connector_id: connectorId,
    source_workspace_id: workspaceId,
    source_channel_id: channelId,
    source_thread_ts: sourceThreadTs,
    requested_by_person_id: requestedByPersonId,
    title,
    brief,
    content_digest: contentDigest,
    flow_binding_json: flowBindingJson,
    status,
    decided_by_user_id: decidedByUserId,
    decided_by_slack_user_id: decidedBySlackUserId,
    destination_thread_ts: destinationThreadTs,
    destination_case_id: destinationCaseId,
    created_at: createdAt,
    decided_at: decidedAt,
    expires_at: expiresAt,
  } = raw;
  const requester = parseStrictPersonId(requestedByPersonId);
  if (
    raw.source_kind !== "slack_thread" ||
    !isSideCaseProposalId(proposalId) ||
    typeof sourceCaseId !== "string" ||
    typeof sourceSessionId !== "string" ||
    typeof sourceTurnId !== "string" ||
    typeof connectorId !== "string" ||
    typeof workspaceId !== "string" ||
    typeof channelId !== "string" ||
    typeof sourceThreadTs !== "string" ||
    requester === null ||
    typeof title !== "string" ||
    typeof brief !== "string" ||
    typeof contentDigest !== "string" ||
    typeof flowBindingJson !== "string" ||
    !isSlackSideCaseStatus(status) ||
    !isNonNegativeInteger(createdAt) ||
    !isNonNegativeInteger(expiresAt)
  )
    throw new Error("side_case_storage_invalid");
  const decidedBy = nullable(decidedByUserId, isUserId);
  const decidedBySlack = nullable(decidedBySlackUserId, isSlackUserId);
  const destinationThread = nullable(destinationThreadTs, isString);
  const destinationCase = nullable(destinationCaseId, isString);
  const decided = nullable(decidedAt, isNonNegativeInteger);
  if (
    decidedBy === undefined ||
    decidedBySlack === undefined ||
    destinationThread === undefined ||
    destinationCase === undefined ||
    decided === undefined
  )
    throw new Error("side_case_storage_invalid");
  const binding = await FlowBinding.restore(JSON.parse(flowBindingJson));
  if (
    !binding.ok ||
    (await sideCaseContentDigest({ title, brief })) !== contentDigest
  )
    throw new Error("side_case_storage_invalid");
  return {
    proposalId,
    sourceCaseId,
    sourceSessionId,
    sourceTurnId,
    connectorId,
    workspaceId,
    channelId,
    sourceThreadTs,
    requestedByPersonId: requester,
    title,
    brief,
    contentDigest,
    flowBinding: binding.value,
    status,
    decidedByUserId: decidedBy,
    decidedBySlackUserId: decidedBySlack,
    destinationThreadTs: destinationThread,
    destinationCaseId: destinationCase,
    createdAt,
    decidedAt: decided,
    expiresAt,
  };
}

const SLACK_SIDE_CASE_STATUSES: Readonly<Record<SlackSideCaseStatus, true>> = {
  open: true,
  starting: true,
  started: true,
};

function isSlackSideCaseStatus(value: unknown): value is SlackSideCaseStatus {
  return (
    typeof value === "string" && Object.hasOwn(SLACK_SIDE_CASE_STATUSES, value)
  );
}

function isSlackUserId(value: unknown): value is SlackUserId {
  return typeof value === "string" && parseSlackUserId(value, "user").ok;
}

function nullable<T>(
  value: unknown,
  guard: (candidate: unknown) => candidate is T,
): T | null | undefined {
  if (value === null) return null;
  return guard(value) ? value : undefined;
}
