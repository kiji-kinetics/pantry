import { Select } from "@kiji-kinetics/ui/select";
import React from "react";
import {
  parseInventoryQuantityText as inventoryQuantityInput,
  type InventoryReceiptContext,
} from "@kiji-kinetics/kitchen-control-api";
import {
  parseMutationResult,
  type ReconcileCommerceInventoryV1,
} from "@kiji-kinetics/commerce-client";
import { isRecord } from "@kiji-kinetics/std";
import { readReconciliationContext, reconciliationPath } from "./requests";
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

import { COMMON_MESSAGES } from "@kiji-kinetics/ui/common-messages";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";
import { COMMERCE_MESSAGES } from "./commerce-messages";
import { STOCK_MESSAGES, type StockText } from "./stock-messages";
import {
  readReconciliationSubmission,
  storeReconciliationSubmission,
  clearReconciliationSubmission,
  reconciliationFailure,
  type ReconciliationScope,
  type ReconciliationSubmission,
} from "./inventory-reconciliation-submission";

type Props = Readonly<{
  userId: string;
  organisationId: string;
  positionId: string;
  kind: "count" | "adjustment";
  mutate: CommerceMutationTransport;
  close: () => void;
  changed: () => void;
}>;

type Draft = Readonly<{
  quantity: string;
  lot: string;
  explanation: string;
  direction: string;
  reason: string;
}>;

export type ReconciliationState =
  | Readonly<{ kind: "loading"; submission?: never }>
  | Readonly<{ kind: "unavailable"; message: string; submission?: never }>
  | Readonly<{
      kind: "editing" | "refreshing";
      submission?: never;
      context: InventoryReceiptContext;
      draft: Draft;
      message: string | null;
    }>
  | Readonly<{
      kind: "saving" | "uncertain";
      context: InventoryReceiptContext;
      draft: Draft;
      submission: ReconciliationSubmission;
      message: string | null;
    }>
  | Readonly<{ kind: "saved"; submission?: never }>;

export class InventoryReconciliationDialog extends React.Component<
  Props,
  ReconciliationState
> {
  state: ReconciliationState = { kind: "loading" };
  private readonly dialog = React.createRef<HTMLDialogElement>();
  private readonly requestedAt = new Date().toISOString();
  private active = true;
  private dirty = false;
  private discard = false;
  componentDidMount() {
    syncDialog(this.dialog, true);
    void this.load();
  }
  componentWillUnmount() {
    this.active = false;
    syncDialog(this.dialog, false);
  }
  async load() {
    if (
      this.state.kind === "refreshing" ||
      this.state.kind === "saving" ||
      this.state.kind === "uncertain"
    ) {
      return;
    }
    const preserved = this.state.kind === "editing" ? this.state : null;
    if (preserved !== null) {
      this.setState({
        kind: "refreshing",
        context: preserved.context,
        draft: preserved.draft,
        message: null,
      });
    }
    try {
      const submission =
        preserved === null ? readReconciliationSubmission(this.scope()) : null;
      const context = await readReconciliationContext(
        this.props.organisationId,
        this.props.positionId,
      );
      if (context.onHandQuantity === null) {
        throw new Error(reconciliationText().onHandMissing);
      }
      if (this.active && submission !== null) {
        this.setState({
          kind: "uncertain",
          context,
          draft: submittedDraft(submission),
          submission,
          message: reconciliationText().previousUnknown,
        });
        return;
      }
      if (this.active) {
        this.setState({
          kind: "editing",
          context,
          draft: preserved?.draft ?? {
            quantity: "",
            lot: context.lots[0]?.id ?? "",
            explanation: "",
            direction: "decrease",
            reason: "correction",
          },
          message: null,
        });
      }
    } catch (error) {
      if (this.active) {
        this.setState(
          preserved === null
            ? { kind: "unavailable", message: reconciliationError(error) }
            : {
                kind: "editing",
                context: preserved.context,
                draft: preserved.draft,
                message: reconciliationError(error),
              },
        );
      }
    }
  }
  edit(event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) {
    this.change(event.target.name, event.target.value);
  }
  change(name: string, value: string | null) {
    if (this.state.kind !== "editing" || value === null) {
      return;
    }
    const draft = {
      ...this.state.draft,
      [name]: value,
    };
    if (draft.direction === "increase") {
      draft.reason = "correction";
    }
    this.dirty = true;
    this.discard = false;
    this.setState({
      kind: "editing",
      context: this.state.context,
      draft,
      message: null,
    });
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
        message: STOCK_MESSAGES[portalLanguage()].dialog.unsaved,
      });
      return;
    }
    this.leave();
  }
  /** Plays the exit, then the caller removes the dialog. */
  leave() {
    closeDialogThen(this.dialog, this.props.close)();
  }
  private scope(): ReconciliationScope {
    return {
      userId: this.props.userId,
      organisationId: this.props.organisationId,
      positionId: this.props.positionId,
      kind: this.props.kind,
    };
  }
  async submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (this.state.kind !== "editing") {
      return;
    }
    const { context, draft } = this.state;
    let submission: ReconciliationSubmission;
    try {
      submission = {
        idempotencyKey: `portal-${crypto.randomUUID()}`,
        body: reconciliationBody(
          this.props.kind,
          context,
          draft,
          this.requestedAt,
        ),
      };
      storeReconciliationSubmission(this.scope(), submission);
    } catch (error) {
      this.setState({
        kind: "editing",
        context,
        draft,
        message: reconciliationError(error),
      });
      return;
    }
    await this.sendSubmission(context, draft, submission);
  }
  async retry() {
    if (this.state.kind !== "uncertain") {
      return;
    }
    await this.sendSubmission(
      this.state.context,
      this.state.draft,
      this.state.submission,
    );
  }
  private async sendSubmission(
    context: InventoryReceiptContext,
    draft: Draft,
    submission: ReconciliationSubmission,
  ) {
    this.setState({
      kind: "saving",
      context,
      draft,
      submission,
      message: null,
    });
    try {
      const response = await this.props.mutate(
        reconciliationPath(this.props.organisationId),
        submission.body,
        { kind: "prepared", idempotencyKey: submission.idempotencyKey },
      );
      if (!isRecord(response) || response.ok !== true) {
        throw new Error(reconciliationText().unknownOutcome);
      }
      const result = parseMutationResult(response.result);
      if (result.outcome === "rejected") {
        throw new Error(reconciliationText().notConfirmed);
      }
      clearReconciliationSubmission(this.scope());
      this.dirty = false;
      this.props.changed();
      if (this.active) {
        this.setState({ kind: "saved" });
      }
    } catch (error) {
      if (reconciliationFailure(error).kind === "rejected") {
        try {
          clearReconciliationSubmission(this.scope());
          if (this.active) {
            this.setState({
              kind: "editing",
              context,
              draft,
              message: reconciliationError(error),
            });
          }
          return;
        } catch {
          // Keep the frozen submission until browser recovery storage can be cleared.
        }
      }
      if (this.active) {
        this.setState({
          kind: "uncertain",
          context,
          draft,
          submission,
          message: reconciliationText().notSettled,
        });
      }
    }
  }
  render(): React.ReactNode {
    const state = this.state;
    const counting = this.props.kind === "count";
    const language = portalLanguage();
    const text = STOCK_MESSAGES[language];
    const words = text.reconciliation;
    const commerce = COMMERCE_MESSAGES[language];
    const common = COMMON_MESSAGES[language];
    const title = counting ? text.countStock : text.adjustStock;
    return (
      <dialog
        ref={this.dialog}
        className="stock-dialog"
        aria-labelledby="stock-reconciliation-heading"
        onCancel={cancelDialog.bind(null, this.close.bind(this))}
      >
        <DialogHeading
          id="stock-reconciliation-heading"
          title={title}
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
        {state.kind === "saved" && (
          <StockDialogDone close={this.close.bind(this)}>
            <p role="status">{words.updated}</p>
          </StockDialogDone>
        )}
        {(state.kind === "editing" ||
          state.kind === "refreshing" ||
          state.kind === "saving" ||
          state.kind === "uncertain") && (
          <form
            className="stock-dialog-form"
            onSubmit={this.submit.bind(this)}
            aria-busy={state.kind === "saving" || state.kind === "refreshing"}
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
                    <dd>{contextAmount(commerce, state.context.onHand)}</dd>
                  </div>
                  <div>
                    <dt>{text.columns.reserved}</dt>
                    <dd>{contextAmount(commerce, state.context.allocated)}</dd>
                  </div>
                </dl>
              </StockDialogContext>
              {state.kind === "uncertain" && (
                <p className="stock-dialog-notice" role="alert">
                  {state.message}
                </p>
              )}
              <fieldset
                className="stock-dialog-fields"
                disabled={state.kind !== "editing"}
              >
                {state.context.tracking.kind === "lot_tracked" && (
                  <label className="stock-dialog-full-width">
                    {words.lot}
                    <Select.Root
                      name="lot"
                      required
                      items={state.context.lots.map(
                        reconciliationLotItem.bind(null, commerce.amountName),
                      )}
                      value={state.draft.lot}
                      onValueChange={this.change.bind(this, "lot")}
                    >
                      <Select.Trigger>
                        <Select.Value />
                      </Select.Trigger>
                      <Select.Popup>
                        {state.context.lots.map(
                          reconciliationLotOption.bind(
                            null,
                            commerce.amountName,
                          ),
                        )}
                      </Select.Popup>
                    </Select.Root>
                  </label>
                )}
                {!counting && (
                  <label>
                    {words.change}
                    <Select.Root
                      name="direction"
                      items={directionItems(words)}
                      value={state.draft.direction}
                      onValueChange={this.change.bind(this, "direction")}
                    >
                      <Select.Trigger>
                        <Select.Value />
                      </Select.Trigger>
                      <Select.Popup>
                        {directionItems(words).map(renderReconciliationItem)}
                      </Select.Popup>
                    </Select.Root>
                  </label>
                )}
                <label>
                  {commerce.withUnit(
                    counting ? words.observedQuantity : words.quantityToChange,
                    commerce.unitName(state.context.unit),
                  )}
                  <input
                    name="quantity"
                    type="number"
                    inputMode="decimal"
                    min={counting ? "0" : "0.000001"}
                    step="any"
                    required
                    autoFocus
                    value={state.draft.quantity}
                    onChange={this.edit.bind(this)}
                  />
                </label>
                {!counting && (
                  <label>
                    {words.reason}
                    <Select.Root
                      name="reason"
                      items={reasonItems(words)}
                      value={state.draft.reason}
                      onValueChange={this.change.bind(this, "reason")}
                    >
                      <Select.Trigger>
                        <Select.Value />
                      </Select.Trigger>
                      <Select.Popup>
                        {reasonItems(words)
                          .filter(
                            reasonAllowed.bind(null, state.draft.direction),
                          )
                          .map(renderReconciliationItem)}
                      </Select.Popup>
                    </Select.Root>
                  </label>
                )}
                <label className="stock-dialog-full-width">
                  {words.explanation}
                  <textarea
                    name="explanation"
                    required
                    maxLength={1000}
                    rows={3}
                    value={state.draft.explanation}
                    onChange={this.edit.bind(this)}
                  />
                </label>
              </fieldset>
              {state.kind !== "uncertain" && (
                <div className="stock-dialog-preview" role="status">
                  {reconciliationPreview(
                    words,
                    commerce.amountName,
                    counting,
                    state.context,
                    state.draft,
                  )}
                </div>
              )}
              <p className="stock-footnote">{words.footnote}</p>
              {state.kind !== "uncertain" && state.message !== null && (
                <div className="stock-dialog-notice">
                  <p role="alert">{state.message}</p>
                  {state.kind === "editing" && (
                    <button type="button" onClick={this.load.bind(this)}>
                      {text.dialog.refreshStock}
                    </button>
                  )}
                </div>
              )}
            </div>
            <footer className="stock-dialog-actions">
              <StockDialogCancel
                discard={this.discard}
                discardChanges={this.leave.bind(this)}
                close={this.close.bind(this)}
                label={
                  state.kind === "uncertain" ? common.close : common.cancel
                }
              />
              {state.kind === "uncertain" ? (
                <button
                  type="button"
                  className="connection-primary-action"
                  onClick={this.retry.bind(this)}
                >
                  {words.checkUpdate}
                </button>
              ) : (
                <button
                  type="submit"
                  className="connection-primary-action"
                  disabled={state.kind !== "editing"}
                >
                  {state.kind === "refreshing"
                    ? text.dialog.refreshingStock
                    : counting
                      ? words.recordCount
                      : words.saveAdjustment}
                  {state.kind === "saving" ? "…" : ""}
                </button>
              )}
            </footer>
          </form>
        )}
      </dialog>
    );
  }
}

/** A quantity of the stock read, with its unit in the person's language. */
function contextAmount(
  commerce: (typeof COMMERCE_MESSAGES)["en"],
  value: string | null,
): string | null {
  return value === null ? null : commerce.stockQuantity(value);
}

function submittedDraft(submission: ReconciliationSubmission): Draft {
  const { change, target } = submission.body;
  const quantity =
    change.kind === "count" ? change.observedQuantity : change.quantity;
  return {
    quantity: String(quantity.amount / 10 ** quantity.scale),
    lot: target.kind === "lot" ? target.lotId : "",
    explanation: change.explanation,
    direction: change.kind === "adjustment" ? change.direction : "decrease",
    reason: change.kind === "adjustment" ? change.reason : "correction",
  };
}

type ReconciliationText = StockText["reconciliation"];
type QuantityText = (typeof COMMERCE_MESSAGES)["en"]["amountName"];

function reconciliationText(): ReconciliationText {
  return STOCK_MESSAGES[portalLanguage()].reconciliation;
}

function directionItems(words: ReconciliationText) {
  return [
    { value: "decrease", label: words.directions.decrease },
    { value: "increase", label: words.directions.increase },
  ];
}

function reasonItems(words: ReconciliationText) {
  return [
    { value: "correction", label: words.reasons.correction },
    { value: "waste", label: words.reasons.waste },
    { value: "damage", label: words.reasons.damage },
  ];
}

function reasonAllowed(
  direction: string,
  reason: Readonly<{ value: string }>,
): boolean {
  return direction === "decrease" || reason.value === "correction";
}

function renderReconciliationItem(
  item: Readonly<{ value: string; label: string }>,
) {
  return (
    <Select.Item key={item.value} value={item.value}>
      {item.label}
    </Select.Item>
  );
}

function reconciliationLotLabel(
  quantity: QuantityText,
  lot: InventoryReceiptContext["lots"][number],
): string {
  return `${lot.code} · ${quantity(
    String(lot.quantity.amount / 10 ** lot.quantity.scale),
    lot.quantity.unit,
  )}`;
}

function reconciliationLotItem(
  quantity: QuantityText,
  lot: InventoryReceiptContext["lots"][number],
) {
  return { value: lot.id, label: reconciliationLotLabel(quantity, lot) };
}

function reconciliationLotOption(
  quantity: QuantityText,
  lot: InventoryReceiptContext["lots"][number],
) {
  return (
    <Select.Item key={lot.id} value={lot.id}>
      {reconciliationLotLabel(quantity, lot)}
    </Select.Item>
  );
}

function reconciliationBody(
  kind: Props["kind"],
  context: InventoryReceiptContext,
  draft: Draft,
  requestedAt: string,
) {
  const quantity = inventoryQuantityInput(
    draft.quantity,
    context.unit,
    kind === "count",
  );
  const explanation = draft.explanation.trim();
  if (explanation.length === 0) {
    throw new Error(reconciliationText().explain);
  }
  let change: ReconcileCommerceInventoryV1["change"];
  if (kind === "count") {
    change = { kind: "count", observedQuantity: quantity, explanation };
  } else if (draft.direction === "increase") {
    change = {
      kind: "adjustment",
      direction: "increase",
      quantity,
      reason: "correction",
      explanation,
    };
  } else if (
    draft.reason === "correction" ||
    draft.reason === "waste" ||
    draft.reason === "damage"
  ) {
    change = {
      kind: "adjustment",
      direction: "decrease",
      quantity,
      reason: draft.reason,
      explanation,
    };
  } else {
    throw new Error(reconciliationText().selectReason);
  }
  let target: ReconcileCommerceInventoryV1["target"] = { kind: "aggregate" };
  if (context.tracking.kind === "lot_tracked") {
    const lot = context.lots.find(lotIdMatches.bind(null, draft.lot));
    if (lot === undefined) {
      throw new Error(reconciliationText().selectLot);
    }
    target = { kind: "lot", lotId: lot.id, lotRevision: lot.revision };
  }
  return {
    merchantRevision: context.merchantRevision,
    inventoryPositionId: context.inventoryPositionId,
    inventoryPositionRevision: context.inventoryPositionRevision,
    requestedAt,
    target,
    change,
  };
}

function lotIdMatches(
  id: string,
  lot: InventoryReceiptContext["lots"][number],
): boolean {
  return lot.id === id;
}

function reconciliationPreview(
  words: ReconciliationText,
  quantityText: QuantityText,
  counting: boolean,
  context: InventoryReceiptContext,
  draft: Draft,
): React.ReactNode {
  const current =
    context.tracking.kind === "aggregate"
      ? context.onHandQuantity
      : context.lots.find(lotIdMatches.bind(null, draft.lot))?.quantity;
  if (current === null || current === undefined || draft.quantity === "") {
    return words.enterQuantity;
  }
  try {
    const quantity = inventoryQuantityInput(
      draft.quantity,
      context.unit,
      counting,
    );
    const value = quantity.amount / 10 ** quantity.scale;
    const existing = current.amount / 10 ** current.scale;
    const difference = counting
      ? value - existing
      : draft.direction === "increase"
        ? value
        : -value;
    return (
      <dl>
        <div>
          <dt>{words.current}</dt>
          <dd>{quantityText(previewNumber(existing), context.unit)}</dd>
        </div>
        <div>
          <dt>{words.changeAmount}</dt>
          <dd>
            {difference > 0 ? "+" : ""}
            {quantityText(previewNumber(difference), context.unit)}
          </dd>
        </div>
        <div>
          <dt>{words.afterSaving}</dt>
          <dd>
            {quantityText(previewNumber(existing + difference), context.unit)}
          </dd>
        </div>
      </dl>
    );
  } catch {
    return words.enterSupported;
  }
}

/** A quantity of the preview: grouped digits, up to six decimals. */
function previewNumber(value: number): string {
  return value.toLocaleString("en-US", { maximumFractionDigits: 6 });
}

function reconciliationError(error: unknown): string {
  return error instanceof Error ? error.message : reconciliationText().failed;
}
