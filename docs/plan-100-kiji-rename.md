# Plan 100 — Rename Purin to Kiji Kinetics

Status: done (2 December 2026). The rename landed on dev in the cutover of
Plan 99 and is live. N1 is decided: the product is "Kiji Pantry" and the
company is "Kiji Kinetics". N3 to N6 use their defaults. Open: the owner's word
on N2, the visible names at seven providers, the Google brand verification and
Meta (see "Results").

## Goal

The owner wants a complete rename: "Purin" becomes "Kiji Kinetics" in the
product, the site, the code, the providers and the documents.
[Plan 99](plan-99-kiji-migration.md) moves the hosts, the Cloudflare account,
the GitHub organisation and the folders. This plan changes the name.

## When

The rename lands in the freeze of Plan 99 step 6 (the cutover), after its host
change and before its deploy. Reasons:

- People get a new address and a new name at the same time, one time.
- The providers show an application name to people. Their one-value fields
  change on the cutover day anyway.
- The new stack starts with almost no data, and no stored value holds the old
  name (see Facts). A later rename would also be safe, but it would show the
  old name on the new hosts and need a second change at each provider.
- The package scope touches 3,908 files. Every open branch conflicts with it.
  Plan 98 lands first, and the other branches land or wait.

Before the freeze, this plan prepares everything that does not land: the
decisions, the script, its dry run, the mark and the provider texts. After the
freeze nothing of it is left except the two name changes that take a provider
some days (Google verification, Meta review).

## Facts (branch `plan-99-kiji-move`, measured on 1 December 2026)

| Layer                              | Size                                                                                                                                           | Risk                                                   |
| ---------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| Package scope `@purin-labs/*`      | 20,433 lines in 3,908 files, 65 packages, 682 lines of the lock file                                                                           | Mechanical. It conflicts with every open branch        |
| Other lines                        | 1,661 lines. 261 are in `docs/history` and stay                                                                                                | Read each group                                        |
| Product names in text              | Purin Pantry 557, Purin Checkout 116, Purin Vault 43, Purin Gantry 41, Purin AI 34, and Purin as the company                                   | People see them. Some have a length limit, as in Slack |
| Code names and CSS                 | `PurinMark`, `PurinIcon`, `PURIN_MARK`, `purinAi`, `.purin-mark*`                                                                              | Low                                                    |
| Stored or sent values              | No line in the two D1 baselines. `purin_gantry`, `key-removal-to-purin-ai` and the bundle ids `io.purin.pantry*` are the only candidates found | Check each before the script touches it                |
| Deployed names                     | The Worker `purin-shop`, the Pages projects `purin-app*`, the Google project id `purin-pantry`                                                 | A Google project id cannot change: it stays            |
| Mark and brand files               | 57 files in `docs/brand` (`purin-logo`, `purin-crow`, `purin-ram`), 102 lines of brand scripts                                                 | A design decision, not a script                        |
| Company site (`kiji-monorepo`)     | 165 lines                                                                                                                                      | Low                                                    |
| Wallet repository (`seams-wallet`) | 44 lines                                                                                                                                       | A separate repository and owner decision. Not in scope |

## Decisions for the owner

| #   | Decision                              | Recommendation and default                                                                                                                                                                                                                                                                                    |
| --- | ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| N1  | Product names                         | "Kiji Kinetics" for the company, and the short form "Kiji" for products: Kiji Pantry, Kiji Checkout, Kiji Vault, Kiji Gantry, Kiji AI, Jev from Kiji. A literal replacement gives "Kiji Kinetics Pantry" in 557 places, and it is too long for some buttons and for provider fields. Sous Chef keeps its name |
| N2  | Legal name in the privacy and terms   | Today "Purin Heavy Industries". A page must name a party that exists. Default: "Kiji Kinetics", and the owner confirms that it may stand there                                                                                                                                                                |
| N3  | Package scope                         | `@kiji-kinetics/*`, in the same freeze. Cost: one lock file and one conflict for each open branch. No package of the scope is public, so no outside name depends on it. Alternative: keep `@purin-labs` and lose only consistency                                                                             |
| N4  | The mark                              | The mark is a cat with a pudding ("purin" is the Japanese word for that pudding), so it shows the old name. Default: keep the cat without the pudding until a new mark exists. A new mark is a design task with the owner's choice                                                                            |
| N5  | Worker and Pages names                | `purin-shop` becomes `kiji-shop`, and `purin-app*` becomes `kiji-site*`. Cost: each is deployed again and the old one is deleted with a yes. `pantry-*` stays, because it names the product                                                                                                                   |
| N6  | Text that says who makes the software | "Purin" alone means the company in about 120 places. Default: "Kiji Kinetics" at the first use on a page and in legal text, and "Kiji" after it                                                                                                                                                               |

## Steps

### 1. Prepare (no landing)

1. The owner answers N1 to N6.
2. Write `scripts/rename/plan-100-kiji-names.mjs`, in the form of the Plan 99
   script: a rule table for display names, then code names, then the package
   scope. Records stay: `docs/history`, `docs/handoffs`, applied D1 patches,
   closed plans, dated lines of the specs.
3. Give each stored or sent value a decision: change it because the new stack
   has no data, or keep it. A changed value gets an allowed and a refused test.
4. Run it on a copy of the branch and run the checks: lint, types, unit suites,
   the commerce suite (its digest test failed in Plan 93 when it was skipped),
   the full E2E suite, `cargo test --workspace`, the Portal and site builds,
   and `pnpm install --frozen-lockfile` on a clean copy.
5. Look at the Portal, the Slack cards, the docs site and the company site in
   English and Japanese, in both themes and on a phone width. Long names break
   layouts, so each button with a product name is checked.
6. Prepare the provider texts and icons.

### 2. Land in the freeze

1. Rebase on dev, run the Plan 99 host script and then
   `scripts/rename/plan-100-day.sh`. Both skip ENG-03 and the decision log,
   which hold the final text already. The day script ends with the link check.
2. Run the checks of step 1 again on the final tree.
3. Deploy with Plan 99 step 6. The Shopify app file and the Slack manifest
   carry the new names. Deploy `pantry-commerce` and then the shop Worker at
   once: the header, the message channel and the variable of the payment frame
   get new names (`x-kiji-checkout-parent`, `kiji-checkout-1` and
   `KIJI_SITE_ORIGINS`). Between the two deploys the payment step does not
   open, and a checkout page that is open must reload. Nothing outside uses the
   old names, because the client is not published.
4. Deploy the shop as `kiji-shop`, with `VITE_SHOP_MERCHANT_ID` set. Its two
   custom domains belong to `purin-shop`. Wrangler asks before it moves them
   in a terminal, and moves them with no question when its output is not a
   terminal. Check that `shop.kiji.sh` and the order page of the shop answer.
   Delete `purin-shop` only after that, with the owner's yes.
5. On each shop Mac, before it enrolls again, stop the jobs with the label
   `io.purin.pantry.shop-voice` and `io.purin.pantry.shop-gateway`
   (`launchctl bootout gui/$(id -u)/<label>`). Delete their files in
   `~/Library/LaunchAgents`. The new installers do not remove them, and both
   voice jobs use one port and one folder.
6. Update the Slack app with
   `pnpm slack:app:update --app-name "Kiji Pantry" --bot-name "Sous Chef"`.
   Without these options the manifest names the production app "Kiji Pantry
   Dev" and its bot `sous-chef-dev`.
7. Change the visible names at the providers: Google consent screen, Slack,
   Shopify, Dropbox, Notion, Airtable, Stripe, Square and Meta. If the OAuth
   client "Purin Pantry web" is renamed at Google, change it in
   `docs/integrations/google-oauth.md`, the Gmail canary runbook and ENG-03.
8. The legal name (N2): "Purin Heavy Industries" stands only in the docs
   footer, and in a sample account of one test. The script keeps both. The
   privacy, terms, deletion and contact pages get "Kiji Kinetics". The owner
   confirms that name or gives another one before the deploy.
9. Publish `@kiji-kinetics/checkout` only after the owner confirms that the
   npm scope `@kiji-kinetics` is theirs (Plan 98, Q2 chose `@purin-labs` for
   that reason). The freeze does not need it.
10. Check the addresses in the README and change their date. Change the public
    names in `AGENTS.md`, section "Product": they name no company, no Kiji AI
    and no Jev from Kiji.

### 3. After

1. Submit the Google brand verification again, because the name and domain
   changed. Until it passes, the consent screen shows an unverified name.
2. The `kiji-monorepo` change lands with the site deploy. Pages projects and
   the old Worker are deleted with the owner's yes.
3. Delete this plan's script when no branch needs it, as with Plan 93.

## Trial results (1 December 2026)

- `scripts/rename/plan-100-day.sh` renames a clean worktree in about one
  minute, formats only the files that were formatted before, regenerates the
  lock file, the layers page and the clone list, and changes nothing in a
  second run. The frozen install passes after it.
- With Plan 98 in the tree, 4,091 files change, and 9 file names. One header,
  one message channel and one Worker variable change, all of the payment frame
  of Plan 98. So does the reviewer name that a new acceptance of a Gmail model
  stores (no code compares it). No cookie, storage key, event kind or database
  name changes. The launchd label becomes `sh.kiji.pantry.*`, so each shop Mac
  enrolls again (it must anyway, because the voice zone changes).
- Every check passed on the trial tree, which did not hold Plan 98: lint,
  types, unit suites (298 files),
  the commerce suite and the Portal, shop and docs builds. The E2E suite
  passes: 263 files on the first trial tree, and the seven cobot files on the
  final one. They need `MUJOCO_DIR` and a folder outside `.claude/worktrees`,
  and the first run failed only for that reason. Three files are skipped, as
  on dev. Between the two trees, only the legal page text differs in code.
- The trial found three faults before they reached dev. A test of Plan 99
  compared the words "kiji" and "purin". The legal page splits "Purin Pantry"
  over two lines, which the company rule would have made "Kiji Kinetics
  Pantry". A `mailto` link holds "Purin%20".
- Left for the freeze: one sentence of `AGENTS.md` by hand, the company site
  (165 lines, its own script), N2, the mark and the providers.
- A second look found more faults, and the script corrects them. It broke the
  links to the plan file of Plan 98, gave the Pages projects a name that is not
  in N5, and changed lines that tell about the past: Plan 94, the traced mark
  and the OAuth client at Google. The tools that draw the marks of `docs/brand`
  keep their names, as that folder does. "Kiji Kinetics" comes at the first use
  in the README, the docs site, the shop page and the checkout README (N6). The
  Portal text has no fixed first place, so it says "Kiji".

## Results (2 December 2026)

- The rename landed on dev with the cutover of Plan 99 on 1 December 2026,
  after the checks of step 1 and the full E2E suite (279 files). All Workers
  run with the new names. `kiji-shop` serves both shop domains. `purin-shop`
  and the `purin-app*` Pages projects are deleted.
- Done in step 2: items 1 to 6, 8 with the default name, and 10. The Slack app
  and the Shopify app show "Kiji Pantry".
- Not done:
  - N2: the privacy, terms, deletion and contact pages say "Kiji Kinetics".
    The owner has not confirmed that name.
  - Item 7: no change of the names at Google, Dropbox, Notion, Airtable,
    Stripe, Square and Meta is recorded.
  - Item 9: no package is published. Nothing needs one.
  - Step 3, item 1: the Google brand verification was not sent again. Meta
    waits for its account, which is blocked.
  - Google, read on 9 December 2026: the consent screen of `purin-pantry`
    still has the app name "Purin Pantry". Its logo is the Kiji mark since
    3 December 2026, its links name `kiji.sh`, and the project shows the name
    "Kiji Pantry". The branding is not verified, so Google shows a person only
    the domain, and no person reads the old name there.
    [The Google OAuth document](integrations/google-oauth.md#the-consent-screen-branding)
    gives the steps for the name and for the verification. The home page
    `kiji.sh` has no link to the privacy policy, which the verification needs.
- N4: on 2 December 2026 the owner chose a new mark, the katakana キ turned
  11 degrees to the left, in place of the cat. The Portal, the docs site and
  the icons show it.
- The three scripts in `scripts/rename/` stay (step 3, item 3). On
  2 December 2026, seven open branches do not hold the rename, and they need
  the scripts to cross it. Delete the scripts when no such branch is left.

## Out of scope

- Product areas and agent names: Pantry, Kitchen, Café, Sous Chef.
- Hosts, accounts, folders and the GitHub organisation: Plan 99.
- `seams-wallet` and the Seams brand.
- The Google project id, stored event kinds that already use the area names,
  and plans and history that record the old name.

## Rollback

Until the freeze nothing changed. During the freeze, drop the branch before the
push. After the push, `git revert` of one commit brings back the old names; the
provider texts are changed back by hand.
