# Kiji documentation app

The docs are a VitePress site at `https://docs.kiji.sh`. They have three parts:

- **Kiji Pantry** (`src/pantry/`) and **Kiji Gantry** (`src/gantry/`), for the people who
  run a bakery or a café;
- **Developers** (`src/concepts/`, `src/operate/`, `src/reference/`), for engineers.

The specs under the top-level `docs/` directory stay the source of the facts.

The site is in English and in Japanese. `src/ja/` holds the Japanese page of the home page, of
each Pantry page and of each Gantry page, at the same path. The Developers pages are in
English only. A link at the top of each page opens the same page in the other language, or the
other home page when the page has one language.

## Rules for the Pantry and Gantry pages

- Say what a person can do today. If a part is not open to each shop, say so at the top of
  its page.
- Use the names of the buttons and pages as the Portal shows them.
- Name no plan, no file and no code.
- When a spec of a product area changes a statement of a page, correct the page in the same
  commit.
- The pictures in `src/public/screens/` show the public demo shop
  (`https://pantry.kiji.sh/demo`) in English and in the light theme, at 1600 pixels wide.
  `src/public/screens/ja/` holds the same pictures of the Japanese demo. Change both.

## Rules for the Japanese pages

- Change the English and the Japanese page in the same commit. `check:translations` compares
  the headings, the links, the pictures, the table rows and the list points of the two pages.
  It cannot compare the sentences: a second reader does that.
- Use the exact Japanese label of the Portal for each button and page. The labels are in the
  `defineMessages` catalogues and in `foundation/ui/page-names.ts`.
- Give each heading the anchor of the English heading (`## 発送 {#shipping}`), so that a link
  to a part of a page works in both languages.
- Write each paragraph on one line. A line break in Japanese text shows as a space.
- Put the full stop after a bold text, not in it (`**保存します**。次に`). Markdown does not
  end a bold text between a full stop and a letter.
- Page names and the sidebar are in `src/.vitepress/navigation.ts`. The text that the theme
  writes is in `src/.vitepress/theme/docs-text.ts`.

## Local checks

```bash
pnpm docs:check   # types, links, code fences and translations
pnpm docs:build
```

Run the site locally with:

```bash
pnpm --filter @kiji-kinetics/docs dev
```

The site is available at `http://docs.localhost:3005`.

## Release

`pnpm docs:deploy` builds the site with its production address (`VITE_DOCS_ORIGIN`), so the
canonical links and the sitemap name `docs.kiji.sh`, not a local address. The small Worker
script (`worker/index.ts`) sends the earlier address `docs.pantry.kiji.sh` to the same page of
`docs.kiji.sh`. `src/public/_redirects` holds the addresses of pages that moved.

The Documentation menu of `kiji.sh` links to these pages. Its source is the repository
`kiji-monorepo` (`apps/seams-site`). If you move a page that the menu or the footer names,
change both, and keep the old address in `_redirects`. The menu sends a Japanese reader to the
page below `/ja/`, so release these pages before the menu names a new one.
