# ENG-03 — Names

This spec holds the names of Kiji Pantry in each layer: the text that people see, the
code, the deployed resources and the values on the wire. Each layer uses the current
names, and no code reads a value of an old stack. A short list of values keeps an old
word on purpose, and Open work lists the main values that keep one by fault. The tables
of old and new names let a reader of a plan or of the evidence find each current name.

## What it does

### Public names

| Name          | What it names                                                                                                                    | Note                                                                                                                    |
| ------------- | -------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| Kiji Kinetics | The company                                                                                                                      | "Kiji" after the first use on a page. The legal name is open (N2, see Open work)                                        |
| Kiji Pantry   | The operator product, "the bakery operating system"                                                                              | "Pantry" after the first use on a page                                                                                  |
| Sous Chef     | The agents in Pantry                                                                                                             | The full form is Kiji Sous Chef. The ChatGPT agent sign-in sends it as the name hint                                    |
| Kitchen       | The production orchestration area                                                                                                | Wire value `"kitchen"`                                                                                                  |
| Café          | The café surface area: the place that a chat names for a café page                                                               | Wire value `"cafe"`                                                                                                     |
| Commerce      | The commerce surface area: the place that a chat names for a commerce page                                                       | Wire value `"commerce"`                                                                                                 |
| Kiji Checkout | The built-in commerce that people see, beside Shopify: the checkout pages, the payment frame, the QR order page and the Register | Provider id `builtin_commerce`, code name `builtInCommerce`, client package `@kiji-kinetics/checkout`                   |
| Kiji Vault    | The Vault store that Kiji runs, beside 1Password                                                                                 |                                                                                                                         |
| Kiji AI       | The model route that Kiji pays for                                                                                               |                                                                                                                         |
| Jev from Kiji | Jev under the key of Kiji (ORG-02)                                                                                               | The Portal text says "Jev"                                                                                              |
| Kiji screen   | The shop screen player, at `/tv`                                                                                                 | The page title and the name of the web app                                                                              |
| Seams Pay     | Signed payment approvals                                                                                                         | A product of the Seams wallet, so it keeps the Seams name                                                               |
| Kiji Gantry   | Robot orchestration: the ceiling cobots, the smart ovens and the MuJoCo simulation of Plan 24                                    | Reserved. No page uses it: the Devices page stays "Devices". The viewer and the exporter of the MuJoCo workcell show it |

Brain, Inbox and Devices are plain names. Jev and Pi are products of other companies.
Punter is a test package that no person sees. The commerce engine has no display name:
people see Kiji Checkout and the Commerce area, and the code name is `commerce`. Two
Portal messages still show the words "the commerce engine" (see Open work).

### The brand line

| Element  | Text                                                           | Where it shows                                                                         |
| -------- | -------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| Wordmark | Kiji Pantry                                                    | The Portal sidebar, the sign-in page and the docs header                               |
| Subtitle | Bakery operating system                                        | Under the wordmark on the sign-in page, in the docs sidebar and in the Slack manifests |
| Tagline  | Kiji Pantry: the operating system for modern bakeries & cafés. | The Portal `<meta name="description">`, the docs configuration and the docs home       |

### Rules for text

1. Use "Kiji Pantry" the first time on a page, and "Pantry" after that.
2. Use "Sous Chef" for the agent. Do not write "the Pantry agent".
3. Name a product that a person uses or connects with Kiji and a plain noun. Do not write
   "Kiji Kinetics Pantry": the long name of the company is never in a product name.
4. Give an internal system only a code name, until an outside person uses it by name.
5. Use kitchen brigade names only for actors that do work, such as Sous Chef.
6. Do not add a code name. Where possible, use one word for the display and the code:
   Pantry and `pantry`, Commerce and `commerce`, Kitchen and `kitchen`.
7. Do not rewrite a plan, a handoff or the evidence. They keep the names of their time.
8. Name the company "Kiji Kinetics" at its first use on a page and in all legal text. Use
   "Kiji" after that.

### Old and new names

Plans 99 and 100 replaced the Purin names in one cutover, which the owner decided on
1 December 2026 ([AD-049](01-decision-log.md)). "Records" in these tables means
`docs/history/`, `docs/handoffs/`, `docs/evidence/`, `docs/brand/`, the files of the open
plans, the scripts in `scripts/rename/` and the applied D1 patch scripts.

| Purin name                                                    | New name                                                             | Where the old name stays                                                                                                                        |
| ------------------------------------------------------------- | -------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| Purin, the company                                            | Kiji Kinetics, then Kiji                                             | Records, and the legal name Purin Heavy Industries (open)                                                                                       |
| Purin Pantry                                                  | Kiji Pantry, then Pantry                                             | Records, and each provider console that did not change yet                                                                                      |
| Purin Checkout, Purin Vault, Purin Gantry, Purin AI           | Kiji Checkout, Kiji Vault, Kiji Gantry, Kiji AI                      | Records                                                                                                                                         |
| Purin Sous Chef, Jev from Purin, Purin screen                 | Kiji Sous Chef, Jev from Kiji, Kiji screen                           | Records                                                                                                                                         |
| Hosts `purin.io` and `*.purin.io`                             | `kiji.sh` and `*.kiji.sh`                                            | The zone, which redirects (Plan 99, D4), records and dated lines. The earlier shared Stripe account keeps one unused `pantry.purin.io` redirect |
| Worker `purin-shop`                                           | `kiji-shop`                                                          | The Worker in each account until its deletion (N5)                                                                                              |
| Pages projects `purin-app`, `purin-app-staging`               | `kiji-site`, `kiji-site-staging`                                     | The old account, until the deletion (N5)                                                                                                        |
| R2 bucket `purin-artifacts`                                   | `pantry-repo-binaries-apac`, which holds the objects of both buckets | A second old account, until the owner closes it                                                                                                 |
| GitHub organisation `purin-labs`, repository `purin-monorepo` | `kiji-kinetics`, `kiji-monorepo`                                     | GitHub redirects the old address until another person takes the old name                                                                        |
| Local folder `~/Dev/purin-labs`                               | `~/Dev/kiji-kinetics`                                                | A temporary link, until no session uses the old path                                                                                            |
| Google Cloud project `purin-pantry`                           | No new name                                                          | Everywhere. Google cannot change a project id                                                                                                   |

| Purin code or wire name                                                                                            | New name                                                            | Where the old name stays                                                         |
| ------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| `@purin-labs/*`                                                                                                    | `@kiji-kinetics/*`                                                  | Records                                                                          |
| `Purin*`, `PURIN_*`, for example `PurinMark`, `PurinIcon`, `PURIN_MARK`                                            | `Kiji*`, `KIJI_*`                                                   | Records                                                                          |
| Classes `.purin-mark*`, files `purin-mark*` and `purin-icon*`, script `build-purin-logo.mjs` in `scripts/brand/`   | The same names with `kiji`                                          | The folders and files of `docs/brand/`, and the tools that draw them             |
| Spec file `02-jev-from-purin.md`                                                                                   | `02-jev-from-kiji.md`                                               | None                                                                             |
| Variable `PURIN_SITE_ORIGINS` of the commerce engine                                                               | `KIJI_SITE_ORIGINS`                                                 | None                                                                             |
| Payment frame: header `x-purin-checkout-parent`, message channel `purin-checkout-1`, class `purin-checkout-dialog` | `x-kiji-checkout-parent`, `kiji-checkout-1`, `kiji-checkout-dialog` | None. The client was not published under the old name                            |
| launchd label `io.purin.pantry.*`                                                                                  | `sh.kiji.pantry.*`                                                  | A shop Mac from before the cutover. The new installers do not remove the old job |
| Reviewer "Purin" in `evidence_owner` of `gmail_inference_eligibility`                                              | "Kiji"                                                              | An acceptance from before the cutover. No code compares this value               |
| MuJoCo names `purin_gantry`, `purin_pantry_bakery_workcell`                                                        | `kiji_gantry`, `kiji_pantry_bakery_workcell`                        | A file that the exporter wrote before the cutover                                |

The next three tables map the names before Purin. Plans 91, 93 and 94 are the record of
those names, and the code cannot prove them. No product code reads an old resource or wire
value. The binding `POLICY_KV` has the name of the old namespace, but it points to
`pantry-policy`. `scripts/rename/plan-93-cutover.mjs` holds old names as search patterns.

| Old name                                                   | New name                                                                    |
| ---------------------------------------------------------- | --------------------------------------------------------------------------- |
| Satyr, the product; Atelier (16 to 18 November 2026)       | Kiji Pantry, then Pantry. Code: `pantry`, `Pantry*`, `PANTRY_*`             |
| Satyr, the company, the maker or the party that keeps data | Kiji Kinetics, then Kiji                                                    |
| Satyr, the agent; Urk                                      | Sous Chef                                                                   |
| Satyr Agents                                               | Kiji Pantry                                                                 |
| CafeOS                                                     | Kiji Pantry for the product; Café for the surface area. Wire value `"cafe"` |
| Satyr Kitchen, BakeryOS                                    | Kitchen. Wire value `"kitchen"`                                             |
| AgentCommerce                                              | Commerce, the surface area. Wire value `"commerce"`                         |
| Satyr Commerce                                             | Kiji Checkout. Provider id `builtin_commerce`, code name `builtInCommerce`  |
| Underclerk                                                 | The commerce engine. Code `commerce`, `Commerce*`, `COMMERCE_*`             |
| Satyr Vault                                                | Kiji Vault                                                                  |
| Satyr identity                                             | Seams Pay, for payment approvals only                                       |
| Satyr's AI, Jev from Satyr                                 | Kiji AI, Jev from Kiji                                                      |
| Seams Commis                                               | Kiji Gantry                                                                 |
| Seams Atelier, Seams Pantry                                | Kiji Pantry                                                                 |
| Seams Checkout, Seams Vault, Seams Gantry                  | Kiji Checkout, Kiji Vault, Kiji Gantry                                      |
| `@seams/checkout`, the checkout of the Seams wallet        | Kiji Checkout (Plan 98); the client is `@kiji-kinetics/checkout`            |
| Seams AI, Jev from Seams                                   | Kiji AI, Jev from Kiji                                                      |

| Old deployed name                                                       | New deployed name                                                          |
| ----------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| Worker `satyr-edge`                                                     | `pantry`                                                                   |
| Worker `underclerk`                                                     | `pantry-commerce`                                                          |
| Workers `satyr-slack-ingress`, `satyr-model-exit`, `satyr-chatgpt-exit` | `pantry-slack-ingress`, `pantry-model-exit`, `pantry-chatgpt-exit`         |
| Workers `satyr-vault-onepassword`, `satyr-code-mode-sandbox`            | `pantry-vault-onepassword`, `pantry-code-sandbox`                          |
| Workers `satyr-docs`, `seams-shop`                                      | `pantry-docs`, `kiji-shop`                                                 |
| D1 `satyr-global-tokyo`, `satyr-organisation-apac`                      | `pantry-global-apac`, `pantry-organisation-apac`                           |
| R2 `satyr-archive-apac`, `underclerk-apac`, `satyr-repo-binaries-apac`  | `pantry-archive-apac`, `pantry-commerce-apac`, `pantry-repo-binaries-apac` |
| KV `POLICY_KV`                                                          | `pantry-policy`. The binding stays `POLICY_KV`                             |
| Queues `satyr-events`, `satyr-cues`, `satyr-event-dlq`, `satyr-cue-dlq` | `pantry-events`, `pantry-cues`, `pantry-event-dlq`, `pantry-cue-dlq`       |
| Classes `UnderclerkMerchantDO`, `UnderclerkShopNameDO`                  | `CommerceMerchantDO`, `CommerceShopNameDO`                                 |
| Secrets `data-encryption-root-v1`, `vault-root-v1`, `vault-root-v2`     | `pantry-data-encryption-root`, `pantry-vault-root`                         |

| Old code or wire name                                     | New name                                                                  |
| --------------------------------------------------------- | ------------------------------------------------------------------------- |
| `satyr`, `Satyr*`, `SATYR_*`                              | `pantry`, `Pantry*`, `PANTRY_*`                                           |
| `underclerk`, `Underclerk*`, `UNDERCLERK_*`               | `commerce`, `Commerce*`, `COMMERCE_*`                                     |
| `@satyr/*`, `@seams/*`, `@underclerk/*`                   | `@kiji-kinetics/*`                                                        |
| Schema versions `underclerk.*.v1`                         | `commerce.*.v1`. An event kind has no prefix, for example `order.created` |
| Provider id `satyr_commerce`                              | `builtin_commerce`                                                        |
| Area values `"BakeryOS"`, `"CafeOS"`, `"AgentCommerce"`   | `"kitchen"`, `"cafe"`, `"commerce"`                                       |
| Headers `x-satyr-*`                                       | `x-pantry-*`                                                              |
| Cookies `satyr_control_session`, `satyr_control_csrf`     | `pantry_session`, `pantry_csrf`                                           |
| Browser storage keys `satyr:*`                            | `pantry:*`                                                                |
| launchd label `sh.seams.satyr.*`, folder `~/.satyr-voice` | `sh.kiji.pantry.*`, `~/.pantry-voice`                                     |
| Wake phrase "Hey Satyr", model `hey_satyr.onnx`           | "Hey Sous Chef", `hey_sous_chef.onnx`                                     |

### Values that keep an old name on purpose

| Value                                                                                      | Where                                                                                                                                                                  | Why                                                                      |
| ------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| The Google Cloud project `purin-pantry`                                                    | `workers/platform/wrangler.jsonc`, `docs/integrations/google-oauth.md` and the Gmail runbooks                                                                          | Google cannot change a project id                                        |
| The Google OAuth client "Purin Pantry web"                                                 | `docs/integrations/google-oauth.md`, `docs/runbooks/gmail-canary.md`                                                                                                   | The client has this name at Google until a person renames it there       |
| The legal name Purin Heavy Industries                                                      | `apps/docs/src/.vitepress/theme/PantryFooter.vue`, and a sample account in `workers/platform/tests/portal-provider-onboarding.test.ts`                                 | N2 is open                                                               |
| The brand folders `purin-logo`, `purin-crow` and `purin-ram`, and the tools that draw them | `docs/brand/`; in `scripts/brand/`: `trace-purin-*.py`, `brush-purin-ram.mjs`, `build-purin-crow.mjs` and `eyes.py`                                                    | They are records. The tools read and write the file names of the folders |
| Lines that tell what happened on an old host                                               | CAFE-01, `scripts/patisserie/storefront-journey.js`, `template-payment-follow-journey.test.ts` of the engine and `new-organisation-first-chat.test.ts` of the Platform | They are records                                                         |
| The wake training scripts                                                                  | `scripts/plan-82-g04/`                                                                                                                                                 | They train and compare the two phrases                                   |
| The pinned Kitchen physics bundles                                                         | `apps/portal/public/bakery-physics`                                                                                                                                    | A saved run names its bundle by hash                                     |
| The native source of the bundles                                                           | `crates/bakery-native`                                                                                                                                                 | The bundles hash this source                                             |
| The browser folder `satyr-physics-results`                                                 | `opfs-result-files.ts` and `physics-result-directory.ts` in `areas/kitchen/ui/features/production-run/`                                                                | The pinned execution bundle holds this name                              |
| R2 file names and model text                                                               | `repo-binaries.json`, `scripts/bakery-mujoco`                                                                                                                          | These names are inputs of the pinned builds                              |
| Plan file names and the applied D1 patch scripts of an old stack                           | `docs/`, `workers/platform/scripts/`                                                                                                                                   | They are records                                                         |
| The rename scripts                                                                         | `scripts/rename/`                                                                                                                                                      | Their search patterns must match the old names                           |

The plain French words "atelier" and "commis" appear in recipe, lighting and test data.

## Contracts

This spec owns no D1 or Actor table, route, event, capability or agent tool.

### Workers and addresses

`WORKER_NAMES` and `WORKER_DOMAINS` in `scripts/worker-environment.mjs` are the one list.

| Service                 | Production Worker          | Address                        | Wrangler file                                       |
| ----------------------- | -------------------------- | ------------------------------ | --------------------------------------------------- |
| Platform                | `pantry`                   | `pantry.kiji.sh`               | `workers/platform/wrangler.jsonc`                   |
| Commerce engine         | `pantry-commerce`          | `commerce.pantry.kiji.sh`      | `services/commerce/wrangler.jsonc`                  |
| Slack ingress           | `pantry-slack-ingress`     | `slack.pantry.kiji.sh`         | `workers/platform/wrangler.slack-ingress.jsonc`     |
| Payment frame           | `pantry-commerce`          | `checkout.kiji.sh`             | `services/commerce/wrangler.jsonc`                  |
| Docs                    | `pantry-docs`              | `docs.pantry.kiji.sh`          | `apps/docs/wrangler.jsonc`                          |
| Shop and QR order pages | `kiji-shop`                | `shop.kiji.sh`, `menu.kiji.sh` | `apps/storefront/wrangler.jsonc`                    |
| Code Mode sandbox       | `pantry-code-sandbox`      | None                           | `workers/platform/wrangler.code-mode-sandbox.jsonc` |
| Model exit              | `pantry-model-exit`        | None                           | `workers/platform/wrangler.model-exit.jsonc`        |
| ChatGPT exit            | `pantry-chatgpt-exit`      | None                           | `workers/platform/wrangler.chatgpt-exit.jsonc`      |
| 1Password store         | `pantry-vault-onepassword` | None                           | `workers/platform/wrangler.vault-onepassword.jsonc` |

The local profiles of the sandbox, the two exit Workers and the 1Password store add the
suffix `-local`. The Platform and the commerce engine have the same name in both profiles.

The company site `kiji.sh` is not a Worker of this repository. It is a Pages project, and
its source is in the repository `kiji-monorepo`.

Each profile reader in `scripts/worker-environment.mjs` refuses a Worker name that differs
from `WORKER_NAMES`. The readers of the sandbox, the two exit Workers and the 1Password
store also refuse a Platform profile that binds the Worker by another name.

### Production resources

| Kind                   | Name                                                                                      | Binding or owner                                     |
| ---------------------- | ----------------------------------------------------------------------------------------- | ---------------------------------------------------- |
| D1                     | `pantry-global-apac`, `pantry-organisation-apac`                                          | `DB`, `ORGANISATION_DB_APAC`                         |
| R2                     | `pantry-archive-apac`, `pantry-commerce-apac`                                             | `ARCHIVE`, `BUCKET` of `pantry-commerce`             |
| R2                     | `pantry-repo-binaries-apac`                                                               | `scripts/repo-binaries.mjs`                          |
| Worker for CI          | `pantry-repo-files` at `files.pantry.kiji.sh`                                             | `scripts/repo-files/wrangler.jsonc`                  |
| KV                     | `pantry-policy`                                                                           | `POLICY_KV`                                          |
| Queues                 | `pantry-events`, `pantry-cues`, with `pantry-event-dlq`, `pantry-cue-dlq`                 | `EVENT_Q`, `CUE_Q`                                   |
| Containers of `pantry` | `pantry-workspace-executor`, `pantry-message-link-fetch`, `pantry-custom-connector-fetch` | One class for each                                   |
| Container              | `pantry-chatgpt-exit`                                                                     | `pantry-chatgpt-exit`                                |
| Secrets Store          | `pantry-data-encryption-root`, `pantry-vault-root`                                        | `DATA_ENCRYPTION_ROOT`, `VAULT_ROOT_V1`              |
| Google Cloud           | Project `purin-pantry`, topic `pantry-gmail-push`, service account `pantry-gmail-push`    | `GMAIL_PUBSUB_TOPIC`, `GMAIL_PUBSUB_SERVICE_ACCOUNT` |

The Durable Object classes of the commerce engine are `CommerceMerchantDO` and
`CommerceShopNameDO`. The Platform class names hold no Kiji, Pantry, Seams or old word.

### Wire names

| Kind                               | Value                                                                                                                                                               | Defined in                                                                                |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| Session cookie                     | `pantry_session`                                                                                                                                                    | `SESSION_COOKIE`, `foundation/control/worker/authorization.ts`                            |
| CSRF cookie and header             | `pantry_csrf`, `x-pantry-csrf`                                                                                                                                      | `CSRF_COOKIE`, `CSRF_HEADER`, the same file                                               |
| Configuration version              | `x-pantry-configuration-version`                                                                                                                                    | `foundation/tenancy/data/control-mutation.ts`                                             |
| Gateway identity                   | `x-pantry-device-gateway`, `-organisation`, `-location`                                                                                                             | `areas/devices/server/gateway-routes.ts`                                                  |
| Voice device                       | `x-pantry-voice-device`                                                                                                                                             | `VOICE_DEVICE_HEADER`, `packages/control-api/src/voice.ts`                                |
| Exit Workers                       | `x-pantry-upstream-url`, `x-pantry-exit-colo`                                                                                                                       | `chatgpt-exit/forward.ts`, `model-exit/protocol.ts` in `foundation/agent/`                |
| Commerce lab                       | `x-pantry-lab-timestamp`, `x-pantry-lab-signature`                                                                                                                  | `areas/commerce/server/commerce-lab/ingress.ts`                                           |
| Connector probe                    | `x-pantry-probe-key`                                                                                                                                                | `crates/custom-connector-fetch/src/lib.rs`                                                |
| Commerce webhook                   | `x-commerce-event-id`, `-event-kind`, `-timestamp`, `-signature`                                                                                                    | `services/commerce/src/webhooks.ts`                                                       |
| Catalog snapshot                   | `x-commerce-public-origin`, `x-commerce-snapshot-fetched-at`                                                                                                        | `services/commerce/src/catalog-snapshots.ts`                                              |
| Payment frame, the page around it  | `x-kiji-checkout-parent`                                                                                                                                            | `CHECKOUT_PARENT_HEADER`, `packages/checkout/src/shared/parent-header.ts`                 |
| Payment frame, the message channel | `kiji-checkout-1`                                                                                                                                                   | `packages/checkout/src/shared/transport.ts`                                               |
| Drag types                         | `application/x-pantry-menu-item`, `-board-image`, `-board-product`                                                                                                  | `content-studio/route.tsx`, `menu-boards/` in `areas/cafe/ui/features/`                   |
| Browser storage                    | Mostly the prefix `pantry:`. Some keys use `pantry.` or `pantry-`, and some have no brand prefix                                                                    | The Portal and shop features, and `packages/production-simulation`                        |
| Surface areas                      | `Workspace`, `commerce`, `cafe`, `kitchen`, `Agents`, `Settings`. `surfaceAreaTitle` gives each title, so no label comes from a value                               | `packages/control-api/src/surface-observation.ts`                                         |
| Commerce systems                   | `builtin_commerce`, `shopify`                                                                                                                                       | `packages/contracts/src/commerce-system.ts`                                               |
| Commerce schemas and commands      | Mostly `commerce.<name>.v<n>`. A few use `pantry.`, such as `pantry.commerce.inventory.v1`, `pantry.commerce.lab.event.v1` and `pantry.storefront-demo-manifest.v1` | `packages/commerce-contracts/src/`, `services/commerce/src/`                              |
| Commerce event kinds               | `<resource>.<change>`, such as `order.created`                                                                                                                      | `services/commerce/src/event-feed.ts`, and Appendix C of `services/commerce/docs/spec.md` |
| Shop gateway service               | `sh.kiji.pantry.shop-gateway` (macOS), `pantry-shop-gateway.service` (Linux), folder `~/.pantry-gateway`                                                            | `services/shop-gateway/install.sh`                                                        |
| Shop voice service                 | `sh.kiji.pantry.shop-voice`, folder `~/.pantry-voice`                                                                                                               | `services/shop-voice/shop_voice/state.py`                                                 |

Only the payment frame has the word Kiji in a header or a message. No other header,
cookie, storage key, schema or event holds the name of the company. The two launchd labels
hold the reversed host name.

### Code and packages

- Each pnpm workspace package has the scope `@kiji-kinetics/`. The root package is
  `@kiji-kinetics/pantry`. Every package is private, except `@kiji-kinetics/checkout`.
- `SLACK_APP_NAME` ("Kiji Pantry") and `SLACK_BOT_NAME` ("Sous Chef") are in
  `packages/control-api/src/slack-names.ts`.
- `MERCHANT_AGENT_DISPLAY_NAME` ("Sous Chef") is in
  `areas/commerce/server/data/merchant-agent-skills.ts`. `AGENT_NAME` ("Kiji Sous Chef")
  is in `foundation/agent/models/chatgpt-agent-oauth.ts`.
- `KIJI_SITE_ORIGINS` of the commerce engine lists the pages of Kiji that may embed the
  payment frame of every storefront.
- `scripts/slack/pantry-dev-manifest.json` holds the app name "Kiji Pantry Dev" and the
  bot name `sous-chef-dev`. `pnpm slack:app:update` sends this file to the production app
  in `SLACK_APP_ID`. The command keeps these names, unless it gets `--app-name` and
  `--bot-name` (see Open work).
- `scripts/slack/pantry-public-manifest.json` holds the app "Kiji Pantry Local" and the
  bot `sous-chef`. `pnpm slack:public-app:update` sends it to the local app, with the
  events and the interactions URL of the local tunnel.
- `integrations/shopify/shopify.app.toml` names the Shopify app "Kiji Pantry".

### Provider registrations

The code defines each path in this table. Two providers also have values in the
repository. `integrations/shopify/shopify.app.toml` holds the Shopify name, application
URL and redirect URLs. `pantry-dev-manifest.json` holds the Slack request URLs, and
`scripts/slack/create-dev-app.mjs` builds the Slack redirect URLs and sends them. For the
other values at a provider, Plans 91 and 99 are the only record, except where Open work
differs.

| Provider         | Addresses on `pantry.kiji.sh`, unless a host is given                                                                                                             |
| ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Slack            | `/slack/install`, `/v1/control/providers/slack/callback`; on `slack.pantry.kiji.sh`: `/slack/events`, `/slack/interactions`                                       |
| Google           | `/v1/control/auth/google/callback`, `/v1/control/providers/gmail/callback`, `/v1/control/providers/google_drive/callback`, the push endpoint `/hook/email/google` |
| Square           | `/v1/control/providers/square/callback`, the Point of Sale callback `/portal/square-pos-return`                                                                   |
| Stripe           | `/v1/control/providers/stripe/callback`, `/hook/stripe/connect`, `/hook/stripe/<organisation id>`; on `commerce.pantry.kiji.sh`: `/v1/providers/stripe/webhooks`  |
| Shopify          | `/portal`, `/v1/control/providers/shopify/callback`, `/hook/shopify/<organisation id>`                                                                            |
| Discord          | `/hook/discord/<organisation id>`                                                                                                                                 |
| WhatsApp (Meta)  | `/v1/control/providers/whatsapp/callback`, `/hook/whatsapp`                                                                                                       |
| Dropbox          | `/v1/control/providers/dropbox/callback`, `/hook/dropbox`                                                                                                         |
| Notion, Airtable | `/v1/control/providers/notion/callback`, `/v1/control/providers/airtable/callback`                                                                                |

The commerce engine posts its events to `/hook/commerce/<organisation id>`. The Platform
sets this address in its webhook subscription, so no provider console holds it.

Where a console has the fields, Plan 91 sets the home page `https://kiji.sh`, the
privacy page `https://pantry.kiji.sh/docs/privacy` and the terms page
`https://pantry.kiji.sh/docs/terms`. The Portal serves these two pages.

## Rules and limits

- **Who changes a name.** No route, capability or agent tool changes a name in this
  spec. A name changes through a code change and a release. No role check applies.
- **Release guard.** `requireReleaseTarget` runs before a production deployment through
  `scripts/run-worker.mjs`, `scripts/lib/side-worker.mjs` and
  `scripts/check-release-target.mjs`. It refuses a name that is not a production name in
  `WORKER_NAMES`, so it also refuses a local name such as `pantry-model-exit-local`. It
  refuses a `workers_dev` or `preview_urls` value other than `false`, also a missing
  key. It refuses a route other than the custom domains in `WORKER_DOMAINS` (the shop
  has two: `shop.kiji.sh` and `menu.kiji.sh`, and the commerce engine has two:
  `commerce.pantry.kiji.sh` and `checkout.kiji.sh`). It refuses every Worker while
  `WORKER_DOMAINS` names hosts in two zones. It refuses a profile whose `account_id` is
  not `PRODUCTION_ACCOUNT_ID`. It does not check a D1 or KV id.
- **No new resources.** `run-worker.mjs` and `side-worker.mjs` deploy with
  `--experimental-provision=false`, so Wrangler cannot create a missing D1, KV or R2
  resource. `run-worker.mjs` also refuses resource creation options and target overrides.
  The docs site and the shop use plain `wrangler deploy`, and they bind no such resource.
- **Old names.** Do not add an old Worker name to `WORKER_NAMES`. Do not add a reader, a
  redirect or an adapter for an old cookie, header, storage key, host or provider id to
  the code. One exception: the browser keys `pantry:cafeos:sidebar-expanded` and
  `pantry.bakeryos.vitrineCustomOrders.v1` move one time to `pantry:sidebar-expanded`
  and `pantry.kitchen.vitrineCustomOrders.v1` (`moveStoredValue` of
  `@kiji-kinetics/std`): if the new key is empty, the old value moves, and the old key is
  removed. The redirect of the old hosts is a rule of the old Cloudflare zone, not code.
- **Name changes.** A change of a Worker name, a public origin or an OAuth callback path
  is a release of its own. Add each new callback at each provider first.
- **Time limits and information flow.** Names have no time limit or retention. This spec
  adds no information-flow source or output. FND-07 owns those rules.
- **Out of scope:** the names of Seams wallet products other than Seams Pay, and a
  display name for the commerce engine, until an outside developer uses its API.

**Neighbours.** ENG-02 owns the repository and its file rules. FND-04 owns the model
routes and the exit Workers. FND-06 owns the approval methods, and FND-08 owns Kiji
Vault. FND-11 owns the contract schemas, and COM-02 owns the commerce engine and its event
kinds. COM-04 owns the payment frame. INT-01 owns the provider connections, and ORG-02
owns Jev from Kiji. PRT-01 owns the Portal text and marks, and VOX-01 owns the speech
engines. Plan 24 owns the cobot path that Kiji Gantry will name. Plans 93 (the cutover of
November 2026) and 94 (the move to the organisation of that time) are closed records.

## Open work

**The legal name (Plan 100, N2):** the owner has not decided it. Two places hold "Purin
Heavy Industries" until then: the footer of the docs site, and a sample account in a test
of the Platform. The privacy, terms, deletion and contact pages of the Portal name the
party "Kiji Kinetics". That is the default of N2, and the owner has not confirmed it.

**The company at its first use (N6):** the legal pages, the README, the pages of the docs
site, the page of the shop and the README of `@kiji-kinetics/checkout` say "Kiji Kinetics"
first. The Portal says "Kiji" at each place, also at the first one.

**Slack manifest:** `pnpm slack:app:update` with no name options sets the production app
to "Kiji Pantry Dev" and its bot to `sous-chef-dev`. These names differ from
`SLACK_APP_NAME` and `SLACK_BOT_NAME`. Until the file changes, pass
`--app-name "Kiji Pantry" --bot-name "Sous Chef"`.

**Provider consoles (Plan 91 phase 4, Plan 100 step 2):** Plans 91, 93, 99 and 100 record
these states. The code cannot prove them.

- Each console shows the Purin name until a person changes it: the Google consent screen,
  Slack, Shopify, Dropbox, Notion, Airtable, Stripe, Square and Meta.
- Meta keeps its old name and addresses until its business verification passes.
- The sources record no change to the Discord application or the Stripe Connect brand.
- The Dropbox app has no icons of the mark. The owner must select `mark-64.png` and
  `mark-256.png` from `docs/brand/purin-logo/icon-pack/`, or the icons of a new mark, on
  its Branding tab.
- Google has not verified the brand or the restricted Gmail scopes. The name and the
  domain changed, so the brand goes to verification again. Until it passes, the consent
  screen shows an unverified name and no logo, and the Gmail and Drive scopes show the
  "unverified app" page.
- The Slack workspace keeps the name "CafeOS". The owner renames it.
- The local profile still uses the old Airtable integration.
- A full Stripe connect through the sign-up form of Stripe has not run on the live stack.

**The old stack (Plan 99, step 7):** the old Cloudflare resources and the Worker
`purin-shop` stay until the owner says yes to each deletion.

**The shop Macs:** the new installers write a job with the label `sh.kiji.pantry.*` and do
not stop a job with the label `io.purin.pantry.*`. Both voice jobs use the same port and
the same folder. Before a Mac enrolls again, stop the old job and delete its file in
`~/Library/LaunchAgents`.

**The npm scope:** `@kiji-kinetics/checkout` is the only package that can be published. The
sources do not record that the owner holds the scope `@kiji-kinetics` at npm.

**The wake phrase (Plan 91 phase 6):** the phrase is "Hey Sous Chef" since 23 November 2026,
by the owner's decision. Its model fails the macOS voice check of
`scripts/plan-82-g04/compare.py`, mostly on Indian English and older macOS voices. The
owner's first wake in production worked; no recording of real voices has scored it yet
(`real-voices.py`).

**The mark (N4):** the owner chose the Kiji mark on 2 December 2026: the katakana キ
(ki). Since 3 December 2026 its drawing is the one of the Kiji logo pack: three shapes
with sharp corners that lean to the left. It replaced the cat
mark everywhere that the Portal and the docs site draw it. `PantryMark` draws `KijiMark`
in the text colour, and the browser tab, the app icons and the provider callback page show
the white mark on a black tile. The documentation site (`apps/docs`) shows the black mark
on its light theme and the white mark on its dark theme.
`scripts/brand/build-kiji-logo.mjs` makes every file from one table of shapes.

**Stored names renamed in November 2026:** the preference area `bakeryos` is `kitchen`
(a global D1 patch moves the rows of `user_preferences`), the home view version
`pantry.cafeos.home.v1` is `pantry.home.v1`, and the two browser keys move as the rule
above says. An open Portal tab of the release before must reload.

**The commerce engine in Portal text:** `areas/organisation/ui/pages/automation.tsx` and
`areas/commerce/ui/features/commerce/production-plan.tsx` show these words to people.

**Domains:** The QR order pages are at `menu.kiji.sh/<shop name>/`, a custom domain
of `kiji-shop`. The local `PANTRY_PROVIDER_INGRESS_ORIGIN` is still the
Square sandbox tunnel `square-sandbox-webhook.seams.sh`. The shop site is `shop.kiji.sh`.
The owner also holds `kijikinetics.com`, which forwards to `kiji.sh` (Plan 99, D3).

## Sources

- [Plan 91](../../history/plan-91-seams-atelier-rename.md) and
  [Plan 93](../../history/plan-93-clean-cutover.md). Where they differ from the code, this spec
  follows the code. They give no evidence link in the archive.
- [Plan 99](../../plan-99-kiji-migration.md) (hosts, account, organisation) and
  [Plan 100](../../plan-100-kiji-rename.md) (the name, N1 to N6). The decision is
  [AD-049](01-decision-log.md).
- [AGENTS.md](../../../AGENTS.md), section "Product".
- Checks: `scripts/worker-environment.test.mjs` and
  `workers/platform/tests/environment-configuration.test.ts` cover the Platform profiles
  and the commerce release target. `workers/platform/tests/e2e/voice-control.test.ts`
  covers the speech terms. `services/commerce/tests/checkout-sites-journey.test.ts` covers
  the header of the payment frame. No E2E journey has the names as its subject.
