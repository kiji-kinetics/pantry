import { holdsJapaneseScript, plainWords } from "@kiji-kinetics/control-api";
import type { Language } from "@kiji-kinetics/std/language";

import {
  isJapaneseQuestion,
  japaneseForm,
  japaneseNameKey,
  japaneseNameKeys,
  KANJI_NUMBER,
  kanjiNumber,
  withoutParticle,
} from "./japanese";

/**
 * A short command of the bench (VOX-01, Short commands). The Portal runs it
 * itself with the request that a button of the page sends, so the command
 * takes no turn of the agent and enters no chat. Any other speech stays a
 * message to the agent. A command has an English form and a Japanese form.
 */
export type BenchCommand =
  /** "K-486 ready", "hand over K-486". `code` is the letters and digits. */
  | Readonly<{ kind: "order"; action: "ready" | "hand_over"; code: string }>
  /** "Baked 36 matcha financier". `product` is the words as spoken. */
  | Readonly<{ kind: "baked"; pieces: number; product: string }>
  /** "Pear pastry sold out". */
  | Readonly<{ kind: "sold_out"; product: string }>
  | Readonly<{ kind: "undo" }>
  /**
   * Any other speech. The words of an operation are on the server (FND-12),
   * so Pantry reads the sentence there before it is a message for the agent.
   */
  | Readonly<{ kind: "sentence"; text: string }>;

/**
 * What the Portal does with a short command. It answers with one sentence to
 * speak, or with null for speech that is a message for the agent.
 */
export type BenchCommandRunner = (
  command: BenchCommand,
) => Promise<string | null>;

/** The word that takes back a bake or a sold-out mark, as the voice dialog shows it. */
export const BENCH_UNDO_WORD: Readonly<Record<Language, string>> = {
  en: "Undo",
  ja: "取り消し",
};

/** The examples that the voice dialog shows, in the language of the commands. */
export const BENCH_COMMAND_EXAMPLES: Readonly<
  Record<Language, readonly string[]>
> = {
  en: [
    "K-486 ready",
    "Hand over K-486",
    "Baked 36 matcha financier",
    "Pear pastry sold out",
    "Stop the discount SUMMER 10",
    BENCH_UNDO_WORD.en,
  ],
  ja: [
    "K486 できました",
    "J449 お渡し",
    "抹茶フィナンシェ 36個 焼けました",
    "洋梨のデニッシュ 売り切れ",
    "割引 SUMMER10 を停止",
    BENCH_UNDO_WORD.ja,
  ],
};

/** An order code: an optional letter, then two to four digits. */
const CODE = "([a-z]) ?(\\d{2,4})|(\\d{2,4})";
const READY = new RegExp(`^(?:order )?(?:${CODE})(?: is)? ready$`, "u");
const READY_FIRST = new RegExp(`^ready (?:order )?(?:${CODE})$`, "u");
const HAND_OVER = new RegExp(`^hand ?over (?:order )?(?:${CODE})$`, "u");
const HANDED_OVER = new RegExp(
  `^(?:order )?(?:${CODE})(?: is)? (?:handed over|collected|picked up)$`,
  "u",
);

/** An engine writes a small number as a word. */
const NUMBER_WORDS: Readonly<Record<string, number>> = {
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
};
const COUNT = `(\\d{1,4}|${Object.keys(NUMBER_WORDS).join("|")})`;
const BAKED = new RegExp(`^(?:i |we )?baked ${COUNT} (.+)$`, "u");
const BAKED_LAST = new RegExp(`^${COUNT} (.+) baked$`, "u");
const SOLD_OUT = /^(?:the )?(.+?)(?: is| are)? sold out$/u;
const SOLD_OUT_FIRST = /^sold out(?: of)? (?:the )?(.+)$/u;
/** A question about a sell-out is for the agent. */
const QUESTION =
  /^(?:is|are|was|were|did|do|does|what|which|when|why|how|who|can|could|will|would|should|has|have|tell|show|any)\b/u;

/**
 * The Japanese forms, on the text of `japaneseForm`. Whisper writes the
 * letter K as "計" ("注文計486") and "番" as "万", so a code takes both.
 */
const JA_CODE = "(?:注文 ?)?(?:([a-z]|計) ?)?(\\d{2,4}) ?[番万]?";
const JA_CODE_PARTICLE = "(?: ?[にをはが])?";
const JA_READY = new RegExp(
  `^${JA_CODE}${JA_CODE_PARTICLE} ?(?:(?:準備 ?が? ?)?(?:でき|出来)(?:ました|た|(?:あ|上)がり(?:ました|です)?)|準備完了(?:です|しました)?|完成(?:です|しました)?)$`,
  "u",
);
const JA_HAND_OVER = new RegExp(
  `^${JA_CODE}${JA_CODE_PARTICLE} ?(?:お渡し(?:しました|済み(?:です)?|です)?|渡しました|受け?取り?済み(?:です)?)$`,
  "u",
);
const JA_UNDO =
  /^(?:取り?消し?て?|とりけして?|(?:元|もと)に(?:戻|もど)して)(?:ください|下さい)?$/u;
const JA_COUNT = `(\\d{1,4}|${KANJI_NUMBER}) ?(?:個|枚|本|つ|台)`;
const JA_BAKED_VERB =
  "(?:焼け(?:ました|た)|焼(?:きました|いた)|焼き(?:上|あ)がり(?:ました|です)?)";
const JA_BAKED = new RegExp(
  `^(.+?) ?${JA_COUNT} ?[をが]? ?${JA_BAKED_VERB}$`,
  "u",
);
const JA_BAKED_COUNT_FIRST = new RegExp(
  `^${JA_COUNT} ?の? ?(.+?) ?${JA_BAKED_VERB}$`,
  "u",
);
const JA_SOLD_OUT =
  /^(.+?) ?(?:(?:売り?切れ|品切れ)(?:です|ました)?|完売(?:です|しました)?)$/u;

/** The short command that the text is, or null for any other speech. */
export function readBenchCommand(text: string): BenchCommand | null {
  return holdsJapaneseScript(text)
    ? readJapaneseBenchCommand(text)
    : readEnglishBenchCommand(text);
}

function readJapaneseBenchCommand(text: string): BenchCommand | null {
  const spoken = japaneseForm(text);
  if (JA_UNDO.test(spoken.replaceAll(" ", ""))) return { kind: "undo" };
  if (isJapaneseQuestion(text)) return null;
  const ready = JA_READY.exec(spoken);
  if (ready !== null)
    return { kind: "order", action: "ready", code: japaneseCodeOf(ready) };
  const handOver = JA_HAND_OVER.exec(spoken);
  if (handOver !== null)
    return {
      kind: "order",
      action: "hand_over",
      code: japaneseCodeOf(handOver),
    };
  const baked = JA_BAKED.exec(spoken);
  const countFirst = baked === null ? JA_BAKED_COUNT_FIRST.exec(spoken) : null;
  const count = baked?.[2] ?? countFirst?.[1];
  if (count !== undefined) {
    const pieces = /^\d/u.test(count) ? Number(count) : kanjiNumber(count);
    const product = (baked?.[1] ?? countFirst?.[2] ?? "").trim();
    return pieces > 0 && product !== ""
      ? { kind: "baked", pieces, product }
      : null;
  }
  const soldOut = JA_SOLD_OUT.exec(spoken);
  return soldOut?.[1] === undefined
    ? null
    : { kind: "sold_out", product: soldOut[1] };
}

function japaneseCodeOf(match: RegExpExecArray): string {
  return `${match[1] === "計" ? "k" : (match[1] ?? "")}${match[2] ?? ""}`.toUpperCase();
}

function readEnglishBenchCommand(text: string): BenchCommand | null {
  const spoken = plainWords(text).replace(/\s+/gu, " ");
  if (spoken === "undo" || spoken === "undo that") return { kind: "undo" };
  const ready = READY.exec(spoken) ?? READY_FIRST.exec(spoken);
  if (ready !== null)
    return { kind: "order", action: "ready", code: codeOf(ready) };
  const handOver = HAND_OVER.exec(spoken) ?? HANDED_OVER.exec(spoken);
  if (handOver !== null)
    return { kind: "order", action: "hand_over", code: codeOf(handOver) };
  const baked = BAKED.exec(spoken) ?? BAKED_LAST.exec(spoken);
  if (baked !== null) {
    const pieces = NUMBER_WORDS[baked[1] ?? ""] ?? Number(baked[1]);
    const product = (baked[2] ?? "").replace(/^(?:of |pieces of )/u, "");
    return pieces > 0 && product !== ""
      ? { kind: "baked", pieces, product }
      : null;
  }
  if (QUESTION.test(spoken)) return null;
  const soldOut = SOLD_OUT.exec(spoken) ?? SOLD_OUT_FIRST.exec(spoken);
  if (soldOut !== null && soldOut[1] !== undefined)
    return { kind: "sold_out", product: soldOut[1] };
  return null;
}

function codeOf(match: RegExpExecArray): string {
  return `${match[1] ?? ""}${match[2] ?? match[3] ?? ""}`.toUpperCase();
}

/** The letters and digits of a code as the page shows it: "K-486" is "K486". */
export function plainCode(code: string): string {
  return code.replace(/[^\p{L}\p{N}]/gu, "").toUpperCase();
}

/**
 * The entries whose code is the spoken one. A code that was spoken with no
 * letter names each entry with these digits.
 */
export function entriesWithCode<Entry extends Readonly<{ code: string }>>(
  entries: readonly Entry[],
  spoken: string,
): readonly Entry[] {
  const lettered = /^\p{L}/u.test(spoken);
  return entries.filter((entry) => {
    const code = plainCode(entry.code);
    return lettered ? code === spoken : code.replace(/^\p{L}+/u, "") === spoken;
  });
}

/** The words of a name, with no article. */
function nameWords(name: string): readonly string[] {
  return plainWords(name)
    .split(/\s+/u)
    .filter((word) => word !== "" && word !== "the" && word !== "a");
}

/** The forms that a word and its plural share: "pastries" and "pastry". */
function wordForms(word: string): readonly string[] {
  return [word, word.replace(/s$/u, ""), word.replace(/ies$/u, "y")];
}

/** One word, or its plural. */
function sameWord(left: string, right: string): boolean {
  const forms = wordForms(right);
  return wordForms(left).some((form) => forms.includes(form));
}

type NameTest = (name: string) => boolean;

/** Words with spaces: the record has exactly the spoken words, else every spoken word. */
function wordTests(spoken: string): readonly NameTest[] {
  const words = nameWords(spoken);
  if (words.length === 0) return [];
  const hasEach: NameTest = (name) => {
    const own = nameWords(name);
    return words.every((word) => own.some((one) => sameWord(one, word)));
  };
  return [
    (name) => nameWords(name).length === words.length && hasEach(name),
    hasEach,
  ];
}

/** Japanese has no spaces: the record is the spoken text, else it contains the text. */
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

/**
 * The records that the spoken name means. A record with exactly the spoken
 * name wins alone. Else each record that has the whole spoken name matches, so
 * "matcha" can name two records, and the caller asks which one. A name in
 * Japanese script is compared as one text, and any other name word by word.
 */
export function recordsNamed<Named>(
  records: readonly Named[],
  nameOf: (record: Named) => string,
  spoken: string,
): readonly Named[] {
  const tests = holdsJapaneseScript(spoken)
    ? japaneseTests(spoken)
    : wordTests(spoken);
  for (const test of tests) {
    const found = records.filter((record) => test(nameOf(record)));
    if (found.length > 0) return found;
  }
  return [];
}

/** A product name as a spoken sentence repeats it: with no particle at its end. */
export function spokenName(product: string): string {
  return holdsJapaneseScript(product) ? withoutParticle(product) : product;
}
