import type { StoredMessageAttachment } from "@kiji-kinetics/contracts";

import { derivedSourceSha256 } from "./derived-stills";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";

const ATTACHMENT_COLLECTION_RECEIPT_SCHEMA = "plan37.attachment-collection.v1";

export type AttachmentCollectionReceipt = {
  readonly schemaVersion: typeof ATTACHMENT_COLLECTION_RECEIPT_SCHEMA;
  readonly organisationId: OrganisationId;
  readonly scanned: number;
  readonly retained: number;
  readonly deleted: readonly string[];
  readonly collectedAt: number;
};

export type AttachmentCollectionUncertainReceipt = {
  readonly schemaVersion: typeof ATTACHMENT_COLLECTION_RECEIPT_SCHEMA;
  readonly organisationId: OrganisationId;
  readonly scanned: number;
  readonly retained: number;
  readonly deleted: readonly string[];
  readonly uncertain: readonly string[];
  readonly notAttempted: readonly string[];
  readonly collectedAt: number;
};

export type AttachmentCollectionError =
  | { readonly code: "attachment_collection_listing_stalled" }
  | { readonly code: "attachment_collection_failed"; readonly reason: string }
  | {
      readonly code: "attachment_collection_deletion_uncertain";
      readonly reason: string;
      readonly receipt: AttachmentCollectionUncertainReceipt;
    };

type ListedAttachmentObject = {
  readonly key: string;
  readonly uploaded?: Date;
  readonly customMetadata?: Record<string, string>;
};

export function reachableAttachmentObjectKeys(
  attachments: readonly StoredMessageAttachment[],
): readonly string[] {
  return attachments.map(function keyOf(attachment) {
    return String(attachment.objectKey);
  });
}

export function attachmentObjectReachable(
  object: ListedAttachmentObject,
  organisationId: OrganisationId,
  reachableSourceKeys: ReadonlySet<string>,
): boolean {
  if (reachableSourceKeys.has(object.key)) {
    return true;
  }

  const sourceSha256 = derivedSourceSha256(object.key, organisationId);

  if (sourceSha256 !== null) {
    for (const key of reachableSourceKeys) {
      if (key.endsWith(`/${sourceSha256}`)) {
        return true;
      }
    }

    return false;
  }

  if (object.key.startsWith(`attachments/${organisationId}/slackref/`)) {
    const contentKey = object.customMetadata?.contentKey;

    return (
      typeof contentKey !== "string" || reachableSourceKeys.has(contentKey)
    );
  }

  return false;
}

export function attachmentPrefix(organisationId: OrganisationId): string {
  return `attachments/${organisationId}/`;
}

export async function hasAttachmentsPastGrace(input: {
  readonly archive: R2Bucket;
  readonly organisationId: OrganisationId;
  readonly retainUploadedAfter: number;
}): Promise<boolean> {
  const page = await input.archive.list({
    prefix: attachmentPrefix(input.organisationId),
    limit: 1_000,
  });
  return (
    page.truncated ||
    page.objects.some(function pastGrace(object) {
      return !insideGrace(object, input.retainUploadedAfter);
    })
  );
}

export async function collectMessageAttachments(input: {
  readonly archive: R2Bucket;
  readonly organisationId: OrganisationId;
  readonly reachableSourceKeys: readonly string[];
  readonly retainUploadedAfter?: number;
  readonly now: number;
}): Promise<
  | { readonly ok: true; readonly value: AttachmentCollectionReceipt }
  | { readonly ok: false; readonly error: AttachmentCollectionError }
> {
  const prefix = attachmentPrefix(input.organisationId);
  const reachable = new Set(input.reachableSourceKeys);
  const unreachable: string[] = [];
  let scanned = 0;
  let cursor: string | undefined;

  try {
    while (true) {
      const page = await input.archive.list({
        prefix,
        cursor,
        limit: 1_000,
        include: ["customMetadata"],
      });

      for (const object of page.objects) {
        scanned += 1;

        if (insideGrace(object, input.retainUploadedAfter)) {
          continue;
        }

        if (
          !attachmentObjectReachable(object, input.organisationId, reachable)
        ) {
          unreachable.push(object.key);
        }
      }

      if (!page.truncated) {
        break;
      }

      if (page.cursor === undefined || page.cursor === cursor) {
        return {
          ok: false,
          error: { code: "attachment_collection_listing_stalled" },
        };
      }

      cursor = page.cursor;
    }

    const deleted: string[] = [];

    for (let offset = 0; offset < unreachable.length; offset += 1_000) {
      const batch = unreachable.slice(offset, offset + 1_000);

      try {
        await input.archive.delete(batch);
      } catch (error) {
        return {
          ok: false,
          error: {
            code: "attachment_collection_deletion_uncertain",
            reason: error instanceof Error ? error.message : "unknown",
            receipt: {
              schemaVersion: ATTACHMENT_COLLECTION_RECEIPT_SCHEMA,
              organisationId: input.organisationId,
              scanned,
              retained: scanned - unreachable.length,
              deleted,
              uncertain: batch,
              notAttempted: unreachable.slice(offset + batch.length),
              collectedAt: input.now,
            },
          },
        };
      }

      deleted.push(...batch);
    }
  } catch (error) {
    return {
      ok: false,
      error: {
        code: "attachment_collection_failed",
        reason: error instanceof Error ? error.message : "unknown",
      },
    };
  }

  return {
    ok: true,
    value: {
      schemaVersion: ATTACHMENT_COLLECTION_RECEIPT_SCHEMA,
      organisationId: input.organisationId,
      scanned,
      retained: scanned - unreachable.length,
      deleted: unreachable,
      collectedAt: input.now,
    },
  };
}

function insideGrace(
  object: ListedAttachmentObject,
  retainUploadedAfter: number | undefined,
): boolean {
  if (retainUploadedAfter === undefined) {
    return false;
  }

  if (object.uploaded === undefined) {
    return true;
  }

  const uploaded = object.uploaded.getTime();

  return Number.isNaN(uploaded) || uploaded > retainUploadedAfter;
}
