import type { ConversationId } from "@kiji-kinetics/control-api";
import type { ChatPageData } from "@kiji-kinetics/control-api/portal/chat";
import type { PageBrowserContext } from "@kiji-kinetics/contracts";
import { defineMessages, type Language } from "@kiji-kinetics/std/language";

type BoardChatMessage = Readonly<{
  conversationId: ConversationId;
  requestId: string;
  model: string;
  text: string;
  browserContext: PageBrowserContext;
}>;

export type BoardChat = Readonly<{
  read(
    organisationId: string,
    conversationId: ConversationId | null,
  ): Promise<ChatPageData>;
  send(organisationId: string, message: BoardChatMessage): Promise<unknown>;
}>;

let registered: BoardChat | null = null;

export function registerBoardChat(chat: BoardChat): void {
  registered = chat;
}

const MESSAGES = defineMessages({
  en: { unavailable: "The chat is not available on this page." },
  ja: { unavailable: "このページではチャットを使えません。" },
});

function unavailable(language: Language): BoardChat {
  const refuse = (): Promise<never> =>
    Promise.reject(new Error(MESSAGES[language].unavailable));
  return { read: refuse, send: refuse };
}

export function boardChat(language: Language): BoardChat {
  return registered ?? unavailable(language);
}
