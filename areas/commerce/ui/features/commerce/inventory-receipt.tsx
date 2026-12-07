import { Select } from "@kiji-kinetics/ui/select";
import React from "react";
import {
  parseInventoryQuantityText,
  type InventoryReceiptContext,
} from "@kiji-kinetics/kitchen-control-api";
import {
  parseMutationResult,
  type CommerceInventoryLotInputV1,
} from "@kiji-kinetics/commerce-client";
import { errorMessage, isRecord } from "@kiji-kinetics/std";
import { readReceiptContext, receiptPath } from "./requests";
import {
  cancelDialog,
  closeDialogThen,
  DialogHeading,
  syncDialog,
} from "@kiji-kinetics/ui/dialog";
import type { CommerceMutationTransport } from "@kiji-kinetics/area-commerce-contract/ui/features/commerce/entity-plane/api";
import {
  StockDialogCancel,
  StockDialogContext,
  StockDialogDone,
  StockDialogRetry,
} from "./stock-dialog";
import type { Variant } from "@kiji-kinetics/type-utils";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";
import { COMMERCE_MESSAGES } from "./commerce-messages";
import { STOCK_MESSAGES, type StockText } from "./stock-messages";

type Props = Readonly<{
  organisationId: string;
  positionId: string;
  mutate: CommerceMutationTransport;
  close: () => void;
  received: () => void;
}>;

type Draft = Readonly<{
  quantity: string;
  receiptId: string;
  receiptLineId: string;
  purchase: string;
  lotCode: string;
  expiry: string;
}>;

type State =
  | Readonly<{ kind: "loading" }>
  | Readonly<{ kind: "unavailable"; message: string }>
  | Readonly<{
      kind: "editing" | "refreshing" | "saving";
      context: InventoryReceiptContext;
      draft: Draft;
      message: string | null;
    }>
  | Readonly<{ kind: "received" }>;

export class InventoryReceiptDialog extends React.Component<Props, State> {
  state: State = { kind: "loading" };
  private readonly dialog = React.createRef<HTMLDialogElement>();
  private readonly receivedAt = new Date().toISOString();
  private readonly lotId = `inventory_lot_${crypto.randomUUID()}`;
  private active = true;
  private dirty = false;
  private discard = false;
  markDirty() {
    this.dirty = true;
    this.discard = false;
  }
  close() {
    if (this.state.kind === "saving" || this.state.kind === "refreshing") {
      return;
    }
    if (this.dirty && this.state.kind === "editing") {
      this.discard = true;
      this.setState({
        kind: "editing",
        context: this.state.context,
        draft: this.state.draft,
        message: stockText().dialog.unsaved,
      });
      return;
    }
    this.leave();
  }
  /** Plays the exit, then the caller removes the dialog. */
  leave() {
    closeDialogThen(this.dialog, this.props.close)();
  }
  componentDidMount() {
    syncDialog(this.dialog, true);
    void this.load();
  }
  componentWillUnmount() {
    this.active = false;
    syncDialog(this.dialog, false);
  }
  edit(event: React.ChangeEvent<HTMLInputElement>) {
    if (this.state.kind !== "editing") {
      return;
    }
    this.markDirty();
    this.setState({
      ...this.state,
      draft: { ...this.state.draft, [event.target.name]: event.target.value },
      message: null,
    });
  }
  editPurchase(purchase: string | null) {
    if (this.state.kind !== "editing" || purchase === null) {
      return;
    }
    this.markDirty();
    this.setState({
      ...this.state,
      draft: { ...this.state.draft, purchase },
      message: null,
    });
  }
  async load() {
    if (this.state.kind === "refreshing" || this.state.kind === "saving") {
      return;
    }
    const preserved = this.state.kind === "editing" ? this.state : null;
    if (preserved !== null) {
      this.setState({ ...preserved, kind: "refreshing", message: null });
    }
    try {
      const context = await readReceiptContext(
        this.props.organisationId,
        this.props.positionId,
      );
      if (this.active) {
        this.setState({
          kind: "editing",
          context,
          draft: preserved?.draft ?? {
            quantity: "",
            receiptId: "",
            receiptLineId: "1",
            purchase: "",
            lotCode: "",
            expiry: "",
          },
          message: null,
        });
      }
    } catch (error) {
      if (this.active) {
        this.setState(
          preserved === null
            ? {
                kind: "unavailable",
                message: errorMessage(error, stockText().receipt.notRecorded),
              }
            : {
                ...preserved,
                kind: "editing",
                message: errorMessage(error, stockText().receipt.notRecorded),
              },
        );
      }
    }
  }
  async submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (this.state.kind !== "editing") {
      return;
    }
    const { context, draft } = this.state;
    const form = new FormData(event.currentTarget);
    let body;
    try {
      body = {
        merchantRevision: context.merchantRevision,
        inventoryItemId: context.inventoryItemId,
        inventoryItemRevision: context.inventoryItemRevision,
        inventoryPositionId: context.inventoryPositionId,
        inventoryPositionRevision: context.inventoryPositionRevision,
        locationId: context.locationId,
        receivedQuantity: parseInventoryQuantityText(
          formText(form, "quantity"),
          context.unit,
        ),
        lot: receiptLot(context, form, this.lotId),
        receiptId: formText(form, "receiptId"),
        receiptLineId: formText(form, "receiptLineId"),
        receivedAt: this.receivedAt,
        purchase: receiptPurchase(context, form),
      };
    } catch (error) {
      this.setState({
        kind: "editing",
        context,
        draft,
        message: errorMessage(error, stockText().receipt.notRecorded),
      });
      return;
    }
    this.setState({ kind: "saving", context, draft, message: null });
    try {
      const response = await this.props.mutate(
        receiptPath(this.props.organisationId),
        body,
        `inventory.receive:${body.receiptId}:${body.receiptLineId}`,
      );
      if (!isRecord(response) || response.ok !== true) {
        throw new Error(stockText().receipt.resultUnavailable);
      }
      const result = parseMutationResult(response.result);
      if (result.outcome === "rejected") {
        throw new Error(stockText().receipt.rejected);
      }
      this.props.received();
      if (this.active) {
        this.setState({ kind: "received" });
      }
    } catch (error) {
      if (this.active) {
        this.setState({
          kind: "editing",
          context,
          draft,
          message: errorMessage(error, stockText().receipt.notRecorded),
        });
      }
    }
  }
  render(): React.ReactNode {
    const state = this.state;
    const language = portalLanguage();
    const text = STOCK_MESSAGES[language];
    const words = text.receipt;
    const commerce = COMMERCE_MESSAGES[language];
    return (
      <dialog
        ref={this.dialog}
        className="stock-dialog"
        aria-labelledby="stock-receipt-heading"
        onCancel={cancelDialog.bind(null, this.close.bind(this))}
      >
        <DialogHeading
          id="stock-receipt-heading"
          title={text.receiveSupplies}
          close={this.close.bind(this)}
        />
        {state.kind === "loading" && (
          <div className="stock-dialog-body" role="status">
            {text.dialog.loadingStock}
          </div>
        )}
        {state.kind === "unavailable" && (
          <StockDialogRetry
            message={state.message}
            close={this.close.bind(this)}
            retry={this.load.bind(this)}
          />
        )}
        {state.kind === "received" && (
          <StockDialogDone close={this.close.bind(this)}>
            <p role="status">{words.recorded}</p>
          </StockDialogDone>
        )}
        {(state.kind === "editing" ||
          state.kind === "refreshing" ||
          state.kind === "saving") && (
          <form
            className="stock-dialog-form"
            onSubmit={this.submit.bind(this)}
            aria-busy={state.kind !== "editing"}
          >
            <div className="stock-dialog-body">
              <StockDialogContext
                label={text.dialog.currentStock}
                name={state.context.itemName}
                detail={state.context.locationName}
              >
                <dl>
                  <div>
                    <dt>{text.columns.onHand}</dt>
                    <dd>
                      {state.context.onHand === null
                        ? text.drawer.notReported
                        : commerce.stockQuantity(state.context.onHand)}
                    </dd>
                  </div>
                  <div>
                    <dt>{text.columns.available}</dt>
                    <dd>{commerce.stockQuantity(state.context.available)}</dd>
                  </div>
                </dl>
              </StockDialogContext>
              <fieldset
                className="stock-dialog-fields"
                disabled={state.kind !== "editing"}
              >
                <label className="stock-dialog-full-width">
                  {commerce.withUnit(
                    words.quantityReceived,
                    commerce.unitName(state.context.unit),
                  )}
                  <input
                    name="quantity"
                    value={state.draft.quantity}
                    onChange={this.edit.bind(this)}
                    type="number"
                    inputMode="decimal"
                    min={state.context.unit === "each" ? 1 : 0.000001}
                    step={state.context.unit === "each" ? 1 : "any"}
                    required
                    autoFocus
                  />
                </label>
                <label>
                  {words.receiptReference}
                  <input
                    name="receiptId"
                    value={state.draft.receiptId}
                    onChange={this.edit.bind(this)}
                    required
                    maxLength={128}
                    spellCheck={false}
                  />
                </label>
                <label>
                  {words.receiptLine}
                  <input
                    name="receiptLineId"
                    value={state.draft.receiptLineId}
                    onChange={this.edit.bind(this)}
                    required
                    maxLength={128}
                    spellCheck={false}
                  />
                </label>
                {purchaseFields(
                  words,
                  commerce.stockQuantity,
                  state.context,
                  state.draft,
                  this.editPurchase.bind(this),
                )}
                {lotFields(
                  words,
                  state.context,
                  state.draft,
                  this.edit.bind(this),
                )}
              </fieldset>
              {state.kind === "editing" && state.message !== null && (
                <div className="stock-dialog-notice">
                  <p role="alert">{state.message}</p>
                  <button type="button" onClick={this.load.bind(this)}>
                    {text.dialog.refreshStock}
                  </button>
                </div>
              )}
              <p className="stock-footnote">{words.footnote}</p>
            </div>
            <footer className="stock-dialog-actions">
              <StockDialogCancel
                discard={this.discard}
                discardChanges={this.leave.bind(this)}
                close={this.close.bind(this)}
              />
              <button
                type="submit"
                className="connection-primary-action"
                disabled={state.kind !== "editing"}
              >
                {state.kind === "refreshing"
                  ? text.dialog.refreshingStock
                  : state.kind === "saving"
                    ? `${words.recordDelivery}…`
                    : words.recordDelivery}
              </button>
            </footer>
          </form>
        )}
      </dialog>
    );
  }
}

type ReceiptText = StockText["receipt"];

function stockText(): StockText {
  return STOCK_MESSAGES[portalLanguage()];
}

function lotFields(
  words: ReceiptText,
  context: InventoryReceiptContext,
  draft: Draft,
  edit: (event: React.ChangeEvent<HTMLInputElement>) => void,
): React.ReactNode {
  if (context.tracking.kind === "aggregate") {
    return null;
  }
  const required = context.tracking.expiry === "required";
  return (
    <>
      <label>
        {words.lotCode}
        <input
          name="lotCode"
          value={draft.lotCode}
          onChange={edit}
          required
          maxLength={128}
          spellCheck={false}
        />
      </label>
      <label>
        {words.expiry(required)}
        <input
          name="expiry"
          value={draft.expiry}
          onChange={edit}
          type="datetime-local"
          required={required}
        />
      </label>
    </>
  );
}

function receiptLot(
  context: InventoryReceiptContext,
  form: FormData,
  lotId: string,
): CommerceInventoryLotInputV1 {
  if (context.tracking.kind === "aggregate") {
    return { kind: "not_tracked" };
  }
  const expiry = form.get("expiry");
  if (
    context.tracking.expiry === "required" &&
    (typeof expiry !== "string" || expiry.length === 0)
  ) {
    throw new Error(stockText().receipt.enterExpiry);
  }
  return {
    kind: "tracked",
    lotId,
    lotCode: formText(form, "lotCode"),
    expiry:
      typeof expiry === "string" && expiry.length > 0
        ? { kind: "expires", expiresAt: new Date(expiry).toISOString() }
        : { kind: "not_tracked" },
  };
}

function formText(form: FormData, name: string): string {
  const value = form.get(name);
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new Error(stockText().receipt.completeFields);
  }
  return value.trim();
}

function purchaseFields(
  words: ReceiptText,
  stockQuantity: (text: string) => string,
  context: InventoryReceiptContext,
  draft: Draft,
  choose: (purchase: string | null) => void,
): React.ReactNode {
  if (context.purchases.kind === "unavailable") {
    return <p className="stock-footnote">{words.purchasesUnavailable}</p>;
  }
  return (
    <label className="stock-dialog-full-width">
      {words.purchaseRequest}
      <Select.Root
        name="purchase"
        items={[
          { value: "", label: words.unlinked },
          ...context.purchases.entries.map(
            purchaseItem.bind(null, words, stockQuantity),
          ),
        ]}
        value={draft.purchase}
        onValueChange={choose}
      >
        <Select.Trigger>
          <Select.Value />
        </Select.Trigger>
        <Select.Popup>
          <Select.Item value="">{words.unlinked}</Select.Item>
          {context.purchases.entries.map(
            purchaseOption.bind(null, words, stockQuantity),
          )}
        </Select.Popup>
      </Select.Root>
    </label>
  );
}

type PurchaseEntry = Variant<
  InventoryReceiptContext["purchases"],
  "ready"
>["entries"][number];

function purchaseLabel(
  words: ReceiptText,
  stockQuantity: (text: string) => string,
  entry: PurchaseEntry,
): string {
  return words.purchase(
    entry.supplier,
    stockQuantity(entry.received),
    stockQuantity(entry.required),
  );
}

function purchaseItem(
  words: ReceiptText,
  stockQuantity: (text: string) => string,
  entry: PurchaseEntry,
) {
  return {
    value: entry.id,
    label: purchaseLabel(words, stockQuantity, entry),
  };
}

function purchaseOption(
  words: ReceiptText,
  stockQuantity: (text: string) => string,
  entry: PurchaseEntry,
) {
  return (
    <Select.Item key={entry.id} value={entry.id}>
      {purchaseLabel(words, stockQuantity, entry)}
    </Select.Item>
  );
}

function receiptPurchase(
  context: InventoryReceiptContext,
  form: FormData,
): import("@kiji-kinetics/commerce-client").CommerceInventoryReceiptPurchase {
  const id = form.get("purchase");
  if (id === "" || id === null) {
    return { kind: "unlinked" };
  }
  if (context.purchases.kind === "ready") {
    for (const entry of context.purchases.entries) {
      if (entry.id === id) {
        return {
          kind: "replenishment",
          entryId: entry.id,
          entryRevision: entry.revision,
        };
      }
    }
  }
  throw new Error(stockText().receipt.refreshPurchases);
}
