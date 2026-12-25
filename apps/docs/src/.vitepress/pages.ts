import type { Language } from "@kiji-kinetics/std/language";

/** The folder of the Japanese pages. The English pages have no folder. */
const JAPANESE_FOLDER = "ja/";

/** A page is the path of its Markdown file, such as `ja/pantry/books.md`. */
export function pageLanguage(page: string): Language {
  return page.startsWith(JAPANESE_FOLDER) ? "ja" : "en";
}

/** The address of a page on the site: `/ja/pantry/books`, `/pantry/`. */
export function pagePath(page: string): string {
  return `/${page.replace(/index\.md$/, "").replace(/\.md$/, "")}`;
}

/**
 * The same page in the other language, or null when the page has one language,
 * as the engineering pages do.
 */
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

/** The error page is a file of the site, but it is no page to read. */
export function isErrorPage(page: string): boolean {
  return /(?:^|\/)404(?:\.md)?$/.test(page);
}
