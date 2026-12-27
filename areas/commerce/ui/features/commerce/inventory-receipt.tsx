import { Button } from "@kiji-kinetics/ui/index";
import { Select } from "@kiji-kinetics/ui/select";
import React from "react";
import {
  parseInventoryQuantityText,
  type InventoryReceiptContext,
  type StockReceiveInput,
} from "@kiji-kinetics/kitchen-control-api";
import { stockQuantity } from "@kiji-kinetics/area-commerce-contract/ui/features/commerce/stock-status";
import { readReceiptContext, receiveStock } from "./requests";
import {
  StockFormCancel,
  StockFormContext,
  StockFormDone,
  StockFormNotice,
  StockFormRetry,
  stockSelectItem,
} from "./stock-form";
import {
  operationFailure,
  operationRefused,
} from "@kiji-kinetics/ui/operation-failure";
import {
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
                message: operationFailure(
                  error,
                  stockText().receipt.notRecorded,
                ),
              }
            : {
                ...preserved,
                kind: "editing",
                message: operationFailure(
                  error,
                  stockText().receipt.notRecorded,
                ),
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
    let input: StockReceiveInput;
    let key: string;
    try {
      const unanswered = unansweredDelivery(scope);
      input = receiptInput(
        context,
        draft,
        this.receivedAt,
        unanswered?.number ?? (draft.slipNumber.trim() || this.deliveryNumber),
      );
      // The same change again keeps its key, so Pantry makes it one time.
      const change = JSON.stringify(input);
      key =
        unanswered?.change === change
          ? unanswered.key
          : `portal-${crypto.randomUUID()}`;
      keepDelivery(scope, { number: input.deliveryNumber ?? "", key, change });
    } catch (error) {
      this.setState({
        kind: "editing",
        context,
        draft,
        message: operationFailure(error, stockText().receipt.notRecorded),
      });
      return;
    }
    this.setState({ kind: "saving", context, draft, message: null });
    try {
      await receiveStock(this.props.organisationId, input, key);
      forgetDelivery(scope);
      this.props.received();
      if (this.active) {
        this.setState({ kind: "received" });
      }
    } catch (error) {
      const refused = operationRefused(error);
      if (refused) forgetDelivery(scope);
      if (this.active) {
        this.setState({
          kind: "editing",
          context,
          draft,
          message: refused
            ? operationFailure(error, stockText().receipt.notRecorded)
            : stockText().receipt.unknownOutcome,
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

/**
 * What the form sends: the delivery in the words of the person. Pantry reads
 * the position, the lot and each revision from the stock of that moment.
 */
function receiptInput(
  context: InventoryReceiptContext,
  draft: Draft,
  receivedAt: string,
  deliveryNumber: string,
): StockReceiveInput {
  const quantity = draft.quantity.trim();
  parseInventoryQuantityText(quantity, context.unit);
  const lots =
    context.tracking.kind === "lot_tracked" ? context.tracking : null;
  if (lots?.expiry === "required" && draft.expiry === "") {
    throw new Error(stockText().receipt.enterExpiry);
  }
  if (
    draft.purchase !== "" &&
    purchaseEntry(context, draft.purchase) === undefined
  ) {
    throw new Error(stockText().receipt.refreshPurchases);
  }
  return {
    inventoryItemId: context.inventoryItemId,
    locationId: context.locationId,
    quantity,
    // With no code, the delivery number names the lot.
    lotCode: lots === null ? null : draft.lotCode.trim() || null,
    lotExpiresAt:
      lots === null || draft.expiry === ""
        ? null
        : expiryTimestamp(draft.expiry),
    deliveryNumber,
    purchaseRequestEntryId: draft.purchase === "" ? null : draft.purchase,
    receivedAt,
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
