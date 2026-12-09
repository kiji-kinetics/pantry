import React from "react";
import { ArrowDown, ArrowUp, Plus, X } from "lucide-react";
import { RECIPE_METHOD_LIMITS } from "@kiji-kinetics/commerce-contracts";
import type {
  CostUnit,
  RecipeCollection,
} from "@kiji-kinetics/kitchen-control-api";
import { Select } from "@kiji-kinetics/ui/index";
import { blankStep, type DraftLine, type DraftStep } from "./recipe-draft";
import {
  stepEditText,
  stepMention,
  stepParts,
  stepSavedText,
  type StepIngredient,
} from "./recipe-method-text";
import type { RecipesText } from "./recipes-messages";

/** A flavour that a step can be for. */
type StepFlavour = Readonly<{ id: string; name: string }>;

type Props = Readonly<{
  words: RecipesText["sheet"];
  steps: readonly DraftStep[];
  /** The ingredients that a step can name. */
  ingredients: readonly StepIngredient[];
  /**
   * The quantity of an ingredient as a step shows it: for one flavour, or
   * for a step that all flavours share (null). Null with no quantity.
   */
  quantityOf(itemId: string, flavour: string | null): string | null;
  /** The flavours of a set; a recipe alone has none. */
  flavours?: readonly StepFlavour[];
  editable: boolean;
  change(steps: readonly DraftStep[]): void;
}>;

/** The ingredients of the lines of a recipe, as a step names them. */
export function stepIngredients(
  lines: readonly Pick<DraftLine, "itemId">[],
  items: RecipeCollection["items"],
): readonly StepIngredient[] {
  const ingredients: StepIngredient[] = [];
  for (const line of lines) {
    const name = items.find((item) => item.id === line.itemId)?.name;
    if (name !== undefined && !ingredients.some(({ id }) => id === line.itemId))
      ingredients.push({ id: line.itemId, name });
  }
  return ingredients;
}

/** The quantity of a line as a step shows it: "180 g". */
export function lineQuantityText(
  line: DraftLine | undefined,
  unitNames: Readonly<Record<CostUnit, string>>,
): string | null {
  return line === undefined || line.unit === null || line.amount.trim() === ""
    ? null
    : `${line.amount.trim()} ${unitNames[line.unit]}`;
}

/** The text of a step as a person reads it: each ingredient with its quantity. */
export function StepText(
  props: Readonly<{
    text: string;
    /** The name of an ingredient; undefined for an item that is gone. */
    nameOf(itemId: string): string | undefined;
    quantityOf(itemId: string): string | null;
    unknown: string;
  }>,
): React.ReactNode {
  return stepParts(props.text).map((part, position) =>
    part.kind === "text" ? (
      <React.Fragment key={position}>{part.text}</React.Fragment>
    ) : (
      <span key={position} className="recipe-step-item">
        {props.nameOf(part.itemId) ?? props.unknown}
        {props.quantityOf(part.itemId) === null ? null : (
          <>
            {" "}
            <strong>{props.quantityOf(part.itemId)}</strong>
          </>
        )}
      </span>
    ),
  );
}

/**
 * The method of a recipe: its steps, in order. A step names an ingredient
 * with `@`, and shows the quantity of that ingredient from the grid. A press
 * on a step opens it for an edit. In a set of flavours, a step can be for
 * one flavour: it shows under the step before it, with the name of the
 * flavour.
 */
export function RecipeMethod(props: Props): React.ReactNode {
  const { words, steps, ingredients } = props;
  const flavours = props.flavours ?? [];
  const [editing, setEditing] = React.useState<string | null>(null);
  if (steps.length === 0 && !props.editable) return null;

  const nameOf = (itemId: string): string | undefined =>
    ingredients.find((ingredient) => ingredient.id === itemId)?.name;
  const setStep = (key: string, patch: Partial<DraftStep>): void =>
    props.change(
      steps.map((step) => (step.key === key ? { ...step, ...patch } : step)),
    );
  const move = (index: number, by: -1 | 1): void => {
    const step = steps[index];
    const other = steps[index + by];
    if (step === undefined || other === undefined) return;
    const next = [...steps];
    next[index] = other;
    next[index + by] = step;
    props.change(next);
  };
  const add = (): void => {
    const step = blankStep();
    props.change([...steps, step]);
    setEditing(step.key);
  };
  const forChoices = [
    { value: "", label: words.allFlavours },
    ...flavours.map((flavour) => ({ value: flavour.id, label: flavour.name })),
  ];
  // A step for one flavour has no number: it belongs to the step before it.
  let shared = 0;

  return (
    <section className="recipe-method" aria-label={words.method}>
      <h3>
        {words.method}
        {flavours.length === 0 ? null : <span>{words.flavourSteps}</span>}
      </h3>
      {steps.length === 0 ? null : (
        <ol className="recipe-steps">
          {steps.map((step, index) => {
            const position = index + 1;
            const flavour =
              step.flavour === null
                ? undefined
                : (flavours.find(({ id }) => id === step.flavour) ?? {
                    id: step.flavour,
                    name: words.unknownFlavour,
                  });
            if (flavour === undefined) shared += 1;
            const open = props.editable && editing === step.key;
            const text =
              step.text === "" ? (
                <span className="recipe-step-empty">{words.emptyStep}</span>
              ) : (
                <StepText
                  text={step.text}
                  nameOf={nameOf}
                  quantityOf={(itemId) =>
                    props.quantityOf(itemId, step.flavour)
                  }
                  unknown={words.unknownIngredient}
                />
              );
            const view = (
              <>
                {flavour === undefined ? null : (
                  <span className="recipe-step-flavour">{flavour.name}</span>
                )}
                {text}
              </>
            );
            return (
              <li key={step.key} data-flavour={flavour !== undefined}>
                <span className="recipe-step-number" aria-hidden="true">
                  {flavour === undefined ? shared : ""}
                </span>
                {open ? (
                  <div className="recipe-step-edit">
                    <textarea
                      autoFocus
                      // A person goes on at the end of the step.
                      onFocus={(event) =>
                        event.currentTarget.setSelectionRange(
                          event.currentTarget.value.length,
                          event.currentTarget.value.length,
                        )
                      }
                      rows={2}
                      aria-label={words.stepText(position)}
                      value={stepEditText(step.text, nameOf)}
                      onChange={(event) => {
                        const saved = stepSavedText(
                          event.currentTarget.value,
                          ingredients,
                        );
                        if ([...saved].length <= RECIPE_METHOD_LIMITS.text)
                          setStep(step.key, { text: saved });
                      }}
                    />
                    <div className="recipe-step-tools">
                      <input
                        className="recipe-step-detail-input"
                        aria-label={words.stepDetailOf(position)}
                        placeholder={words.stepDetail}
                        maxLength={RECIPE_METHOD_LIMITS.detail}
                        value={step.detail}
                        onChange={(event) =>
                          setStep(step.key, {
                            detail: event.currentTarget.value,
                          })
                        }
                      />
                      <input
                        className="recipe-step-minutes-input"
                        inputMode="numeric"
                        aria-label={words.stepMinutesOf(position)}
                        placeholder={words.stepMinutes}
                        maxLength={5}
                        value={step.minutes}
                        onChange={(event) =>
                          setStep(step.key, {
                            minutes: event.currentTarget.value.replace(
                              /\D/gu,
                              "",
                            ),
                          })
                        }
                      />
                      <label
                        className="recipe-step-waiting"
                        title={words.stepWaitingOf(position)}
                      >
                        <input
                          type="checkbox"
                          checked={step.waiting}
                          onChange={(event) =>
                            setStep(step.key, {
                              waiting: event.currentTarget.checked,
                            })
                          }
                        />
                        {words.stepWaiting}
                      </label>
                      {flavours.length === 0 ? null : (
                        <Select.Root
                          items={forChoices}
                          value={step.flavour ?? ""}
                          onValueChange={(next) => {
                            if (typeof next === "string")
                              setStep(step.key, {
                                flavour: next === "" ? null : next,
                              });
                          }}
                        >
                          <Select.Trigger
                            className="recipe-step-for"
                            aria-label={words.stepFor(position)}
                          >
                            <Select.Value />
                          </Select.Trigger>
                          <Select.Popup>
                            {forChoices.map((choice) => (
                              <Select.Item
                                key={choice.value}
                                value={choice.value}
                              >
                                {choice.label}
                              </Select.Item>
                            ))}
                          </Select.Popup>
                        </Select.Root>
                      )}
                      {ingredients.length === 0 ? null : (
                        <span className="recipe-step-insert">
                          {words.nameIngredient}
                          {ingredients.map((ingredient) => (
                            <button
                              key={ingredient.id}
                              type="button"
                              onClick={() =>
                                setStep(step.key, {
                                  text: `${step.text}${step.text === "" || step.text.endsWith(" ") ? "" : " "}${stepMention(ingredient.id)} `,
                                })
                              }
                            >
                              {ingredient.name}
                            </button>
                          ))}
                        </span>
                      )}
                    </div>
                  </div>
                ) : props.editable ? (
                  <button
                    type="button"
                    className="recipe-step-view"
                    title={words.editStep(position)}
                    onClick={() => setEditing(step.key)}
                  >
                    {view}
                  </button>
                ) : (
                  <span className="recipe-step-view">{view}</span>
                )}
                {open ? (
                  <span className="recipe-step-actions">
                    <button
                      type="button"
                      disabled={index === 0}
                      aria-label={words.moveStepUp(position)}
                      onClick={() => move(index, -1)}
                    >
                      <ArrowUp size={15} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      disabled={index === steps.length - 1}
                      aria-label={words.moveStepDown(position)}
                      onClick={() => move(index, 1)}
                    >
                      <ArrowDown size={15} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      aria-label={words.removeStep(position)}
                      onClick={() =>
                        props.change(
                          steps.filter((other) => other.key !== step.key),
                        )
                      }
                    >
                      <X size={15} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      className="recipe-step-done"
                      onClick={() => setEditing(null)}
                    >
                      {words.stepDone}
                    </button>
                  </span>
                ) : step.detail.trim() === "" ? null : (
                  <span className="recipe-step-detail">{step.detail}</span>
                )}
              </li>
            );
          })}
        </ol>
      )}
      {props.editable && steps.length < RECIPE_METHOD_LIMITS.steps ? (
        <button type="button" className="recipe-sheet-add" onClick={add}>
          <Plus size={14} aria-hidden="true" />
          <span>{words.addStep}</span>
        </button>
      ) : null}
    </section>
  );
}
