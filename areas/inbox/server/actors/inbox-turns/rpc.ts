import type { SerializedFlowBinding } from "@kiji-kinetics/authority/policy/index";
import type { MailOrganizationActorInput } from "../../mail-inbox/commands";
import type { Result } from "@kiji-kinetics/kernel/result";
import type { EmbeddedHarnessModelUsage } from "@kiji-kinetics/agent/actors/embedded-harness";
import type {
  EmailCaseManifest,
  EmailCueOutcome,
  EmailSizeBreach,
} from "../email-harness-tools";
import type {
  TransientHarnessTurnInput,
  TransientModelTurnError,
} from "@kiji-kinetics/agent/actors/session/types";
import type {
  WhatsAppCaseManifest,
  WhatsAppTurnOutcome,
} from "../whatsapp-harness-tools";

export type TransientEmailTurnRequest = TransientHarnessTurnInput & {
  readonly evidenceDependency: import("@kiji-kinetics/agent/case-context-discovery/evidence").CaseContextCollectionEvidenceDependency;
  readonly manifest: EmailCaseManifest;
  readonly context: Readonly<{
    bundle: unknown;
    bundleDigest: string;
    modelContext: unknown;
  }>;
  readonly responsePolicy: import("../email-harness-tools").EmailResponsePolicy;
};

export type TransientMailAssistantRequest = TransientHarnessTurnInput &
  Readonly<{
    mailbox: MailOrganizationActorInput;
    modelRouteDigest: string;
    sourcePin: string;
  }>;

export type TransientEmailTurnReply = {
  readonly flowBinding: SerializedFlowBinding;
  readonly memory: readonly Readonly<{ memoryId: string; revision: number }>[];
  readonly outcome: Exclude<EmailCueOutcome, { readonly kind: "none" }>;
  readonly modelUsage: EmbeddedHarnessModelUsage;
  readonly breaches: readonly EmailSizeBreach[];
  readonly commerceEvidence: readonly import("../../mail-inbox/supplier-context").EmailCommerceEvidence[];
  readonly sources: import("../../mail-inbox/reply-sources").EmailReplySources;
};

export type TransientEvalTurnRequest = Omit<
  TransientEmailTurnRequest,
  "manifest" | "responsePolicy" | "evidenceDependency"
> &
  Readonly<{
    integrationAccountId: string;
    fixture: Readonly<{
      evalId: string;
      revision: number;
      scenarioId: string;
      inputLabel: unknown;
      message: import("../../mail/gmail-adapter").GmailMessageContent;
    }>;
  }>;

export type TransientEvalTurnReply = Omit<
  TransientEmailTurnReply,
  "breaches" | "commerceEvidence" | "sources"
> &
  Readonly<{ toolCatalogDigest: string }>;

export type TransientWhatsAppTurnRequest = Omit<
  TransientHarnessTurnInput,
  "maxBodyChars"
> & {
  readonly manifest: WhatsAppCaseManifest;
};

export type TransientWhatsAppTurnReply = {
  readonly outcome: Exclude<WhatsAppTurnOutcome, { readonly kind: "none" }>;
  readonly modelUsage: EmbeddedHarnessModelUsage;
};

export type TransientWhatsAppTurnResult = Result<
  TransientWhatsAppTurnReply,
  TransientModelTurnError
>;

export interface SessionInboxTurnsRpc {
  runTransientEmailTurn(
    input: TransientEmailTurnRequest,
  ): Promise<Result<TransientEmailTurnReply, TransientModelTurnError>>;
  runTransientEvalTurn(
    input: TransientEvalTurnRequest,
  ): Promise<Result<TransientEvalTurnReply, TransientModelTurnError>>;
  runTransientMailAssistant(
    input: TransientMailAssistantRequest,
  ): ReturnType<typeof import("./session-turns").prepareTransientMailAssistant>;
  runTransientWhatsAppTurn(
    input: TransientWhatsAppTurnRequest,
  ): Promise<TransientWhatsAppTurnResult>;
}
