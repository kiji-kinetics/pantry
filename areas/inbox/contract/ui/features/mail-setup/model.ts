import type {
  MailboxModelReview,
  MailboxSetupPlan,
} from "@kiji-kinetics/control-api";
import { defineMessages, type Language } from "@kiji-kinetics/std/language";

const HINT_TEXT = defineMessages({
  en: {
    ready: (agent: string) =>
      `${agent} sends routine replies and keeps sensitive ones as drafts for your approval in Inbox. Owners and admins can also read this mailbox in Pantry.`,
    notReviewed: (model: string) =>
      `Kiji has not reviewed this connection to ${model} for email. Choose an API key or Kiji AI under AI account.`,
    unavailable: "Connect an AI model under AI account first.",
  },
  ja: {
    ready: (agent) =>
      `${agent} は定型の返信を送り、慎重に扱うべき返信は、受信トレイであなたの承認を待つ下書きとして残します。オーナーと管理者も、Pantry でこのメールボックスを読めます。`,
    notReviewed: (model) =>
      `Kiji は ${model} へのこの接続方法をメール用に審査していません。「AIアカウント」で API キーか Kiji AI を選んでください。`,
    unavailable: "先に「AIアカウント」でAIモデルを接続してください。",
  },
});

/** What the page knows of a mailbox's setup. */
export type MailboxSetupState =
  /** The person cannot change the mailbox, so the page reads no setup. */
  | Readonly<{ kind: "absent" }>
  | Readonly<{ kind: "loading" }>
  | Readonly<{ kind: "failed" }>
  | Readonly<{ kind: "ready"; plan: MailboxSetupPlan }>;

/**
 * The review whose terms the person must accept before new mail goes to the
 * model, or null when no acceptance is asked.
 */
export function mailboxModelConsent(
  plan: MailboxSetupPlan,
): MailboxModelReview | null {
  return plan.model.kind === "consent_needed" ? plan.model.review : null;
}

/**
 * Turn on makes every change that the setup names and turns the mailbox on,
 * in one press. Only the AI model can hold it back: Kiji must have reviewed
 * it for email, and the person accepts its data terms with the checkbox.
 * `accepted` is the review that the checkbox accepted, if any.
 */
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

/** The checkbox accepted this review, and not an earlier one. */
export function sameModelReview(
  left: MailboxModelReview,
  right: MailboxModelReview,
): boolean {
  return (
    left.keySource === right.keySource &&
    left.provider === right.provider &&
    left.model === right.model &&
    left.termsUrl === right.termsUrl &&
    left.reviewExpiresAt === right.reviewExpiresAt
  );
}

/**
 * The sentence under Turn on: what a press does, or what holds it back. The
 * caller passes the Portal's language.
 */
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
