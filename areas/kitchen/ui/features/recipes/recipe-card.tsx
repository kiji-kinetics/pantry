import React from "react";
import type {
  CostUnit,
  RecipeCollection,
} from "@kiji-kinetics/kitchen-control-api";
import { BenchTimerButton } from "@kiji-kinetics/ui/bench-timer-parts";
import { formatMoneyMinor } from "@kiji-kinetics/ui/formatting";
import { Button, ProductThumb, SegmentedChoice } from "@kiji-kinetics/ui/index";
import { portalLocale } from "@kiji-kinetics/ui/language-state";
import { StepperField } from "@kiji-kinetics/ui/stepper-field";
import { formatCostQuantity, formatScaleQuantity } from "../costs/api";
import { unitCostText } from "./api";
import {
  draftCost,
  draftWeights,
  draftYield,
  stepMinutes,
  type RecipeDraft,
} from "./recipe-draft";
import type { SetMember } from "./recipe-flavours";
import { StepText } from "./recipe-method";
import type { RecipesText } from "./recipes-messages";

type Props = Readonly<{
  /** The timers of the card are those of this Organisation. */
  organisationId: string;
  text: RecipesText;
  unitNames: Readonly<Record<CostUnit, string>>;
  /** The name of the recipe, or of the set of flavours. */
  title: string;
  photo: string | undefined;
  /** The recipe; for a set, each flavour, with the base first. */
  members: readonly SetMember[];
  /** The flavour that the address names; null for the base. */
  flavour: string | null;
  /** The size that the address names, such as the pieces of a bake. */
  pieces: number | null;
  /** The address of this card for a recipe and a size. */
  address(recipeId: string, pieces: number): string;
  items: RecipeCollection["items"];
  rates: ReadonlyMap<string, number | null> | null;
  currency: string;
  /** The saved revision; null for a recipe that is not saved yet. */
  revision: number | null;
  canEdit: boolean;
  back(): void;
  /** Opens the sheet of the recipe. */
  edit(): void;
}>;

/**
 * What the size of a card counts, and how much of it one batch makes. A
 * recipe that makes stock in pieces counts pieces, and one that makes a
 * whole number of grams or millilitres counts those. A recipe that is made
 * to order counts servings. A recipe with no yield, or with a yield that is
 * no whole number, counts batches.
 */
type CardSize = Readonly<{
  kind: "pieces" | "quantity" | "servings" | "batches";
  batch: number;
  /** The unit of a quantity; undefined for the other kinds. */
  unit: CostUnit | undefined;
}>;

function cardSize(
  draft: RecipeDraft,
  outputUnit: CostUnit | undefined,
): CardSize {
  if (draft.output.kind !== "stocked")
    return { kind: "servings", batch: 1, unit: undefined };
  const made = draftYield(draft);
  if (made === null || outputUnit === undefined || !Number.isInteger(made))
    return { kind: "batches", batch: 1, unit: undefined };
  return outputUnit === "each"
    ? { kind: "pieces", batch: made, unit: undefined }
    : { kind: "quantity", batch: made, unit: outputUnit };
}

/** The card takes a size up to this many batches. */
const MOST_BATCHES = 1_000;

/**
 * The card of one recipe, for the bench: the ingredients and the steps of
 * one flavour, for the pieces that the baker makes now. Each amount reads as
 * a scale shows it. A baker marks what is weighed, and starts a timer on a
 * step that needs no hands. The card changes nothing of the recipe.
 */
export function RecipeCard(props: Props): React.ReactNode {
  const { text, members, items } = props;
  const words = text.card;
  const base = members[0];
  const [typed, setTyped] = React.useState<number | null>(props.pieces);
  const [chosen, setChosen] = React.useState<string | null>(props.flavour);
  const [weighed, setWeighed] = React.useState<ReadonlySet<string>>(new Set());
  if (base === undefined) return null;
  const member = members.find((candidate) => candidate.id === chosen) ?? base;
  const { draft } = member;
  const lines = draft.lines.filter((line) => line.itemId !== "");
  const nameOf = (itemId: string): string | undefined =>
    items.find((item) => item.id === itemId)?.name;
  const stocked = draft.output.kind === "stocked";
  const made = draftYield(draft);
  const outputUnit =
    draft.output.kind === "stocked"
      ? items.find(
          (item) =>
            draft.output.kind === "stocked" && item.id === draft.output.itemId,
        )?.baseUnit
      : undefined;
  const size = cardSize(draft, outputUnit);
  const most = size.batch * MOST_BATCHES;
  // Until the baker chooses a size, the card is for one batch.
  const count = Math.min(typed ?? size.batch, most);
  const scale = count / size.batch;
  /** A size in words: "12 pieces", "1,200 g", "2 servings", "3 batches". */
  const amountText = (value: number): string =>
    size.kind === "quantity"
      ? formatCostQuantity(value, size.unit ?? "gram")
      : words.size[size.kind](
          value.toLocaleString(portalLocale()),
          value === 1,
        );
  /** The quantity of an ingredient for the chosen size: "1,850 g". */
  const quantityOf = (itemId: string): string | null => {
    const line = lines.find((candidate) => candidate.itemId === itemId);
    const amount = line === undefined ? Number.NaN : Number(line.amount);
    return line === undefined || line.unit === null || !Number.isFinite(amount)
      ? null
      : formatScaleQuantity(amount * scale, line.unit);
  };
  // The steps of a set are on its base: the shared steps, and the steps of
  // the chosen flavour.
  const steps = base.draft.method.filter(
    (step) => step.flavour === null || step.flavour === member.id,
  );
  const cost =
    props.rates === null ? null : draftCost(draft, items, props.rates);
  const weight = draftWeights(draft, items).total * scale;
  const facts = [
    made === null || outputUnit === undefined
      ? null
      : words.makes(
          (made * scale).toLocaleString(portalLocale()),
          props.unitNames[outputUnit],
        ),
    cost === null || !cost.complete
      ? null
      : stocked
        ? made === null
          ? null
          : unitCostText(text, cost.total / made, outputUnit, props.currency)
        : text.each(formatMoneyMinor(Math.round(cost.total), props.currency)),
    props.revision === null ? null : text.sheet.revision(props.revision),
  ];
  const toggle = (itemId: string): void => {
    const next = new Set(weighed);
    if (!next.delete(itemId)) next.add(itemId);
    setWeighed(next);
  };
  const done = lines.filter((line) => weighed.has(line.itemId)).length;
  // A timer of a set names the flavour: two flavours can bake at one time.
  const timerName =
    members.length > 1 ? draft.name.trim() || props.title : props.title;
  // One batch where a batch is more than one, and the size of the bake that
  // the address named.
  const shortcuts = [
    size.batch === 1 ? null : { value: size.batch, label: words.size.oneBatch },
    props.pieces === null || props.pieces === size.batch
      ? null
      : { value: props.pieces, label: words.size.thisBake },
  ].filter((shortcut) => shortcut !== null);

  return (
    <article className="recipe-card" aria-label={words.cardOf(props.title)}>
      <div className="recipe-card-bar">
        <Button variant="link" onClick={props.back}>
          {words.back}
        </Button>
        <span className="recipe-card-actions">
          <Button onClick={() => window.print()}>{words.print}</Button>
          {props.canEdit ? (
            <Button onClick={props.edit}>{words.edit}</Button>
          ) : null}
        </span>
      </div>
      <header className="recipe-card-head">
        <ProductThumb title={props.title} imageUrl={props.photo} size="row" />
        <div>
          <h2>{props.title}</h2>
          <p>{facts.filter((fact) => fact !== null).join(" · ")}</p>
        </div>
      </header>
      <div className="recipe-card-choices">
        <div
          className="recipe-card-size"
          role="group"
          aria-label={words.size.choice}
        >
          <StepperField
            label={words.size.field[size.kind]}
            value={count}
            step={size.batch}
            min={1}
            max={most}
            decrease={words.size.less(amountText(size.batch))}
            increase={words.size.more(amountText(size.batch))}
            unit={
              size.kind === "quantity"
                ? props.unitNames[size.unit ?? "gram"]
                : words.size.unit[size.kind]
            }
            onChange={setTyped}
          />
          {shortcuts.map((shortcut) => (
            <Button
              key={shortcut.value}
              aria-pressed={count === shortcut.value}
              onClick={() => setTyped(shortcut.value)}
            >
              {shortcut.label(amountText(shortcut.value))}
            </Button>
          ))}
        </div>
        {members.length < 2 ? null : (
          <SegmentedChoice
            label={words.flavourChoice}
            options={members.map((candidate) => ({
              value: candidate.id,
              label: candidate.draft.flavour?.name || candidate.draft.name,
            }))}
            value={member.id}
            onChange={(value) => {
              setChosen(value);
              setWeighed(new Set());
            }}
          />
        )}
      </div>
      <section aria-label={words.ingredients}>
        <h3>
          {words.ingredients}
          <span>
            {[
              words.size.forAmount(amountText(count)),
              weight > 0
                ? words.weightInAll(formatScaleQuantity(weight, "gram"))
                : null,
              done === 0 ? null : words.weighed(done, lines.length),
            ]
              .filter((fact) => fact !== null)
              .join(" · ")}
          </span>
        </h3>
        <ul className="recipe-card-ingredients">
          {lines.map((line) => (
            <li key={line.itemId}>
              <label>
                <input
                  type="checkbox"
                  checked={weighed.has(line.itemId)}
                  onChange={() => toggle(line.itemId)}
                />
                <span>
                  {nameOf(line.itemId) ?? text.sheet.unknownIngredient}
                </span>
                <strong>{quantityOf(line.itemId) ?? "–"}</strong>
              </label>
            </li>
          ))}
        </ul>
      </section>
      {steps.length === 0 ? null : (
        <section aria-label={text.sheet.method}>
          <h3>
            {text.sheet.method}
            <span>{text.steps(steps.length)}</span>
          </h3>
          <ol className="recipe-steps recipe-card-steps">
            {steps.map((step, index) => {
              // A step that needs no hands has a timer: an oven, a rest.
              const minutes = step.waiting ? stepMinutes(step) : null;
              return (
                <li key={step.key}>
                  <span className="recipe-step-number" aria-hidden="true">
                    {index + 1}
                  </span>
                  <span className="recipe-step-view">
                    <StepText
                      text={step.text}
                      nameOf={nameOf}
                      quantityOf={quantityOf}
                      unknown={text.sheet.unknownIngredient}
                    />
                  </span>
                  {step.detail.trim() === "" ? null : (
                    <span className="recipe-step-detail">{step.detail}</span>
                  )}
                  {minutes === null ? null : (
                    <span className="recipe-card-timer">
                      <BenchTimerButton
                        organisationId={props.organisationId}
                        id={`recipe:${member.id}:${step.key}`}
                        label={words.timerLabel(timerName, index + 1)}
                        of={words.timerOf(index + 1)}
                        minutes={minutes}
                        time={text.timeline.duration(minutes)}
                        href={props.address(member.id, count)}
                      />
                    </span>
                  )}
                </li>
              );
            })}
          </ol>
        </section>
      )}
    </article>
  );
}
