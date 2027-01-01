import type { OperationFact, Words } from "@kiji-kinetics/operations/operation";

type Value = string | number;

export type ChannelSetting<
  Field extends string,
  Key extends string,
> = Readonly<{
  field: Field;
  key: Key;
  label: Words;
  written?: true;
  choices?: Readonly<Record<string, Words>>;
}>;

export function changedSettings<
  Field extends string,
  Key extends string,
  Settings extends Readonly<Record<Key, Value>>,
>(
  settings: readonly ChannelSetting<Field, Key>[],
  current: Settings,
  given: Readonly<Record<Field, Value | null>> | null,
): Settings {
  const changes = settings.flatMap(({ field, key }) => {
    const value = given?.[field] ?? null;
    return value === null ? [] : [[key, value] as const];
  });
  return { ...current, ...Object.fromEntries(changes) };
}

export function settingFacts<
  Field extends string,
  Key extends string,
  Settings extends Readonly<Record<Key, Value>>,
>(
  settings: readonly ChannelSetting<Field, Key>[],
  before: Settings | null,
  after: Settings,
): readonly OperationFact[] {
  return settings.flatMap(({ key, label, written, choices }) => {
    const shown = (value: Value | undefined) =>
      value === undefined || value === ""
        ? null
        : (choices?.[value] ?? String(value));
    const fact = {
      label,
      before: shown(before?.[key]),
      after: shown(after[key]),
      ...(written === undefined ? {} : { written }),
    };
    return before?.[key] === after[key] ||
      (fact.before === null && fact.after === null)
      ? []
      : [fact];
  });
}
