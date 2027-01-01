import React from "react";
import { Pin } from "lucide-react";
import { toast } from "sonner";
import type {
  ChatConversationSummary,
  ChatHistoryRule,
} from "@kiji-kinetics/control-api/portal/chat";
import { defineMessages } from "@kiji-kinetics/std/language";
import { Button } from "@kiji-kinetics/ui/index";
import { operationFailure } from "@kiji-kinetics/ui/operation-failure";
import { portalLanguage, portalLocale } from "@kiji-kinetics/ui/language-state";
import { setChatPinned } from "./chat-changes";
import "./chat-expiry.css";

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

export function chatDeleteDate(deleteAt: number): string {
  return expiryText().deletedOn(
    new Date(deleteAt).toLocaleDateString(portalLocale(), {
      month: "long",
      day: "numeric",
    }),
  );
}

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

export async function keepChat(
  organisationId: string,
  conversation: Pick<ChatConversationSummary, "id" | "title">,
): Promise<boolean> {
  try {
    await setChatPinned(organisationId, conversation.id, true);
    toast.success(expiryText().kept(conversation.title));
    return true;
  } catch (error) {
    toast.error(operationFailure(error, expiryText().keepFailed));
    return false;
  }
}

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
