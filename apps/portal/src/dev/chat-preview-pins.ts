import type {
  ChatConversationSummary,
  ChatPageData,
} from "@kiji-kinetics/control-api/portal/chat";

const pins = new Map<string, boolean>();

export function setPreviewPin(chatId: string, pinned: boolean): void {
  pins.set(chatId, pinned);
}

export function withPreviewPins<
  T extends Pick<ChatPageData, "conversations" | "pinnedConversations">,
>(data: T): T {
  if (pins.size === 0) return data;
  const conversations = data.conversations.map(pinned);
  return {
    ...data,
    conversations,
    pinnedConversations: conversations.filter(isPinned),
  };
}

function pinned(summary: ChatConversationSummary): ChatConversationSummary {
  const pin = pins.get(summary.id);
  if (pin === undefined) return summary;
  return {
    ...summary,
    pinnedAt: pin ? (summary.pinnedAt ?? Date.now()) : null,
  };
}

function isPinned(summary: ChatConversationSummary): boolean {
  return summary.pinnedAt !== null;
}
