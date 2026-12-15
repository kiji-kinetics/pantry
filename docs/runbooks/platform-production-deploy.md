# Platform production deploy

This runbook gives the steps of a production deploy of the Platform Worker and
the Portal. `AGENTS.md` (Deployment) gives the order of the six Workers.

## Production deploy

1. Use a clean worktree at the release commit. Do not deploy from a checkout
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

1. Read the commit that production runs. It is the base of the run.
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
