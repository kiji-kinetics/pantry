# ENG-04 — Testing

This spec describes how Kiji Pantry proves that its product works. A journey is an
E2E test: it enters the product from outside and asserts an outcome that an operator or
a customer sees. Journeys are the main proof, and new work does not add unit tests.
Platform journeys run in workerd (the Cloudflare Workers runtime). Commerce journeys run
against a disposable backend. Kitchen physics and browser journeys have one index, and a
small set of journeys uses real services. Some unit suites stay. CI runs most of these
suites on a pull request to `main`.

## What it does

### The test policy

- Do not write unit tests. Use E2E tests to verify complex features.
- Choose a medium to hard scenario for an E2E test.
- At the end of an E2E test, produce a verifiable and repeatable artifact.
- Do not add a regression test for a bug fix, unless the fix shows a real gap in the
  behavior tests.
- A test is executable evidence of current behavior. It is not the source of product
  intent. If a test conflicts with a spec, a domain type or a requested change, change
  or delete the test. Also delete each fixture that only that test uses.
- A passing old test shows that a behavior existed. It does not show that the behavior
  is still intended.

### Which tests stay

| Kind of test                                                         | Decision                                                  |
| -------------------------------------------------------------------- | --------------------------------------------------------- |
| Tautological: a mock or a fixture produces the asserted result       | Delete                                                    |
| Change detector: asserts internal step order or a private state name | Delete                                                    |
| Its outcome is in a journey                                          | Delete, and name the journey in the commit                |
| Fails only because setup drifted, and its outcome no longer matters  | Delete. Do not repair the fixture                         |
| The only check of an authorization, money or data outcome            | Keep. Move the check into a journey if the journey exists |
| A fault journey with one case for each internal time window          | Keep one case for each distinct outcome                   |

- A fake outside service only records or answers calls. Product code must produce the
  asserted outcome, so that the test fails when that code is wrong.
- Assert what an operator or a customer sees: one Slack message, no repeated inference,
  no lost draft, a refused request.
- Read internal rows only for a safety property, such as the absence of an attempt, a
  receipt, a grant or a credential generation.
- Use a `*.type-fixtures.ts` file for a state that the type system must reject. Use a
  runtime test for the parse of untrusted input and for persistence.
- Delete a test in its own commit. The commit names the outcome and where it is still
  checked, or says that no check is left and why that is accepted.

A unit test file that stays checks an outcome or a guard for which a search found no
journey. Before you delete one, search the journeys for its error code and its route. A
refactor decides on the tests of the code that it changes, in the same change.

### The suites

| Suite                  | Where                                                      | Size                           | Runner                                        | Command                                                     |
| ---------------------- | ---------------------------------------------------------- | ------------------------------ | --------------------------------------------- | ----------------------------------------------------------- |
| Platform journeys      | `workers/platform/tests/e2e/`                              | 413 files                      | Vitest with the Cloudflare plugin, in workerd | `pnpm --filter @kiji-kinetics/platform test:e2e`            |
| Platform unit          | `workers/platform/tests/`                                  | 243 files                      | Vitest in Node                                | `pnpm --filter @kiji-kinetics/platform test`                |
| Platform type fixtures | `workers/platform/tests/`                                  | 83 files                       | The type check                                | `pnpm --filter @kiji-kinetics/platform check:test-types`    |
| Commerce               | `services/commerce/tests/`                                 | 96 files, 79 named `*-journey` | Vitest in Node                                | `pnpm commerce:test`                                        |
| Payment frame          | `services/commerce/tests/browser/`                         | 6 files                        | Vitest with Playwright                        | `pnpm --filter @kiji-kinetics/commerce-worker test:browser` |
| Kitchen journeys       | `scripts/production-simulation/`, `scripts/bakery-robots/` | 126 rows, 118 files            | `run-journeys.mjs`                            | See "The Kitchen journey index"                             |
| Portal                 | `areas/kitchen/ui/features/workflow-simulator/`            | 5 files                        | `node --test`                                 | `pnpm --filter @kiji-kinetics/portal test`                  |
| Storefront             | `apps/storefront/`                                         | 1 file                         | Vitest                                        | `pnpm --filter @kiji-kinetics/storefront test`              |
| Shared packages        | 7 packages in `packages/`                                  | 12 files                       | Vitest                                        | `pnpm test:units`                                           |
| Worker environment     | `scripts/worker-environment.test.mjs`                      | 1 file                         | `node --test`                                 | `pnpm test:units`                                           |
| Rust                   | 6 crates of the Cargo workspace                            | —                              | Cargo                                         | `cargo test --workspace`                                    |

The payment frame journeys run in Chromium and in WebKit. They build the frame, the SDK
and the storefront first. The engine and the Worker's code are real. KOMOJU Fields,
Square's fields and the providers only record and answer, and a request to any
other address fails the journey. Playwright is no dependency of the workspace:
`tests/browser/playwright.ts` says how to install it, and CI does not run these journeys.
Run them after a change of `packages/checkout`, the payment stages of the engine or the
storefront's payment step.

`pnpm test:units` runs the shared package, Portal, storefront and Platform unit suites.
If one of these suites fails, the others still run, but the Worker environment test does
not run. `pnpm test:units` does not run the commerce suite. In a new worktree, it needs
the R2 files, `pnpm async-control:build` and
`pnpm --filter @kiji-kinetics/platform contracts:media`.

The Portal `test` script runs each `*.test.mjs` file of the Portal: under
`apps/portal/src/`, `foundation/ui/` and the `ui/` folder of each area and surface. A
new Portal test file runs with no change to the script. `crates/bakery-native` is outside
the Cargo workspace, so `cargo test --workspace` does not run it.

### Run the checks

Run the narrowest relevant check first:

```bash
pnpm --filter @kiji-kinetics/platform check:types
pnpm --filter @kiji-kinetics/platform check:test-types
pnpm --filter @kiji-kinetics/platform test
pnpm check:packages
pnpm test:units
pnpm portal:build
cargo test --workspace
git diff --check
```

To run one journey, add its path after `test:e2e`, for example
`tests/e2e/idle-tenant-cost.test.ts`.

| Change                                                                             | Required check                                                                                                                                          |
| ---------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Onboarding or lifecycle                                                            | `pnpm --filter @kiji-kinetics/platform test:onboarding-closure` (9 files)                                                                               |
| The payment frame, the checkout SDK or the storefront's payment step               | `pnpm --filter @kiji-kinetics/commerce-worker test:browser`, and `pnpm check:packages`                                                                  |
| Commerce lifecycle                                                                 | `pnpm --filter @kiji-kinetics/commerce-worker test`, and the journeys `commerce-feed-catch-up`, `inventory-operations` and `chat-agent-order-lifecycle` |
| D1 baseline                                                                        | A patch script, and `pnpm lint:d1-patch`                                                                                                                |
| Cron, alarm, poll or Durable Object constructor                                    | `tests/e2e/idle-tenant-cost.test.ts`                                                                                                                    |
| New information-flow source or output                                              | `pnpm lint:ifc-boundaries` and an allowed/denied journey                                                                                                |
| New Portal or Slack ability                                                        | A chat journey: the agent does the action, and a person without the right stays refused                                                                 |
| Slack ingress, model routes or Slack delivery                                      | `pnpm --filter @kiji-kinetics/platform slack:live-reply`, before the release                                                                            |
| Shared domain types, parsers, schemas, migrations, control routes or configuration | The full Platform unit suite and `check:types`                                                                                                          |

### The Platform E2E runtime

`workers/platform/vitest.e2e.config.ts` runs the journeys in workerd with no remote
binding. One file runs at a time, and a failed test does not retry.

| Part                             | How the suite provides it                                                                                                                                    |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Platform Worker                  | `tests/e2e/wrangler.jsonc`                                                                                                                                   |
| Code Mode sandbox Worker         | Built with Wrangler, as a deployment builds it                                                                                                               |
| Model exit Worker                | Built with Wrangler. Its requests go to the `ModelExitNetwork` entrypoint                                                                                    |
| Commerce engine                  | The built fixture Worker: the production Worker with a deterministic payment gateway and named seed scenarios                                                |
| ChatGPT exit and 1Password store | The `ChatGptExitNetwork` and `OnePasswordNetwork` entrypoints of the runner Worker                                                                           |
| Shop gateway                     | `SHOP_GATEWAY_ADAPTERS`: the real `shop-gateway answer` with a simulated printer, and the real `shop-gateway relay` with the controller simulator for cobots |
| Outside providers                | The `network` of `tests/e2e/network.ts` (`@msw/cloudflare`). An unhandled socket frame is an error                                                           |
| Artifacts                        | `JOURNEY_ARTIFACTS` writes one JSON file under `output/`                                                                                                     |

Each file starts a new workerd, and Vitest sends it every module of the Worker.
`tests/module-pack.ts` keeps the modules that the first file received. The setup file
`tests/e2e/module-pack-client.ts` reads them with one request, so a later file starts in
about 2 seconds and not in 10. Each file still evaluates every module itself.

Vitest gives one promise to all callers that load the same lazy file at the same time.
In workerd, that promise continues each caller in the Durable Object that asked first, and
the other callers stop. The setup file `tests/e2e/own-context-imports.ts` lets each caller
wait in its own Durable Object. The production bundle makes a new promise for each call,
so it does not need this.

**Traces of a journey.** `node scripts/traces/run-journeys.mjs <journey>` runs a journey
with the traces on, and `node scripts/traces/report.mjs` shows the time of each component
([ENG-05](05-traces.md)). `tests/trace-tails.ts` adds the tail Workers only when
`PANTRY_E2E_OTLP_ENDPOINT` is set, so an ordinary run is not changed.

Before each test, `tests/e2e/setup.ts` loads the resident Actors and resets the runtime.
It then applies the D1 baselines and creates the data root and the two Vault roots.

Tests reach the commerce engine only as a built Worker and over HTTP. To seed it, add a
scenario in `services/commerce/tests/fixture-worker/scenarios.ts`.
`pnpm lint:runtime-boundary` refuses a new import of commerce source.

### The D1 databases in E2E

Production keeps global records and each Organisation's records in separate D1
databases, and the E2E suite does the same.

| Binding                | Local database    | Holds                                                                              |
| ---------------------- | ----------------- | ---------------------------------------------------------------------------------- |
| `DB`                   | `pantry-e2e`      | Global records only (`migrations-global`)                                          |
| `ORGANISATION_DB_WNAM` | `pantry-e2e-wnam` | Organisation records of `regional-wnam` and of every fixture cell (`e2e`, `e2e-*`) |
| `ORGANISATION_DB_APAC` | `pantry-e2e-apac` | Organisation records of `regional-apac`                                            |

The helpers are in `tests/e2e/organisation-database.ts`:

- `organisationDatabase(id)` gives the database that production placement selects.
- `fixtureDatabase()` gives the database of the fixture cell `e2e`.
- `onboardFixtureOrganisation(name)` creates an Organisation through production
  onboarding. Use it when the journey does not fix the id in advance.
- `publishGlobalOrganisation(id)` copies the Organisation and placement rows to `DB`.
  A fixture that writes an Organisation row itself calls it before it writes global
  rows that name the Organisation.

Most unit suites run on one database that `singleDatabaseSchema()`
(`workers/platform/scripts/single-database-schema.mjs`) builds from the two baselines.
That schema hides a statement sent to the wrong database, so two guards exist:

- `tests/split-topology.ts` builds one global and one regional database for a unit test.
  Use it for a path that reads or writes both.
- `tests/d1-split-statements.test.ts` reads the SQL of `src` without a run. It fails when
  one statement names tables of both databases. It also fails when a function names a
  global-only table on a database that nobody has traced to `env.DB`.

### Fixtures

- Seed data is input, not proof. Keep it minimal.
- Build seed data through the same authorities that production uses.
- Keep fixtures local. Do not add a shared "world" fixture with hidden lifecycle
  transitions.
- Shared helpers of the journeys are the `tests/e2e/*-support.ts` files.
- Do not add a fixture for each field that can invalidate readiness. Test a policy and
  its enforcement one time, not one time for each provider action or diagnostic field.
- If a test breaks because setup drifted, first ask if its outcome still matters. If it
  does not, delete the test.
- Before you change lifecycle, onboarding, provider or persistence behavior, read the
  current spec and the domain type. Then classify each failure as a current contract, an
  incidental detail or an obsolete behavior.

### Deterministic simulation

A deterministic simulation test (DST) runs the shipped code of one subsystem in a
simulated world. One seed decides everything in that world: the people, the order of the
messages, the time and the faults. The same seed always gives the same log. A run checks
rules after each step, and after the faults stop it checks that the work ends.

| Part            | Where                                                                                                                                                                                  |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Shared harness  | `packages/std/src/simulation/` (`@kiji-kinetics/std/simulation`). It imports no product code. "Write a new simulation" lists its parts                                                 |
| Platform parts  | `workers/platform/tests/simulation/support.ts` (the schema, a Worker that writes D1, the fault rates) and `organisation.ts` (an Organisation with its users, connections and accounts) |
| Orders          | `services/commerce/tests/simulation/`: checkouts, KOMOJU payments, webhooks, orders, refunds and stock of one café                                                                     |
| Payouts         | `workers/platform/tests/simulation/payouts/`: supplier payouts, bank accounts, certifications and bank reports of two Organisations that use the same ids                              |
| Budgets         | `workers/platform/tests/simulation/budgets/`: the AI budgets of Code Mode at the Platform and at each Organisation, of each Session and of the evaluations                             |
| Access          | `workers/platform/tests/simulation/access/`: members, grants, capability modes, policy snapshots, sign-ins and turns of two Organisations with the same people                         |
| Rules           | `INVARIANTS` in `invariants.ts` of the orders, in `ledger.ts` of the payouts and of the access rights, and in `judge.ts` of the budgets                                                |
| Regression list | `regressions.json` of each target. Each run plays it first                                                                                                                             |
| Static check    | `pnpm lint:simulated-core`                                                                                                                                                             |

A target is a folder with its people, its outside services, its model of the correct
result and a `run.ts`. The harness gives it the same three tests (`simulationSuite`): each
stored seed, one log for one seed in each process, and a number of new seeds. The suite
also names the states that the seeds must reach, so that a target cannot pass because
nothing happens.

#### Write a new simulation

A test in each package that depends on `@kiji-kinetics/std` can import these parts, all or
one of them. No target imports another target.

| Part                                              | Use                                                                                                             |
| ------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `simulationTarget`                                | The run loop: it opens the world, starts the people, stops the faults, waits for the end and returns the result |
| `Simulation`, `SeededRandom`                      | The clock, the order of the messages, the faults and the random data of one seed                                |
| `SimulatedDurableObject`                          | A Durable Object with its SQL, its alarm and its loss of memory                                                 |
| `SimulatedWorker`                                 | A Worker that writes D1, one statement at a time. `bind` gives the database its product type                    |
| `send`, `ask`, `pause`, `oneOrTwo`                | What a person does: one request, a request with retries, a wait, the same request two times                     |
| `invariantsOf`, `SnapshotHistory`                 | The rules with their names, and the tables after each write                                                     |
| `isInjectedFault`, `isLostCall`                   | They tell a fault of the simulation from an error of the product                                                |
| `@kiji-kinetics/std/simulation/suite`, `/command` | The three tests of a target, and its command line                                                               |

In a run, `simulationTarget` replaces the console, `Date.now`, `crypto.randomUUID` and
`crypto.subtle.digest`. It does not replace `new Date()`, so the product takes the time
from a parameter or from `Date.now`.

1. Write the world, the people and the rules in a folder of their own.
2. Write a `run.ts` that returns `simulationTarget({ command, startAtMs, faults, open })`.
   `open` returns the two times, and the functions `start`, `afterStep`, `converged`,
   `report`, `outcomes` and `close`.
3. Give it to `simulationSuite` in a test file. A Platform target needs no script: the
   command `pnpm platform:simulate <folder>` finds its `run.ts`.
4. Put a part that two targets need in the harness if it knows no product, and in
   `support.ts` or `organisation.ts` if it knows the Platform.

The D1 stand-in (`workers/platform/tests/sqlite-d1.ts`) knows the Platform schema. So a
simulation that writes D1 belongs to the Platform tests.

#### The orders target

- The target runs through its real entry: the Worker's `fetch`, the KOMOJU webhook route
  and `CommerceMerchantDO` with its alarm. Its SQL runs on real SQLite. There is no second
  model of the engine. Only the provider and the receiver of the webhooks are fakes.
- The faults are a lost request, a lost answer, a long delay (which also changes the
  order), a second delivery, and a stop of the object at three moments: before its writes
  are durable, after them and before its answers leave, and after its answers leave. In
  some seeds KOMOJU loses every answer for more than a day, which is longer than it
  remembers a request, or does not find a payment that the shop wants to cancel. In some
  seeds the shop itself stops for more than a day while it asks KOMOJU for a refund. The
  log shows each fault with its tick.
- A run fails on each warning, each thrown error and each refusal at the server side of the
  network, also when the answer is lost or the message is a second copy. Two tables name
  the exceptions. `expected-errors.ts` names each error that a fault explains, and the
  fault must be there in that run. `refusals.ts` names each refusal and the state that
  makes it valid; it reads that state from the database and from KOMOJU.
- The code of a target takes the clock, new ids, random data and the network as
  parameters. The commerce engine takes them from `SystemSources`. `pnpm lint:simulated-core` counts each direct
  read of the clock, of random data, of a timer or of the network, and refuses a new one.
- `pnpm commerce:test` runs the regression list and 30 seeds, so CI runs them with a
  change of the engine. This file takes about 40 seconds on an Apple M-series Mac. Run
  more seeds by hand: one seed takes about one second, and one with a long outage takes
  20 to 40.

#### The Platform targets

The Platform suite (`tests/<target>.simulation.test.ts`) runs each target in less than one
minute. A target of the Platform calls the domain functions of an area or of the
foundation, below the routes. People wake at the same moments, and many requests go out
two times at the same moment. A call that writes D1 runs in its own Worker. Each D1
statement, or each batch, is one step, so two calls can meet between any two statements.

- More faults are possible here: a statement that did not run, a statement that ran and
  gave no answer, and a stop of the Worker before or after a statement, or after a call to
  an outside service.
- The model keeps a snapshot of the tables after each write. A refusal is valid only if its
  reason was true at some moment of the call. An accepted command is a fault if a reason
  to refuse it was true for the whole call.
- **Payouts.** The bank of the simulation rejects, returns and reverses transfers. It loses
  answers, reports late and in the wrong order, and in some seeds contradicts itself. Other
  people send false reports. An operator edits rows by hand, and the schema must refuse
  each edit that breaks a rule of the money. The rules are that the payable adds up, that
  the bank gets one request for one approved plan, that a contradiction stops the money,
  and that each payout ends with the answer of the bank.
- **Budgets.** Four ledgers run as Durable Objects with their alarms. For each request the
  model says before the act which refusals are valid and which rows change. After the act
  it compares each row, the answer and the reason. Some seeds spend money for two weeks
  around the end of a month, so that the limits of a minute, a day and a month are all
  reached. The actors also repeat a request with one changed field, send a wrong field,
  and read a row that was damaged. The paid plan is a stand-in that can refuse a request.
- **Access.** Administrators change modes and grants, apply the defaults, open Slack
  channels, change roles and remove members, also at the same moment. An operator stops an
  account, a workflow or an Organisation, or moves it to another placement. Some
  Organisations start without a policy. The copy of the policy in KV is late or damaged.
  People ask questions in a Slack message, in a channel, in the Portal and through a
  workflow, and each turn uses its rights later. Some requests carry a changed authority or
  a changed partition. The rules are that nobody acts with a right, a role or a policy that
  was not valid at some moment of the call, that a holder is not refused, that no older
  policy undoes an answered change, and that a source label names the holders of its grants.

```bash
pnpm platform:simulate payouts --seed 12
pnpm platform:simulate budgets --seed 12
pnpm platform:simulate access --seed 12
pnpm commerce:simulate --from 1000 --seeds 500
pnpm commerce:simulate --seed 1234
pnpm commerce:simulate --seed 1234 --keep buyer_8,buyer_8:drop_reply:3
```

A failure prints the seed, the shortest log that it found and the command that runs it
again. `--keep` runs only these people and faults, by their name in the log.

#### When a seed fails

1. Decide if the product, the rule or the simulated world is wrong. The spec decides.
2. Do not weaken a rule to make a run pass.
3. If the product was wrong, add the seed and its `keep` list to `regressions.json`. A
   change of the actors or of the harness gives each seed another run. So confirm that
   each entry still fails without its fix, or find a new seed.

**Prove a target.** Before a target replaces a test file, break the product code in each
place that the file guards, one place at a time. The target must fail for each break.
Delete the file only then. Two guards for the same rule can hide each other. Then break
both.

Add or extend a simulation when a change is about money, orders, stock or a machine, and
its result depends on the order of messages, a retry, a second delivery or time. Extend
the actors when a target gets a new command or a new provider event. Do not add a
simulation for a page, a read or a rule with one outcome: write a journey.

A simulation and a journey prove different things:

- A journey shows one named scenario with the exact answer that a person sees. The
  simulation searches many orders of events for a broken rule. A change of behavior still
  needs its journey.
- The simulation works on messages. It does not run workerd, D1, queues, real KOMOJU,
  Square, HTTP parsing on a socket, or two versions of the code at the same time. Journeys
  and tests on the real service cover these.
- One actor reads the merchant's event feed, as the Platform does every five minutes. A
  stop of the object after a commit can leave due work with no alarm. The next request
  arms it again, so without this reader some seeds fail.
- Its Durable Object is a stand-in: it gives the input and output gates, the alarm and the
  loss of memory as Cloudflare documents them.
- The key and the salt of one sealed record stay random. They change sealed bytes, and no
  id and no order.
- The static check does not see a SQL read with no `ORDER BY`. One test runs a seed in
  three processes and compares the logs, so it finds a difference that reaches the log.
- The rule on states checks that a machine has a path from the last state that the run saw
  to the new state. It does not see each single move, because one step can hold several.

### Fault journeys

A fault journey injects an eviction, a relocation, a delayed admission or a revoked
access. It keeps one case for each distinct outcome. Three fault points are in product
code. Each one acts only when the Worker has a `PANTRY_FAULT_INJECTION_TOKEN` of at least
32 characters, the rule of the routes (`faultInjectionEnabled`):

| Fault                              | Storage key                                 | Route                                                    | Test that arms it                                     |
| ---------------------------------- | ------------------------------------------- | -------------------------------------------------------- | ----------------------------------------------------- |
| Onboarding activation stops        | `acceptance:onboarding-activation-fault:v1` | `/v1/organisations/:id/onboarding/activation-acceptance` | `onboarding-activation.test.ts`, in storage           |
| The Café commerce queue step fails | `acceptance:cafe-commerce-fault:v1`         | `/v1/acceptance/organisations/:id/cafe-commerce-fault`   | `e2e/commerce-webhook-catch-up.test.ts`, by the route |
| A steer answer is lost             | `fault:steer_answer_lost`                   | None                                                     | `e2e/slack-steer-park-loss.test.ts`, in storage       |

The two routes accept `POST`, `GET` and `DELETE`. Any other method gets 405 from every
caller. An accepted method needs a localhost request or the bearer token, and an
Organisation in the `development` environment. If one of these is missing, the caller
gets 404. `e2e/commerce-webhook-catch-up.test.ts` calls both routes from a public host,
with no bearer, a wrong bearer and the bearer. `pnpm cloudflare:fault-injection-secret` sets the token on production, and
`pnpm cloudflare:fault-injection-secret:delete` removes it.

### Guard journeys

- **Idle tenant cost** (`tests/e2e/idle-tenant-cost.test.ts`). The journey sets up a shop
  with Commerce and Slack. It then runs every production cron trigger for one idle hour,
  and stops each Durable Object before each five minutes. A restarted object must write
  nothing. The shop must still read as in sync. An alarm of the idle hour must not arm
  itself again. The journey reads the triggers from the production Wrangler file, so it
  measures a new trigger with no test change. It throws on a trigger whose minute field
  is not `*` or a step, or whose other fields are not `*`.
  `e2e/write-meter.ts` counts the writes and names the D1 statements. It counts on the
  binding objects, which the Durable Objects share with the test, so a D1, queue, KV or
  R2 write that a Durable Object sends itself counts too. The journey writes
  `output/idle-tenant-cost.json`.
  `IDLE_HOUR_BUDGET` allows only 12 rows on `ORGANISATION` in the hour. To raise a line,
  write its reason and its cost for 30 days beside it.
- **First chat budget** (`tests/e2e/new-organisation-first-chat.test.ts`). A new
  Organisation's first chat turn has two tool calls and reports 71,114 tokens. It must
  answer under the budget that the Organisation gets at creation. Do not raise the budget
  in this journey.

### The Kitchen journey index

`scripts/production-simulation/journeys.json` lists each physics journey of
`scripts/production-simulation` and `scripts/bakery-robots`. `run-journeys.mjs` runs them
and gives each one a fresh output directory. It writes `journeys-summary.json` with the
result and the time of each journey.

| Field      | Values                                                                                              |
| ---------- | --------------------------------------------------------------------------------------------------- |
| `tier`     | `fast` (59 rows, under 300 s), `slow` (2 rows, 300 s or more, or a large heap), `browser` (61 rows) |
| `backend`  | `native`, `wasm`, `both`, `browser`, `none`                                                         |
| `run.tool` | `node` (43), `tsx` (22), `python` (6), `browser` (51)                                               |
| `status`   | `passes`, `fails`, `not run`                                                                        |
| `lastRun`  | The seconds, the date and the commit of the last recorded run                                       |
| `failure`  | The reason, for a row that does not pass                                                            |

In the `browser` tier, 51 rows drive a Portal page. The other 10 rows use `tsx` to read
the output of a browser journey. The `status` field is a recorded result, and a run
changes it only with `--record`.

```bash
node scripts/production-simulation/run-journeys.mjs --set ci
node scripts/production-simulation/run-journeys.mjs --tier fast --output output/journeys/fast
node scripts/production-simulation/run-journeys.mjs --id two-cell,batch-cycles
node scripts/production-simulation/run-journeys.mjs --tier browser --base-url http://127.0.0.1:5194
node scripts/production-simulation/run-journeys.mjs --list --tier slow
```

- A journey that reads the output of another journey runs after it. If the first one
  fails, the second one is `skipped`, and the run exits with a failure.
- A later run in the same `--output` reuses the passed journeys that it reads. A chosen
  journey does not reuse its output. If its directory exists, it fails with the reason
  `the output directory exists`, unless its row has `sharesOutputOf`. To repeat a chosen
  journey, give a new `--output`.
- A browser journey uses `scripts/bakery-robots/browser-acceptance.mjs`. By default, it
  opens the Portal dev server at `--base-url`.
- A row with `run.portal: "built"` runs on the built Portal. A row with `run.server`
  starts its own fixture server. Three rows have a server, and one row uses the built
  Portal.
- Each row is in a numbered set (`ci-1` to `ci-11`, or `kitchen-long-1` to
  `kitchen-long-7`), or a row of a set reads its output.
- `pnpm lint:journey-index` refuses a journey file with no row, a row that no numbered set
  runs, and a row in a set that does not pass. It refuses a passing row with no recorded time, and a browser limit
  under four times the recorded time. It refuses a browser journey that lowers the harness's 120 s wait
  (`page.setDefaultTimeout`): on a CI runner one frame of a Kitchen scene takes 1 to 25 s. It refuses a row that does not pass and has no
  `failure.reason`, or has the reason `not measured yet`. It refuses a row that reads an
  unknown row or a row later in the index. It also refuses a workflow that calls the
  browser runner directly.

Other browser scripts are outside this index. They are in folders such as
`scripts/frontend-foundation`, `scripts/plan-40b`, `scripts/plan-53`, `scripts/plan-81` and
`scripts/mail-inbox`, and CI does not run them.

The sheet multiplayer journeys (Plan 111) are in `scripts/plan-111`. `node
scripts/plan-111/run-browser.mjs` starts a local Worker with its own D1 and the Portal
from source, signs three people in, and runs one journey with a browser context for each
person. `browser-costs.js` is the journey of Costs & margins: no pointer frame from a
person alone, the pointer of one person on the same cell of a window of another size,
the cell mark, a viewer with no cell, and a page of each release of the pointer anchor
in one room. The screenshots and `results.json` go to `output/playwright/plan-111`.
`browser-books.js` is the journey of the Books page (`--journey
scripts/plan-111/browser-books.js --entry /books-preview.html --artifacts
output/playwright/plan-111/books`): the ledger engine runs in the same local Worker,
behind its binding `LEDGER`. Two people see each other's pointer, cell and edit; a
day close of seven entries shows on the other page after one read of the month; and a
save of an entry that the other person changed first is refused with the name of that
person, while the typed row stays. `browser-recipes.js` is the journey of the Recipes page
(`--journey scripts/plan-111/browser-recipes.js --entry
"/kitchen-preview.html?page=recipes" --artifacts output/playwright/plan-111/recipes`):
the cell mark and the pointer on the same recipe, a save of the other person that shows
"… saved a new revision" with **Load it** while the typed quantity stays, and a click on
a chip that opens the recipe of that person, and a follow that opens the next recipe of
that person until Escape. The recipes of the preview live in each page, so the fixture
Worker sends the signal of the save (`/test/recipes/changed`). `browser-follow.js` (with
`--entry /books-preview.html`) is the follow on the Books page: the follower's page goes
to the month and the cell of the other person, and a scroll stops it. The Costs journey
ends with a follow to another sheet of the workbook.

### Journeys on real services

Fixture journeys do not prove that real Slack, model providers or payment providers
behave like the fakes. These journeys use the real service. The Slack reply journey
refuses to run when a value is missing. The `plan15-connector-delivery` case skips when
`PANTRY_CAFE_LIVE_SLACK` is not `1`. With the flag, it throws if one of its three Slack
values is missing or has the wrong prefix. Each other journey skips when its secret is
missing. If no human user token exists, do the Slack reply journey through Computer Use
in the Slack desktop app, as the owner: mention the app with a fresh code, then check
that exactly one app reply contains the code and that no second app message comes in
the next 30 seconds.

A journey that asks a real model is an eval, and each run costs money. Nothing starts
it by itself: CI has no model key. Run evals at most once a day, and only after a change
of the agent, its tools or its model. State the cost to the owner before the run. A run
stops when it spent `PANTRY_LIVE_BUDGET_USD` (1 when it is not set).

| Journey                                                                                                                                                                                                                                                                                            | Real service                                   | Needs                                                                                                           |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `workers/platform/scripts/slack-live-reply-journey.ts`                                                                                                                                                                                                                                             | The deployed Worker, Slack and the model route | `SLACK_LIVE_USER_TOKEN`, `SLACK_LIVE_CHANNEL`, `SLACK_APP_USER_ID`                                              |
| `e2e/goal-pi-live`, `e2e/chat-menu-board-permission-live`, `e2e/chat-page-questions-live` (99 questions), `e2e/chat-change-requests-live` (100 requests), `e2e/chat-weekend-goal-live` (20 days), `e2e/order-attention`, one case of `e2e/portal-chat-finalization`, two cases of `e2e/mail-inbox` | The model through OpenRouter                   | `PANTRY_PI_ACCEPTANCE_API_KEY`                                                                                  |
| `services/commerce/tests/square-journey.test.ts` (two cases)                                                                                                                                                                                                                                       | Square sandbox                                 | `COMMERCE_SQUARE_SANDBOX_TOKEN`, `COMMERCE_SQUARE_SANDBOX_APPLICATION_ID`                                       |
| One case of `tests/plan15-connector-delivery.test.ts`                                                                                                                                                                                                                                              | Slack                                          | `PANTRY_CAFE_LIVE_SLACK=1`, `SLACK_BOT_TOKEN` (`xoxb-`), `SLACK_TEAM_ID` (`T`), `PANTRY_SLACK_CHANNEL_ID` (`C`) |

### What CI runs

`.github/workflows/pantry.yml` runs on a pull request to `main`, on `merge_group`, each
night and by hand. A draft pull request runs a job only with the label `run-ci`. A push
to `dev` does not cancel the run in progress. Another pull request cancels its own older
run.

A release does not need every journey (owner's decision, 30 November 2026). Each run has
a tier, and `scripts/ci-scope.mjs` chooses what the tier tests:

| Tier       | Platform journeys                                   | Kitchen sets                                                                          | Use                                                                 |
| ---------- | --------------------------------------------------- | ------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| `quick`    | The smoke set and the journeys of each changed area | `ci-1` to `ci-11`, only for a change of the Kitchen physics                           | A development release                                               |
| `affected` | As `quick`, but a core change runs every journey    | `ci-1` to `ci-11` and `kitchen-long-1` to `kitchen-long-7`, only for a Kitchen change | A release with a large change of the foundation or the Worker       |
| `full`     | Every journey, in eight edge and three robot shards | `ci-1` to `ci-11` always. The long sets for a Kitchen change, or with no base commit  | The nightly run, a pull request to `main`, the merge queue, by hand |

- `quick` and `affected` compare the commit with a base commit: the commit that
  production runs. With no base that git can read, the run is `full`.
- A change of only documents runs the lints and no other job.
- `workers/platform/tests/e2e-journeys.json` is the journey index. It holds the smoke
  set, the groups and the seconds of each long journey. A group has the paths of an area
  and the journeys that enter that area. The smoke set runs in every tier: the idle tenant
  cost, the money and access guards, and one short journey of each area.
- A core change is a change that no list of the index names: the foundation, the Worker,
  a shared package or a root file. In `quick` it adds no journey to the smoke set. The
  nightly run tests it in full.
- A change of the lock file, of a D1 baseline, of the Worker profile or of the E2E
  runtime runs every journey in every tier. A changed journey file runs. A changed support
  file of `tests/e2e` runs each journey that loads it.
- The Portal and the other browser code select no journey, with one exception: the list
  `drawnPages` of the index. It names the sources of the pages that a journey draws in a
  browser (the menu board view, the page of the menu board screenshot, the player of a
  shop screen, and the browser of the journeys). A change under one of its paths runs
  the journeys of that list.
- The chosen journeys run in two lanes. The robot lane has the 8 journeys that start
  MuJoCo: the cobot controller simulator of Plan 24 or the native runner of Plan 107
  (the list `robots` of the index). Only its jobs install the MuJoCo SDK and build the
  controller. The edge lane has every other journey. `PANTRY_E2E_LANE=robots` or `edge`
  chooses the lane of a run (`tests/e2e-shards.ts`); with no value, a run has every
  journey.
- `node scripts/ci-scope.mjs --check` fails when a journey is in no group. So add a new
  journey file to a group, or give it a name that a group pattern matches. It also fails
  when a journey that loads the cobot or the simulation container adapters is not in the
  list `robots`, or when the list names another journey.
  `node scripts/ci-scope.mjs --explain <path>` shows what one path selects.
- The nightly run starts at 18:23 UTC and tests `dev`. It tests nothing when `dev` has no
  commit in the last 25 hours. GitHub reads the schedule only from the file on `main`.

Start a run by hand:

```bash
gh workflow run pantry.yml -R kiji-kinetics/pantry --ref dev -f tier=quick -f base=<commit that production runs>
gh workflow run pantry.yml -R kiji-kinetics/pantry --ref dev -f tier=affected -f base=<commit that production runs>
gh workflow run pantry.yml -R kiji-kinetics/pantry --ref dev -f tier=full
```

| Job                    | Steps, in order                                                                                                                                                                                                                                             |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `scope`                | `scripts/ci-scope.mjs` chooses the tier, the journeys, the number of shards and the Kitchen sets. If the job fails, every job runs everything, and the gate fails                                                                                           |
| `lint`                 | Fetch the R2 files. `pnpm lint:static`, the check of the journey index. On a pull request, the D1 patch check                                                                                                                                               |
| `types`                | `pnpm async-control:check`, `commerce-data:check`, `pnpm check:packages`, Platform `check:types` and `check:test-types`                                                                                                                                     |
| `units`                | Three parallel jobs. Build async-control and the media contracts. Two jobs run a half of the Platform unit suite each, and one runs `pnpm test:units:packages`                                                                                              |
| `edge-journeys`        | One parallel job for each shard of the edge lane. Build async-control, the media contracts and the shop gateway, and run the journeys of the shard. A failed shard does not stop the other shards                                                           |
| `robot-journeys`       | One parallel job for each shard of the robot lane. Install the MuJoCo SDK. Build async-control, the media contracts, the shop gateway, the controller simulator and the native runner, and run the journeys of the shard                                    |
| `kitchen-long-not-run` | One visible line when the long journeys do not run. It proves nothing about them                                                                                                                                                                            |
| `bakery-physics`       | One parallel job for each Kitchen set. Install the tools, and build `bakery-native`. Check the execution bundle, then build the Portal. Start the Portal dev server on port 5194 and run the set. Upload the reports. A failed upload does not fail the job |
| `gate`                 | The job `Release gate`. It passes only when each job that the tier chose passed. It prints the tier, the commit, the base and the number of journeys                                                                                                        |

The title of a run names its tier and its base, for example
`Pantry quick since 41eee9bf`. A release reads it with
`gh run view <id> --json displayTitle,conclusion,headSha`.
[The deploy runbook](../../runbooks/platform-production-deploy.md) gives the rule.

The jobs keep two caches: the program `wasm-pack`, and the cargo builds with the MuJoCo
SDK. A robot shard takes the controller simulator and the native runner from the cache
when their sources did not change. A branch reads the caches of its own runs and of `main`.

`tests/e2e-shards.ts` splits the journeys of a run. It gives each file to the shard with
the least work, and it reads the seconds of each long file from the journey index.
`scripts/ci-scope.mjs` gives a shard about 100 seconds of journeys, or the time of its
longest file if that is longer. A lane has at most eight edge shards or three robot
shards. `scripts/ci-e2e-shard.sh` runs one shard of either lane. Through
`scripts/ci-stall-guard.sh` it stops a shard that prints nothing for 240 seconds, and
the shard then runs one more time.

The five long browser journeys take about 57 minutes with no graphics card. They are
`oven-workspace-browser`, `two-cell-workspace-browser`, `chat-scheduled-browser`,
`oven-authoring-browser` and `persistent-chat-browser`. They are the sets
`kitchen-long-1` to `kitchen-long-4`, with the two checks that read the output of
`chat-scheduled-browser`. The sets `kitchen-long-5` to `kitchen-long-7` hold ten more
browser journeys of the Kitchen views (Refactor 19, step 11), each set 20 minutes or
more with software graphics. `scripts/kitchen-journeys-scope.mjs` reads the module graph of
the journeys. A changed file that it cannot classify runs them. Run them on a Mac before
a Kitchen release, with the Portal dev server on port 5194:

```bash
node scripts/production-simulation/run-journeys.mjs --set kitchen-long
```

`.github/workflows/commerce-components.yml` has the job `checks`. It runs
`pnpm lint:runtime-boundary`, `commerce-data:check`, `pnpm commerce:check` and
`pnpm commerce:test`. On a pull request to `main`, it runs only when a path in its list
changes. The list holds the commerce paths and shared paths, such as `pnpm-lock.yaml`,
`patches/**` and `tsconfig.base.json`. It also runs on `merge_group`. Its `run-ci` rule
for a draft pull request and its cancel rule are the same as in `pantry.yml`.

## Contracts

This subsystem has no D1 table, Actor table, event, capability or agent tool of its own.

| File                                                | Purpose                                                                 |
| --------------------------------------------------- | ----------------------------------------------------------------------- |
| `workers/platform/vitest.config.ts`                 | The Platform unit suite. It builds the commerce fixture Worker one time |
| `workers/platform/vitest.e2e.config.ts`             | The E2E runtime, bindings, fake secrets and placement cells             |
| `workers/platform/tests/e2e/write-meter.ts`         | The write counter of every binding and the cost for 30 days             |
| `workers/platform/tests/module-pack.ts`             | The Worker modules that a later E2E file reads with one request         |
| `workers/platform/tests/journey-artifacts.ts`       | The artifact writer. A path is one `.json` file under `output/`         |
| `workers/platform/tests/commerce-fixture-worker.ts` | The build and the start of the commerce fixture Worker                  |
| `workers/platform/tests/shop-gateway-adapters.ts`   | The runs of the real gateway binary and the controller simulator        |
| `services/commerce/vitest.config.ts`                | The commerce suite                                                      |
| `services/commerce/tests/fixture-worker/`           | The commerce fixture Worker and its scenarios                           |
| `foundation/kernel/fault-injection-auth.ts`         | The bearer check of the fault routes                                    |
| `scripts/production-simulation/run-journeys.mjs`    | The Kitchen runner and the index check                                  |
| `scripts/list-tests.mjs`                            | Lists each test file with its kind, lines, mocks and source imports     |

The Plan 24 cobot journeys build the controller simulator. Set `MUJOCO_DIR` to an SDK from
`node scripts/bakery-robots/install-native-sdk.mjs <dir>`, or set
`PANTRY_COBOT_CONTROLLER_BINARY` to a built `cobot-controller`. These journeys and the
receipt printer journey also need `cargo`.

## Rules and limits

| Limit                              | Value                               | Name                                  |
| ---------------------------------- | ----------------------------------- | ------------------------------------- |
| E2E test and hook                  | 30 s, unless a test gives its own   | `testTimeout`, `hookTimeout`          |
| E2E retries                        | 0                                   | `retry`                               |
| Idle tenant journey                | 300 s                               | `timeout` in the test                 |
| Commerce test                      | 60 s                                | `testTimeout`                         |
| Browser journey                    | 600 s, unless the row gives its own | `BROWSER_LIMIT_MS`, `run.timeoutMs`   |
| Smallest browser limit             | 4 times the recorded time           | `BROWSER_LIMIT_FACTOR`                |
| Start of a fixture server          | 180 s                               | `SERVER_START_MS`                     |
| Slack reply, then the quiet period | 180 s, 30 s                         | `REPLY_TIMEOUT_MS`, `QUIET_PERIOD_MS` |
| Fault token                        | At least 32 characters              | `MINIMUM_FAULT_TOKEN_LENGTH`          |
| `bakery-physics` job               | 300 minutes                         | `timeout-minutes`                     |
| CI reports of `bakery-physics`     | 14 days                             | `retention-days`                      |

- **People and agents.** Tests have no role of their own. A journey for a new feature
  proves the role check of that feature: the allowed person acts, and a person without
  the right stays refused. An agent journey uses the person's own checks and approvals.
- **Information flow.** A new source or output needs `pnpm lint:ifc-boundaries` and an
  allowed/denied journey. The rules are in FND-07.
- **Cost.** Delete a test Worker and its Durable Objects when the test ends.
- **Secrets.** The E2E config holds only fake values. A real key comes from the
  environment of the person who runs the journey, and CI sets none of the keys above.
- **Out of scope.** This spec does not define the lints and ratchets, the release steps
  or the behavior that a journey checks.

The boundaries to the neighbours:

- **ENG-02** owns the lints, the ratchets and the repository layout.
- **FND-01** owns the two D1 databases, their baselines and their patches.
- **FND-02** owns Actor alarms and recovery, which the fault journeys exercise.
- **FND-07** owns the information-flow rules.
- **FND-09** owns the agent tool catalog that a chat journey uses.
- **COM-02** owns the commerce engine and its fixture Worker.
- **KIT-02** owns the physics bundles that the Kitchen journeys run. The journeys of the
  cobot bake path are in `scripts/plan-24/`.

## Open work

- **CI does not run some suites.** It does not run `cargo test --workspace`, the browser
  scripts outside the Kitchen index or the journeys on real services.
- **The large cuts in money-path test files are not done** (Batch E of Plan 92).
- **Some product code has no test.** A search by name finds no test for
  `connectionAttentionMessage`, `renderOperatorNotice`, `readOrganisationHomeRegions` or
  the 1Password `listCache`. Plan 92 gives its full list of code with no test.
- **The test guide names two files that do not exist:** `do-schema-migrations.test.ts` and
  `organisation-directory-split.test.ts`.

## Sources

- [`AGENTS.md`](../../../AGENTS.md), section "Testing", and
  [`workers/platform/tests/AGENTS.md`](../../../workers/platform/tests/AGENTS.md). These
  two guides are not plans and do not move.
- Refactor 17, for the decision on each test file, and Plan 92, for the open test gaps.
- Background: [`pantry.yml`](../../../.github/workflows/pantry.yml),
  [`commerce-components.yml`](../../../.github/workflows/commerce-components.yml) and
  [`journeys.json`](../../../scripts/production-simulation/journeys.json).
- The sources give no archive evidence link for this subsystem.
- Journeys of this subsystem: `workers/platform/tests/e2e/idle-tenant-cost.test.ts`,
  `new-organisation-first-chat.test.ts` and `slack-steer-park-loss.test.ts`;
  `workers/platform/scripts/slack-live-reply-journey.ts`; and the journeys of
  `scripts/production-simulation/journeys.json`.
