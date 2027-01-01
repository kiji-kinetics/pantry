import { holdsJapaneseScript, plainWords } from "../voice-text-check.ts";
import {
  japaneseNameKey,
  japaneseNameKeys,
  withoutParticle,
} from "./japanese.ts";

function nameWords(name: string): readonly string[] {
  return plainWords(name.normalize("NFKC"))
    .split(/\s+/u)
    .filter((word) => word !== "" && word !== "the" && word !== "a");
}

function wordForms(word: string): readonly string[] {
  return [word, word.replace(/s$/u, ""), word.replace(/ies$/u, "y")];
}

function sameWord(left: string, right: string): boolean {
  const forms = wordForms(right);
  return wordForms(left).some((form) => forms.includes(form));
}

type NameTest = (name: string) => boolean;

function wordTests(spoken: string): readonly NameTest[] {
  const words = nameWords(spoken);
  if (words.length === 0) return [];
  const hasEach: NameTest = (name) => {
    const own = nameWords(name);
    return words.every((word) => own.some((one) => sameWord(one, word)));
  };
  const joined = words.join("");
  return [
    (name) => nameWords(name).length === words.length && hasEach(name),
    (name) => sameWord(nameWords(name).join(""), joined),
    hasEach,
  ];
}

function japaneseTests(spoken: string): readonly NameTest[] {
  const keys = japaneseNameKeys(spoken);
  return [
    ...keys.map(
      (key): NameTest =>
        (name) =>
          japaneseNameKey(name) === key,
    ),
    ...keys.map(
      (key): NameTest =>
        (name) =>
          japaneseNameKey(name).includes(key),
    ),
  ];
}

export function recordsNamed<Named>(
  records: readonly Named[],
  nameOf: (record: Named) => string | readonly string[],
  spoken: string,
): readonly Named[] {
  const tests = holdsJapaneseScript(spoken)
    ? japaneseTests(spoken)
    : wordTests(spoken);
  for (const test of tests) {
    const found = records.filter((record) =>
      [nameOf(record)].flat().some(test),
    );
    if (found.length > 0) return found;
  }
  return [];
}

export function spokenName(name: string): string {
  return holdsJapaneseScript(name) ? withoutParticle(name) : name;
}

export function plainCode(code: string): string {
  return code
    .normalize("NFKC")
    .replace(/^計/u, "K")
    .replace(/[^\p{L}\p{N}]/gu, "")
    .toUpperCase();
}

export function entriesWithCode<Entry extends Readonly<{ code: string }>>(
  entries: readonly Entry[],
  spoken: string,
): readonly Entry[] {
  const wanted = plainCode(spoken);
  const lettered = /^\p{L}/u.test(wanted);
  return entries.filter((entry) => {
    const code = plainCode(entry.code);
    return lettered ? code === wanted : code.replace(/^\p{L}+/u, "") === wanted;
  });
}

const NAME_LIMIT = 48;
const PLAIN_NAME = /^[\p{L}\p{M}\p{N}][\p{L}\p{M}\p{N} ,.'’&()\-・ー×]*$/u;
const PLAIN_VALUE =
  /^[\p{L}\p{M}\p{N}¥$€£(](?:[\p{L}\p{M}\p{N} ,.'’"“”&()\-–—・ー×、。!?¥$€£%+@/~〜]|(?<=\d):(?=\d))*$/u;
const COMMAND_WORDS = /sous ?chef|スーシェフ|confirm|確認|phrase|hey /iu;

export const HEARD_TEXT_MAX = 600;

export function nameForSpeech(name: string): string | null {
  return forSpeech(name.normalize("NFKC").trim(), NAME_LIMIT, PLAIN_NAME);
}

export function valueForSpeech(value: string): string | null {
  if (value.endsWith("…")) return null;
  return forSpeech(
    value
      .normalize("NFKC")
      .trim()
      .replace(/^(re|fwd?):\s*/iu, "$1 ")
      .replace(/\s+\/\s+/gu, ", ")
      .replace(/\s+/gu, " "),
    HEARD_TEXT_MAX,
    PLAIN_VALUE,
  );
}

function forSpeech(text: string, limit: number, plain: RegExp): string | null {
  return text.length <= limit && plain.test(text) && !COMMAND_WORDS.test(text)
    ? text
    : null;
}
