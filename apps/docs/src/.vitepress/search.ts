import type { DefaultTheme } from "vitepress";

/**
 * Splits a text into the terms of the search. Japanese has no space between
 * words, so each run of Japanese letters gives its pairs of letters: 注文画面
 * gives 注文, 文画 and 画面. The index and the query use the same split.
 *
 * VitePress sends this function to the browser as text, so it reads nothing
 * outside its own body.
 */
function searchTerms(text: string): string[] {
  const japanese =
    /([\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー]+)/u;
  return text
    .split(/[\n\r\p{Z}\p{P}]+/u)
    .flatMap((word) => word.split(japanese))
    .flatMap((part) => {
      if (part.length < 2 || !japanese.test(part)) return part ? [part] : [];
      const letters = Array.from(part);
      return letters
        .slice(0, -1)
        .map((letter, index) => `${letter}${letters[index + 1]}`);
    });
}

export const docsSearch: DefaultTheme.Config["search"] = {
  provider: "local",
  options: {
    miniSearch: { options: { tokenize: searchTerms } },
    locales: {
      ja: {
        translations: {
          button: { buttonText: "検索", buttonAriaLabel: "ドキュメントを検索" },
          modal: {
            displayDetails: "詳しい一覧を表示",
            resetButtonTitle: "検索をクリア",
            backButtonTitle: "検索を閉じる",
            noResultsText: "一致するページはありません：",
            footer: {
              selectText: "開く",
              selectKeyAriaLabel: "Enter",
              navigateText: "移動",
              navigateUpKeyAriaLabel: "上矢印",
              navigateDownKeyAriaLabel: "下矢印",
              closeText: "閉じる",
              closeKeyAriaLabel: "Esc",
            },
          },
        },
      },
    },
  },
};
