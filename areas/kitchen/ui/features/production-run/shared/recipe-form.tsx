import React from "react";
import { errorMessage } from "@kiji-kinetics/std";
import {
  ChoiceCards,
  type ChoiceCardOption,
} from "@kiji-kinetics/ui/choice-cards";
import { Button } from "@kiji-kinetics/ui/index";
import { Select } from "@kiji-kinetics/ui/select";
import { useMessages } from "@kiji-kinetics/ui/language";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";
import { RECIPE_MESSAGES } from "../recipe-messages";
import { authorHobItems, RECIPE_VIEW_WORDS } from "../recipe-view-words";
import { inductionHob, type InductionHob } from "./induction-hob";

type Choice<Value extends string> = Readonly<{ value: Value; label: string }>;

function renderChoice(item: Choice<string>): React.ReactNode {
  return (
    <Select.Item key={item.value} value={item.value}>
      {item.label}
    </Select.Item>
  );
}

const CARD_OPTIONS = 4;

const SetupForm = React.createContext(false);

export function RecipeSetupForms(
  props: Readonly<{ children: React.ReactNode }>,
): React.ReactNode {
  return <SetupForm.Provider value>{props.children}</SetupForm.Provider>;
}

function bracketPart(label: string): readonly [string, string | null] {
  const parts = /^(.+?)\s*[(（]([^()（）]+)[)）]$/u.exec(label);
  return parts === null ? [label, null] : [parts[1] ?? label, parts[2] ?? null];
}

function cardOption<Value extends string>(
  item: Choice<Value>,
): ChoiceCardOption<Value> {
  const [label, detail] = bracketPart(item.label);
  if (detail !== null) {
    return { value: item.value, label, detail, name: item.label };
  }
  const dot = item.label.indexOf(" · ");
  if (dot > 0 && item.label.length > 26) {
    return {
      value: item.value,
      label: item.label.slice(0, dot),
      detail: item.label.slice(dot + 3),
      name: item.label,
    };
  }
  return item;
}

const UNIT = /^(?:\S{1,4}|[a-z]{5,7})$/u;

export function RecipeNumber(
  props: Readonly<
    { label: string; name?: string } & Pick<
      React.ComponentProps<"input">,
      "min" | "max" | "step" | "value" | "onChange"
    >
  >,
): React.ReactNode {
  const { label, name: fieldName = label, ...field } = props;
  const [name, bracket] = bracketPart(label);
  const [first = "", ...rest] = bracket === null ? [] : bracket.split(" · ");
  const unit = UNIT.test(first) ? first : null;
  return (
    <label className="recipe-number">
      {unit === null ? label : [name, ...rest].join(" · ")}
      <span className="recipe-number-box">
        <input type="number" aria-label={fieldName} {...field} />
        {unit !== null && <span aria-hidden="true">{unit}</span>}
      </span>
    </label>
  );
}

export function RecipeChoice<Value extends string>(
  props: Readonly<{
    label: React.ReactNode;
    items: readonly Choice<Value>[];
    value: Value;
    choose(value: Value): void;
    triggerLabel?: string;
  }>,
): React.ReactNode {
  const cards = React.useContext(SetupForm);
  if (cards && props.items.length <= CARD_OPTIONS) {
    return (
      <ChoiceCards
        label={props.label}
        name={props.triggerLabel}
        options={props.items.map(cardOption)}
        value={props.value}
        onChange={props.choose}
      />
    );
  }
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

export async function prepareRecipe<Source>(
  author: Readonly<{
    mounted(): boolean;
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

export function RecipeScenarioForm(
  props: Readonly<{
    label?: string;
    notice: string;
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
      <Button type="submit">{props.submit ?? messages.apply}</Button>
      <p role="status">{props.notice}</p>
    </form>
  );
}

export type AuthorText = Readonly<{
  label: string;
  heading?: string;
  notes: readonly React.ReactNode[];
  legend?: string;
  prepare: React.ReactNode;
}>;

export function RecipeAuthorForm(
  props: Readonly<{
    text: AuthorText;
    fieldset?: boolean;
    busy?: boolean;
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

export type NumericFieldSpec = Readonly<{
  key: string;
  label: string;
  min: number;
  max: number;
  step: number;
  initial: number;
}>;

export function NumericRecipeAuthor<Source>(
  props: Readonly<{
    text: AuthorText;
    preparingNotice: string;
    fields: readonly NumericFieldSpec[];
    prepare(
      values: Readonly<Record<string, number>>,
    ): Promise<Prepared<Source>>;
    prepared(source: Source): void;
  }>,
): React.ReactNode {
  const [values, setValues] = React.useState<Readonly<Record<string, string>>>(
    () =>
      Object.fromEntries(
        props.fields.map((field) => [field.key, String(field.initial)]),
      ),
  );
  const [busy, setBusy] = React.useState(false);
  const [notice, setNotice] = React.useState("");
  const mounted = React.useRef(true);
  React.useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  async function submit(
    event: React.FormEvent<HTMLFormElement>,
  ): Promise<void> {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setNotice(props.preparingNotice);
    const numbers = Object.fromEntries(
      props.fields.map((field) => [
        field.key,
        Number(values[field.key] ?? field.initial),
      ]),
    );
    await prepareRecipe<Source>(
      {
        mounted: () => mounted.current,
        ready: (nextNotice) => {
          setBusy(false);
          setNotice(nextNotice);
        },
        prepared: props.prepared,
      },
      () => props.prepare(numbers),
    );
  }

  return (
    <RecipeAuthorForm
      text={props.text}
      fieldset
      busy={busy}
      notice={notice}
      submit={submit}
    >
      {props.fields.map((field) => (
        <RecipeNumber
          key={field.key}
          label={field.label}
          min={field.min}
          max={field.max}
          step={field.step}
          value={values[field.key] ?? String(field.initial)}
          onChange={(event) => {
            const next = event.currentTarget.value;
            setValues((current) => ({ ...current, [field.key]: next }));
          }}
        />
      ))}
    </RecipeAuthorForm>
  );
}

export function HobRecipeAuthorForm(
  props: Readonly<{
    text: AuthorText;
    notice?: string;
    submit(event: React.FormEvent<HTMLFormElement>): void;
    hob: Readonly<{
      label?: string;
      value: InductionHob;
      choose(hob: InductionHob): void;
      previewChanged?: (preview: Readonly<{ hob: InductionHob }>) => void;
    }>;
    children: React.ReactNode;
  }>,
): React.ReactNode {
  const words = useMessages(RECIPE_VIEW_WORDS);
  return (
    <RecipeAuthorForm
      text={props.text}
      notice={props.notice}
      submit={props.submit}
    >
      <RecipeChoice
        label={props.hob.label ?? words.inductionHobModel}
        items={authorHobItems(words)}
        value={props.hob.value}
        choose={(value) => {
          const hob = inductionHob(value);
          props.hob.choose(hob);
          props.hob.previewChanged?.({ hob });
        }}
      />
      {props.children}
    </RecipeAuthorForm>
  );
}

export function useRecipePrepare<Source>(
  preparingNotice: string,
  onPrepared: (source: Source) => void,
  run: () => Promise<Prepared<Source>>,
): Readonly<{
  busy: boolean;
  notice: string;
  submit(event: React.FormEvent): Promise<void>;
}> {
  const [busy, setBusy] = React.useState(false);
  const [notice, setNotice] = React.useState("");
  const active = React.useRef(true);
  React.useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  async function submit(event: React.FormEvent): Promise<void> {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setNotice(preparingNotice);
    const result = await run();
    if (!active.current) return;
    setBusy(false);
    setNotice(result.ok ? "" : result.error);
    if (result.ok) onPrepared(result.value);
  }
  return { busy, notice, submit };
}
