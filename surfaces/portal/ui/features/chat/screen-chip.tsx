import React from "react";
import { Plus, X } from "lucide-react";
import type { Chat } from "@kiji-kinetics/control-api/portal/chat";
import { sharedChatMayCarry } from "@kiji-kinetics/control-api";
import { defineMessages } from "@kiji-kinetics/std/language";
import { useLanguage } from "@kiji-kinetics/ui/language";
import { workspacePageText } from "@kiji-kinetics/ui/page-names";
import {
  surfaceOnScreenView,
  useSurfaceOnScreenView,
  type SurfaceOnScreenView,
} from "@kiji-kinetics/ui/features/surface-observation";
import {
  currentSuggestion,
  holdForScreenQuestion,
  moveSuggestionToNewChat,
  useScreenRelevanceCheck,
  useScreenSuggestion,
} from "./screen-relevance";
import "./screen-chip.css";

const SCREEN_CHIP_MESSAGES = defineMessages({
  en: {
    notSent: (name: string) =>
      `${name} is not sent: other people read this shared chat.`,
    looksRelated: "Looks related to your message",
    question: (name: string) =>
      `Your message looks related to ${name}, which is not attached.`,
    sendWithPage: "Send with this page",
    sendWithout: "Send without",
    newChatFromPage: "New chat from this page",
    attached: (name: string) => `${name} goes with your message. Remove it.`,
    attach: (name: string) => `Send ${name} with your message.`,
  },
  ja: {
    notSent: (name) =>
      `${name}は送信しません。この共有チャットはほかの人も読みます。`,
    looksRelated: "メッセージに関係がありそうです",
    question: (name) =>
      `メッセージは${name}に関係がありそうですが、${name}は添付されていません。`,
    sendWithPage: "このページと一緒に送信",
    sendWithout: "ページなしで送信",
    newChatFromPage: "このページで新しいチャット",
    attached: (name) =>
      `${name}をメッセージと一緒に送ります。外すには押してください。`,
    attach: (name) => `${name}をメッセージと一緒に送ります。`,
  },
});

/**
 * The composer chip for the page on screen (Plan 87). Each message carries
 * the page, so the agent knows what the person looks at. One click takes the
 * page off that message, and the next message carries it again. A shared chat
 * carries only a page of the shared list. The first message of a new chat
 * also sets the chat's origin.
 */
type ChipChat = Readonly<{
  conversationId: string | null;
  required: boolean;
  started: boolean;
  shared: boolean;
}>;

type ChipChoice = Readonly<{
  conversationId: string | null;
  surfaceSessionId: string;
  attach: boolean;
}>;

let openChat: ChipChat | null = null;
let choice: ChipChoice | null = null;
const listeners = new Set<() => void>();

function chipChat(chat: Chat | null, required: boolean): ChipChat {
  return {
    required,
    conversationId: chat?.id ?? null,
    started: chat?.messages.some(isUserMessage) ?? false,
    shared: chat?.sharing?.visibility === "shared",
  };
}

function isUserMessage(message: Chat["messages"][number]): boolean {
  return message.kind === "user";
}

// A shared chat has other readers, so only a page on the shared list goes.
function blockedInSharedChat(
  chat: ChipChat,
  screen: SurfaceOnScreenView,
): boolean {
  return chat.shared && !sharedChatMayCarry(screen.page);
}

function attaches(chat: ChipChat | null, screen: SurfaceOnScreenView): boolean {
  if (chat === null || blockedInSharedChat(chat, screen)) return false;
  if (chat.required) return true;
  if (
    choice !== null &&
    choice.conversationId === chat.conversationId &&
    choice.surfaceSessionId === screen.surfaceSessionId
  )
    return choice.attach;
  return true;
}

type ScreenChipDecision = Readonly<{
  screen: SurfaceOnScreenView | null;
  attached: boolean;
}>;

/**
 * Whether the message that the person sends now carries the page on screen.
 * A send ends the person's choice, so the next message starts from the rule.
 */
export function takeScreenChipDecision(): ScreenChipDecision {
  const screen = surfaceOnScreenView();
  const attached = screen !== null && attaches(openChat, screen);
  choice = null;
  publish();
  return { screen, attached };
}

/** What the chip shows for a chat now, for another part of the composer. */
export function useScreenChipDecision(chat: Chat | null): ScreenChipDecision {
  const screen = useSurfaceOnScreenView();
  React.useSyncExternalStore(subscribe, readChoice);
  return {
    screen,
    attached:
      screen !== null &&
      attaches(chipChat(chat, openChat?.required === true), screen),
  };
}

/**
 * Called on send. When Jev asked about this draft and the chip is off, the
 * composer shows the question once and holds the send (Plan 87 section 3A).
 */
export function holdSendForScreenQuestion(text: string): boolean {
  const screen = surfaceOnScreenView();
  if (openChat === null || screen === null || attaches(openChat, screen))
    return false;
  return holdForScreenQuestion(
    openChat.conversationId,
    screen.surfaceSessionId,
    text,
  );
}

function choose(chat: ChipChat, screen: SurfaceOnScreenView, attach: boolean) {
  choice = {
    conversationId: chat.conversationId,
    surfaceSessionId: screen.surfaceSessionId,
    attach,
  };
  publish();
}

function publish(): void {
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return unsubscribe.bind(null, listener);
}

function unsubscribe(listener: () => void): void {
  listeners.delete(listener);
}

function readChoice(): ChipChoice | null {
  return choice;
}

function followChat(chat: ChipChat): () => void {
  openChat = chat;
  return leaveChat.bind(null, chat);
}

function leaveChat(chat: ChipChat): void {
  if (openChat === chat) openChat = null;
}

export function ScreenChip({
  chat,
  required,
  organisationId,
  draft,
  onNewChat,
}: {
  readonly chat: Chat | null;
  readonly required: boolean;
  readonly organisationId: string;
  readonly draft: string;
  readonly onNewChat: (draft: string) => void;
}): React.ReactNode {
  const screen = useSurfaceOnScreenView();
  const language = useLanguage();
  const text = SCREEN_CHIP_MESSAGES[language];
  React.useSyncExternalStore(subscribe, readChoice);
  useScreenSuggestion();
  const current = chipChat(chat, required);
  React.useEffect(followChat.bind(null, current), [
    current.conversationId,
    current.required,
    current.started,
    current.shared,
  ]);
  const attached = screen !== null && attaches(current, screen);
  const blocked = screen !== null && blockedInSharedChat(current, screen);
  // Jev checks only a draft whose page the person took off (section 3A).
  useScreenRelevanceCheck({
    organisationId,
    conversationId: current.conversationId,
    surfaceSessionId: screen?.surfaceSessionId ?? null,
    draft,
    eligible: screen !== null && current.started && !attached && !blocked,
  });
  if (screen === null) return null;
  const title = workspacePageText(screen.page, language).title;
  const name =
    screen.record === null ? title : `${title} › ${screen.record.label}`;
  if (required)
    return (
      <span className="chat-screen-chip" data-attached="true">
        {name}
      </span>
    );
  if (blocked)
    return (
      <span className="chat-screen-chip" data-attached="blocked">
        {text.notSent(name)}
      </span>
    );
  const suggestion = attached
    ? null
    : // Only for the draft that Jev checked: a sent or changed draft drops the tag.
      currentSuggestion(current.conversationId, screen.surfaceSessionId, draft);
  const chip = (
    <button
      type="button"
      className="chat-screen-chip"
      data-attached={attached}
      aria-pressed={attached}
      aria-label={attached ? text.attached(name) : text.attach(name)}
      title={attached ? text.attached(name) : text.attach(name)}
      onClick={choose.bind(null, current, screen, !attached)}
    >
      {attached ? null : <Plus size={13} aria-hidden="true" />}
      <span>{name}</span>
      {attached ? <X size={13} aria-hidden="true" /> : null}
    </button>
  );
  if (suggestion === null || suggestion.view.kind === "quiet") return chip;
  if (!suggestion.asked || suggestion.draft !== draft.trim())
    return (
      <span className="chat-screen-suggestion">
        {chip}
        <span className="chat-screen-tag">{text.looksRelated}</span>
      </span>
    );
  return (
    <span className="chat-screen-suggestion">
      {chip}
      <span className="chat-screen-question" role="alert">
        <span>{text.question(name)}</span>
        <span className="chat-screen-question-actions">
          <button
            type="button"
            onClick={sendWithPage.bind(null, current, screen)}
          >
            {text.sendWithPage}
          </button>
          <button type="button" onClick={submitComposer}>
            {text.sendWithout}
          </button>
          {suggestion.view.offerNewChat ? (
            <button
              type="button"
              onClick={newChatFromPage.bind(null, onNewChat, draft)}
            >
              {text.newChatFromPage}
            </button>
          ) : null}
        </span>
      </span>
    </span>
  );
}

function sendWithPage(
  chat: ChipChat,
  screen: SurfaceOnScreenView,
  event: React.MouseEvent<HTMLButtonElement>,
): void {
  choose(chat, screen, true);
  event.currentTarget.form?.requestSubmit();
}

// The question showed once for this draft, so a send goes without the page.
function submitComposer(event: React.MouseEvent<HTMLButtonElement>): void {
  event.currentTarget.form?.requestSubmit();
}

function newChatFromPage(onNewChat: (draft: string) => void, draft: string) {
  moveSuggestionToNewChat();
  onNewChat(draft);
}
