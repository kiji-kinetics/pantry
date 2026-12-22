// Text that a person wrote for another person to read: the card of a gift
// (Plan 190 phase 2) and the address of a shop (Plan 170 phase 4). The engine
// stores one form of it, and counts its size as a person counts it.
import { codePointCount } from "@kiji-kinetics/std";

/** Characters are Unicode code points, as a person counts them. */
export type WrittenTextRule = Readonly<{
  maxCharacters: number;
  maxLines: number;
}>;

export type WrittenTextReason =
  "too_long" | "too_many_lines" | "control_character";

/** Each line end that a browser or another system can send. */
const LINE_END = /\r\n?|[\u2028\u2029]/gu;
const LINE_TRAILING_SPACE = /[^\S\n]+$/gmu;
/** General category Cc but the line feed. */
const CONTROL_CHARACTER = /[\u0000-\u0009\u000b-\u001f\u007f-\u009f]/u;

/**
 * Written text as the engine stores it: NFC, `\n` for each line end, no space
 * at the end of a line and none around the text.
 */
export function normalizeWrittenText(text: string): string {
  return text
    .replace(LINE_END, "\n")
    .normalize("NFC")
    .replace(LINE_TRAILING_SPACE, "")
    .trim();
}

/** The rule that a normalized text breaks, or undefined when it breaks none. */
export function writtenTextProblem(
  normalized: string,
  rule: WrittenTextRule,
): WrittenTextReason | undefined {
  if (CONTROL_CHARACTER.test(normalized)) return "control_character";
  if (normalized.split("\n").length > rule.maxLines)
    // A text of one line: a line feed in it is a character it cannot have.
    return rule.maxLines === 1 ? "control_character" : "too_many_lines";
  return codePointCount(normalized) > rule.maxCharacters
    ? "too_long"
    : undefined;
}

/**
 * A stored text is inside its limits. A reader does not ask that the text is
 * NFC: the Unicode tables of two hosts can differ, and the engine wrote it.
 */
export function isWrittenText(rule: WrittenTextRule, value: string): boolean {
  return value !== "" && writtenTextProblem(value, rule) === undefined;
}
