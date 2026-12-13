import React from "react";
import { Pin } from "lucide-react";
import { toast } from "sonner";
import type { ConversationId } from "@kiji-kinetics/control-api";
import type {
  ChatConversationSummary,
  ChatHistoryRule,
  ChatPageData,
} from "@kiji-kinetics/control-api/portal/chat";
import { defineMessages } from "@kiji-kinetics/std/language";
import { errorMessage } from "@kiji-kinetics/std";
import { Button } from "@kiji-kinetics/ui/index";
import { portalLanguage, portalLocale } from "@kiji-kinetics/ui/language-state";
import { updateChatConversation } from "./api";
import "./chat-expiry.css";

/**
 * The expiry of an old chat in the Portal (Plan 112): its delete date, or
 * the date that the rule hides it (phase 5), the Keep action and the one
 * line that states the rule and counts the hidden chats. Keep restores the
 * chat and pins it for the person, so that no member's pin is needed again.
 */
const EXPIRY_MESSAGES = defineMessages({
  en: {
    deletedOn: (date: string) => `Deleted on ${date}`,
    hiddenOn: (date: string) => `Hidden on ${date}`,
    keep: "Keep",
    keepNamed: (title: string) => `Keep ${title}`,
    kept: (title: string) => `Kept “${title}”. It stays pinned.`,
    keepFailed: "Could not keep this chat.",
    rule: (listDays: number, oldDays: number) =>
      `A chat with no message for ${listDays} days moves here. It is deleted ${oldDays} days later, unless you keep it.`,
    hidingRule: (listDays: number, oldDays: number, hiddenDays: number) =>
      `A chat with no message for ${listDays} days moves here. It is hidden ${oldDays} days later, unless you keep it, and deleted ${hiddenDays} days after that.`,
    hiddenChats: (count: number) =>
      count === 1
        ? "1 older chat is hidden. A plan that keeps each chat shows it again."
        : `${count} older chats are hidden. A plan that keeps each chat shows them again.`,
  },
  ja: {
    deletedOn: (date) => `${date}に削除`,
    hiddenOn: (date) => `${date}に非表示`,
    keep: "残す",
    keepNamed: (title) => `${title}を残す`,
    kept: (title) => `「${title}」を残しました。ピン留めされます。`,
    keepFailed: "このチャットを残せませんでした。",
    rule: (listDays, oldDays) =>
      `${listDays}日間メッセージがないチャットはここに移ります。残さない場合、その${oldDays}日後に削除されます。`,
    hidingRule: (listDays, oldDays, hiddenDays) =>
      `${listDays}日間メッセージがないチャットはここに移ります。残さない場合、その${oldDays}日後に非表示になり、さらに${hiddenDays}日後に削除されます。`,
    hiddenChats: (count) =>
      `${count}件の古いチャットは非表示です。すべてのチャットを残すプランで再び表示されます。`,
  },
});

function expiryText(): (typeof EXPIRY_MESSAGES)["en"] {
  return EXPIRY_MESSAGES[portalLanguage()];
}

const DAY_MS = 24 * 60 * 60 * 1_000;

/**
 * "Deleted on 14 January", in the Portal's language. With a hidden period,
 * the chat leaves the view earlier: "Hidden on 14 January".
 */
export function chatEndDate(
  deleteAt: number,
  rule: ChatHistoryRule | null,
): string {
  const hiddenDays = rule?.hiddenDays;
  const text = expiryText();
  const date = (at: number) =>
    new Date(at).toLocaleDateString(portalLocale(), {
      month: "long",
      day: "numeric",
    });
  return hiddenDays === undefined
    ? text.deletedOn(date(deleteAt))
    : text.hiddenOn(date(deleteAt - hiddenDays * DAY_MS));
}

/**
 * The rule line at the top of the archived view, and the count of the
 * hidden chats; none with no rule and no hidden chat.
 */
export function ChatHistoryRuleLine(props: {
  readonly rule: ChatHistoryRule | null;
  readonly hidden: number;
}): React.ReactNode {
  const { rule } = props;
  const text = expiryText();
  return (
    <>
      {rule === null ? null : (
        <p className="chat-expiry-rule">
          {rule.hiddenDays === undefined
            ? text.rule(rule.listDays, rule.oldDays)
            : text.hidingRule(rule.listDays, rule.oldDays, rule.hiddenDays)}
        </p>
      )}
      {props.hidden === 0 ? null : (
        <p className="chat-expiry-rule">{text.hiddenChats(props.hidden)}</p>
      )}
    </>
  );
}

/** Keeps the chat: restores it and pins it for the person. */
export async function keepChat(
  organisationId: string,
  conversation: Pick<ChatConversationSummary, "id" | "title">,
): Promise<boolean> {
  try {
    await updateChatConversation(organisationId, conversation.id, "keep");
    toast.success(expiryText().kept(conversation.title));
    return true;
  } catch (error) {
    toast.error(errorMessage(error, expiryText().keepFailed));
    return false;
  }
}

/** The Keep button of an old chat's row. */
export function KeepChatButton(props: {
  readonly title: string;
  readonly disabled: boolean;
  readonly onKeep: () => void;
}): React.ReactNode {
  const text = expiryText();
  return (
    <button
      type="button"
      aria-label={text.keepNamed(props.title)}
      title={text.keep}
      disabled={props.disabled}
      onClick={props.onKeep}
    >
      <Pin size={16} aria-hidden="true" />
    </button>
  );
}

/** The delete date of the open chat, if it is old (Plan 112). */
export function openChatDeleteAt(
  data: Pick<ChatPageData, "oldConversations" | "archivedConversations">,
  id: ConversationId,
): number | null {
  const summary =
    data.oldConversations.find((chat) => chat.id === id) ??
    data.archivedConversations.find((chat) => chat.id === id);
  return summary?.deleteAt ?? null;
}

/** The line above the timeline of an open old chat, with Keep. */
export function ChatExpiryNotice(props: {
  readonly deleteAt: number;
  readonly rule: ChatHistoryRule | null;
  readonly busy: boolean;
  readonly onKeep: () => void;
}): React.ReactNode {
  return (
    <div className="chat-expiry-notice" role="note">
      <span>{chatEndDate(props.deleteAt, props.rule)}</span>
      <Button disabled={props.busy} onClick={props.onKeep}>
        {expiryText().keep}
      </Button>
    </div>
  );
}
