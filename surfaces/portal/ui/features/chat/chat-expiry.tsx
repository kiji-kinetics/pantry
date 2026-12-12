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
 * The expiry of an old chat in the Portal (Plan 112): its delete date, the
 * Keep action and the one line that states the rule. Keep restores the chat
 * and pins it for the person, so that no member's pin is needed again.
 */
const EXPIRY_MESSAGES = defineMessages({
  en: {
    deletedOn: (date: string) => `Deleted on ${date}`,
    keep: "Keep",
    keepNamed: (title: string) => `Keep ${title}`,
    kept: (title: string) => `Kept “${title}”. It stays pinned.`,
    keepFailed: "Could not keep this chat.",
    rule: (listDays: number, oldDays: number) =>
      `A chat with no message for ${listDays} days moves here. It is deleted ${oldDays} days later, unless you keep it.`,
  },
  ja: {
    deletedOn: (date) => `${date}に削除`,
    keep: "残す",
    keepNamed: (title) => `${title}を残す`,
    kept: (title) => `「${title}」を残しました。ピン留めされます。`,
    keepFailed: "このチャットを残せませんでした。",
    rule: (listDays, oldDays) =>
      `${listDays}日間メッセージがないチャットはここに移ります。残さない場合、その${oldDays}日後に削除されます。`,
  },
});

function expiryText(): (typeof EXPIRY_MESSAGES)["en"] {
  return EXPIRY_MESSAGES[portalLanguage()];
}

/** "Deleted on 14 January", in the Portal's language. */
export function chatDeleteDate(deleteAt: number): string {
  return expiryText().deletedOn(
    new Date(deleteAt).toLocaleDateString(portalLocale(), {
      month: "long",
      day: "numeric",
    }),
  );
}

/** The rule line at the top of the archived view; none with no rule. */
export function ChatHistoryRuleLine(props: {
  readonly rule: ChatHistoryRule | null;
}): React.ReactNode {
  if (props.rule === null) return null;
  return (
    <p className="chat-expiry-rule">
      {expiryText().rule(props.rule.listDays, props.rule.oldDays)}
    </p>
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
  readonly busy: boolean;
  readonly onKeep: () => void;
}): React.ReactNode {
  return (
    <div className="chat-expiry-notice" role="note">
      <span>{chatDeleteDate(props.deleteAt)}</span>
      <Button disabled={props.busy} onClick={props.onKeep}>
        {expiryText().keep}
      </Button>
    </div>
  );
}
