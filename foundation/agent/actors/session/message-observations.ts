import type {
  HarnessTurnLease,
  StoredMessageAttachment,
} from "@kiji-kinetics/contracts";
import {
  createCurrentSourceFlowLabel,
  ObservationEvidence,
  outsideWrittenFlowLabel,
  type FlowLabel,
} from "@kiji-kinetics/authority/policy/index";
import { admitSessionInformationFlowObservation } from "../agent-session-information-flow";
import {
  SessionExecutionAdmission,
  requireSessionExecution,
} from "../session-execution-admission";
import type { MessageLinkReceipt } from "../../messages/link-reader";

export type MessageObservationContext = Readonly<{
  execution: SessionExecutionAdmission;
  storage: DurableObjectStorage;
  lease: HarnessTurnLease;
  caseId: string;
}>;

export async function recordMessageAttachmentObservation(
  context: MessageObservationContext,
  observed: Readonly<{ attachment: StoredMessageAttachment }>,
): Promise<void> {
  await admitMessageObservation(context, {
    what: "Message attachment",
    entryId: String(observed.attachment.id),
    contentDigest: String(observed.attachment.sha256),
    label: ingressLabel,
  });
}

export async function recordMessageLinkObservation(
  context: MessageObservationContext,
  observed: Readonly<{ receipt: MessageLinkReceipt }>,
): Promise<void> {
  await admitMessageObservation(context, {
    what: "Message link",
    entryId: `message_link:${observed.receipt.finalOrigin}:${observed.receipt.pathDigest}`,
    contentDigest: observed.receipt.contentDigest,
    label: async (current) =>
      outsideWrittenFlowLabel(await ingressLabel(current)),
  });
}

async function ingressLabel(
  context: MessageObservationContext,
): Promise<FlowLabel> {
  const label = await createCurrentSourceFlowLabel({
    kind: "ingress",
    db: context.execution.scope.database,
    authority: context.lease.requestAuthority,
  });
  if (!label.ok) {
    throw new Error(`Message flow label is unavailable: ${label.error.code}`);
  }
  return label.value;
}

async function admitMessageObservation(
  context: MessageObservationContext,
  read: Readonly<{
    what: string;
    entryId: string;
    contentDigest: string;
    label: (context: MessageObservationContext) => Promise<FlowLabel>;
  }>,
): Promise<void> {
  await requireSessionExecution(context.execution, context.lease);
  const observedAt = Date.now();
  const inputLabel = await read.label(context);
  const evidence = await ObservationEvidence.create({
    source: {
      kind: "case_entry",
      caseId: context.caseId,
      entryId: read.entryId,
    },
    sourceRevision: observedAt,
    contentDigest: read.contentDigest,
    inputLabel,
    observedAt,
  });
  if (!evidence.ok) {
    throw new Error(
      `${read.what} observation is invalid: ${evidence.error.code}`,
    );
  }
  await requireSessionExecution(context.execution, context.lease);
  const admitted = await admitSessionInformationFlowObservation({
    authorizeCommit: requireSessionExecution.bind(
      null,
      context.execution,
      context.lease,
    ),
    sql: context.storage.sql,
    transactionSync: context.storage.transactionSync.bind(context.storage),
    organisationId: context.execution.scope.organisationId,
    sessionId: context.lease.session.sessionId,
    turnId: context.lease.turn.turnId,
    authorityPartitionDigest: context.lease.authorityPartitionDigest,
    inputLabel,
    observation: evidence.value,
    observedAt,
  });
  if (!admitted.ok) {
    throw new Error(
      `${read.what} information-flow commit failed: ${admitted.error.code}`,
    );
  }
}
