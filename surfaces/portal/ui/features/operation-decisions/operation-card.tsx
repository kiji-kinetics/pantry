/**
 * The card of an operation that waits for a person (FND-12). It shows each
 * value before and after the change, and it answers for exactly those values.
 * The chat shows it where the agent asked, and Today shows the ones that wait.
 */
import {
  HIGHEST_SPOKEN_LEVEL,
  type OperationDecisionState,
  type OperationDecisionView,
  type OperationValue,
  type OperationWords,
} from "@kiji-kinetics/control-api";
import { defineMessages } from "@kiji-kinetics/std/language";
import { VoiceApprovalLine } from "@kiji-kinetics/surface-voice/ui/features/voice/approvals";
import type { VoiceApprovalEnd } from "@kiji-kinetics/surface-voice/ui/features/voice/session";
import { DecisionButtons } from "@kiji-kinetics/ui/index";
import { useLanguage, useMessages } from "@kiji-kinetics/ui/language";
import { ListChecks } from "lucide-react";
import React from "react";
import "@kiji-kinetics/ui/draft-message-card.css";
import "./operation-card.css";
import { answerOperationCard } from "./requests";

const MESSAGES = defineMessages({
  en: {
    refuse: "Don\u2019t change it",
    answers: "Your answer",
    none: "Nothing",
    hidden: "Your role cannot read the values of this change.",
    otherPerson: "Another person answers this card.",
    busy: "That card is busy.",
    notSent: "Your answer was not recorded. Try again.",
    signInAgain: "This card needs a new sign-in. Answer it on its page.",
    states: {
      waiting: "Waiting for an answer",
      allowed: "Making the change",
      done: "Changed",
      refused: "Not changed",
      unknown: "Not certain",
      denied: "Refused",
      expired: "Timed out",
    },
    unknown:
      "Pantry does not know if the change happened. Look at the record before you ask again.",
  },
  ja: {
    refuse: "変更しない",
    answers: "回答",
    none: "なし",
    hidden: "あなたの役割では、この変更の値を見られません。",
    otherPerson: "このカードには別の人が回答します。",
    busy: "このカードは処理中です。",
    notSent: "回答を記録できませんでした。もう一度お試しください。",
    signInAgain:
      "このカードには再ログインが必要です。専用のページで回答してください。",
    states: {
      waiting: "回答待ち",
      allowed: "変更しています",
      done: "変更しました",
      refused: "変更できませんでした",
      unknown: "確認が必要",
      denied: "変更しませんでした",
      expired: "期限切れ",
    },
    unknown:
      "変更が行われたかどうかを確認できません。もう一度依頼する前に、記録を確認してください。",
  },
});

const TONES: Readonly<Record<OperationDecisionState, string>> = {
  waiting: "ready",
  allowed: "sending",
  done: "sent",
  refused: "unavailable",
  unknown: "unconfirmed",
  denied: "discarded",
  expired: "expired",
};

export function OperationCard(
  props: Readonly<{
    organisationId: string;
    card: OperationDecisionView;
    /** Reads the cards again after an answer. */
    onAnswered: () => Promise<void>;
  }>,
): React.ReactNode {
  const { card } = props;
  const text = useMessages(MESSAGES);
  const language = useLanguage();
  const titleId = React.useId();
  const [busy, setBusy] = React.useState(false);
  const [said, setSaid] = React.useState<OperationWords | null>(null);
  const [problem, setProblem] = React.useState<string | null>(null);
  const waiting = card.state === "waiting";
  const answers = waiting && card.mayDecide && card.level < 4;

  /** Returns the end for a spoken phrase: the person may not see the card. */
  async function answer(
    decision: "allow" | "refuse",
    spoken: boolean,
  ): Promise<VoiceApprovalEnd> {
    if (busy) return text.busy;
    setBusy(true);
    setProblem(null);
    let failure: string | null = null;
    let words: OperationWords | null = null;
    try {
      const end = await answerOperationCard(
        props.organisationId,
        card,
        decision,
        spoken,
      );
      if (end.ok) words = end.words;
      else failure = end.words?.[language] ?? text.notSent;
    } catch (error) {
      failure =
        error instanceof Error && error.message.length > 0
          ? error.message
          : text.notSent;
    }
    setSaid(words);
    setProblem(failure);
    await props.onAnswered().catch(() => undefined);
    setBusy(false);
    // A phrase is English, and so is the sentence after it.
    return failure ?? (words === null ? null : { said: words.en });
  }

  return (
    <article
      className="draft-message operation-card"
      data-status={TONES[card.state]}
      aria-labelledby={titleId}
      aria-busy={busy}
    >
      <header className="draft-message-head">
        <span className="draft-message-icon" aria-hidden="true">
          <ListChecks size={18} strokeWidth={1.75} />
        </span>
        <h3 id={titleId} className="draft-message-title">
          {card.title[language]}
        </h3>
        <span className="draft-message-status" role="status">
          <span className="draft-message-dot" aria-hidden="true" />
          {text.states[card.state]}
        </span>
      </header>
      {card.facts.length === 0 ? (
        <p className="operation-card-note">{text.hidden}</p>
      ) : (
        <div className="draft-message-sheet">
          <dl className="draft-message-fields">
            {card.facts.map((fact) => (
              <div key={fact.label.en} className="draft-message-field">
                <dt>{fact.label[language]}</dt>
                <dd>
                  {fact.before === null ? null : (
                    <del>{valueText(fact.before, language)}</del>
                  )}
                  <ins>
                    {fact.after === null
                      ? text.none
                      : valueText(fact.after, language)}
                  </ins>
                </dd>
              </div>
            ))}
          </dl>
        </div>
      )}
      {card.state === "done" && said !== null ? (
        <p className="operation-card-note">{said[language]}</p>
      ) : null}
      {card.state === "unknown" ? (
        <p className="operation-card-note">{text.unknown}</p>
      ) : null}
      {card.refusal === null ? null : (
        <p className="operation-card-note">{card.refusal[language]}</p>
      )}
      {waiting && !answers ? (
        <p className="operation-card-note">
          {card.mayDecide ? text.signInAgain : text.otherPerson}
        </p>
      ) : null}
      {answers ? (
        <DecisionButtons
          className="draft-message-actions operation-card-actions"
          groupLabel={text.answers}
          disabled={busy}
          allow={{
            label: card.title[language],
            className: "primary-button",
            onSelect: () => void answer("allow", false),
          }}
          refuse={{
            label: text.refuse,
            className: "secondary-button",
            onSelect: () => void answer("refuse", false),
          }}
        />
      ) : null}
      {answers && card.level <= HIGHEST_SPOKEN_LEVEL ? (
        <VoiceApprovalLine
          target={{ kind: "operation", id: `${card.id}.${card.digest}` }}
          approve={() => answer("allow", true)}
        />
      ) : null}
      {problem === null ? null : (
        <p className="draft-message-error" role="alert">
          {problem}
        </p>
      )}
    </article>
  );
}

function valueText(value: OperationValue, language: "en" | "ja"): string {
  return typeof value === "string" ? value : value[language];
}
