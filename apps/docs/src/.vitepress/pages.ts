import type { Language } from "@kiji-kinetics/std/language";

const JAPANESE_FOLDER = "ja/";

export function pageLanguage(page: string): Language {
  return page.startsWith(JAPANESE_FOLDER) ? "ja" : "en";
}

export function pagePath(page: string): string {
  return `/${page.replace(/index\.md$/, "").replace(/\.md$/, "")}`;
}

export function translatedPage(
  page: string,
  pages: readonly string[],
): string | null {
  const other =
    pageLanguage(page) === "ja"
      ? page.slice(JAPANESE_FOLDER.length)
      : `${JAPANESE_FOLDER}${page}`;
  return pages.includes(other) ? other : null;
}

export function isErrorPage(page: string): boolean {
  return /(?:^|\/)404(?:\.md)?$/.test(page);
}
