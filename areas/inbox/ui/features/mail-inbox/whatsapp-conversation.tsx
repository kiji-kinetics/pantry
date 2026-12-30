import React from "react";
import * as Menu from "@radix-ui/react-dropdown-menu";
import type { InboxWhatsAppConversation } from "@kiji-kinetics/control-api";
import { isRecord } from "@kiji-kinetics/std";
import { defineMessages } from "@kiji-kinetics/std/language";
import { useLanguage } from "@kiji-kinetics/ui/language";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";
import { EMAIL_REPLY_DECISION_TEXT } from "@kiji-kinetics/area-inbox-contract/ui/features/email-review/decision-labels";
import { Archive, Bot, MoreHorizontal, UserRound } from "lucide-react";
import {
  ControlApiError,
  controlMutation,
  controlRead,
} from "@kiji-kinetics/control/portal/control-client";
import {
  operationRefusalWords,
  requestOperation,
} from "@kiji-kinetics/control/portal/operation-client";
import { formatFutureRelativeTime } from "@kiji-kinetics/ui/formatting";
import {
  parseWhatsAppCaseView,
  parseWhatsAppReplyPreview,
  type WhatsAppCaseView,
  type WhatsAppReplyPreview,
} from "@kiji-kinetics/control-api/portal/whatsapp";
import {
  whatsappCasePath,
  whatsappReplyPath,
} from "@kiji-kinetics/area-inbox-contract/ui/whatsapp";
import {
  PermissionRequiredPrompt,
  permissionRequiredOf,
} from "@kiji-kinetics/area-organisation-contract/ui/features/access/permission-required-prompt";
import { ActionMenuContent } from "@kiji-kinetics/ui/action-menu";
import {
  closeItem,
  navigationItems,
  renderOverflowEntries,
  type MailCaseNavigation,
} from "./case";
import {
  OverflowToolbar,
  type ToolbarMenuEntry,
} from "@kiji-kinetics/ui/overflow-toolbar";
import { formatMailDate } from "./thread";
import { INBOX_TEXT } from "./inbox-messages";

const WHATSAPP_TEXT = defineMessages({
  en: {
    returnToAgent: "Return to agent",
    returnDetail: "The agent answers this customer again.",
    takeOver: "Take over",
    takeOverDetail: "You answer. The agent stops.",
    closeCase: "Close Case",
    closeCaseDetail: "Kiji deletes its text. WhatsApp keeps the history.",
    closedNotice:
      "This conversation is closed. Kiji deleted its text. WhatsApp keeps the full history.",
    customer: "Customer",
    business: "Business",
    handoff: (reason: string) => `The agent asked for a person: ${reason}`,
    retention:
      "Kiji keeps WhatsApp text for up to 24 hours. WhatsApp keeps the full history.",
    to: (customer: string) => `To ${customer}.`,
    metaNotConfirmed:
      "Meta did not confirm this send. Kiji Pantry does not retry it. Check WhatsApp, then record what you found.",
    messageId: "WhatsApp message id",
    delivered: "It was delivered",
    notDelivered: "It was not delivered",
    windowEndedNote:
      "The 24-hour window has ended. WhatsApp does not allow a free reply now.",
    notSent: {
      send_indeterminate:
        "Meta did not confirm this send. Kiji Pantry does not retry it. Check WhatsApp.",
      stale_approval: "This draft changed. Read the new text, then approve it.",
      expired: "This draft expired. It was not sent.",
      service_window_closed:
        "The 24-hour window has ended, so this reply was not sent. WhatsApp does not allow a free reply now.",
      proposal_missing: "This draft is gone, so it was not sent.",
      rejected: "WhatsApp refused this reply. Try again.",
      other: "This reply was not sent. Try again.",
    },
    refused: {
      ownership_conflict:
        "This conversation changed owner, so the reply was not sent. Read it again before you answer.",
      case_closed: "This conversation is closed, so the reply was not sent.",
      authority_moved:
        "The setup of this WhatsApp number changed after this draft, so it was not sent. Write a new reply.",
      other:
        "WhatsApp support is not ready on this number, so the reply was not sent. Check the number in Integrations.",
    },
    windowEnded: "The 24-hour window has ended.",
    windowOpen: (relative: string) =>
      `You can reply until the window closes ${relative}.`,
    notOwned: "Another person owns this conversation. Ask them to return it.",
    actionFailed: "This action did not finish. Try again.",
  },
  ja: {
    returnToAgent: "エージェントに戻す",
    returnDetail: "このお客様には、再びエージェントが返信します。",
    takeOver: "引き継ぐ",
    takeOverDetail: "あなたが返信します。エージェントは止まります。",
    closeCase: "ケースを閉じる",
    closeCaseDetail:
      "Kiji はテキストを削除します。履歴は WhatsApp に残ります。",
    closedNotice:
      "この会話は終了しています。Kiji はテキストを削除しました。すべての履歴は WhatsApp に残っています。",
    customer: "お客様",
    business: "お店",
    handoff: (reason) => `エージェントが人の対応を求めました: ${reason}`,
    retention:
      "Kiji は WhatsApp のテキストを最大24時間保存します。すべての履歴は WhatsApp に残ります。",
    to: (customer) => `宛先: ${customer}。`,
    metaNotConfirmed:
      "Meta はこの送信を確認できませんでした。Kiji Pantry は再送しません。WhatsApp を確認してから、結果を記録してください。",
    messageId: "WhatsApp のメッセージ ID",
    delivered: "届いていた",
    notDelivered: "届いていなかった",
    windowEndedNote:
      "24時間の返信期間が終わりました。WhatsApp では、今は自由に返信できません。",
    notSent: {
      send_indeterminate:
        "Meta はこの送信を確認できませんでした。Kiji Pantry は再送しません。WhatsApp を確認してください。",
      stale_approval:
        "この下書きは変更されました。新しいテキストを読んでから承認してください。",
      expired: "この下書きは期限が切れたため、送信されませんでした。",
      service_window_closed:
        "24時間の返信期間が終わったため、この返信は送信されませんでした。WhatsApp では、今は自由に返信できません。",
      proposal_missing: "この下書きはなくなったため、送信されませんでした。",
      rejected: "WhatsApp がこの返信を拒否しました。もう一度お試しください。",
      other: "この返信は送信されませんでした。もう一度お試しください。",
    },
    refused: {
      ownership_conflict:
        "この会話の担当者が変わったため、返信は送信されませんでした。返信する前に、もう一度読んでください。",
      case_closed: "この会話は終了しているため、返信は送信されませんでした。",
      authority_moved:
        "この下書きの後に WhatsApp の番号の設定が変わったため、送信されませんでした。新しい返信を書いてください。",
      other:
        "この番号では WhatsApp の対応の準備ができていないため、返信は送信されませんでした。連携で番号を確認してください。",
    },
    windowEnded: "24時間の返信期間が終わりました。",
    windowOpen: (relative) =>
      `返信期間は${relative}に終わります。それまで返信できます。`,
    notOwned:
      "この会話は別の人が担当しています。担当を戻すよう依頼してください。",
    actionFailed: "この操作は完了しませんでした。もう一度お試しください。",
  },
});

type WhatsAppText = (typeof WHATSAPP_TEXT)["en"];

type Load =
  | Readonly<{ kind: "loading" }>
  | Readonly<{ kind: "failed"; message: string }>
  | Readonly<{
      kind: "ready";
      view: WhatsAppCaseView;
      preview: WhatsAppReplyPreview | null;
    }>;

type Props = Readonly<{
  organisationId: string;
  conversation: InboxWhatsAppConversation;
  canManage: boolean;
  heading: React.RefObject<HTMLHeadingElement | null>;
  /** The list reads again. */
  onChanged: () => Promise<void>;
  /** A reply went, and the next conversation that needs a person can open. */
  onSent: (caseId: string) => void;
  navigation: MailCaseNavigation;
}>;

/**
 * One WhatsApp conversation in the Inbox's pane. The text is read when the
 * person opens it and stays in memory only. Each action uses the same route and
 * send ladder as before, so the recipient always comes from the Case.
 */
export function WhatsAppConversation(props: Props): React.ReactNode {
  const { conversation, organisationId } = props;
  const language = useLanguage();
  const text = WHATSAPP_TEXT[language];
  const words = INBOX_TEXT[language];
  const decision = EMAIL_REPLY_DECISION_TEXT[language].decision;
  const closed = conversation.state === "closed";
  const [load, setLoad] = React.useState<Load>({ kind: "loading" });
  const [permission, setPermission] = React.useState<ReturnType<
    typeof permissionRequiredOf
  > | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [problem, setProblem] = React.useState<string | null>(null);
  const [reply, setReply] = React.useState("");
  const [editing, setEditing] = React.useState(false);
  const [edit, setEdit] = React.useState("");
  const [messageId, setMessageId] = React.useState("");
  const proposalId = conversation.proposalId;

  const read = React.useCallback(async (): Promise<void> => {
    if (closed) return;
    try {
      const view = parseWhatsAppCaseView(
        await controlRead(
          whatsappCasePath(organisationId, conversation.caseId),
        ),
      );
      const preview =
        proposalId === null
          ? null
          : parseWhatsAppReplyPreview(
              await controlRead(whatsappReplyPath(organisationId, proposalId)),
            );
      setLoad({ kind: "ready", view, preview });
    } catch (error) {
      const refused = permissionRequiredOf(error);
      if (refused !== null) setPermission(refused);
      setLoad({ kind: "failed", message: problemText(error) });
    }
  }, [closed, conversation.caseId, organisationId, proposalId]);

  React.useEffect(() => {
    void read();
  }, [read]);

  const run = async (
    path: string,
    body: Record<string, unknown>,
    sent: boolean,
  ): Promise<void> => {
    setBusy(true);
    setProblem(null);
    try {
      const answer = await controlMutation(path, "POST", body);
      setEditing(false);
      setReply("");
      await props.onChanged();
      if (!sent) await read();
      else if (wasSent(answer)) props.onSent(conversation.caseId);
      else {
        setProblem(notSentText(answer));
        await read();
      }
    } catch (error) {
      setProblem(problemText(error));
      await read();
    } finally {
      setBusy(false);
    }
  };
  /** Who answers the conversation, or its end: an operation (FND-12). */
  const takeStep = (step: "take_over" | "return_to_agent" | "close") =>
    requestOperation(
      organisationId,
      `whatsapp_case.${step}`,
      { caseId: conversation.caseId },
      crypto.randomUUID(),
    );
  const step = async (
    name: "take_over" | "return_to_agent" | "close",
  ): Promise<void> => {
    setBusy(true);
    setProblem(null);
    try {
      await takeStep(name);
      setEditing(false);
      setReply("");
      await props.onChanged();
    } catch (error) {
      setProblem(problemText(error));
    } finally {
      await read();
      setBusy(false);
    }
  };
  const casePath = whatsappCasePath(organisationId, conversation.caseId);
  const replyPath =
    proposalId === null ? null : whatsappReplyPath(organisationId, proposalId);

  const sendPersonReply = async (): Promise<void> => {
    const body = reply.trim();
    if (body === "") return;
    setBusy(true);
    setProblem(null);
    try {
      // The composer is one person action: it takes the Case, then sends.
      if (load.kind === "ready" && load.view.ownershipKind !== "human_owned")
        await takeStep("take_over");
      const answer = await controlMutation(`${casePath}/human-reply`, "POST", {
        body,
        confirmed: true,
      });
      await props.onChanged();
      if (wasSent(answer)) {
        setReply("");
        props.onSent(conversation.caseId);
      } else {
        setProblem(notSentText(answer));
        await read();
      }
    } catch (error) {
      setProblem(problemText(error));
      await read();
    } finally {
      setBusy(false);
    }
  };

  const view = load.kind === "ready" ? load.view : null;
  const preview = load.kind === "ready" ? load.preview : null;
  const windowOpen = conversation.serviceWindowExpiresAt > Date.now();
  const humanOwned =
    (view?.ownershipKind ?? conversation.ownership) === "human_owned";
  const showComposer =
    props.canManage &&
    view !== null &&
    windowOpen &&
    (preview === null || preview.kind !== "current") &&
    (humanOwned ||
      conversation.state === "no_reply_yet" ||
      conversation.state === "handoff_requested");
  // An answered chat has nothing to write or decide, so it has no box.
  const hasReplyBox =
    showComposer ||
    preview?.kind === "current" ||
    preview?.kind === "send_indeterminate" ||
    !windowOpen ||
    problem !== null;

  return (
    <section className="mail-case" aria-label={words.conversation}>
      <div className="mail-case-bar">
        <div className="mail-case-heading">
          <h2 id="mail-case-title" tabIndex={-1} ref={props.heading}>
            {conversation.customerWaId}
          </h2>
          <span className="mail-case-channel">WhatsApp</span>
        </div>
        <OverflowToolbar
          className="mail-case-tools"
          overflowLabel={words.moreConversationTools}
          items={[
            ...navigationItems(props.navigation),
            ...(props.canManage && !closed && view !== null
              ? [
                  {
                    key: "options",
                    label: words.conversationOptions,
                    node: (overflow: readonly ToolbarMenuEntry[]) => (
                      <Menu.Root>
                        <Menu.Trigger asChild>
                          <button
                            type="button"
                            className="mail-icon-button"
                            aria-label={words.conversationOptions}
                          >
                            <MoreHorizontal size={18} aria-hidden="true" />
                          </button>
                        </Menu.Trigger>
                        <Menu.Portal>
                          <ActionMenuContent
                            className="mail-case-menu"
                            aria-label={words.conversationOptions}
                            align="end"
                          >
                            {renderOverflowEntries(overflow)}
                            {humanOwned ? (
                              <Menu.Item
                                className="action-menu-item"
                                disabled={busy}
                                onSelect={() => void step("return_to_agent")}
                              >
                                <span
                                  className="action-menu-icon"
                                  aria-hidden="true"
                                >
                                  <Bot size={16} />
                                </span>
                                <span className="action-menu-copy">
                                  <span>{text.returnToAgent}</span>
                                  <small>{text.returnDetail}</small>
                                </span>
                              </Menu.Item>
                            ) : (
                              <Menu.Item
                                className="action-menu-item"
                                disabled={busy}
                                onSelect={() => void step("take_over")}
                              >
                                <span
                                  className="action-menu-icon"
                                  aria-hidden="true"
                                >
                                  <UserRound size={16} />
                                </span>
                                <span className="action-menu-copy">
                                  <span>{text.takeOver}</span>
                                  <small>{text.takeOverDetail}</small>
                                </span>
                              </Menu.Item>
                            )}
                            <Menu.Item
                              className="action-menu-item"
                              disabled={busy}
                              onSelect={() => void step("close")}
                            >
                              <span
                                className="action-menu-icon"
                                aria-hidden="true"
                              >
                                <Archive size={16} />
                              </span>
                              <span className="action-menu-copy">
                                <span>{text.closeCase}</span>
                                <small>{text.closeCaseDetail}</small>
                              </span>
                            </Menu.Item>
                          </ActionMenuContent>
                        </Menu.Portal>
                      </Menu.Root>
                    ),
                  },
                ]
              : []),
            closeItem(props.navigation),
          ]}
        />
      </div>
      <div className="mail-case-body">
        <div className="mail-conversation">
          <div className="mail-conversation-scroll">
            {closed ? (
              <p className="mail-conversation-notice">{text.closedNotice}</p>
            ) : null}
            {!closed && load.kind === "loading" ? (
              <p role="status">{words.loadingConversation}</p>
            ) : null}
            {load.kind === "failed" ? <p role="alert">{load.message}</p> : null}
            {view?.messages.map((message) => (
              <article
                key={message.providerMessageId}
                className="mail-inbox-message"
                data-own={message.direction === "outbound" ? "true" : undefined}
              >
                <header className="mail-message-head">
                  <h3>
                    {message.direction === "inbound"
                      ? text.customer
                      : text.business}
                  </h3>
                  <time dateTime={new Date(message.occurredAt).toISOString()}>
                    {formatMailDate(message.occurredAt)}
                  </time>
                </header>
                <div className="mail-inbox-body">{message.text}</div>
              </article>
            ))}
            {view === null || view.handoffReason === null ? null : (
              <p className="mail-conversation-notice">
                {text.handoff(view.handoffReason)}
              </p>
            )}
            {closed ? null : (
              <p className="mail-inbox-note">{text.retention}</p>
            )}
          </div>
          {closed || view === null || !hasReplyBox ? null : (
            <div className="mail-composer">
              {preview?.kind === "current" ? (
                <section
                  className="mail-draft"
                  aria-labelledby="whatsapp-draft-title"
                >
                  <h3 id="whatsapp-draft-title" className="mail-draft-title">
                    {words.suggestedReply}
                  </h3>
                  <p className="mail-draft-to">
                    {text.to(preview.proposal.customerWaId)}{" "}
                    {windowText(text, conversation.serviceWindowExpiresAt)}
                  </p>
                  {editing ? (
                    <textarea
                      aria-label={words.replyMessage}
                      rows={5}
                      value={edit}
                      onChange={(event) => setEdit(event.target.value)}
                    />
                  ) : (
                    <div className="mail-draft-body">
                      {preview.proposal.body}
                    </div>
                  )}
                  <p className="mail-inbox-note">{words.waitsForApproval}</p>
                </section>
              ) : null}
              {preview?.kind === "send_indeterminate" ? (
                <section className="mail-draft" data-draft="unconfirmed">
                  <h3 className="mail-draft-chip">{words.sendNotConfirmed}</h3>
                  <p>{text.metaNotConfirmed}</p>
                  {props.canManage && replyPath !== null ? (
                    <>
                      <label>
                        {text.messageId}
                        <input
                          value={messageId}
                          onChange={(event) => setMessageId(event.target.value)}
                        />
                      </label>
                      <div className="mail-draft-actions">
                        <button
                          type="button"
                          disabled={busy || messageId.trim() === ""}
                          onClick={() =>
                            void run(
                              `${replyPath}/resolve`,
                              {
                                resolution: {
                                  kind: "delivered",
                                  whatsappMessageId: messageId.trim(),
                                },
                              },
                              false,
                            )
                          }
                        >
                          {text.delivered}
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            void run(
                              `${replyPath}/resolve`,
                              { resolution: { kind: "not_delivered" } },
                              false,
                            )
                          }
                        >
                          {text.notDelivered}
                        </button>
                      </div>
                    </>
                  ) : null}
                </section>
              ) : null}
              {showComposer ? (
                <label className="mail-person-reply">
                  {words.yourReply}
                  <textarea
                    rows={4}
                    value={reply}
                    onChange={(event) => setReply(event.target.value)}
                    placeholder={words.writeYourReply}
                  />
                  <span className="mail-draft-to">
                    {windowText(text, conversation.serviceWindowExpiresAt)}
                  </span>
                </label>
              ) : null}
              {!windowOpen && view !== null ? (
                <p className="mail-inbox-note">{text.windowEndedNote}</p>
              ) : null}
              <div className="mail-draft-bar">
                {problem === null ? null : <p role="alert">{problem}</p>}
                {props.canManage &&
                preview?.kind === "current" &&
                replyPath !== null ? (
                  <div
                    className="mail-draft-actions"
                    role="group"
                    aria-label={words.draftReplyActions}
                  >
                    {editing ? (
                      <>
                        <button
                          type="button"
                          className="connection-primary-action"
                          disabled={busy || edit.trim() === ""}
                          onClick={() =>
                            void run(`${replyPath}/edit`, { body: edit }, false)
                          }
                        >
                          {words.saveDraft}
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => setEditing(false)}
                        >
                          {words.close}
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          className="connection-primary-action"
                          disabled={busy || !windowOpen}
                          onClick={() =>
                            void run(
                              `${replyPath}/approve`,
                              {
                                version: preview.proposal.version,
                                bodyDigest: preview.proposal.bodyDigest,
                              },
                              true,
                            )
                          }
                        >
                          {decision.sendLabel}
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => {
                            setEdit(preview.proposal.body);
                            setEditing(true);
                          }}
                        >
                          {words.edit}
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            void run(`${replyPath}/reject`, {}, false)
                          }
                        >
                          {decision.discardLabel}
                        </button>
                      </>
                    )}
                  </div>
                ) : null}
                {showComposer ? (
                  <div className="mail-draft-actions">
                    <button
                      type="button"
                      className="connection-primary-action"
                      disabled={busy || reply.trim() === ""}
                      onClick={() => void sendPersonReply()}
                    >
                      {words.send}
                    </button>
                  </div>
                ) : null}
              </div>
            </div>
          )}
        </div>
      </div>
      {permission === null ? null : (
        <PermissionRequiredPrompt
          organisationId={organisationId}
          permission={permission}
          action={words.whatsappAccess.readConversation}
          grantScope={words.whatsappAccess.numberOnly}
          language={language}
          onAllowed={() => {
            setPermission(null);
            setLoad({ kind: "loading" });
            void read();
            void props.onChanged();
          }}
          onClose={() => setPermission(null)}
        />
      )}
    </section>
  );
}

function sendResult(answer: unknown): Record<string, unknown> | null {
  return isRecord(answer) && isRecord(answer.result) ? answer.result : null;
}

function resultKind(answer: unknown): string | null {
  const result = sendResult(answer);
  return typeof result?.kind === "string" ? result.kind : null;
}

function wasSent(answer: unknown): boolean {
  return resultKind(answer) === "sent";
}

/**
 * The send ladder can answer without a send. The person must know why, and
 * only a send that can still work asks them to try again.
 */
function notSentText(answer: unknown): string {
  const text = WHATSAPP_TEXT[portalLanguage()].notSent;
  const kind = resultKind(answer);
  switch (kind) {
    case "send_indeterminate":
    case "stale_approval":
    case "expired":
    case "service_window_closed":
    case "proposal_missing":
    case "rejected":
      return text[kind];
    case "refused":
      return refusedText(sendResult(answer)?.reason);
    default:
      return text.other;
  }
}

/** Why Pantry refused a send before it reached WhatsApp. */
function refusedText(reason: unknown): string {
  const text = WHATSAPP_TEXT[portalLanguage()].refused;
  switch (reason) {
    case "ownership_conflict":
      return text.ownership_conflict;
    case "case_missing":
    case "case_closed":
      return text.case_closed;
    case "authority_moved":
      return text.authority_moved;
    default:
      return text.other;
  }
}

function windowText(text: WhatsAppText, expiresAt: number): string {
  return expiresAt <= Date.now()
    ? text.windowEnded
    : text.windowOpen(formatFutureRelativeTime(expiresAt));
}

function problemText(error: unknown): string {
  const text = WHATSAPP_TEXT[portalLanguage()];
  // An operation that refused says why, in the language of the page.
  const refusal = operationRefusalWords(error);
  if (refusal !== null) return refusal[portalLanguage()];
  if (error instanceof ControlApiError) {
    if (isCaseNotOwned(error.details)) return text.notOwned;
    return error.message;
  }
  return error instanceof Error ? error.message : text.actionFailed;
}

function isCaseNotOwned(details: unknown): boolean {
  return (
    typeof details === "object" &&
    details !== null &&
    "error" in details &&
    details.error === "whatsapp_case_not_owned"
  );
}
