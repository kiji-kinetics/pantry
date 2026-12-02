import {
  DEFAULT_LANGUAGE,
  intlLocale,
  isLanguage,
  type Language,
} from "@kiji-kinetics/std/language";

/*
 * The language of the Portal for code outside a `LanguageScope`: the
 * formatters of dates, numbers and money, and the frame that shows while the
 * account loads. The scope sets it before its pages render, so a formatter
 * gives the same language as the page's messages.
 *
 * The device keeps the last language as a hint. The account preference
 * decides; the hint only stops a flash of English while the account loads.
 * The startup script of `apps/portal/index.html` reads the same key for the
 * `lang` attribute.
 */
const DEVICE_LANGUAGE_KEY = "pantry:portal-language";

let current: Language = readDeviceLanguage();

export function setPortalLanguage(language: Language): void {
  current = language;
}

export function portalLanguage(): Language {
  return current;
}

/** The `Intl` locale of the Portal's language: `ja-JP`, or English. */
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
  } catch {
    // Without storage the account preference still decides after it loads.
  }
}
