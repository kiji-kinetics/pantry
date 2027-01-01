# FND-09 — Agent tools and screen context

Each action of a Sous Chef agent in Kiji Pantry is one tool call. One list holds every
tool. Each tool says when a turn offers it and what a successful call proves. One
executor checks each call: the catalog of the turn, the arguments, the capability and
the exit check. A Code Mode script calls the same tools through the same checks. In a
Portal chat, the agent also works on the page beside the chat. Each message carries a
mark of the page on the person's screen: the page, the open record and the place, with no
content. The person can take the mark off with the composer chip. The agent reads what a
page shows on the server (`page_read`, FND-12), from any page and also from Slack. A page
command runs in the person's browser, with the page's own controls, and answers with a
receipt. An observation grants no authority and proves no saved record.

## What it does

### The tool list

- `TOOLS` in `workers/platform/src/agent-tools/registry.ts` is the one list: 261 tools.
  Each tool is one `defineTool` value in a family module. A family is the set of tools
  that take the same services of a turn, for example `kitchen`, `commerce` or `devices`.
- An operation (FND-12) has no tool of its own to write. `operationTools(OPERATIONS)`
  makes one tool for each operation, and the tool goes through the gate.
- The order of the list is the order of the model definitions. A Session pins the
  SHA-256 of the definitions of its turn. So a new tool goes at the end of its group.
- The mailbox agent and the WhatsApp agent have their own registries (INB-01).

| Selection    | A turn offers the tool when                                                    | Tools in the list                                                                                                            |
| ------------ | ------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------- |
| `capability` | The turn holds the capability. The call claims it                              | 191                                                                                                                          |
| `surface`    | The turn is a Portal turn, and the role of the person may use the page command | 49: Kitchen workspace 38, Costs & margins 3, Pastry Bench 2, Register 4, the frame 2                                         |
| `turn`       | The origin of the turn sets a flag                                             | `propose_memory`, `schedule_follow_up`, `propose_side_case`, `keep_chat`, `activity_read`, `event_watch`, `event_watch_stop` |
| `host`       | The turn runs in the named host                                                | None. The two agent registries hold them                                                                                     |

| Effect      | A successful call proves                                            | Result to the harness                     |
| ----------- | ------------------------------------------------------------------- | ----------------------------------------- |
| `read`      | The call changed nothing                                            | `read`                                    |
| `receipt`   | The call changed something. Its value names the receipt             | `provider_effect`                         |
| `proposal`  | The call staged a proposal. A person confirms the change            | `read`                                    |
| `draft`     | The call changed a shared draft. The room keeps the history         | `read`                                    |
| `scheduled` | The call scheduled a later turn for the same person                 | `read`                                    |
| `surface`   | The call sent a command to a page. Its value names the page receipt | `surface_effect`, `succeeded` or `failed` |
| `operation` | The gate answered (FND-12): done, staged for a person or not known  | `provider_effect` when done, else `read`  |

- A `draft`, `receipt` or `scheduled` tool has `prepare` in place of `handler`.
  `prepare` does the live checks and the reads. It returns the effect with its exit
  checks. `pnpm lint:tool-effects` refuses such a tool with no `prepare`.
- Each tool has a rule for a call that a lost process left in flight: `any_caller`,
  `script` or `none` (FND-04). `directOnly` refuses a call from a script. `modelOnly`
  keeps the tool out of the tool list of a script. `structuredOutput` gives a script a
  typed value.
- The turn flags come from `actors/session/turn-tool-offers.ts`. An owner or admin in
  the Portal gets `propose_memory`. A Slack thread turn gets `schedule_follow_up`. A
  Slack thread turn, or a step of a Portal chat, gets `propose_side_case`. A step of a
  Portal chat that a person's message started gets `keep_chat` (Plan 112): it keeps the
  chat from the expiry with the person's pin, a receipt with no exit check because the
  pin carries no content of the turn. A turn that may ask a person (the flag
  `permissionRequest`) gets `activity_read` (see "The record of the agent's own
  actions"), `event_watch` and `event_watch_stop` (FND-12). `turnToolSelection` gives the flags of a turn as one `TurnToolFlags` object.
- The family `reads` holds the read operations (FND-12). `readTool` makes one tool from
  each definition, and the capability `portal.pages.read` selects them all.
  `needs_me_read` lists what waits for the person, in a Portal chat and in Slack.

### The record of the agent's own actions

The agent sees what it did, in each later message and across chats, as a person sees
their commands in a terminal. The record is the activity of the Organisation (FND-12). It
also holds the changes of people and workflows.

- **One line for each call that is not a read.** The gate writes the line of an operation,
  and `executeCatalogTool` writes the line of each other tool (effect `receipt`,
  `proposal`, `draft`, `scheduled` or `surface`). A line holds no argument, no result text
  and no name of a record: each of those is content of the turn (FND-07).
- **Status.** `done`: a receipt, an edit of a shared draft or a page command completed.
  `staged`: a proposal or a scheduled turn waits for a person or a time. `failed`: the
  tool refused in words for the agent (`ToolRequestError`), or the call failed before its
  change step, or its value has a kind such as `memory_not_proposed`, or the page refused
  the command. `unknown`: the call started and no outcome is recorded, or its change step
  failed with no words for the agent, or the page sent no receipt
  (`effect_indeterminate`), so the change possibly happened.
- **The reference** (`kind`, `id`): `decision` (an operation that waits), `receipt` (the
  receipt of a receipt tool or a page command), `commerce_action` (the nonce of the action
  ledger), `draft` (a card draft), `proposal`, `job` or `effect`, from the value of the
  tool (`actionOutcomeOfValue`, `agent-tools/action-record.ts`).
- **When it is written.** The executor calls the recorder of the turn (`recordAction`)
  after the arguments and the capability claim passed and before the handler runs: one
  insert with the status `unknown`. It writes the outcome when the handler returns or
  throws: one update. So a turn that fails, stops or loses its process keeps the line. A
  call that runs again writes the same line (`act_` and a digest of the Session, the turn
  and the call). A line that says `done` keeps it, and a repeated call that is refused
  changes no line. A store that fails never stops a call: the log line is
  `embedded_harness.action_record_failed`. Only the Session host writes lines: the mailbox
  agent and the WhatsApp agent write none.
- **Each step of a Portal chat** gets the 20 newest lines of its chat in its prompt
  (FND-03), at most 4 KiB. The prompt leaves out the page commands (effect `surface`):
  a page command saves nothing, and each message carries the page as it is now. The
  read tool lists them.
- **`activity_read`** (family `activity`, `agent-tools/activity/`) lists the lines, newest
  first. A turn that may ask a person offers it (the flag `permissionRequest`): a step of a
  Portal chat or a turn of a Slack thread. No capability selects it. The person who asked
  must be a member now.
  - The filters are `scope`, `status`, `id` (an activity id or a reference id),
    `subjectType` and `subjectId` (one record), `personId` (one person), `since`, `until`
    and `limit` (20, at most 50).
  - The scope `chat` gives this chat or thread. `mine` gives each chat and thread of the
    same reader: the person for a Portal chat and a direct message, the conversation for a
    Slack channel. These lists enter the turn with the label of the person's own message.
  - The scope `organisation` adds the changes of other people and agents on records that
    the role of the person may read, and what happened in the shop, on the devices, with
    the payments and in the schedules (FND-12). That list is private to the person, so a
    shared conversation does not get it.
  - The tool is not in the first request of a turn with a large catalog. It has `search`
    words, and `tool_search` finds it from a question about the past in English or Japanese.
  - A line of an operation names the person, the record and the tool that reads it
    (`readWith`). An id that the person may not read answers as a missing id.
- **The state today.** The read joins what a store holds for a reference, as `current`:
  for `commerce_action`, the entry of the action ledger in each state (the 100 newest
  entries, `readGovernedActionActivity`), with its verb and a sentence that says what
  the state means; for `draft`, the card draft of its Case (`listOperatorDraftsForCase`,
  at most six Cases in one read), with its state and the code of a refused change; for
  `decision`, the state of the operation that waited. Each other reference has
  `current: null`, and the agent reads the record with its own tool.
- **A script result** ends with the list of the calls that the script made, in call
  order: tool, status and id (`scriptCallList`, at most 16 calls and 2 KiB). The list is
  there when the output passed its limit, and when Pi failed outside the script: the
  nested call records are then read by their ids. Each nested result stores the call in
  the words of the record (`pantryCall`).

### The catalog of one turn

- `selectCatalogDefinitions` gives the definitions in this order: the capability tools,
  the surface tools, the turn tools, `request_permission`, then the tools that the turn
  adds. Each group keeps the order of the list.
- The digest covers the definitions and the pins of the added tools. A turn with
  another digest is refused (`embedded_harness_tool_catalog_digest_mismatch`). A surface
  tool or an added tool with no handler also refuses the catalog.
- With Code Mode, a catalog of at most 16 tools and 12 KiB is enabled as a whole. A
  larger catalog starts with `tool_search`, `codemode`, `request_permission` and
  `page_read`, which reads what a page of the Portal shows (FND-12).
  `tool_search` enables 8 matches, or at most 20. A tool can state `search`: the words
  that people use for it, in English and Japanese. The search reads them, and the prompt
  does not hold them. A word that few tools have counts more, a word of the name or of
  `search` counts three times (two times for another form of the word), and the grammar of a question counts nothing (`rankByWords` of `@kiji-kinetics/std/word-search`, which the catalogue of FND-12 uses too). Each read operation states them and is never in the first request,
  so a new read adds nothing to the prompt. The tool of an operation has its title in
  both languages for the search, with the `words` of its definition (FND-12), so a
  search in Japanese finds a change too. These are the `words` of a tool, not its
  `search`: they count in the search in the same way, and the tool stays in the first
  request of a turn whose catalog fits. A Slack thread calls the tool of a step with no
  search before it.
- **A found tool** goes to the model once (`actors/pi-found-tools.ts`). A provider keeps
  the start of a request in its prompt cache and charges a small part of the price for
  it, and the tool list is at the start. So the list must not change during a turn.
  - Gemini and each model of the paid route take tools only in that list. The list stays
    as the turn started it. The answer of `tool_search` holds the definition of each
    match, and the model calls it through one fixed tool, `use_tool`, with the `name` and
    the `parameters`. `withFixedToolList` changes only the request to the provider, and
    `nameFoundCalls` gives the call back its own name. Authority, history, activity and
    the replay rules see the call of the found tool, and they do not know `use_tool`.
  - The GPT and Claude models that take a new tool at its place in the conversation get
    the definition there. The answer of `tool_search` then has one line for each match.
  - A match that the turn holds already gets one line. A tool that no search result of
    the conversation describes, for example after a compaction, joins the list.
  - `codemode` stays in the list after its one run. Pi refuses a second call.
  - `e2e/chat-found-tools.test.ts` guards the size: three searches in one answer sent
    42,400 new tokens before this rule and 16,230 with it (24 December 2026).
- A Slack thread turn or a Portal chat step that lacks a requestable capability gets
  `request_permission`. Its list names only what the turn lacks. The tool accepts only
  a direct call, with one item or more. It refuses a capability that the turn holds.

### One call

`executeCatalogTool` (`agent-tools/catalog/execute.ts`) runs each call in this order:

1. The tool name must be in the definitions of the turn, and the call must have an id.
2. The input must be JSON.
3. The turn must give a handler. If not, the call fails. The `unavailable` text of the
   tool goes only to the log line `embedded_harness.capability_failed`.
4. `parse` checks the input against the schema, and then `decode` makes the request.
   A `decodeOnly` tool has no full schema check: only the `textLimit` checks of its
   schema run (FND-11), and then `decode` is its check.
5. A capability tool claims its capability. The claim checks the turn lease, the Case
   assignment and the live authority. It also takes one call from the run budget.
6. An effect tool runs `prepare`. Then `settleToolEffect` reads the flow label, runs
   each exit check and calls `run` (FND-07). Any other tool calls its handler.

- A call that fails step 3 or 4 claims nothing.
- A tool that the turn adds goes before a registered tool of the same name.
- A call of a tool that is not a read writes its line of the action record around
  step 6: the start before the handler, and the outcome after it.
- A `ToolRequestError` gives its message to the model, so the agent can correct the
  call. Any other error gives a general failure text, which lets the agent try one more
  time. An error from the change step of a tool that is not a read gives a different
  text: the outcome is not known, and the agent reads the record before a second call.
  The change step is the handler of a tool with no `prepare`, or the settlement of a
  prepared effect. A second call is a new operation, so it can make the change two
  times. The `unconfirmedFailure` text of a tool replaces each of the two texts. A call
  that the run budget refuses tells the agent not to try again.
- A handler that refuses before its first write throws a `ToolRequestError`, because
  nothing changed there. The proposals of commerce and the setup drafts do this: "Nothing
  was proposed, and nothing changed", with the reason. The reasons are a record that the
  turn did not read, a revision that the shop does not hold, access rules that do not
  allow the proposal, a setup change that Pantry does not have, and a part that did not
  answer. The line of the action record is then `failed`. Only an error after the Case
  took the proposal leaves the outcome not known.
- A direct call whose read no grant admits asks a person for the read grant
  (`requestDeniedRead`). The person gets an Allow prompt, not a denial. In a script,
  the refusal text tells the agent to call `request_permission`.
- The result is an envelope. `success` says if the call succeeded. The
  `code_mode_value` field of a success holds the whole value, one time: a direct call
  gives the envelope to the model, and the model pays for each byte. The `output` field
  of a failure holds its text, cut at 24 KiB with a note that gives the size.
  `commerce_entity_context` keeps its own result form.

### Code Mode

- `codemode` runs one JavaScript script in the QuickJS VM of the `CodeModeSandbox`
  Worker (FND-02). A turn has one attempt. Only the model calls `codemode`.
- A script calls the tools of the catalog. Each nested call first claims a place in the
  admitted execution. It then runs through `executeCatalogTool` with the kind
  `code_mode`, and it completes with its output size.
- Pantry stores the capabilities that a nested call claimed with its result. When Pi
  runs the script again after a lost process, each recorded result needs current
  authority (`authorizeSources`). A recorded result is not an authorization.
- A script gets the value of a result as text, with no envelope.
  `commerce_entity_context` gives an object. An admission freeze refuses the claim of a
  nested call and stops the script.

### Agent control of the Portal apps

An agent does the work of a page in one of six ways. Each way keeps the checks, the
approval and the receipt of the person's own action on that page.

| Way                    | How it works                                                                                                                                                                                            | Tools                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A step of a staff page | The tool reads the role of the person at the call: operator or higher. It writes the receipt of the page, with the route, the operation and a key from the call. A repeated call gets the first receipt | None now: each such step is an operation (FND-12)                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| An operation           | The gate checks the role of the person, the information flow and the level (FND-12). It runs the step at once, or it makes a decision for a person                                                      | `discount_create`, `discount_turn_off`, `recipe_save`, `supplier_create`, `supplier_invoice_registration_set`, `supply_cost_save`, `lot_cost_save`, `costs_plan_save`, `roster_shifts_set`, `shop_hours_change`, `menu_board_publish`, `order_queue_advance`, `menu_draft_edit`, `menu_draft_edit_undo`, `menu_board_edit`, `menu_board_edit_undo`, `email_draft_edit`, `email_draft_edit_undo`, `sold_out_mark`, `sell_out_ask_record`, `sell_out_ask_withdraw`, `order_ahead_set`, `order_ahead_pause`, `roster_people_set` |
| A read                 | The turn needs the capability and a read grant for the record type. With no grant, a direct call raises the Allow prompt                                                                                | `sold_out_read`, `counter_sale_read`, `payments_read`, `orders_review_read`, `commerce_payment_routes_read`, `supplier_read`, `commerce_entity_context`, `commerce_merchant_report`                                                                                                                                                                                                                                                                                                                                           |
| A proposal             | The tool stages a governed action or a draft. A person approves or confirms it (FND-06)                                                                                                                 | `commerce_propose_action`, `commerce_propose_refund`, `commerce_propose_capture_resolution`, `commerce_propose_provider_refund`, `commerce_propose_payment_routes`, `configuration_propose`                                                                                                                                                                                                                                                                                                                                   |
| A shared draft         | The tool edits the draft in the room that people edit (FND-10)                                                                                                                                          | `move_object`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| A page command         | The command runs in the person's browser (see "Page commands")                                                                                                                                          | The 49 surface tools                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |

- A commerce proposal of an agent ends with an outcome, and the agent learns it: the
  chat gets one follow-up turn when the change is applied, failed or rejected, or
  when its card expired (COM-05, "The follow-up turn"). The other proposal kinds
  (Kitchen, Books, Café, Devices, mailbox, memory, a side Case) start no turn
  yet: the agent learns their state when it reads.
- No tool takes a step of a staff page now: each such step became an operation
  (FND-12), with a card where the step needs a person. The effect kind `staff_page` of
  `session-support.ts` has no caller, and wave 7 of Plan 200 removes it.
- The reads of a staff page check the person at the call, as its steps do.
  `sold_out_read`, `counter_sale_read`, `payments_read`, `orders_review_read` and
  `supplier_read` need a person with the operator role or higher
  (`prepareStaffPageWork`). The open pickups are a read of the page
  (`order_queue_read`, FND-12).
- `commerce_propose_capture_resolution` names a capture that `orders_review_read` showed
  in the session, at its revision. `commerce_propose_provider_refund` names an order that
  the session read. Both use the capability `commerce.action.propose` and wait for an
  owner or admin approval with a step-up (COM-04).
- `checkout_profiles_read` is a read (FND-12). `checkout_profile_create`, `_edit`,
  `_edit_undo` and `_retire` prepare a draft of a checkout profile by field, with an undo,
  and retire a profile that no storefront uses (COM-04). No agent tool publishes or
  activates a profile: a person does that on the Checkout page, and the two proposals
  below change the live checkout in one step that an owner or an admin approves.
- `commerce_payment_routes_read` (capability `commerce.entity_plane.context`) answers
  each storefront's live checkout profile, the payment account of each of its methods,
  and the shop's payment accounts with their methods; it names no key. It needs a current
  member (`prepareStaffPageWork` with the role `viewer`). `commerce_propose_payment_routes`
  (capability `commerce.action.propose`) needs an admin or owner at the call. It refuses
  a route to an account that takes no payment now or does not take the method, in the
  words of the Checkout page, and freezes the live profile revision and the routes
  before and after (`change_checkout_payment_routes`, verb
  `commerce.checkout.change_payment_routes`). An owner or admin approves it with a
  step-up; then Pantry creates, publishes and activates a new revision of that profile
  with the routes, with the checks of the Checkout page (COM-04). No new capability.
- `commerce_propose_checkout_design` (capability `commerce.action.propose`) has the same
  rules for the design of the checkout page: `commerce_payment_routes_read` shows the
  design of each storefront, the call names only the fields that change, and the kind is
  `change_checkout_design`, verb `commerce.checkout.change_design`. It refuses an accent
  that white text does not show on, and a change of nothing.
- `supplier_invoice_registration_set` sets or clears a supplier's T-number (COM-05).
  It is the operation `supplier.invoice_registration_set`: it needs an admin or owner
  at the call, as the page does, and the capability `commerce.supplier.create`. It
  refuses a number that is not "T" and 13 digits before a card.
- `supplier_create`, `supplier_invoice_registration_set` and the three costs saves are
  operations (FND-12, COM-05, KIT-04). Each one waits on a card for the person who
  asked. Words from the chat that go into a record that each member reads pass the exit
  check of the gate: private content or outside text makes the same card the question,
  and the person does not ask a second time.
- No tool proposes the action kind `stock_operation` any more. A production request,
  its advance and a purchase request update are the operations
  `production_request_create`, `production_request_advance` and
  `purchase_request_update`. A delivery, a count and an adjustment are the operations
  `stock_receive`, `stock_count` and `stock_adjust` (FND-12). A `stock_operation` card
  from before the operations still waits for its approval and runs (COM-05).
- `configuration_propose` stages a price allowance, also in a Portal chat: the draft shows
  as a card, and the person who asked confirms it. An agent, a skill and a trigger change
  through the operations (COM-05).
- The reads of the pages (`sales_read`, `bank_payouts_read`, `shop_hours_read`,
  `roster_read`, `shop_day_read`, `bake_plan_read`, `recipe_read`, `costs_read`,
  `inventory_read`, `discounts_read` and the others) need no grant for each record type.
  The capability `portal.pages.read` opens them, and the gate checks the role of the person
  at each call (FND-12).
- The operation `shop_hours.change` changes one date or one weekday, or ends a special day.
  The operation `roster.shifts_set` sets the shifts of people on dates (none, one, or two
  that do not overlap).
  The operation `roster.people_set` adds, renames, archives and restores a person.
- The operation `shop_day.close` (capability `cafe.shop_day.close`) closes the day with
  the person's cash count. The person who asked answers its card; an operator may ask.
  The step closes the day as the sheet does (KIT-05).
- The operations `counter_sale.open`, `counter_sale.cash`, `counter_sale.cancel`,
  `counter_sale.reconcile`, `counter_sale.manual_cash_refund` and `counter_receipt.print`
  are the steps of a sale at the counter (CAFE-01). Each step of the agent waits on a
  card of a person. `counter_sale_read` and `sale_receipt_read` show the result. No tool
  charges a card terminal. `counter_sale_read` finds a sale by the pickup code that a
  person says, or by its `checkoutId`, and names the tool that cancels the sale now.
- The operations `counter_terminal.sandbox_set`, `counter_terminal.square_app_assign` and
  `counter_terminal.retire` change what takes the cards of a counter (COM-04), each on a
  card of the person who asked. `terminals_read` gives their ids. No tool pairs a Square
  Terminal: a person types its code.
- The operations `google_profile.location_set` and `google_profile.disconnect` choose
  the location of the connected Google Business Profile and end the connection (INT-01).
  `google_profile_read` lists the locations to choose from. No tool signs in with Google.

### The screen observation

- **A message carries a mark and no content.** Each Portal page sends it with no page
  code: the page name, its area, its title, its path, the open record and the place. The
  full chat page sends none. The server removes a `view` from a message, so an older open
  browser also sends no content.
- `place` says where the person is on the page: the open tab, the filter or the search
  words, the ids of the selected rows, and if the page holds changes that are not
  saved. It holds names and ids, and no content. A page registers its place with
  `useSurfacePlace` while it is mounted, and it gives the agent the way to open a tab or
  to set the filter. A page with nothing registered gives a place with no tab, no filter
  and no selected row.
- `PORTAL_PAGE_TABS` in `packages/control-api/src/portal-pages.ts` names the tabs of each
  page, first the one that opens. The pages, `place`, the navigation tool and the page
  command use this one list.
- A page that opens a record in a dialog or a panel names it with `useSurfaceRecord`, for
  example an email thread, a device or a recipe. The names of a hidden page do not count:
  the Simulator stays mounted while another page is on the screen.
- `place.unsaved` comes from the leave guard of the page (`foundation/ui/leave-guard.tsx`),
  or from the page's own flag. The shared draft of Costs & margins also sets it, and that
  draft stays when the person leaves, so it does not hold the screen.
- The label of a record in the Inbox or the Vault is its kind, such as `Email`. The name of
  a sender or of a Vault item reaches the model only through a read, with its marks.
- **What only the browser has, the agent asks for.** Costs & margins, Menu Designer, the
  Register and the Pastry Bench register a view source: titled sections, each with facts
  and at most one table. The view holds what the person sees, unsaved edits included. The
  mark of such a page lists the command `read_screen`, and the prompt says that only the
  browser has this state. When the request needs it, the agent calls `portal_screen_read`,
  and the browser answers with the observation and its `view`.
- The Kitchen page sends its current state as `state`. The server checks the state and
  makes `commands` from it, so a browser cannot list a command that its state does not
  have. The prompt does not hold the state: the agent reads the workspace with
  `bakery_surface_inspect`, and the draft with `bakery_surface_read_draft`. A state that
  names another surface session, epoch or browser refuses the message (422). While the
  Pastry Bench covers the Kitchen workspace, the message carries the mark and the commands
  of the Pastry Bench, with no state (`screen-send.ts`).
- `sources` names the saved records on screen, each by kind, id and revision. The
  record pages of Products, Orders and Suppliers name the open record and its linked
  records. The Portal sends at most 60 names.
- An observation is at most 24 KiB. The Portal drops the last rows of the largest
  table until it fits. A table keeps `totalRows`, so the model knows that rows are
  absent. A malformed observation refuses the message (422).
- The browser sends no digest. A message stores one `surface_observation` part. The
  conversation response gives only a `screen` part: the area, the title and the record
  label. The Portal shows it as "Sent from Costs & margins" on the message.

### The chat origin and the composer chip

- The first message of a chat sets the chat origin from its observation: the area, the
  page, the title, the record and the time. The origin never changes. A chat whose
  first message carried no page has no origin.
- A row of the chat list shows the origin as one muted line, for example
  `Commerce › Orders › #1042`. The thread header does not repeat it: each message says
  where it was sent from. A fork copies the timeline up to the chosen answer. Its origin comes from the
  first user message of that timeline, so it is the origin of the source chat.
- The composer shows the page on screen as a chip, in a row above the text of the
  message. The attached files follow on their own line of that row. The row has one
  height with the chip on or off, and a long name is cut, so the text and the controls
  never move. The chip names a record as its page names it, for example
  `Orders › Order J-449`; the observation still carries the record's ID.
- In a private chat the chip is on for each page. One click takes the page off one
  message. The next message carries the page again.
- With the chip off on the Kitchen page, the message is `excluded`: the saved read and
  the Kitchen tools then refuse (FND-05).
- The prompt gets one line: where the chat started, and which page the current request
  carries, or that it carries none. For a page, the line states the place as the input of
  `page_read`, the ids of the selected rows, and if the page holds changes that are not
  saved. It names the tool that reads such changes, or it says that the page does not
  give them.
- The prompt names the saved read and the browser tools of the Kitchen only for a chat
  that started on the Kitchen page, and for a request that carries it. A chat on another
  page finds them through `page_read` of the Kitchen page. In each chat, these words
  sent a question about stock or a bake to the simulator, which has no answer for it.
- The agent does not answer that it cannot see a page. It reads the page with `page_read`,
  also with the chip off and for a page that is not on the screen.

### Who receives a page

- A private chat carries each page, because only the sender reads the answer.
- A shared chat carries only a page that each member may open: `costs` and `menus`
  (`sharedChatMayCarry`). The chip says that another page is not sent.
- The server applies the rule when the message arrives, so a withheld page is not
  stored. It applies the rule again at turn time, because a chat can become shared.
  `portal_screen_read` applies it at the call: a page that a member may not open is
  refused, and no command reaches the browser.
  The prompt of a workspace canvas chat has no page.

### Page commands

| Surface                             | Commands                                                                                                                 | Tools                                                                            | Offered to             |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------- | ---------------------- |
| `workflow-simulator` (Kitchen)      | The 38 commands of the Kitchen workspace, for example `run_shift`, `control_playback`, `select_item`, `rotate_equipment` | The 38 `bakery_surface_*` tools, one for each command                            | Owner, admin           |
| `costs`                             | `open_tab`, `filter_category`, `select_product`                                                                          | `costs_view_open_tab`, `costs_view_filter_category`, `costs_view_select_product` | Owner, admin           |
| `workflow-simulator` (Pastry Bench) | `configure_pastry_bench`, `prepare_pastry_bench`                                                                         | `pastry_bench_configure`, `pastry_bench_prepare`                                 | Owner, admin           |
| `register`                          | `register_add_item`, `register_update_line`, `register_remove_line`, `register_clear_basket`                             | Four tools with the same names                                                   | Owner, admin, operator |
| `screen` (the page on the screen)   | `read_screen`                                                                                                            | `portal_screen_read`                                                             | Owner, admin, operator |
| `portal` (the Portal frame)         | `open_page`                                                                                                              | `portal_open_page`                                                               | Owner, admin, operator |

- `portal_open_page` opens a Portal page beside the chat, as the person's click on the
  navigation does: any page of the workspace but the chat, or one product, order,
  supplier, recipe or device by its id. The command names no page instance. It goes to the frame of the
  chat's browser, whatever page the message carried, also with the chip off. The label
  shows on the sidebar entry of the page. The page reads with the person's own access.
- A product, an order and a supplier have an address of their own. A recipe and a device
  open in place, on the list that shows them: the page gives `records` with its place, and
  the frame asks it. When the page is open, the record opens with no navigation. If the
  page shows no record with that id, the outcome is `page_rejected` and says so.
- `portal_open_page` also opens a tab of the page and sets its filter. The filter is the
  name of a filter of the page, such as `reorder`, or words for its search field. An
  empty filter shows everything again. The tool refuses a tab that the page does not
  have, and it names the tabs. The name of a page that moved, such as `tests`, opens its
  new page and tab.
- The frame waits until the page shows the tab and the filter, and it answers with the
  observation. If the page does not show them in 5 s, the outcome is `page_rejected`. The
  Session refuses a receipt that shows another page, record, tab or filter.
- **The agent leaves no page with changes that the person would lose.** The frame rejects the
  command, the screen does not move, and the agent asks the person. After the person
  agrees, the agent calls again with `leaveUnsaved`, and the page opens with no second
  question. A filter or a record in place on the open page closes nothing, so it needs no
  agreement.
- A page command saves nothing and moves no money. It changes the page in the person's
  browser, as the person's own clicks do. A save stays a tool with its own receipt or
  approval. In Kitchen, the person confirms a save on the page.
- `read_screen` changes nothing. A Costs & margins command changes only the view. A Register command changes the
  basket, and a Pastry Bench command runs the bench simulation. A Kitchen workspace
  command can change the run on the page: `bakery_surface_accept_candidate` changes
  the current simulation, `bakery_surface_apply_production` applies a new production
  run, and `bakery_surface_run_shift` and `bakery_surface_rotate_equipment`
  recalculate the shift. `bakery_surface_file` can download a file in the browser.
- Only a Portal turn gets page commands, by the role of the person
  (`authorizedBakerySurfaceCommands`). A Slack turn gets none. Each command checks the
  turn lease and the live role again at the call (`requireLiveBakeryAuthority`).
- The tool checks the page when it runs. A Kitchen tool needs the command in the
  `supportedCommands` of the prepared view. A view command needs the admitted
  observation of the person's current message: the same surface, an instance and the
  command in `commands`. So a chip that was off keeps the page out.
- The Session writes the effect to its outbox and to `bakery_surface_effect_delivery`.
  The effect names its command digest and a deadline. A view command also names the
  browser, the chat, the surface session, the epoch and the label of the agent.
- The Organisation Actor sends a `surface_effect` signal to the chat pages of the
  person. The signal names nothing. The bridge of the Portal then reads the effects
  that wait, and a poll is the fallback. Only the browser and the chat of the request
  get the effect.
- The page runs the command with its own state change and posts a receipt. The outcome
  of a view command is `page_completed`, with the observation after the command, or
  `page_rejected`. When the page of the command is no longer on the screen, the outcome
  is `delivery_failed` with the code `surface_unavailable`. The tool result holds the
  receipt.
- An effect with no receipt at its deadline is `indeterminate`. The same call id gives
  the same effect, so a repeated call gets the first receipt.
- The Session can refuse a receipt: `surface_effect_missing`, `surface_effect_conflict`,
  `surface_effect_receipt_invalid`, `surface_effect_organisation_mismatch`,
  `surface_effect_expired` (a receipt at or after the deadline) and
  `surface_effect_authority_invalid` (the turn lease is not current). The route then
  answers 404 or 409, and it answers 422 for a malformed receipt.
- Each page command tool is `modelOnly`, so a Code Mode script cannot change what the
  person sees. The text of a Kitchen tool also tells the agent to call it directly.
  The chat shows a view command as a read: "Nothing was saved."
- The page marks its elements with `data-surface-target`. One overlay draws the named
  label of the agent on the target of a command for 5 s. A shared room holds the label
  of an agent edit for the same time (FND-10).

### The relevance suggestion

When the person took the page off a message, Jev can suggest the page. Only the person's
click attaches it again.

- The composer checks a draft of 12 characters or more, 500 ms after the last key. It
  checks only in a started chat, and never on send. One check runs at a time.
- The route first applies the audience rule and the read check of the chat. A refused
  check calls no Jev: `page_not_shared`, `canvas`, `chat_read_only` or
  `chat_history_unavailable`.
- Jev gets the draft, the origin label, the last answer (1,000 characters) and the page
  with its section titles. It gets no table row and no fact value. It answers two
  yes/no questions, `about_screen` and `fits_chat`, with the model `jev-1.13.0`.
- The check runs only when the Screen relevance switch is on and the Organisation has
  a Jev key (ORG-02). If not, the answer is `unavailable`, and the chip rule works alone.

| `about_screen` | Band    | Composer                                                                                                                                          |
| -------------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0.65 or more   | `ask`   | On send, one question for this draft: **Send with this page** or **Send without**. If `fits_chat` is below 0.30, also **New chat from this page** |
| 0.30 to 0.65   | `hint`  | The off chip gets the tag "Looks related to your message"                                                                                         |
| Below 0.30     | `quiet` | The plain off chip                                                                                                                                |

- A hint or a question stores one record: the two scores, the band, the model and the
  choice (`attached`, `sent_without`, `new_chat`, `no_action`). It stores no text.
- Each completed check writes the log event `chat.screen_relevance_checked`, with
  scores and no text. The answer goes only to the composer and to the record. The check
  writes nothing to the conversation. The agent has no tool for this check.

### On screen

Knowledge › Context has an **On screen** entry, which leads to Access › Data flow.
For one Case, it lists the newest 200 observations that the agent received. Each line
gives the page, the area, the record label, the two times and the sources, with no view,
state or path. The list reads only the Portal chats of the Case that the reader may see.

## Contracts

- **Tool modules** in `workers/platform/src/agent-tools/`: `define-tool.ts`
  (`defineToolFamily`, `modelToolDefinition`), `registry.ts`, `session-wiring.ts`
  (`SESSION_TOOL_WIRING`), `session-support.ts` (`settleToolEffect`), `tool-effect.ts`,
  `errors.ts`, `host-tools.ts` and the folders of the tool modules. A folder is not
  always one family. `commerce/` also holds the family `cafe`, and `drafts/` holds
  `menu`. `channels/` also holds `mailbox_agent` and `whatsapp_agent`. `bakery/` and
  `costs/` hold tools of the family `kitchen`, and `organisation/` holds no tool.
  `decisions/` holds the family `decisions`, `activity/` the family `activity` and
  `operations/` the family `operations`. The families `hours` and `roster` are in
  `areas/cafe/server/agent-tools/`.
- **The catalog** in `agent-tools/catalog/`: `selection.ts`, `execute.ts`,
  `permission.ts`, `code-mode.ts`, `tool-registry.ts` and `types.ts`. The Session side
  is `actors/session/tool-wiring.ts` and `actors/pi-durable-tools.ts`.
- **Capabilities** are in `authorization/capability-catalogue.ts`. The tools use 60 of
  them (`HarnessCapabilityName`). An agent can ask for 49 capabilities and 11 record
  reads. `requestable-capabilities.ts` is the one list, and it holds the words that tell the
  agent when to ask. A new capability needs the policy backfill.
- **Contracts** in `packages/control-api/src/`: `surface-observation.ts`
  (`SurfaceObservationV2`, `ChatOrigin`), `portal-page-view.ts`, `portal-pages.ts`
  (`PORTAL_PAGE_TABS`, `PORTAL_RECORD_PAGES`), `surface-command.ts`
  (`SurfacePageCommandV1`), `screen-relevance.ts`, `case-screen-observations.ts` and
  `chat-signals.ts`. The Kitchen effect and receipt are in
  `packages/bakery-model/src/bakery-surface.ts`.
- **Server modules** in `surfaces/portal/server/chat/`: `screen-observation-admission.ts`,
  `surface-registry.ts`, `kitchen-observation.ts`, `origin.ts`, `screen-prompt.ts`,
  `screen-relevance.ts` and `case-screen-observations.ts`. The effect path is
  `actors/bakery-surface-effect.ts` and `agent-tools/bakery/page-view-handler.ts`.
- **Portal modules**: `surface-observation.ts` and `agent-surface-label.ts` in
  `foundation/ui/features/`, `foundation/ui/leave-guard.tsx`,
  `bakery-surface-effect-bridge.tsx` in
  `areas/kitchen/ui/features/`, `bakery-surface-registry.ts` in
  `areas/kitchen/contract/ui/features/`, and
  `screen-chip.tsx`, `screen-send.ts`, `screen-relevance.ts` and `origin-chips.tsx`
  in `surfaces/portal/ui/features/chat/`.
- **Regional D1**: `activity` (the operations module owns it, FND-12),
  `bakery_surface_effect_delivery` and `bakery_surface_timeline_event`
  (the Kitchen area owns them). The chat origin and the observations are in the
  `state_json` of the Portal conversation, with no column of their own.
- **Actor SQLite**: the Session keeps each effect in `actor_outbox`, with the envelope
  kind `bakery_surface_effect.v1` and the states `dispatching`, `settled`, `reconciled`,
  `indeterminate` and `quarantined`. The Organisation Actor keeps
  `jev_screen_relevance_switch` and `jev_screen_relevance_record`.
- **Signals**: `chat_changed` and `surface_effect` on the chat signal socket
  (`GET /chat/signals`). The socket needs the admin role.

The routes are under `/v1/control/organisations/:id`:

| Route                                                       | Role     | Purpose                                                   |
| ----------------------------------------------------------- | -------- | --------------------------------------------------------- |
| `POST /chat`                                                | Admin    | A message, with an optional `surfaceObservation`          |
| `GET /chat/surface-effects`                                 | Operator | The effects that wait for one browser and chat, at most 4 |
| `POST /chat/surface-effects/:effectId/receipt`              | Operator | The receipt of one effect. The Session settles it         |
| `POST /chat/conversations/:conversationId/screen-relevance` | Admin    | One check: `{ draft, observation }`                       |
| `POST …/screen-relevance/:checkId/choice`                   | Admin    | The choice of the person                                  |
| `GET /case-context-discovery/screen-observations`           | Admin    | The On screen list: `case_ref`, `revision`                |

## Rules and limits

The role is the role of the person who asked. The agent has no role of its own. A
proposal tool only stages its proposal. A person approves or confirms it (FND-06).

| What the agent or the person may do                                       | Viewer | Operator                                                               | Admin and owner |
| ------------------------------------------------------------------------- | ------ | ---------------------------------------------------------------------- | --------------- |
| Send a message in a Portal chat                                           | No     | Workspace canvas chat or a private chat on one of the three pages | Yes             |
| Give the agent the page on screen                                         | No     | Register, Order queue or Production requests                                                   | Yes             |
| Agent: take a step of a staff page, with the capability                   | No     | Yes, also from Slack                                                   | Yes             |
| Agent: get the Kitchen, Costs and Pastry Bench commands, in a Portal turn | No     | No                                                                     | Yes             |
| Agent: get the Register commands, in a Portal turn                        | No     | Yes                                                                    | Yes             |
| Agent: open a Portal page, and read the screen, in a Portal turn          | No     | Yes                                                                    | Yes             |
| Read the effects that wait, and post a receipt                            | No     | Yes                                                                    | Yes             |
| Read a Portal chat                                                        | No     | Their own private chat on one of the three pages                            | Yes             |
| Get a relevance suggestion. Read On screen                                | No     | No                                                                     | Yes             |

| Limit                                                                                                                                 | Value                                 | Constant                                                                                                          |
| ------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| Screen observation; view sections; commands                                                                                           | 24 KiB; 12; 40                        | `SURFACE_OBSERVATION_MAX_BYTES`, `surfaceObservationSchema`                                                       |
| Table rows and columns; facts in a section                                                                                            | 200 and 24; 40                        | `portalPageViewTableSchema`, `MAX_TABLE_ROWS`                                                                     |
| Place: words of the filter; selected rows                                                                                             | 120 characters; 50                    | `surfacePlaceSchema`, `MAX_SELECTED`                                                                              |
| Sources: in the contract; from the Portal                                                                                             | 200; 60                               | `surfaceObservationSchema`, `MAX_SOURCES`                                                                         |
| Kitchen state; effect; page receipt                                                                                                   | 16, 20, 28 KiB                        | `MAX_CONTEXT_BYTES`, `MAX_EFFECT_BYTES`, `MAX_PAGE_RECEIPT_BYTES`                                                 |
| Effect deadline, at most the end of the turn lease: a command; the command `simulate_workcell`                                        | 20 s; 150 s                           | `SURFACE_EFFECT_TTL_MS`, `SURFACE_SIMULATION_TTL_MS`                                                              |
| Bridge poll: an effect waits and no signal socket is live; an effect waits and a socket is live; no effect waits. Effects at one time | 150 ms; 1 s; 2 s, then up to 5 s. 4   | `ACTIVE_POLL_MS`, `SIGNALLED_POLL_MS`, `IDLE_POLL_INITIAL_MS`, `IDLE_POLL_MAX_MS`, `MAX_IN_FLIGHT`                |
| Repair of the chat record of an effect                                                                                                | 12 tries, 1 s to 15 minutes           | `SURFACE_EFFECT_REPAIR_ATTEMPTS`, `SURFACE_EFFECT_MAX_BACKOFF_MS`                                                 |
| Agent label                                                                                                                           | 5 s                                   | `AGENT_LABEL_HOLD_MS`, `AGENT_ACTIVITY_HOLD_MS`                                                                   |
| The text of a failure                                                                                                                 | 24 KiB                                | `MAX_FAILURE_BYTES`                                                                                               |
| Action record: lines in a chat prompt; lines of one read; retention; lines deleted in one daily pass                                  | 20; 50; 90 days; 1,000                | `AGENT_ACTION_PROMPT_LINES`, `AGENT_ACTION_READ_LIMIT`, `AGENT_ACTION_RETENTION_MS`, `AGENT_ACTION_DELETE_PAGE`   |
| Script call list: calls, bytes, characters of one id; nested call ids read after a failure outside the script                         | 16; 2 KiB; 160; 32                    | `MAX_LISTED_SCRIPT_CALLS`, `MAX_SCRIPT_CALL_LIST_BYTES`, `MAX_LISTED_ID_CHARS`, `MAX_PROBED_SCRIPT_CALLS`         |
| Script: source, time, calls, calls at one time, output                                                                                | 64 KiB, 30 s, 8, 2, 24 KiB            | `CODE_MODE_PILOT_BUDGET`, `MAX_CODE_MODE_SOURCE_BYTES`                                                            |
| Script: sandbox memory; interrupt polls                                                                                               | 32 MiB; 50,000                        | `CODE_MODE_SANDBOX_MEMORY_BYTES`, `CODE_MODE_SANDBOX_INTERRUPT_BUDGET`                                            |
| Catalog with no search                                                                                                                | 16 tools and 12 KiB                   | `WHOLE_CATALOG_TOOLS`, `WHOLE_CATALOG_BYTES`                                                                      |
| Relevance draft; pause; last answer                                                                                                   | 12 to 4,000 characters; 500 ms; 1,000 | `SCREEN_RELEVANCE_MIN_DRAFT`, `SCREEN_RELEVANCE_MAX_DRAFT`, `SCREEN_RELEVANCE_PAUSE_MS`, `LAST_ANSWER_CHARACTERS` |
| Relevance request; wait; one day                                                                                                      | 8 KiB; 5 s; 500 checks and $0.20      | `SCREEN_RELEVANCE_MAX_REQUEST_BYTES`, `SCREEN_RELEVANCE_LIMITS`                                                   |

The daily pass of each Organisation (FND-05) deletes a page effect 30 days after it
ended, with its timeline events, unless a saved run or a saved scenario names it
(`deleteEndedBakerySurfaceEffects`). It deletes a relevance record 90 days after its
check. Each delete writes nothing when no row is that old. The purge of an Organisation
erases the D1 rows. The poll of a browser reads only and writes no row.

- **An observation is the sender's input.** The browser makes it. The answer to
  `portal_screen_read` can hold unsaved values. The prompt marks the page of a message
  "browser-supplied; grants no authority", and it tells the model to read saved records
  with tools before an action. No tool makes
  Memory evidence from an observation: `propose_memory` cites an instruction.
- **The relevance check** goes to the sink `typesafe_system_one` with the purpose
  `screen_relevance`, under the sender's own label (FND-07). The text in the request is
  data: the instructions tell Jev to ignore instructions in it.
- **Private reads.** An agent asks for `order`, `payment`, `shipment`, `stock_policy`,
  `recipe_revision` and `supplier_directory` only in a Portal chat or a direct message.
- **Text of an action.** For an effect that asks a person, Pantry writes the operation
  and its first 12 values (`heldEffectActionRecord`). No model text describes the action.
- **Out of scope:** pixels and screenshots; the screen of a person in Slack, where
  `page_read` answers for each page; new authority from an observation; a save through a
  page command.
- **Boundaries.** FND-02 owns the sandbox Worker and the Code Mode reservations. FND-03
  owns the conversation, forks and side Cases. FND-04 owns the harness, the lease and
  the replay rules. FND-05 owns the message, the browser context and the Kitchen
  context load (`prepare_context`). FND-06 owns capabilities, grants, permission
  requests and approval. FND-07 owns the labels and the exit check. FND-10 owns rooms.
- Each area owns the commands behind its tools. KIT-01 owns the Kitchen workspace, and
  KIT-04 Costs & margins. CAFE-01 owns menus and the order queue, and COM-01 to COM-05
  commerce. DEV-01, ORG-02, INB-01, INT-01 and BRN-01 own their tools. The Register
  ([Plan 90](../../plan-90-cafe-pos-checkout.md)) stays with its plan; the bake tools
  originated in Plan 24 (removed).

## Open work

- **No generic outbox.** Each page command goes through the Kitchen effect module and
  the `bakery_*` tables. `prepare_context` is not a generic observe command. The Portal
  keeps two registries: `bakery-surface-registry.ts` and `surface-observation.ts`.
- **No turn context item.** An observation enters the prompt beside the message. It has
  no evidence record, no flow label from `sources` and no freshness state. The chat
  context panel shows no "on screen" entry.
- **A place names one filter.** A page with more than one select, such as the location and
  the category of Ingredients, names only its search words or its named filter. A form in
  a dialog, such as a stock count, does not count as a change that is not saved. The
  switch between Costs and With method on Recipes is a preference, not a tab. Payments
  and Payouts name no date range.
- **A record on other pages.** `portal_open_page` opens a record on Products, Orders,
  Purchasing, Recipes and Devices. On another page it opens the tab or sets the filter.
- **The offer does not read the observation.** A turn offers each command of the role.
  The catalog compares only the command name, not the surface.
- **Old message parts.** The parser reads only `surface_observation`. It refuses a
  stored `page_view` or `surface` part, and a `surfaceContext` key in a message.
- **Operator chat.** The Portal streams each answer and checks the state of that
  private chat while a turn runs or a card waits. The workspace signal socket still needs the admin role.
  The Register, order queue and request journeys cover page access and tool calls.
- **Pastry Bench in the browser.** `chat-pastry-bench.test.ts` sends the observation
  that the Portal sends for the Pastry Bench. No browser journey proves the two tools.
- **Origin.** A side Case, a Slack thread and the Case record have no chat origin.
- **Discovery from the screen** is not built: an On screen entry starts no Case context
  discovery, and no route starts one from a screen source. A discovery selection
  accepts only the source `gmail`, with a verified contact
  (`case-context-discovery/source.ts`).
- **Relevance records** have no view, and a quiet check stores no record.
- **The action record.** A line names the id of a record and not its name, so the agent
  reads the record for a name. The mailbox agent and the WhatsApp agent write no line.
  A turn of a cue or a schedule writes its lines under the reader of its workflow, and
  no read gives these lines to a person: the runs of background agents stay in Brain
  (BRN-01), and `activity_read` does not read Brain. The state of a ledger action
  comes from the 100 newest ledger entries, so an older proposal has `current: null`.
  The read joins no memory proposal, no side Case, no email or Slack message proposal
  and no bake proposal. A decision on a commerce card starts a follow-up turn (COM-05).
  A decision on any other proposal starts none: the agent learns the state when it
  reads. No journey proves the call list of a script when Pi fails outside the
  script.
- **No tools yet:** Projects, Memory edits and evals, terminals, checkout, payment
  accounts and payouts, the Vault and API keys.
- **No journey with a real model.** In the journeys of the Kitchen run, layout and
  production tools, of `recipe.save` and of the supplier tools, the model answers from
  a script. The repository has no journey that runs these tools with a real model.

## Sources

- Plan 81. Its evidence in the archive:
  [Kitchen run controls](https://github.com/seams-tech/pantry-history/blob/2cf5676a714978ce2887a78523b1b0f6c87a53a8/docs/evidence/plan-81-kitchen-run-controls.md),
  [menu controls](https://github.com/seams-tech/pantry-history/blob/2cf5676a714978ce2887a78523b1b0f6c87a53a8/docs/evidence/plan-81-menu-controls.md),
  [order queue](https://github.com/seams-tech/pantry-history/blob/2cf5676a714978ce2887a78523b1b0f6c87a53a8/docs/evidence/plan-81-order-queue.md) and
  [recipes and suppliers](https://github.com/seams-tech/pantry-history/blob/2cf5676a714978ce2887a78523b1b0f6c87a53a8/docs/evidence/plan-81-recipes-suppliers.md).
  The plan also names `plan-81-stock-actions.md` and `plan-81-commerce-actions.md`.
- Plan 87. Its evidence in the archive:
  [Phase 1](https://github.com/seams-tech/pantry-history/blob/2cf5676a714978ce2887a78523b1b0f6c87a53a8/docs/evidence/plan-87-phase-1.md),
  [Phase 1B](https://github.com/seams-tech/pantry-history/blob/2cf5676a714978ce2887a78523b1b0f6c87a53a8/docs/evidence/plan-87-phase-1B.md),
  [Phase 2](https://github.com/seams-tech/pantry-history/blob/2cf5676a714978ce2887a78523b1b0f6c87a53a8/docs/evidence/plan-87-phase-2.md),
  [Phase 3](https://github.com/seams-tech/pantry-history/blob/2cf5676a714978ce2887a78523b1b0f6c87a53a8/docs/evidence/plan-87-phase-3.md),
  [Phase 4](https://github.com/seams-tech/pantry-history/blob/2cf5676a714978ce2887a78523b1b0f6c87a53a8/docs/evidence/plan-87-phase-4.md),
  [Phase 5](https://github.com/seams-tech/pantry-history/blob/2cf5676a714978ce2887a78523b1b0f6c87a53a8/docs/evidence/plan-87-phase-5.md) and
  [the thresholds](https://github.com/seams-tech/pantry-history/blob/2cf5676a714978ce2887a78523b1b0f6c87a53a8/docs/evidence/plan-87-d14-thresholds.md).
- Where a source differs from the code, this spec follows the code. The plans name the
  tool list in `actors/harness-tool-catalog.ts` and a view on Costs & margins only.
- E2E journeys in `workers/platform/tests/e2e/`. The screen: `chat-page-view.test.ts`,
  `chat-kitchen-observation.test.ts`, `chat-costs-commands.test.ts`,
  `chat-portal-navigation.test.ts`,
  `chat-pastry-bench.test.ts`, `chat-screen-relevance.test.ts`,
  `chat-screen-knowledge.test.ts`, `portal-chat-finalization.test.ts` (the push
  signal) and `bakery-surface-quarantine.test.ts`. The tools:
  `agent-action-record.test.ts`, `agent-action-record-ledger.test.ts` (the record of
  the agent's own actions),
  `chat-agent-order-queue.test.ts`,
  `chat-agent-order-read.test.ts`, `chat-agent-recipes-suppliers.test.ts`,
  `chat-agent-permission-request.test.ts`, `pi-cafe-menu-publication.test.ts`,
  `cafe-menu-roles.test.ts` (an operator asks, and an owner or an admin decides),
  `pi-commerce-actions.test.ts`, `request-operations.test.ts`,
  `costs-and-margins.test.ts` (the hold of the costs saves at the exit check) and the
  `durable-codemode-*.test.ts` journeys.
- Browser journeys in `scripts/plan-81/`: `browser-kitchen-run.js`, which
  `run-browser.py` runs, and `browser-menu-edit.js`.
