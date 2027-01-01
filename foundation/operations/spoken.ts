import {
  holdsJapaneseScript,
  normalizeVoicePhrase,
  type OperationWords,
} from "@kiji-kinetics/control-api";
import {
  entriesWithCode,
  nameForSpeech,
  recordsNamed,
} from "@kiji-kinetics/control-api/speech/names";
import { SPOKEN_CHOICES } from "@kiji-kinetics/control-api/speech/voice-turn";
import { isJapaneseQuestion } from "@kiji-kinetics/control-api/speech/japanese";
import type { Operation } from "./operation";

type SpokenLanguage = keyof OperationWords;

export type HeardWords = Readonly<
  Record<string, string> & { language: SpokenLanguage }
>;

export type SpokenForm = Readonly<{
  language: SpokenLanguage;
  pattern: RegExp;
}>;

export type SpokenOption<Input> = Readonly<{ label: string; input: Input }>;

export type SpokenInput<Input> =
  | Readonly<{ kind: "input"; input: Input; named?: string }>
  | Readonly<{ kind: "choose"; options: readonly SpokenOption<Input>[] }>
  | Readonly<{ kind: "not_heard" }>;

export const NOT_HEARD = { kind: "not_heard" } as const;

const FORM_PART =
  /\{(?<slot>[a-z]+)(?::(?<oneof>[^}]+))?\}|\[(?<maybe>[^\]]+)\]|\((?<either>[^)]+)\)/u;
const OPEN_PARTS = /\{[a-z]+\}|\[[^\]]+\]/gu;

export function spokenForm(language: SpokenLanguage, form: string): SpokenForm {
  if (form.replace(OPEN_PARTS, "").trim() === "")
    throw new Error("A spoken form has no words");
  const anyOf = (text: string) =>
    `(?:${text
      .split("|")
      .map((each) => literal(language, each))
      .join("|")})`;
  let pattern = "";
  let rest = form;
  for (
    let match = FORM_PART.exec(rest);
    match !== null;
    match = FORM_PART.exec(rest)
  ) {
    const { slot, oneof, maybe, either } = match.groups ?? {};
    pattern += literal(language, rest.slice(0, match.index));
    if (slot !== undefined)
      pattern += `(?<${slot}>${oneof === undefined ? ".+?" : anyOf(oneof)})`;
    else if (maybe !== undefined) pattern += `${anyOf(maybe)}?`;
    else pattern += anyOf(either ?? "");
    rest = rest.slice(match.index + match[0].length);
  }
  return {
    language,
    pattern: new RegExp(`^${pattern}${literal(language, rest)}$`, "u"),
  };
}

function literal(language: SpokenLanguage, part: string): string {
  const plain = part.normalize("NFKC").toLowerCase();
  return language === "ja" ? plain.replaceAll(" ", "") : plain;
}

type HeardSentence = Readonly<
  Record<SpokenLanguage, string> & { question: boolean }
>;

const ENGLISH_QUESTION =
  /^(?:is|are|was|were|did|do|does|what|which|when|where|why|how|who|has|have|show|tell|any)\b/u;
const ENGLISH_POLITE =
  /^(?:(?:please|ok|okay|and|now|can you|could you|would you|i want to|id like to) )+|(?: please| now| thanks| thank you)+$/gu;
const JAPANESE_POLITE =
  /(?:(?:を|に)?(?:お願いします|お願い|頼みます)|(?:して)?(?:ください|下さい)|して|です|ね|よ)+$/u;

export function heardSentence(sentence: string): HeardSentence {
  const plain = sentence
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\u2018\u2019]/gu, "'")
    .replace(/(?<=\b(?:we|they|you))'re\b/gu, " are")
    .replace(/(?<=\b(?:it|that|there|what|who|where|how|when))'s\b/gu, " is")
    .replace(/(?<=\b(?:we|they|i|you|it))'ll\b/gu, " will")
    .replace(/'/gu, "")
    .replace(/(?<=\p{L})\.(?=\p{L}|\s|$)/gu, "")
    .replace(/(?<!\d)[.,:]|[.,:](?!\d)/gu, " ")
    .replace(/[^\p{L}\p{M}\p{N}\s.,:¥$₩฿€£%]/gu, " ")
    .replace(/\s+/gu, " ")
    .trim();
  const english = plain.replace(ENGLISH_POLITE, "").trim();
  return {
    en: english,
    ja: plain.replaceAll(" ", "").replace(JAPANESE_POLITE, ""),
    question: ENGLISH_QUESTION.test(english) || isJapaneseQuestion(sentence),
  };
}

type Listed = Readonly<{
  spoken: Readonly<{ forms: readonly SpokenForm[] }> | null;
}>;

type SpokenMatch<Spoken> = Readonly<{
  found: Spoken;
  heard: HeardWords;
}>;

export function matchSpoken<Spoken extends Listed>(
  list: readonly Spoken[],
  sentence: HeardSentence,
): readonly SpokenMatch<Spoken>[] {
  return list.flatMap((found) => {
    for (const { language, pattern } of found.spoken?.forms ?? []) {
      const match = pattern.exec(sentence[language]);
      if (match !== null)
        return [{ found, heard: { ...match.groups, language } }];
    }
    return [];
  });
}

export function matchSpokenOperations<Bindings>(
  list: readonly Operation<Bindings>[],
  sentence: string,
): readonly SpokenMatch<Operation<Bindings>>[] {
  const heard = heardSentence(sentence);
  return heard.question ? [] : matchSpoken(list, heard);
}

export function oneNamed<Named, Input>(
  records: readonly Named[],
  nameOf: (record: Named) => string | readonly string[],
  spoken: string | undefined,
  inputOf: (record: Named) => Input,
): SpokenInput<Input> | null {
  const japanese = holdsJapaneseScript(spoken ?? "");
  return oneOfThese(
    recordsNamed(records, nameOf, spoken ?? ""),
    (record) => {
      const names = [nameOf(record)].flat();
      return nameForSpeech(
        names.find((name) => holdsJapaneseScript(name) === japanese) ??
          names[0] ??
          "",
      );
    },
    inputOf,
  );
}

export function holdsDigit(spoken: string): boolean {
  return /\d/u.test(spoken.normalize("NFKC"));
}

export function oneCode<Entry extends Readonly<{ code: string }>, Input>(
  entries: readonly Entry[],
  spoken: string,
  inputOf: (entry: Entry) => Input,
): SpokenInput<Input> | null {
  return oneOfThese(
    entriesWithCode(entries, spoken),
    ({ code }) => code,
    inputOf,
  );
}

export function oneOfThese<Found, Input>(
  found: readonly Found[],
  labelOf: (record: Found) => string | null,
  inputOf: (record: Found) => Input,
): SpokenInput<Input> | null {
  const [only] = found;
  if (only === undefined) return null;
  if (found.length === 1) {
    const named = labelOf(only);
    return {
      kind: "input",
      input: inputOf(only),
      ...(named === null ? {} : { named }),
    };
  }
  const options = found.flatMap((record) => {
    const label = labelOf(record);
    return label === null ? [] : [{ label, input: inputOf(record) }];
  });
  return options.length === found.length && options.length <= SPOKEN_CHOICES
    ? { kind: "choose", options }
    : NOT_HEARD;
}

export function heardKey(code: string): string {
  return normalizeVoicePhrase(code.normalize("NFKC")).replaceAll(" ", "");
}
