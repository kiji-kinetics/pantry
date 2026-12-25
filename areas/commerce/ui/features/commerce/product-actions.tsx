import React from "react";
import { closeDialogThen } from "@kiji-kinetics/ui/dialog";
import { Button, CenterDialog } from "@kiji-kinetics/ui/index";
import { ControlApiError } from "@kiji-kinetics/control/portal/control-client";
import type { CommerceMutationTransport } from "@kiji-kinetics/area-commerce-contract/ui/features/commerce/entity-plane/api";
import { defineMessages } from "@kiji-kinetics/std/language";
import { COMMON_MESSAGES } from "@kiji-kinetics/ui/common-messages";
import { useLanguage } from "@kiji-kinetics/ui/language";
import { COMMERCE_MESSAGES } from "./commerce-messages";
import { changeProductPrice } from "./requests";
import "../shop-form.css";

/** What the Products page knows about one product when a person acts on it. */
export type ProductRecord = Readonly<{
  productId: string;
  title: string;
  revision: number;
  status: "active" | "archived";
  deleteBlock: "sold" | "on_menu" | null;
  /** The row's variant and price; an archived row has no edit form. */
  sale: Readonly<{
    description: string;
    variantId: string;
    variantTitle: string;
    variantRevision: number;
    offerId: string;
    offerRevision: number;
    price: Readonly<{ amountMinor: number; currency: string }>;
  }> | null;
}>;
export type ProductAction = "edit" | "archive" | "restore" | "delete";

type Props = Readonly<{
  organisationId: string;
  product: ProductRecord;
  action: ProductAction;
  mutate: CommerceMutationTransport;
  close: () => void;
  changed: () => void;
  switchAction: (action: ProductAction) => void;
}>;
type Attempt = Readonly<{ key: string; fingerprint: string }>;

type DeleteBlock = NonNullable<ProductRecord["deleteBlock"]>;

/** Why a product cannot be deleted, after its name. */
const BLOCKS_EN: Readonly<Record<DeleteBlock, string>> = {
  sold: "has order history, so it can’t be deleted. Archive it to take it off sale.",
  on_menu:
    "is on the published menu, so it can’t be deleted. Remove it from the menu first, or archive it.",
};
const BLOCKS_JA: Readonly<Record<DeleteBlock, string>> = {
  sold: "は注文履歴があるため削除できません。販売をやめるには、アーカイブしてください。",
  on_menu:
    "は公開中のメニューに載っているため削除できません。先にメニューから外すか、アーカイブしてください。",
};

const MESSAGES = defineMessages({
  en: {
    titles: {
      edit: "Edit product",
      archive: "Archive product",
      restore: "Restore product",
      delete: "Delete product",
    } satisfies Readonly<Record<ProductAction, string>>,
    blocked: (name: React.ReactNode, block: DeleteBlock): React.ReactNode => (
      <>
        {name} {BLOCKS_EN[block]}
      </>
    ),
    /** The engine's reason for a refused delete, by its code. */
    refusals: {
      sold: `This product ${BLOCKS_EN.sold}`,
      on_menu: `This product ${BLOCKS_EN.on_menu}`,
      open_checkout:
        "A customer is paying for it now. Try again when the checkout has closed.",
      reserved_stock:
        "Some of its stock is reserved. Try again when the reservation has ended.",
      price_list: "A market price list includes it. Remove it there first.",
      discount: "A discount names it. Remove it from the discount first.",
      linked_record:
        "Another record links to it. Remove the link first, or archive the product.",
    } as Readonly<Record<string, string>>,
    notDeletable: "This product can’t be deleted now.",
    stale: "Someone changed this product. Close this window and try again.",
    nameTaken: "Another product already uses this name’s address.",
    notSaved: "The change couldn’t be saved. Try again.",
    enterName: "Enter a product name.",
    enterPrice: "Enter the price as a number.",
    name: "Name",
    description: "Description",
    price: (currency: string) => `Price (${currency})`,
    saveChanges: "Save changes",
    archiveNote: (name: React.ReactNode): React.ReactNode => (
      <>
        {name} leaves the shop and the menu. Its orders and stock stay, and you
        can restore it from Archived.
      </>
    ),
    archiving: "Archiving…",
    restoreNote: (name: React.ReactNode): React.ReactNode => (
      <>{name} goes back on sale wherever its price is still listed.</>
    ),
    restoring: "Restoring…",
    deleteNote: (name: React.ReactNode): React.ReactNode => (
      <>
        This permanently deletes {name} and its prices. Any stock of it leaves
        your stock list. You can’t undo this.
      </>
    ),
    deleting: "Deleting…",
  },
  ja: {
    titles: {
      edit: "商品を編集",
      archive: "商品をアーカイブ",
      restore: "商品を復元",
      delete: "商品を削除",
    },
    blocked: (name, block) => (
      <>
        {name}
        {BLOCKS_JA[block]}
      </>
    ),
    refusals: {
      sold: `この商品${BLOCKS_JA.sold}`,
      on_menu: `この商品${BLOCKS_JA.on_menu}`,
      open_checkout:
        "お客様が今この商品の支払いをしています。チェックアウトが終わってから、もう一度お試しください。",
      reserved_stock:
        "在庫の一部が取り置きされています。取り置きが終わってから、もう一度お試しください。",
      price_list:
        "マーケットの価格表に含まれています。先にそちらから外してください。",
      discount: "割引の対象になっています。先に割引から外してください。",
      linked_record:
        "ほかの記録がこの商品にリンクしています。先にリンクを外すか、商品をアーカイブしてください。",
    },
    notDeletable: "この商品は今は削除できません。",
    stale:
      "ほかの人がこの商品を変更しました。このウィンドウを閉じて、もう一度お試しください。",
    nameTaken: "この名前のアドレスは、ほかの商品がすでに使っています。",
    notSaved: "変更を保存できませんでした。もう一度お試しください。",
    enterName: "商品名を入力してください。",
    enterPrice: "価格を数字で入力してください。",
    name: "名前",
    description: "説明",
    price: (currency) => `価格（${currency}）`,
    saveChanges: "変更を保存",
    archiveNote: (name) => (
      <>
        {name}
        をショップとメニューから外します。注文と在庫は残り、「アーカイブ済み」から復元できます。
      </>
    ),
    archiving: "アーカイブ中…",
    restoreNote: (name) => (
      <>{name}を、価格が掲載されている場所で再び販売します。</>
    ),
    restoring: "復元中…",
    deleteNote: (name) => (
      <>
        {name}
        と、その価格を完全に削除します。この商品の在庫は在庫一覧から消えます。元に戻すことはできません。
      </>
    ),
    deleting: "削除中…",
  },
});
type ProductText = (typeof MESSAGES)["en"];

function currencyDigits(currency: string): number {
  try {
    return (
      new Intl.NumberFormat(undefined, {
        style: "currency",
        currency,
      }).resolvedOptions().maximumFractionDigits ?? 2
    );
  } catch {
    return 2;
  }
}
function priceText(amountMinor: number, digits: number): string {
  return (amountMinor / 10 ** digits).toFixed(digits);
}
function parsePrice(text: string, digits: number): number | null {
  const pattern =
    digits === 0 ? /^\d+$/u : new RegExp(`^\\d+(\\.\\d{1,${digits}})?$`, "u");
  const trimmed = text.trim();
  if (!pattern.test(trimmed)) return null;
  const minor = Math.round(Number(trimmed) * 10 ** digits);
  return Number.isSafeInteger(minor) ? minor : null;
}
function failureMessage(text: ProductText, error: unknown): string {
  if (error instanceof ControlApiError && typeof error.details === "object") {
    const details = error.details as Readonly<{
      error?: unknown;
      reason?: unknown;
    }> | null;
    if (typeof details?.reason === "string")
      return text.refusals[details.reason] ?? text.notDeletable;
    if (
      details?.error === "stale_resource_revision" ||
      details?.error === "price_changed"
    )
      return text.stale;
    if (details?.error === "resource_already_exists") return text.nameTaken;
  }
  return text.notSaved;
}
function productCatalogPath(
  organisationId: string,
  action: "edit" | "status" | "delete",
): string {
  return `/v1/control/organisations/${encodeURIComponent(organisationId)}/commerce/products/${action}`;
}

/** The dialog behind the row menu on the Products page. */
export function ProductActionDialog(props: Props): React.ReactNode {
  const { product, action } = props;
  const language = useLanguage();
  const text = MESSAGES[language];
  const common = COMMON_MESSAGES[language];
  const dialog = React.useRef<HTMLDialogElement>(null);
  // The caller removes the dialog when it closes: play the exit first.
  const close = closeDialogThen(dialog, props.close);
  const attempt = React.useRef<Attempt | null>(null);
  /** The price that this dialog saved, when a later part of the edit failed. */
  const priced = React.useRef<number | null>(null);
  const sale = product.sale;
  const digits = sale === null ? 0 : currencyDigits(sale.price.currency);
  const [title, setTitle] = React.useState(product.title);
  const [description, setDescription] = React.useState(sale?.description ?? "");
  const [price, setPrice] = React.useState(
    sale === null ? "" : priceText(sale.price.amountMinor, digits),
  );
  const [saving, setSaving] = React.useState(false);
  const [message, setMessage] = React.useState<string | null>(null);
  React.useEffect(() => setMessage(null), [action]);

  /** One change of the dialog: `run` sends it under the key of the attempt. */
  async function change(
    fingerprint: string,
    run: (key: string) => Promise<void>,
  ): Promise<void> {
    // The same request under one key, so a retry after a lost answer replays.
    if (attempt.current?.fingerprint !== fingerprint)
      attempt.current = {
        key: `portal-${crypto.randomUUID()}`,
        fingerprint,
      };
    setSaving(true);
    setMessage(null);
    try {
      await run(attempt.current.key);
      props.changed();
      close();
    } catch (error) {
      setMessage(failureMessage(text, error));
      setSaving(false);
    }
  }
  async function sendTo(
    path: "edit" | "status" | "delete",
    body: Readonly<Record<string, unknown>>,
    key: string,
  ): Promise<void> {
    await props.mutate(productCatalogPath(props.organisationId, path), body, {
      kind: "prepared",
      idempotencyKey: key,
    });
  }
  function send(
    path: "status" | "delete",
    body: Readonly<Record<string, unknown>>,
  ): Promise<void> {
    return change(JSON.stringify([path, body]), sendTo.bind(null, path, body));
  }
  function submitEdit(event: React.FormEvent): void {
    event.preventDefault();
    if (sale === null) return;
    const name = title.trim();
    const minor = parsePrice(price, digits);
    if (name.length === 0) {
      setMessage(text.enterName);
      return;
    }
    if (minor === null) {
      setMessage(text.enterPrice);
      return;
    }
    const renamed = name !== product.title;
    const redescribed = description !== sale.description;
    const repriced = minor !== sale.price.amountMinor;
    if (!renamed && !redescribed && !repriced) {
      close();
      return;
    }
    const texts =
      renamed || redescribed
        ? {
            productId: product.productId,
            expectedProductRevision: product.revision,
            title: renamed ? name : null,
            description: redescribed ? description : null,
            // A single-variant product shows the variant's name as its own.
            variant:
              renamed && sale.variantTitle === product.title
                ? {
                    variantId: sale.variantId,
                    expectedRevision: sale.variantRevision,
                    title: name,
                  }
                : null,
          }
        : null;
    void change(
      JSON.stringify(["edit", texts, repriced ? minor : null]),
      async (key) => {
        // The price has its own operation (FND-12). A second try does not
        // send a price that this dialog saved already.
        if (repriced && priced.current !== minor) {
          await changeProductPrice(
            props.organisationId,
            {
              productId: product.productId,
              variantId: sale.variantId,
              amountMinor: minor,
              expectedOfferRevision: sale.offerRevision,
            },
            `${key}-price`,
          );
          priced.current = minor;
          props.changed();
        }
        if (texts !== null) await sendTo("edit", texts, key);
      },
    );
  }
  function submitStatus(status: "active" | "archived"): void {
    void send("status", {
      productId: product.productId,
      expectedProductRevision: product.revision,
      status,
    });
  }
  function submitDelete(): void {
    void send("delete", {
      productId: product.productId,
      expectedProductRevision: product.revision,
    });
  }

  const notice =
    message === null ? null : (
      <p className="stock-form-notice" role="alert">
        {message}
      </p>
    );
  const cancel = (
    <Button onClick={close} disabled={saving}>
      {common.cancel}
    </Button>
  );
  const name = <strong>{product.title}</strong>;
  const blocked = action === "delete" ? product.deleteBlock : null;
  return (
    <CenterDialog
      open
      dialogRef={dialog}
      title={text.titles[action]}
      close={close}
    >
      {action === "edit" ? (
        sale === null ? null : (
          <form className="stock-form" onSubmit={submitEdit}>
            <div className="side-drawer-body">
              {notice}
              <fieldset className="stock-form-fields" disabled={saving}>
                <label className="shop-form-field">
                  {text.name}
                  <input
                    value={title}
                    maxLength={255}
                    required
                    autoFocus
                    onChange={(event) => setTitle(event.target.value)}
                  />
                </label>
                <label className="shop-form-field">
                  {text.description}
                  <textarea
                    rows={4}
                    value={description}
                    onChange={(event) => setDescription(event.target.value)}
                  />
                </label>
                <label className="shop-form-field">
                  {text.price(sale.price.currency)}
                  <input
                    value={price}
                    inputMode={digits === 0 ? "numeric" : "decimal"}
                    required
                    onChange={(event) => setPrice(event.target.value)}
                  />
                </label>
              </fieldset>
            </div>
            <footer className="side-drawer-footer">
              {cancel}
              <Button variant="primary" type="submit" disabled={saving}>
                {saving ? COMMERCE_MESSAGES[language].saving : text.saveChanges}
              </Button>
            </footer>
          </form>
        )
      ) : (
        <>
          <div className="side-drawer-body">
            {notice}
            <p className="stock-form-message">
              {action === "archive"
                ? text.archiveNote(name)
                : action === "restore"
                  ? text.restoreNote(name)
                  : blocked === null
                    ? text.deleteNote(name)
                    : text.blocked(name, blocked)}
            </p>
          </div>
          <footer className="side-drawer-footer">
            {blocked === null ? (
              cancel
            ) : (
              <Button onClick={close}>{common.close}</Button>
            )}
            {action === "archive" ? (
              <Button
                variant="primary"
                disabled={saving}
                onClick={() => submitStatus("archived")}
              >
                {saving ? text.archiving : text.titles.archive}
              </Button>
            ) : action === "restore" ? (
              <Button
                variant="primary"
                disabled={saving}
                onClick={() => submitStatus("active")}
              >
                {saving ? text.restoring : text.titles.restore}
              </Button>
            ) : blocked === null ? (
              <Button variant="danger" disabled={saving} onClick={submitDelete}>
                {saving ? text.deleting : text.titles.delete}
              </Button>
            ) : product.status === "active" ? (
              <Button
                variant="primary"
                onClick={() => props.switchAction("archive")}
              >
                {text.titles.archive}
              </Button>
            ) : null}
          </footer>
        </>
      )}
    </CenterDialog>
  );
}
