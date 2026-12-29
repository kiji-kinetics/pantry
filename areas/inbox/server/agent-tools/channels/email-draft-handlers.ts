import type { EmailDraftRead } from "../../actors/email-draft";
import type {
  CaseAssignment,
  HarnessTurnLease,
} from "@kiji-kinetics/contracts";
import type { Env } from "@kiji-kinetics/kernel/env";
import { requireActiveOrganisationActorAtPlacement } from "@kiji-kinetics/actor-runtime/actors/actor-router";
import type { InboxOrganisationActor } from "../../actors/organisation/organisation-inbox-rpc";
import {
  SessionExecutionAdmission,
  requireSessionExecution,
} from "@kiji-kinetics/agent/actors/session-execution-admission";
import { readSessionTurnFlowBinding as readPersistedSessionTurnFlowBinding } from "@kiji-kinetics/agent/actors/agent-session-information-flow";
import { listOrganisationMembers } from "@kiji-kinetics/tenancy/data/control-plane";
import type { SessionToolContext } from "@kiji-kinetics/agent/agent-tools/context";

export async function readEmailDraftForEmbeddedHarness(
  context: SessionToolContext,
): Promise<EmailDraftRead> {
  const { env, storage, execution, lease, assignment } = context;
  await requireSessionExecution(execution, lease);
  const organisationId = execution.scope.organisationId;
  await authorizeEmailDraftThreadRead(
    env,
    storage,
    execution,
    lease,
    assignment,
  );
  const organisation = await requireActiveOrganisationActorAtPlacement({
    env,
    organisationId,
    placement: execution.scope.placement,
    now: Date.now(),
  });
  await requireSessionExecution(execution, lease);
  const result = await organisation.readEmailDraft({ organisationId });
  await requireSessionExecution(execution, lease);
  if (!result.ok) {
    throw new Error(`Email draft unavailable: ${result.error.code}`);
  }
  return result.value;
}

/**
 * The read of the draft is open in the Slack thread that an owner or an admin
 * connected to it, for a member of that thread's turn.
 */
async function authorizeEmailDraftThreadRead(
  env: Env,
  storage: DurableObjectStorage,
  execution: SessionExecutionAdmission,
  lease: HarnessTurnLease,
  assignment: CaseAssignment,
): Promise<void> {
  await requireSessionExecution(execution, lease);
  const organisationId = execution.scope.organisationId;
  if (assignment.sessionId !== lease.session.sessionId) {
    throw new Error("Email draft read authority unavailable");
  }
  const authority = lease.requestAuthority;
  if (authority.kind !== "shared_conversation") {
    throw new Error("Email draft read requires its connected Slack thread");
  }
  const members = await listOrganisationMembers({
    db: execution.scope.database,
    organisationId,
  });
  const isMember = members.some(
    (candidate) =>
      candidate.personId === authority.requesterPersonId &&
      candidate.role === authority.role,
  );
  if (!isMember) {
    throw new Error(
      "Email draft read requester is no longer an organisation member",
    );
  }
  const organisation =
    await requireActiveOrganisationActorAtPlacement<InboxOrganisationActor>({
      env,
      organisationId,
      placement: execution.scope.placement,
      now: Date.now(),
    });
  await requireSessionExecution(execution, lease);
  const sharing = await organisation.readEmailDraftThread({
    organisationId,
    caseId: assignment.caseId,
  });
  if (
    sharing === null ||
    sharing.caseId !== assignment.caseId ||
    sharing.integrationAccountId !== authority.integrationAccountId ||
    sharing.conversationId !== authority.conversationId
  ) {
    throw new Error(
      "Connect this Slack thread from the email draft before reading it",
    );
  }
  const current = await readPersistedSessionTurnFlowBinding(storage.sql, {
    organisationId,
    sessionId: lease.session.sessionId,
    turnId: lease.turn.turnId,
  });
  if (
    !current.ok ||
    current.value === null ||
    current.value.authorityPartitionDigest !== lease.authorityPartitionDigest
  ) {
    throw new Error("Email draft information-flow authority unavailable");
  }
  await requireSessionExecution(execution, lease);
}
