# Plan 99 — Move to kiji.sh, kiji-kinetics and the Kiji Cloudflare account

Status: done (2 December 2026). Steps 1 to 7 are done, and production runs on
`kiji.sh` in the Kiji account. Open: the closure of the second account after
30 December, the Stripe Connect redirect, Meta, a payment and a mail out (see
"Left" at the end of the results).

## Goal

1. The public hosts move from `purin.io` to `kiji.sh`.
2. The Pantry production stack and the company site move to the new Kiji
   Cloudflare account.
3. The GitHub organisation `purin-labs` becomes `kiji-kinetics`.
4. The local folder `~/Dev/purin-labs` becomes `~/Dev/kiji-kinetics`.

The owner also bought `kijikinetics.com`. It is in the same Kiji account.

This repository is public. Account ids, sign-in addresses and secret values
stay out of this file. "The source account" is the Cloudflare account that
production runs in on 1 December 2026. "The Kiji account" is the new one.

## Out of scope

The owner later asked for the new name too. [Plan 100](plan-100-kiji-rename.md)
changed the brand text, the package scope and the shop Worker name in the
cutover. The list below is the scope of this plan alone.

- The Purin brand text ("Purin Pantry", "Purin Checkout", the cat mark). The
  owner asked for hosts, accounts and folders, not for a new brand.
- The npm scope `@purin-labs/*`: 20,432 lines in 3,907 files. No package of it
  is public, so no outside name depends on it.
- Worker, database, bucket and queue names (`pantry-*`, `purin-shop`). The
  Kiji account is empty, so the same names are free there.
- Other projects in the source account: their Workers, zones, the database
  and the bucket of `hadimar`. They do not move.

## Facts (dev `ab8177842`, measured on 1 December 2026)

- `kiji.sh` and `kijikinetics.com` are registered at Cloudflare until
  1 December 2027 and use the same two name servers. Neither has an address
  or a mail record yet.
- The production stack in the source account: 9 Workers, 15 Durable Object
  classes, 4 containers, 2 D1 databases (3.7 MB together), 3 R2 buckets, 1 KV
  namespace, 4 queues, 1 Secrets Store with 2 roots, 2 Pages projects and the
  zone `purin.io`.
- The owner first named a different sign-in as the source. That account holds
  one bucket, `purin-artifacts` (5,314 objects, 2.75 GB), and no database,
  Worker storage, queue or Pages project. It has no Workers Paid plan. An
  unpushed commit names the bucket for the large repository files. The default
  Wrangler sign-in of the owner's Mac is this account.
- Production data: 2 organisations (one is a test shop), 1 user, 40 global
  rows and 879 regional rows. Durable Objects hold the rest: Cases, Sessions,
  chats, connector state, and all merchant records of the commerce engine.
- Durable Objects cannot move between Cloudflare accounts. D1, R2 and KV can
  be copied.
- `git grep` finds 144 live lines in 54 files that name `purin.io` or the old
  GitHub address. The company site has 13 lines in 8 files.
- Each secret that the Worker profiles require has a local copy
  (`PANTRY_STACK_*` in the git-ignored production file). Secrets in Cloudflare
  are write-only, so this local copy is the only source.
- Nine of these names appear twice in that file with different values
  (Stripe, Airtable and Notion). For Stripe the second copy is the current
  one: its account holds the two live webhook endpoints, and the first copy is
  the old Seams account. A reader of the file must let the last value win, as
  `parseEnv` of Node does. Airtable and Notion keep one client id each, which
  equals the production profile; a connect in step 5 proves their secrets.
- No local copy was compared with the value on a live Worker: that cannot be
  read.

## Decisions for the owner

| #   | Decision                    | Recommendation and default                                                                                                                                                                                |
| --- | --------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D1  | Which account is the source | The account that production runs in, only its Pantry and company site resources, plus the bucket `purin-artifacts` from the other one                                                                     |
| D2  | Data                        | Start fresh, as Plan 93 did. A copy of D1 alone would name Durable Objects that do not exist. Cost: 14 Cases, 8 chats and 7 provider connections are lost; the menu comes back from the scripts in step 5 |
| D3  | `kijikinetics.com`          | Forward it to `https://kiji.sh` with one redirect rule. `kiji.sh` serves everything                                                                                                                       |
| D4  | Old addresses               | Keep the `purin.io` zone in the source account. One redirect rule sends each path to the same path on `kiji.sh`. No code accepts an old host. Cost: none on the free plan, until `purin.io` expires       |
| D5  | Deletion of the old stack   | Seven days after the cutover, with a separate yes                                                                                                                                                         |

## Steps

Each step ends with a check. A step does not start before the last one passes.

### 1. GitHub and local folders

- Done by the owner: the organisation is `kiji-kinetics` (the id did not
  change), and the repository `purin-monorepo` is `kiji-monorepo`. Local
  folders have the same new names.
- Done: `git worktree repair` for the seven Pantry worktrees and the one of
  the company site, and the new `origin` of both clones. The repositories
  answer at the new address.
- The temporary link `~/Dev/purin-labs` goes when no session and no process
  uses the old path.
- The name `purin-labs` is free on GitHub since the rename. A stranger who
  takes it and makes a repository `pantry` breaks the redirect of every old
  link. No workflow and no package reads code from the old address.
- `say-so` stays in `seams-tech`. Only its folder moved.

### 2. The code change

- `scripts/rename/plan-99-kiji-hosts.mjs` changes the hosts and the GitHub
  links. It changes living documents and code, and it keeps records. Run it
  again after each rebase: dev still moves until the cutover.
- `PRODUCTION_ACCOUNT_ID` in `scripts/worker-environment.mjs` is a release
  guard. Two accounts have Workers with the same names during the move, so a
  wrong sign-in could replace a live Worker. The value is `null` until step 3,
  and each production deployment from this tree refuses.
- The branch does not land on dev before step 6. A release of dev must reach
  the old stack until then.
- The company site: branch `kiji-move` in `kiji-monorepo`.

### 3. The Kiji account

The owner does these, because they need the owner's sign-in or payment:

1. Subscribe to Workers Paid (5 US dollars each month; containers and Durable
   Objects need it) and enable R2.
2. Make one account API token for the Kiji account with these permissions.
   Account: Workers Scripts, Workers Containers, D1, R2, KV, Queues, Secrets
   Store and Pages (edit), Workers AI and Account Settings (read). Zones
   `kiji.sh` and `kijikinetics.com`: DNS, Workers Routes, Single Redirect and
   Email Routing (edit), Zone (read).
3. Put `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` in the git-ignored
   file `.env.local.kiji` of the Pantry clone. Do not paste them in chat, and
   do not run `wrangler login`: it can replace the sign-in of production.

Then, from this branch, with `scripts/plan-99/kiji-account.mjs`. `check` only
reads. `create` makes what is missing, refuses the source account, and never
changes or deletes a resource. `write-ids` writes the ids of step 2:

1. Make the two D1 databases with no location hint (Plan 93 measured that
   this gives Tokyo), the three buckets, the KV namespace, the four queues and
   the two Secrets Store roots. Load the two baselines. Reuse the local roots,
   so that the one copy of each secret stays valid.
2. Write the new ids in the Wrangler files, `account_id` in each production
   profile, and `PRODUCTION_ACCOUNT_ID`.
3. Copy the objects of `pantry-repo-binaries-apac` by SHA-256, and check the
   count and each hash. CI needs a read-only R2 token for the new bucket
   (`R2_ENDPOINT`, `R2_READ_ACCESS_KEY_ID`, `R2_READ_SECRET_ACCESS_KEY`).

Check: the D1 schema check passes, and the guard accepts each Worker.

### 4. Deploy the new stack beside the old one

Deploy in the order of the production runbook, the first time with
`--secrets-file`. Hosts: `pantry.kiji.sh`, `commerce.pantry.kiji.sh`,
`slack.pantry.kiji.sh`, `docs.pantry.kiji.sh`, `shop.kiji.sh` and
`menu.kiji.sh`. Make the Pages projects of the company site, the domains
`kiji.sh` and `staging.kiji.sh`, and the site secrets
(`COMPANY_CLOUDFLARE_*`, `CF_PAGES_PROJECT_VITE`).

Mail: add Email Routing for `info@kiji.sh` before the site is live, because
the contact form shows that address.

Check: each host answers, and one idle hour writes close to nothing (see
"Cost of each tenant" in AGENTS.md).

### 5. Providers and first records

Add the new address beside the old one where a provider accepts two. Change
the one-value fields on the cutover day only.

| Provider         | Add before                                                         | Change on the day               |
| ---------------- | ------------------------------------------------------------------ | ------------------------------- |
| Slack            | Redirect URLs                                                      | Event and interaction addresses |
| Google           | Sign-in, Gmail and Drive callbacks, origins, `kiji.sh` as a domain | The Gmail push endpoint         |
| Square           | The Point of Sale callback                                         | The one OAuth redirect URL      |
| Stripe           | Connect redirect and two webhooks                                  | Nothing                         |
| Shopify          | Redirect URL                                                       | The application address         |
| Notion, Airtable | Callbacks                                                          | Nothing                         |
| Dropbox          | Callback                                                           | The webhook                     |
| Meta (WhatsApp)  | Waits for the business verification                                | The webhook                     |
| Voice            | A DNS token for `kiji.sh` in `VOICE_DNS_*`                         | Each shop Mac enrolls again     |

Records: make the organisation, the test shop, the Seams-funded AI budget and
the shop menu (`configure-patisserie-menu.ts`, `attach-patisserie-photos.ts`,
`set-shop-name.ts`), and connect each provider again.

### 6. Cutover

1. Freeze dev, rebase the branch, run the codemod and the checks, and deploy.
2. Change the one-value fields of step 5. Make the redirect rules of D3 and D4.
3. Land the branch on dev and the site branch on `main`.
4. Live checks: sign-in, one Portal chat turn, one Slack reply, one shop page,
   one QR order page, and one email in and out.

### 7. Remove the old resources, in a session of its own

The owner wants no more spend on the old accounts. After the cutover checks
pass, a separate session removes the old resources. It shows the exact list
and waits for the owner's yes before each permanent deletion.

- **The production account:** nine Workers with 15 Durable Object classes, four
  container applications, two D1 databases, three R2 buckets, the KV
  namespace, four queues, the Secrets Store roots, two Pages projects, the
  Worker and Pages host names of `purin.io`, the old Stripe webhooks and the
  old callbacks at the providers.
- **Not in that list:** every resource of another project in the same account,
  such as the Workers, the database and the bucket of `hadimar`, and the other
  zones. Workers Paid on that account also pays for them, so the subscription
  ends only if the owner says so.
- **The second account:** the bucket `purin-artifacts` (2.75 GB). The owner
  then closes that account. Only the owner can close an account.
- **Before any deletion:** the Kiji bucket holds every object (checked), the
  new stack has served for the agreed time, and no mail record of `purin.io`
  is in the list.
- **`purin.io` stays:** the registration, the zone and every mail record.
  Another product sends its sign-in mail from that domain, and `kiji.sh` has no
  sender of its own. The account that holds the zone stays open. Open for the
  owner: a redirect of the web hosts to `kiji.sh`.

## Results (1 December 2026)

- **Step 3.** The owner bought Workers Paid (5 US dollars each month) and
  enabled R2. The storage exists in the Kiji account. Both databases are
  served from Tokyo; the first two were in Osaka and were made again while
  empty. The schema check passes (53 and 375 objects). The two file buckets
  of the old accounts hold the same kind of keys (`sha256/<hash>`), so one
  bucket, `pantry-repo-binaries-apac`, takes both: all 5,125 and all 5,314 keys
  are there with the same size, and 40 downloaded samples have the right hash.
- **D2, decided:** start fresh.
- **Step 4.** Eight Workers are deployed beside the old stack, with the four
  containers. `pantry`, `commerce.pantry`, `slack.pantry` and `docs.pantry`
  on `kiji.sh` answer with valid certificates, as the old hosts do. The crons
  wrote no row into the empty databases in the first minutes. The staging
  company site is on its Pages address; `kiji.sh` itself is not deployed.
- **Left in step 4:** `purin-shop` needs the merchant id, which needs the
  first organisation, which needs the Google callback of step 5. The voice
  DNS settings and the owner list of test organisations are not set.

- **Step 5, the additions (1 December 2026).** Each old address stays. Google:
  one origin, three callbacks and the Picker site. Slack: two redirect
  addresses; every other manifest field is equal before and after. Stripe: two
  webhooks in the Purin sandbox, with their secrets on the new Workers.
  Shopify: one callback in a new app version; the application address stays.
  Dropbox, Airtable and Notion: one callback each. The Dropbox callback was not
  saved at first (the console asks again in a dialog); it was added again, with
  its webhook, and all three were read back after a reload.
  Google accepts the new callback (no `redirect_uri_mismatch`).
- **Left in step 5:** the Stripe Connect redirect (the dashboard needs the
  owner's sign-in), Meta, and the fields with one value.

- **Step 5, the first organisation (1 December 2026).** The owner signed in
  through Google and made the organisation. It has Purin Checkout and the menu
  of the old shop: 24 items, 36 recipes, 8% included tax, every photo. Prices
  equal the old shop. `purin-shop` serves `shop.kiji.sh` and
  `menu.kiji.sh/<shop name>/`; both answer, and the order page shows the 24
  items with no console error. No payment account is connected, so nobody can
  pay. The first run of the menu script met the sync of the Portal and stopped
  with `stale_merchant_revision`; the second run finished it.
- The rename of Purin is [Plan 100](plan-100-kiji-rename.md). It lands in the
  freeze of step 6.

- **Before the cutover (1 December 2026).** Dev with Plan 98 was merged. The
  two threads of Plan 100 (names spec, mark) were merged. The rename candidate
  passed every check and the full E2E suite (279 files, 0 failures, with the
  cobot files), and it was deployed to the new stack: ten Workers with
  `kiji-shop`, which took both shop domains. `purin-shop` stays, unused.
  `checkout.kiji.sh` answers. The front page `kiji.sh` is the Pages project
  `kiji-site`; `kijikinetics.com` redirects through the Worker `kiji-redirect`
  (source in no repository yet). Mail: `info@kiji.sh` forwards, MX live. A
  second Gmail push subscription sends to the new stack.
- **Not done at that point:** the push to dev (the owner's word), the one-value
  provider fields (Slack, Shopify, Square, Meta), the AI account and the chat
  test, the Stripe Connect redirect, and the redirect of `purin.io`.

- **Step 6, the cutover (1 December 2026).** The rename candidate is on dev.
  Slack: the event and interaction addresses and the app name "Kiji Pantry";
  every other field is equal. The new organisation has Slack, and it posts in
  one channel. Shopify: the application address and the name, read back from
  the live app; the old callback stays. Both old one-value addresses are gone,
  so the old stack gets no Slack event. No payment account is connected on the
  new stack: the five later commits of Plan 98 (money that comes late) must be
  on dev and deployed before one is.
- **After it, the same day:** the five commits of Plan 98 are on dev and on
  `pantry-commerce`. The site branch is on its `main`. Square has the new
  redirect address and a second Point of Sale address. The owner chose the AI
  account. A chat turn, a Slack reply and one mail in passed; Gmail put the
  mail in Spam.
- **CI needs no key.** The Worker `pantry-repo-files` gives the large files to
  the jobs of this repository, by the identity token of GitHub. It costs
  nothing when no job runs.
- **Not done:** the Stripe Connect redirect (no login with access), Meta, a
  payment, and a mail out. The company site deploys from a computer with the
  sign-in of the Kiji account; its GitHub workflow still has old values.

- **Step 7 (2 December 2026).** A session of its own removed the old stack in
  seven groups, each on the owner's yes: nine Workers with their Durable
  Objects, four containers, two databases, two buckets, the KV namespace, four
  queues, two Pages projects and the Pantry secrets. The hosts of `kiji.sh`
  answer as before, and the mail records of `purin.io` are equal. The other
  project of that account is untouched. It needs Workers Paid: its API uses
  more processor time for each request than the Free plan gives.
- **Step 7, the rest (2 December 2026).** `main` got the CI without a key, and
  a run on it passed. The Kiji bucket holds each of the 5,125 objects of the
  old file bucket with the same size and hash. Then, on the owner's yes, the
  old file bucket, the three R2 secrets of the GitHub repository, the two dead
  DNS records of `purin.io` and two old user tokens were deleted. The old voice
  job of the shop Mac is off. `purin-shop` is gone from the Kiji account. The
  new QR order page is live on `kiji-shop`.
- **Step 7, the end (2 December 2026).** On the owner's yes, the bucket
  `purin-artifacts` and the old account token of Pantry were deleted. Before
  the deletion, each of the 5,314 objects of that bucket was found in the Kiji
  bucket. The second account is empty, and its R2 plan is cancelled. The
  company site workflow is off, and its old token secret is deleted. The old
  account keeps Workers Paid for its other project.
- **Voice on `kiji.sh` (2 December 2026).** The live Worker has a DNS token of
  the Kiji account. The shop Mac enrolled again on `voice.kiji.sh`. Each device
  chooses the shop Mac or Workers AI, and both passed a live check.
- **Left:**
  - The owner closes the second account after 30 December 2026. Cloudflare
    refuses the deletion while the cancelled R2 plan runs. It costs nothing
    until then.
  - One open branch still names the deleted bucket. It must be rebased on dev
    before it uploads a large file.
  - The Stripe Connect redirect (it needs the owner's sign-in), Meta (its
    account is blocked), a payment and a mail out. Gmail puts mail to
    `info@kiji.sh` in Spam.

## Rollback

There is none since step 7: the old stack is deleted. A fault on the new stack
is corrected there, or an older version of its Worker is deployed again.

## Cost

Workers Paid is 5 US dollars each month for the Kiji account. The old stack
is deleted, so it costs nothing more. The idle budget of one Organisation
applies: close to nothing.
