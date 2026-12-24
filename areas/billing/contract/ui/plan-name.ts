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

/**
 * The name of an Organisation's plan, such as Beta. A plan that the catalogue
 * lacks keeps the server's name, or a general word when there is none.
 */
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
