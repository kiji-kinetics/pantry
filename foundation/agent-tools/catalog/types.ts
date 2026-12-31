import type { CodemodeRemote } from "@earendil-works/pi-codemode/portable";
import type {
  AuthorizedHarnessToolResult,
  CodeModeExecutionOutcome,
  FileContextProvider,
} from "@kiji-kinetics/contracts";
import type { IntegrationAccountId } from "@kiji-kinetics/kernel/ids";
import type { Result } from "@kiji-kinetics/kernel/result";
import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import type { RequestableCapability } from "@kiji-kinetics/authority/authorization/requestable-capabilities";
import type { JsonSchema } from "./selection";
import type { ToolCallSummary } from "../action-record";

export type CanonicalFileReference = Readonly<{
  readonly integrationAccountId: IntegrationAccountId;
  readonly provider: FileContextProvider;
  readonly providerFileId: string;
}>;

export type FileSearchToolResult = Readonly<{
  readonly reference: CanonicalFileReference;
  readonly segmentIndex: number;
  readonly sourceRevision: number;
  readonly title: string;
  readonly displayPath: string;
  readonly deepLink: string;
  readonly excerpt: string;
  readonly metadataOnlyReason: string | null;
}>;

export type FileReadToolResult =
  | Readonly<{
      readonly kind: "content";
      readonly reference: CanonicalFileReference;
      readonly title: string;
      readonly displayPath: string;
      readonly deepLink: string;
      readonly startSegment: number;
      readonly segments: readonly string[];
      readonly continuation:
        | Readonly<{ readonly kind: "complete" }>
        | Readonly<{ readonly kind: "more"; readonly nextSegment: number }>;
    }>
  | Readonly<{
      readonly kind: "metadata_only";
      readonly reference: CanonicalFileReference;
      readonly title: string;
      readonly displayPath: string;
      readonly deepLink: string;
      readonly reason: string;
    }>;

export type HarnessCodeModeSandbox = (executionId: string) => CodemodeRemote;

export type HarnessNativeCodeMode =
  | {
      readonly kind: "enabled";
      readonly sandbox: HarnessCodeModeSandbox | null;
      readonly admission: HarnessCodeModeAdmission;
      executeTool(
        executionLease: HarnessCodeModeExecutionLease,
        name: string,
        inputJson: string,
        callId: string,
      ): Promise<AuthorizedHarnessToolResult>;
      claimedCapabilities(callId: string): readonly string[];
      callSummary(callId: string): ToolCallSummary | null;
      authorizeSources(
        capabilities: readonly string[],
      ): Promise<Result<null, { readonly detail: string }>>;
    }
  | {
      readonly kind: "disabled";
      readonly sandbox?: never;
      readonly admission?: never;
      readonly executeTool?: never;
      readonly claimedCapabilities?: never;
      readonly callSummary?: never;
      readonly authorizeSources?: never;
    };

export type HarnessToolDefinition = {
  readonly type: "function";
  readonly name: string;
  readonly description: string;
  readonly strict: true;
  readonly parameters: JsonSchema;
};

export type HarnessCodeModeAuthority = {
  readonly mode: "hybrid";
  readonly catalogDigest: string;
  readonly definitions: readonly HarnessToolDefinition[];
  readonly codeMode: HarnessNativeCodeMode;
  readonly claimCapability: HarnessCapabilityClaim;
  executeTool(
    name: string,
    inputJson: string,
    callId: string,
  ): Promise<AuthorizedHarnessToolResult>;
};

export type HarnessCatalogSelection = {
  readonly allowedCapabilities: readonly HarnessCapabilityName[];
  readonly bakerySurfaceCommands?: readonly string[];
  readonly memoryProposal?: boolean;
  readonly followUp?: boolean;
  readonly sideCaseProposal?: boolean;
  readonly chatKeep?: boolean;
  readonly permissionRequest?: boolean;
};

export type HarnessMemoryProposalRequest = Readonly<{
  statement: string;
  memoryKind: "fact" | "preference";
}>;

export type HarnessMemoryProposalResult =
  | Readonly<{
      kind: "memory_proposed";
      state: "waiting_for_review";
      detail: string;
      reason?: never;
    }>
  | Readonly<{
      kind: "memory_not_proposed";
      reason: string;
      state?: never;
      detail?: never;
    }>;

export type HarnessMemoryProposal = (
  request: HarnessMemoryProposalRequest,
) => Promise<HarnessMemoryProposalResult>;

export type HarnessFollowUpRequest = Readonly<{
  afterMinutes: number;
  note: string;
}>;

export type HarnessFollowUpResult =
  | Readonly<{
      kind: "follow_up_scheduled";
      dueAt: string;
      afterMinutes: number;
      detail: string;
      reason?: never;
    }>
  | Readonly<{
      kind: "follow_up_not_scheduled";
      reason: string;
      dueAt?: never;
      afterMinutes?: never;
      detail?: never;
    }>;

export type HarnessFollowUpSchedule = (
  request: HarnessFollowUpRequest,
) => Promise<HarnessFollowUpResult>;

export type HarnessSideCaseProposalRequest = Readonly<{
  title: string;
  brief: string;
}>;

export type HarnessSideCaseProposalResult =
  | Readonly<{
      kind: "side_case_proposed";
      detail: string;
      reason?: never;
    }>
  | Readonly<{
      kind: "side_case_not_proposed";
      reason: string;
      detail?: never;
    }>;

export type HarnessSideCaseProposal = (
  request: HarnessSideCaseProposalRequest,
) => Promise<HarnessSideCaseProposalResult>;

export type TurnToolFlags = Required<
  Pick<
    HarnessCatalogSelection,
    | "memoryProposal"
    | "followUp"
    | "permissionRequest"
    | "sideCaseProposal"
    | "chatKeep"
  >
>;

export const NO_TURN_TOOLS: TurnToolFlags = {
  memoryProposal: false,
  followUp: false,
  permissionRequest: false,
  sideCaseProposal: false,
  chatKeep: false,
};

export type HarnessChatKeepResult = Readonly<{
  kind: "chat_kept";
  receiptId: string;
  detail: string;
}>;

export type HarnessChatKeep = () => Promise<HarnessChatKeepResult>;

export type HarnessCapabilityName =
  | RequestableCapability
  | typeof CAPABILITY_KEYS.integrationDiscoveryRead
  | typeof CAPABILITY_KEYS.emailMailboxRead
  | typeof CAPABILITY_KEYS.emailReplyPropose
  | typeof CAPABILITY_KEYS.emailOperationalPropose
  | typeof CAPABILITY_KEYS.slackMessagePropose
  | typeof CAPABILITY_KEYS.whatsappSupportRead
  | typeof CAPABILITY_KEYS.whatsappSupportReplySend
  | typeof CAPABILITY_KEYS.fileRead
  | typeof CAPABILITY_KEYS.messageAttachmentInspect
  | typeof CAPABILITY_KEYS.messageLinkRead
  | typeof CAPABILITY_KEYS.workspaceQuery;

export type CommerceActionProposalOrigin = Readonly<{ toolCallId: string }>;

export type StaffPageChange = Readonly<
  Record<string, string | number | boolean | null>
>;

export type StaffPageToolReceipt = Readonly<{
  receiptId: string;
  result: string;
  changed?: StaffPageChange;
}>;

export type HarnessCapabilityClaimInput = {
  readonly callId: string;
  readonly capability: HarnessCapabilityName;
  readonly boundary: "direct_tool" | "code_mode" | "attachment_preparation";
};

export type HarnessCapabilityClaim = (
  input: HarnessCapabilityClaimInput,
) => Promise<
  Result<
    null,
    {
      readonly code: "embedded_harness_capability_claim_rejected";
      readonly detail: string;
    }
  >
>;

export type HarnessCodeModeConstructionError =
  | { readonly code: "embedded_harness_tool_catalog_digest_mismatch" }
  | { readonly code: "embedded_harness_surface_unavailable" };

export type HarnessResourceScopeError = {
  readonly code: "embedded_harness_resource_scope_invalid";
  readonly scope: string;
};

export type HarnessCodeModeExecutionLease = {
  readonly executionId: string;
  readonly leaseId: string;
};

export type HarnessCodeModeAdmittedExecution = HarnessCodeModeExecutionLease & {
  readonly executionDeadlineAt: number;
  readonly runnable: boolean;
};

export type HarnessSourceAuthorization = (
  capabilities: readonly HarnessCapabilityName[],
) => Promise<Result<null, { readonly detail: string }>>;

export type HarnessCodeModeExecutionOutcome = CodeModeExecutionOutcome;

export class CodeModeAdmissionFrozenError extends Error {
  constructor() {
    super("Code Mode capability claim failed: code_mode_platform_disabled");
    this.name = "CodeModeAdmissionFrozenError";
  }
}

export type HarnessCodeModeAdmission = {
  begin(
    source: string,
    callId: string,
  ): Promise<HarnessCodeModeAdmittedExecution>;
  claim(
    lease: HarnessCodeModeExecutionLease,
    callId: string,
    inputBytes: number,
  ): Promise<void>;
  complete(
    lease: HarnessCodeModeExecutionLease,
    callId: string,
    outputBytes: number,
  ): Promise<void>;
  abandon(lease: HarnessCodeModeExecutionLease): Promise<void>;
  settle(
    lease: HarnessCodeModeExecutionLease,
    outcome: HarnessCodeModeExecutionOutcome,
    outputBytes: number,
  ): Promise<void>;
};

export type HarnessWorkspaceQuery =
  | { readonly kind: "read"; readonly path: string }
  | { readonly kind: "search"; readonly query: string; readonly limit: number };

export type HarnessWorkspaceQueryResult =
  | {
      readonly kind: "file";
      readonly revision: string;
      readonly path: string;
      readonly mediaType: string;
      readonly sha256: string;
      readonly content: string;
    }
  | {
      readonly kind: "matches";
      readonly revision: string;
      readonly matches: readonly {
        readonly path: string;
        readonly line: number;
        readonly excerpt: string;
      }[];
      readonly truncated: boolean;
    };

export type WorkspaceQuery = (
  input: HarnessWorkspaceQuery,
) => Promise<HarnessWorkspaceQueryResult>;

export type HarnessFileSearch = Readonly<{
  readonly query: string;
  readonly limit: number;
}>;

export type HarnessFileRead = Readonly<{
  readonly reference: CanonicalFileReference;
  readonly startSegment: number;
}>;

export type FileSearch = (
  input: HarnessFileSearch,
) => Promise<readonly FileSearchToolResult[]>;

export type FileRead = (input: HarnessFileRead) => Promise<FileReadToolResult>;

type MessageAttachmentInspectResult = Readonly<Record<string, unknown>>;

type MessageLinkReadResult = Readonly<Record<string, unknown>>;

export type MessageAttachmentInspect = (input: {
  readonly attachmentId: string;
}) => Promise<MessageAttachmentInspectResult>;

export type MessageLinkRead = (input: {
  readonly url: string;
}) => Promise<MessageLinkReadResult>;
