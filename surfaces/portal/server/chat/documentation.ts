import {
  readMessageLink,
  type MessageLinkEgress,
} from "@kiji-kinetics/agent/messages/link-reader";
import type { ConversationDocument } from "@kiji-kinetics/conversation/chat/conversation";
import type { Result } from "@kiji-kinetics/kernel/result";

/** Why the chat could not read a documentation page, as the model reads it. */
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
        `Could not read documentation: ${result.error.code}. Try a direct reference URL.`,
      );
    if (
      result.value.content.kind !== "text" ||
      result.value.content.text.length === 0
    )
      return unavailable("Use a public HTML, Markdown, or JSON page.");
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
