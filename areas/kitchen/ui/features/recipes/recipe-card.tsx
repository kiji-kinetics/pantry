import React from "react";
import type {
  CostUnit,
  RecipeCollection,
} from "@kiji-kinetics/kitchen-control-api";
import { formatMoneyMinor } from "@kiji-kinetics/ui/formatting";
import { Button, ProductThumb, SegmentedChoice } from "@kiji-kinetics/ui/index";
import { portalLocale } from "@kiji-kinetics/ui/language-state";
import { formatCostQuantity } from "../costs/api";
import { unitCostText } from "./api";
import { draftCost, draftWeights, draftYield } from "./recipe-draft";
import type { SetMember } from "./recipe-flavours";
import { StepText } from "./recipe-method";
import type { RecipesText } from "./recipes-messages";

type Props = Readonly<{
  text: RecipesText;
  unitNames: Readonly<Record<CostUnit, string>>;
  /** The name of the recipe, or of the set of flavours. */
  title: string;
  photo: string | undefined;
  /** The recipe; for a set, each flavour, with the base first. */
  members: readonly SetMember[];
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

const BATCH_CHOICES = [1, 2, 3] as const;

/**
 * The card of one recipe, for the bench: the ingredients and the steps of
 * one flavour, for one, two or three batches. A baker reads it and marks
 * what is weighed. It changes nothing of the recipe.
 */
export function RecipeCard(props: Props): React.ReactNode {
  const { text, members, items } = props;
  const words = text.card;
  const base = members[0];
  const [batches, setBatches] = React.useState<number>(1);
  const [chosen, setChosen] = React.useState<string | null>(null);
  const [weighed, setWeighed] = React.useState<ReadonlySet<string>>(new Set());
  if (base === undefined) return null;
  const member = members.find((candidate) => candidate.id === chosen) ?? base;
  const { draft } = member;
  const lines = draft.lines.filter((line) => line.itemId !== "");
  const nameOf = (itemId: string): string | undefined =>
    items.find((item) => item.id === itemId)?.name;
  /** The quantity of an ingredient for the chosen batches: "360 g". */
  const quantityOf = (itemId: string): string | null => {
    const line = lines.find((candidate) => candidate.itemId === itemId);
    const amount = line === undefined ? Number.NaN : Number(line.amount);
    if (line === undefined || line.unit === null || !Number.isFinite(amount))
      return null;
    const scaled = (amount * batches).toLocaleString(portalLocale(), {
      maximumFractionDigits: 3,
    });
    return line.unit === "each"
      ? scaled
      : `${scaled} ${props.unitNames[line.unit]}`;
  };
  // The steps of a set are on its base: the shared steps, and the steps of
  // the chosen flavour.
  const steps = base.draft.method.filter(
    (step) => step.flavour === null || step.flavour === member.id,
  );
  const stocked = draft.output.kind === "stocked";
  const made = draftYield(draft);
  const outputUnit =
    draft.output.kind === "stocked"
      ? items.find(
          (item) =>
            draft.output.kind === "stocked" && item.id === draft.output.itemId,
        )?.baseUnit
      : undefined;
  const cost =
    props.rates === null ? null : draftCost(draft, items, props.rates);
  const weight = draftWeights(draft, items).total * batches;
  const facts = [
    made === null || outputUnit === undefined
      ? null
      : words.makes(
          (made * batches).toLocaleString(portalLocale()),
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
        <SegmentedChoice
          label={words.batchChoice}
          options={BATCH_CHOICES.map((count) => ({
            value: String(count),
            label: stocked ? words.batches(count) : words.servings(count),
          }))}
          value={String(batches)}
          onChange={(value) => setBatches(Number(value))}
        />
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
              stocked ? words.forBatches(batches) : words.forServings(batches),
              weight > 0
                ? words.weightInAll(formatCostQuantity(weight, "gram"))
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
            {steps.map((step, index) => (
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
              </li>
            ))}
          </ol>
        </section>
      )}
    </article>
  );
}
