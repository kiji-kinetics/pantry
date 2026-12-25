import type { Language } from "@kiji-kinetics/std/language";
import type { DefaultTheme } from "vitepress";

/*
 * The pages for a shop, with their names in each language. The sidebar and the
 * footer read this list. A Japanese page has the address of the English page
 * below `/ja`.
 */
const SHOP_PAGES = {
  "/pantry/": { en: "What Pantry is", ja: "Pantry とは" },
  "/pantry/get-started": { en: "Set up your shop", ja: "お店の設定" },
  "/pantry/how-it-works": { en: "How Pantry works", ja: "Pantry の仕組み" },
  "/pantry/sous-chef": { en: "Sous Chef", ja: "Sous Chef" },
  "/pantry/selling": {
    en: "Menus, orders and payments",
    ja: "メニュー・注文・決済",
  },
  "/pantry/kitchen": {
    en: "Recipes, bakes and costs",
    ja: "レシピ・焼成・原価",
  },
  "/pantry/inbox": { en: "Inbox", ja: "受信トレイ" },
  "/pantry/books": { en: "Books", ja: "帳簿" },
  "/pantry/integrations": { en: "Integrations", ja: "連携" },
  "/gantry/": { en: "What Gantry is", ja: "Gantry とは" },
  "/gantry/how-it-works": { en: "How Gantry works", ja: "Gantry の仕組み" },
  "/gantry/devices": { en: "Devices", ja: "デバイス" },
  "/gantry/sensors": { en: "Sensors and alerts", ja: "センサーとアラート" },
  "/gantry/simulator": { en: "Simulator", ja: "シミュレーター" },
  "/gantry/robots": { en: "Robots and safety", ja: "ロボットと安全" },
} as const satisfies Record<string, Readonly<Record<Language, string>>>;

type ShopPage = keyof typeof SHOP_PAGES;

type PageLink = Readonly<{ text: string; link: string }>;

/** The home page of the docs in a language. */
export function docsHome(language: Language): string {
  return language === "ja" ? "/ja/" : "/";
}

export function shopPageLink(page: ShopPage, language: Language): PageLink {
  return {
    text: SHOP_PAGES[page][language],
    link: language === "ja" ? `/ja${page}` : page,
  };
}

/** One part of the sidebar: each page whose address starts with `folder`. */
function shopSection(
  text: string,
  folder: string,
  language: Language,
): DefaultTheme.SidebarItem {
  return {
    text,
    items: (Object.keys(SHOP_PAGES) as ShopPage[])
      .filter((page) => page.startsWith(folder))
      .map((page) => ({ ...shopPageLink(page, language) })),
  };
}

/** The engineering pages. They are in English only. */
const developerItems: DefaultTheme.SidebarItem[] = [
  {
    text: "Concepts",
    link: "/concepts/",
    collapsed: true,
    items: [
      { text: "Architecture", link: "/concepts/architecture" },
      { text: "Runtime request flow", link: "/concepts/runtime-request-flow" },
      { text: "Commerce domain", link: "/concepts/commerce-domain" },
      {
        text: "Authority and boundaries",
        link: "/concepts/authority-and-boundaries",
      },
      { text: "Glossary", link: "/concepts/glossary" },
    ],
  },
  {
    text: "Operate",
    link: "/operate/",
    collapsed: true,
    items: [
      { text: "Local development", link: "/operate/local-development" },
      { text: "Testing and evidence", link: "/operate/testing-and-evidence" },
      { text: "Onboarding operations", link: "/operate/onboarding" },
      { text: "Slack liveness", link: "/operate/slack-liveness" },
      { text: "WhatsApp support", link: "/operate/whatsapp-support" },
      { text: "Vault operations", link: "/operate/vault" },
    ],
  },
  {
    text: "Reference",
    link: "/reference/",
    collapsed: true,
    items: [
      { text: "Service map", link: "/reference/service-map" },
      { text: "Contracts", link: "/reference/contracts" },
      { text: "Vault API", link: "/reference/vault-api" },
    ],
  },
];

export function docsSidebar(language: Language): DefaultTheme.SidebarItem[] {
  return [
    shopSection("Kiji Pantry", "/pantry/", language),
    shopSection("Kiji Gantry", "/gantry/", language),
    {
      text: language === "ja" ? "開発者向け（英語）" : "Developers",
      items: developerItems,
    },
  ];
}
