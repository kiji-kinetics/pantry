import {
  parseInventory,
  type InventoryData,
} from "@kiji-kinetics/commerce-contracts";
import {
  MEDIA_CONTENT_TYPES,
  MEDIA_MAX_BYTES,
} from "@kiji-kinetics/commerce-client";
import { ArrowLeft, ArrowRight, ImagePlus, Trash2 } from "lucide-react";
import React from "react";
import { toast } from "sonner";
import {
  ControlApiError,
  controlRead,
  controlUpload,
} from "@kiji-kinetics/control/portal/control-client";
import { formatMoneyMinor } from "@kiji-kinetics/ui/formatting";
import { arrangeProductPhotos } from "../requests";
import { useMessages } from "@kiji-kinetics/ui/language";
import {
  ENTITY_PLANE_MESSAGES,
  entityPlaneText,
} from "./entity-plane-messages";

type SaleDetails = InventoryData["untrackedProducts"][number] | null;
type PhotoWork = Readonly<
  { kind: "idle" } | { kind: "saving" } | { kind: "failed"; message: string }
>;
type Attempt = Readonly<{ key: string; fingerprint: string }>;
/** Where focus goes once a change ends, because saving disables the buttons. */
type FocusTarget =
  Readonly<{ mediaId: string; control: "earlier" | "later" }> | "add" | null;

/**
 * What a buyer sees for one product: its photos, its description and its
 * price. The commerce graph has no attributes for a product, so this reads the
 * same stock overview as the Products page. It shows nothing while it reads
 * and nothing when the product is not on sale. An owner or admin adds,
 * reorders and removes the photos here.
 */
export function ProductSaleDetails(
  props: Readonly<{
    organisationId: string;
    productId: string;
    canEdit: boolean;
  }>,
): React.ReactNode {
  const messages = useMessages(ENTITY_PLANE_MESSAGES);
  const text = messages.photos;
  const [details, setDetails] = React.useState<SaleDetails>(null);
  const [work, setWork] = React.useState<PhotoWork>({ kind: "idle" });
  const latest = React.useRef<SaleDetails>(null);
  const attempt = React.useRef<Attempt | null>(null);
  const focusAfter = React.useRef<FocusTarget>(null);
  const fileInput = React.useRef<HTMLInputElement>(null);
  const gallery = React.useRef<HTMLDivElement>(null);
  const show = React.useCallback((next: SaleDetails) => {
    latest.current = next;
    setDetails(next);
  }, []);
  React.useEffect(() => {
    let current = true;
    readSaleDetails(props.organisationId, props.productId).then(
      (next) => {
        if (current) show(next);
      },
      () => {
        if (current) show(null);
      },
    );
    return () => {
      current = false;
    };
  }, [props.organisationId, props.productId, show]);
  React.useLayoutEffect(() => {
    const target = focusAfter.current;
    if (target === null || work.kind === "saving") return;
    focusAfter.current = null;
    const root = gallery.current;
    if (root === null) return;
    const buttons =
      target === "add"
        ? root.querySelectorAll<HTMLButtonElement>("[data-photo-add]")
        : root.querySelectorAll<HTMLButtonElement>(
            `[data-photo="${CSS.escape(target.mediaId)}"]`,
          );
    const preferred = [...buttons].find(
      (button) =>
        !button.disabled &&
        (target === "add" || button.dataset.control === target.control),
    );
    (preferred ?? [...buttons].find((button) => !button.disabled))?.focus();
  }, [details, work]);

  async function change(
    run: (idempotencyKey: string) => Promise<unknown>,
    fingerprint: string,
  ): Promise<boolean> {
    // The same change keeps one key, so a retry after a lost answer replays.
    if (attempt.current?.fingerprint !== fingerprint)
      attempt.current = { key: `portal-${crypto.randomUUID()}`, fingerprint };
    setWork({ kind: "saving" });
    let failure: unknown = null;
    try {
      await run(attempt.current.key);
      attempt.current = null;
    } catch (error) {
      failure = error;
    }
    // A refusal for an older view shows the newer photos with the message.
    if (failure === null || staleChange(failure))
      show(
        await readSaleDetails(props.organisationId, props.productId).catch(
          () => latest.current,
        ),
      );
    setWork(
      failure === null
        ? { kind: "idle" }
        : { kind: "failed", message: photoFailure(failure) },
    );
    return failure === null;
  }
  function arrange(
    product: NonNullable<SaleDetails>,
    mediaIds: readonly string[],
  ): Promise<boolean> {
    const body = {
      productId: product.productId,
      expectedPhotoRevision: product.photos.revision,
      mediaIds,
    };
    return change(
      (idempotencyKey) =>
        arrangeProductPhotos(props.organisationId, body, idempotencyKey),
      JSON.stringify(["arrange", body]),
    );
  }
  function move(index: number, offset: -1 | 1): void {
    const product = latest.current;
    if (product === null) return;
    const ids = product.photos.items.map((photo) => photo.mediaId);
    const [moved] = ids.splice(index, 1);
    if (moved === undefined) return;
    ids.splice(index + offset, 0, moved);
    focusAfter.current = {
      mediaId: moved,
      control: offset < 0 ? "earlier" : "later",
    };
    void arrange(product, ids);
  }
  async function remove(index: number): Promise<void> {
    const product = latest.current;
    if (product === null) return;
    const before = product.photos.items.map((photo) => photo.mediaId);
    focusAfter.current = "add";
    if (
      await arrange(
        product,
        before.filter((_, position) => position !== index),
      )
    )
      toast.success(text.removed, {
        action: {
          label: text.undo,
          onClick: () => {
            const now = latest.current;
            if (now !== null) void arrange(now, before);
          },
        },
      });
  }
  async function add(
    event: React.ChangeEvent<HTMLInputElement>,
  ): Promise<void> {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    const product = latest.current;
    if (file === undefined || product === null) return;
    if (
      !(MEDIA_CONTENT_TYPES as readonly string[]).includes(file.type) ||
      file.size > MEDIA_MAX_BYTES
    ) {
      setWork({ kind: "failed", message: text.rule });
      return;
    }
    focusAfter.current = "add";
    const added = await change(
      (idempotencyKey) => {
        const form = new FormData();
        form.set("productId", product.productId);
        form.set("expectedPhotoRevision", String(product.photos.revision));
        form.set("altText", product.productTitle);
        form.set("photo", file);
        return controlUpload(
          photoPath(props.organisationId, "add"),
          form,
          idempotencyKey,
        );
      },
      JSON.stringify([
        "add",
        product.productId,
        product.photos.revision,
        file.name,
        file.size,
        file.lastModified,
      ]),
    );
    if (added) toast.success(text.added);
  }

  if (details === null) return null;
  const photos = details.photos.items;
  const saving = work.kind === "saving";
  return (
    <div className="product-sale-details">
      {photos.length === 0 && !props.canEdit ? null : (
        <div className="product-photos" ref={gallery}>
          {photos.length === 0 ? (
            <p>{text.none}</p>
          ) : (
            <ol className="product-photo-list" aria-label={text.photos}>
              {photos.map((photo, index) => (
                <li key={photo.mediaId} className="product-photo">
                  <img
                    src={photo.url}
                    alt={
                      photo.altText.length > 0
                        ? photo.altText
                        : details.productTitle
                    }
                  />
                  {index === 0 && photos.length > 1 ? (
                    <span className="product-photo-main">{text.main}</span>
                  ) : null}
                  {props.canEdit ? (
                    <span className="product-photo-actions">
                      <button
                        type="button"
                        className="icon-button"
                        aria-label={text.moveEarlier(index + 1)}
                        title={text.earlier}
                        data-photo={photo.mediaId}
                        data-control="earlier"
                        disabled={saving || index === 0}
                        onClick={() => move(index, -1)}
                      >
                        <ArrowLeft size={16} aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        className="icon-button"
                        aria-label={text.moveLater(index + 1)}
                        title={text.later}
                        data-photo={photo.mediaId}
                        data-control="later"
                        disabled={saving || index === photos.length - 1}
                        onClick={() => move(index, 1)}
                      >
                        <ArrowRight size={16} aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        className="icon-button"
                        aria-label={text.remove(index + 1)}
                        title={text.removeShort}
                        data-photo={photo.mediaId}
                        data-control="remove"
                        disabled={saving}
                        onClick={() => void remove(index)}
                      >
                        <Trash2 size={16} aria-hidden="true" />
                      </button>
                    </span>
                  ) : null}
                </li>
              ))}
            </ol>
          )}
          {props.canEdit ? (
            <div className="product-photo-add">
              <input
                ref={fileInput}
                type="file"
                accept={MEDIA_CONTENT_TYPES.join(",")}
                hidden
                onChange={(event) => void add(event)}
              />
              <button
                type="button"
                className="secondary"
                data-photo-add
                disabled={saving}
                onClick={() => fileInput.current?.click()}
              >
                <ImagePlus size={16} aria-hidden="true" />
                {saving ? messages.saving : text.add}
              </button>
            </div>
          ) : null}
          {work.kind === "failed" ? (
            <p className="product-photos-notice" role="alert">
              {work.message}
            </p>
          ) : null}
        </div>
      )}
      <dl className="commerce-fact-rows">
        <div>
          <dt>{text.price}</dt>
          <dd data-numeric="true">
            {formatMoneyMinor(
              details.price.amountMinor,
              details.price.currency,
            )}
          </dd>
        </div>
        {details.description.length === 0 ? null : (
          <div>
            <dt>{text.description}</dt>
            <dd>{details.description}</dd>
          </div>
        )}
      </dl>
    </div>
  );
}

async function readSaleDetails(
  organisationId: string,
  productId: string,
): Promise<SaleDetails> {
  const data = parseInventory(
    await controlRead(
      `/v1/control/organisations/${encodeURIComponent(organisationId)}/commerce/inventory`,
    ),
  );
  for (const product of data.untrackedProducts)
    if (product.productId === productId) return product;
  for (const row of data.rows)
    if (row.kind === "product" && row.product.productId === productId)
      return { ...row.product, name: row.name, madeToOrder: false };
  return null;
}

function photoPath(organisationId: string, action: "add"): string {
  return `/v1/control/organisations/${encodeURIComponent(organisationId)}/commerce/products/photos/${action}`;
}

/** The code of a refusal: of the route of a new photo, or of the operation. */
function refusalCode(error: unknown): unknown {
  return error instanceof ControlApiError &&
    typeof error.details === "object" &&
    error.details !== null &&
    "error" in error.details
    ? error.details.error
    : null;
}

function staleChange(error: unknown): boolean {
  const code = refusalCode(error);
  return (
    code === "stale_resource_revision" || code === "product_photos_changed"
  );
}

function photoFailure(error: unknown): string {
  const text = entityPlaneText().photos;
  if (staleChange(error)) return text.changed;
  const code = refusalCode(error);
  if (
    code === "product_photo_invalid" ||
    code === "product_photos_invalid" ||
    code === "product_photo_unknown"
  )
    return text.rule;
  return text.notSaved;
}
