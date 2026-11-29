# Refactor 16 — Step 9B Evidence (All Engine Bundles in Private R2 Bucket, D1 Option d)

Date: 2026-11-29
Branch: `refactor-16-step-9b-r2-bundles` (from `origin/dev` at `447bb580`)
Bucket: `pantry-repo-binaries-apac` (`repo-binaries.json`)

## 1. Decision and Scope

The owner accepted **D1 option (d)** on 2026-11-29: move all remaining Kitchen physics
runtime bundles (`apps/portal/public/bakery-physics/bundles/*`) and execution bundles
(`apps/portal/public/bakery-physics/executions/*`) into the private R2 bucket through
`repo-binaries.json`, with no public address and no new CI secret (CI already fetches
`repo-binaries.json` with a read-only R2 key).

Git tracks zero files in `bundles/` and `executions/`, keeping only the three static
3D `.glb` visuals under `apps/portal/public/bakery-physics/visuals/`.

## 2. R2 Upload and Git Untracking

Upload command:

```bash
node scripts/repo-binaries.mjs upload --jobs 8 \
  apps/portal/public/bakery-physics/bundles/* \
  apps/portal/public/bakery-physics/executions/*
```

Result:

- **Uploaded:** `67` unique files out of `140` files (`141,459,368` bytes / `134.9 MiB`) across `22` newly tracked folders (`8` runtime bundles + `14` execution bundles). The remaining `73` files matched hashes already present in `pantry-repo-binaries-apac`.
- **Total in `repo-binaries.json`:** `10` runtime bundle folders and `16` execution bundle folders (`3,651` manifest files total, `0` missing or changed).
- **Untracked from git:** `git rm -r --cached apps/portal/public/bakery-physics/bundles apps/portal/public/bakery-physics/executions` (`140` files removed from git index; `.gitignore` updated by `scripts/repo-binaries.mjs`).
- **`git ls-files apps/portal/public/bakery-physics/`:** returns only the `3` visual `.glb` files (`0` bundle files, `0` execution files).

## 3. Code, Lint, and Script Updates

1. **`scripts/check-physics-bundle.mjs` (`pnpm lint:physics-bundle`):**
   - Replaced the old option (b) rule ("keep fixture bundles in git") with the option (d) invariant: refuses any tracked file in `bundles/` or `executions/`, refuses any bundle directory on disk missing from `repo-binaries.json`, and checks that every execution and runtime bundle named by `workers/platform/tests/fixtures/*.json` is present in `repo-binaries.json`.
   - Fails with a clear fetch instruction if `apps/portal/public/bakery-physics/executions` is missing before `node scripts/repo-binaries.mjs fetch`.
2. **`scripts/bakery-robots/build-browser.mjs` and `scripts/production-simulation/build-execution-bundle.mjs`:**
   - Added `--upload` alongside `--install-portal` to run `node scripts/repo-binaries.mjs upload` automatically, and printed the exact upload command when `--install-portal` runs without `--upload`.
3. **CI, runbook, and specs:**
   - Updated `.github/workflows/pantry.yml`, `docs/runbooks/platform-production-deploy.md`, `docs/specs/areas/kitchen/02-physics-and-equipment-models.md`, and `docs/refactor-16.md`.

## 4. Clean Fetch, Portal Build Guard, and Resume Proof

1. **Delete and re-fetch purely from `repo-binaries.json`:**
   - Deleted `apps/portal/public/bakery-physics/bundles` and `executions`, then ran `node scripts/repo-binaries.mjs fetch apps/portal/public/bakery-physics` and `node scripts/repo-binaries.mjs check` (`3,651 files, 0 missing or changed`).
2. **Portal build and production deploy guard (`scripts/check-physics-dist.mjs`):**
   - `pnpm portal:build` followed by `node scripts/check-physics-dist.mjs apps/portal/dist`:
     `ok      10 runtime bundles, 16 execution bundles and 173 files match their hashes`
   - Negative check: copying `apps/portal/dist` and deleting `bakery-physics/bundles` caused `scripts/check-physics-dist.mjs` to exit non-zero and refuse the build.
3. **Saved-run resume and headless schedule journeys on the fetched build:**
   - `node scripts/production-simulation/run-journeys.mjs --id file-execution,recorded-schedule-execution`:
     - `retained-case`: passed in `0.2 s`
     - `file-execution`: passed in `230 s` (`Saved runs continue across releases`)
     - `recorded-schedule-execution`: passed in `3 s` (`5,759.5 s` exact parity)
4. **Static gates:**
   - `pnpm lint:static` (all 28 checks including `lint:physics-bundle`, `lint:lint-paths`, `lint:doc-links`, `lint:appliance-registry`), `pnpm check:packages`, `pnpm --filter @purin-labs/platform check:types`, `pnpm --filter @purin-labs/platform check:test-types`, and `node scripts/repo-binaries.mjs check`.
