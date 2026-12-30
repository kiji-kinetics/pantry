import type {
  MessageAttachmentPreparationReceipt,
  MessageAttachmentPreparationState,
  StoredMessageAttachment,
  UserMessage,
  UserMessageViews,
} from "@kiji-kinetics/contracts";
import {
  buildStoredMessageAttachment as contractBuildStoredMessageAttachment,
  deriveUserMessageViews as contractDeriveUserMessageViews,
  parseStoredMessageAttachment as contractParseStoredMessageAttachment,
} from "@kiji-kinetics/contracts/message";
import { parseMessageAttachmentPreparationState as contractParsePreparationState } from "@kiji-kinetics/contracts/attachment-preparation";
import type { Result } from "@kiji-kinetics/kernel/result";

type StoredMessageAttachmentCandidate = {
  readonly attachmentId: string;
  readonly displayName: string;
  readonly declaredMediaType: string | null;
  readonly byteLength: number;
  readonly sha256: string;
  readonly objectKey: string;
  readonly header: readonly number[];
  readonly storedAt: number;
  readonly source:
    | {
        readonly kind: "portal";
        readonly userId: string;
        readonly conversationId: string;
        readonly uploadId: string;
      }
    | {
        readonly kind: "slack";
        readonly integrationAccountId: string;
        readonly workspaceId: string;
        readonly channelId: string;
        readonly messageTs: string;
        readonly fileId: string;
        readonly revision: string;
      };
};

export type MessageContractRejection = {
  readonly code: "message_contract_rejected";
  readonly reason: string;
  readonly field: string;
};

const TEXT_ENCODER = new TextEncoder();
const TEXT_DECODER = new TextDecoder();

export function buildStoredMessageAttachment(
  candidate: StoredMessageAttachmentCandidate,
): Result<StoredMessageAttachment, MessageContractRejection> {
  let encoded: Uint8Array;

  try {
    encoded = TEXT_ENCODER.encode(JSON.stringify(candidate));
  } catch {
    return {
      ok: false,
      error: {
        code: "message_contract_rejected",
        reason: "invalid_request",
        field: "candidate",
      },
    };
  }

  return decideMessage(encoded, contractBuildStoredMessageAttachment);
}

type MessageParser = (
  input: unknown,
) => Readonly<
  | { ok: true; value: unknown }
  | { ok: false; error: Readonly<{ code: string; reason: string }> }
>;

function decideMessage<TValue>(
  encoded: Uint8Array,
  parse: MessageParser,
): Result<TValue, MessageContractRejection> {
  const parsed = parse(decodeJson(encoded));
  return parsed.ok
    ? { ok: true, value: parsed.value as TValue }
    : rejection(parsed.error.code, parsed.error.reason);
}

function decodeJson(raw: Uint8Array): unknown {
  try {
    return JSON.parse(TEXT_DECODER.decode(raw));
  } catch {
    return undefined;
  }
}

export function validateMessageAttachmentPreparationState(
  raw: unknown,
): Result<MessageAttachmentPreparationState, MessageContractRejection> {
  let encoded: Uint8Array;

  try {
    const serialized = JSON.stringify(raw);
    if (serialized === undefined) return rejection("invalid_request", "state");
    encoded = TEXT_ENCODER.encode(serialized);
  } catch {
    return rejection("invalid_request", "state");
  }

  return decideMessage<MessageAttachmentPreparationState>(
    encoded,
    contractParsePreparationState,
  );
}

export function validateMessageAttachmentPreparationReceipt(
  raw: unknown,
): Result<MessageAttachmentPreparationReceipt, MessageContractRejection> {
  const state = validateMessageAttachmentPreparationState({
    kind: "completed",
    receipt: raw,
  });

  if (!state.ok) return state;
  if (state.value.kind !== "completed")
    return rejection("response_invalid", "receipt");
  return { ok: true, value: state.value.receipt };
}

function rejection<TValue>(
  reason: string,
  field: string,
): Result<TValue, MessageContractRejection> {
  return {
    ok: false,
    error: { code: "message_contract_rejected", reason, field },
  };
}

export function validateStoredMessageAttachment(
  raw: unknown,
): Result<StoredMessageAttachment, MessageContractRejection> {
  let encoded: Uint8Array;

  try {
    encoded = TEXT_ENCODER.encode(JSON.stringify(raw));
  } catch {
    return rejection("invalid_request", "record");
  }

  return decideMessage(encoded, contractParseStoredMessageAttachment);
}

export type DerivedUserMessage = {
  readonly message: UserMessage;
  readonly views: UserMessageViews;
};

export function deriveUserMessageViews(
  message: unknown,
): Result<DerivedUserMessage, MessageContractRejection> {
  let encoded: Uint8Array;

  try {
    encoded = TEXT_ENCODER.encode(JSON.stringify(message));
  } catch {
    return {
      ok: false,
      error: {
        code: "message_contract_rejected",
        reason: "invalid_request",
        field: "message",
      },
    };
  }

  const decoded = decideMessage<DerivedUserMessage>(
    encoded,
    contractDeriveUserMessageViews,
  );

  return decoded.ok
    ? { ok: true, value: decoded.value as unknown as DerivedUserMessage }
    : decoded;
}
