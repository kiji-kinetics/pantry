import type {
  FrameSamplingOutcome,
  MediaMetadata,
  StoredMessageAttachment,
} from "@kiji-kinetics/contracts";

import { inspectMediaMetadata, sampleVideoFrames } from "./media-inspect";
import {
  extractOfficeDocumentText,
  supportsOfficeExtraction,
} from "./office-document-text";
import { extractPdfText } from "./pdf-document-text";
import type { Result } from "@kiji-kinetics/kernel/result";
import { readDerivedStills } from "./derived-stills";
import type { Variant } from "@kiji-kinetics/type-utils";
import { sha256Hex } from "@kiji-kinetics/std";
import { MESSAGE_ATTACHMENT_POLICY } from "@kiji-kinetics/control-api";
import { attachmentManifestLine } from "@kiji-kinetics/contracts/message";

const MEDIA_HEADER_BYTES = 64 * 1024;
const MAX_MEDIA_SOURCE_BYTES = MESSAGE_ATTACHMENT_POLICY.maxFileBytes;
export const MAX_SAMPLED_FRAMES = 12;

export const ATTACHMENT_TEXT_LIMITS = {
  maxSourceBytes: 1024 * 1024,
  maxNormalizedChars: 32_768,
} as const;

type AttachmentInspection =
  | {
      readonly kind: "media_metadata";
      readonly attachmentId: string;
      readonly metadata: MediaMetadata;
      readonly frames: FrameSamplingOutcome | null;
      readonly decodedStills: readonly DecodedVideoStill[] | null;
      readonly manifest: string;
    }
  | {
      readonly kind: "extracted_text";
      readonly attachmentId: string;
      readonly text: string;
      readonly truncated: boolean;
      readonly sha256: string;
    }
  | {
      readonly kind: "preparation_unavailable";
      readonly attachmentId: string;
      readonly mediaClass: string;
      readonly mediaType: string;
      readonly reason: "handler_not_available" | "source_too_large";
      readonly manifest: string;
    };

type AttachmentInspectionError =
  | { readonly code: "attachment_unavailable"; readonly attachmentId: string }
  | {
      readonly code: "attachment_integrity_failed";
      readonly attachmentId: string;
    }
  | {
      readonly code: "attachment_not_in_organisation";
      readonly attachmentId: string;
    };

const TEXTUAL_DOCUMENT_TYPES = new Set([
  "text/plain",
  "text/markdown",
  "text/csv",
  "text/tab-separated-values",
  "application/json",
  "application/xml",
  "text/xml",
]);

type OversizedDocumentReader = (
  attachment: StoredMessageAttachment,
  bytes: Uint8Array,
) => Promise<{ readonly text: string; readonly truncated: boolean } | null>;

export type DecodedVideoStill = {
  readonly timestampMs: number;
  readonly mediaType: string;
  readonly bytes: Uint8Array;
  readonly sha256: string;
};

type VideoFrameDecoder = (
  attachment: StoredMessageAttachment,
  bytes: Uint8Array,
) => Promise<readonly DecodedVideoStill[] | null>;

export const FRAME_SAMPLING_POLICY_REVISION = "plan37.frames.v1";

declare const verifiedAttachmentBytes: unique symbol;

export type VerifiedAttachmentBytes = Uint8Array & {
  readonly [verifiedAttachmentBytes]: true;
};

type AttachmentInspectionInput = Readonly<{
  readonly archive: R2Bucket;
  readonly organisationId: string;
  readonly attachment: StoredMessageAttachment;
  readonly verified?: VerifiedAttachmentBytes;
  readonly readOversizedDocument?: OversizedDocumentReader;
  readonly decodeVideoFrames?: VideoFrameDecoder;
}>;

export function inspectionMayUseExecutor(
  attachment: StoredMessageAttachment,
): boolean {
  return (
    attachment.descriptor.kind === "video" ||
    (executorReadsDocument(attachment) &&
      attachment.byteLength > ATTACHMENT_TEXT_LIMITS.maxSourceBytes)
  );
}

function executorReadsDocument(attachment: StoredMessageAttachment): boolean {
  return (
    attachment.descriptor.kind === "document" &&
    TEXTUAL_DOCUMENT_TYPES.has(String(attachment.descriptor.media.mediaType))
  );
}

const EXECUTOR_VIDEO_CODECS = new Set(["avc1", "avc3"]);

export async function inspectMessageAttachment(
  input: AttachmentInspectionInput,
): Promise<Result<AttachmentInspection, AttachmentInspectionError>> {
  const { attachment } = input;
  const attachmentId = String(attachment.id);

  if (
    !String(attachment.objectKey).startsWith(
      `attachments/${input.organisationId}/`,
    )
  ) {
    return {
      ok: false,
      error: { code: "attachment_not_in_organisation", attachmentId },
    };
  }

  const mediaClass = attachment.descriptor.kind;

  if (mediaClass === "audio" || mediaClass === "video") {
    return inspectMediaAttachment(input);
  }

  return inspectDocumentAttachment(input);
}

async function inspectMediaAttachment(
  input: AttachmentInspectionInput,
): Promise<Result<AttachmentInspection, AttachmentInspectionError>> {
  const { attachment } = input;

  if (attachment.byteLength > MAX_MEDIA_SOURCE_BYTES) {
    return preparationUnavailable(attachment, "source_too_large");
  }

  const verified = await verifiedObject(input);

  if (!verified.ok) {
    return verified;
  }

  let frames: FrameSamplingOutcome | null = null;

  if (attachment.descriptor.kind === "video") {
    frames = sampleVideoFrames(verified.value, MAX_SAMPLED_FRAMES);
  }

  let decodedStills: readonly DecodedVideoStill[] | null = null;

  if (frames !== null) {
    decodedStills = await decodeIfRequired({
      archive: input.archive,
      organisationId: input.organisationId,
      attachment,
      bytes: verified.value,
      sampled: frames,
      decode: input.decodeVideoFrames,
    });
  }

  return {
    ok: true,
    value: {
      kind: "media_metadata",
      attachmentId: String(attachment.id),
      metadata: inspectMediaMetadata(
        verified.value.slice(0, MEDIA_HEADER_BYTES),
      ),
      frames,
      decodedStills,
      manifest: attachmentManifestLine(attachment),
    },
  };
}

async function inspectDocumentAttachment(
  input: AttachmentInspectionInput,
): Promise<Result<AttachmentInspection, AttachmentInspectionError>> {
  const { attachment } = input;
  const attachmentId = String(attachment.id);
  const mediaType = String(attachment.descriptor.media.mediaType);

  if (!canExtractHere(attachment)) {
    return preparationUnavailable(attachment, "handler_not_available");
  }

  if (attachment.byteLength > ATTACHMENT_TEXT_LIMITS.maxSourceBytes) {
    const delegated =
      input.readOversizedDocument === undefined ||
      !executorReadsDocument(attachment)
        ? null
        : await readForExecutor(input, input.readOversizedDocument);

    if (delegated !== null) {
      return {
        ok: true,
        value: {
          kind: "extracted_text",
          attachmentId,
          text: delegated.text,
          truncated: delegated.truncated,
          sha256: String(attachment.sha256),
        },
      };
    }

    return preparationUnavailable(attachment, "source_too_large");
  }

  const verifiedDocument = await verifiedObject(input);

  if (!verifiedDocument.ok) {
    return verifiedDocument;
  }

  const extracted = await extractDocumentText(
    verifiedDocument.value,
    mediaType,
  );

  if (!extracted.ok) {
    return preparationUnavailable(attachment, "handler_not_available");
  }

  const normalized = extracted.value
    .replace(/\r\n?/gu, "\n")
    .replace(/[ \t]+\n/gu, "\n")
    .trim();
  const truncated =
    normalized.length > ATTACHMENT_TEXT_LIMITS.maxNormalizedChars;

  return {
    ok: true,
    value: {
      kind: "extracted_text",
      attachmentId,
      text: truncated
        ? normalized.slice(0, ATTACHMENT_TEXT_LIMITS.maxNormalizedChars)
        : normalized,
      truncated,
      sha256: String(attachment.sha256),
    },
  };
}

async function extractDocumentText(
  bytes: Uint8Array,
  mediaType: string,
): Promise<Result<string, null>> {
  if (supportsOfficeExtraction(mediaType)) {
    const extracted = await extractOfficeDocumentText(bytes, mediaType);
    return extracted.ok ? extracted : { ok: false, error: null };
  }

  if (mediaType === "application/pdf") {
    const extracted = await extractPdfText(bytes);
    return extracted.ok ? extracted : { ok: false, error: null };
  }

  return { ok: true, value: new TextDecoder("utf-8").decode(bytes) };
}

function preparationUnavailable(
  attachment: StoredMessageAttachment,
  reason: Variant<AttachmentInspection, "preparation_unavailable">["reason"],
): Result<AttachmentInspection, AttachmentInspectionError> {
  return {
    ok: true,
    value: {
      kind: "preparation_unavailable",
      attachmentId: String(attachment.id),
      mediaClass: attachment.descriptor.kind,
      mediaType: String(attachment.descriptor.media.mediaType),
      reason,
      manifest: attachmentManifestLine(attachment),
    },
  };
}

async function decodeIfRequired(input: {
  readonly archive: R2Bucket;
  readonly organisationId: string;
  readonly attachment: StoredMessageAttachment;
  readonly bytes: Uint8Array;
  readonly sampled: FrameSamplingOutcome;
  readonly decode: VideoFrameDecoder | undefined;
}): Promise<readonly DecodedVideoStill[] | null> {
  if (
    input.sampled.kind !== "decoder_required" ||
    !EXECUTOR_VIDEO_CODECS.has(input.sampled.codec)
  ) {
    return null;
  }

  const derived = await readDerivedStills({
    archive: input.archive,
    organisationId: input.organisationId,
    attachment: input.attachment,
    policyRevision: FRAME_SAMPLING_POLICY_REVISION,
  });

  if (derived !== null) {
    return derived;
  }

  return input.decode === undefined
    ? null
    : input.decode(input.attachment, input.bytes);
}

async function readForExecutor(
  input: AttachmentInspectionInput,
  read: OversizedDocumentReader,
): Promise<{ readonly text: string; readonly truncated: boolean } | null> {
  const verified = await verifiedObject(input);

  return verified.ok ? read(input.attachment, verified.value) : null;
}

async function verifiedObject(
  input: AttachmentInspectionInput,
): Promise<Result<VerifiedAttachmentBytes, AttachmentInspectionError>> {
  return input.verified === undefined
    ? readVerifiedAttachment(input.archive, input.attachment)
    : { ok: true, value: input.verified };
}

export async function readVerifiedAttachment(
  archive: R2Bucket,
  attachment: StoredMessageAttachment,
): Promise<Result<VerifiedAttachmentBytes, AttachmentInspectionError>> {
  const attachmentId = String(attachment.id);
  let bytes: Uint8Array;

  try {
    const object = await archive.get(String(attachment.objectKey));

    if (object === null || object.size !== attachment.byteLength) {
      return {
        ok: false,
        error: { code: "attachment_unavailable", attachmentId },
      };
    }

    bytes = new Uint8Array(await object.arrayBuffer());
  } catch {
    return {
      ok: false,
      error: { code: "attachment_unavailable", attachmentId },
    };
  }

  if (
    bytes.byteLength !== attachment.byteLength ||
    (await sha256Hex(bytes)) !== String(attachment.sha256)
  ) {
    return {
      ok: false,
      error: { code: "attachment_integrity_failed", attachmentId },
    };
  }

  return { ok: true, value: bytes as VerifiedAttachmentBytes };
}

export async function readKeptAttachment<ContentType extends string>(
  archive: R2Bucket,
  attachment: StoredMessageAttachment,
  rule: Readonly<{
    contentTypes: readonly ContentType[];
    maxBytes: number;
  }>,
): Promise<
  Result<
    Readonly<{ bytes: VerifiedAttachmentBytes; contentType: ContentType }>,
    "not_taken" | "unavailable"
  >
> {
  const contentType = rule.contentTypes.find(
    (type) => type === String(attachment.descriptor.media.mediaType),
  );
  if (contentType === undefined || attachment.byteLength > rule.maxBytes)
    return { ok: false, error: "not_taken" };
  const bytes = await readVerifiedAttachment(archive, attachment);
  return bytes.ok
    ? { ok: true, value: { bytes: bytes.value, contentType } }
    : { ok: false, error: "unavailable" };
}

function canExtractHere(attachment: StoredMessageAttachment): boolean {
  if (attachment.descriptor.kind !== "document") {
    return false;
  }

  const mediaType = String(attachment.descriptor.media.mediaType);

  return (
    TEXTUAL_DOCUMENT_TYPES.has(mediaType) ||
    supportsOfficeExtraction(mediaType) ||
    mediaType === "application/pdf"
  );
}
