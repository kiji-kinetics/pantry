import {
  hasExactKeys,
  isNonBlankString,
  isNonNegativeInteger,
  isRecord,
} from "@kiji-kinetics/std";

export type MailboxSetupAgent = Readonly<{
  agentId: string | null;
  name: string;
  state: "assigned" | "ready" | "inactive" | "absent";
}>;

export type MailboxSetupRequirementId =
  "agent" | "reply_drafts" | "agent_context" | "review" | "model";

export const MAILBOX_SETUP_REQUIREMENTS: readonly MailboxSetupRequirementId[] =
  ["agent", "reply_drafts", "agent_context", "review", "model"];

type MailboxSetupRequirement = Readonly<{
  id: MailboxSetupRequirementId;
  state: "met" | "missing";
}>;

export type MailboxModelReview = Readonly<{
  keySource: string;
  provider: string;
  model: string;
  name: string;
  recipients: string;
  termsUrl: string;
  reviewExpiresAt: number;
}>;

export type MailboxSetupModel =
  | Readonly<{ kind: "approved"; review: MailboxModelReview }>
  | Readonly<{ kind: "consent_needed"; review: MailboxModelReview }>
  | Readonly<{ kind: "not_reviewed"; name: string }>
  | Readonly<{ kind: "unavailable" }>;

export type MailboxModelConsentRequest = Readonly<{
  keySource: string;
  provider: string;
  model: string;
  termsUrl: string;
}>;

export function mailboxModelConsentRequest(
  review: MailboxModelReview,
): MailboxModelConsentRequest {
  return {
    keySource: review.keySource,
    provider: review.provider,
    model: review.model,
    termsUrl: review.termsUrl,
  };
}

export function sameMailboxModel(
  left: MailboxModelConsentRequest,
  right: MailboxModelConsentRequest,
): boolean {
  return (
    left.keySource === right.keySource &&
    left.provider === right.provider &&
    left.model === right.model &&
    left.termsUrl === right.termsUrl
  );
}

export type MailboxSetupPlan = Readonly<{
  agent: MailboxSetupAgent;
  requirements: readonly MailboxSetupRequirement[];
  model: MailboxSetupModel;
}>;

export function parseMailboxSetupPlan(raw: unknown): MailboxSetupPlan | null {
  if (
    !isRecord(raw) ||
    !hasExactKeys(raw, ["agent", "requirements", "model"]) ||
    !Array.isArray(raw.requirements)
  )
    return null;
  const agent = parseAgent(raw.agent);
  const model = parseModel(raw.model);
  if (agent === null || model === null) return null;
  const requirements: MailboxSetupRequirement[] = [];
  for (const entry of raw.requirements) {
    if (
      !isRecord(entry) ||
      !hasExactKeys(entry, ["id", "state"]) ||
      !isRequirementId(entry.id) ||
      (entry.state !== "met" && entry.state !== "missing")
    )
      return null;
    requirements.push({ id: entry.id, state: entry.state });
  }
  return { agent, requirements, model };
}

function isRequirementId(raw: unknown): raw is MailboxSetupRequirementId {
  return MAILBOX_SETUP_REQUIREMENTS.some((id) => id === raw);
}

function parseAgent(raw: unknown): MailboxSetupAgent | null {
  if (
    !isRecord(raw) ||
    !hasExactKeys(raw, ["agentId", "name", "state"]) ||
    !isNonBlankString(raw.name) ||
    (raw.agentId !== null && !isNonBlankString(raw.agentId))
  )
    return null;
  const { agentId, name, state } = raw;
  switch (state) {
    case "assigned":
    case "ready":
    case "inactive":
    case "absent":
      return { agentId, name, state };
    default:
      return null;
  }
}

function parseModel(raw: unknown): MailboxSetupModel | null {
  if (!isRecord(raw)) return null;
  switch (raw.kind) {
    case "approved":
    case "consent_needed": {
      if (!hasExactKeys(raw, ["kind", "review"])) return null;
      const review = parseModelReview(raw.review);
      return review === null ? null : { kind: raw.kind, review };
    }
    case "not_reviewed":
      return hasExactKeys(raw, ["kind", "name"]) && isNonBlankString(raw.name)
        ? { kind: "not_reviewed", name: raw.name }
        : null;
    case "unavailable":
      return hasExactKeys(raw, ["kind"]) ? { kind: "unavailable" } : null;
    default:
      return null;
  }
}

function parseModelReview(raw: unknown): MailboxModelReview | null {
  if (
    !isRecord(raw) ||
    !hasExactKeys(raw, [
      "keySource",
      "provider",
      "model",
      "name",
      "recipients",
      "termsUrl",
      "reviewExpiresAt",
    ]) ||
    !isNonBlankString(raw.keySource) ||
    !isNonBlankString(raw.provider) ||
    !isNonBlankString(raw.model) ||
    !isNonBlankString(raw.name) ||
    !isNonBlankString(raw.recipients) ||
    !isNonBlankString(raw.termsUrl) ||
    !isNonNegativeInteger(raw.reviewExpiresAt)
  )
    return null;
  const { keySource, provider, model, name, recipients, termsUrl } = raw;
  return {
    keySource,
    provider,
    model,
    name,
    recipients,
    termsUrl,
    reviewExpiresAt: raw.reviewExpiresAt,
  };
}
