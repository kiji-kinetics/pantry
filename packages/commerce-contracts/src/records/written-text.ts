import { codePointCount } from "@kiji-kinetics/std";

export type WrittenTextRule = Readonly<{
  maxCharacters: number;
  maxLines: number;
}>;

export type WrittenTextReason =
  "too_long" | "too_many_lines" | "control_character";

const LINE_END = /\r\n?|[\u2028\u2029]/gu;
const LINE_TRAILING_SPACE = /[^\S\n]+$/gmu;
const CONTROL_CHARACTER = /[\u0000-\u0009\u000b-\u001f\u007f-\u009f]/u;

export function normalizeWrittenText(text: string): string {
  return text
    .replace(LINE_END, "\n")
    .normalize("NFC")
    .replace(LINE_TRAILING_SPACE, "")
    .trim();
}

export function writtenTextProblem(
  normalized: string,
  rule: WrittenTextRule,
): WrittenTextReason | undefined {
  if (CONTROL_CHARACTER.test(normalized)) return "control_character";
  if (normalized.split("\n").length > rule.maxLines)
    return rule.maxLines === 1 ? "control_character" : "too_many_lines";
  return codePointCount(normalized) > rule.maxCharacters
    ? "too_long"
    : undefined;
}

export function isWrittenText(rule: WrittenTextRule, value: string): boolean {
  return value !== "" && writtenTextProblem(value, rule) === undefined;
}
