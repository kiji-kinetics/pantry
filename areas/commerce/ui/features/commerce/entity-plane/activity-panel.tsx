import React from "react";
import { assertNever } from "@kiji-kinetics/std";
import type {
  CommerceActivityCaseState,
  CommerceActivityResult,
} from "@kiji-kinetics/commerce-control-api/portal/entity-plane";
import { useMessages } from "@kiji-kinetics/ui/language";
import { formatCommerceTimestamp } from "./presentation";
import {
  ENTITY_PLANE_MESSAGES,
  type EntityPlaneText,
} from "./entity-plane-messages";
import "./activity-panel.css";

/**
 * The Activity section of a record page: what happened to the record, as one
 * framed list with the time at the end of each row.
 */

export type CommerceActivityRouteState =
  | Readonly<{ kind: "loading" }>
  | Readonly<{ kind: "ready"; result: CommerceActivityResult }>
  | Readonly<{ kind: "unavailable" }>;

export function CommerceActivityPanel(
  props: Readonly<{
    activity: CommerceActivityRouteState;
  }>,
): React.ReactNode {
  const text = useMessages(ENTITY_PLANE_MESSAGES).activity;
  return (
    <section
      className="commerce-dossier-section"
      aria-labelledby="commerce-activity-title"
    >
      <h3 id="commerce-activity-title">{text.title}</h3>
      {renderCommerceActivityContent(text, props.activity)}
    </section>
  );
}

type ActivityText = EntityPlaneText["activity"];

function renderCommerceActivityContent(
  text: ActivityText,
  activity: CommerceActivityRouteState,
): React.ReactNode {
  switch (activity.kind) {
    case "loading":
      return <p className="empty-state commerce-empty">{text.loading}</p>;
    case "unavailable":
      return <p className="empty-state commerce-empty">{text.unavailable}</p>;
    case "ready":
      return (
        <>
          {activity.result.events.length === 0 ? (
            <p className="empty-state commerce-empty">{text.none}</p>
          ) : (
            <ol className="commerce-activity-list">
              {activity.result.events.map(
                renderCommerceActivityEvent.bind(null, text),
              )}
            </ol>
          )}
          {activity.result.unsupportedSources.length === 0 ? null : (
            <p className="commerce-activity-note">{text.incomplete}</p>
          )}
        </>
      );
    default:
      return assertNever(activity, "Unhandled commerce graph value");
  }
}

function renderCommerceActivityEvent(
  text: ActivityText,
  event: CommerceActivityResult["events"][number],
): React.ReactNode {
  return (
    <li key={commerceActivityEventKey(event)}>
      <strong>{commerceActivityEventLabel(text, event)}</strong>
      <time dateTime={event.occurredAt}>
        {formatCommerceTimestamp(event.occurredAt)}
      </time>
    </li>
  );
}

function commerceActivityEventKey(
  event: CommerceActivityResult["events"][number],
): string {
  switch (event.kind) {
    case "commerce_event":
      return `${event.kind}:${event.eventId}`;
    case "case":
      return `${event.kind}:${event.caseId}`;
    case "proposal":
      return `${event.kind}:${event.proposalId}`;
    case "approval":
      return `${event.kind}:${event.approvalId}`;
    case "entity_plane_effect":
      return `${event.kind}:${event.effect.receipt.commandId}`;
    case "commerce_observation":
      return `${event.kind}:${event.deliveryId}`;
    case "commerce_receipt":
      return `${event.kind}:${event.receiptId}`;
    case "action_ledger":
      return `${event.kind}:${event.actionNonce}`;
    default:
      return assertNever(event, "Unhandled commerce graph value");
  }
}

/**
 * What happened, said the way an operator would say it. The identifiers and
 * receipts that prove it live in each row's technical details.
 */
function commerceActivityEventLabel(
  text: ActivityText,
  event: CommerceActivityResult["events"][number],
): string {
  switch (event.kind) {
    case "commerce_event":
      return text.shopChange;
    case "case":
      return text.conversation(commerceCaseStateLabel(text, event.state));
    case "proposal":
      return text.change(commerceActionStateLabel(text, event.state));
    case "approval":
      return event.state === "waiting"
        ? text.waitingForApproval
        : text.approvalDecided;
    case "entity_plane_effect":
      return text.recordChanged;
    case "commerce_observation":
      return text.changeRecorded;
    case "commerce_receipt":
      return text.changeConfirmed;
    case "action_ledger":
      return text.governedChange(commerceActionStateLabel(text, event.state));
    default:
      return assertNever(event, "Unhandled commerce graph value");
  }
}

function commerceCaseStateLabel(
  text: ActivityText,
  state: CommerceActivityCaseState,
): string {
  switch (state) {
    case "open":
    case "waiting":
      return text.caseStates[state];
    default:
      return assertNever(state, "Unhandled commerce graph value");
  }
}

function commerceActionStateLabel(text: ActivityText, state: string): string {
  switch (state) {
    case "proposed":
    case "approval_requested":
    case "signed":
    case "executing":
    case "confirmed":
    case "failed":
    case "rejected":
    case "expired":
    case "indeterminate":
      return text.actionStates[state];
    default:
      return text.otherState(state);
  }
}
