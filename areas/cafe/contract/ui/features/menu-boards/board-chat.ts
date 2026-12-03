import type { ConversationId } from "@kiji-kinetics/control-api";
import type { ChatPageData } from "@kiji-kinetics/control-api/portal/chat";
import type { PageBrowserContext } from "@kiji-kinetics/contracts";
import { defineMessages, type Language } from "@kiji-kinetics/std/language";

/** A message that the prompt edit sends to the Portal chat. */
type BoardChatMessage = Readonly<{
  conversationId: ConversationId;
  requestId: string;
  model: string;
  text: string;
  browserContext: PageBrowserContext;
}>;

/**
 * The Portal chat that the prompt edit reads and sends to. The Portal shell
 * registers it, so the board imports no chat file of the shell.
 */
export type BoardChat = Readonly<{
  /** The chat page as an observer, with this chat open, or a new chat. */
  read(
    organisationId: string,
    conversationId: ConversationId | null,
  ): Promise<ChatPageData>;
  /** Sends the message with the page on the screen. */
  send(organisationId: string, message: BoardChatMessage): Promise<unknown>;
}>;

let registered: BoardChat | null = null;

/** The Portal shell gives the chat. */
export function registerBoardChat(chat: BoardChat): void {
  registered = chat;
}

const MESSAGES = defineMessages({
  en: { unavailable: "The chat is not available on this page." },
  ja: { unavailable: "このページではチャットを使えません。" },
});

/** A chat that refuses each call, where the shell registered none. */
function unavailable(language: Language): BoardChat {
  const refuse = (): Promise<never> =>
    Promise.reject(new Error(MESSAGES[language].unavailable));
  return { read: refuse, send: refuse };
}

/**
 * The chat that the shell registered. The caller passes `useLanguage()` for
 * the text of a refusal: a contract reads no Portal state itself.
 */
export function boardChat(language: Language): BoardChat {
  return registered ?? unavailable(language);
}
