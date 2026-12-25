import { defineConfig, type HeadConfig } from "vitepress";
import { LANGUAGE_NAMES } from "@kiji-kinetics/std/language";
import { docsHome, docsSidebar } from "./navigation";
import { isErrorPage, pageLanguage, pagePath, translatedPage } from "./pages";
import { docsSearch } from "./search";

const docsOrigin = (
  process.env.VITE_DOCS_ORIGIN || "http://docs.localhost:3005"
).replace(/\/$/, "");

function pageUrl(page: string): string {
  return `${docsOrigin}${pagePath(page).replace(/\/$/, "")}`;
}

/** The address of the page in each language, for the search engines. */
function alternateLinks(page: string, pages: readonly string[]): HeadConfig[] {
  const other = translatedPage(page, pages);
  if (other === null || isErrorPage(page)) return [];
  const english = pageLanguage(page) === "en" ? page : other;
  const japanese = pageLanguage(page) === "ja" ? page : other;
  return [
    ["en", english],
    ["ja", japanese],
    ["x-default", english],
  ].map(([hreflang, target]) => [
    "link",
    { rel: "alternate", hreflang, href: pageUrl(target) },
  ]);
}

export default defineConfig({
  base: "/",
  cleanUrls: true,
  appearance: true,
  lastUpdated: true,
  title: "Kiji docs",
  titleTemplate: ":title · Kiji docs",
  description:
    "How Kiji Pantry, the bakery operating system, and Kiji Gantry, the devices and robots of the kitchen, work.",
  locales: {
    root: {
      label: LANGUAGE_NAMES.en,
      lang: "en",
      head: [["meta", { property: "og:locale", content: "en_US" }]],
    },
    ja: {
      label: LANGUAGE_NAMES.ja,
      lang: "ja",
      title: "Kiji ドキュメント",
      titleTemplate: ":title · Kiji ドキュメント",
      description:
        "ベーカリーとカフェのための OS「Kiji Pantry」と、キッチンのデバイスとロボットをつなぐ「Kiji Gantry」の使い方と仕組み。",
      head: [
        ["meta", { property: "og:site_name", content: "Kiji ドキュメント" }],
        ["meta", { property: "og:locale", content: "ja_JP" }],
      ],
      themeConfig: {
        logoLink: docsHome("ja"),
        siteTitle: "Kiji ドキュメント",
        lastUpdated: {
          text: "最終更新",
          formatOptions: { dateStyle: "long", forceLocale: true },
        },
        outline: { level: [2, 3], label: "このページの内容" },
        docFooter: { prev: "前のページ", next: "次のページ" },
        sidebar: docsSidebar("ja"),
        sidebarMenuLabel: "メニュー",
        returnToTopLabel: "ページの先頭へ",
        skipToContentLabel: "本文へ移動",
        notFound: {
          title: "ページが見つかりません",
          quote: "このアドレスのページはありません。",
          linkLabel: "ドキュメントのホームへ",
          linkText: "ドキュメントのホームへ",
        },
      },
    },
  },
  sitemap: {
    hostname: docsOrigin,
    transformItems: (items) => items.filter((item) => !isErrorPage(item.url)),
  },
  head: [
    ["link", { rel: "icon", href: "/brand/favicon.ico", sizes: "48x48" }],
    [
      "link",
      { rel: "icon", href: "/brand/favicon.svg", type: "image/svg+xml" },
    ],
    ["link", { rel: "apple-touch-icon", href: "/brand/apple-touch-icon.png" }],
    ["meta", { property: "og:site_name", content: "Kiji docs" }],
    ["meta", { property: "og:type", content: "website" }],
    ["meta", { name: "twitter:card", content: "summary" }],
  ],
  transformPageData(pageData, { siteConfig }) {
    // The browser shows the theme's error view for an address with no page, so
    // the file of the error page shows the same view.
    if (isErrorPage(pageData.relativePath)) {
      pageData.isNotFound = true;
      Object.assign(pageData.frontmatter, { layout: "page", sidebar: false });
    }
    const other = translatedPage(pageData.relativePath, siteConfig.pages);
    if (other !== null) pageData.frontmatter.translation = pagePath(other);
  },
  transformHead({ page, title, description, siteConfig }) {
    const canonicalUrl = pageUrl(page);
    return [
      ["link", { rel: "canonical", href: canonicalUrl }],
      ...alternateLinks(page, siteConfig.pages),
      ["meta", { property: "og:title", content: title }],
      ["meta", { property: "og:description", content: description }],
      ["meta", { property: "og:url", content: canonicalUrl }],
      ["meta", { name: "twitter:title", content: title }],
      ["meta", { name: "twitter:description", content: description }],
    ];
  },
  markdown: {
    theme: {
      light: "github-light",
      dark: "github-dark",
    },
    languageAlias: {
      caddy: "nginx",
    },
  },
  themeConfig: {
    siteTitle: "Kiji docs",
    logo: {
      light: "/brand/kiji-mark.svg",
      dark: "/brand/kiji-mark-on-dark.svg",
      alt: "Kiji",
    },
    logoLink: docsHome("en"),
    lastUpdated: { text: "Last updated" },
    outline: [2, 3],
    search: docsSearch,
    sidebar: docsSidebar("en"),
    notFound: {
      title: "Page not found",
      quote: "There is no page at this address.",
      linkLabel: "Open the documentation home",
      linkText: "Open the documentation home",
    },
  },
  vite: {
    clearScreen: false,
    logLevel: "info",
    server: {
      host: "127.0.0.1",
      port: 3105,
      allowedHosts: [
        "docs.localhost",
        "localhost",
        "portal.localhost",
        "pta-m4.local",
      ],
    },
  },
});
