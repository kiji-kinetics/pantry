import {
  factTexts,
  type OperationDecisionState,
} from "@kiji-kinetics/control-api";
import type { Env } from "@kiji-kinetics/kernel/env";
import {
  operationDecider,
  type OperationCardId,
  type OperationEnd,
} from "@kiji-kinetics/operations/answer";
import {
  readOperationDecision,
  type OperationDecision,
} from "@kiji-kinetics/operations/decisions";
import type { Operation } from "@kiji-kinetics/operations/operation";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import {
  decisionCardBlocks,
  slackLine,
  type DecisionCardButton,
} from "./decision-card";

export const SLACK_OPERATION_ALLOW_ACTION = "operation_allow";
export const SLACK_OPERATION_REFUSE_ACTION = "operation_refuse";

export type OperationCardStep = OperationEnd | "values_changed";

const CARD_DELIVERY =
  /^delivery_operation_card_(?:([0-9a-z]{1,12})_)?([0-9a-f]{32})$/u;

export function operationCardDeliveryId(
  requestId: string,
  step: string,
): string {
  return step === "waiting"
    ? `delivery_operation_card_${requestId}`
    : `delivery_operation_card_${step}_${requestId}`;
}

export function operationOfDelivery(deliveryId: string): string | null {
  const id = CARD_DELIVERY.exec(deliveryId)?.[2];
  return id === undefined ? null : `dec_${id}`;
}

export function operationNoticeOfUpdate(deliveryId: string): string | null {
  const match = CARD_DELIVERY.exec(deliveryId);
  return match?.[1] === undefined || match[2] === undefined
    ? null
    : operationCardDeliveryId(match[2], "waiting");
}

const CARD_VALUE = /^(dec_[0-9a-f]{32})\.([0-9a-f]{64})$/u;

export function parseOperationCardValue(
  value: unknown,
): OperationCardId | null {
  const match = typeof value === "string" ? CARD_VALUE.exec(value) : null;
  return match?.[1] === undefined || match[2] === undefined
    ? null
    : { decisionId: match[1], digest: match[2] };
}

export async function operationCardBlocks(
  env: Env,
  scope: OrganisationExecutionScope,
  decisionId: string,
  portalUrl: string | null,
): Promise<readonly Record<string, unknown>[] | null> {
  const decision = await readOperationDecision(
    scope.database,
    scope.organisationId,
    decisionId,
    Date.now(),
  );
  const operation =
    decision === null
      ? null
      : operationDecider.use().registry.find(decision.operation);
  if (decision === null || operation === null) return null;
  const complete =
    decision.level < 4 && decision.facts.every((fact) => fact.written !== true);
  return decisionCardBlocks(
    cardText(operation, decision, complete),
    decision.state === "waiting"
      ? cardButtons(decision, complete, portalUrl)
      : [],
  );
}

function cardButtons(
  { decisionId, digest }: OperationDecision,
  complete: boolean,
  portalUrl: string | null,
): readonly DecisionCardButton[] {
  const value = `${decisionId}.${digest}`;
  return [
    ...(complete
      ? [
          {
            kind: "answer",
            actionId: SLACK_OPERATION_ALLOW_ACTION,
            label: "Allow",
            value,
            primary: true,
            confirm: null,
          } as const,
        ]
      : portalUrl === null
        ? []
        : [
            {
              kind: "link",
              actionId: "operation_review",
              label: "Review in Portal",
              url: portalUrl,
              primary: true,
            } as const,
          ]),
    {
      kind: "answer",
      actionId: SLACK_OPERATION_REFUSE_ACTION,
      label: "Refuse",
      value,
      primary: false,
      confirm: null,
    },
  ];
}

function cardText(
  { title }: Pick<Operation<Env>, "title">,
  decision: OperationDecision,
  complete: boolean,
): string {
  const lines = decision.facts.map(({ label, before, after, written }) =>
    written === true
      ? `${slackLine(label.en)}: see the Portal`
      : `${slackLine(label.en)}: ${valueChange({ before, after })}`,
  );
  return [
    `*${slackLine(title.en)}*`,
    ...lines,
    "",
    decision.state === "waiting"
      ? waitingText(decision, complete)
      : STATE_TEXT[decision.state],
  ].join("\n");
}

function waitingText(
  { askerPersonId, role }: OperationDecision,
  complete: boolean,
): string {
  const who =
    askerPersonId !== null
      ? "the person who asked"
      : role === "admin"
        ? "an owner or admin"
        : "an operator, an admin or the owner";
  return `Nothing changes until ${who} allows it${complete ? "" : " in the Portal"}.`;
}

const STATE_TEXT: Readonly<
  Record<Exclude<OperationDecisionState, "waiting">, string>
> = {
  allowed: "Allowed. Kiji Pantry makes the change now.",
  done: "Allowed. Kiji Pantry made the change.",
  refused: "Allowed, but Kiji Pantry refused the change. Nothing changed.",
  unknown:
    "Allowed, but Kiji Pantry does not know if the change happened. Look at the record first.",
  denied: "Refused. Nothing changed.",
  expired: "Nobody answered in time. Nothing changed.",
};

function valueChange(fact: Parameters<typeof factTexts>[0]): string {
  const { from, to } = factTexts(fact, "en");
  return from === null
    ? slackLine(to)
    : `${slackLine(from)} → ${slackLine(to)}`;
}
