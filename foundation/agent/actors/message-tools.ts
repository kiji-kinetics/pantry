import type {
  StoredMessageAttachment,
  UserMessage,
} from "@kiji-kinetics/contracts";

import { attachmentManifestLine } from "@kiji-kinetics/contracts/message";
import type { Result } from "@kiji-kinetics/kernel/result";
import {
  readMessageLink,
  type MessageLinkEgress,
  type MessageLinkReceipt,
} from "../messages/link-reader";
import type { EmbeddedHarnessUserInput } from "./embedded-harness";
import { assertNever } from "@kiji-kinetics/std";

type AttachmentInspectionToolInput = {
  readonly attachments: readonly StoredMessageAttachment[];
  readonly readPreparation: (
    attachment: StoredMessageAttachment,
  ) => Promise<
    Result<readonly EmbeddedHarnessUserInput[], { readonly code: string }>
  >;
  readonly recordObservation?: (observed: {
    readonly attachment: StoredMessageAttachment;
  }) => Promise<void>;
};

export function createAttachmentInspectionTool(
  input: AttachmentInspectionToolInput,
) {
  return inspectAttachment.bind(null, input);
}

async function inspectAttachment(
  input: AttachmentInspectionToolInput,
  request: { readonly attachmentId: string },
): Promise<Readonly<Record<string, unknown>>> {
  const attachment = input.attachments.find(
    byAttachmentId.bind(null, request.attachmentId),
  );

  if (attachment === undefined) {
    return {
      outcome: "attachment_not_in_message",
      attachmentId: request.attachmentId,
      available: input.attachments.map(identifyAttachment),
    };
  }

  const prepared = await input.readPreparation(attachment);

  if (!prepared.ok) {
    return {
      outcome: "unavailable",
      reason: prepared.error.code,
      attachmentId: request.attachmentId,
      manifest: attachmentManifestLine(attachment),
    };
  }

  if (input.recordObservation !== undefined) {
    await input.recordObservation({ attachment });
  }

  return {
    outcome: "inspected",
    result: toolVisiblePreparation(prepared.value),
  };
}

function byAttachmentId(
  attachmentId: string,
  candidate: StoredMessageAttachment,
): boolean {
  return String(candidate.id) === attachmentId;
}

function identifyAttachment(candidate: StoredMessageAttachment): string {
  return String(candidate.id);
}

function toolVisiblePreparation(
  parts: readonly EmbeddedHarnessUserInput[],
): Readonly<Record<string, unknown>> {
  return {
    kind: "prepared_attachment",
    parts: parts.map(describePreparedPart),
  };
}

function describePreparedPart(
  part: EmbeddedHarnessUserInput,
): Readonly<Record<string, unknown>> {
  switch (part.kind) {
    case "text":
    case "project_context":
      return { kind: "text", text: part.text };
    case "image":
      return {
        kind: "image",
        attachmentId: String(part.attachment.id),
        mediaType: imageMediaType(part.dataUrl),
        detail: part.detail,
        includedInInitialNativeModelInput: true,
        note: "image already part of initial native model input",
      };
    case "record_image":
      return {
        kind: "image",
        label: part.label,
        mediaType: imageMediaType(part.dataUrl),
        includedInInitialNativeModelInput: true,
      };
    case "attachment_manifest":
      return {
        kind: part.kind,
        attachmentId: String(part.attachment.id),
        manifest: part.manifest,
      };
    case "attachment_text":
      return {
        kind: part.kind,
        attachmentId: String(part.attachment.id),
        manifest: part.manifest,
        text: part.text,
        truncated: part.truncated,
      };
    case "attachment_media":
      return {
        kind: part.kind,
        attachmentId: String(part.attachment.id),
        manifest: part.manifest,
        summary: part.summary,
      };
    default:
      return assertNever(part);
  }
}

function imageMediaType(dataUrl: string): string {
  const separator = dataUrl.indexOf(";");
  return separator > "data:".length
    ? dataUrl.slice("data:".length, separator)
    : "image/unknown";
}

export function createMessageLinkTool(input: {
  readonly links: readonly string[];
  readonly egress?: MessageLinkEgress;
  readonly recordObservation: (observed: {
    readonly receipt: MessageLinkReceipt;
  }) => Promise<void>;
}) {
  return async function read(request: {
    readonly url: string;
  }): Promise<Readonly<Record<string, unknown>>> {
    if (!input.links.includes(request.url)) {
      return {
        outcome: "link_not_in_message",
        available: input.links,
      };
    }

    const result = await readMessageLink({
      url: request.url,
      egress: input.egress,
    });

    if (!result.ok) return { outcome: "refused", reason: result.error };
    if (result.value.content.kind === "text") {
      await input.recordObservation({ receipt: result.value.receipt });
    }
    return {
      outcome: "read",
      content: result.value.content,
      receipt: result.value.receipt,
    };
  };
}

export function userMessageLinks(message: UserMessage): readonly string[] {
  const links: string[] = [];

  for (const part of [message.firstPart, ...message.remainingParts]) {
    if (part.kind === "link") {
      links.push(String(part.link.url));
    }
  }

  return links;
}
