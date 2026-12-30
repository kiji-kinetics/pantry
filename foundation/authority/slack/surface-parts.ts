import type { RequestAuthority } from "@kiji-kinetics/contracts";
import type {
  RequestableCapability,
  RequestableEntityTypeRead,
} from "../authorization/requestable-capabilities";
import type { AgentPermissionRequest } from "../data/agent-permission-request";
import type {
  HeldOutputReason,
  HeldOutputRequest,
} from "../data/held-output-request";
import type { OrganisationDatabase } from "@kiji-kinetics/kernel/database-handles";
import type { Env } from "@kiji-kinetics/kernel/env";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import type { FlowLabel } from "../policy/information-flow";
import { definePort } from "@kiji-kinetics/kernel/port";

export type SlackConversationFact = Readonly<{
  isPrivate: boolean;
  reachesOutside: boolean;
  memberIds: readonly string[] | null;
}>;

export type SlackSurfaceParts = Readonly<{
  heldOutputNoticeText(reason: HeldOutputReason): string;
  heldEffectNoticeText(reason: HeldOutputReason): string;
  permissionRequestNoticeText(
    capabilityIds: readonly RequestableCapability[],
    entityTypeReads: readonly RequestableEntityTypeRead[],
  ): string;
  cardOnlyReplyInstruction: string;
  readConversationFact(
    env: Env,
    database: OrganisationDatabase,
    organisationId: OrganisationId,
    channelId: string,
  ): Promise<SlackConversationFact | null>;
  conversationReachesOutside(
    env: Env,
    authority: RequestAuthority,
    label: FlowLabel,
    channelId: string,
  ): Promise<boolean>;
  releaseAgentPermissionDecision(
    env: Env,
    scope: OrganisationExecutionScope,
    stored: AgentPermissionRequest,
  ): Promise<boolean>;
  releaseHeldOutputDecision(
    env: Env,
    scope: OrganisationExecutionScope,
    stored: HeldOutputRequest,
  ): Promise<boolean>;
}>;

export const slackSurfaceParts = definePort<SlackSurfaceParts>(
  "slack_surface_parts",
);
