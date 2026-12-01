# Kiji Pantry documentation app

The docs are a VitePress application for the Kiji Pantry runtime, commerce
boundaries, governed agent work, and operator workflows. The repository's
authoritative design records remain under the top-level `docs/` directory;
this app turns the stable parts of that corpus into a navigable public-facing
guide.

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
