import type {
  AgentPermissionRequestSummary,
  HeldOutputSummary,
} from "./agent-permission-requests.ts";

export type PendingDecision =
  | PendingGovernedAction
  | PendingHeldOutput
  | PendingPermissionRequest
  | PendingEmailReview
  | PendingOperation;

export type PendingGovernedAction = Readonly<{
  kind: "governed_action";
  id: string;
  host: string;
  verb: string;
  resourceKey: string;
  caseId: string;
  state: "proposed" | "approval_requested";
  createdAt: number;
}>;

export type PendingHeldOutput = Readonly<{
  kind: "held_output";
  id: string;
  summary: HeldOutputSummary;
}>;

export type PendingPermissionRequest = Readonly<{
  kind: "permission_request";
  id: string;
  summary: AgentPermissionRequestSummary;
  mayDecide: boolean;
}>;

export type PendingEmailReview = Readonly<{
  kind: "email_review";
  id: string;
  message: "gmail_reply" | "operational_new_message";
  integrationAccountId: string;
  caseId: string;
  version: number;
  createdAt: number;
}>;

export type OperationWords = Readonly<{ en: string; ja: string }>;

export type OperationValue = string | OperationWords;

export type PendingOperationFact = Readonly<{
  label: OperationWords;
  before: OperationValue | null;
  after: OperationValue | null;
  written?: true;
}>;

const NO_VALUE: OperationWords = { en: "None", ja: "なし" };

export function factTexts(
  { before, after }: Pick<PendingOperationFact, "before" | "after">,
  language: keyof OperationWords,
): Readonly<{ from: string | null; to: string }> {
  const text = (value: OperationValue): string =>
    typeof value === "string" ? value : value[language];
  const from = before === null ? null : text(before);
  const to = text(after ?? NO_VALUE);
  return { from: from === to ? null : from, to };
}

export function factsForAgent(
  facts: readonly PendingOperationFact[],
): readonly PendingOperationFact[] {
  return facts.map((fact) =>
    fact.written === true ? { ...fact, before: null, after: null } : fact,
  );
}

export const HIGHEST_SPOKEN_LEVEL = 2;

export const VOICE_HEARERS = ["shop", "person"] as const;
export const SHOP_HEARER_ROLE = "operator";
export type VoiceHearers = (typeof VOICE_HEARERS)[number];

export function hearersOf(raw: unknown): VoiceHearers {
  return raw === "shop" ? "shop" : "person";
}

export function mayBeHeard(
  heardBy: VoiceHearers,
  hearers: VoiceHearers,
): boolean {
  return heardBy === "shop" || hearers === "person";
}

export function takesSpokenYes(
  spokenYes: VoiceHearers | null,
  hearers: VoiceHearers,
): boolean {
  return spokenYes === "shop" || spokenYes === hearers;
}

type PendingOperationSubject = Readonly<{ type: string; id: string }>;

export type PendingOperation = Readonly<{
  kind: "operation";
  id: string;
  operation: string;
  title: OperationWords;
  subject?: PendingOperationSubject;
  facts: readonly PendingOperationFact[];
  level: 1 | 2 | 3 | 4;
  spokenYes: VoiceHearers | null;
  heardBy: VoiceHearers;
  digest: string;
  caseId: string | null;
  createdAt: number;
  expiresAt: number;
}>;

export const OPERATION_DECISION_STATES = [
  "waiting",
  "allowed",
  "done",
  "refused",
  "unknown",
  "denied",
  "expired",
] as const;
export type OperationDecisionState = (typeof OPERATION_DECISION_STATES)[number];

export type OperationDecisionView = PendingOperation &
  Readonly<{
    state: OperationDecisionState;
    mayDecide: boolean;
    refusal: OperationWords | null;
  }>;

export type PendingDecisionList = Readonly<{
  decisions: readonly PendingDecision[];
  elsewhere?: number;
}>;
