import React from "react";
import type { MadeItems } from "@kiji-kinetics/kitchen-control-api";
import type { RecipesText } from "./recipes-messages";

/*
 * The preparation timeline of a recipe: one row for each part that the
 * recipe uses, then one row for the recipe itself. A row is the timed steps
 * of one recipe, in order: work by hand, and time with no hands (a rest, an
 * oven, a chill). The times come from the steps; a step with no time is not
 * in the timeline.
 */

/** A step with a time, as the timeline reads it. */
type TimedStep = Readonly<{ minutes: number; waiting: boolean }>;

type Row = Readonly<{
  id: string;
  name: string;
  /** A part: the kitchen makes it before the recipe. */
  part: boolean;
  steps: readonly TimedStep[];
  hands: number;
  waiting: number;
}>;

function row(
  id: string,
  name: string,
  part: boolean,
  steps: readonly TimedStep[],
): Row {
  const sum = (waiting: boolean): number =>
    steps
      .filter((step) => step.waiting === waiting)
      .reduce((total, step) => total + step.minutes, 0);
  return { id, name, part, steps, hands: sum(false), waiting: sum(true) };
}

/**
 * The rows of a timeline: each part of the recipe that has a timed step, a
 * part of a part before the part that uses it, then the recipe.
 */
function timelineRows(
  input: Readonly<{
    recipeId: string;
    name: string;
    steps: readonly TimedStep[];
    /** The items that the recipe uses. */
    itemIds: readonly string[];
    made: MadeItems;
  }>,
): readonly Row[] {
  const rows: Row[] = [];
  const seen = new Set([input.recipeId]);
  const visit = (itemIds: readonly string[]): void => {
    for (const itemId of itemIds) {
      const maker = input.made.get(itemId);
      if (maker === undefined || seen.has(maker.recipeId)) continue;
      seen.add(maker.recipeId);
      visit(maker.inputs.map((line) => line.inventoryItemId));
      const steps = (maker.method ?? []).flatMap((step): TimedStep[] =>
        step.minutes === undefined || step.flavour !== undefined
          ? []
          : [{ minutes: step.minutes, waiting: step.waiting === true }],
      );
      if (steps.length > 0)
        rows.push(row(maker.recipeId, maker.name, true, steps));
    }
  };
  visit(input.itemIds);
  if (input.steps.length > 0)
    rows.push(row(input.recipeId, input.name, false, input.steps));
  return rows;
}

/** The distance of two marks of the scale, for a timeline of some minutes. */
function tickStep(minutes: number): number {
  return (
    [10, 15, 30, 60, 120, 180, 360, 720].find((step) => minutes / step <= 8) ??
    1_440
  );
}

type Props = Readonly<{
  words: RecipesText["timeline"];
  recipeId: string;
  name: string;
  steps: readonly TimedStep[];
  itemIds: readonly string[];
  made: MadeItems;
  openRecipe(recipeId: string): void;
}>;

/** The timeline of a recipe; nothing for a recipe with no timed step. */
export function RecipeTimeline(props: Props): React.ReactNode {
  const { words } = props;
  const rows = timelineRows(props);
  if (rows.length === 0) return null;
  const longest = Math.max(...rows.map((entry) => entry.hands + entry.waiting));
  const step = tickStep(longest);
  const scale = Math.ceil(longest / step) * step;
  const ticks = Array.from(
    { length: scale / step + 1 },
    (_, index) => index * step,
  );
  const hands = rows.reduce((total, entry) => total + entry.hands, 0);
  const waiting = rows.reduce((total, entry) => total + entry.waiting, 0);
  const first = rows
    .filter((entry) => entry.part)
    .sort(
      (left, right) =>
        right.hands + right.waiting - (left.hands + left.waiting),
    )[0];
  return (
    <section className="recipe-timeline" aria-label={words.title}>
      <h3>
        {words.title}
        <span>{words.note}</span>
      </h3>
      <div className="recipe-timeline-chart">
        <div className="recipe-timeline-scale" aria-hidden="true">
          {ticks.map((tick) => (
            <span
              key={tick}
              style={{ insetInlineStart: `${(tick / scale) * 100}%` }}
            >
              {tick === scale ? words.minutes(tick) : tick}
            </span>
          ))}
        </div>
        {rows.map((entry) => (
          <div key={entry.id} className="recipe-timeline-row">
            <div className="recipe-timeline-name">
              {entry.part ? (
                <button
                  type="button"
                  className="recipe-timeline-part"
                  aria-label={words.openPart(entry.name)}
                  onClick={() => props.openRecipe(entry.id)}
                >
                  {entry.name}
                </button>
              ) : (
                <strong>{entry.name}</strong>
              )}
              <span>
                {[
                  entry.part ? words.makeFirst : null,
                  entry.hands > 0
                    ? words.byHand(words.duration(entry.hands))
                    : null,
                  entry.waiting > 0
                    ? words.waiting(words.duration(entry.waiting))
                    : null,
                ]
                  .filter((fact) => fact !== null)
                  .join(" · ")}
              </span>
            </div>
            <div
              className="recipe-timeline-track"
              role="img"
              aria-label={words.rowOf(
                entry.name,
                words.duration(entry.hands),
                words.duration(entry.waiting),
              )}
            >
              {entry.steps.map((timed, index) => (
                <span
                  key={index}
                  className="recipe-timeline-bar"
                  data-waiting={timed.waiting}
                  style={{ inlineSize: `${(timed.minutes / scale) * 100}%` }}
                  title={
                    timed.waiting
                      ? words.waiting(words.duration(timed.minutes))
                      : words.byHand(words.duration(timed.minutes))
                  }
                >
                  {/* A short bar has no room for its time: the title has it. */}
                  {timed.minutes / scale < 0.09 ? null : (
                    <span>{words.duration(timed.minutes)}</span>
                  )}
                </span>
              ))}
            </div>
          </div>
        ))}
      </div>
      <p className="recipe-timeline-key">
        <span data-tone="hands">{words.keyHands}</span>
        <span data-tone="waiting">{words.keyWaiting}</span>
      </p>
      <p className="recipe-timeline-sum">
        <strong>{words.byHand(words.duration(hands))}</strong>
        {waiting > 0 ? words.andWaiting(words.duration(waiting)) : "."}
        {first === undefined
          ? null
          : ` ${words.startFirst(first.name, words.duration(first.hands + first.waiting))}`}
      </p>
    </section>
  );
}
