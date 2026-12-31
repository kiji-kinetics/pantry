import {
  factTexts,
  HIGHEST_SPOKEN_LEVEL,
  type OperationDecisionState,
  type OperationDecisionView,
  type PendingOperationFact,
} from "@kiji-kinetics/control-api";
import { defineMessages } from "@kiji-kinetics/std/language";
import { VoiceApprovalLine } from "@kiji-kinetics/surface-voice/ui/features/voice/approvals";
import { DecisionButtons } from "@kiji-kinetics/ui/index";
import { useLanguage, useMessages } from "@kiji-kinetics/ui/language";
import { ListChecks } from "lucide-react";
import React from "react";
import "@kiji-kinetics/ui/draft-message-card.css";
import "./operation-card.css";
import { useOperationAnswer } from "./use-operation-answer";

const MESSAGES = defineMessages({
  en: {
    refuse: "Don\u2019t change it",
    answers: "Your answer",
    hidden: "Your role cannot read the values of this change.",
    otherPerson: "Another person answers this card.",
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
    hidden: "あなたの役割では、この変更の値を見られません。",
    otherPerson: "このカードには別の人が回答します。",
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
    onAnswered: () => Promise<void>;
  }>,
): React.ReactNode {
  const { card } = props;
  const text = useMessages(MESSAGES);
  const language = useLanguage();
  const titleId = React.useId();
  const waiting = card.state === "waiting";
  const answers = waiting && card.mayDecide && card.level < 4;
  const { busy, said, problem, answer } = useOperationAnswer(
    props.organisationId,
    card,
    props.onAnswered,
  );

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
              <FactLine key={fact.label.en} fact={fact} />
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

function FactLine(
  props: Readonly<{ fact: PendingOperationFact }>,
): React.ReactNode {
  const language = useLanguage();
  const { from, to } = factTexts(props.fact, language);
  return (
    <div className="draft-message-field">
      <dt>{props.fact.label[language]}</dt>
      <dd>
        {from === null ? null : <del>{from}</del>}
        <ins>{to}</ins>
      </dd>
    </div>
  );
}
