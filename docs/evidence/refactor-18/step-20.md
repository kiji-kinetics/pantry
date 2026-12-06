# Refactor 18 — Step 20 evidence

Date: 2026-12-06.
Branch: `refactor-18`, after step 18. The change is in the Kitchen server
(the surface effect and the surface tools), the machine store of
`@kiji-kinetics/std`, the machine census and the state-writer lint. No
contract, no D1 table and no Portal file changed.

## 1. The fault (F32)

- A surface effect changed its state at four `UPDATE` sites and one `INSERT`,
  each with its own literal state names. The quarantine tested the value
  `'pending'`, which no surface effect has.
- The 38 Kitchen surface tools repeated the same eleven fields each:
  `surface.ts` had 2,841 lines.

## 2. The change

- `bakery-surface-effect.machine.ts` is new. `bakery_surface_effect` has the
  states `dispatching`, `settled`, `indeterminate`, `reconciled` and
  `quarantined`, and the events `publish`, `settle`, `lose`, `reconcile` and
  `quarantine`. Each write of `state_kind` in `bakery-surface-effect.ts` takes
  its target from `machineTransition`, and the insert takes the initial state
  of the alarm pass. The `'pending'` test is gone.
- `actor_outbox` also holds the effects of other tools. A machine store can
  now name `rows`: the SQL condition that selects its rows. The census and
  `writeActorTransition` add it to their queries. The state-writer lint counts
  a writer only in a file that names the value that marks the rows
  (`'bakery_surface_effect.v1'`); the other writers of `actor_outbox` write
  other effects. The four queries of the effect module that selected the
  surface rows read the one condition of the machine.
- `defineSurfaceTool` makes the 38 surface tools from a name, a description,
  an input schema and a command. `surface.ts` has 2,073 lines.

## 3. Results

- The tool list: each field of the 38 tools, and the decode of an empty input
  for each tool, is equal before and after (a dump of `SURFACE_TOOL_LIST`).
- `tests/bakery-surface-effect.test.ts` and `tests/harness-tool-catalog.test.ts`:
  22 tests passed.
- E2E: `bakery-surface-quarantine`, `chat-kitchen-observation`,
  `chat-pastry-bench` and `portal-chat-finalization`: 16 tests passed. One test
  needs a real OpenRouter key and skips by design.
- The machine lints: 17 machines pass, and the state writers of all 17 are
  their owners.
- The browser chat journeys run the page side only: `chat-production-browser`
  passed on the branch after the merge.
