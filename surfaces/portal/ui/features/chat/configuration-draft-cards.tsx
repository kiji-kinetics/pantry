/**
 * Setup changes and price allowances that the agent staged in this chat
 * (Plan 81 slice 5). Nothing changes until the person who asked selects the
 * action on the card.
 */
import React from "react";
import { SlidersHorizontal } from "lucide-react";
import { assertNever } from "@kiji-kinetics/std";
import { VoiceApprovalLine } from "@kiji-kinetics/surface-voice/ui/features/voice/approvals";
import type { ChatTimelineInsert } from "./activity";
import {
  CONFIGURATION_MESSAGES,
  settledRefusalText,
  type ConfigurationDraftActions,
} from "./configuration-drafts";
import { useMessages } from "@kiji-kinetics/ui/language";
import { CHAT_MESSAGES } from "./chat-messages";
import type { ConfigurationDraftView } from "@kiji-kinetics/control-api/portal/configuration-drafts";
import "@kiji-kinetics/ui/draft-message-card.css";
import "./side-case-card.css";

type ConfigurationDraftContext = Readonly<{
  actions: ConfigurationDraftActions;
  canManage: boolean;
  onChanged: () => Promise<void>;
}>;

export function configurationDraftInserts(
  drafts: readonly ConfigurationDraftView[],
  context: ConfigurationDraftContext,
): readonly ChatTimelineInsert[] {
  return drafts.map((draft) => ({
    key: `configuration:${draft.draftId}`,
    createdAt: draft.createdAt,
    node: (
      <ChatConfigurationDraftCard
        key={`configuration:${draft.draftId}`}
        draft={draft}
        context={context}
      />
    ),
  }));
}

function ChatConfigurationDraftCard(
  props: Readonly<{
    draft: ConfigurationDraftView;
    context: ConfigurationDraftContext;
  }>,
): React.ReactNode {
  const { context } = props;
  const text = useMessages(CONFIGURATION_MESSAGES);
  const chat = useMessages(CHAT_MESSAGES);
  const titleId = React.useId();
  const [answered, setAnswered] = React.useState<ConfigurationDraftView | null>(
    null,
  );
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const draft = answered ?? props.draft;
  const status = statusOf(draft, busy, text);
  // Why a confirmed change was refused, such as a sale since the card.
  const refusal =
    draft.state === "settled" && draft.receiptCode !== "accepted"
      ? settledRefusalText(draft.receiptCode)
      : null;
  // A change whose end nobody knows takes the same confirmation again, which
  // finishes it. It can no longer be discarded.
  const unfinished = draft.state === "confirmed";
  const mayDecide =
    context.canManage &&
    draft.requestedByViewer &&
    (draft.state === "pending" || unfinished);

  /** Returns the error for a spoken confirmation, which has no card to read. */
  async function decide(
    action: (draft: ConfigurationDraftView) => Promise<ConfigurationDraftView>,
  ): Promise<string | null> {
    if (busy) return "That card is busy.";
    setBusy(true);
    setError(null);
    let failure: string | null = null;
    try {
      setAnswered(await action(draft));
    } catch (caught) {
      failure =
        caught instanceof Error && caught.message.length > 0
          ? caught.message
          : text.refusal.failed;
      setError(failure);
    }
    setBusy(false);
    await context.onChanged().catch(ignoreRefreshFailure);
    return failure;
  }

  return (
    <article
      className="draft-message side-case-card"
      data-status={status.tone}
      aria-labelledby={titleId}
      aria-busy={busy}
    >
      <header className="draft-message-head">
        <span className="draft-message-icon" aria-hidden="true">
          <SlidersHorizontal size={18} strokeWidth={1.75} />
        </span>
        <h3 id={titleId} className="draft-message-title">
          {draft.staffMayConfirm ? text.changeToConfirm : text.setupChange}
        </h3>
        <span className="draft-message-status" role="status">
          <span className="draft-message-dot" aria-hidden="true" />
          {status.label}
        </span>
      </header>
      <p className="side-case-card-lead">{draft.summary}</p>
      {draft.state === "pending" ? (
        <p className="side-case-card-lead">{draft.consequence}</p>
      ) : null}
      {refusal === null ? null : (
        <p className="side-case-card-lead">{refusal}</p>
      )}
      {draft.state === "pending" && !mayDecide ? (
        <p className="side-case-card-lead">
          {draft.staffMayConfirm ? text.staffConfirm : text.adminConfirm}
        </p>
      ) : null}
      {mayDecide ? (
        <div className="draft-message-actions">
          <button
            type="button"
            className="draft-message-button"
            data-tone="primary"
            aria-disabled={busy}
            onClick={() => void decide(context.actions.confirm)}
          >
            {unfinished ? chat.tryAgain : draft.actionLabel}
          </button>
          {unfinished ? null : (
            <button
              type="button"
              className="draft-message-button"
              data-tone="secondary"
              aria-disabled={busy}
              onClick={() => void decide(context.actions.cancel)}
            >
              {text.discard}
            </button>
          )}
        </div>
      ) : null}
      {mayDecide ? (
        <VoiceApprovalLine
          target={{ kind: "configuration_draft", id: draft.draftId }}
          approve={() => decide(context.actions.confirm)}
        />
      ) : null}
      {error === null ? null : (
        <p className="draft-message-error" role="alert">
          {error}
        </p>
      )}
    </article>
  );
}

function statusOf(
  draft: ConfigurationDraftView,
  busy: boolean,
  text: (typeof CONFIGURATION_MESSAGES)["en"],
): Readonly<{ tone: string; label: string }> {
  switch (draft.state) {
    case "pending":
      return {
        tone: "ready",
        label: draft.requestedByViewer
          ? text.waitingForYou
          : text.waitingForRequester,
      };
    case "confirmed":
      return busy || !draft.requestedByViewer
        ? { tone: "sending", label: text.saving }
        : { tone: "sending", label: text.notFinished };
    case "settled":
      return draft.receiptCode === "accepted"
        ? { tone: "sent", label: text.saved }
        : { tone: "unavailable", label: text.notChanged };
    case "cancelled":
      return { tone: "discarded", label: text.discarded };
    case "expired":
      return { tone: "expired", label: text.timedOut };
    default:
      return assertNever(draft.state, "Unknown setup change state");
  }
}

function ignoreRefreshFailure(): void {}
