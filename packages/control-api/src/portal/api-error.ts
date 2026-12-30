import type { Language } from "@kiji-kinetics/std/language";
import { controlApiProblemMessage, parseControlApiProblem } from "./errors.ts";

export function readApiError(raw: unknown, language: Language): string {
  return controlApiProblemMessage(
    parseControlApiProblem(raw, language),
    language,
  );
}
