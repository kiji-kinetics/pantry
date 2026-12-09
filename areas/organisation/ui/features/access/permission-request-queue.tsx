/**
 * The permission requests that wait for an owner or admin. Each row names
 * who asked, where and for what; Review opens the same Allow prompt that the
 * request's own link opens. A member who cannot decide sees their own
 * requests and who must decide them.
 */
import React from "react";
import { KeyRound, MessageSquareWarning } from "lucide-react";
import type {
  AgentPermissionRequestList,
  AgentPermissionRequestSummary,
  HeldOutputSummary,
} from "@kiji-kinetics/control-api";
import { CAPABILITY_TEXTS } from "@kiji-kinetics/control-api/texts/capabilities";
import { useLanguage, useMessages } from "@kiji-kinetics/ui/language";
import { usePermissionRequests } from "./permission-requests-summary";
import { ACCESS_MESSAGES, type AccessMessages } from "./access-messages";

type Props = Readonly<{
  organisationId: string;
  onReview: (requestId: string) => void;
  onReviewHeld: (requestId: string) => void;
}>;

export function PermissionRequestQueue(props: Props): React.ReactNode {
  const messages = useMessages(ACCESS_MESSAGES);
  const list = usePermissionRequests(props.organisationId);
  if (list === null) return null;
  const count = list.requests.length + list.heldOutputs.length;
  if (count === 0) return null;
  const decides = list.mayDecide || list.heldOutputs.length > 0;
  return (
    <section
      className="access35-section permission-request-queue"
      aria-labelledby="permission-request-queue-title"
    >
      <div className="access35-section-heading">
        <div>
          <h2 id="permission-request-queue-title">
            {decides
              ? messages.queue.waiting(count)
              : messages.queue.yours(count)}
          </h2>
          <p>
            {decides
              ? messages.queue.allowOrDeny
              : messages.ownerMustAllowRequests}
          </p>
        </div>
      </div>
      <PermissionRequestRows
        list={list}
        onReview={props.onReview}
        onReviewHeld={props.onReviewHeld}
      />
    </section>
  );
}

/** One row for each waiting request; Review opens its Allow prompt. */
export function PermissionRequestRows(
  props: Readonly<{
    list: AgentPermissionRequestList;
    onReview: (requestId: string) => void;
    onReviewHeld: (requestId: string) => void;
  }>,
): React.ReactNode {
  const { list } = props;
  const messages = useMessages(ACCESS_MESSAGES);
  const language = useLanguage();
  const words = messages.queue;
  // The server words the names of the capabilities (`CAPABILITY_TEXTS`).
  const capabilityName = (label: string): string =>
    CAPABILITY_TEXTS.in(language, label);
  return (
    <ul className="permission-request-queue-list">
      {list.heldOutputs.map((held) => (
        <li key={held.requestId}>
          <span className="permission-request-queue-icon" aria-hidden="true">
            <MessageSquareWarning size={18} />
          </span>
          <div className="permission-request-queue-body">
            <p className="permission-request-queue-items">
              {held.effect === null
                ? words.answerWaits(heldDestinationText(messages, held))
                : words.stepWaits(capabilityName(held.effect))}
            </p>
            <p className="permission-request-queue-meta">
              {words.reason[held.reason]} · {ageText(words, held.createdAt)} ·{" "}
              {expiryText(words, held.expiresAt)}
            </p>
          </div>
          <button
            type="button"
            className="connection-primary-action"
            onClick={props.onReviewHeld.bind(null, held.requestId)}
          >
            {words.review}
          </button>
        </li>
      ))}
      {list.requests.map((request) => (
        <li key={request.requestId}>
          <span className="permission-request-queue-icon" aria-hidden="true">
            <KeyRound size={18} />
          </span>
          <div className="permission-request-queue-body">
            <p className="permission-request-queue-items">
              {request.itemLabels
                .map(capabilityName)
                .join(messages.listSeparator)}
            </p>
            <p className="permission-request-queue-meta">
              {requesterText(words, request)} · {originText(words, request)} ·{" "}
              {ageText(words, request.createdAt)} ·{" "}
              {expiryText(words, request.expiresAt)}
            </p>
          </div>
          <button
            type="button"
            className={list.mayDecide ? "connection-primary-action" : undefined}
            onClick={props.onReview.bind(null, request.requestId)}
          >
            {list.mayDecide ? words.review : words.view}
          </button>
        </li>
      ))}
    </ul>
  );
}

type Words = AccessMessages["queue"];

function heldDestinationText(
  messages: AccessMessages,
  held: HeldOutputSummary,
): string {
  return held.destination === null
    ? messages.slackThreadInSentence
    : `#${held.destination}`;
}

function requesterText(
  words: Words,
  request: AgentPermissionRequestSummary,
): string {
  const role = request.requesterRole;
  return request.requesterName === null
    ? words.member(role)
    : words.named(request.requesterName, role);
}

function originText(
  words: Words,
  request: AgentPermissionRequestSummary,
): string {
  return request.origin === "slack_thread"
    ? words.slackThread
    : words.portalChat;
}

function ageText(words: Words, createdAt: number): string {
  const minutes = Math.max(0, Math.round((Date.now() - createdAt) / 60_000));
  if (minutes < 1) return words.askedNow;
  if (minutes < 60) return words.askedMinutes(minutes);
  const hours = Math.round(minutes / 60);
  if (hours < 24) return words.askedHours(hours);
  return words.askedDays(Math.round(hours / 24));
}

function expiryText(words: Words, expiresAt: number): string {
  const days = Math.ceil((expiresAt - Date.now()) / 86_400_000);
  return days <= 1 ? words.expiresToday : words.expiresIn(days);
}
