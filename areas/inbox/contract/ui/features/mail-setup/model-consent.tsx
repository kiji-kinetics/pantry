import React from "react";
import type {
  MailAccountCondition,
  MailboxModelReview,
  MailboxSetupPlan,
  MailRetention,
} from "@kiji-kinetics/control-api";
import { defineMessages, type Language } from "@kiji-kinetics/std/language";

import { mailboxModelConsent, sameModelReview } from "./model";

const CONSENT_TEXT = defineMessages({
  en: {
    lead: (name: string, recipients: string) =>
      `New emails go to ${name} through ${recipients}, under their `,
    terms: "data terms",
    tail: ". No one trains a model on them.",
    keptNone: " No one keeps them after the answer.",
    keptFlagged: (time: string) =>
      ` An email that a safety check flags is kept for up to ${time}.`,
    kept: (time: string) =>
      ` They are kept for up to ${time}, for abuse checks only.`,
    keptLonger: (time: string, flagged: string) =>
      ` They are kept for up to ${time}, for abuse checks only, and a flagged email for up to ${flagged}.`,
    days: (count: number) => `${count} days`,
    years: (count: number) => (count === 1 ? "1 year" : `${count} years`),
    condition: {
      billing_on:
        " The Google Cloud project of your API key has billing turned on.",
      data_sharing_off:
        " Your OpenAI account does not share its API data with OpenAI.",
    } satisfies Record<MailAccountCondition, string>,
  },
  ja: {
    lead: (name, recipients) =>
      `新しいメールは ${recipients} を通して ${name} に送られ、その`,
    terms: "データ利用規約",
    tail: "が適用されます。メールでモデルを学習させることはありません。",
    keptNone: "返信の作成後、メールは保存されません。",
    keptFlagged: (time) =>
      `安全性の確認で検出されたメールは、最長${time}保存されます。`,
    kept: (time) =>
      `メールは不正利用の確認のためだけに、最長${time}保存されます。`,
    keptLonger: (time, flagged) =>
      `メールは不正利用の確認のためだけに最長${time}、検出されたメールは最長${flagged}保存されます。`,
    days: (count) => `${count}日間`,
    years: (count) => `${count}年間`,
    condition: {
      billing_on:
        "API キーの Google Cloud プロジェクトでは、課金が有効になっています。",
      data_sharing_off:
        "OpenAI アカウントは、API のデータを OpenAI と共有していません。",
    },
  },
});

type ConsentText = (typeof CONSENT_TEXT)["en"];

/** How long the provider keeps the emails, in one sentence. */
function retentionText(retention: MailRetention, text: ConsentText): string {
  const { everyDays, flaggedDays } = retention;
  if (everyDays === 0)
    return flaggedDays === 0
      ? text.keptNone
      : text.keptFlagged(timeText(flaggedDays, text));
  return flaggedDays > everyDays
    ? text.keptLonger(timeText(everyDays, text), timeText(flaggedDays, text))
    : text.kept(timeText(everyDays, text));
}

function timeText(days: number, text: ConsentText): string {
  return days % 365 === 0 ? text.years(days / 365) : text.days(days);
}

/**
 * The checkbox beside Turn on. The person accepts that new emails go to the
 * reviewed model under its data terms. It names the model, who receives the
 * mail, the terms, how long the provider keeps the mail, and what must be
 * true of the shop's own account, so the acceptance is exact.
 */
export function MailboxModelConsent(props: {
  readonly review: MailboxModelReview;
  readonly accepted: boolean;
  readonly disabled: boolean;
  readonly onChange: (accepted: boolean) => void;
  /** The caller passes `useLanguage()`: a contract reads no Portal state. */
  readonly language: Language;
}): React.ReactNode {
  const { review } = props;
  const text = CONSENT_TEXT[props.language];
  return (
    <label className="checkbox-label mailbox-model-consent">
      <input
        type="checkbox"
        checked={props.accepted}
        disabled={props.disabled}
        onChange={(event) => props.onChange(event.currentTarget.checked)}
      />
      <span>
        {text.lead(review.name, review.recipients)}
        <a href={review.termsUrl} target="_blank" rel="noreferrer">
          {text.terms}
        </a>
        {text.tail}
        {retentionText(review.retention, text)}
        {review.accountCondition === null
          ? null
          : text.condition[review.accountCondition]}
      </span>
    </label>
  );
}

type MailboxModelConsentControl = Readonly<{
  /** The review that the setup asks the person to accept, if any. */
  review: MailboxModelReview | null;
  /** The review that the checkbox accepted. Null while it is clear. */
  accepted: MailboxModelReview | null;
  setAccepted: (accepted: boolean) => void;
}>;

/**
 * The checkbox's state for one setup. A new review, or a new model, clears
 * the checkbox: the person accepts only the terms that the page shows.
 */
export function useMailboxModelConsent(
  plan: MailboxSetupPlan | null,
): MailboxModelConsentControl {
  const review = plan === null ? null : mailboxModelConsent(plan);
  const [checked, setChecked] = React.useState<MailboxModelReview | null>(null);
  const accepted =
    review !== null && checked !== null && sameModelReview(review, checked)
      ? review
      : null;
  const setAccepted = React.useCallback(
    (next: boolean) => setChecked(next ? review : null),
    [review],
  );
  return { review, accepted, setAccepted };
}
