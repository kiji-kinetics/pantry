import { Button } from "@kiji-kinetics/ui/index";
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
import { controlRefusal } from "@kiji-kinetics/control/portal/control-client";
import { isRecord } from "@kiji-kinetics/std";
import { stockQuantity } from "@kiji-kinetics/area-commerce-contract/ui/features/commerce/stock-status";
import { readReceiptContext, receiptPath } from "./requests";
import type { CommerceMutationTransport } from "@kiji-kinetics/area-commerce-contract/ui/features/commerce/entity-plane/api";
import {
  StockFormCancel,
  StockFormContext,
  StockFormDone,
  StockFormNotice,
  StockFormRetry,
  stockSelectItem,
} from "./stock-form";
import { stockFailure, stockRefusal } from "./stock-change";
import {
  deliveryIdentity,
  forgetDelivery,
  keepDelivery,
  newDeliveryNumber,
  unansweredDelivery,
} from "./delivery-identity";
import { expiryTimestamp } from "./needed-by";
import type { Variant } from "@kiji-kinetics/type-utils";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";
import { COMMERCE_MESSAGES } from "./commerce-messages";
import { STOCK_MESSAGES, type StockText } from "./stock-messages";

type Props = Readonly<{
  userId: string;
  organisationId: string;
  positionId: string;
  mutate: CommerceMutationTransport;
  close: () => void;
  received: () => void;
}>;

type Draft = Readonly<{
  quantity: string;
  purchase: string;
  expiry: string;
  lotCode: string;
  slipNumber: string;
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

export class InventoryReceiptForm extends React.Component<Props, State> {
  state: State = { kind: "loading" };
  private readonly receivedAt = new Date().toISOString();
  private readonly lotId = `inventory_lot_${crypto.randomUUID()}`;
  /** Names the delivery and its lot when the person types no number. */
  private readonly deliveryNumber = newDeliveryNumber(new Date());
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
    this.props.close();
  }
  componentDidMount() {
    void this.load();
  }
  componentWillUnmount() {
    this.active = false;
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
    const { context, draft } = this.state;
    // An amount that the person typed stays; an amount that Pantry gave changes.
    const quantity =
      draft.quantity === amountToCome(context, draft.purchase)
        ? amountToCome(context, purchase)
        : draft.quantity;
    this.markDirty();
    this.setState({
      ...this.state,
      draft: { ...draft, purchase, quantity },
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
          draft: preserved?.draft ?? firstDraft(context),
          message: null,
        });
      }
    } catch (error) {
      if (this.active) {
        this.setState(
          preserved === null
            ? {
                kind: "unavailable",
                message: stockFailure(error, stockText().receipt.notRecorded),
              }
            : {
                ...preserved,
                kind: "editing",
                message: stockFailure(error, stockText().receipt.notRecorded),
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
    const scope = {
      userId: this.props.userId,
      organisationId: this.props.organisationId,
      positionId: this.props.positionId,
    };
    let body;
    try {
      const lotCode = draft.lotCode.trim();
      const delivery =
        unansweredDelivery(scope) ??
        deliveryIdentity(
          context.inventoryPositionId,
          draft.slipNumber.trim() || this.deliveryNumber,
          lotCode,
        );
      body = {
        merchantRevision: context.merchantRevision,
        inventoryItemId: context.inventoryItemId,
        inventoryItemRevision: context.inventoryItemRevision,
        inventoryPositionId: context.inventoryPositionId,
        inventoryPositionRevision: context.inventoryPositionRevision,
        locationId: context.locationId,
        receivedQuantity: parseInventoryQuantityText(
          draft.quantity.trim(),
          context.unit,
        ),
        lot: receiptLot(
          context,
          draft.expiry,
          this.lotId,
          lotCode || this.deliveryNumber,
        ),
        ...delivery,
        receivedAt: this.receivedAt,
        purchase: receiptPurchase(context, draft.purchase),
      };
      keepDelivery(scope, delivery);
    } catch (error) {
      this.setState({
        kind: "editing",
        context,
        draft,
        message: stockFailure(error, stockText().receipt.notRecorded),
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
      if (
        !isRecord(response) ||
        response.ok !== true ||
        parseMutationResult(response.result).outcome === "rejected"
      ) {
        throw new Error(stockText().receipt.unknownOutcome);
      }
      forgetDelivery(scope);
      this.props.received();
      if (this.active) {
        this.setState({ kind: "received" });
      }
    } catch (error) {
      const refusal = stockRefusal(error);
      if (refusal !== null) forgetDelivery(scope);
      if (this.active) {
        this.setState({
          kind: "editing",
          context,
          draft,
          message: receiptProblem(error, refusal),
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
      <>
        {state.kind === "loading" && (
          <div className="side-drawer-body" role="status">
            {text.dialog.loadingStock}
          </div>
        )}
        {state.kind === "unavailable" && (
          <StockFormRetry
            message={state.message}
            close={this.close.bind(this)}
            retry={this.load.bind(this)}
          />
        )}
        {state.kind === "received" && (
          <StockFormDone close={this.close.bind(this)}>
            <p className="stock-form-message" role="status">
              {words.recorded}
            </p>
          </StockFormDone>
        )}
        {(state.kind === "editing" ||
          state.kind === "refreshing" ||
          state.kind === "saving") && (
          <form
            className="stock-form"
            onSubmit={this.submit.bind(this)}
            aria-busy={state.kind !== "editing"}
          >
            <div className="side-drawer-body">
              <StockFormContext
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
              </StockFormContext>
              <fieldset
                className="stock-form-fields"
                disabled={state.kind !== "editing"}
              >
                {purchaseField(
                  words,
                  commerce,
                  state.context,
                  state.draft,
                  this.editPurchase.bind(this),
                )}
                <label className="shop-form-field">
                  {commerce.withUnit(
                    words.quantityReceived,
                    commerce.unitName(state.context.unit),
                  )}
                  <input
                    name="quantity"
                    value={state.draft.quantity}
                    onChange={this.edit.bind(this)}
                    onFocus={selectAmount}
                    type="number"
                    inputMode="decimal"
                    min={state.context.unit === "each" ? 1 : 0.000001}
                    step={state.context.unit === "each" ? 1 : "any"}
                    required
                    autoFocus
                  />
                </label>
                {lotFields(
                  words,
                  state.context,
                  state.draft,
                  this.deliveryNumber,
                  this.edit.bind(this),
                )}
                <label className="shop-form-field">
                  {words.slipNumber}
                  <input
                    name="slipNumber"
                    value={state.draft.slipNumber}
                    onChange={this.edit.bind(this)}
                    maxLength={128}
                    spellCheck={false}
                  />
                </label>
              </fieldset>
              {state.kind === "editing" && state.message !== null && (
                <StockFormNotice
                  message={state.message}
                  refresh={
                    this.discard
                      ? null
                      : {
                          label: text.dialog.refreshStock,
                          read: this.load.bind(this),
                        }
                  }
                />
              )}
              <p className="stock-footnote">{words.footnote}</p>
            </div>
            <footer className="side-drawer-footer">
              <StockFormCancel
                discard={this.discard}
                discardChanges={this.props.close}
                close={this.close.bind(this)}
              />
              <Button
                variant="primary"
                type="submit"
                disabled={state.kind !== "editing"}
              >
                {state.kind === "refreshing"
                  ? text.dialog.refreshingStock
                  : state.kind === "saving"
                    ? `${words.recordDelivery}…`
                    : words.recordDelivery}
              </Button>
            </footer>
          </form>
        )}
      </>
    );
  }
}

type ReceiptText = StockText["receipt"];

function stockText(): StockText {
  return STOCK_MESSAGES[portalLanguage()];
}

/** The only open purchase request is the delivery that most likely arrived. */
function firstDraft(context: InventoryReceiptContext): Draft {
  const { purchases } = context;
  const purchase =
    purchases.kind === "ready" && purchases.entries.length === 1
      ? (purchases.entries[0]?.id ?? "")
      : "";
  return {
    quantity: amountToCome(context, purchase),
    purchase,
    expiry: "",
    lotCode: "",
    slipNumber: "",
  };
}

function purchaseEntry(
  context: InventoryReceiptContext,
  id: string,
): PurchaseEntry | undefined {
  return context.purchases.kind === "ready"
    ? context.purchases.entries.find((entry) => entry.id === id)
    : undefined;
}

/** What a purchase request still waits for, as the amount field takes it. */
function amountToCome(context: InventoryReceiptContext, id: string): string {
  const entry = purchaseEntry(context, id);
  if (entry === undefined) return "";
  const rest = amountLeft(entry);
  return rest > 0 ? String(rest) : "";
}

function amountLeft(entry: PurchaseEntry): number {
  const rest =
    stockQuantity(entry.required).value - stockQuantity(entry.received).value;
  // The engine writes at most six decimals.
  return Number(rest.toFixed(6));
}

/** A typed amount replaces the amount that Pantry gave. */
function selectAmount(event: React.FocusEvent<HTMLInputElement>): void {
  event.currentTarget.select();
}

/** Why a delivery was not recorded, or that nobody knows if it was. */
function receiptProblem(
  error: unknown,
  refusal: ReturnType<typeof stockRefusal>,
): string {
  const words = stockText().receipt;
  if (
    refusal?.code === "resource_relationship_invalid" &&
    refusal.field === "lot.lotCode"
  )
    return words.lotCodeUsed;
  const status = controlRefusal(error)?.status ?? null;
  return refusal !== null || (status !== null && status < 500)
    ? stockFailure(error, words.notRecorded)
    : words.unknownOutcome;
}

function lotFields(
  words: ReceiptText,
  context: InventoryReceiptContext,
  draft: Draft,
  deliveryNumber: string,
  edit: (event: React.ChangeEvent<HTMLInputElement>) => void,
): React.ReactNode {
  if (context.tracking.kind === "aggregate") {
    return null;
  }
  const required = context.tracking.expiry === "required";
  return (
    <>
      <label className="shop-form-field">
        {words.expiry(required)}
        <input
          name="expiry"
          value={draft.expiry}
          onChange={edit}
          type="date"
          required={required}
        />
      </label>
      <label className="shop-form-field">
        {words.lotCode}
        <input
          name="lotCode"
          value={draft.lotCode}
          onChange={edit}
          placeholder={deliveryNumber}
          maxLength={128}
          spellCheck={false}
        />
      </label>
    </>
  );
}

function receiptLot(
  context: InventoryReceiptContext,
  expiry: string,
  lotId: string,
  lotCode: string,
): CommerceInventoryLotInputV1 {
  if (context.tracking.kind === "aggregate") {
    return { kind: "not_tracked" };
  }
  if (context.tracking.expiry === "required" && expiry === "") {
    throw new Error(stockText().receipt.enterExpiry);
  }
  return {
    kind: "tracked",
    lotId,
    lotCode,
    expiry:
      expiry === ""
        ? { kind: "not_tracked" }
        : { kind: "expires", expiresAt: expiryTimestamp(expiry) },
  };
}

type CommerceText = (typeof COMMERCE_MESSAGES)["en"];

/** The open purchase requests of the item. Without one there is no choice. */
function purchaseField(
  words: ReceiptText,
  commerce: CommerceText,
  context: InventoryReceiptContext,
  draft: Draft,
  choose: (purchase: string | null) => void,
): React.ReactNode {
  if (context.purchases.kind === "unavailable") {
    return <p className="stock-footnote">{words.purchasesUnavailable}</p>;
  }
  if (context.purchases.entries.length === 0) {
    return null;
  }
  const items = [
    ...context.purchases.entries.map((entry) => ({
      value: entry.id,
      label: words.purchase(
        entry.supplier,
        commerce.amountName(
          amountLeft(entry).toLocaleString("en-US", {
            maximumFractionDigits: 6,
          }),
          context.unit,
        ),
      ),
    })),
    { value: "", label: words.unlinked },
  ];
  return (
    <label className="shop-form-field">
      {words.purchaseRequest}
      <Select.Root
        name="purchase"
        items={items}
        value={draft.purchase}
        onValueChange={choose}
      >
        <Select.Trigger>
          <Select.Value />
        </Select.Trigger>
        <Select.Popup>{items.map(stockSelectItem)}</Select.Popup>
      </Select.Root>
    </label>
  );
}

type PurchaseEntry = Variant<
  InventoryReceiptContext["purchases"],
  "ready"
>["entries"][number];

function receiptPurchase(
  context: InventoryReceiptContext,
  id: string,
): import("@kiji-kinetics/commerce-client").CommerceInventoryReceiptPurchase {
  if (id === "") {
    return { kind: "unlinked" };
  }
  const entry = purchaseEntry(context, id);
  if (entry === undefined) {
    throw new Error(stockText().receipt.refreshPurchases);
  }
  return {
    kind: "replenishment",
    entryId: entry.id,
    entryRevision: entry.revision,
  };
}
