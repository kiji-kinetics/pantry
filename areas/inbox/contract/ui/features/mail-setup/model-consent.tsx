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
    terms: "terms",
    tail: ".",
  },
  ja: {
    lead: (name, recipients) =>
      `新しいメールは ${recipients} を通して ${name} に送られ、その`,
    terms: "利用規約",
    tail: "が適用されます。",
  },
});

export function MailboxModelConsent(props: {
  readonly review: MailboxModelReview;
  readonly accepted: boolean;
  readonly disabled: boolean;
  readonly onChange: (accepted: boolean) => void;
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
  review: MailboxModelReview | null;
  accepted: MailboxModelReview | null;
  setAccepted: (accepted: boolean) => void;
}>;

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
