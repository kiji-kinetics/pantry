import React from "react";
import { errorMessage } from "@kiji-kinetics/std";
import { Select } from "@kiji-kinetics/ui/select";
import { useMessages } from "@kiji-kinetics/ui/language";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";
import { RECIPE_MESSAGES } from "../recipe-messages";
import { authorHobItems, RECIPE_VIEW_WORDS } from "../recipe-view-words";
import { inductionHob, type InductionHob } from "./induction-hob";

type Choice<Value extends string> = Readonly<{ value: Value; label: string }>;

/** One item of a recipe dropdown. */
function renderChoice(item: Choice<string>): React.ReactNode {
  return (
    <Select.Item key={item.value} value={item.value}>
      {item.label}
    </Select.Item>
  );
}

/** A labelled dropdown of a recipe author or a scenario form. */
export function RecipeChoice<Value extends string>(
  props: Readonly<{
    label: React.ReactNode;
    items: readonly Choice<Value>[];
    value: Value;
    choose(value: Value): void;
    /** The trigger's own accessible name, when the label does not give it. */
    triggerLabel?: string;
  }>,
): React.ReactNode {
  return (
    <label>
      {props.label}
      <Select.Root
        items={props.items}
        value={props.value}
        onValueChange={(value) => {
          if (value !== null) {
            props.choose(value);
          }
        }}
      >
        <Select.Trigger aria-label={props.triggerLabel}>
          <Select.Value />
        </Select.Trigger>
        <Select.Popup>{props.items.map(renderChoice)}</Select.Popup>
      </Select.Root>
    </label>
  );
}

type Prepared<Source> =
  | Readonly<{ ok: true; value: Source }>
  | Readonly<{ ok: false; error: string }>;

/**
 * Prepares the recipe of an author form. The form is ready again after each
 * result, because it can stay open behind the recipe view: with no notice
 * after a recipe, and with the reason after a refusal or an error. An author
 * that closed meanwhile shows nothing.
 */
export async function prepareRecipe<Source>(
  author: Readonly<{
    mounted(): boolean;
    /** The form takes input again and shows this notice. */
    ready(notice: string): void;
    prepared(source: Source): void;
  }>,
  prepare: () => Promise<Prepared<Source>>,
  fallback = RECIPE_MESSAGES[portalLanguage()].form.notPrepared,
): Promise<void> {
  try {
    const result = await prepare();
    if (!author.mounted()) {
      return;
    }
    if (result.ok) {
      author.ready("");
      author.prepared(result.value);
    } else {
      author.ready(result.error);
    }
  } catch (error) {
    if (author.mounted()) {
      author.ready(errorMessage(error, fallback));
    }
  }
}

/** The scenario form of a recipe workspace: its fields, the submit button and the notice. */
export function RecipeScenarioForm(
  props: Readonly<{
    label?: string;
    notice: string;
    /** The submit button's words; "Apply scenario" when none. */
    submit?: string;
    apply(): void;
    children: React.ReactNode;
  }>,
): React.ReactNode {
  const messages = useMessages(RECIPE_MESSAGES).form;
  return (
    <form
      aria-label={props.label}
      onSubmit={(event) => {
        event.preventDefault();
        props.apply();
      }}
    >
      {props.children}
      <button type="submit">{props.submit ?? messages.apply}</button>
      <p role="status">{props.notice}</p>
    </form>
  );
}

/** The words of a recipe author's frame. */
export type AuthorText = Readonly<{
  /** The form's name for a screen reader. */
  label: string;
  heading?: string;
  notes: readonly React.ReactNode[];
  /** The name of the fieldset, when the form has one. */
  legend?: string;
  prepare: React.ReactNode;
}>;

/**
 * The frame of a recipe author: its name for a screen reader, an optional
 * heading, its notes, its fields, the prepare button and the status line.
 * With `fieldset`, the fields and the button sit in a fieldset, which
 * `busy` disables while a preparation runs.
 */
export function RecipeAuthorForm(
  props: Readonly<{
    text: AuthorText;
    fieldset?: boolean;
    busy?: boolean;
    /** The status line; a form without one leaves it out. */
    notice?: string;
    submit(event: React.FormEvent<HTMLFormElement>): void;
    children: React.ReactNode;
  }>,
): React.ReactNode {
  const { text } = props;
  const fields = (
    <>
      {props.children}
      <button type="submit">{text.prepare}</button>
    </>
  );
  return (
    <form aria-label={text.label} onSubmit={props.submit}>
      {text.heading !== undefined && <h3>{text.heading}</h3>}
      {text.notes.map((note, index) => (
        <p key={index}>{note}</p>
      ))}
      {props.fieldset !== true ? (
        fields
      ) : (
        <fieldset disabled={props.busy}>
          {text.legend !== undefined && <legend>{text.legend}</legend>}
          {fields}
        </fieldset>
      )}
      {props.notice !== undefined && <p role="status">{props.notice}</p>}
    </form>
  );
}

/** The hob choice of a recipe author. */
export function AuthorHobChoice(
  props: Readonly<{
    /** The field's name; "Induction hob model" when none. */
    label?: string;
    value: InductionHob;
    choose(hob: InductionHob): void;
  }>,
): React.ReactNode {
  const words = useMessages(RECIPE_VIEW_WORDS);
  return (
    <RecipeChoice
      label={props.label ?? words.inductionHobModel}
      items={authorHobItems(words)}
      value={props.value}
      choose={(value) => props.choose(inductionHob(value))}
    />
  );
}
