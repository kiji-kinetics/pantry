import React from "react";
import type { Language, Messages } from "@kiji-kinetics/std/language";
import {
  portalLanguage,
  rememberDeviceLanguage,
  setPortalLanguage,
} from "./language-state";

const LanguageContext = React.createContext<Language | null>(null);

export function LanguageScope(
  props: Readonly<{ language: Language; children: React.ReactNode }>,
): React.ReactNode {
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

export function useMessages<T>(messages: Messages<T>): T {
  return messages[useLanguage()];
}
