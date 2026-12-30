import type {
  CaseContent,
  StoredMessageAttachment,
  UserMessage,
} from "@kiji-kinetics/contracts";
import { deriveUserMessageViews } from "@kiji-kinetics/agent/messages/message-contract";
import { parseSourceProvenance } from "./case/source-provenance";
import type { Variant } from "@kiji-kinetics/type-utils";

export function parseMessageCaseContent(
  value: unknown,
): Variant<CaseContent, "user_message" | "record_message"> | null {
  if (
    typeof value !== "object" ||
    value === null ||
    !("kind" in value) ||
    !("message" in value)
  )
    return null;
  if (value.kind !== "user_message" && value.kind !== "record_message")
    return null;
  const derived = deriveUserMessageViews(value.message);
  if (!derived.ok) return null;
  if (value.kind === "user_message")
    return { kind: "user_message", message: derived.value.message };
  const provenance =
    "provenance" in value ? parseSourceProvenance(value.provenance) : null;
  return provenance === null
    ? null
    : { kind: "record_message", message: derived.value.message, provenance };
}

export function caseContentAttachments(
  content: CaseContent,
): readonly StoredMessageAttachment[] {
  return content.kind === "user_message" || content.kind === "record_message"
    ? userMessageAttachments(content.message)
    : [];
}

function userMessageAttachments(
  message: UserMessage,
): readonly StoredMessageAttachment[] {
  const attachments: StoredMessageAttachment[] = [];

  for (const part of [message.firstPart, ...message.remainingParts]) {
    if (part.kind === "attachment") {
      attachments.push(part.attachment);
    }
  }

  return attachments;
}

export function caseContentInstruction(
  content: CaseContent,
  fallback: string,
): string {
  if (content.kind === "text") {
    return content.text;
  }

  if (content.kind !== "user_message" && content.kind !== "record_message") {
    return fallback;
  }

  const rendered: string[] = [];

  for (const part of [
    content.message.firstPart,
    ...content.message.remainingParts,
  ]) {
    if (part.kind === "text") {
      rendered.push(part.text);
      continue;
    }

    if (part.kind === "link") {
      rendered.push(
        part.link.presentation.kind === "label"
          ? `[link] ${part.link.presentation.label} (${part.link.url})`
          : `[link] ${part.link.url}`,
      );
    }
  }

  return rendered.length === 0 ? fallback : rendered.join("\n");
}
