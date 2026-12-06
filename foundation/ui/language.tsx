import React from "react";
import type { Language, Messages } from "@kiji-kinetics/std/language";
import {
  portalLanguage,
  rememberDeviceLanguage,
  setPortalLanguage,
} from "./language-state";

/*
 * The language of the Portal (Plan 101). The account preferences hold it, and
 * `UserPreferencesProvider` gives it to `LanguageScope`. A component reads its
 * messages with `useMessages(CATALOGUE)`. Outside a scope, such as while the
 * account loads, the language is the device's last one, else English.
 */
const LanguageContext = React.createContext<Language | null>(null);

export function LanguageScope(
  props: Readonly<{ language: Language; children: React.ReactNode }>,
): React.ReactNode {
  // The formatters read the language while the pages render, so it is set
  // before them.
  setPortalLanguage(props.language);
  React.useEffect(applyDocumentLanguage.bind(null, props.language), [
    props.language,
  ]);
  return (
    <LanguageContext.Provider value={props.language}>
      {props.children}
    </LanguageContext.Provider>
  );
}

function applyDocumentLanguage(language: Language): void {
  setPortalLanguage(language);
  document.documentElement.lang = language;
  rememberDeviceLanguage(language);
}

export function useLanguage(): Language {
  return React.useContext(LanguageContext) ?? portalLanguage();
}

/** The messages of a catalogue in the Portal's language. */
export function useMessages<T>(messages: Messages<T>): T {
  return messages[useLanguage()];
}
