import {
  mailboxModelConsentRequest,
  sameMailboxModel,
  type MailboxModelReview,
  type MailboxSetupPlan,
} from "@kiji-kinetics/control-api";
import { defineMessages, type Language } from "@kiji-kinetics/std/language";

const HINT_TEXT = defineMessages({
  en: {
    ready: (agent: string) =>
      `${agent} sends routine replies and keeps sensitive ones as drafts for your approval in Inbox. Owners and admins can also read this mailbox in Pantry.`,
    notReviewed: (model: string) =>
      `${model} is not available for email. Choose another AI provider under AI account.`,
    unavailable: "Connect an AI model under AI account first.",
  },
  ja: {
    ready: (agent) =>
      `${agent} は定型の返信を送り、慎重に扱うべき返信は、受信トレイであなたの承認を待つ下書きとして残します。オーナーと管理者も、Pantry でこのメールボックスを読めます。`,
    notReviewed: (model) =>
      `${model} はメールでは使えません。「AIアカウント」で別の AI プロバイダーを選んでください。`,
    unavailable: "先に「AIアカウント」でAIモデルを接続してください。",
  },
});

export type MailboxSetupState =
  | Readonly<{ kind: "absent" }>
  | Readonly<{ kind: "loading" }>
  | Readonly<{ kind: "failed" }>
  | Readonly<{ kind: "ready"; plan: MailboxSetupPlan }>;

export function mailboxModelConsent(
  plan: MailboxSetupPlan,
): MailboxModelReview | null {
  return plan.model.kind === "consent_needed" ? plan.model.review : null;
}

export function mailboxTurnOnInput(
  accountId: string,
  agentId: string | null,
  accepted: MailboxModelReview | null,
) {
  return {
    accountId,
    agent: agentId,
    acceptedModel:
      accepted === null ? null : mailboxModelConsentRequest(accepted),
  };
}

export function mailboxCanTurnOn(
  plan: MailboxSetupPlan,
  accepted: MailboxModelReview | null,
): boolean {
  switch (plan.model.kind) {
    case "approved":
      return true;
    case "consent_needed":
      return accepted !== null && sameModelReview(plan.model.review, accepted);
    case "not_reviewed":
    case "unavailable":
      return false;
  }
}

export function sameModelReview(
  left: MailboxModelReview,
  right: MailboxModelReview,
): boolean {
  return (
    sameMailboxModel(left, right) &&
    left.reviewExpiresAt === right.reviewExpiresAt
  );
}

export function mailboxSetupUnfinished({
  requirements,
}: MailboxSetupPlan): boolean {
  return requirements.some(
    ({ id, state }) => id !== "model" && state === "missing",
  );
}

export function turnOnHint(plan: MailboxSetupPlan, language: Language): string {
  const text = HINT_TEXT[language];
  switch (plan.model.kind) {
    case "approved":
    case "consent_needed":
      return text.ready(plan.agent.name);
    case "not_reviewed":
      return text.notReviewed(plan.model.name);
    case "unavailable":
      return text.unavailable;
  }
}
