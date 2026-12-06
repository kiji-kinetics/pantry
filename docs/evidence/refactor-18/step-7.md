# Refactor 18 — Step 7 evidence

Date: 2026-12-05.
Branch: `refactor-18`, from `dev` at `10edf95b6`.
Runtime bundle (unchanged): `902a0c6ac8c09f91b51080fe96f6aaff594db6daa7e44dcbbdaa456875d74ced`.
The change is in the Portal and in the surface contract. No engine file changed.

All runs were on one Mac. No time in this file is a reference measurement.

## 1. One run session (F19)

`run-session.ts` is a new module beside `oven-workspace.tsx`:

- `RunSession` has the variants review, opening, running, commanding,
  settled, saving and failed. The four variants with a run hold the worker.
- One function, `stepRunSession`, takes the session and an event and returns
  the next session or a refusal. The events are open, opened, drove, begin,
  end, fail and restart.
- A control or a save starts with `begin`. It names what it needs (a running,
  a settled or a paused run) and what the page shows (the live run, its
  history or a replay of saved inputs). The function refuses it when the page
  saves, applies another change or runs a replay, when a command meets the
  history view, or when the run is in another state.
- `RunSessionHost` keeps the session. It opens the worker, and it ends the
  worker when the session leaves it: a fault, a restart or the close of the
  page. It keeps the last save of the worker and uploads the physics summaries
  of a completed run.
- A fault names its worker. A fault of an old worker does not end the
  session of a new one.

The page sends an event for each change of the session. It no longer writes
the session or ends a worker itself. The three copies of the command reply
check are one function, `readCommand`.

## 2. A refusal for the person and for the agent (F19)

Before this step, `confirm` cleared the proposal and then called the control.
A control that the page could not apply returned with no message. During a
save, the person saw "The proposal expired or its execution changed. Prepare a
new proposal." The agent saw nothing in each case.

Now the control of the page returns at once: refused, or started. A refusal
keeps the proposal. The person sees the refusal in the language of the page.
The surface gives it to the agent in the new field `controlRefusal`: the
digest of the proposal and an English message. The proposal goes away when
the control starts. When the engine then refuses the control, the agent also
gets that refusal.

The parser of the surface contract also takes a capture without the new
field, as an older page sends it.

## 3. Expiry is a transition (F22)

`Proposal` has the states none, preparing, pending and closed. One function
moves it. At its deadline a pending proposal goes to none, and the agent reads
"The proposal expired before a person confirmed it." Before this step an
expired proposal stayed until a person discarded it, and each new proposal was
refused.

A proposal for an earlier control revision also goes away at the next
confirm, because it can never apply. A preparation that the deadline or the
page ended no longer blocks the next proposal.

## 4. A fault record changes on an engine reply (F23)

The engine has no fault command. The page now records a fault, and the restore
of a fault, only after the reply to an engine `state` request, at the time of
that reply. A restore through the chat also checks that the engine is still at
the paused boundary of the proposal. A restore with no fault is refused; before
this step it made a fault record and marked it restored.

## 5. Journey

`verify-persistent-chat-browser.js` has three new checks. The page holds the
engine's save request until the confirm is done, as a slow save would. The
step 5A column comes from the same journey with the step 5A code of the five
changed source files and without `run-session.ts`, on a new dev server.

| Check                                  | Step 7                                                                    | Step 5A                                                                  |
| -------------------------------------- | ------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| A proposal with a 12 s deadline        | Goes away; the agent reads that it expired                                | Still on the page after 30 s: the case fails                             |
| Confirm while the page saves           | Refused; the proposal stays; the agent reads "The page is saving the run" | "The proposal expired or its execution changed"; the agent reads nothing |
| Confirm by a person without the right  | Refused; the proposal stays; the agent reads the refusal                  | Not reached                                                              |
| Confirm after the save and in the chat | Applied; the refusal is empty                                             | Not reached                                                              |

## 6. Checks

- `tsrs --noEmit` passes for `apps/portal`, `packages/bakery-model` and
  `workers/platform`.
- `pnpm lint:source`, the journey index check and `git diff --check` pass.
- The engine bundles did not change.

## 7. Journeys

All runs used the final step 7 code, on a new dev server. Each journey passed.

| Set                                    | Journeys | Result |     Time |
| -------------------------------------- | -------: | ------ | -------: |
| `persistent-chat-browser`              |        1 | passed |   48.5 s |
| Browser journeys that use the run page |       23 | passed | 28.4 min |

- The 23 journeys open a production run, save it, confirm a chat control or
  inject an appliance fault. The runner also ran the 3 journeys that they need
  first (`oven-financier`, `black-sesame`, `ginger-milk-tea`). The index
  records their times.
- `morning-shift-browser` injects a fault and restores it through the chat:
  the record now changes on the engine reply. It passed in 128.1 s.
- The first run of the set found a fault of this step: the shared save of the
  saved runs panel set the session to "saving", the panel lost its source, and
  it dropped its review (`oven-workspace-browser`). The source now stays during
  a save of the same view. The set then ran again from the start.
- `shared-artifacts-browser` first stopped because the worktree had no built
  contracts package for its fixture server. After the build it passed.
- No assertion of an earlier journey changed.

## 8. Not checked

- The morning shift journey confirms a chat restore, but no journey restores a
  fault through the chat while the page saves.
- No journey confirms a proposal after its control revision changed.
- Not run: the other browser journeys, the Wasm, native and engine journeys,
  and the Platform E2E suite. The change touches no engine file. The Platform
  reads the new field only through the parser of the contract.
