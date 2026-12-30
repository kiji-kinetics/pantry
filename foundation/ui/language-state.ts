import {
  DEFAULT_LANGUAGE,
  intlLocale,
  isLanguage,
  type Language,
} from "@kiji-kinetics/std/language";

const DEVICE_LANGUAGE_KEY = "pantry:portal-language";

let current: Language = readDeviceLanguage();

export function setPortalLanguage(language: Language): void {
  current = language;
}

export function portalLanguage(): Language {
  return current;
}

export function portalLocale(): string {
  return intlLocale(
    current,
    typeof navigator === "undefined" ? undefined : navigator.language,
  );
}

function readDeviceLanguage(): Language {
  try {
    const stored = localStorage.getItem(DEVICE_LANGUAGE_KEY);
    return isLanguage(stored) ? stored : DEFAULT_LANGUAGE;
  } catch {
    return DEFAULT_LANGUAGE;
  }
}

export function rememberDeviceLanguage(language: Language): void {
  try {
    if (language === DEFAULT_LANGUAGE)
      localStorage.removeItem(DEVICE_LANGUAGE_KEY);
    else localStorage.setItem(DEVICE_LANGUAGE_KEY, language);
  } catch {}
}
