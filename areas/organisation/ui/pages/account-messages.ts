import { defineMessages } from "@kiji-kinetics/std/language";

/**
 * The words that the pages of the account share before an Organisation
 * opens: the Organisations page, its setup dialog and the invitation page.
 */
export const ACCOUNT_MESSAGES = defineMessages({
  en: {
    signInAgain: "Sign in again",
    signInWithAnother: "Sign in with another account",
    organisationName: "Organisation name",
    /** The setup of a person with no organisation yet. */
    setUpPantry: "Set up Kiji Pantry",
    /** The same setup for a person who has an organisation already. */
    addOrganisation: "Add an organisation",
  },
  ja: {
    signInAgain: "もう一度ログイン",
    signInWithAnother: "別のアカウントでログイン",
    organisationName: "組織の名前",
    setUpPantry: "Kiji Pantry を設定",
    addOrganisation: "組織を追加",
  },
});
