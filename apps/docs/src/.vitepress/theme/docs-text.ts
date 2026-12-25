import {
  LANGUAGE_NAMES,
  defineMessages,
  languageFromLocale,
  type Language,
} from "@kiji-kinetics/std/language";
import { useData } from "vitepress";
import { computed, type ComputedRef } from "vue";
import { docsHome } from "../navigation";

/** The text that the theme writes itself. The pages hold the rest. */
export const DOCS_TEXT = defineMessages({
  en: {
    home: "Kiji documentation home",
    documentation: "Documentation",
    lightTheme: "Switch to light theme",
    darkTheme: "Switch to dark theme",
    breadcrumb: "Breadcrumb",
    copyPage: "Copy page",
    copied: "Copied",
    footer: "Site footer",
    footerNavigation: "Footer navigation",
    openPantry: "Open Pantry",
    architecture: "Architecture",
    companySite: "https://kiji.sh/",
    diagramOf: (subject: string) => `${subject} diagram`,
    diagram: "Architecture diagram",
    diagramParts: (parts: readonly string[]) =>
      `The diagram connects ${parts.join(", ")}.`,
    diagramFlow:
      "The diagram presents the flow described in the surrounding section.",
  },
  ja: {
    home: "Kiji ドキュメントのホーム",
    documentation: "ドキュメント",
    lightTheme: "ライトテーマに切り替え",
    darkTheme: "ダークテーマに切り替え",
    breadcrumb: "現在の場所",
    copyPage: "ページをコピー",
    copied: "コピーしました",
    footer: "サイトのフッター",
    footerNavigation: "フッターのナビゲーション",
    openPantry: "Pantry を開く",
    architecture: "アーキテクチャ（英語）",
    companySite: "https://kiji.sh/ja/",
    diagramOf: (subject) => `${subject}の図`,
    diagram: "構成図",
    diagramParts: (parts) =>
      `図には次の要素のつながりがあります：${parts.join("、")}。`,
    diagramFlow: "この部分で説明している流れの図です。",
  },
});

/** The language of the page that the reader has open, and the theme's text in it. */
export function useDocsText(): Readonly<{
  language: ComputedRef<Language>;
  text: ComputedRef<(typeof DOCS_TEXT)[Language]>;
}> {
  const { lang } = useData();
  const language = computed(() => languageFromLocale(lang.value));
  return { language, text: computed(() => DOCS_TEXT[language.value]) };
}

/**
 * The same page in the other language. A page that has one language, such as an
 * engineering page, gives the docs home of the other language.
 */
export function useOtherLanguage(): ComputedRef<
  Readonly<{ language: Language; name: string; link: string }>
> {
  const { frontmatter, hash } = useData();
  const { language } = useDocsText();
  return computed(() => {
    const other = language.value === "ja" ? "en" : "ja";
    const translation: unknown = frontmatter.value.translation;
    return {
      language: other,
      name: LANGUAGE_NAMES[other],
      link:
        typeof translation === "string"
          ? `${translation}${hash.value}`
          : docsHome(other),
    };
  });
}
