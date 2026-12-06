import React from "react";
import type {
  MailboxModelReview,
  MailboxSetupPlan,
} from "@kiji-kinetics/control-api";
import { defineMessages, type Language } from "@kiji-kinetics/std/language";

import { mailboxModelConsent, sameModelReview } from "./model";

const CONSENT_TEXT = defineMessages({
  en: {
    lead: (name: string, recipients: string) =>
      `New emails go to ${name} through ${recipients}, under their `,
    terms: "data terms",
    tail: ". No one trains a model on them.",
  },
  ja: {
    lead: (name, recipients) =>
      `新しいメールは ${recipients} を通して ${name} に送られ、その`,
    terms: "データ利用規約",
    tail: "が適用されます。メールでモデルを学習させることはありません。",
  },
});

/**
 * The checkbox beside Turn on. The person accepts that new emails go to the
 * reviewed model under its data terms. It names the model, who receives the
 * mail and the terms, so the acceptance is exact.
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
