import { isNormalizedText } from "@kiji-kinetics/std";
import {
  MEDIA_CONTENT_TYPES,
  MEDIA_MAX_BYTES,
  commerceCommandInput,
  type CommerceClientResult,
  type CommerceMediaContentType,
  type CommerceMutationResultV1,
} from "@kiji-kinetics/commerce-client";
import { controlMediaBase, deleteCafeImage } from "@kiji-kinetics/area-cafe-contract/server/media";
import type { Env } from "@kiji-kinetics/kernel/env";
import { controlError, controlJson, readJsonRecord } from "@kiji-kinetics/control/worker/http";
import { readImageForm } from "@kiji-kinetics/control/worker/image-form";
import {
  finishInventoryOperation,
  resolveInventoryAccess,
  resolveInventoryMutation,
  type InventoryControlAccess,
} from "@kiji-kinetics/area-kitchen-contract/server/inventory-control";
import { productPhotos } from "../../product-photo-changes";

export type ProductPhotoAction =
  | "add"
  | "library"
  | "library_add"
  | "library_delete";

type PhotoUpload = Readonly<{
  productId: string;
  expectedPhotoRevision: number;
  altText: string;
  contentType: CommerceMediaContentType;
  bytes: Uint8Array;
  sha256: string;
}>;

const ALT_TEXT_MAX = 512;

export async function handleProductPhotoAction(
  request: Request,
  env: Env,
  organisationIdRaw: string,
  action: ProductPhotoAction,
): Promise<Response> {
  if (action === "library") {
    if (request.method !== "GET")
      return controlError("method_not_allowed", 405);
    const access = await resolveInventoryAccess(
      request,
      env,
      organisationIdRaw,
      "viewer",
    );
    if (!access.ok) return access.response;
    return listLibrary(access.value);
  }
  if (request.method !== "POST") return controlError("method_not_allowed", 405);
  const access = await resolveInventoryAccess(
    request,
    env,
    organisationIdRaw,
    action === "library_add" ? "operator" : "admin",
  );
  if (!access.ok) return access.response;
  switch (action) {
    case "add":
      return addPhoto(request, env, access.value);
    case "library_add":
      return addLibraryImage(request, env, access.value);
    case "library_delete":
      return deleteLibraryImage(request, env, access.value);
    default:
      return action satisfies never;
  }
}

async function listLibrary(
  access: InventoryControlAccess,
): Promise<Response> {
  const merchantId = access.binding.merchantId;
  const library = await access.client.listMedia(merchantId);
  if (!library.ok) return controlError("commerce_unavailable", 503);
  const mediaBase = controlMediaBase(String(access.authorized.organisationId));
  return controlJson({
    ok: true,
    mediaBase,
    images: library.value.media.map((item) => ({
      mediaId: item.id,
      altText: item.altText,
      url: `${mediaBase}${encodeURIComponent(item.id)}`,
    })),
  });
}

export async function handleLibraryImageContent(
  request: Request,
  env: Env,
  organisationIdRaw: string,
  mediaId: string,
): Promise<Response> {
  if (request.method !== "GET") return controlError("method_not_allowed", 405);
  const access = await resolveInventoryAccess(request, env, organisationIdRaw, "viewer");
  if (!access.ok) return access.response;
  const content = await access.value.client.readMediaContent(
    access.value.binding.merchantId,
    mediaId,
  );
  if (!content.ok)
    return content.error.kind === "http" && content.error.status === 404
      ? controlError("not_found", 404)
      : controlError("commerce_unavailable", 503);
  return new Response(content.value.bytes, {
    status: 200,
    headers: {
      "content-type": content.value.contentType,
      "cache-control": "private, max-age=300",
      ...(content.value.etag === null ? {} : { etag: content.value.etag }),
      "x-content-type-options": "nosniff",
      "content-security-policy": "default-src 'none'; sandbox",
    },
  });
}

async function deleteLibraryImage(
  request: Request,
  env: Env,
  access: InventoryControlAccess,
): Promise<Response> {
  const body = await readJsonRecord(request);
  const mediaId = body.ok ? body.value.mediaId : undefined;
  if (typeof mediaId !== "string" || !/^media_[0-9a-f]{32}$/u.test(mediaId))
    return controlError("media_delete_invalid", 422);
  const mutation = await resolveInventoryMutation(
    request,
    env,
    access,
    { mediaId },
    "commerce.media.delete",
  );
  if (!mutation.ok) return mutation.response;
  const deleted = await deleteCafeImage(env, {
    organisationId: mutation.value.authorized.organisationId,
    client: mutation.value.client,
    merchantId: mutation.value.binding.merchantId,
    mediaId,
    idempotencyKey: `${mutation.value.boundary.idempotencyKey}:media-delete`,
  });
  if (!deleted.ok) {
    switch (deleted.error.code) {
      case "media_on_board":
        return controlJson(
          { ok: false, error: deleted.error.code, boards: deleted.error.boards },
          409,
        );
      case "media_on_product":
        return controlError(deleted.error.code, 409);
      case "media_missing":
        return controlError(deleted.error.code, 404);
      case "commerce_unavailable":
      case "organisation_placement_conflict":
        return controlError(deleted.error.code, 503);
      default:
        return deleted.error satisfies never;
    }
  }
  return finishInventoryOperation(request, env, mutation.value, {
    ok: true,
    mediaId,
  });
}

async function addLibraryImage(
  request: Request,
  env: Env,
  access: InventoryControlAccess,
): Promise<Response> {
  const upload = await readPhotoUpload(request, false);
  if (upload === null) return controlError("product_photo_invalid", 422);
  const mutation = await resolveInventoryMutation(
    request,
    env,
    access,
    {
      altText: upload.altText,
      contentType: upload.contentType,
      sha256: upload.sha256,
    },
    "commerce.media.add",
  );
  if (!mutation.ok) return mutation.response;
  const { client, binding, boundary } = mutation.value;
  const merchantId = binding.merchantId;
  const stored = await client.uploadMedia(
    merchantId,
    upload.bytes,
    upload.contentType,
  );
  if (!stored.ok)
    return stored.error.kind === "http" &&
      (stored.error.status === 413 || stored.error.status === 415)
      ? controlError("product_photo_invalid", 422)
      : controlError("commerce_unavailable", 503);
  if (stored.value.sha256 !== upload.sha256)
    return controlError("commerce_scope_mismatch", 502);
  const library = await client.listMedia(merchantId);
  if (!library.ok) return controlError("commerce_unavailable", 503);
  let mediaId = library.value.media.find(
    (item) => item.sha256 === upload.sha256,
  )?.id;
  if (mediaId === undefined) {
    mediaId = `media_${upload.sha256.slice(0, 32)}`;
    const created = await client.createMedia(
      commerceCommandInput({
        merchantId,
        idempotencyKey: `${boundary.idempotencyKey}:media`,
        mediaId,
        sha256: upload.sha256,
        altText: upload.altText,
      }),
    );
    const refused = refusal(created, merchantId);
    if (refused !== null) return refused;
  }
  return finishInventoryOperation(request, env, mutation.value, {
    ok: true,
    mediaId,
  });
}

async function addPhoto(
  request: Request,
  env: Env,
  access: InventoryControlAccess,
): Promise<Response> {
  const upload = await readPhotoUpload(request, true);
  if (upload === null) return controlError("product_photo_invalid", 422);
  const mutation = await resolveInventoryMutation(
    request,
    env,
    access,
    {
      productId: upload.productId,
      expectedPhotoRevision: upload.expectedPhotoRevision,
      altText: upload.altText,
      contentType: upload.contentType,
      sha256: upload.sha256,
    },
    "commerce.product.photo.add",
  );
  if (!mutation.ok) return mutation.response;
  const { client, binding, boundary } = mutation.value;
  const merchantId = binding.merchantId;
  const stored = await client.uploadMedia(
    merchantId,
    upload.bytes,
    upload.contentType,
  );
  if (!stored.ok)
    return stored.error.kind === "http" &&
      (stored.error.status === 413 || stored.error.status === 415)
      ? controlError("product_photo_invalid", 422)
      : controlError("commerce_unavailable", 503);
  if (stored.value.sha256 !== upload.sha256)
    return controlError("commerce_scope_mismatch", 502);
  const library = await client.listMedia(merchantId);
  if (!library.ok) return controlError("commerce_unavailable", 503);
  const current = productPhotos(library.value, upload.productId);
  let mediaId = library.value.media.find(
    (item) => item.sha256 === upload.sha256,
  )?.id;
  if (mediaId === undefined) {
    if (current.revision !== upload.expectedPhotoRevision) return stale();
    mediaId = `media_${upload.sha256.slice(0, 32)}`;
    const created = await client.createMedia(
      commerceCommandInput({
        merchantId,
        idempotencyKey: `${boundary.idempotencyKey}:media`,
        mediaId,
        sha256: upload.sha256,
        altText: upload.altText,
      }),
    );
    const refused = refusal(created, merchantId);
    if (refused !== null) return refused;
  }
  if (!current.media.some((item) => item.mediaId === mediaId)) {
    if (current.revision !== upload.expectedPhotoRevision) return stale();
    const set = await client.setProductMedia(
      commerceCommandInput({
        merchantId,
        idempotencyKey: `${boundary.idempotencyKey}:product`,
        productId: upload.productId,
        expectedRevision: upload.expectedPhotoRevision,
        media: [...current.media, { mediaId, variantIds: [] }],
      }),
    );
    const refused = refusal(set, merchantId);
    if (refused !== null) return refused;
  }
  return finishInventoryOperation(request, env, mutation.value, {
    ok: true,
    mediaId,
  });
}

async function readPhotoUpload(
  request: Request,
  forProduct: boolean,
): Promise<PhotoUpload | null> {
  const read = await readImageForm(request, {
    field: "photo",
    maxBytes: MEDIA_MAX_BYTES,
    contentTypes: MEDIA_CONTENT_TYPES,
  });
  if (read === null) return null;
  const productId = forProduct ? read.form.get("productId") : "";
  const revision = forProduct
    ? Number(read.form.get("expectedPhotoRevision"))
    : 0;
  const altText = read.form.get("altText");
  if (
    (forProduct ? !isNormalizedText(productId) : productId !== "") ||
    typeof productId !== "string" ||
    !Number.isSafeInteger(revision) ||
    revision < 0 ||
    typeof altText !== "string" ||
    altText.length > ALT_TEXT_MAX
  )
    return null;
  return {
    productId,
    expectedPhotoRevision: revision,
    altText: altText.trim(),
    ...read.image,
  };
}

function stale(): Response {
  return controlJson({ ok: false, error: "stale_resource_revision" }, 409);
}

function refusal(
  outcome: CommerceClientResult<CommerceMutationResultV1>,
  merchantId: string,
): Response | null {
  if (!outcome.ok)
    return outcome.error.kind === "rejected"
      ? controlJson({ ok: false, error: outcome.error.error.code }, 409)
      : controlError("commerce_unavailable", 503);
  if (outcome.value.outcome === "rejected")
    return controlJson({ ok: false, error: outcome.value.error.code }, 409);
  if (outcome.value.receipt.merchantId !== merchantId)
    return controlError("commerce_scope_mismatch", 502);
  return null;
}
