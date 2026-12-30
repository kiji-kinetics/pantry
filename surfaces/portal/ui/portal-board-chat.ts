import { registerBoardChat } from "@kiji-kinetics/area-cafe-contract/ui/features/menu-boards/board-chat";

export function registerPortalBoardChat(): void {
  registerBoardChat({
    read: async (organisationId, conversationId) =>
      (await import("./features/chat/api")).readChat(
        organisationId,
        conversationId,
        "",
        "observe",
      ),
    send: async (organisationId, message) =>
      (await import("./features/chat/screen-send")).sendChat(organisationId, {
        kind: "message",
        ...message,
      }),
  });
}
