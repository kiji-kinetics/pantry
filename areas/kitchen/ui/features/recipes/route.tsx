import React from "react";
import { Link, useBlocker } from "react-router";
import { DraftLeaveDialog } from "@kiji-kinetics/collaboration/portal/draft-leave-dialog";
import type { RecipeRevision } from "@kiji-kinetics/commerce-contracts";
import {
  parseRecipeCollection,
  type RecipeCollection,
} from "@kiji-kinetics/kitchen-control-api";
import {
  calculateBakeryCostsAndMargins,
  parseCostsOverview,
  type CalculatedRecipeCost,
} from "@kiji-kinetics/kitchen-control-api";
import { controlRead } from "@kiji-kinetics/control/portal/control-client";
import type { Language } from "@kiji-kinetics/std/language";
import { COMMON_MESSAGES } from "@kiji-kinetics/ui/common-messages";
import { formatMoneyMinor } from "@kiji-kinetics/ui/formatting";
import { useLanguage } from "@kiji-kinetics/ui/language";
import { workspacePageText } from "@kiji-kinetics/ui/page-names";
import { costsPath } from "../costs/api";
import { recordHref } from "../costs/costs-address";
import { COST_UNIT_NAMES } from "../costs/costs-messages";
import {
  recipesPath,
  quantityText,
  recipeError,
  type RecipeMutation,
} from "./api";
import { PageSkeleton, RecoverableError } from "@kiji-kinetics/ui/page-components";
import { DetailLinks, SideDrawer } from "@kiji-kinetics/ui/index";
import { RecipeEditor } from "./editor";
import { RECIPES_MESSAGES, type RecipesText } from "./recipes-messages";
import { ProductThumb } from "@kiji-kinetics/ui/index";
import "./styles.css";
import type { Variant } from "@kiji-kinetics/type-utils";

type Props = Readonly<{
  organisationId: string;
  canEdit: boolean;
  mutate: RecipeMutation;
  costsHref?: string;
}>;
type WorkspaceProps = Props & Readonly<{ language: Language }>;
type State =
  | { kind: "loading" }
  | { kind: "failed"; message: string }
  | {
      kind: "ready";
      collection: RecipeCollection;
      recipeCosts: ReadonlyMap<string, CalculatedRecipeCost>;
      /** The photo of the product that a recipe makes, by recipe. */
      recipePhotos: ReadonlyMap<string, string>;
      currency: string;
      query: string;
      selected: RecipeRevision | null;
      editor: "closed" | "open";
      notice: string;
    };

class RecipesWorkspace extends React.Component<WorkspaceProps, State> {
  state: State = { kind: "loading" };
  private get text(): RecipesText {
    return RECIPES_MESSAGES[this.props.language];
  }
  private mounted = false;
  readonly editorRef = React.createRef<RecipeEditor>();
  hasUnsavedChanges(): boolean {
    return this.editorRef.current?.hasUnsavedChanges() ?? false;
  }
  componentDidMount(): void {
    this.mounted = true;
    void this.load();
  }
  componentWillUnmount(): void {
    this.mounted = false;
  }
  private async load(): Promise<void> {
    // A link from Costs & margins names the recipe of the first view.
    const first = this.state.kind === "loading";
    this.setState({ kind: "loading" });
    try {
      const [rawRecipes, rawCosts] = await Promise.all([
        controlRead(recipesPath(this.props.organisationId)),
        controlRead(costsPath(this.props.organisationId)).catch(() => null),
      ]);
      const collection = parseRecipeCollection(rawRecipes);
      let currency = "JPY";
      const recipeCosts = new Map<string, CalculatedRecipeCost>();
      const recipePhotos = new Map<string, string>();
      if (rawCosts !== null) {
        try {
          const overview = parseCostsOverview(rawCosts);
          currency = overview.currency;
          const calculated = calculateBakeryCostsAndMargins({ overview });
          for (const entry of calculated.recipes) {
            recipeCosts.set(entry.recipeId, entry);
          }
          // A recipe has no photo of its own: it shows its product's photo.
          for (const product of overview.products) {
            const photo = product.imageUrl ?? null;
            if (
              product.recipeId !== null &&
              photo !== null &&
              !recipePhotos.has(product.recipeId)
            )
              recipePhotos.set(product.recipeId, photo);
          }
        } catch {
          // Keep recipes available even when cost terms are not ready.
        }
      }
      if (this.mounted)
        this.setState({
          kind: "ready",
          collection,
          recipeCosts,
          recipePhotos,
          currency,
          query: "",
          selected: first ? recipeFromAddress(collection) : null,
          editor: "closed",
          notice: "",
        });
    } catch (error) {
      if (this.mounted)
        this.setState({ kind: "failed", message: recipeError(error) });
    }
  }
  private search(event: React.ChangeEvent<HTMLInputElement>): void {
    if (this.state.kind === "ready")
      this.setState(
        readyState(
          this.state,
          this.state.collection,
          event.currentTarget.value,
          this.state.selected,
          "closed",
          "",
        ),
      );
  }
  private select(recipe: RecipeRevision): void {
    if (this.state.kind === "ready")
      this.setState(
        readyState(
          this.state,
          this.state.collection,
          this.state.query,
          recipe,
          "closed",
          "",
        ),
      );
  }
  private create(): void {
    if (this.state.kind === "ready")
      this.setState(
        readyState(
          this.state,
          this.state.collection,
          this.state.query,
          null,
          "open",
          "",
        ),
      );
  }
  private edit(): void {
    if (this.state.kind === "ready")
      this.setState(
        readyState(
          this.state,
          this.state.collection,
          this.state.query,
          this.state.selected,
          "open",
          "",
        ),
      );
  }
  private close(): void {
    if (this.state.kind === "ready")
      this.setState(
        readyState(
          this.state,
          this.state.collection,
          this.state.query,
          this.state.selected,
          "closed",
          "",
        ),
      );
  }
  private saved(collection: RecipeCollection, recipeId: string): void {
    if (this.state.kind !== "ready") return;
    const selected =
      collection.recipes.find(recipeHasId.bind(null, recipeId)) ?? null;
    this.setState(
      readyState(
        this.state,
        collection,
        this.state.query,
        selected,
        "closed",
        this.text.saved,
      ),
    );
  }
  private itemName(id: string): string {
    if (this.state.kind !== "ready") return id;
    return (
      this.state.collection.items.find(itemHasId.bind(null, id))?.name ?? id
    );
  }
  /** One row: the recipe, its batch, its ingredients and its cost. */
  private row(recipe: RecipeRevision): React.ReactNode {
    const selected =
      this.state.kind === "ready" &&
      this.state.selected?.recipeId === recipe.recipeId;
    const cost =
      this.state.kind === "ready"
        ? this.state.recipeCosts.get(recipe.recipeId)
        : undefined;
    const currency = this.state.kind === "ready" ? this.state.currency : "JPY";
    const text = this.text;
    const units = COST_UNIT_NAMES[this.props.language];
    const facts = [
      recipe.output.kind === "stocked"
        ? text.perBatch(
            quantityText(recipe.output.yieldQuantity),
            units[recipe.output.yieldQuantity.unit],
          )
        : text.madeToOrder,
      text.ingredients(recipe.inputs.length),
      ...(cost !== undefined && cost.missingCostItemIds.length === 0
        ? [
            text.aBatch(formatMoneyMinor(cost.totalBatchCostMinor, currency)),
            text.each(formatMoneyMinor(cost.rawUnitCostMinor, currency)),
          ]
        : []),
    ];
    return (
      <li key={recipe.recipeId}>
        <button
          type="button"
          className="recipe-list-item"
          aria-pressed={selected}
          aria-haspopup="dialog"
          onClick={this.select.bind(this, recipe)}
        >
          <ProductThumb
            title={recipe.name}
            imageUrl={
              this.state.kind === "ready"
                ? this.state.recipePhotos.get(recipe.recipeId)
                : undefined
            }
            size="row"
          />
          <span className="recipe-list-main">
            <strong>{recipe.name}</strong>
            <span>{facts.join(" · ")}</span>
          </span>
          {recipe.lifecycle.state === "active" ? null : (
            <span className="recipe-list-state">
              {text.lifecycle[recipe.lifecycle.state]}
            </span>
          )}
        </button>
      </li>
    );
  }
  private closeDetails(): void {
    if (this.state.kind === "ready")
      this.setState(
        readyState(
          this.state,
          this.state.collection,
          this.state.query,
          null,
          "closed",
          this.state.notice,
        ),
      );
  }
  /**
   * One ingredient of the open recipe. With the costs of the recipe, the line
   * also shows what its quantity costs in a batch.
   */
  private ingredient(
    cost: CalculatedRecipeCost | undefined,
    currency: string,
    input: RecipeRevision["inputs"][number],
  ): React.ReactNode {
    const line = cost?.lines.find(
      (candidate) => candidate.inventoryItemId === input.inventoryItemId,
    );
    return (
      <tr key={input.inventoryItemId}>
        <th scope="row">{this.itemName(input.inventoryItemId)}</th>
        <td>
          {this.text.quantity(
            quantityText(input.quantity),
            COST_UNIT_NAMES[this.props.language][input.quantity.unit],
          )}
        </td>
        {cost === undefined ? null : (
          <td>
            {line === undefined || !line.hasCostTerms
              ? this.text.noPrice
              : formatMoneyMinor(line.costPerBatchMinor, currency)}
          </td>
        )}
      </tr>
    );
  }
  render(): React.ReactNode {
    const state = this.state;
    const text = this.text;
    const units = COST_UNIT_NAMES[this.props.language];
    if (state.kind === "loading") return <PageSkeleton label={text.loading} />;
    if (state.kind === "failed")
      return (
        <RecoverableError
          message={state.message}
          action={
            <button onClick={this.load.bind(this)}>
              {COMMON_MESSAGES[this.props.language].tryAgain}
            </button>
          }
        />
      );
    if (state.editor === "open")
      return (
        <RecipeEditor
          ref={this.editorRef}
          language={this.props.language}
          organisationId={this.props.organisationId}
          collection={state.collection}
          source={state.selected}
          mutate={this.props.mutate}
          saved={this.saved.bind(this)}
          cancel={this.close.bind(this)}
        />
      );
    const visible = state.collection.recipes.filter(
      matchesQuery.bind(null, state.query),
    );
    const selected = state.selected;
    const selectedCost =
      selected === null ? undefined : state.recipeCosts.get(selected.recipeId);
    return (
      <section className="recipes-page" aria-label={text.title}>
        <div className="recipes-toolbar">
          <input
            className="recipes-search"
            type="search"
            aria-label={text.search}
            value={state.query}
            onChange={this.search.bind(this)}
            placeholder={text.search}
          />
          <div className="recipes-toolbar-actions">
            {this.props.costsHref !== undefined && (
              <Link to={this.props.costsHref}>
                {
                  workspacePageText("costs", this.props.language)
                    .navigationLabel
                }
              </Link>
            )}
            <button type="button" onClick={this.load.bind(this)}>
              {text.refresh}
            </button>
            {this.props.canEdit && (
              <button className="primary-button" onClick={this.create.bind(this)}>
                {text.create}
              </button>
            )}
          </div>
        </div>
        <p role="status">{state.notice}</p>
        {visible.length === 0 ? (
          <p>
            {state.collection.recipes.length === 0 ? text.none : text.noMatch}
          </p>
        ) : (
          <ul className="recipe-list">{visible.map(this.row.bind(this))}</ul>
        )}
        <SideDrawer
          open={selected !== null}
          title={selected?.name ?? ""}
          close={this.closeDetails.bind(this)}
          {...(this.props.canEdit
            ? {
                footer: (
                  <button onClick={this.edit.bind(this)}>{text.edit}</button>
                ),
              }
            : {})}
        >
          {selected === null ? null : (
            <div className="side-drawer-body recipe-detail">
              <dl>
                <div>
                  <dt>{text.revision}</dt>
                  <dd>
                    {selected.revision}
                    {selected.lifecycle.state === "active"
                      ? ""
                      : ` · ${text.lifecycle[selected.lifecycle.state]}`}
                  </dd>
                </div>
                <div>
                  <dt>{text.batch}</dt>
                  <dd>
                    {selected.output.kind === "stocked"
                      ? text.batchOf(
                          quantityText(selected.output.yieldQuantity),
                          units[selected.output.yieldQuantity.unit],
                          this.itemName(selected.output.inventoryItemId),
                        )
                      : text.madeToOrder}
                  </dd>
                </div>
              </dl>
              <table>
                <thead>
                  <tr>
                    <th scope="col">{text.ingredient}</th>
                    {/* With the cost column, the short names leave the width
                        to the ingredient; the last row says "One batch". */}
                    <th scope="col">
                      {selectedCost === undefined
                        ? text.quantityPerBatch
                        : text.quantityColumn}
                    </th>
                    {selectedCost === undefined ? null : (
                      <th scope="col">{text.costColumn}</th>
                    )}
                  </tr>
                </thead>
                <tbody>
                  {selected.inputs.map(
                    this.ingredient.bind(this, selectedCost, state.currency),
                  )}
                </tbody>
                {selectedCost === undefined ? null : (
                  <tfoot>
                    <tr>
                      <th scope="row" colSpan={2}>
                        {text.batchTotal}
                      </th>
                      <td>
                        {formatMoneyMinor(
                          selectedCost.totalBatchCostMinor,
                          state.currency,
                        )}
                      </td>
                    </tr>
                  </tfoot>
                )}
              </table>
              {this.props.costsHref === undefined ? null : (
                <DetailLinks
                  links={[
                    {
                      label: text.openCosts,
                      to: recordHref(
                        this.props.costsHref,
                        "recipe",
                        selected.recipeId,
                      ),
                    },
                  ]}
                />
              )}
            </div>
          )}
        </SideDrawer>
      </section>
    );
  }
}

/** The recipe that the address names (`?recipe=`), or null. */
function recipeFromAddress(collection: RecipeCollection): RecipeRevision | null {
  const id = new URLSearchParams(window.location.search).get("recipe");
  return id === null
    ? null
    : (collection.recipes.find(recipeHasId.bind(null, id)) ?? null);
}
function recipeHasId(id: string, recipe: RecipeRevision): boolean {
  return recipe.recipeId === id;
}
function itemHasId(
  id: string,
  item: RecipeCollection["items"][number],
): boolean {
  return item.id === id;
}
function matchesQuery(query: string, recipe: RecipeRevision): boolean {
  return recipe.name
    .toLocaleLowerCase()
    .includes(query.trim().toLocaleLowerCase());
}

function readyState(
  previous: Variant<State, "ready">,
  collection: RecipeCollection,
  query: string,
  selected: RecipeRevision | null,
  editor: "open" | "closed",
  notice: string,
): State {
  return {
    kind: "ready",
    collection,
    recipeCosts: previous.recipeCosts,
    recipePhotos: previous.recipePhotos,
    currency: previous.currency,
    query,
    selected,
    editor,
    notice,
  };
}

export function RecipesPage(props: Props): React.ReactNode {
  const workspace = React.useRef<RecipesWorkspace | null>(null);
  const blocker = useBlocker(hasUnsavedRecipe.bind(null, workspace));
  const language = useLanguage();
  return (
    <>
      <RecipesWorkspace ref={workspace} {...props} language={language} />
      {blocker.state === "blocked" && (
        <DraftLeaveDialog
          blocker={blocker}
          title={RECIPES_MESSAGES[language].leaveRecipe}
        />
      )}
    </>
  );
}
function hasUnsavedRecipe(
  workspace: React.RefObject<RecipesWorkspace | null>,
): boolean {
  return workspace.current?.hasUnsavedChanges() ?? false;
}
