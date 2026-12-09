import { usePagePhotos } from "@kiji-kinetics/ui/product-photos";
import { EmptyState, ProductThumb } from "@kiji-kinetics/ui/index";
import { Select } from "@kiji-kinetics/ui/select";
import React from "react";
import { Link } from "react-router";
import {
  parseInventoryQuantityText,
  parseProductionDemand,
  type InventoryProductionCreation,
  type InventoryProductionTransition,
  type InventoryProductionContext,
  type InventoryProductionRecipe,
  type InventoryProductionRequest,
} from "@kiji-kinetics/kitchen-control-api";
import { assertNever, isRecord } from "@kiji-kinetics/std";
import {
  StatusChip,
  type StatusChipStatus,
} from "@kiji-kinetics/ui/page-components";
import type { Quantity } from "@kiji-kinetics/commerce-contracts";
import { ControlApiError } from "@kiji-kinetics/control/portal/control-client";
import {
  productionPath,
  readAllProductionRequests,
  readProductionContext,
  readProductionRequest,
  readProductionRequests,
} from "./requests";
import {
  cancelDialog,
  closeDialogThen,
  DialogHeading,
  syncDialog,
} from "@kiji-kinetics/ui/dialog";
import {
  readProductionSubmission,
  storeProductionSubmission,
  clearProductionSubmission,
  productionFailure,
  productionReceipt,
  type ProductionSubmission,
  type ProductionSubmissionScope,
} from "./inventory-production-submission";
import {
  StockDialogCancel,
  StockDialogContext,
  StockDialogDone,
  StockDialogRetry,
} from "./stock-dialog";
import type { CommerceMutationTransport } from "@kiji-kinetics/area-commerce-contract/ui/features/commerce/entity-plane/api";
import { ProductionPlanPanel } from "./production-plan";
import {
  defaultNeededByDate,
  formatNeededBy,
  neededByDateInput,
  neededByTimestamp,
} from "./needed-by";
import type { Variant } from "@kiji-kinetics/type-utils";
import { COMMON_MESSAGES } from "@kiji-kinetics/ui/common-messages";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";
import { COMMERCE_MESSAGES } from "./commerce-messages";
import { STOCK_MESSAGES, type StockText } from "./stock-messages";

type Props = Readonly<{
  userId: string;
  canManage: boolean;
  organisationId: string;
  positionId: string;
  requestsHref: string;
  mutate: CommerceMutationTransport;
  close: () => void;
}>;

type Draft = Readonly<{ recipe: string; quantity: string; neededBy: string }>;

type State =
  | Readonly<{ kind: "loading" }>
  | Readonly<{ kind: "failed"; message: string }>
  | Readonly<{
      kind: "editing" | "refreshing" | "saving";
      context: InventoryProductionContext;
      draft: Draft;
      message: string | null;
      discard: boolean;
    }>
  | Readonly<{
      kind: "uncertain" | "submitting";
      submission: ProductionSubmission<InventoryProductionCreation>;
      message: string;
    }>
  | Readonly<{ kind: "requested" }>;

export class InventoryProductionDialog extends React.Component<Props, State> {
  state: State = { kind: "loading" };
  private readonly dialog = React.createRef<HTMLDialogElement>();
  private readonly requestedAt = new Date().toISOString();
  private readonly intent = `inventory.production:${crypto.randomUUID()}`;
  private active = true;
  private dirty = false;
  componentDidMount() {
    syncDialog(this.dialog, true);
    void this.restore();
  }
  componentWillUnmount() {
    this.active = false;
    syncDialog(this.dialog, false);
  }
  private scope(): ProductionSubmissionScope & { kind: "create" } {
    return {
      userId: this.props.userId,
      organisationId: this.props.organisationId,
      kind: "create",
      targetId: this.props.positionId,
    };
  }
  async restore() {
    try {
      const submission = readProductionSubmission(this.scope());
      if (submission !== null) {
        this.setState({
          kind: "uncertain",
          submission,
          message: productionText().awaiting,
        });
        return;
      }
      await this.load();
    } catch (error) {
      this.setState({ kind: "failed", message: productionError(error) });
    }
  }
  async load() {
    if (this.state.kind === "uncertain" || this.state.kind === "submitting") {
      return;
    }
    await this.loadContext(null);
  }
  private async loadContext(restoredDraft: Draft | null) {
    if (this.state.kind === "refreshing") {
      return;
    }
    const preserved =
      this.state.kind === "editing" || this.state.kind === "saving"
        ? this.state
        : null;
    if (preserved !== null) {
      this.setState({
        kind: "refreshing",
        context: preserved.context,
        draft: preserved.draft,
        message: null,
        discard: false,
      });
    }
    try {
      const context = await readProductionContext(
        this.props.organisationId,
        this.props.positionId,
      );
      const recipe = context.recipes[0] ?? context.linkableRecipes[0];
      if (this.active) {
        this.setState({
          kind: "editing",
          context,
          draft: restoredDraft ?? {
            recipe:
              preserved !== null &&
              context.recipes.some(
                recipeMatches.bind(null, preserved.draft.recipe),
              )
                ? preserved.draft.recipe
                : (recipe?.id ?? ""),
            quantity:
              preserved?.draft.quantity ??
              (recipe === undefined
                ? ""
                : String(recipe.yield.amount / 10 ** recipe.yield.scale)),
            neededBy:
              preserved?.draft.neededBy ?? defaultNeededByDate(new Date()),
          },
          message: null,
          discard: false,
        });
      }
    } catch (error) {
      if (this.active) {
        this.setState(
          preserved === null
            ? { kind: "failed", message: productionError(error) }
            : {
                kind: "editing",
                context: preserved.context,
                draft: preserved.draft,
                message: productionError(error),
                discard: false,
              },
        );
      }
    }
  }
  edit(event: React.ChangeEvent<HTMLInputElement>) {
    if (this.state.kind !== "editing") {
      return;
    }
    this.dirty = true;
    this.setState({
      kind: "editing",
      context: this.state.context,
      draft: { ...this.state.draft, [event.target.name]: event.target.value },
      message: null,
      discard: false,
    });
  }
  editRecipe(recipe: string | null) {
    if (this.state.kind !== "editing" || recipe === null) {
      return;
    }
    this.dirty = true;
    this.setState({
      kind: "editing",
      context: this.state.context,
      draft: { ...this.state.draft, recipe },
      message: null,
      discard: false,
    });
  }
  close() {
    if (
      this.state.kind === "saving" ||
      this.state.kind === "refreshing" ||
      this.state.kind === "submitting"
    ) {
      return;
    }
    if (this.dirty && this.state.kind === "editing") {
      this.setState({
        kind: "editing",
        context: this.state.context,
        draft: this.state.draft,
        message: productionText().unsaved,
        discard: true,
      });
      return;
    }
    this.leave();
  }
  /** Plays the exit, then the caller removes the dialog. */
  leave() {
    closeDialogThen(this.dialog, this.props.close)();
  }
  async setup() {
    if (this.state.kind !== "editing") {
      return;
    }
    const { context, draft } = this.state;
    this.setState({
      kind: "saving",
      context,
      draft,
      message: null,
      discard: false,
    });
    try {
      await this.props.mutate(
        productionPath(this.props.organisationId),
        { kind: "setup" },
        `${this.intent}:setup`,
      );
      await this.load();
    } catch (error) {
      if (this.active) {
        this.setState({
          kind: "editing",
          context,
          draft,
          message: productionError(error),
          discard: false,
        });
      }
    }
  }
  async linkRecipe() {
    if (this.state.kind !== "editing") {
      return;
    }
    const { context, draft } = this.state;
    const recipe = context.linkableRecipes.find(
      recipeMatches.bind(null, draft.recipe),
    );
    if (recipe === undefined) {
      return;
    }
    this.setState({
      kind: "saving",
      context,
      draft,
      message: null,
      discard: false,
    });
    try {
      await this.props.mutate(
        productionPath(this.props.organisationId),
        {
          kind: "link_recipe",
          requestedAt: this.requestedAt,
          merchantRevision: context.merchantRevision,
          positionId: context.inventoryPositionId,
          positionRevision: context.inventoryPositionRevision,
          recipeId: recipe.id,
          recipeRevision: recipe.revision,
        },
        `${this.intent}:recipe`,
      );
      await this.load();
    } catch (error) {
      if (this.active) {
        this.setState({
          kind: "editing",
          context,
          draft,
          message: productionError(error),
          discard: false,
        });
      }
    }
  }
  async submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (this.state.kind !== "editing") {
      return;
    }
    const { context, draft } = this.state;
    try {
      const recipe = context.recipes.find(
        recipeMatches.bind(null, draft.recipe),
      );
      if (recipe === undefined) {
        throw new Error(productionText().linkRecipeFirst);
      }
      const quantity = parseInventoryQuantityText(
        draft.quantity,
        recipe.yield.unit,
      );
      const neededBy = neededByTimestamp(draft.neededBy);
      if (context.demand.kind !== "ready") {
        throw new Error(productionText().setUpFirst);
      }
      const submission: ProductionSubmission<InventoryProductionCreation> = {
        idempotencyKey: `production:${crypto.randomUUID()}`,
        body: {
          kind: "create",
          requestedAt: this.requestedAt,
          merchantRevision: context.merchantRevision,
          listRevision: context.demand.listRevision,
          positionId: context.inventoryPositionId,
          positionRevision: context.inventoryPositionRevision,
          inventoryItemId: context.inventoryItemId,
          locationId: context.locationId,
          recipeId: recipe.id,
          recipeRevision: recipe.revision,
          quantity,
          neededBy,
        },
      };
      storeProductionSubmission(this.scope(), submission);
      await this.sendSubmission(submission);
    } catch (error) {
      if (this.active) {
        this.setState({
          kind: "editing",
          context,
          draft,
          message: productionError(error),
          discard: false,
        });
      }
    }
  }
  async retrySubmission() {
    if (this.state.kind === "uncertain") {
      await this.sendSubmission(this.state.submission);
    }
  }
  private async sendSubmission(
    submission: ProductionSubmission<InventoryProductionCreation>,
  ) {
    this.setState({
      kind: "submitting",
      submission,
      message: productionText().checking,
    });
    try {
      const response = await this.props.mutate(
        productionPath(this.props.organisationId),
        submission.body,
        { kind: "prepared", idempotencyKey: submission.idempotencyKey },
      );
      const requestId = productionReceipt(response);
      if (requestId !== `production_request_${submission.idempotencyKey}`) {
        throw new Error(productionText().receiptMismatch);
      }
      clearProductionSubmission(this.scope());
      this.dirty = false;
      if (this.active) {
        this.setState({ kind: "requested" });
      }
    } catch (error) {
      if (
        productionFailure(error) === "rejected" &&
        submission.body.kind === "create"
      ) {
        try {
          clearProductionSubmission(this.scope());
          await this.loadContext(creationDraft(submission.body));
          if (this.active && this.state.kind === "editing") {
            this.setState({
              kind: "editing",
              context: this.state.context,
              draft: this.state.draft,
              discard: false,
              message: productionError(error),
            });
          }
          return;
        } catch {
          // A retained submission must remain recoverable before another command is allowed.
        }
      }
      if (this.active) {
        this.setState({
          kind: "uncertain",
          submission,
          message: productionError(error),
        });
      }
    }
  }
  render(): React.ReactNode {
    const state = this.state;
    const recipe =
      state.kind === "editing" ||
      state.kind === "refreshing" ||
      state.kind === "saving"
        ? state.context.recipes.find(
            recipeMatches.bind(null, state.draft.recipe),
          )
        : undefined;
    const linking =
      (state.kind === "editing" ||
        state.kind === "refreshing" ||
        state.kind === "saving") &&
      state.context.recipes.length === 0;
    const language = portalLanguage();
    const text = STOCK_MESSAGES[language];
    const words = text.production;
    const commerce = COMMERCE_MESSAGES[language];
    const title = linking ? text.linkRecipe : text.requestProduction;
    return (
      <dialog
        ref={this.dialog}
        className="stock-dialog"
        aria-labelledby="production-request-heading"
        onCancel={cancelDialog.bind(null, this.close.bind(this))}
      >
        <DialogHeading
          id="production-request-heading"
          title={title}
          close={this.close.bind(this)}
        />
        {state.kind === "loading" && (
          <div className="stock-dialog-body" role="status">
            {words.loading}
          </div>
        )}
        {state.kind === "failed" && (
          <StockDialogRetry
            message={state.message}
            close={this.close.bind(this)}
            retry={this.restore.bind(this)}
          />
        )}
        {(state.kind === "uncertain" || state.kind === "submitting") && (
          <>
            <div className="stock-dialog-body">
              <p role={state.kind === "uncertain" ? "alert" : "status"}>
                {state.message}
              </p>
              <p>{words.savedInTab}</p>
            </div>
            <footer className="stock-dialog-actions">
              <button
                type="button"
                disabled={state.kind === "submitting"}
                onClick={this.close.bind(this)}
              >
                {COMMON_MESSAGES[language].close}
              </button>
              <button
                type="button"
                className="connection-primary-action"
                disabled={state.kind === "submitting"}
                onClick={this.retrySubmission.bind(this)}
              >
                {state.kind === "submitting"
                  ? words.checkingShort
                  : words.checkResult}
              </button>
            </footer>
          </>
        )}
        {state.kind === "requested" && (
          <StockDialogDone close={this.close.bind(this)}>
            <p role="status">{words.requested}</p>
            <Link to={this.props.requestsHref}>
              {words.openKitchenRequests}
            </Link>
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
                label={words.productionItem}
                name={state.context.itemName}
                detail={words.finishedProduct}
              >
                {recipe !== undefined && (
                  <dl>
                    <div>
                      <dt>{words.recipeYield}</dt>
                      <dd>
                        {formatProductionQuantity(
                          commerce.quantity,
                          recipe.yield.amount / 10 ** recipe.yield.scale,
                          recipe.yield.unit,
                        )}
                      </dd>
                    </div>
                  </dl>
                )}
              </StockDialogContext>
              {state.context.demand.kind === "inactive" && (
                <div className="stock-dialog-notice stock-dialog-setup">
                  <div>
                    <strong>{words.enableRequests}</strong>
                    <p>
                      {this.props.canManage
                        ? words.setUpOnce
                        : words.adminCanEnable}
                    </p>
                  </div>
                  {this.props.canManage && (
                    <button
                      type="button"
                      onClick={this.setup.bind(this)}
                      disabled={state.kind !== "editing"}
                    >
                      {words.setUpRequests}
                    </button>
                  )}
                </div>
              )}
              {state.context.demand.kind === "unavailable" && (
                <p className="stock-dialog-notice" role="alert">
                  {words.notLoadedRefresh}
                </p>
              )}
              {state.context.recipes.length === 0 ? (
                <div className="stock-dialog-link-recipe">
                  <p>{words.chooseStocked}</p>
                  {state.context.linkableRecipes.length === 0 ? (
                    <p>{words.noCompatible}</p>
                  ) : (
                    <>
                      <label>
                        {words.recipeToLink}
                        <Select.Root
                          name="recipe"
                          items={state.context.linkableRecipes.map(
                            recipeItem.bind(null, words),
                          )}
                          disabled={state.kind !== "editing"}
                          value={state.draft.recipe}
                          onValueChange={this.editRecipe.bind(this)}
                        >
                          <Select.Trigger>
                            <Select.Value />
                          </Select.Trigger>
                          <Select.Popup>
                            {state.context.linkableRecipes.map(
                              recipeOption.bind(null, words),
                            )}
                          </Select.Popup>
                        </Select.Root>
                      </label>
                    </>
                  )}
                </div>
              ) : (
                <>
                  <fieldset
                    className="stock-dialog-fields"
                    disabled={state.kind !== "editing"}
                  >
                    <label className="stock-dialog-full-width">
                      {words.recipe}
                      <Select.Root
                        name="recipe"
                        items={state.context.recipes.map(
                          recipeItem.bind(null, words),
                        )}
                        value={state.draft.recipe}
                        onValueChange={this.editRecipe.bind(this)}
                        required
                      >
                        <Select.Trigger>
                          <Select.Value />
                        </Select.Trigger>
                        <Select.Popup>
                          {state.context.recipes.map(
                            recipeOption.bind(null, words),
                          )}
                        </Select.Popup>
                      </Select.Root>
                    </label>
                    <label>
                      {commerce.withUnit(
                        words.quantityToProduce,
                        recipe === undefined
                          ? ""
                          : commerce.unitName(recipe.yield.unit),
                      )}
                      <input
                        name="quantity"
                        type="number"
                        inputMode="decimal"
                        required
                        min={recipe?.yield.unit === "each" ? 1 : 0.000001}
                        step={recipe?.yield.unit === "each" ? 1 : "any"}
                        autoFocus
                        value={state.draft.quantity}
                        onChange={this.edit.bind(this)}
                      />
                    </label>
                    <label>
                      {words.neededBy}
                      <input
                        name="neededBy"
                        type="date"
                        required
                        min={neededByDateInput(new Date())}
                        value={state.draft.neededBy}
                        onChange={this.edit.bind(this)}
                      />
                    </label>
                  </fieldset>
                  {recipe !== undefined && (
                    <table className="stock-dialog-ingredients">
                      <caption>{words.ingredientsCaption}</caption>
                      <thead>
                        <tr>
                          <th scope="col">{words.ingredient}</th>
                          <th scope="col">{words.needed}</th>
                          <th scope="col">{text.columns.available}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {recipe.inputs.map(
                          ingredientReview.bind(
                            null,
                            words,
                            commerce.quantity,
                            recipe,
                            state.draft.quantity,
                          ),
                        )}
                      </tbody>
                    </table>
                  )}
                  <p className="stock-footnote">{words.footnote}</p>
                </>
              )}
              {state.message !== null && (
                <div className="stock-dialog-notice">
                  <p role="alert">{state.message}</p>
                  <button type="button" onClick={this.load.bind(this)}>
                    {words.refreshAndReview}
                  </button>
                </div>
              )}
            </div>
            <footer className="stock-dialog-actions">
              <StockDialogCancel
                discard={state.discard}
                discardChanges={this.leave.bind(this)}
                close={this.close.bind(this)}
              />
              {linking ? (
                <button
                  type="button"
                  className="connection-primary-action"
                  disabled={
                    state.kind !== "editing" ||
                    state.context.linkableRecipes.length === 0
                  }
                  onClick={this.linkRecipe.bind(this)}
                >
                  {words.linkRecipe}
                  {state.kind === "saving" ? "…" : ""}
                </button>
              ) : (
                <button
                  type="submit"
                  className="connection-primary-action"
                  disabled={
                    state.kind !== "editing" ||
                    state.context.demand.kind !== "ready"
                  }
                >
                  {words.createRequest}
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

type RequestsProps = Readonly<{
  userId: string;
  canManage: boolean;
  organisationId: string;
  canOperate: boolean;
  productsHref: string;
  mutate: CommerceMutationTransport;
}>;

type RequestsWork =
  | Readonly<{ kind: "idle" }>
  | Readonly<{ kind: "loading"; cursor: string | null }>
  | Readonly<{ kind: "acting"; requestId: string }>
  | Readonly<{ kind: "retry"; cursor: string | null; message: string }>
  | Readonly<{
      kind: "pending";
      requestId: string;
      submission: ProductionSubmission<InventoryProductionTransition>;
    }>
  | Readonly<{ kind: "settled"; requestId: string }>;

type RequestsState =
  | Readonly<{ kind: "loading" }>
  | Readonly<{ kind: "failed"; message: string }>
  | Readonly<{
      kind: "ready";
      demand: InventoryProductionContext["demand"];
      work: RequestsWork;
      continuation: "current" | "restart_required";
      message: string | null;
    }>;

export class InventoryProductionRequestsPage extends React.Component<
  RequestsProps,
  RequestsState
> {
  state: RequestsState = { kind: "loading" };
  private active = true;
  private search = window.location.search;
  componentDidMount() {
    void this.load();
  }
  componentDidUpdate() {
    // A plan link changes the location filter in the address only.
    if (window.location.search === this.search) {
      return;
    }
    this.search = window.location.search;
    void this.load();
  }
  componentWillUnmount() {
    this.active = false;
  }
  async load(cursor: string | null = null) {
    const previous = this.state.kind === "ready" ? this.state : null;
    if (
      previous !== null &&
      previous.work.kind !== "idle" &&
      previous.work.kind !== "retry"
    ) {
      return;
    }
    if (previous !== null) {
      this.setState({
        kind: "ready",
        demand: previous.demand,
        continuation: previous.continuation,
        work: { kind: "loading", cursor },
        message: null,
      });
    }
    try {
      const raw = await readProductionRequests(
        this.props.organisationId,
        cursor,
      );
      if (!isRecord(raw) || raw.ok !== true) {
        throw new Error(requestsText().unavailable);
      }
      const page = parseProductionDemand(raw.demand);
      if (page.kind === "unavailable") {
        throw new Error(requestsText().unavailable);
      }
      let demand: InventoryProductionContext["demand"] = page;
      if (cursor !== null) {
        if (
          previous?.demand.kind !== "ready" ||
          page.kind !== "ready" ||
          previous.demand.merchantRevision !== page.merchantRevision
        ) {
          throw new ControlApiError(
            requestsText().changedWhileLoading,
            "production_cursor_stale",
          );
        }
        demand = {
          kind: "ready",
          merchantRevision: page.merchantRevision,
          listRevision: page.listRevision,
          requests: [...previous.demand.requests, ...page.requests],
          invalidRequests: [
            ...previous.demand.invalidRequests,
            ...page.invalidRequests,
          ],
          nextCursor: page.nextCursor,
        };
      }
      if (this.active) {
        this.setState({
          kind: "ready",
          demand,
          continuation: "current",
          work: { kind: "idle" },
          message: null,
        });
      }
    } catch (error) {
      if (!this.active) {
        return;
      }
      if (previous === null) {
        this.setState({ kind: "failed", message: productionError(error) });
        return;
      }
      const stale =
        error instanceof ControlApiError &&
        error.kind === "production_cursor_stale";
      this.setState({
        kind: "ready",
        demand: previous.demand,
        continuation: stale ? "restart_required" : previous.continuation,
        work: stale
          ? { kind: "idle" }
          : { kind: "retry", cursor, message: productionError(error) },
        message: null,
      });
    }
  }
  loadMore() {
    if (
      this.state.kind === "ready" &&
      this.state.work.kind === "idle" &&
      this.state.continuation === "current" &&
      this.state.demand.kind === "ready" &&
      this.state.demand.nextCursor !== null
    ) {
      void this.load(this.state.demand.nextCursor);
    }
  }
  retryLoad() {
    if (this.state.kind === "ready" && this.state.work.kind === "retry") {
      void this.load(this.state.work.cursor);
    }
  }
  private scope(
    requestId: string,
  ): ProductionSubmissionScope & { kind: "transition" } {
    return {
      userId: this.props.userId,
      organisationId: this.props.organisationId,
      kind: "transition",
      targetId: requestId,
    };
  }
  async setup() {
    if (this.state.kind !== "ready" || this.state.work.kind !== "idle") {
      return;
    }
    const { demand, continuation } = this.state;
    this.setState({
      kind: "ready",
      demand,
      continuation,
      work: { kind: "acting", requestId: "setup" },
      message: null,
    });
    try {
      await this.props.mutate(
        productionPath(this.props.organisationId),
        { kind: "setup" },
        `production:setup:${crypto.randomUUID()}`,
      );
      const raw = await readAllProductionRequests(this.props.organisationId);
      if (!isRecord(raw) || raw.ok !== true) {
        throw new Error(requestsText().unavailable);
      }
      const updated = parseProductionDemand(raw.demand);
      if (this.active) {
        this.setState({
          kind: "ready",
          demand: updated,
          continuation: "current",
          work: { kind: "idle" },
          message: null,
        });
      }
    } catch (error) {
      if (this.active) {
        this.setState({
          kind: "ready",
          demand,
          continuation,
          work: { kind: "idle" },
          message: productionError(error),
        });
      }
    }
  }
  async advance(request: InventoryProductionRequest) {
    if (
      this.state.kind !== "ready" ||
      (this.state.work.kind !== "idle" && this.state.work.kind !== "retry")
    ) {
      return;
    }
    const { demand, continuation } = this.state;
    this.setState({
      kind: "ready",
      demand,
      continuation,
      work: { kind: "acting", requestId: request.id },
      message: null,
    });
    try {
      const pending = readProductionSubmission(this.scope(request.id));
      if (pending !== null) {
        await this.sendTransition(request.id, pending);
        return;
      }
      const updated = await this.readRequest(request.id);
      const target = updated.requests[0];
      if (
        target === undefined ||
        target.id !== request.id ||
        target.revision !== request.revision ||
        target.status !== request.status ||
        target.status === "scheduled"
      ) {
        throw new Error(requestsText().requestChanged);
      }
      const submission: ProductionSubmission<InventoryProductionTransition> = {
        idempotencyKey: `production:${crypto.randomUUID()}`,
        body: {
          kind: target.status === "requested" ? "accept" : "schedule",
          requestedAt: new Date().toISOString(),
          merchantRevision: updated.merchantRevision,
          listRevision: updated.listRevision,
          requestId: target.id,
          requestRevision: target.revision,
          recipeId: target.recipeId,
          recipeRevision: target.recipeRevision,
          locationId: target.locationId,
          quantity: target.quantity,
          neededBy: target.neededBy,
        },
      };
      storeProductionSubmission(this.scope(request.id), submission);
      await this.sendTransition(request.id, submission);
    } catch (error) {
      if (this.active) {
        this.setState({
          kind: "ready",
          demand,
          continuation,
          work: { kind: "idle" },
          message: productionError(error),
        });
      }
    }
  }
  async retryAction() {
    if (this.state.kind !== "ready") {
      return;
    }
    if (this.state.work.kind === "pending") {
      await this.sendTransition(
        this.state.work.requestId,
        this.state.work.submission,
      );
    } else if (this.state.work.kind === "settled") {
      await this.refreshRequest(this.state.work.requestId);
    }
  }
  private async sendTransition(
    id: string,
    submission: ProductionSubmission<InventoryProductionTransition>,
  ) {
    if (this.state.kind !== "ready") {
      return;
    }
    const { demand, continuation } = this.state;
    this.setState({
      kind: "ready",
      demand,
      continuation,
      work: { kind: "acting", requestId: id },
      message: null,
    });
    try {
      const response = await this.props.mutate(
        productionPath(this.props.organisationId),
        submission.body,
        { kind: "prepared", idempotencyKey: submission.idempotencyKey },
      );
      if (productionReceipt(response) !== id) {
        throw new Error(productionText().receiptMismatch);
      }
      clearProductionSubmission(this.scope(id));
    } catch (error) {
      if (productionFailure(error) === "rejected") {
        try {
          clearProductionSubmission(this.scope(id));
          if (this.active) {
            this.setState({
              kind: "ready",
              demand,
              continuation: "restart_required",
              work: { kind: "idle" },
              message: productionError(error),
            });
          }
          return;
        } catch {
          // Preserve recovery when browser storage cannot be cleared.
        }
      }
      if (this.active) {
        this.setState({
          kind: "ready",
          demand,
          continuation,
          work: { kind: "pending", requestId: id, submission },
          message: productionError(error),
        });
      }
      return;
    }
    await this.refreshRequest(id);
  }
  private async readRequest(
    id: string,
  ): Promise<Variant<InventoryProductionContext["demand"], "ready">> {
    const raw = await readProductionRequest(this.props.organisationId, id);
    if (!isRecord(raw) || raw.ok !== true) {
      throw new Error(requestsText().notReloaded);
    }
    const updated = parseProductionDemand(raw.demand);
    if (
      updated.kind !== "ready" ||
      updated.requests.length !== 1 ||
      updated.requests[0]?.id !== id
    ) {
      throw new Error(requestsText().notReloaded);
    }
    return updated;
  }
  private async refreshRequest(id: string) {
    if (this.state.kind !== "ready") {
      return;
    }
    const { demand } = this.state;
    this.setState({
      kind: "ready",
      demand,
      continuation: "restart_required",
      work: { kind: "acting", requestId: id },
      message: null,
    });
    try {
      const updated = await this.readRequest(id);
      const target = updated.requests[0];
      if (target === undefined || demand.kind !== "ready") {
        throw new Error(requestsText().notReloaded);
      }
      if (this.active) {
        this.setState({
          kind: "ready",
          demand: {
            kind: "ready",
            merchantRevision: updated.merchantRevision,
            listRevision: updated.listRevision,
            requests: demand.requests.map(
              replaceProductionRequest.bind(null, target),
            ),
            invalidRequests: demand.invalidRequests,
            nextCursor: demand.nextCursor,
          },
          continuation: "restart_required",
          work: { kind: "idle" },
          message: null,
        });
      }
    } catch (error) {
      if (this.active) {
        this.setState({
          kind: "ready",
          demand,
          continuation: "restart_required",
          work: { kind: "settled", requestId: id },
          message: requestsText().acceptedThen(productionError(error)),
        });
      }
    }
  }
  /** One row: the product, the quantity and the date, then its state and actions. */
  renderRequest(
    text: StockText["requests"],
    quantity: QuantityText,
    request: InventoryProductionRequest,
  ): React.ReactNode {
    return (
      <li key={request.id} className="stock-production-request">
        <RequestPhoto itemId={request.itemId} name={request.name} />
        <div className="stock-production-request-main">
          <h3>{request.name}</h3>
          <p>
            {[
              formatProductionQuantity(
                quantity,
                request.quantity.amount / 10 ** request.quantity.scale,
                request.quantity.unit,
              ),
              text.needed(formatNeededBy(request.neededBy)),
              ...request.batches.map(completedBatch.bind(null, quantity)),
            ].join(" · ")}
          </p>
        </div>
        <div className="stock-production-request-actions">
          <StatusChip status={productionRequestStatus(text, request.status)} />
          <Link
            className="stock-production-request-link"
            aria-label={text.stockOf(request.name)}
            to={`${this.props.productsHref}?inventoryItem=${encodeURIComponent(request.itemId)}`}
          >
            {text.stock}
          </Link>
          {this.props.canOperate && request.status !== "scheduled" && (
            <button
              type="button"
              className="connection-primary-action"
              disabled={
                this.state.kind !== "ready" ||
                (this.state.work.kind !== "idle" &&
                  this.state.work.kind !== "retry")
              }
              onClick={this.advance.bind(this, request)}
            >
              {request.status === "requested"
                ? text.accept
                : text.markScheduled}
            </button>
          )}
        </div>
      </li>
    );
  }
  render(): React.ReactNode {
    const state = this.state;
    const language = portalLanguage();
    const text = STOCK_MESSAGES[language].requests;
    if (state.kind === "loading") {
      return <p role="status">{text.loading}</p>;
    }
    if (state.kind === "failed") {
      return (
        <div>
          <p role="alert">{state.message}</p>
          <button onClick={this.load.bind(this, null)}>
            {COMMON_MESSAGES[language].tryAgain}
          </button>
        </div>
      );
    }
    const requests = state.demand.kind === "ready" ? state.demand.requests : [];
    const locationId = selectedLocation();
    return (
      <section className="stock-page">
        {state.demand.kind === "ready" &&
          (locationId === null ? (
            planLocations(requests).length > 0 && (
              <nav
                className="production-plan-locations"
                aria-label={text.plans}
              >
                {planLocations(requests).map(planLocationLink.bind(null, text))}
              </nav>
            )
          ) : (
            <ProductionPlanPanel
              organisationId={this.props.organisationId}
              locationId={locationId}
              locationName={
                requests.find((request) => request.locationId === locationId)
                  ?.locationName ?? text.thisLocation
              }
              requests={requests.filter(waitsAtLocation.bind(null, locationId))}
              settledRequestIds={requests
                .filter(settledAtLocation.bind(null, locationId))
                .map(requestIdentity)}
              canOperate={this.props.canOperate}
              canManage={this.props.canManage}
              mutate={this.props.mutate}
              onAccepted={this.load.bind(this, null)}
            />
          ))}
        {state.demand.kind === "inactive" && (
          <div>
            <p>{text.notSetUp}</p>
            {this.props.canManage && (
              <button
                disabled={state.work.kind !== "idle"}
                onClick={this.setup.bind(this)}
              >
                {text.setUp}
              </button>
            )}
          </div>
        )}
        {state.demand.kind === "unavailable" && (
          <p role="alert">{text.notLoaded}</p>
        )}
        {state.demand.kind === "ready" &&
          state.demand.invalidRequests.length > 0 && (
            <div role="alert">
              <p>{text.needCorrection}</p>
              <ul>{state.demand.invalidRequests.map(invalidRequestNotice)}</ul>
            </div>
          )}
        {state.demand.kind === "ready" &&
          (requests.length === 0 ? (
            <EmptyState title={text.empty} description={text.emptyDetail} />
          ) : (
            <ul className="stock-production-requests">
              {requests.map(
                this.renderRequest.bind(
                  this,
                  text,
                  COMMERCE_MESSAGES[language].quantity,
                ),
              )}
            </ul>
          ))}
        {state.continuation === "restart_required" && (
          <div>
            <p role="status">{text.changed}</p>
            <button
              type="button"
              disabled={
                state.work.kind !== "idle" && state.work.kind !== "retry"
              }
              onClick={this.load.bind(this, null)}
            >
              {text.refresh}
            </button>
          </div>
        )}
        {state.work.kind === "retry" && (
          <div>
            <p role="alert">{state.work.message}</p>
            <button type="button" onClick={this.retryLoad.bind(this)}>
              {state.work.cursor === null ? text.retryRefresh : text.retryMore}
            </button>
          </div>
        )}
        {(state.work.kind === "idle" || state.work.kind === "loading") &&
          state.continuation === "current" &&
          state.demand.kind === "ready" &&
          state.demand.nextCursor !== null && (
            <button
              type="button"
              disabled={state.work.kind === "loading"}
              onClick={this.loadMore.bind(this)}
            >
              {state.work.kind === "loading" ? text.loadingMore : text.loadMore}
            </button>
          )}
        {state.work.kind === "loading" && state.work.cursor === null && (
          <p role="status">{text.refreshing}</p>
        )}
        {(state.work.kind === "pending" || state.work.kind === "settled") && (
          <button type="button" onClick={this.retryAction.bind(this)}>
            {state.work.kind === "pending"
              ? text.checkUpdate
              : text.reloadAccepted}
          </button>
        )}
        {state.message !== null && <p role="alert">{state.message}</p>}
      </section>
    );
  }
}

type QuantityText = (typeof COMMERCE_MESSAGES)["en"]["quantity"];

function productionText(): StockText["production"] {
  return STOCK_MESSAGES[portalLanguage()].production;
}

function requestsText(): StockText["requests"] {
  return STOCK_MESSAGES[portalLanguage()].requests;
}

function productionRequestStatus(
  text: StockText["requests"],
  status: InventoryProductionRequest["status"],
): StatusChipStatus {
  switch (status) {
    case "requested":
      return { kind: "warning", label: text.status.requested };
    case "accepted":
      return { kind: "info", label: text.status.accepted };
    case "scheduled":
      return { kind: "success", label: text.status.scheduled };
    default:
      return assertNever(status, "Unknown production request status");
  }
}

function productionError(error: unknown): string {
  return error instanceof Error ? error.message : productionText().failed;
}

function recipeMatches(id: string, recipe: InventoryProductionRecipe): boolean {
  return recipe.id === id;
}

function recipeItem(
  words: StockText["production"],
  recipe: InventoryProductionRecipe,
) {
  return {
    value: recipe.id,
    label: words.recipeRevision(recipe.name, recipe.revision),
  };
}

function recipeOption(
  words: StockText["production"],
  recipe: InventoryProductionRecipe,
) {
  return (
    <Select.Item key={recipe.id} value={recipe.id}>
      {words.recipeRevision(recipe.name, recipe.revision)}
    </Select.Item>
  );
}

/** A confirmed batch and what it made, as the request row shows it. */
function completedBatch(
  quantity: QuantityText,
  batch: InventoryProductionRequest["batches"][number],
): string {
  return productionText().made(
    formatProductionQuantity(
      quantity,
      batch.actualYield.amount / 10 ** batch.actualYield.scale,
      batch.actualYield.unit,
    ),
  );
}

function ingredientReview(
  words: StockText["production"],
  quantity: QuantityText,
  recipe: InventoryProductionRecipe,
  requested: string,
  input: InventoryProductionRecipe["inputs"][number],
) {
  const batches =
    requested.trim() === ""
      ? NaN
      : Math.ceil(
          Number(requested) / (recipe.yield.amount / 10 ** recipe.yield.scale),
        );
  const required =
    (input.quantity.amount / 10 ** input.quantity.scale) * batches;
  const available =
    input.available === null
      ? null
      : input.available.amount / 10 ** input.available.scale;
  const compatible =
    input.available !== null && input.available.unit === input.quantity.unit;
  const shortage =
    Number.isFinite(required) &&
    (!compatible || available === null || available < required);
  return (
    <tr key={input.name}>
      <th scope="row">{input.name}</th>
      <td>
        {Number.isFinite(required)
          ? formatProductionQuantity(quantity, required, input.quantity.unit)
          : "—"}
      </td>
      <td>
        <span className="stock-dialog-availability" data-shortage={shortage}>
          {input.available === null
            ? words.unknown
            : formatProductionQuantity(
                quantity,
                input.available.amount / 10 ** input.available.scale,
                input.available.unit,
              )}
          {shortage && (
            <small>{compatible ? words.short : words.checkStock}</small>
          )}
        </span>
      </td>
    </tr>
  );
}

function formatProductionQuantity(
  quantity: QuantityText,
  amount: number,
  unit: Quantity["unit"],
): string {
  return quantity(
    amount.toLocaleString("en-US", { maximumFractionDigits: 6 }),
    unit,
  );
}

function selectedLocation(): string | null {
  return new URLSearchParams(window.location.search).get("location");
}

/** The locations whose requests wait for acceptance, for the plan links. */
function planLocations(
  requests: readonly InventoryProductionRequest[],
): [id: string, name: string][] {
  const locations = new Map<string, string>();
  for (const request of requests) {
    if (request.status === "requested") {
      locations.set(request.locationId, request.locationName);
    }
  }
  return [...locations].sort(([, a], [, b]) => a.localeCompare(b));
}

function planLocationLink(
  text: StockText["requests"],
  [id, name]: [string, string],
): React.ReactNode {
  return (
    <Link key={id} to={`?location=${encodeURIComponent(id)}`}>
      {text.planFor(name)}
    </Link>
  );
}

function waitsAtLocation(
  locationId: string,
  request: InventoryProductionRequest,
): boolean {
  return request.status === "requested" && request.locationId === locationId;
}

function settledAtLocation(
  locationId: string,
  request: InventoryProductionRequest,
): boolean {
  return request.status !== "requested" && request.locationId === locationId;
}

function requestIdentity(request: InventoryProductionRequest): string {
  return request.id;
}

function replaceProductionRequest(
  updated: InventoryProductionRequest,
  current: InventoryProductionRequest,
): InventoryProductionRequest {
  return current.id === updated.id ? updated : current;
}

function creationDraft(body: InventoryProductionCreation): Draft {
  return {
    recipe: body.recipeId,
    quantity: String(body.quantity.amount / 10 ** body.quantity.scale),
    neededBy: neededByDateInput(new Date(body.neededBy)),
  };
}

function invalidRequestNotice(request: {
  id: string;
  message: string;
}): React.ReactNode {
  return (
    <li key={request.id}>
      <code>{request.id}</code> — {request.message}
    </li>
  );
}

/** The photo of the product that a request makes, when it has one. */
function RequestPhoto(
  props: Readonly<{ itemId: string; name: string }>,
): React.ReactNode {
  const photo = usePagePhotos().byInventoryItem.get(props.itemId);
  return photo === undefined ? null : (
    <ProductThumb title={props.name} imageUrl={photo} size="row" />
  );
}
