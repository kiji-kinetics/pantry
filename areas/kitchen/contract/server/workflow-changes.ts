import type { ProposalChangeSummary } from "@kiji-kinetics/bakery-workflow/changes";
import type { RunFinding } from "@kiji-kinetics/bakery-workflow/findings";
import type { Env } from "@kiji-kinetics/kernel/env";
import type {
  ControlSessionId,
  OrganisationId,
} from "@kiji-kinetics/kernel/ids";
import { definePort } from "@kiji-kinetics/kernel/port";
import type { UserId } from "@kiji-kinetics/control-api/ids";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";

export type WorkflowChangeCommand = Readonly<{
  workflowId: string;
  title: string;
  baseDigest: string;
  proposedDigest: string;
  reason: string;
  findings: readonly RunFinding[];
  change: ProposalChangeSummary;
  sessionId: string;
  turnId: string;
  operationId: string;
}>;

export type WorkflowRevisionReceipt = Readonly<{
  workflowId: string;
  revision: number;
  digest: string;
  baseDigest: string | null;
  scenarioDigest: string;
  appliedBy: string;
  appliedAt: number;
  proposalId: string | null;
  sessionId: string | null;
  turnId: string | null;
  operationId: string | null;
}>;

export type ApprovedWorkflowChange =
  | Readonly<{ kind: "applied"; receipt: WorkflowRevisionReceipt }>
  | Readonly<{ kind: "revision_conflict" }>
  | Readonly<{ kind: "human_intervention"; steps: readonly string[] }>
  | Readonly<{ kind: "invalid" }>
  | Readonly<{ kind: "draft_unavailable" }>;

type ApplyApprovedWorkflowChange = (
  env: Env,
  execution: OrganisationExecutionScope,
  organisationId: OrganisationId,
  draftId: string,
  command: WorkflowChangeCommand,
  approver: Readonly<{ userId: UserId; controlSessionId: ControlSessionId }>,
) => Promise<ApprovedWorkflowChange>;

export type WorkflowChanges = Readonly<{
  applyApprovedWorkflowChange: ApplyApprovedWorkflowChange;
  parseWorkflowChangeCommand: (raw: unknown) => WorkflowChangeCommand | null;
}>;

export const workflowChanges = definePort<WorkflowChanges>("workflow_changes");
