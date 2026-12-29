# Platform production deploy

This runbook gives the steps of a production deploy of the Platform Worker and
the Portal. `AGENTS.md` (Deployment) gives the order of the six Workers.

## What production runs

Each production version names its commit: the release stamp
(`scripts/release-stamp.mjs`). To read it for each production Worker:

```bash
pnpm production:versions
```

It prints the live version, the time of its upload, the commit, the CI run of
the stamp and how many commits `origin/dev` is ahead. It only reads. With
`--json` (`node scripts/production-versions.mjs --json`) a script can read it.
"not recorded" means that the version has no stamp: it is older than the stamp,
or its upload did not go through the deploy scripts.

The stamp is the tag and the message of the version, so
`wrangler versions view <id>` shows it too:

| Field   | Value                                             | Example                                                          |
| ------- | ------------------------------------------------- | ---------------------------------------------------------------- |
| Tag     | The first 12 characters of the commit             | `3e0eab262e50`                                                   |
| Message | `commit`, the full commit, then `ci:<run number>` | `commit 3e0eab262e506a4edde5790bb88a060527900d37 ci:52323921689` |

A commit with no passed CI run has `ci:none` in the place of the run. An
exception (see "The guard of the release source") adds a word to the message:
`dirty` or `unpushed`. The tag of a dirty release ends with `-dirty`.

## Production deploy

1. Use a clean worktree at the release commit. The upload refuses a checkout
   that holds work that is not committed.
2. Install the packages:

   ```bash
   pnpm install --prefer-offline --frozen-lockfile
   ```

3. Fetch the files that the Portal build needs from R2. They are in the R2
   bucket `pantry-repo-binaries-apac`, not in git. All Kitchen physics bundles
   (`bundles/` and `executions/`) live in R2, so the Portal build needs this
   fetch to include the pinned engine and every retained build. The Kitchen
   models in `assets/`: the Portal type check imports JSON files from
   `assets/bakery-mujoco` and `assets/bakery-robots`. The fetch takes one path
   prefix, and it needs a Wrangler sign-in, or `R2_ACCESS_KEY_ID`,
   `R2_SECRET_ACCESS_KEY` and `R2_ENDPOINT`:

   ```bash
   node scripts/repo-binaries.mjs fetch apps/portal/public/bakery-physics
   ```

   ```bash
   node scripts/repo-binaries.mjs fetch assets
   ```

4. Deploy:

   ```bash
   pnpm --filter @kiji-kinetics/platform run deploy
   ```

## Portal-only fast deploy

When a release changes only the Portal UI, the `pantry` Worker or the shop
gateway, and does not change Cloudflare Containers or side Workers, skip Docker
container builds with `deploy:portal`:

```bash
pnpm portal:deploy
```

Or run a dry run first:

```bash
pnpm --filter @kiji-kinetics/platform run deploy:portal -- --dry-run
```

`deploy:portal` runs these steps and keeps every production release guard:

- Builds `@kiji-kinetics/async-control`, media contracts and `@kiji-kinetics/portal`.
- Takes the shop gateway builds of the gateway source of the checkout (see
  below). It takes the local builds in `services/shop-gateway/dist` if their
  record names this source. Otherwise it downloads the live builds from
  `https://pantry.kiji.sh` if their record names this source, and checks each
  SHA-256 digest. Otherwise it stops before the Portal build: run
  `bash services/shop-gateway/build.sh` (it needs Docker), then deploy again.
- Verifies `apps/portal/dist/shop-gateway` and `apps/portal/dist/bakery-physics`
  (even during `--dry-run`).
- Runs `d1:schema:remote:check` against production D1 databases.
- Deploys the `pantry` Worker and Portal `ASSETS` with
  `--containers-rollout=none`, so Cloudflare keeps all existing Container
  applications unchanged without invoking Docker.

If a release changes any container Dockerfile or service, or any side Worker,
run the full `pnpm --filter @kiji-kinetics/platform run deploy`.

The gateway source is each file that `cargo build -p shop-gateway` reads:
`crates/shop-gateway`, each crate that it names by path (`crates/iot-sensors`,
`crates/cobot-protocol`), `Cargo.toml`, `rust-toolchain.toml` and the
`Cargo.lock` entries of its dependencies. `build.sh` writes the record
`services/shop-gateway/dist/source.json`: the SHA-256 of this source and of
each build. The Portal build copies it to `/shop-gateway/source.json`.
`node services/shop-gateway/builds.mjs source` prints the digest of the
checkout.

## The commerce engine and the payment frame

The Worker `pantry-commerce` has its own deploy, which builds the payment frame
first (`packages/checkout/dist/frame`, the asset of `CHECKOUT_ASSETS`):

```bash
pnpm --filter @kiji-kinetics/commerce-worker run deploy
```

- Plan 98 deploys with the cutover of Plan 99 or after it, and never before it.
  Without Plan 99 in the tree, the release guard refuses each production Worker,
  because the hosts are in two zones. The first deploy makes the custom domain
  `checkout.kiji.sh`. A new public origin is a release of its own (`AGENTS.md`,
  "Persistence and deployment"). After it, read
  `https://checkout.kiji.sh/frame/<merchant>/<storefront>/` and check that its
  `content-security-policy` names `https://shop.kiji.sh` in `frame-ancestors`.
- Deploy the engine before the shop Worker (`deploy:shop`), because the shop's
  payment step opens the frame. Each merchant database upgrades to schema 95 at
  its first request.

## The CI gate of a release

A release needs one passed run of the workflow Pantry on the exact release commit. Choose
the tier ([ENG-04](../specs/engineering/04-testing.md) gives what each tier tests):

| Tier       | When                                                                     | Time                                                          |
| ---------- | ------------------------------------------------------------------------ | ------------------------------------------------------------- |
| `quick`    | Each development release. This is the default                            | 3 to 5 minutes (measured: docs 2.7, Portal 4.7, Platform 4.5) |
| `affected` | A release with a large change of the foundation, the Worker or a package | About 12 minutes (estimate, not measured)                     |
| `full`     | A promotion of `dev` to `main`, and when you want the complete proof     | 30 to 38 minutes (measured)                                   |

1. Read the commit that production runs (`pnpm production:versions`). It is the
   base of the run.
2. Start the run on the release commit:

   ```bash
   gh workflow run pantry.yml -R kiji-kinetics/pantry --ref dev -f tier=quick -f base=<commit that production runs>
   ```

3. Wait for the run, then read it:

   ```bash
   gh run view <id> -R kiji-kinetics/pantry --json displayTitle,conclusion,headSha
   ```

   The run passed when `conclusion` is `success`, `headSha` is the release commit, and
   the title names the tier and the base that you chose. A run with an older base tests
   more, and it is also valid.

- A run with no base is `full`.
- The nightly run tests `dev` in full. If it failed, find the fault before the next
  release: a `quick` run does not test every journey.
- Run the long Kitchen journeys on a Mac before a Kitchen release (ENG-04).
- CI does not open the demo. The demo (`apps/portal/src/demo`) answers each Portal
  read in the tab, so a new field of a read needs a demo answer too. Before a release
  that changes a Portal read or the demo, start the Portal dev server and run
  `PANTRY_PORTAL_URL=<its address> pnpm frontend:journeys --demo`.

## The guard of the release source

Each production upload of each Worker goes through `uploadProductionWorker`
(`scripts/release-stamp.mjs`). It refuses the upload in two cases:

| Case                                                             | Do this                                              | Exception  |
| ---------------------------------------------------------------- | ---------------------------------------------------- | ---------- |
| A path differs from the commit, or a file is new and not ignored | Commit the work, or use a clean worktree             | `dirty`    |
| The commit is on no branch of `origin`                           | Push it. If another clone pushed it, run `git fetch` | `unpushed` |

- To upload in spite of a case, name its exception:
  `PANTRY_RELEASE_ALLOW=dirty pnpm portal:deploy` (a comma list for both). The
  stamp then records the exception, so production shows it. Use an exception
  only with the owner's word for that release.
- The guard also reads CI with
  `gh run list --commit <commit> --workflow pantry.yml`. If the commit has no
  run with the conclusion `success`, or `gh` fails, the guard prints a warning
  and the upload continues. The stamp then says `ci:none`, so production shows
  each release with no passed run. You judge the CI result: the tier and the
  base of the run, and a red job Lints, which does not hold a release (owner,
  2026-12-08).
- To read the guard with no upload, run `node scripts/release-stamp.mjs`. It
  prints the stamp, the CI line and each case, and its exit code is 1 when an
  upload is refused. A `--dry-run` prints the same and refuses nothing.
- A Cloudflare sign-in in its own `XDG_CONFIG_HOME` hides the `gh` sign-in. The
  guard then reads `gh` again without that variable. `GH_CONFIG_DIR` also works.
- Do not run `wrangler deploy` by hand: the version then has no stamp, and no
  guard reads its source.

## Guards before the upload

`scripts/run-worker.mjs` refuses a production upload of the Platform in three
cases:

- `apps/portal/dist/shop-gateway` lacks a shop gateway build (Plan 85). Run
  `bash services/shop-gateway/build.sh`, then `pnpm portal:build`.
- The record `apps/portal/dist/shop-gateway/source.json` is missing, or it
  names other gateway source than the checkout, or other builds. So no upload
  ships a gateway that is older than its source. Run
  `bash services/shop-gateway/build.sh`, then `pnpm portal:build`.
- `apps/portal/dist/bakery-physics` lacks a Kitchen physics bundle that a
  manifest names, or a file differs from its SHA-256 (Refactor 16, step 9B).
  The manifests are the pins in `packages/production-simulation`, the bundle
  folders in `apps/portal/public/bakery-physics`, `repo-binaries.json`, and
  the descriptor of each bundle. Run the fetch of step 3, then
  `pnpm portal:build`.

To run the physics check alone, with no upload:

```bash
node scripts/check-physics-dist.mjs apps/portal/dist
```

A deploy of the Platform alone (not the whole `run deploy`) needs the same
fetch, `bash services/shop-gateway/build.sh` and `pnpm portal:build` first.
