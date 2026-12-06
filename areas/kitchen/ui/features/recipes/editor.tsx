import { isRecord } from "@kiji-kinetics/std";
import { parseMutationResult } from "@kiji-kinetics/commerce-client";
import React from "react";
import type { RecipeRevision } from "@kiji-kinetics/commerce-contracts";
import {
  parseInventoryQuantityText,
  parseRecipeCollection,
  parseRecipeWrite,
  type RecipeCollection,
  type RecipeItem,
  type RecipeWrite,
} from "@kiji-kinetics/kitchen-control-api";
import {
  controlRead,
  ControlApiError,
} from "@kiji-kinetics/control/portal/control-client";
import type { Language } from "@kiji-kinetics/std/language";
import { COMMON_MESSAGES } from "@kiji-kinetics/ui/common-messages";
import { Select } from "@kiji-kinetics/ui/select";
import { COST_UNIT_NAMES } from "../costs/costs-messages";
import { RECIPES_MESSAGES, type RecipesText } from "./recipes-messages";
import {
  recipesPath,
  recipeError,
  quantityText,
  type RecipeMutation,
} from "./api";

type Ingredient = Readonly<{ key: string; itemId: string; amount: string }>;
type Output =
  | { kind: "immediate"; itemId?: never; amount?: never }
  | { kind: "stocked"; itemId: string; amount: string };
type Draft = Readonly<{
  name: string;
  ingredients: readonly Ingredient[];
  output: Output;
}>;
type Submission = Readonly<{ body: RecipeWrite; key: string }>;
type Operation =
  | { kind: "idle" }
  | { kind: "saving"; submission: Submission }
  | { kind: "uncertain"; submission: Submission; message: string }
  | { kind: "failed"; message: string }
  | { kind: "saved"; recipeId: string; message: string };
type Props = Readonly<{
  language: Language;
  organisationId: string;
  collection: RecipeCollection;
  source: RecipeRevision | null;
  mutate: RecipeMutation;
  saved(collection: RecipeCollection, id: string): void;
  cancel(): void;
}>;
type State = { draft: Draft; operation: Operation; dirty: boolean };

export class RecipeEditor extends React.Component<Props, State> {
  state: State = {
    draft: recipeDraft(this.props.source),
    operation: { kind: "idle" },
    dirty: false,
  };
  hasUnsavedChanges(): boolean {
    return this.state.dirty;
  }
  private get text(): RecipesText["editor"] {
    return RECIPES_MESSAGES[this.props.language].editor;
  }
  private unitName(unit: RecipeItem["baseUnit"]): string {
    return COST_UNIT_NAMES[this.props.language][unit];
  }
  private readonly recipeId =
    this.props.source?.recipeId ?? `recipe_${crypto.randomUUID()}`;
  componentDidMount(): void {
    window.addEventListener("beforeunload", this.beforeUnload);
  }
  componentWillUnmount(): void {
    window.removeEventListener("beforeunload", this.beforeUnload);
  }
  private beforeUnload = (event: BeforeUnloadEvent): void => {
    if (this.state.dirty) event.preventDefault();
  };
  private change(draft: Draft): void {
    this.setState({ draft, dirty: true, operation: { kind: "idle" } });
  }
  private name(event: React.ChangeEvent<HTMLInputElement>): void {
    this.change({ ...this.state.draft, name: event.currentTarget.value });
  }
  private add(): void {
    this.change({
      ...this.state.draft,
      ingredients: [...this.state.draft.ingredients, blankIngredient()],
    });
  }
  private remove(key: string): void {
    this.change({
      ...this.state.draft,
      ingredients: this.state.draft.ingredients.filter(
        otherIngredient.bind(null, key),
      ),
    });
  }
  private ingredient(
    key: string,
    field: "itemId" | "amount",
    event: React.ChangeEvent<HTMLInputElement>,
  ): void {
    this.ingredientValue(key, field, event.currentTarget.value);
  }
  private ingredientValue(
    key: string,
    field: "itemId" | "amount",
    value: string | null,
  ): void {
    if (value === null) return;
    this.change({
      ...this.state.draft,
      ingredients: this.state.draft.ingredients.map(
        changeIngredient.bind(null, key, field, value),
      ),
    });
  }
  private outputKind(value: string | null): void {
    if (value === null) return;
    this.change({
      ...this.state.draft,
      output:
        value === "stocked"
          ? { kind: "stocked", itemId: "", amount: "" }
          : { kind: "immediate" },
    });
  }
  private output(
    field: "itemId" | "amount",
    event: React.ChangeEvent<HTMLInputElement>,
  ): void {
    this.outputValue(field, event.currentTarget.value);
  }
  private outputValue(field: "itemId" | "amount", value: string | null): void {
    const output = this.state.draft.output;
    if (output.kind === "stocked" && value !== null)
      this.change({
        ...this.state.draft,
        output: {
          kind: "stocked",
          itemId: field === "itemId" ? value : output.itemId,
          amount: field === "amount" ? value : output.amount,
        },
      });
  }
  private cancel(): void {
    if (!this.state.dirty || window.confirm(this.text.discard))
      this.props.cancel();
  }
  private async save(event: React.FormEvent): Promise<void> {
    event.preventDefault();
    if (this.state.operation.kind === "saving") return;
    let submission: Submission;
    try {
      submission =
        this.state.operation.kind === "uncertain"
          ? this.state.operation.submission
          : {
              body: writeRecipe(
                this.props,
                this.recipeId,
                this.state.draft,
                this.text.chooseActive,
              ),
              key: crypto.randomUUID(),
            };
    } catch (error) {
      this.setState({
        operation: { kind: "failed", message: recipeError(error) },
      });
      return;
    }
    this.setState({ operation: { kind: "saving", submission } });
    try {
      const response = await this.props.mutate(
        recipesPath(this.props.organisationId),
        submission.body,
        { kind: "prepared", idempotencyKey: submission.key },
      );
      if (!isRecord(response) || response.ok !== true)
        throw new Error("The save receipt is unavailable.");
      const result = parseMutationResult(response.result);
      if (result.outcome === "rejected")
        throw new Error("The recipe was refused.");
    } catch (error) {
      if (
        error instanceof ControlApiError &&
        (error.kind === "commerce_revision_conflict" ||
          error.kind === "idempotency_key_conflict" ||
          error.kind === "forbidden")
      ) {
        this.setState({
          operation: {
            kind: "failed",
            message: this.text.refused,
          },
        });
      } else
        this.setState({
          operation: {
            kind: "uncertain",
            submission,
            message: this.text.unknown,
          },
        });
      return;
    }
    this.setState({
      dirty: false,
      operation: {
        kind: "saved",
        recipeId: this.recipeId,
        message: this.text.savedRefresh,
      },
    });
    await this.refresh();
  }
  private async refresh(): Promise<void> {
    try {
      const collection = parseRecipeCollection(
        await controlRead(recipesPath(this.props.organisationId)),
      );
      this.props.saved(collection, this.recipeId);
    } catch (error) {
      this.setState({
        operation: {
          kind: "saved",
          recipeId: this.recipeId,
          message: this.text.savedWith(recipeError(error)),
        },
      });
    }
  }
  private ingredientRow(
    ingredient: Ingredient,
    index: number,
  ): React.ReactNode {
    const item = this.props.collection.items.find(
      itemWithId.bind(null, ingredient.itemId),
    );
    const text = this.text;
    return (
      <div className="recipe-ingredient" key={ingredient.key}>
        <label>
          {text.ingredientNumber(index + 1)}
          <Select.Root
            required
            items={[
              { value: "", label: text.chooseIngredient },
              ...this.props.collection.items.map(this.itemChoice.bind(this)),
            ]}
            value={ingredient.itemId}
            onValueChange={this.ingredientValue.bind(
              this,
              ingredient.key,
              "itemId",
            )}
          >
            <Select.Trigger>
              <Select.Value />
            </Select.Trigger>
            <Select.Popup>
              <Select.Item value="">{text.chooseIngredient}</Select.Item>
              {this.props.collection.items.map(this.itemOption.bind(this))}
            </Select.Popup>
          </Select.Root>
        </label>
        <label>
          {text.quantityOf(
            item === undefined ? null : this.unitName(item.baseUnit),
          )}
          <input
            required
            inputMode="decimal"
            value={ingredient.amount}
            onChange={this.ingredient.bind(this, ingredient.key, "amount")}
          />
        </label>
        <button
          type="button"
          aria-label={text.removeNumber(index + 1)}
          onClick={this.remove.bind(this, ingredient.key)}
        >
          {text.remove}
        </button>
      </div>
    );
  }
  /** An inventory item as a choice: its name, its unit, and if it is inactive. */
  private itemChoice(item: RecipeItem): { value: string; label: string } {
    return {
      value: item.id,
      label: this.text.item(
        item.name,
        this.unitName(item.baseUnit),
        item.lifecycle === "active",
      ),
    };
  }
  private itemOption(item: RecipeItem): React.ReactNode {
    const choice = this.itemChoice(item);
    return (
      <Select.Item
        key={choice.value}
        value={choice.value}
        disabled={item.lifecycle !== "active"}
      >
        {choice.label}
      </Select.Item>
    );
  }
  render(): React.ReactNode {
    const { draft, operation } = this.state;
    const messages = RECIPES_MESSAGES[this.props.language];
    const text = messages.editor;
    const outputKinds = [
      { value: "immediate", label: messages.madeToOrder },
      { value: "stocked", label: text.addStock },
    ];
    const locked =
      operation.kind === "saving" ||
      operation.kind === "uncertain" ||
      operation.kind === "saved";
    const outputItem =
      draft.output.kind === "stocked"
        ? this.props.collection.items.find(
            itemWithId.bind(null, draft.output.itemId),
          )
        : undefined;
    return (
      <section className="recipes-page recipe-editor" aria-label={text.label}>
        <header>
          <h2>
            {this.props.source === null
              ? messages.create
              : text.editName(this.props.source.name)}
          </h2>
          <p>{text.intro}</p>
        </header>
        <form onSubmit={this.save.bind(this)}>
          <fieldset disabled={locked}>
            <label>
              {text.name}
              <input
                autoFocus
                required
                maxLength={200}
                value={draft.name}
                onChange={this.name.bind(this)}
              />
            </label>
            <h3>{text.output}</h3>
            <label>
              {text.outputType}
              <Select.Root
                items={outputKinds}
                value={draft.output.kind}
                onValueChange={this.outputKind.bind(this)}
              >
                <Select.Trigger>
                  <Select.Value />
                </Select.Trigger>
                <Select.Popup>
                  {outputKinds.map((kind) => (
                    <Select.Item key={kind.value} value={kind.value}>
                      {kind.label}
                    </Select.Item>
                  ))}
                </Select.Popup>
              </Select.Root>
            </label>
            {draft.output.kind === "stocked" && (
              <div className="recipe-output">
                <label>
                  {text.outputItem}
                  <Select.Root
                    required
                    items={[
                      { value: "", label: text.chooseItem },
                      ...this.props.collection.items.map(
                        this.itemChoice.bind(this),
                      ),
                    ]}
                    value={draft.output.itemId}
                    onValueChange={this.outputValue.bind(this, "itemId")}
                  >
                    <Select.Trigger>
                      <Select.Value />
                    </Select.Trigger>
                    <Select.Popup>
                      <Select.Item value="">{text.chooseItem}</Select.Item>
                      {this.props.collection.items.map(
                        this.itemOption.bind(this),
                      )}
                    </Select.Popup>
                  </Select.Root>
                </label>
                <label>
                  {text.batchYield(
                    outputItem === undefined
                      ? null
                      : this.unitName(outputItem.baseUnit),
                  )}
                  <input
                    required
                    inputMode="decimal"
                    value={draft.output.amount}
                    onChange={this.output.bind(this, "amount")}
                  />
                </label>
              </div>
            )}
            <h3>{text.perBatch}</h3>
            <p>{text.baseUnit}</p>
            {draft.ingredients.map(this.ingredientRow.bind(this))}
            <button type="button" onClick={this.add.bind(this)}>
              {text.add}
            </button>
          </fieldset>
          {operation.kind !== "idle" && operation.kind !== "saving" && (
            <p role={operation.kind === "saved" ? "status" : "alert"}>
              {operation.message}
            </p>
          )}
          <footer className="recipes-actions">
            <button
              type="button"
              disabled={
                operation.kind === "saving" || operation.kind === "uncertain"
              }
              onClick={this.cancel.bind(this)}
            >
              {COMMON_MESSAGES[this.props.language].cancel}
            </button>
            {operation.kind === "saved" ? (
              <button type="button" onClick={this.refresh.bind(this)}>
                {text.refresh}
              </button>
            ) : (
              <button
                className="primary-button"
                type="submit"
                disabled={operation.kind === "saving"}
              >
                {operation.kind === "saving"
                  ? text.saving
                  : operation.kind === "uncertain"
                    ? text.retry
                    : text.save}
              </button>
            )}
          </footer>
        </form>
      </section>
    );
  }
}
function blankIngredient(): Ingredient {
  return { key: crypto.randomUUID(), itemId: "", amount: "" };
}
function ingredientDraft(input: RecipeRevision["inputs"][number]): Ingredient {
  return {
    key: crypto.randomUUID(),
    itemId: input.inventoryItemId,
    amount: quantityText(input.quantity),
  };
}
function recipeDraft(source: RecipeRevision | null): Draft {
  if (source === null)
    return {
      name: "",
      ingredients: [blankIngredient()],
      output: { kind: "immediate" },
    };
  return {
    name: source.name,
    ingredients: source.inputs.map(ingredientDraft),
    output:
      source.output.kind === "immediate"
        ? { kind: "immediate" }
        : {
            kind: "stocked",
            itemId: source.output.inventoryItemId,
            amount: quantityText(source.output.yieldQuantity),
          },
  };
}
function itemWithId(id: string, item: RecipeItem): boolean {
  return item.id === id;
}
function otherIngredient(key: string, ingredient: Ingredient): boolean {
  return ingredient.key !== key;
}
function changeIngredient(
  key: string,
  field: "itemId" | "amount",
  value: string,
  ingredient: Ingredient,
): Ingredient {
  if (ingredient.key !== key) return ingredient;
  return {
    key,
    itemId: field === "itemId" ? value : ingredient.itemId,
    amount: field === "amount" ? value : ingredient.amount,
  };
}
function requireItem(
  items: RecipeCollection["items"],
  id: string,
  chooseActive: string,
): RecipeItem {
  const item = items.find(itemWithId.bind(null, id));
  if (item === undefined || item.lifecycle !== "active")
    throw new Error(chooseActive);
  return item;
}
function ingredientInput(
  items: RecipeCollection["items"],
  chooseActive: string,
  ingredient: Ingredient,
): RecipeRevision["inputs"][number] {
  const item = requireItem(items, ingredient.itemId, chooseActive);
  return {
    inventoryItemId: item.id,
    quantity: parseInventoryQuantityText(ingredient.amount, item.baseUnit),
  };
}
function writeRecipe(
  props: Props,
  recipeId: string,
  draft: Draft,
  chooseActive: string,
): RecipeWrite {
  let output: RecipeRevision["output"] = { kind: "immediate" };
  if (draft.output.kind === "stocked") {
    const item = requireItem(
      props.collection.items,
      draft.output.itemId,
      chooseActive,
    );
    output = {
      kind: "stocked",
      inventoryItemId: item.id,
      yieldQuantity: parseInventoryQuantityText(
        draft.output.amount,
        item.baseUnit,
      ),
    };
  }
  const recipe = {
    recipeId,
    name: draft.name.trim(),
    inputs: draft.ingredients.map(
      ingredientInput.bind(null, props.collection.items, chooseActive),
    ),
    output,
  };
  return parseRecipeWrite(
    props.source === null
      ? {
          kind: "create",
          merchantRevision: props.collection.merchantRevision,
          requestedAt: new Date().toISOString(),
          recipe,
        }
      : {
          kind: "edit",
          merchantRevision: props.collection.merchantRevision,
          expectedRecipeRevision: props.source.revision,
          requestedAt: new Date().toISOString(),
          recipe,
        },
  );
}
