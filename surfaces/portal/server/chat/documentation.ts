import { CHAT_TEXTS } from "@kiji-kinetics/control-api/texts/chat";
import {
  readMessageLink,
  type MessageLinkEgress,
} from "@kiji-kinetics/agent/messages/link-reader";
import type { ConversationDocument } from "@kiji-kinetics/conversation/chat/conversation";
import type { Result } from "@kiji-kinetics/kernel/result";

// A sentence of the chat that has its Japanese in `CHAT_TEXTS` (Plan 101).
const chatText = CHAT_TEXTS.text;

/**
 * Why the chat could not read a documentation page. The model reads it, and
 * the chat shows it as a note.
 */
type DocumentationReadError = Readonly<{ code: string; reason: string }>;

/**
 * Reads the documentation pages that a person linked in the chat, through
 * the link fetch container. Each page must give text.
 */
export async function readChatDocumentation(
  urls: readonly string[],
  egress: MessageLinkEgress,
): Promise<Result<readonly ConversationDocument[], DocumentationReadError>> {
  const documents: ConversationDocument[] = [];
  for (const url of urls) {
    const result = await readMessageLink({ url, egress, maxTextChars: 65_536 });
    if (!result.ok)
      return unavailable(
        chatText(
          "Could not read documentation: {code}. Try a direct reference URL.",
          { code: result.error.code },
        ),
      );
    if (
      result.value.content.kind !== "text" ||
      result.value.content.text.length === 0
    )
      return unavailable(
        chatText("Use a public HTML, Markdown, or JSON page."),
      );
    documents.push({
      url,
      sha256: result.value.receipt.contentDigest,
      text: result.value.content.text,
      truncated: result.value.content.truncated,
    });
  }
  return { ok: true, value: documents };
}

function unavailable(reason: string): Result<never, DocumentationReadError> {
  return {
    ok: false,
    error: { code: "chat_documentation_unavailable", reason },
  };
}
