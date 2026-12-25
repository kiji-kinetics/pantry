# Kiji documentation app

The docs are a VitePress site at `https://docs.kiji.sh`. They have three parts:

- **Kiji Pantry** (`src/pantry/`) and **Kiji Gantry** (`src/gantry/`), for the people who
  run a bakery or a café;
- **Developers** (`src/concepts/`, `src/operate/`, `src/reference/`), for engineers.

The specs under the top-level `docs/` directory stay the source of the facts.

## Rules for the Pantry and Gantry pages

- Say what a person can do today. If a part is not open to each shop, say so at the top of
  its page.
- Use the names of the buttons and pages as the Portal shows them.
- Name no plan, no file and no code.
- When a spec of a product area changes a statement of a page, correct the page in the same
  commit.
- The pictures in `src/public/screens/` show the public demo shop
  (`https://pantry.kiji.sh/demo`) in English and in the light theme, at 1600 pixels wide.

## Local checks

```bash
pnpm --filter @kiji-kinetics/docs type-check
pnpm --filter @kiji-kinetics/docs check:links
pnpm --filter @kiji-kinetics/docs check:fences
pnpm --filter @kiji-kinetics/docs build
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
change both, and keep the old address in `_redirects`.
