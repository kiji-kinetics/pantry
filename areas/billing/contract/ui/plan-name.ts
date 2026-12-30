import { defineMessages, type Language } from "@kiji-kinetics/std/language";

const PLAN_NAMES = defineMessages({
  en: {
    plans: {
      beta: "Beta",
      plus: "Plus",
      starter: "Starter",
      growth: "Growth",
      pro: "Pro",
    } as Readonly<Record<string, string>>,
    organisationPlan: "Organisation plan",
  },
  ja: {
    plans: {
      beta: "ベータ",
      plus: "プラス",
      starter: "スターター",
      growth: "グロース",
      pro: "プロ",
    },
    organisationPlan: "組織プラン",
  },
});

export function planName(
  plan: Readonly<{ id: string; name?: string }>,
  language: Language,
): string {
  const text = PLAN_NAMES[language];
  const known = Object.hasOwn(text.plans, plan.id)
    ? text.plans[plan.id]
    : undefined;
  return known ?? plan.name ?? text.organisationPlan;
}
