import type { Language } from "@kiji-kinetics/std/language";
import { controlApiProblemMessage, parseControlApiProblem } from "./errors.ts";

/** The sentence of a refused or unreadable answer, in the person's language. */
export function readApiError(raw: unknown, language: Language): string {
  return controlApiProblemMessage(
    parseControlApiProblem(raw, language),
    language,
  );
}
