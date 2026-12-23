import { SurfacePlaceMark } from "@kiji-kinetics/ui/features/surface-observation";
import React from "react";
import { useLocation, useNavigate } from "react-router";
import { ChevronDown } from "lucide-react";
import { LeaveGuard } from "@kiji-kinetics/ui/leave-guard";
import { pageAddress, pageLink } from "@kiji-kinetics/ui/page-address";
import type { RecipeRevision } from "@kiji-kinetics/commerce-contracts";
import type { CostUnit, RecipeWrite } from "@kiji-kinetics/kitchen-control-api";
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
  saveRecipe,
  recipeError,
  unitCostText,
  type RecipeLibrary,
} from "./api";
import { cardAsk, recipeCardHref, type CardAsk } from "./card-address";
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
import { FlavourSheet } from "./flavour-sheet";
import { RecipeCard } from "./recipe-card";
import {
  flavourSets,
  memberLine,
  newFlavourDraft,
  type SetMember,
  type SetRow,
} from "./recipe-flavours";
import { RecipeSheet } from "./recipe-sheet";
import type { SheetStatus } from "./sheet-cells";
import {
  PageSkeleton,
  RecoverableError,
} from "@kiji-kinetics/ui/page-components";
import { RECIPES_MESSAGES, type RecipesText } from "./recipes-messages";
import {
  Button,
  ProductThumb,
  SearchField,
  SegmentedChoice,
} from "@kiji-kinetics/ui/index";
import "./styles.css";
import type { Variant } from "@kiji-kinetics/type-utils";
import type { RecipeSheetEvent } from "@kiji-kinetics/area-kitchen-contract/ui/recipe-sheet-room";
import {
  RecipePeople,
  RecipePresenceLayer,
  useRecipeRoom,
  type RecipeRoom,
} from "./recipes-presence";

type Props = Readonly<{
  organisationId: string;
  canEdit: boolean;
  /** The save of a preview, which has no Platform. */
  save?: typeof saveRecipe;
  costsHref?: string;
}>;
type WorkspaceProps = Props &
  Readonly<{
    language: Language;
    /** The address of the page, and its query: `?recipe=` or `?card=`. */
    pathname: string;
    search: string;
    /** Takes the query out of the address, when the card that it names closes. */
    clearAddress(): void;
    /** Whether the sheets show the method: an account preference. */
    methodShown: boolean;
    showMethod(shown: boolean): void;
    /** The other people on the page (Plan 111). */
    room: RecipeRoom;
    /** The row whose sheet is open changed: the room hears of it. */
    opened(open: string | null): void;
  }>;
type Submission = Readonly<{ body: RecipeWrite; key: string }>;
type Operation =
  | { kind: "idle" }
  | { kind: "saving"; submission: Submission }
  | { kind: "uncertain"; submission: Submission; message: string }
  | { kind: "failed"; message: string };
/** A new revision that another person saved, which this page has not read. */
type Revision = Readonly<{
  /** The order of the signal on this page, to know which reads include it. */
  seq: number;
  recipeId: string;
  by: string | null;
}>;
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
      /**
       * The recipe that a link or the agent named. It can be a flavour of the
       * open row, so the chat names that flavour and not the base of its set.
       */
      named: string | null;
      /** The row whose card shows in place of the list. */
      card: string | null;
      /** What the address asks of that card: a flavour and a size. */
      cardAsk: CardAsk | null;
      /** The ID of a new recipe that is not saved yet. */
      creating: string | null;
      /** A sheet for each recipe with changes; a recipe with none has none. */
      sheets: ReadonlyMap<string, Sheet>;
      units: EntryUnits;
      notice: string;
      /** The revisions that other people saved since the last read. */
      revisions: readonly Revision[];
    });
type Ready = Variant<State, "ready">;
/** One recipe of the page: a saved recipe, or a new one that is not saved. */
type Entry = Readonly<{
  id: string;
  recipe: RecipeRevision | null;
  sheet: Sheet | undefined;
  draft: RecipeDraft;
}>;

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
  /** The order of the last revision signal of the room. */
  private revisionSeq = 0;
  /** The recipes that this page saves now: their signals are its own. */
  private readonly ownSaves = new Set<string>();
  hasUnsavedChanges(): boolean {
    return this.state.kind === "ready" && this.state.sheets.size > 0;
  }
  componentDidMount(): void {
    this.mounted = true;
    void this.load();
  }
  componentDidUpdate(before: WorkspaceProps, previous: State): void {
    // A link on the page, such as a bench timer, names another card.
    if (before.search !== this.props.search)
      this.update((state) => cardOf(state, this.props.search));
    const open = this.state.kind === "ready" ? this.state.open : null;
    if ((previous.kind === "ready" ? previous.open : null) !== open)
      this.props.opened(open);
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
  }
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
          open: recipeRow(library, recipeAsk(this.props.search)),
          named: recipeAsk(this.props.search),
          // A link to the card of one recipe, for a tablet at the bench.
          ...cardOf(library, this.props.search),
          creating: null,
          sheets: new Map(),
          units: readEntryUnits(this.props.organisationId),
          notice: "",
          revisions: [],
        });
    } catch (error) {
      if (this.mounted)
        this.setState({ kind: "failed", message: recipeError(error) });
    }
  }
  /**
   * Another person saved a new revision (Plan 111). The page shows a line
   * with **Load it**, and changes nothing else: a sheet that the person
   * types in stays as it is.
   */
  revised(event: RecipeSheetEvent): void {
    if (
      this.ownSaves.has(event.recipeId) &&
      event.by !== null &&
      event.by === this.props.room.self
    )
      return;
    const seq = ++this.revisionSeq;
    this.update((state) => ({
      revisions: [
        ...state.revisions.filter(
          (revision) => revision.recipeId !== event.recipeId,
        ),
        { seq, recipeId: event.recipeId, by: event.by },
      ],
    }));
  }
  /**
   * The socket opened again: a revision may have come while it was closed.
   * The page reads the recipes, and shows the line for each recipe whose
   * revision is not the one that the page shows.
   */
  async checkRevisions(): Promise<void> {
    let library: RecipeLibrary;
    try {
      library = await readRecipeLibrary(this.props.organisationId);
    } catch {
      return;
    }
    if (!this.mounted || this.state.kind !== "ready") return;
    const shown = new Map(
      this.state.collection.recipes.map((recipe) => [
        recipe.recipeId,
        recipe.revision,
      ]),
    );
    for (const recipe of library.collection.recipes)
      if (shown.get(recipe.recipeId) !== recipe.revision)
        this.revised({ kind: "changed", recipeId: recipe.recipeId, by: null });
  }
  /**
   * Shows the sheet of a row that the room names: a jump from a chip, or
   * each place of a person whom the page follows. A row that is open stays
   * as it is, so a follow moves only to the cell.
   */
  showRow(id: string): void {
    const state = this.state;
    if (state.kind !== "ready") return;
    if (state.card !== null) this.showCard(null);
    if (state.open !== rowOf(entriesOf(state), id)) this.show(id);
  }
  /** The name of a row as it is saved: a recipe, or a set of flavours. */
  rowName(id: string): string {
    const state = this.state;
    const recipe = state.kind === "ready" ? savedRecipe(state, id) : undefined;
    if (recipe === undefined) return this.text.sheet.newRecipe;
    const draft = recipeDraft(recipe, {});
    return draft.flavour?.setName.trim() || draft.name;
  }
  /**
   * Reads the recipes again and keeps the changes that are not saved: after
   * a save, `saved` names the recipe whose changes are now a revision; null
   * loads the revisions of other people. A sheet whose recipe has a newer
   * revision keeps its changes, and its save then needs a clear yes.
   */
  private async reload(saved: string | null): Promise<void> {
    const seen = this.revisionSeq;
    let library: RecipeLibrary;
    try {
      library = await readRecipeLibrary(this.props.organisationId);
    } catch (error) {
      if (!this.mounted) return;
      this.update((state) =>
        saved === null
          ? { notice: recipeError(error) }
          : {
              sheets: without(state.sheets, saved),
              creating: state.creating === saved ? null : state.creating,
              notice: this.text.sheet.savedWith(recipeError(error)),
            },
      );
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
        creating:
          saved !== null && state.creating === saved ? null : state.creating,
        notice: saved === null ? "" : this.text.saved,
        // The read holds each revision whose signal came before it started.
        revisions: state.revisions.filter((revision) => revision.seq > seen),
      };
    });
  }
  /** The line of the revisions that other people saved, with **Load it**. */
  private revisionLine(state: Ready): React.ReactNode {
    const text = this.text.room;
    const ids = state.revisions.map((revision) => revision.recipeId);
    const only = state.revisions.length === 1 ? state.revisions[0] : undefined;
    const recipe =
      only === undefined ? undefined : savedRecipe(state, only.recipeId);
    const name = only?.by == null ? null : this.props.room.nameOf(only.by);
    const words =
      recipe === undefined
        ? text.savedMany(ids.length)
        : name === null
          ? text.savedOne(recipe.name)
          : text.savedBy(name, recipe.name);
    return (
      <div className="recipes-revision" role="status">
        <span>{words}</span>
        <Button variant="secondary" onClick={() => void this.reload(null)}>
          {text.load}
        </Button>
      </div>
    );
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
  /**
   * Opens the sheet of a recipe that a link in another sheet or the agent
   * names, in the list: a card closes.
   */
  private show(id: string): void {
    if (cardAsk(this.props.search) !== null) this.props.clearAddress();
    this.jumped = true;
    this.update((state) => ({
      open: rowOf(entriesOf(state), id),
      named: id,
      card: null,
      cardAsk: null,
      // The search may hide the recipe: the link wins.
      query: "",
      creating: creatingAfterClose(state),
      notice: "",
    }));
  }
  /** Shows the card of a row in place of the list, or the list again. */
  private showCard(card: string | null): void {
    // The address must not name a card that is closed: a link to the same
    // card, such as a bench timer, would then open nothing.
    if (cardAsk(this.props.search) !== null) this.props.clearAddress();
    this.update(() => ({ card, cardAsk: null, notice: "" }));
    window.scrollTo({ top: 0 });
  }
  /** The card of a row: one recipe, or the flavours of a set. */
  private card(
    state: Ready,
    entry: Entry,
    members: readonly Entry[],
  ): React.ReactNode {
    const ask = state.cardAsk;
    return (
      <RecipeCard
        // An address with another flavour or size starts the card again.
        key={`${entry.id}:${ask?.recipeId ?? ""}:${ask?.pieces ?? ""}`}
        organisationId={this.props.organisationId}
        flavour={ask?.recipeId ?? null}
        pieces={ask?.pieces ?? null}
        address={recipeCardHref.bind(null, this.props.pathname)}
        text={this.text}
        unitNames={COST_UNIT_NAMES[this.props.language]}
        title={
          entry.draft.flavour?.setName.trim() ||
          entry.draft.name ||
          this.text.sheet.newRecipe
        }
        photo={state.recipePhotos.get(entry.id)}
        members={members}
        items={state.collection.items}
        rates={state.rates}
        currency={state.currency}
        revision={entry.recipe?.revision ?? null}
        canEdit={this.props.canEdit}
        back={this.showCard.bind(this, null)}
        edit={this.show.bind(this, entry.id)}
      />
    );
  }
  private create(): void {
    this.update((state) => {
      const id = state.creating ?? `recipe_${crypto.randomUUID()}`;
      return { creating: id, open: id, notice: "" };
    });
  }
  private change(id: string, draft: RecipeDraft): void {
    this.changeMany(new Map([[id, draft]]));
  }
  /** The changes of some recipes at once: the flavours of one set. */
  private changeMany(drafts: ReadonlyMap<string, RecipeDraft>): void {
    if (drafts.size === 0) return;
    this.update((state) => {
      const sheets = new Map(state.sheets);
      for (const [id, draft] of drafts)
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
  /**
   * A new flavour of a recipe. A recipe alone becomes the base of a set: its
   * name is the name of the set and of its own flavour, until a person
   * changes them.
   */
  private addFlavour(baseId: string): void {
    this.update((state) => {
      const sheets = new Map(state.sheets);
      const sheet = state.sheets.get(baseId);
      const saved = savedRecipe(state, baseId);
      let draft = sheet?.draft ?? recipeDraft(saved ?? null, state.units);
      if (draft.flavour?.baseRecipeId !== baseId) {
        draft = {
          ...draft,
          flavour: {
            baseRecipeId: baseId,
            name: draft.name,
            setName: draft.name,
          },
        };
        sheets.set(baseId, {
          draft,
          baseRevision: sheet?.baseRevision ?? saved?.revision ?? null,
          operation: { kind: "idle" },
        });
      }
      sheets.set(`recipe_${crypto.randomUUID()}`, {
        draft: newFlavourDraft({ id: baseId, draft }),
        baseRevision: null,
        operation: { kind: "idle" },
      });
      return { sheets, notice: "" };
    });
  }
  /**
   * Takes a flavour out of its set. A saved flavour becomes a recipe of its
   * own, with the steps that it had in the set. A new flavour goes away.
   */
  private removeFlavour(baseId: string, id: string): void {
    this.update((state) => {
      const sheets = new Map(state.sheets);
      const saved = savedRecipe(state, id);
      const draftOf = (recipeId: string): RecipeDraft =>
        state.sheets.get(recipeId)?.draft ??
        recipeDraft(savedRecipe(state, recipeId) ?? null, state.units);
      const base = draftOf(baseId);
      const revisionOf = (recipeId: string): number | null =>
        state.sheets.get(recipeId)?.baseRevision ??
        savedRecipe(state, recipeId)?.revision ??
        null;
      if (saved === undefined) sheets.delete(id);
      else
        sheets.set(id, {
          draft: {
            ...draftOf(id),
            flavour: null,
            method: base.method
              .filter((step) => step.flavour === null || step.flavour === id)
              .map((step) => ({ ...step, flavour: null })),
          },
          baseRevision: revisionOf(id),
          operation: { kind: "idle" },
        });
      // The base keeps no step of a flavour that left.
      if (base.method.some((step) => step.flavour === id))
        sheets.set(baseId, {
          draft: {
            ...base,
            method: base.method.filter((step) => step.flavour !== id),
          },
          baseRevision: revisionOf(baseId),
          operation: { kind: "idle" },
        });
      return { sheets, notice: "" };
    });
  }
  /** The entry unit of one row of a set, for each flavour that has it. */
  private chooseSetUnit(
    members: readonly SetMember[],
    row: SetRow,
    unit: CostUnit,
  ): void {
    for (const member of members) {
      const line = memberLine(member, row.itemId);
      if (line !== undefined) this.chooseUnit(member.id, line, unit);
    }
  }
  private discardSet(members: readonly SetMember[]): void {
    this.update((state) => {
      const sheets = new Map(state.sheets);
      for (const member of members) sheets.delete(member.id);
      return { sheets };
    });
  }
  /**
   * Saves each changed flavour of a set, the base first: a flavour names a
   * recipe that is a base already. Each save is a revision of one recipe, so
   * a save that fails leaves the flavours after it not saved.
   */
  private async saveSet(members: readonly SetMember[]): Promise<void> {
    for (const member of members) {
      if (this.state.kind !== "ready" || !this.state.sheets.has(member.id))
        continue;
      await this.save(member.id);
      if (this.state.kind !== "ready" || this.state.sheets.has(member.id))
        return;
    }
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
    this.ownSaves.add(id);
    try {
      await this.saveSheet(state, id, sheet);
    } finally {
      this.ownSaves.delete(id);
    }
  }
  private async saveSheet(
    state: Ready,
    id: string,
    sheet: Sheet,
  ): Promise<void> {
    const text = this.text.sheet;
    if (
      sheet.draft.flavour !== null &&
      sheet.draft.flavour.name.trim() === ""
    ) {
      this.setOperation(id, { kind: "failed", message: text.flavourNeedsName });
      return;
    }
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
      await (this.props.save ?? saveRecipe)(
        this.props.organisationId,
        submission.body,
        submission.key,
      );
    } catch (error) {
      this.setOperation(
        id,
        // A refusal changed nothing. Any other failure is not known, and the
        // same key again gives the first result.
        error instanceof ControlApiError &&
          error.status !== null &&
          error.status < 500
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
  /** The batch, the cost range and the flavours of a set, as one line. */
  private setFacts(state: Ready, members: readonly SetMember[]): string {
    const text = this.text;
    const base = members[0];
    if (base === undefined) return "";
    const units = COST_UNIT_NAMES[this.props.language];
    const money = (minor: number): string =>
      formatMoneyMinor(Math.round(minor), state.currency);
    const output = base.draft.output;
    const outputItem =
      output.kind === "stocked"
        ? state.collection.items.find((item) => item.id === output.itemId)
        : undefined;
    // The cost of one piece or one serving of each flavour with a full cost.
    const each = members.flatMap((member) => {
      if (state.rates === null) return [];
      const cost = draftCost(member.draft, state.collection.items, state.rates);
      const made =
        member.draft.output.kind === "stocked" ? draftYield(member.draft) : 1;
      return cost.complete && made !== null ? [cost.total / made] : [];
    });
    const shared = base.draft.method.filter(
      (step) => step.flavour === null,
    ).length;
    const least = Math.min(...each);
    const most = Math.max(...each);
    const facts = [
      text.flavours(members.length),
      output.kind === "immediate"
        ? text.madeToOrder
        : outputItem === undefined || output.amount === ""
          ? null
          : text.perBatch(
              groupedAmount(output.amount),
              units[outputItem.baseUnit],
            ),
      // A step of one flavour belongs to the step before it.
      shared === 0 ? null : text.steps(shared),
      each.length === 0
        ? null
        : text.each(
            money(least) === money(most)
              ? money(least)
              : `${money(least)}–${money(most)}`,
          ),
    ];
    return facts.filter((fact) => fact !== null).join(" · ");
  }
  /** The line of a row that opens and closes its sheet. */
  private rowButton(
    state: Ready,
    row: Readonly<{
      id: string;
      name: string;
      facts: string;
      /** The state of a recipe that is not active; null for an active one. */
      state: string | null;
      /** The row has changes that are not saved. */
      dirty: boolean;
    }>,
  ): React.ReactNode {
    const open = state.open === row.id;
    return (
      <button
        type="button"
        className="recipe-list-item"
        aria-expanded={open}
        aria-controls={`recipe-sheet-${row.id}`}
        onClick={this.toggle.bind(this, row.id)}
      >
        <ProductThumb
          title={row.name}
          imageUrl={state.recipePhotos.get(row.id)}
          size="row"
        />
        <span className="recipe-list-main">
          <strong>{row.name}</strong>
          <span>{row.facts}</span>
        </span>
        {row.state === null ? null : (
          <span className="recipe-list-state">{row.state}</span>
        )}
        {row.dirty ? (
          <span className="recipe-list-unsaved">{this.text.unsaved}</span>
        ) : null}
        <ChevronDown
          className="recipe-list-chevron"
          size={18}
          aria-hidden="true"
        />
      </button>
    );
  }
  /** One row for a set of flavours: its name and, when it is open, its sheet. */
  private setRow(
    state: Ready,
    base: Entry,
    members: readonly Entry[],
  ): React.ReactNode {
    const text = this.text;
    const id = base.id;
    const open = state.open === id;
    const name =
      base.draft.flavour?.setName.trim() ||
      base.draft.name ||
      text.sheet.newRecipe;
    const operations = members.flatMap((member) =>
      member.sheet === undefined ? [] : [member.sheet.operation],
    );
    const status: SheetStatus =
      (["saving", "uncertain", "failed"] as const).find((kind) =>
        operations.some((operation) => operation.kind === kind),
      ) ?? "idle";
    const fault = operations.find(
      (operation) =>
        operation.kind === "failed" || operation.kind === "uncertain",
    );
    const dirty = operations.length > 0;
    const panel = `recipe-sheet-${id}`;
    return (
      <li key={id} data-open={open} ref={open ? this.openRow : undefined}>
        {this.rowButton(state, {
          id,
          name,
          facts: this.setFacts(state, members),
          state: null,
          dirty,
        })}
        {open ? (
          <div id={panel} className="recipe-sheet-panel">
            <FlavourSheet
              text={text}
              unitNames={COST_UNIT_NAMES[this.props.language]}
              members={members}
              revision={base.recipe?.revision ?? null}
              dirty={dirty}
              status={status}
              message={
                fault?.kind === "failed" || fault?.kind === "uncertain"
                  ? fault.message
                  : ""
              }
              items={state.collection.items}
              rates={state.rates}
              currency={state.currency}
              made={state.made}
              canEdit={this.props.canEdit}
              methodShown={this.props.methodShown}
              {...(this.props.costsHref === undefined
                ? {}
                : {
                    costsLink: recordHref(this.props.costsHref, "recipe", id),
                  })}
              change={this.changeMany.bind(this)}
              chooseUnit={this.chooseSetUnit.bind(this, members)}
              addFlavour={this.addFlavour.bind(this, id)}
              removeFlavour={this.removeFlavour.bind(this, id)}
              openCard={this.showCard.bind(this, id)}
              openRecipe={this.show.bind(this)}
              save={this.saveSet.bind(this, members)}
              discard={this.discardSet.bind(this, members)}
            />
          </div>
        ) : null}
      </li>
    );
  }
  /** One row: the recipe and, when it is open, its sheet. */
  private row(state: Ready, entry: Entry): React.ReactNode {
    const text = this.text;
    const { id, recipe, sheet, draft } = entry;
    const open = state.open === id;
    const name = draft.name.trim() === "" ? text.sheet.newRecipe : draft.name;
    const status: SheetStatus = sheet?.operation.kind ?? "idle";
    const operation = sheet?.operation;
    const panel = `recipe-sheet-${id}`;
    return (
      <li key={id} data-open={open} ref={open ? this.openRow : undefined}>
        {this.rowButton(state, {
          id,
          name,
          facts: this.facts(state, id, draft),
          state:
            recipe === null || recipe.lifecycle.state === "active"
              ? null
              : text.lifecycle[recipe.lifecycle.state],
          dirty: sheet !== undefined,
        })}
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
              addFlavour={this.addFlavour.bind(this, id)}
              openCard={this.showCard.bind(this, id)}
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
    rows: readonly Entry[],
    sets: ReadonlyMap<string, readonly Entry[]>,
    label?: string,
  ): React.ReactNode {
    if (rows.length === 0) return null;
    return (
      <>
        {label === undefined ? null : <h2 className="recipe-group">{label}</h2>}
        <ul className="recipe-list" aria-label={label}>
          {rows.map((entry) => {
            const members = sets.get(entry.id);
            return members === undefined
              ? this.row(state, entry)
              : this.setRow(state, entry, members);
          })}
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
    // A set of flavours is one row, at the place of its base.
    const entries = entriesOf(state);
    const sets = flavourSets(entries);
    const inSet = new Set(
      [...sets.values()].flatMap((members) =>
        members.slice(1).map((member) => member.id),
      ),
    );
    const visible = entries.filter(
      (entry) =>
        !inSet.has(entry.id) &&
        (entry.id === state.creating ||
          (sets.get(entry.id) ?? [entry]).some((member) =>
            matchesQuery(state.query, member.draft),
          )),
    );
    const carded = entries.find((entry) => entry.id === state.card);
    const row = carded?.id ?? state.open;
    const shown =
      state.named !== null && rowOf(entries, state.named) === row
        ? state.named
        : row;
    const place = (
      <SurfacePlaceMark
        page="recipes"
        search={
          carded === undefined
            ? {
                words: state.query,
                write: (query) => this.update(() => ({ query, notice: "" })),
              }
            : null
        }
        record={
          shown === null
            ? null
            : { kind: "recipe", id: shown, label: this.rowName(shown) }
        }
        records={{
          has: (id) => entries.some((entry) => entry.id === id),
          open: this.show.bind(this),
        }}
      />
    );
    if (carded !== undefined)
      return (
        <section className="recipes-page" aria-label={text.title}>
          {place}
          {this.card(state, carded, sets.get(carded.id) ?? [carded])}
        </section>
      );
    /** A recipe that another recipe uses is a part: it has its own list. */
    const isPart = (entry: Entry): boolean =>
      (sets.get(entry.id) ?? [entry]).some((member) =>
        state.users.has(member.id),
      );
    return (
      <section className="recipes-page" aria-label={text.title}>
        {place}
        <div className="recipes-toolbar">
          {/* What the page shows is on one side, what a person does on the other. */}
          <div className="recipes-toolbar-view">
            <SearchField
              className="recipes-search"
              label={text.search}
              value={state.query}
              onChange={this.search.bind(this)}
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
          <div className="recipes-toolbar-actions">
            <RecipePeople
              room={this.props.room}
              label={text.room.region}
              listLabel={text.title}
              rowName={this.rowName.bind(this)}
            />
            {this.props.canEdit && (
              <button
                className="primary-button"
                onClick={this.create.bind(this)}
              >
                {text.create}
              </button>
            )}
          </div>
        </div>
        {state.revisions.length > 0 ? (
          this.revisionLine(state)
        ) : (
          <p role="status">{state.notice}</p>
        )}
        {visible.length === 0 ? (
          <p>
            {state.collection.recipes.length === 0 ? text.none : text.noMatch}
          </p>
        ) : state.users.size === 0 ? (
          this.list(state, visible, sets)
        ) : (
          <>
            {this.list(
              state,
              visible.filter((entry) => !isPart(entry)),
              sets,
              text.groupFinished,
            )}
            {this.list(state, visible.filter(isPart), sets, text.groupParts)}
          </>
        )}
      </section>
    );
  }
}

/**
 * The row of a recipe that the address names (`?recipe=` for its sheet,
 * `?card=` for its card), or null. A flavour of a set opens the row of its
 * set.
 */
function recipeRow(
  library: Pick<RecipeLibrary, "collection">,
  id: string | null,
): string | null {
  if (
    id === null ||
    !library.collection.recipes.some((recipe) => recipe.recipeId === id)
  )
    return null;
  return rowOf(
    library.collection.recipes.map((recipe) => ({
      id: recipe.recipeId,
      draft: recipeDraft(recipe, {}),
    })),
    id,
  );
}
/** The recipe that the query of an address names, or null. */
function recipeAsk(search: string): string | null {
  return new URLSearchParams(search).get("recipe");
}
/** The card that the query of an address names, with its flavour and size. */
function cardOf(
  library: Pick<RecipeLibrary, "collection">,
  search: string,
): Pick<Ready, "card" | "cardAsk"> {
  const ask = cardAsk(search);
  const card = recipeRow(library, ask?.recipeId ?? null);
  return { card, cardAsk: card === null ? null : ask };
}
/**
 * The recipes of the page, in the order of the list: the new recipe, the
 * saved recipes, then each new flavour that is not saved yet.
 */
function entriesOf(state: Ready): readonly Entry[] {
  const entry = (id: string, recipe: RecipeRevision | null): Entry => {
    const sheet = state.sheets.get(id);
    return {
      id,
      recipe,
      sheet,
      draft: sheet?.draft ?? recipeDraft(recipe, state.units),
    };
  };
  const saved = new Set(
    state.collection.recipes.map((recipe) => recipe.recipeId),
  );
  return [
    ...(state.creating === null ? [] : [entry(state.creating, null)]),
    ...state.collection.recipes.map((recipe) => entry(recipe.recipeId, recipe)),
    ...[...state.sheets.keys()]
      .filter((id) => !saved.has(id) && id !== state.creating)
      .map((id) => entry(id, null)),
  ];
}
/** The row that shows a recipe: its own, or the row of the base of its set. */
function rowOf(
  entries: readonly Readonly<{ id: string; draft: RecipeDraft }>[],
  id: string,
): string {
  for (const [base, members] of flavourSets(entries))
    if (members.some((member) => member.id === id)) return base;
  return id;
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
/** A recipe matches by its name, the name of its flavour or of its set. */
function matchesQuery(query: string, draft: RecipeDraft): boolean {
  const wanted = query.trim().toLocaleLowerCase();
  return [draft.name, draft.flavour?.name, draft.flavour?.setName].some(
    (name) => name?.toLocaleLowerCase().includes(wanted) ?? false,
  );
}

export function RecipesPage(props: Props): React.ReactNode {
  const workspace = React.useRef<RecipesWorkspace | null>(null);
  const surface = React.useRef<HTMLDivElement>(null);
  const language = useLanguage();
  const location = useLocation();
  const navigate = useNavigate();
  // With the chat open, the page beside it has the address.
  const address = pageAddress(location);
  const clearAddress = (): void => {
    const link = pageLink(location, address.pathname);
    void navigate(link.to, { replace: true, state: link.state });
  };
  const [methodShown, showMethod] = useMethodShown();
  const [open, setOpen] = React.useState<string | null>(null);
  // Plan 111: the other people on the page, and their new revisions.
  const room = useRecipeRoom({
    organisationId: props.organisationId,
    surface,
    open,
    changed: (event) => workspace.current?.revised(event),
    rejoined: () => void workspace.current?.checkRevisions(),
    show: (row) => workspace.current?.showRow(row),
  });
  return (
    <div ref={surface} className="recipes-room">
      <RecipesWorkspace
        ref={workspace}
        {...props}
        language={language}
        pathname={address.pathname}
        search={address.search}
        clearAddress={clearAddress}
        methodShown={methodShown}
        showMethod={showMethod}
        room={room}
        opened={setOpen}
      />
      <RecipePresenceLayer room={room} open={open} />
      <LeaveGuard
        page="recipes"
        unsaved={hasUnsavedRecipe.bind(null, workspace)}
        title={RECIPES_MESSAGES[language].leaveRecipe}
      />
    </div>
  );
}
function hasUnsavedRecipe(
  workspace: React.RefObject<RecipesWorkspace | null>,
): boolean {
  return workspace.current?.hasUnsavedChanges() ?? false;
}
