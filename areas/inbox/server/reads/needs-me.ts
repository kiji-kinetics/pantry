import { whatsappConversationTab } from "@kiji-kinetics/control-api";
import type { Env } from "@kiji-kinetics/kernel/env";
import { needsMe, type NeedsMePart } from "@kiji-kinetics/operations/needs-me";
import { readerOf } from "@kiji-kinetics/operations/needs-me-decisions";
import { readWhatsAppConversations } from "../whatsapp/conversations";

const WAITING_WORDS: Readonly<Record<string, string>> = {
  reply_waiting: "Review a WhatsApp reply",
  handoff_requested: "A WhatsApp customer asked for a person",
  no_reply_yet: "Answer a WhatsApp message",
  send_uncertain: "Check if a WhatsApp reply arrived",
};

/**
 * The parts of the Inbox in "what needs me" (FND-12). The email replies are a
 * decision, so they come from the one read of the decisions. An item names no
 * customer, no number and no text of a message.
 */
export const inboxNeedsMe: readonly NeedsMePart<Env>[] = [
  {
    id: "whatsapp_chat",
    role: "viewer",
    readers: "asker",
    run: async (context) => {
      const read = await readWhatsAppConversations(
        context.env,
        readerOf(context),
      );
      switch (read.kind) {
        case "none":
          return needsMe("inbox", true, []);
        case "failed":
          return { kind: "unavailable" };
        case "read":
          return needsMe(
            "inbox",
            true,
            read.conversations
              .filter(({ state }) => whatsappConversationTab(state) === "needs")
              .map(({ caseId, state, waitingSince }) => ({
                id: caseId,
                what: WAITING_WORDS[state] ?? "A WhatsApp chat waits",
                since: waitingSince,
              })),
            read.truncated,
          );
      }
    },
  },
];
