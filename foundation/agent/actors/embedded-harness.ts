import type { PlatformUseMeter } from "../models/platform-model-use";
import type { GoalModelCallControl } from "./goal-model-calls";
import type { ChatEffort } from "@kiji-kinetics/control-api";
import type {
  AcceptedInputRef,
  AcceptedHarnessEventCursor,
  AuthorizedHarnessToolResult,
  EmbeddedHarnessModelUsage,
  EmbeddedHarnessBackendId,
  HarnessBuildId,
  HarnessCheckpointFormatVersion,
  HarnessHistoryCursor,
  HarnessTurnLease,
  SessionId,
  StoredMessageAttachment,
  Timestamp,
} from "@kiji-kinetics/contracts";
import type { CancellableTask } from "@kiji-kinetics/async-control/cancellable-task";
export type {
  EmbeddedHarnessBackendId,
  EmbeddedHarnessModelUsage,
} from "@kiji-kinetics/contracts";

import type { Result } from "@kiji-kinetics/kernel/result";
import type {
  AcceptHarnessEventInput,
  AppendHarnessHistoryInput,
  HarnessAuthorityError,
  HarnessEventAcceptance,
} from "./agent-session-harness-authority";
import type { HarnessHistoryAcceptance } from "./harness-history";
import type { HarnessHistoryRead } from "./harness-history";
import type {
  HarnessCodeModeSandbox,
  HarnessNativeCodeMode,
} from "@kiji-kinetics/agent-tools/catalog/types";
export type ActiveEmbeddedHarnessBackendId = Exclude<
  EmbeddedHarnessBackendId,
  "picocodex" | "codex"
>;

export type EmbeddedHarnessThinkingLevel = ChatEffort;

export type EmbeddedHarnessManifest = {
  readonly backendId: ActiveEmbeddedHarnessBackendId;
  readonly harnessBuild: HarnessBuildId;
  readonly checkpointFormat: HarnessCheckpointFormatVersion;
  readonly model: string;
};

export type EmbeddedHarnessSource =
  | { readonly kind: "fresh" }
  | {
      readonly kind: "resume_turn";
      readonly historyCursor: HarnessHistoryCursor;
      readonly history: HarnessHistoryRead;
    }
  | {
      readonly kind: "fresh_after_abandoned_inputs";
      readonly historyCursor: HarnessHistoryCursor;
      readonly history: HarnessHistoryRead;
    }
  | {
      readonly kind: "fresh_lineage";
      readonly historyCursor: HarnessHistoryCursor | null;
      readonly history: HarnessHistoryRead;
    }
  | {
      readonly kind: "restore";
      readonly checkpoint: ArrayBuffer;
      readonly historyCursor: HarnessHistoryCursor;
      readonly history: HarnessHistoryRead;
    };

export type EmbeddedHarnessUserInput =
  | {
      readonly kind: "project_context";
      readonly snapshotDigest: string;
      readonly text: string;
    }
  | {
      readonly kind: "text";
      readonly text: string;
    }
  | {
      readonly kind: "image";
      readonly dataUrl: string;
      readonly detail: "original";
      readonly attachment: StoredMessageAttachment;
    }
  | {
      readonly kind: "record_image";
      readonly dataUrl: string;
      readonly label: string;
    }
  | {
      readonly kind: "attachment_manifest";
      readonly manifest: string;
      readonly attachment: StoredMessageAttachment;
    }
  | {
      readonly kind: "attachment_text";
      readonly manifest: string;
      readonly text: string;
      readonly truncated: boolean;
      readonly attachment: StoredMessageAttachment;
    }
  | {
      readonly kind: "attachment_media";
      readonly manifest: string;
      readonly summary: string;
      readonly attachment: StoredMessageAttachment;
    };

export type HarnessToolDefinition = {
  readonly type: "function";
  readonly name: string;
  readonly description: string;
  readonly strict: true;
  readonly parameters: Readonly<Record<string, unknown>>;
};

export type HarnessToolHost = {
  readonly mode: "hybrid";
  readonly catalogDigest: string;
  readonly definitions: readonly HarnessToolDefinition[];
  readonly codeMode: HarnessNativeCodeMode;
  executeTool(
    name: string,
    inputJson: string,
    callId: string,
  ): Promise<AuthorizedHarnessToolResult>;
};

export type HarnessToolArgumentObserver = {
  observe(
    call: Readonly<{
      callId: string;
      name: string;
      arguments: Readonly<Record<string, unknown>>;
      complete: boolean;
    }>,
  ): void;
  abandon(): void;
  settle(): Promise<void>;
};

export type { HarnessCodeModeSandbox, HarnessNativeCodeMode };

export type PlatformInferenceHost =
  | "google_vertex"
  | "google_gemini"
  | "cloudflare_workers_ai"
  | "openrouter";

export type EmbeddedHarnessModelRouteLease =
  | {
      readonly kind: "platform_api_key";
      readonly host?: PlatformInferenceHost;
      readonly cloudflareAccountId?: string;
      readonly providerFetch?: typeof fetch;
      readonly use: PlatformUseMeter;
      resolveModelApiKey(): Promise<string>;
    }
  | {
      readonly kind: "organisation_openai_api_key";
      readonly providerFetch: typeof fetch;
      resolveModelApiKey(): Promise<string>;
    }
  | {
      readonly kind: "organisation_claude_oauth";
      readonly providerFetch: typeof fetch;
      resolveModelApiKey(): Promise<string>;
    }
  | {
      readonly kind: "organisation_anthropic_api_key";
      readonly providerFetch: typeof fetch;
      resolveModelApiKey(): Promise<string>;
    }
  | {
      readonly kind: "organisation_google_api_key";
      readonly providerFetch: typeof fetch;
      resolveModelApiKey(): Promise<string>;
    }
  | {
      readonly kind: "organisation_chatgpt_subscription";
      readonly api: ChatGptSubscriptionApi;
      readonly providerFetch: typeof fetch;
      resolveModelApiKey(): Promise<string>;
      observeResponse(response: ChatGptModelResponse): void;
    };

export type ChatGptSubscriptionApi = "chatgpt_backend" | "openai_responses";

export type ChatGptModelResponse = {
  readonly status: number;
  readonly headers: Readonly<Record<string, string>>;
};

type EmbeddedHarnessCheckpointBinding = {
  readonly cursor: AcceptedHarnessEventCursor | null;
  readonly modelRouteDigest: string;
  readonly instructionDigest: string;
  readonly toolCatalogDigest: string;
  readonly workspaceRevision: string;
  readonly policyRevision: string;
};

export type CanonicalHarnessEventSink = {
  acceptCanonicalHarnessEvent(
    input: AcceptHarnessEventInput,
  ): Promise<
    Result<
      HarnessEventAcceptance,
      | HarnessAuthorityError
      | { readonly code: "canonical_session_schema_mismatch" }
    >
  >;
};

export type CanonicalHarnessHistorySink = {
  appendHarnessHistory(
    input: AppendHarnessHistoryInput,
  ): Promise<
    Result<
      HarnessHistoryAcceptance,
      | HarnessAuthorityError
      | { readonly code: "canonical_session_schema_mismatch" }
    >
  >;
};

export type EmbeddedHarnessTurnResult = {
  readonly finalMessage: string;
  readonly checkpoint: ArrayBuffer;
  readonly cursor: AcceptedHarnessEventCursor;
  readonly historyCursor: HarnessHistoryCursor;
  readonly modelUsage: EmbeddedHarnessModelUsage;
};

export type EmbeddedHarnessConstructionInput = {
  readonly persistence:
    | {
        readonly kind: "actor";
        readonly storage: DurableObjectStorage;
        preflight(): void;
      }
    | { readonly kind: "transient"; readonly storage?: never };
  readonly inheritedAttachments: Readonly<
    Record<string, readonly EmbeddedHarnessUserInput[]>
  >;
  readonly inheritedHistory: readonly import("./harness-history").HarnessHistoryEntry[];
  readonly source: EmbeddedHarnessSource;
  readonly sessionId: SessionId;
  readonly acceptedInput: AcceptedInputRef;
  readonly model: string;
  readonly modelTokenAllowance: number;
  readonly toolCallsLeft?: () => number;
  readonly goalModelCalls: GoalModelCallControl;
  readonly harnessInstructions: string;
  readonly thinkingLevel?: EmbeddedHarnessThinkingLevel;
  readonly modelRouteLease: EmbeddedHarnessModelRouteLease;
  readonly checkpointBinding: EmbeddedHarnessCheckpointBinding;
  readonly toolHost: HarnessToolHost;
  readonly toolRules: (name: string) => import("./pi-tool-replay").PiToolRules;
  readonly toolArguments?: HarnessToolArgumentObserver;
  readonly eventSink: CanonicalHarnessEventSink;
  readonly historySink: CanonicalHarnessHistorySink;
  readonly turnLease: HarnessTurnLease;
  readonly now: () => Timestamp;
};

export type EmbeddedHarnessConstructionError =
  | { readonly code: "embedded_harness_checkpoint_invalid" }
  | { readonly code: "embedded_harness_model_unsupported" }
  | { readonly code: "embedded_harness_session_conflict" }
  | { readonly code: "embedded_harness_identity_mismatch" }
  | {
      readonly code: "embedded_harness_runtime_unavailable";
      readonly detail: string;
    }
  | {
      readonly code: "embedded_harness_construction_failed";
      readonly detail: string;
    };

type EmbeddedHarnessUnaccountedTurnError = (
  | { readonly code: "embedded_harness_input_unsupported" }
  | { readonly code: "embedded_harness_turn_failed"; readonly detail: string }
  | {
      readonly code: "embedded_harness_history_failed";
      readonly detail: string;
    }
  | { readonly code: "embedded_harness_turn_checkpoint_invalid" }
  | { readonly code: "embedded_harness_event_invalid" }
  | { readonly code: "embedded_harness_event_order_invalid" }
  | { readonly code: "embedded_harness_event_after_terminal" }
  | { readonly code: "embedded_harness_event_queue_full" }
  | { readonly code: "embedded_harness_terminal_missing" }
  | {
      readonly code: "embedded_harness_model_usage_missing";
      readonly refusal?: "authority_exhausted";
    }
  | {
      readonly code: "embedded_harness_event_sink_failed";
      readonly detail: string;
    }
) & {
  readonly modelUsage?: never;
  readonly allowanceTokens?: never;
  readonly cause?: never;
};

export type EmbeddedHarnessTurnError =
  | EmbeddedHarnessUnaccountedTurnError
  | {
      readonly code: "embedded_harness_turn_failed_with_usage";
      readonly cause: EmbeddedHarnessUnaccountedTurnError;
      readonly modelUsage: EmbeddedHarnessModelUsage;
      readonly allowanceTokens?: never;
    }
  | {
      readonly code: "embedded_harness_token_budget_exhausted";
      readonly allowanceTokens: number;
      readonly modelUsage: EmbeddedHarnessModelUsage;
      readonly cause?: never;
    };

export type EmbeddedHarnessCancelError = {
  readonly code: "embedded_harness_cancel_failed";
  readonly detail: string;
};

export type EmbeddedHarnessSteeringInput = {
  readonly inputId: string;
  readonly input: readonly EmbeddedHarnessUserInput[];
};

export type EmbeddedHarnessSteerOutcome =
  | { readonly kind: "queued"; readonly reason?: never }
  | {
      readonly kind: "refused";
      readonly reason: "turn_not_running" | "steering_unsupported";
    };

export type EmbeddedHarnessSteerError = {
  readonly code: "embedded_harness_steer_failed";
  readonly detail: string;
};

export type EmbeddedHarnessActiveTurn = {
  complete(): Promise<
    Result<EmbeddedHarnessTurnResult, EmbeddedHarnessTurnError>
  >;
  cancel(): Promise<Result<null, EmbeddedHarnessCancelError>>;
  steer(
    input: EmbeddedHarnessSteeringInput,
  ): Promise<Result<EmbeddedHarnessSteerOutcome, EmbeddedHarnessSteerError>>;
  stopAtNextStep?(notice: string): void;
};

export type EmbeddedHarnessStartTask = CancellableTask<
  Result<EmbeddedHarnessActiveTurn, EmbeddedHarnessTurnError>,
  Result<null, EmbeddedHarnessCancelError>
>;

export type EmbeddedHarnessRuntime = {
  startTurn(
    input: readonly EmbeddedHarnessUserInput[],
  ): EmbeddedHarnessStartTask;
  close(): void | Promise<void>;
};

export type EmbeddedHarnessAdapter = {
  readonly manifest: EmbeddedHarnessManifest;
  construct(
    input: EmbeddedHarnessConstructionInput,
  ): Result<EmbeddedHarnessRuntime, EmbeddedHarnessConstructionError>;
};
