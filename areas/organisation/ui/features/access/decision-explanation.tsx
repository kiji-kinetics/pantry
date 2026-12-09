import React from "react";
import { CircleAlert, CircleCheck, ShieldAlert, X } from "lucide-react";

import type { AccessExplainResult } from "@kiji-kinetics/control-api/portal/access-models";
import { ACCESS_TEXTS } from "@kiji-kinetics/control-api/texts/access";
import type { Language } from "@kiji-kinetics/std/language";
import { useLanguage, useMessages } from "@kiji-kinetics/ui/language";
import { ACCESS_MESSAGES, type AccessMessages } from "./access-messages";
import { modeLabel } from "./presentation";

type Words = AccessMessages["explanation"];

export function ExplanationPanel(
  props: Readonly<{
    explanation: AccessExplainResult | null;
    close: () => void;
  }>,
): React.ReactNode {
  const words = useMessages(ACCESS_MESSAGES).explanation;
  const language = useLanguage();
  if (props.explanation === null) return null;
  const presentation = explanationPresentation(
    words,
    language,
    props.explanation,
  );
  return (
    <aside
      className={`access35-explanation ${props.explanation.kind}`}
      aria-labelledby="access35-explanation-title"
    >
      <div className="access35-explanation-heading">
        <div className="access35-card-lead">
          {presentation.icon}
          <div>
            <p className="eyebrow">{words.decision}</p>
            <h2 id="access35-explanation-title">{presentation.title}</h2>
          </div>
        </div>
        <button
          type="button"
          className="icon-button"
          aria-label={words.close}
          onClick={props.close}
        >
          <X aria-hidden="true" size={18} />
        </button>
      </div>
      <p>{presentation.reason}</p>
      {presentation.remediation === null ? null : (
        <p>
          <strong>{words.nextStep}</strong> {presentation.remediation}
        </p>
      )}
      <ol className="access35-decision-chain" aria-label={words.path}>
        {decisionChain(words, props.explanation).map(
          renderDecisionStep.bind(null, words),
        )}
      </ol>
      {props.explanation.kind === "allowed" ||
      props.explanation.kind === "approval_required" ? (
        <dl className="access35-card-facts">
          <div>
            <dt>{words.policyMode}</dt>
            <dd>{modeLabel(props.explanation.policyMode)}</dd>
          </div>
          <div>
            <dt>{words.effectiveGrants}</dt>
            <dd>{props.explanation.effectiveGrants.length}</dd>
          </div>
        </dl>
      ) : null}
    </aside>
  );
}

/** The server words a reason and a next step (`ACCESS_TEXTS`). */
function explanationPresentation(
  words: Words,
  language: Language,
  explanation: AccessExplainResult,
): Readonly<{
  title: string;
  reason: string;
  remediation: string | null;
  icon: React.ReactNode;
}> {
  switch (explanation.kind) {
    case "allowed":
      return {
        title: words.allowed,
        reason: words.allowedReason,
        remediation: null,
        icon: <CircleCheck aria-hidden="true" size={22} />,
      };
    case "approval_required":
      return {
        title: words.approvalRequired,
        reason: ACCESS_TEXTS.in(language, explanation.reason),
        remediation: words.requestApproval,
        icon: <CircleAlert aria-hidden="true" size={22} />,
      };
    case "denied":
      return {
        title: words.denied,
        reason: ACCESS_TEXTS.in(language, explanation.reason),
        remediation: ACCESS_TEXTS.in(language, explanation.remediation),
        icon: <ShieldAlert aria-hidden="true" size={22} />,
      };
    case "unavailable":
      return {
        title: words.unavailable,
        reason: ACCESS_TEXTS.in(language, explanation.reason),
        remediation: ACCESS_TEXTS.in(language, explanation.remediation),
        icon: <CircleAlert aria-hidden="true" size={22} />,
      };
  }
}

type DecisionStep = Readonly<{
  stage: string;
  label: string;
  status: "passed" | "decision" | "not_reached";
}>;

/** The stages of a decision, in the order that the server checks them. */
const DECISION_STAGES = [
  "membership",
  "grant_selection",
  "organisation_policy",
  "assignment",
  "resource_lifecycle",
  "context_admission",
  "flow_sink",
  "approval",
  "credential_admission",
] as const satisfies readonly (keyof Words["stages"])[];

function decisionChain(
  words: Words,
  explanation: AccessExplainResult,
): readonly DecisionStep[] {
  const outcomeStage =
    explanation.kind === "denied" || explanation.kind === "unavailable"
      ? explanation.stage
      : explanation.kind === "approval_required"
        ? "approval"
        : null;
  const steps: DecisionStep[] = [];
  let reachedOutcome = false;
  for (const stage of DECISION_STAGES) {
    const label = words.stages[stage];
    const status =
      outcomeStage === null
        ? "passed"
        : reachedOutcome
          ? "not_reached"
          : stage === outcomeStage
            ? "decision"
            : "passed";
    steps.push({ stage, label, status });
    if (stage === outcomeStage) reachedOutcome = true;
  }
  return steps;
}

function renderDecisionStep(words: Words, step: DecisionStep): React.ReactNode {
  const status = words.status[step.status];
  return (
    <li key={step.stage}>
      <span>{step.label}</span>
      <small>{status}</small>
    </li>
  );
}
