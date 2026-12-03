import { defineMessages, type Language } from "@kiji-kinetics/std/language";

/**
 * The words that the pages of the account share before an Organisation
 * opens: the Organisations page, its setup dialog and the invitation page.
 */
export const ACCOUNT_MESSAGES = defineMessages({
  en: {
    signInAgain: "Sign in again",
    signInWithAnother: "Sign in with another account",
    organisationName: "Organisation name",
    plans: { beta: "Beta" } as Readonly<Record<string, string>>,
    organisationPlan: "Organisation plan",
  },
  ja: {
    signInAgain: "もう一度ログイン",
    signInWithAnother: "別のアカウントでログイン",
    organisationName: "組織の名前",
    plans: { beta: "ベータ" },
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
  const text = ACCOUNT_MESSAGES[language];
  const known = Object.hasOwn(text.plans, plan.id)
    ? text.plans[plan.id]
    : undefined;
  return known ?? plan.name ?? text.organisationPlan;
}
