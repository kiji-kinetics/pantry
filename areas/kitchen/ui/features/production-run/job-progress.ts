import {
  defineMessages,
  intlLocale,
  type Language,
} from "@kiji-kinetics/std/language";

export type JobProgress =
  | Readonly<{ stage: "loading" }>
  | Readonly<{ stage: "running"; task: string; step: number; planned: number }>;

const STEP_WORDS = defineMessages({
  en: {
    of: (step: string, planned: string) => `: step ${step} of about ${planned}`,
    step: (step: string) => `: step ${step}`,
  },
  ja: {
    of: (step, planned) => `: ステップ ${step} / 約 ${planned}`,
    step: (step) => `: ステップ ${step}`,
  },
});

export function jobStepLabel(
  steps: Readonly<{ step: number; planned: number }> | undefined,
  language: Language,
): string {
  if (steps === undefined) return "";
  const locale = language === "en" ? "en" : intlLocale(language);
  const words = STEP_WORDS[language];
  const step = steps.step.toLocaleString(locale);
  return steps.planned > 0
    ? words.of(step, steps.planned.toLocaleString(locale))
    : words.step(step);
}
