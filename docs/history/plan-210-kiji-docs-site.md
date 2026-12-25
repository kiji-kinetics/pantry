# Plan 210 — One docs site for Kiji, at docs.kiji.sh

Status: complete and live since 25 December 2026.

- `docs.kiji.sh`: `pantry-docs` version `827363e7`, from `311c99b4e` of `dev`.
- `kiji.sh`: Pages deployment `84e0e182`, from `5f546607` of `main` in `kiji-monorepo`.
  Staging: `590acfd4`.
- The live checks passed: 33 pages, 16 old addresses on both hosts, and 10 docs links
  from 8 pages of `kiji.sh`.

Owner: the docs site (`apps/docs`, the Worker `pantry-docs`). The menu and the footer of
`kiji.sh` are in the repository `kiji-kinetics/kiji-monorepo` (`apps/seams-site`).

Connects to: [ENG-03 — Names](../specs/engineering/03-names.md) and
[DEV-01 — Devices](../specs/areas/devices/01-devices.md).

## Goal

A person who opens **Documentation** on `kiji.sh` reads how Kiji Pantry and Kiji Gantry
work. The menu, the footer and the company page of `kiji.sh` open no page of the Seams
docs any more.

## Facts (25 December 2026)

1. The **Documentation** menu of `kiji.sh` has one row, "Seams Wallet", one card and two
   links. All four open `docs.seams.sh`. The address is `docsOrigin` in
   `deployment/company-site/targets.json`.
2. The footer of `kiji.sh` has seven more links to `docs.seams.sh`. The company page has
   one, and the 404 page has two.
3. Kiji already has a VitePress site: `apps/docs`, live at `docs.pantry.kiji.sh`.
   `docs.kiji.sh` does not exist.
4. That site is for engineers. Its home page names plan numbers and repository commands.
   It has one guide for a shop (Books), and no page about Gantry.
5. Some of its pages are wrong today. They name OpenRouter as the only model of Kiji, the
   Seams SDK as the key authority, and folders that moved.
6. The Portal links to `docs.pantry.kiji.sh` in its account menu. The address is in the
   Portal build, so it changes only with a release of the Worker `pantry`.
7. The site of `kiji.sh` sends a Japanese reader of `/docs/` to `/ja/` on the docs site.
   The Kiji docs have no `/ja/`, so this link would give 404 after the move.
8. WhatsApp is not open to shops: the account at Meta is not approved. The guide
   `guides/whatsapp-customer-support` is a test procedure for engineers.
9. The deploy workflow of `kiji.sh` is disabled on GitHub. A release runs the deploy
   script on the owner's Mac.

## Decisions

| Id  | Decision                                                                                                                                                                      |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D1  | Move the site that exists. Do not make a second VitePress site. The Worker keeps the name `pantry-docs`, because a new name needs a new Worker and gives a reader nothing.    |
| D2  | `docs.kiji.sh` is the one address. `docs.pantry.kiji.sh` stays on the Worker and answers 301 to the same page, because the live Portal and old bookmarks use it.              |
| D3  | The site has three parts: **Kiji Pantry**, **Kiji Gantry** and **Developers**. The first two are for a shop. The engineering pages go to Developers and keep their addresses. |
| D4  | A shop page says what a person can do today. It names no plan number, no file and no code name. A page about a thing that is not live says so at its top.                     |
| D5  | Gantry pages say that no robot works in a shop today. Devices, sensors and the simulator are live.                                                                            |
| D6  | The name in the sidebar opens the docs home, not the Portal. A link to `kiji.sh` is in the footer.                                                                            |
| D7  | The pages are in English first. The Japanese menu of `kiji.sh` opens the English pages. Japanese pages are a separate step (see "Later").                                     |

## The pages

| Address                | Page                       | Source of the facts            |
| ---------------------- | -------------------------- | ------------------------------ |
| `/`                    | Kiji documentation         | ENG-03                         |
| `/pantry/`             | What Pantry is             | PRT-01                         |
| `/pantry/get-started`  | Set up your shop           | ORG-01, FND-04, INT-01         |
| `/pantry/how-it-works` | How Pantry works           | FND-06, FND-12, COM-05         |
| `/pantry/sous-chef`    | Sous Chef                  | FND-06, FND-12, VOX-01, MCP-01 |
| `/pantry/selling`      | Menus, orders and payments | CAFE-01, COM-04                |
| `/pantry/kitchen`      | Recipes, bakes and costs   | KIT-03, KIT-04, KIT-05         |
| `/pantry/inbox`        | Inbox                      | INB-01                         |
| `/pantry/books`        | Books (moved)              | BKS-01                         |
| `/pantry/integrations` | Integrations               | INT-01, COM-04, FND-04         |
| `/gantry/`             | What Gantry is             | ENG-03, Plan 160               |
| `/gantry/how-it-works` | How Gantry works           | DEV-01                         |
| `/gantry/devices`      | Devices                    | DEV-01                         |
| `/gantry/sensors`      | Sensors and alerts         | DEV-01                         |
| `/gantry/simulator`    | Simulator                  | KIT-01, KIT-02                 |
| `/gantry/robots`       | Robots and safety          | KIT-02, DEV-01, Plan 160       |

The folder `/guides/` closes. Each old address gets a 301 in `_redirects`. The WhatsApp
procedure moves to `/operate/whatsapp-support`, because it is for engineers.

## Steps

### 1. The address

- `apps/docs/wrangler.jsonc`: both custom domains, and a small Worker script
  (`apps/docs/worker/index.ts`). It answers 301 for the old host and gives each other
  request to the static files. A `_redirects` file cannot test the host.
- `WORKER_DOMAINS` in `scripts/worker-environment.mjs`: both domains, in the order of the
  Wrangler file, because the release guard compares the two lists. The new script also
  goes into `knip.json` and the type check of the docs app.
- The new address in `apps/docs/package.json`, `apps/portal/.env.production`, the two
  READMEs and ENG-03.

### 2. The structure and the pages

- The sidebar, the site name, the footer and the head tags say Kiji, not only Pantry.
- Write the pages of the table. Check each statement against its spec, and let two
  readers who did not write the pages do the same check.
- Correct the wrong statements in the Developers pages, and in a spec when the code
  shows that the spec is wrong (DEV-01: the gateway judges no limit while it is offline). Remove the two pages that only
  explain retired names and plan files (`concepts/module-vocabulary`, `reference/plans`).

### 3. The menu of kiji.sh

- Rows **Kiji Pantry** and **Kiji Gantry**, the card **How Pantry works**, and the links
  **Read the docs** and **Architecture**. English and Japanese.
- The footer column "Seams Wallet" holds only links to the Seams docs. **Kiji Gantry**
  replaces it. The Developers column, the company page and the 404 page open the Kiji docs.
- `docsOrigin` becomes `https://docs.kiji.sh` for staging and production.
- The rule that sends a Japanese reader to `/ja/` of the docs goes away (D7).
- The example environments, the local default address and the test of the deploy script
  name the old docs address. They change too.

### 4. Release

1. `pantry-docs`, with `pnpm docs:deploy`. Then check each page and each redirect.
2. The company site, staging first, then production, with the deploy script and Wrangler
   on this Mac. The menu must not be live before the pages exist.
3. The Portal link needs no release now. It works through the redirect of D2 and changes
   with the next release of `pantry`.

## Checks

- `pnpm docs:check`, `pnpm docs:build`, the doc link lint and the layers lint of Pantry.
- `pnpm check` and `pnpm build` of `kiji-monorepo`.
- A script asks for each address of the sitemap, for each old address and for each docs
  link of the built company site. Each one must end in 200 on `docs.kiji.sh`, and a page
  that does not exist must give 404.
- A browser check of the menu and of the pages, wide and on a phone, light and dark.

## Way back

- Docs: `wrangler rollback` of `pantry-docs` to version `7b122ee5`.
- Company site: a rollback to the Pages deployment `dfd72a22`. `docs.seams.sh` does not
  change.

## Cost

An idle docs site costs nothing. With the Worker script, each request is one Worker
request: 100,000 requests cost about USD 0.03 above the plan's free amount.

## Later (not in this plan)

- Japanese pages. Most shops that Kiji sells to read Japanese, so this is the next step.
- The Seams Wallet band on the home page of `kiji.sh`, and the redirects from `/wallet`.
