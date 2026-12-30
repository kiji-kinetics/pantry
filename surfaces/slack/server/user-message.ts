import type {
  UserMessage,
  UserMessagePart,
  StoredMessageAttachment,
} from "@kiji-kinetics/contracts";

import {
  deriveUserMessageViews,
  type DerivedUserMessage,
  type MessageContractRejection,
} from "@kiji-kinetics/agent/messages/message-contract";
import type { Result } from "@kiji-kinetics/kernel/result";
import type { SlackAuthoredPart, SlackMessageEvent } from "./events";
import { assertNever } from "@kiji-kinetics/std";

export function buildSlackUserMessage(
  event: SlackMessageEvent,
  attachments: readonly StoredMessageAttachment[],
): Result<
  DerivedUserMessage,
  MessageContractRejection | { readonly code: "empty_message" }
> {
  const parts: UserMessagePart[] = [];

  for (const authored of event.authored) {
    parts.push(authoredPart(authored));
  }

  for (const candidate of event.files) {
    if (candidate.kind === "remote_link") {
      parts.push({
        kind: "link",
        link: {
          url: candidate.url as UserMessagePart extends { link: infer L }
            ? L extends { url: infer U }
              ? U
              : never
            : never,
          presentation: { kind: "label", label: candidate.label as never },
        },
      });
    }
  }

  for (const attachment of attachments) {
    parts.push({ kind: "attachment", attachment });
  }

  const first = parts[0];

  if (first === undefined) {
    return { ok: false, error: { code: "empty_message" } };
  }

  const message: UserMessage = {
    firstPart: first,
    remainingParts: parts.slice(1),
  };

  return deriveUserMessageViews(message);
}

function authoredPart(authored: SlackAuthoredPart): UserMessagePart {
  switch (authored.kind) {
    case "text":
      return { kind: "text", text: authored.text as never };
    case "link":
      return {
        kind: "link",
        link: {
          url: authored.url as never,
          presentation:
            authored.label === null
              ? { kind: "url" }
              : { kind: "label", label: authored.label as never },
        },
      };
    default:
      return assertNever(authored, "Unhandled Slack authored part");
  }
}
