import { isRecord } from "@kiji-kinetics/std";
import { parseMutationResult } from "@kiji-kinetics/commerce-client";
import React from "react";
import { useBlocker } from "react-router";
import { ChevronDown } from "lucide-react";
import { DraftLeaveDialog } from "@kiji-kinetics/collaboration/portal/draft-leave-dialog";
import type { RecipeRevision } from "@kiji-kinetics/commerce-contracts";
import type {
  CostUnit,
  RecipeCollection,
  RecipeWrite,
} from "@kiji-kinetics/kitchen-control-api";
import { ControlApiError } from "@kiji-kinetics/control/portal/control-client";
import type { Language } from "@kiji-kinetics/std/language";
import { COMMON_MESSAGES } from "@kiji-kinetics/ui/common-messages";
import { formatMoneyMinor } from "@kiji-kinetics/ui/formatting";
import { useLanguage } from "@kiji-kinetics/ui/language";
import { portalLocale } from "@kiji-kinetics/ui/language-state";
import { recordHref } from "../costs/costs-address";
import { COST_UNIT_NAMES } from "../costs/costs-messages";
import {
  readRecipeLibrary,
  recipesPath,
  recipeError,
  unitCostText,
  type RecipeLibrary,
  type RecipeMutation,
} from "./api";
import { readEntryUnits, writeEntryUnits } from "./entry-units";
import { useMethodShown } from "./method-view";
import {
  draftCost,
  draftYield,
  entryUnitKey,
  lineInUnit,
  recipeDraft,
  recipeWrite,
  type DraftLine,
  type EntryUnits,
  type RecipeDraft,
} from "./recipe-draft";
import { RecipeSheet, type SheetStatus } from "./recipe-sheet";
import {
  PageSkeleton,
  RecoverableError,
} from "@kiji-kinetics/ui/page-components";
import { RECIPES_MESSAGES, type RecipesText } from "./recipes-messages";
import { ProductThumb, SegmentedChoice } from "@kiji-kinetics/ui/index";
import "./styles.css";
import type { Variant } from "@kiji-kinetics/type-utils";

type Props = Readonly<{
  organisationId: string;
  canEdit: boolean;
  mutate: RecipeMutation;
  costsHref?: string;
}>;
type WorkspaceProps = Props &
  Readonly<{
    language: Language;
    /** Whether the sheets show the method: an account preference. */
    methodShown: boolean;
    showMethod(shown: boolean): void;
  }>;
type Submission = Readonly<{ body: RecipeWrite; key: string }>;
type Operation =
  | { kind: "idle" }
  | { kind: "saving"; submission: Submission }
  | { kind: "uncertain"; submission: Submission; message: string }
  | { kind: "failed"; message: string };
/** The changes of one recipe that are not saved, and the state of their save. */
type Sheet = Readonly<{
  draft: RecipeDraft;
  /** The revision that the draft changes; null for a new recipe. */
  baseRevision: number | null;
  operation: Operation;
}>;
type State =
  | { kind: "loading" }
  | { kind: "failed"; message: string }
  | (RecipeLibrary & {
      kind: "ready";
      query: string;
      /** The recipe whose sheet is open. */
      open: string | null;
      /** The ID of a new recipe that is not saved yet. */
      creating: string | null;
      /** A sheet for each recipe with changes; a recipe with none has none. */
      sheets: ReadonlyMap<string, Sheet>;
      units: EntryUnits;
      notice: string;
    });
type Ready = Variant<State, "ready">;

class RecipesWorkspace extends React.Component<WorkspaceProps, State> {
  state: State = { kind: "loading" };
  private get text(): RecipesText {
    return RECIPES_MESSAGES[this.props.language];
  }
  private mounted = false;
  /** The row of the open sheet. */
  private readonly openRow = React.createRef<HTMLLIElement>();
  /** A link in a sheet opened another recipe: its row comes into view. */
  private jumped = false;
  hasUnsavedChanges(): boolean {
    return this.state.kind === "ready" && this.state.sheets.size > 0;
  }
  componentDidMount(): void {
    this.mounted = true;
    window.addEventListener("beforeunload", this.beforeUnload);
    void this.load();
  }
  componentDidUpdate(_: WorkspaceProps, previous: State): void {
    // A link to one recipe shows its sheet, also far down the list.
    if (
      (previous.kind === "loading" && this.state.kind === "ready") ||
      this.jumped
    )
      this.openRow.current?.scrollIntoView({ block: "nearest" });
    this.jumped = false;
  }
  componentWillUnmount(): void {
    this.mounted = false;
    window.removeEventListener("beforeunload", this.beforeUnload);
  }
  private beforeUnload = (event: BeforeUnloadEvent): void => {
    if (this.hasUnsavedChanges()) event.preventDefault();
  };
  /** Changes the ready state from its latest value. */
  private update(change: (state: Ready) => Partial<Ready>): void {
    this.setState((state) =>
      state.kind === "ready" ? { ...state, ...change(state) } : state,
    );
  }
  private async load(): Promise<void> {
    this.setState({ kind: "loading" });
    try {
      const library = await readRecipeLibrary(this.props.organisationId);
      if (this.mounted)
        this.setState({
          kind: "ready",
          ...library,
          query: "",
          // A link from Costs & margins names the recipe of the first view.
          open: recipeFromAddress(library.collection),
          creating: null,
          sheets: new Map(),
          units: readEntryUnits(this.props.organisationId),
          notice: "",
        });
    } catch (error) {
      if (this.mounted)
        this.setState({ kind: "failed", message: recipeError(error) });
    }
  }
  /**
   * Reads the recipes again after a save and keeps the changes that are not
   * saved. `saved` names the recipe whose changes are now a revision.
   */
  private async reload(saved: string): Promise<void> {
    let library: RecipeLibrary;
    try {
      library = await readRecipeLibrary(this.props.organisationId);
    } catch (error) {
      if (!this.mounted) return;
      this.update((state) => ({
        sheets: without(state.sheets, saved),
        creating: state.creating === saved ? null : state.creating,
        notice: this.text.sheet.savedWith(recipeError(error)),
      }));
      return;
    }
    if (!this.mounted) return;
    this.update((state) => {
      const sheets = new Map<string, Sheet>();
      for (const [id, sheet] of state.sheets) {
        if (id === saved) continue;
        const revision =
          library.collection.recipes.find((recipe) => recipe.recipeId === id)
            ?.revision ?? null;
        // Another person saved this recipe: the save now needs a clear yes.
        sheets.set(
          id,
          revision !== null &&
            sheet.baseRevision !== null &&
            revision !== sheet.baseRevision
            ? {
                draft: sheet.draft,
                baseRevision: revision,
                operation: { kind: "failed", message: this.text.sheet.newer },
              }
            : sheet,
        );
      }
      return {
        ...library,
        sheets,
        creating: state.creating === saved ? null : state.creating,
        notice: this.text.saved,
      };
    });
  }
  /** The view of every sheet: the costs alone, or the costs and the method. */
  private chooseView(view: "costs" | "method"): void {
    this.props.showMethod(view === "method");
  }
  private search(event: React.ChangeEvent<HTMLInputElement>): void {
    const query = event.currentTarget.value;
    this.update(() => ({ query, notice: "" }));
  }
  private toggle(id: string): void {
    this.update((state) => ({
      open: state.open === id ? null : id,
      creating: creatingAfterClose(state),
      notice: "",
    }));
  }
  /** Opens the sheet of a recipe that a link in another sheet names. */
  private show(id: string): void {
    this.jumped = true;
    this.update((state) => ({
      open: id,
      // The search may hide the recipe: the link wins.
      query: "",
      creating: creatingAfterClose(state),
      notice: "",
    }));
  }
  private create(): void {
    this.update((state) => {
      const id = state.creating ?? `recipe_${crypto.randomUUID()}`;
      return { creating: id, open: id, notice: "" };
    });
  }
  private change(id: string, draft: RecipeDraft): void {
    this.update((state) => {
      const sheets = new Map(state.sheets);
      sheets.set(id, {
        draft,
        baseRevision:
          state.sheets.get(id)?.baseRevision ??
          savedRecipe(state, id)?.revision ??
          null,
        operation: { kind: "idle" },
      });
      return { sheets, notice: "" };
    });
  }
  /** The unit that a person types a line in: kept on this device. */
  private chooseUnit(id: string, line: DraftLine, unit: CostUnit): void {
    if (line.itemId === "") return;
    this.update((state) => {
      const units = { ...state.units, [entryUnitKey(id, line.itemId)]: unit };
      writeEntryUnits(this.props.organisationId, units);
      const sheet = state.sheets.get(id);
      if (sheet === undefined) return { units };
      // The same quantity in another unit is no change of the recipe.
      const sheets = new Map(state.sheets);
      sheets.set(id, {
        ...sheet,
        draft: {
          ...sheet.draft,
          lines: sheet.draft.lines.map((other) =>
            other.key === line.key ? lineInUnit(other, unit) : other,
          ),
        },
      });
      return { units, sheets };
    });
  }
  private discard(id: string): void {
    this.update((state) => ({
      sheets: without(state.sheets, id),
      creating: state.creating === id ? null : state.creating,
      open: state.creating === id ? null : state.open,
    }));
  }
  private setOperation(id: string, operation: Operation): void {
    this.update((state) => {
      const sheet = state.sheets.get(id);
      if (sheet === undefined) return {};
      const sheets = new Map(state.sheets);
      sheets.set(id, { ...sheet, operation });
      return { sheets };
    });
  }
  private async save(id: string): Promise<void> {
    const state = this.state;
    if (state.kind !== "ready") return;
    const sheet = state.sheets.get(id) ?? {
      draft: recipeDraft(null, state.units),
      baseRevision: null,
      operation: { kind: "idle" } as const,
    };
    if (sheet.operation.kind === "saving") return;
    if (!state.sheets.has(id)) this.change(id, sheet.draft);
    const text = this.text.sheet;
    let submission: Submission;
    try {
      submission =
        sheet.operation.kind === "uncertain"
          ? sheet.operation.submission
          : {
              body: recipeWrite({
                collection: state.collection,
                recipeId: id,
                baseRevision: sheet.baseRevision,
                draft: sheet.draft,
                chooseActive: text.chooseActive,
              }),
              key: crypto.randomUUID(),
            };
    } catch (error) {
      this.setOperation(id, { kind: "failed", message: recipeError(error) });
      return;
    }
    this.setOperation(id, { kind: "saving", submission });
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
      this.setOperation(
        id,
        error instanceof ControlApiError &&
          (error.kind === "commerce_revision_conflict" ||
            error.kind === "idempotency_key_conflict" ||
            error.kind === "forbidden")
          ? { kind: "failed", message: text.refused }
          : { kind: "uncertain", submission, message: text.unknown },
      );
      return;
    }
    await this.reload(id);
  }
  /** The batch, the ingredients, the cost and the use of a recipe, as one line. */
  private facts(state: Ready, id: string, draft: RecipeDraft): string {
    const text = this.text;
    const units = COST_UNIT_NAMES[this.props.language];
    const money = (minor: number): string =>
      formatMoneyMinor(Math.round(minor), state.currency);
    const output = draft.output;
    const outputItem =
      output.kind === "stocked"
        ? state.collection.items.find((item) => item.id === output.itemId)
        : undefined;
    const cost =
      state.rates === null
        ? null
        : draftCost(draft, state.collection.items, state.rates);
    const batchYield = draftYield(draft);
    const users = state.users.get(id);
    const facts = [
      output.kind === "immediate"
        ? text.madeToOrder
        : outputItem === undefined || output.amount === ""
          ? null
          : text.perBatch(
              groupedAmount(output.amount),
              units[outputItem.baseUnit],
            ),
      text.ingredients(draft.lines.length),
      draft.method.length === 0 ? null : text.steps(draft.method.length),
      ...(cost === null || !cost.complete
        ? []
        : output.kind === "immediate"
          ? [text.each(money(cost.total))]
          : [
              text.aBatch(money(cost.total)),
              batchYield === null
                ? null
                : unitCostText(
                    text,
                    cost.total / batchYield,
                    outputItem?.baseUnit,
                    state.currency,
                  ),
            ]),
      users === undefined || users[0] === undefined
        ? null
        : text.usedIn(users[0].name, users.length - 1),
    ];
    return facts.filter((fact) => fact !== null).join(" · ");
  }
  /** One row: the recipe and, when it is open, its sheet. */
  private row(
    state: Ready,
    id: string,
    recipe: RecipeRevision | null,
  ): React.ReactNode {
    const text = this.text;
    const sheet = state.sheets.get(id);
    const draft = sheet?.draft ?? recipeDraft(recipe, state.units);
    const open = state.open === id;
    const name = draft.name.trim() === "" ? text.sheet.newRecipe : draft.name;
    const status: SheetStatus = sheet?.operation.kind ?? "idle";
    const operation = sheet?.operation;
    const panel = `recipe-sheet-${id}`;
    return (
      <li key={id} data-open={open} ref={open ? this.openRow : undefined}>
        <button
          type="button"
          className="recipe-list-item"
          aria-expanded={open}
          aria-controls={panel}
          onClick={this.toggle.bind(this, id)}
        >
          <ProductThumb
            title={name}
            imageUrl={state.recipePhotos.get(id)}
            size="row"
          />
          <span className="recipe-list-main">
            <strong>{name}</strong>
            <span>{this.facts(state, id, draft)}</span>
          </span>
          {recipe === null || recipe.lifecycle.state === "active" ? null : (
            <span className="recipe-list-state">
              {text.lifecycle[recipe.lifecycle.state]}
            </span>
          )}
          {sheet === undefined ? null : (
            <span className="recipe-list-unsaved">{text.unsaved}</span>
          )}
          <ChevronDown
            className="recipe-list-chevron"
            size={18}
            aria-hidden="true"
          />
        </button>
        {open ? (
          <div id={panel} className="recipe-sheet-panel">
            <RecipeSheet
              text={text}
              unitNames={COST_UNIT_NAMES[this.props.language]}
              recipeId={id}
              revision={recipe?.revision ?? null}
              draft={draft}
              dirty={sheet !== undefined}
              status={status}
              message={
                operation?.kind === "failed" || operation?.kind === "uncertain"
                  ? operation.message
                  : ""
              }
              items={state.collection.items}
              rates={state.rates}
              currency={state.currency}
              made={state.made}
              usedIn={state.users.get(id) ?? NO_RECIPES}
              canEdit={this.props.canEdit}
              methodShown={this.props.methodShown}
              {...(this.props.costsHref === undefined
                ? {}
                : {
                    costsLink: recordHref(this.props.costsHref, "recipe", id),
                  })}
              change={this.change.bind(this, id)}
              chooseUnit={this.chooseUnit.bind(this, id)}
              openRecipe={this.show.bind(this)}
              save={this.save.bind(this, id)}
              discard={this.discard.bind(this, id)}
            />
          </div>
        ) : null}
      </li>
    );
  }
  /** One framed list of rows, under a label when the page has two lists. */
  private list(
    state: Ready,
    recipes: readonly RecipeRevision[],
    creating: string | null,
    label?: string,
  ): React.ReactNode {
    if (recipes.length === 0 && creating === null) return null;
    return (
      <>
        {label === undefined ? null : <h2 className="recipe-group">{label}</h2>}
        <ul className="recipe-list" aria-label={label}>
          {creating === null ? null : this.row(state, creating, null)}
          {recipes.map((recipe) => this.row(state, recipe.recipeId, recipe))}
        </ul>
      </>
    );
  }
  render(): React.ReactNode {
    const state = this.state;
    const text = this.text;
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
    const visible = state.collection.recipes.filter(
      matchesQuery.bind(null, state.query),
    );
    return (
      <section className="recipes-page" aria-label={text.title}>
        <div className="recipes-toolbar">
          {/* What the page shows is on one side, what a person does on the other. */}
          <div className="recipes-toolbar-view">
            <input
              className="recipes-search"
              type="search"
              aria-label={text.search}
              value={state.query}
              onChange={this.search.bind(this)}
              placeholder={text.search}
            />
            <SegmentedChoice
              label={text.view}
              options={[
                { value: "costs", label: text.viewCosts },
                { value: "method", label: text.viewMethod },
              ]}
              value={this.props.methodShown ? "method" : "costs"}
              onChange={this.chooseView.bind(this)}
            />
          </div>
          {this.props.canEdit && (
            <button className="primary-button" onClick={this.create.bind(this)}>
              {text.create}
            </button>
          )}
        </div>
        <p role="status">{state.notice}</p>
        {visible.length === 0 && state.creating === null ? (
          <p>
            {state.collection.recipes.length === 0 ? text.none : text.noMatch}
          </p>
        ) : state.users.size === 0 ? (
          this.list(state, visible, state.creating)
        ) : (
          // A recipe that another recipe uses is a part: it has its own list.
          <>
            {this.list(
              state,
              visible.filter((recipe) => !state.users.has(recipe.recipeId)),
              state.creating,
              text.groupFinished,
            )}
            {this.list(
              state,
              visible.filter((recipe) => state.users.has(recipe.recipeId)),
              null,
              text.groupParts,
            )}
          </>
        )}
      </section>
    );
  }
}

/** The recipe that the address names (`?recipe=`), or null. */
function recipeFromAddress(collection: RecipeCollection): string | null {
  const id = new URLSearchParams(window.location.search).get("recipe");
  return id !== null &&
    collection.recipes.some((recipe) => recipe.recipeId === id)
    ? id
    : null;
}
const NO_RECIPES: readonly RecipeRevision[] = [];
/** A typed amount as a person reads it: "1,200" for "1200". */
function groupedAmount(typed: string): string {
  const amount = Number(typed);
  return typed.trim() !== "" && Number.isFinite(amount)
    ? amount.toLocaleString(portalLocale(), { maximumFractionDigits: 6 })
    : typed;
}
/** A new recipe with nothing typed goes away when its sheet closes. */
function creatingAfterClose(state: Ready): string | null {
  return state.creating !== null &&
    state.open === state.creating &&
    !state.sheets.has(state.creating)
    ? null
    : state.creating;
}
function savedRecipe(state: Ready, id: string): RecipeRevision | undefined {
  return state.collection.recipes.find((recipe) => recipe.recipeId === id);
}
function without<Value>(
  map: ReadonlyMap<string, Value>,
  key: string,
): ReadonlyMap<string, Value> {
  const next = new Map(map);
  next.delete(key);
  return next;
}
function matchesQuery(query: string, recipe: RecipeRevision): boolean {
  return recipe.name
    .toLocaleLowerCase()
    .includes(query.trim().toLocaleLowerCase());
}

export function RecipesPage(props: Props): React.ReactNode {
  const workspace = React.useRef<RecipesWorkspace | null>(null);
  const blocker = useBlocker(hasUnsavedRecipe.bind(null, workspace));
  const language = useLanguage();
  const [methodShown, showMethod] = useMethodShown();
  return (
    <>
      <RecipesWorkspace
        ref={workspace}
        {...props}
        language={language}
        methodShown={methodShown}
        showMethod={showMethod}
      />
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
