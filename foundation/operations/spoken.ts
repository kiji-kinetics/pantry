import { factTexts, normalizeVoicePhrase } from "@kiji-kinetics/control-api";
import type { Operation, OperationFact, Words } from "./operation";

export type HeardWords = Readonly<Record<string, string>>;

export type SpokenForm = Readonly<{ language: keyof Words; pattern: RegExp }>;

export function spokenForm(language: keyof Words, form: string): SpokenForm {
  const parts = form.split(/\{([a-z]+)\}/u);
  const pattern = parts
    .map((part, index) =>
      index % 2 === 1 ? `(?<${part}>.+?)` : heardText(language, part, false),
    )
    .join("");
  if (heardText(language, parts.join(""), true) === "")
    throw new Error("A spoken form has no words");
  return { language, pattern: new RegExp(`^${pattern}$`, "u") };
}

export function matchSpokenOperation<Bindings>(
  list: readonly Operation<Bindings>[],
  sentence: string,
): Readonly<{ operation: Operation<Bindings>; heard: HeardWords }> | null {
  for (const operation of list)
    for (const { language, pattern } of operation.spoken?.forms ?? []) {
      const match = pattern.exec(heardText(language, sentence, true));
      if (match !== null) return { operation, heard: { ...match.groups } };
    }
  return null;
}

function heardText(
  language: keyof Words,
  text: string,
  whole: boolean,
): string {
  const plain = normalizeVoicePhrase(text.normalize("NFKC"));
  if (language === "ja") return plain.replaceAll(" ", "");
  if (whole || plain === "") return plain;
  return `${/^\s/u.test(text) ? " " : ""}${plain}${/\s$/u.test(text) ? " " : ""}`;
}

export function spokenQuestion(
  { title }: Pick<Operation, "title">,
  facts: readonly OperationFact[],
): Words {
  return {
    en: [title.en, ...facts.flatMap((fact) => spokenFact(fact, "en"))]
      .map((part) => `${part}.`)
      .join(" "),
    ja: [title.ja, ...facts.flatMap((fact) => spokenFact(fact, "ja"))]
      .map((part) => `${part}。`)
      .join(""),
  };
}

function spokenFact(
  fact: OperationFact,
  language: keyof Words,
): readonly string[] {
  if (fact.written === true) return [];
  const { from, to } = factTexts(fact, language);
  if (language === "en")
    return [
      `${fact.label.en}: ${from === null ? to : `from ${from} to ${to}`}`,
    ];
  return [`${fact.label.ja}、${from === null ? to : `${from}から${to}`}`];
}

export function heardKey(code: string): string {
  return code
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, "");
}
