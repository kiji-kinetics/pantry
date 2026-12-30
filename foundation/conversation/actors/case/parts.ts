import type { RequestAuthority } from "@kiji-kinetics/contracts";
import type { CommerceProviderReceipt } from "@kiji-kinetics/control-api";
import type { Variant } from "@kiji-kinetics/type-utils";
import type { ConversationExecution } from "../../chat/execution";
import type { Env } from "@kiji-kinetics/kernel/env";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import type { ConversationCaseActor } from "../case-direct-processing";
import type { ApprovalFollowUp } from "./approval-follow-up";
import type { CaseCommerceProposalBody, CaseEntityPlaneCommand } from "./types";

export type CaseParts = Readonly<{
  commerce: CaseCommercePart;
  inbox: CaseInboxPart;
  portalChat: CasePortalChatPart;
  approvalFollowUp: CaseApprovalFollowUpPart;
}>;

export type CaseCommercePart = Readonly<{
  parseProposalBody(
    value: Readonly<{
      action: unknown;
      authority: unknown;
      provenance: unknown;
    }>,
  ): CaseCommerceProposalBody | null;
  parseEntityPlaneCommand(value: unknown): CaseEntityPlaneCommand | null;
  parseProviderReceipt(value: unknown): CommerceProviderReceipt | null;
}>;

export type CaseInboxPart = Readonly<{
  triggerConnectorId(
    authority: Variant<RequestAuthority, "agent_mailbox" | "whatsapp_support">,
  ): string;
}>;

type CasePortalChatPart = Readonly<{
  resumeExecution(
    env: Env,
    scope: OrganisationExecutionScope,
    execution: ConversationExecution,
    caseActor: ConversationCaseActor,
  ): Promise<"settled" | "pending">;
}>;

type CaseApprovalFollowUpPart = Readonly<{
  start(
    env: Env,
    scope: OrganisationExecutionScope,
    followUp: ApprovalFollowUp,
  ): Promise<"started" | "none">;
}>;

let provided: CaseParts | null = null;

export function provideCaseParts(parts: CaseParts): void {
  provided = parts;
}

export function caseParts(): CaseParts {
  if (provided === null)
    throw new Error("The Case parts are read before the Case actor started.");
  return provided;
}
