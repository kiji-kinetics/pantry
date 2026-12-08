import React from "react";
import { ArrowDown, ArrowUp, Plus, X } from "lucide-react";
import { RECIPE_METHOD_LIMITS } from "@kiji-kinetics/commerce-contracts";
import type {
  CostUnit,
  RecipeCollection,
} from "@kiji-kinetics/kitchen-control-api";
import { blankStep, type DraftLine, type DraftStep } from "./recipe-draft";
import {
  stepEditText,
  stepMention,
  stepParts,
  stepSavedText,
  type StepIngredient,
} from "./recipe-method-text";
import type { RecipesText } from "./recipes-messages";

type Props = Readonly<{
  words: RecipesText["sheet"];
  unitNames: Readonly<Record<CostUnit, string>>;
  steps: readonly DraftStep[];
  /** The lines of the recipe: a step shows the quantity of a line. */
  lines: readonly DraftLine[];
  items: RecipeCollection["items"];
  editable: boolean;
  change(steps: readonly DraftStep[]): void;
}>;

/**
 * The method of a recipe: its steps, in order. A step names an ingredient
 * with `@`, and shows the quantity of that ingredient from the grid. A press
 * on a step opens it for an edit.
 */
export function RecipeMethod(props: Props): React.ReactNode {
  const { words, steps, lines, items } = props;
  const [editing, setEditing] = React.useState<string | null>(null);
  if (steps.length === 0 && !props.editable) return null;

  const nameOf = (itemId: string): string | undefined =>
    items.find((item) => item.id === itemId)?.name;
  const ingredients: StepIngredient[] = [];
  for (const line of lines) {
    const name = nameOf(line.itemId);
    if (name !== undefined) ingredients.push({ id: line.itemId, name });
  }
  const quantityOf = (itemId: string): string | null => {
    const line = lines.find((candidate) => candidate.itemId === itemId);
    return line === undefined || line.unit === null || line.amount.trim() === ""
      ? null
      : `${line.amount.trim()} ${props.unitNames[line.unit]}`;
  };
  /** A step as a person reads it: each ingredient with its quantity. */
  const stepText = (step: DraftStep): React.ReactNode =>
    step.text === "" ? (
      <span className="recipe-step-empty">{words.emptyStep}</span>
    ) : (
      stepParts(step.text).map((part, position) =>
        part.kind === "text" ? (
          <React.Fragment key={position}>{part.text}</React.Fragment>
        ) : (
          <span key={position} className="recipe-step-item">
            {nameOf(part.itemId) ?? words.unknownIngredient}
            {quantityOf(part.itemId) === null ? null : (
              <>
                {" "}
                <strong>{quantityOf(part.itemId)}</strong>
              </>
            )}
          </span>
        ),
      )
    );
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

  return (
    <section className="recipe-method" aria-label={words.method}>
      <h3>{words.method}</h3>
      {steps.length === 0 ? null : (
        <ol className="recipe-steps">
          {steps.map((step, index) => {
            const number = index + 1;
            const open = props.editable && editing === step.key;
            return (
              <li key={step.key}>
                <span className="recipe-step-number" aria-hidden="true">
                  {number}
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
                      aria-label={words.stepText(number)}
                      value={stepEditText(step.text, nameOf)}
                      onChange={(event) => {
                        const text = stepSavedText(
                          event.currentTarget.value,
                          ingredients,
                        );
                        if ([...text].length <= RECIPE_METHOD_LIMITS.text)
                          setStep(step.key, { text });
                      }}
                    />
                    <div className="recipe-step-tools">
                      <input
                        className="recipe-step-detail-input"
                        aria-label={words.stepDetailOf(number)}
                        placeholder={words.stepDetail}
                        maxLength={RECIPE_METHOD_LIMITS.detail}
                        value={step.detail}
                        onChange={(event) =>
                          setStep(step.key, {
                            detail: event.currentTarget.value,
                          })
                        }
                      />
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
                    title={words.editStep(number)}
                    onClick={() => setEditing(step.key)}
                  >
                    {stepText(step)}
                  </button>
                ) : (
                  <span className="recipe-step-view">{stepText(step)}</span>
                )}
                {open ? (
                  <span className="recipe-step-actions">
                    <button
                      type="button"
                      disabled={index === 0}
                      aria-label={words.moveStepUp(number)}
                      onClick={() => move(index, -1)}
                    >
                      <ArrowUp size={15} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      disabled={index === steps.length - 1}
                      aria-label={words.moveStepDown(number)}
                      onClick={() => move(index, 1)}
                    >
                      <ArrowDown size={15} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      aria-label={words.removeStep(number)}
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
