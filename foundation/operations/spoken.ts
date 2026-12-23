import { normalizeVoicePhrase } from "@kiji-kinetics/control-api";
import type { Operation, OperationFact, Words } from "./operation";

/**
 * The spoken command (FND-12, VOX-01). The words of a command are a part of
 * its operation, so a new command needs no code in the browser, and it takes
 * no model request. Any other sentence is a message for the agent.
 */

/** The words that a person said in the places of a form: `{code}`. */
export type HeardWords = Readonly<Record<string, string>>;

export type SpokenForm = Readonly<{ language: keyof Words; pattern: RegExp }>;

/** Compiles `stop the discount {code}`. A form without words is a programmer error. */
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

/** The operation that a sentence names, and the words in its places. */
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

/** One form of a text: one width, lower case, digits joined, no punctuation. */
function heardText(
  language: keyof Words,
  text: string,
  whole: boolean,
): string {
  const plain = normalizeVoicePhrase(text.normalize("NFKC"));
  if (language === "ja") return plain.replaceAll(" ", "");
  if (whole || plain === "") return plain;
  // A part of a form keeps the space before and after its place.
  return `${/^\s/u.test(text) ? " " : ""}${plain}${/\s$/u.test(text) ? " " : ""}`;
}

/**
 * The question that a person hears before a phrase: what changes, with the
 * values. Text that a person wrote stays on the screen, because each person
 * near the speaker hears the question.
 */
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
  { label, before, after, written }: OperationFact,
  language: keyof Words,
): readonly string[] {
  if (written === true || after === null) return [];
  const value = (words: string | Words) =>
    typeof words === "string" ? words : words[language];
  const change =
    before === null
      ? value(after)
      : language === "en"
        ? `from ${value(before)} to ${value(after)}`
        : `${value(before)}から${value(after)}`;
  return [
    language === "en" ? `${label.en}: ${change}` : `${label.ja}、${change}`,
  ];
}
