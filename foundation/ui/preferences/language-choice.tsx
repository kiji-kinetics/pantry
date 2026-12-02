import React from "react";
import {
  defineMessages,
  LANGUAGE_NAMES,
  LANGUAGES,
  type Language,
} from "@kiji-kinetics/std/language";
import { useLanguage, useMessages } from "../language";
import { SegmentedChoice } from "../segmented-choice";
import { useUserPreferences } from "./context";
import type { UserPreferenceOwner } from "./owner";

const LANGUAGE_CHOICE_MESSAGES = defineMessages({
  en: { language: "Language" },
  ja: { language: "言語" },
});

/** Each language by its own name, so that a person finds their own. */
const OPTIONS = LANGUAGES.map((language) => ({
  value: language,
  label: LANGUAGE_NAMES[language],
  lang: language,
}));

/**
 * The language of the Portal for this person, on each device. The choice
 * shows at once; the account preferences keep it.
 */
export function LanguageChoice(): React.ReactNode {
  const owner = useUserPreferences("language");
  const language = useLanguage();
  const messages = useMessages(LANGUAGE_CHOICE_MESSAGES);
  return (
    <SegmentedChoice
      label={messages.language}
      options={OPTIONS}
      value={language}
      disabled={owner === null}
      onChange={chooseLanguage.bind(null, owner)}
    />
  );
}

function chooseLanguage(
  owner: UserPreferenceOwner | null,
  language: Language,
): void {
  owner?.edit({
    area: "language",
    command: { kind: "set_language", language },
  });
}
