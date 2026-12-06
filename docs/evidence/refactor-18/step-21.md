# Refactor 18 — Step 21 evidence

Date: 2026-12-06.
Branch: `refactor-18`, after step 20. The change is in the engine package (the
host protocol, the host session, the cell adapter and the replay), the bakery
model (a new cell contract), the execution worker and its client, and the
recipe modules that import the cell types. It changes the execution bundle:
`9341f01e…` replaces `a9cf6743…`. The new bundle is built on this machine and
is not in R2.

## 1. The fault (F40)

- A stored cell definition had three readers, and each had its own copy of
  the rules: `parsePersistentCell` in the bakery model, `parseNativeCell` in
  the engine and `cellConfiguration` in the replay. The replay kept its own
  table of fixtures, and the station registry kept a third copy of the replay
  rules.
- The worker read a `define` request by hand, in 75 lines, and refused each
  malformed request with no detail. The host session read each host request
  by hand.

## 2. The change

- `packages/bakery-model/src/bakery-cell-definition.ts` is new. It holds one
  table of the persistent fixtures, the TypeBox schemas of the grinder, the
  espresso machine, the gantry station and the pour-over station, and the
  schema of a cell configuration (the input of `define`).
  `parseCellConfiguration` names the path of the first field that the schema
  refuses. `storedCellConfiguration` gives the configuration that made a
  stored definition; the replay uses it, and the replay rules of the station
  registry are gone.
- `bakery-physics.ts` and `native/cell-adapter.ts` read the stations with the
  contract. Their copies of the station types and parsers are gone. Eleven
  modules import the cell types from the contract.
- `host-protocol.ts`: each host request is a TypeBox schema, and `HostRequest`
  is the type of the schemas. `checkHostRequest` checks a request with the
  schema of its kind. A refusal keeps the reason of its kind (`invalid_drive`,
  `invalid_command`, `invalid_observation_time`, and for `begin` the reason of
  the field) and adds the path of the first refused field. The state of the
  session still answers first (`not_begun`, `already_begun`, `host_faulted`);
  the session checks a request where it acts on it. `prepareBegin`, `drive`,
  `observe` and the commands take typed requests, and their checks by hand are
  gone. Each command may name `expectedControlRevision`, as the host always
  allowed. A command with a field that its kind does not have is refused at
  the schema; before, the command reader refused it.
- `execution-protocol.ts` in the Kitchen UI: the worker's own requests
  (`boot`, `define`, the jobs and the observations) are TypeBox schemas, and
  `ExecutionRequest` joins them with `HostRequest`. The worker checks each of
  its own requests with its schema. A malformed `define` is refused with
  `invalid_cell_configuration` and the path of the field. The client and the
  two dev pages type each request with `ExecutionRequest`.
- The size of an appliance program is measured in UTF-16 code units, as the
  worker measured it before. A TypeBox `maxLength` counts graphemes, which is
  slow on a text of 16 MiB.
- The replies stay TypeScript types. The Portal reads the replies of older
  execution bundles with its own readers (step 2), and a schema there would
  refuse them. The boot reply is a schema, because the client checks it.

## 3. Results

- Equal parses (`cell-definitions`, new). The corpus has 23 definitions: 11
  that the pinned runtime defines, 3 stored forms of older builds and 9
  damaged ones. The old code and the new code read the same corpus:
  - The bakery model and the engine read each definition the same.
  - The replay reads 20 definitions the same. It now refuses 3 damaged ones,
    with the path of the field: 500.5 g of kettle water, five trays and an
    unknown grinder. The bakery model and the engine refused these before the
    change.
  - Each of the 14 definitions that all readers accept defines the same cell
    again on the pinned runtime.
- Malformed requests:
  - `oven-engine-browser` defines a pour-over cell with 500.5 g of water and a
    gantry cell with five trays. The worker refuses both with
    `invalid_cell_configuration` and the path.
  - `host-session` sends six malformed host requests: a `begin` without cells,
    a `begin` with an unknown origin, a `drive` with no turns, a `pause` with a
    run identity, an `observe` at a text time and an `artifact` with no
    acknowledgement. Each is refused with the reason of its kind and the path.
    The run then ends as the reference run does.
- Journeys: 36 passed and none failed, in 891 s, on the pinned bundle
  `9341f01e…` (`output/journeys/step21-final`): the 21 headless journeys of
  the CI sets with `recipe-appliance-wasm` and `espresso`, and the 15 browser
  journeys of the CI sets. The three Python robot journeys
  (`ur5e-payload-envelope`, `ingredient-loads`, `ur5e-mass-check`) did not
  run: this Mac has no Python with MuJoCo. They do not read the host protocol
  or a cell definition.
- Checks: the types of the engine, the bakery model, the Platform and the
  Portal; `lint:source`; the format of each changed file.
- `lint:physics-bundle` fails until the new bundle is in R2. It requires each
  bundle on disk in `repo-binaries.json`, and only
  `node scripts/repo-binaries.mjs upload apps/portal/public/bakery-physics/executions/9341f01e9da04b6ee87b36d143ac4a93b46e55f3d40c80f430b69c0d3da3b07d`
  adds it there.
