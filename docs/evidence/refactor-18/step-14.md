# Refactor 18 — Step 14 evidence

Date: 2026-12-06.
Branch: `refactor-18`, after step 6 (`cff3a1055`), from `dev` at
`27c797261`. The change moves imports only. No function body, no recipe, no
schedule and no physics result changed.

## 1. The fault (F34)

`packages/production-simulation/src/recipes/bakery/schedule.ts` was the
planner and a barrel. It re-exported the layout, the queries, the types, the
kitchen zones, the Plan 61A substeps, the vitrine demand, the vitrine stock
and the shift report. 59 source files imported it, and most of them used no
planner function.

## 2. The split

- A codemod pointed each import at the module that defines the name:
  `schedule-layout`, `schedule-queries`, `schedule-types`, `kitchen-zones`,
  `vitrine-types`, `vitrine-demand`, `vitrine-stock`, `shift-report` and
  `plan-61a-substeps`. A package import keeps the package form
  (`@kiji-kinetics/production-simulation/recipes/bakery/<module>`), which the
  `./recipes/*` export of the package resolves. A relative import keeps its
  form.
- `schedule.ts` has no re-export now. It exports the planner only:
  `resolveFinancierRun`, `resolveSavedOvenFinancierRun`,
  `resolveAuthoredFinancierRun`, `resolveProductionRun`, `simulate`,
  `simulateProduction` and `simulateSteps`.
- `continuationPrefix` is a rule of one workcell's start, not a planner
  function. It moved to `production-workcells.ts`.
- The `schedule-layout` journey read `stations` through a namespace import of
  the barrel. It imports `stations` from `schedule-layout.ts` now.

| Importers of `schedule.ts`           | Before | After |
| ------------------------------------ | ------ | ----- |
| Source files (`areas`, `packages`)   | 59     | 5     |
| Journey scripts that run the planner | 16     | 16    |

The 5 source files run the planner: the browser production run, the
scheduled rehearsal and the reducer of the Simulator page
(`simulateProduction`), and `financier.ts` and `floor-run.ts` in the package.

## 3. Checks

- `tsrs --noEmit` passes for `apps/portal`, `packages/production-simulation`
  (both projects) and `packages/control-api`.
- `pnpm lint:source`, `git diff --check` and the 6 Portal node tests pass.
- 17 journeys passed in 11.1 min on a new dev server: the 8 financier
  journeys (`financier`, `floor-run`, `schedule-layout`, `native-financier`,
  `oven-financier` and the three browser forms), and 9 journeys of the
  Simulator page that import the moved modules (the session activity, the
  agent scheduled simulation, the presets, the robot selection, the tray
  layout drag, the recording rehearsal, the authored continuation, the UR5e
  rack and the ingredient concurrency).

## 4. Not done

- The journey scripts keep their planner imports, because they run the
  planner.
