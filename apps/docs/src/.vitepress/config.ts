import { defineConfig, type DefaultTheme } from "vitepress";

const docsOrigin = (
  process.env.VITE_DOCS_ORIGIN || "http://docs.localhost:3005"
).replace(/\/$/, "");

function pageUrl(page: string): string {
  const route = page.replace(/index\.md$/, "").replace(/\.md$/, "");
  return route ? `${docsOrigin}/${route.replace(/\/$/, "")}` : docsOrigin;
}

const pantrySection: DefaultTheme.SidebarItem = {
  text: "Kiji Pantry",
  items: [
    { text: "What Pantry is", link: "/pantry/" },
    { text: "Set up your shop", link: "/pantry/get-started" },
    { text: "How Pantry works", link: "/pantry/how-it-works" },
    { text: "Sous Chef", link: "/pantry/sous-chef" },
    { text: "Menus, orders and payments", link: "/pantry/selling" },
    { text: "Recipes, bakes and costs", link: "/pantry/kitchen" },
    { text: "Inbox", link: "/pantry/inbox" },
    { text: "Books", link: "/pantry/books" },
    { text: "Integrations", link: "/pantry/integrations" },
  ],
};

const gantrySection: DefaultTheme.SidebarItem = {
  text: "Kiji Gantry",
  items: [
    { text: "What Gantry is", link: "/gantry/" },
    { text: "How Gantry works", link: "/gantry/how-it-works" },
    { text: "Devices", link: "/gantry/devices" },
    { text: "Sensors and alerts", link: "/gantry/sensors" },
    { text: "Simulator", link: "/gantry/simulator" },
    { text: "Robots and safety", link: "/gantry/robots" },
  ],
};

/** The engineering pages. They keep the addresses of the first docs site. */
const developersSection: DefaultTheme.SidebarItem = {
  text: "Developers",
  items: [
    {
      text: "Concepts",
      link: "/concepts/",
      collapsed: true,
      items: [
        { text: "Architecture", link: "/concepts/architecture" },
        {
          text: "Runtime request flow",
          link: "/concepts/runtime-request-flow",
        },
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
        {
          text: "Testing and evidence",
          link: "/operate/testing-and-evidence",
        },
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
  ],
};

export default defineConfig({
  base: "/",
  cleanUrls: true,
  appearance: true,
  lastUpdated: true,
  title: "Kiji docs",
  titleTemplate: ":title · Kiji docs",
  description:
    "How Kiji Pantry, the bakery operating system, and Kiji Gantry, the devices and robots of the kitchen, work.",
  sitemap: {
    hostname: docsOrigin,
    transformItems: (items) =>
      items.filter((item) => item.url.replace(/^\//, "") !== "404"),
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
  transformHead({ page, title, description }) {
    const canonicalUrl = pageUrl(page);
    return [
      ["link", { rel: "canonical", href: canonicalUrl }],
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
    logoLink: "/",
    lastUpdated: { text: "Last updated" },
    outline: [2, 3],
    search: { provider: "local" },
    sidebar: [pantrySection, gantrySection, developersSection],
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
