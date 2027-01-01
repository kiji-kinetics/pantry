# Edge test maintenance guide

This file applies to `workers/platform/tests/**`.

Tests are executable evidence for current product behavior. They are not the
source of product intent. When a test conflicts with current specifications,
domain types, or an explicitly requested behavior change, update or delete the
test and any fixture that exists only for the obsolete behavior.

## Test map

- `onboarding-activation.test.ts` covers activation fencing, durable resume,
  fail-closed interruption recovery, stale readiness rejection, and exactly-one
  activation receipts.
- `onboarding/safety.test.ts` contains a small set of user-visible onboarding
  safety boundaries and first-task guarantees.
- `onboarding-projection.test.ts` covers the canonical server projection at its
  transport boundary. Avoid duplicating its full object shape elsewhere.
- `control-mutation.test.ts` covers mutation fencing, idempotency, and replay.
- `provider-onboarding.test.ts`, `provider-attempt.test.ts`, and
  `provider-resource.test.ts` cover provider authorization and discovery
  boundaries.
- `integration-account.test.ts` and `account-removal.test.ts` cover stable
  account identity, credential generations, disable, reconnect, and removal.
- `d1-schema.test.ts` and `do-schema-migrations.test.ts` protect persistence
  boundaries and migration compatibility.
- `*.simulation.test.ts` are the deterministic simulations of `simulation/`. Each
  one replaces the unit tests of its subsystem. Read "Deterministic simulation"
  in `docs/specs/engineering/04-testing.md` before you change one, and run
  `pnpm platform:simulate <target> --seed <n>` to repeat a failed seed.
- `split-topology.ts` builds the deployed D1 topology for a unit test: the
  global database behind `DB` and one regional database, each from its own
  schema. `slack-directory-split.test.ts`, `member-names-split.test.ts`,
  `organisation-directory-split.test.ts` and the split cases in
  `onboarding-reconciliation.test.ts`, `account-removal.test.ts` and
  `credential-vault-backup.test.ts` run on it. Use it for a path that reads or
  writes both databases. The one-database schema of the other unit suites
  hides a statement sent to the wrong one; the E2E suite runs on two
  databases.
- `d1-split-statements.test.ts` reads every SQL statement in `src` without
  running it. It fails when one statement names tables of both databases, and
  when a function names a global-only table on a database nobody has traced to
  `env.DB`.
- `e2e/new-organisation-first-chat.test.ts` is the guard of the default AI
  budget: a new Organisation's first Portal chat turn with two tool calls
  reports the 71,114 tokens of the production turn of 22 November 2026, and
  it must answer under the budget that the Organisation gets at creation.
  Do not raise the budget in this journey.
- `e2e/idle-tenant-cost.test.ts` is the cost guard for a shop where nothing
  changes. It runs every cron trigger of the production Worker for one hour,
  stops each Durable Object before each five minutes, and fails when the shop
  writes more than the budget in the file: Durable Object rows, D1 rows, queue
  messages, KV writes and R2 writes. An object that starts again must write
  nothing. The shop has a connected outside app that nobody asks (MCP-01). It
  has a Slack workspace, so the 15-minute provider health
  check asks Slack in the idle hour, and a result that stays the same writes
  nothing. `e2e/write-meter.ts` counts the writes and names the D1 statement
  that wrote. Run the journey after a change to a cron, an alarm, a poll or a
  Durable Object constructor.
- `e2e/server-mujoco-container-job.test.ts` follows server MuJoCo jobs of
  the Kitchen simulation (Plan 107, Phase 4) from Slack and from the control
  API: a job in more than one chunk, the verified summaries in the next
  schedule run, a save of the run, a cancel, a crashed container with the end
  of its lease, and the monthly limit. The E2E runtime runs no container: the
  binding `BAKERY_SIMULATION` names `e2e/simulation-container-network.ts`,
  which carries each chunk request to `tests/simulation-container-adapters.ts`.
  There the real job server (`services/bakery-simulation/server.mjs`) runs
  with the native runner. Set `PANTRY_BAKERY_NATIVE_BINARY`, or `MUJOCO_DIR`
  to build it. The journey moves the lease of a job with one SQL statement
  where 120 s pass. `KITCHEN_SIMULATION_CHUNK_MS` is 400 in this runtime.
- `e2e/case-execution-journey.test.ts` is the acceptance journey of the Case
  execution view (Plan 42J, B2), in one Case: two assignments side by side, a
  third that was given both proposals, a Session lost during its catalog read
  and resumed as a second attempt, a second delivery of the cue's command
  that gives the completed turn to the Case, an approval wait read as waiting
  and as approved, one effect settled after a lost provider answer and
  replaced Actors, the owner's open read, and a member without the Case read
  who gets the answer of a missing Case. Each tool operation names its
  attempt. The artifact is `output/plan-42j/execution-journey.json`. The
  Evals journey of `e2e/mail-inbox.test.ts` (`compares the accepted and a
candidate Memory`) writes `output/plan-42j/evals-journey.json`.
- `e2e/unregistered-actors.test.ts` covers the operator's erase of an Actor by
  its object identifier: what is erased, and the two refusals that protect a
  registered Actor and one whose Organisation exists.
- `e2e/slack-workspace-support.ts` holds the Slack workspace that
  `e2e/purged-organisation-reclaim.test.ts` and `e2e/idle-tenant-cost.test.ts`
  share.
- `e2e/message-link-fetch-placement.test.ts` follows a documentation read of
  a Portal chat and a link read of a Session to the link-fetch Actor of the
  Organisation's region.
- `e2e/outside-written-link.test.ts` is the allowed/denied journey of the
  rule that asks before an effect with a consequence (Plan 89). It sends a
  WhatsApp reply to a fake Meta from a Slack thread with no link, and a reply
  after the read of a fake public page waits for the member who asked, with
  the exact Case and text. `e2e/outside-written-documentation.test.ts` reads
  a fake public page through the documentation read of a Portal chat: the next
  step's order-ahead change asks with the exact change, a later message of
  that chat asks too, and a chat with no page changes the setting. Step 10 of `e2e/chat-agent-recipes-suppliers.test.ts`
  follows the rule in a Portal chat, in a later message of the chat that read
  the text. The supplier Memory journey of `e2e/mail-inbox.test.ts` covers
  the direct reply rule: a stranger's direct reply becomes a draft, and a
  verified supplier's goes.
- `e2e/mailbox-model-change.test.ts` follows a mailbox after its model leaves
  the list: new mail waits until the owner accepts the terms of the new
  default, the Inbox says that the agent waits, one card goes to the
  operations channel, a viewer cannot accept, and the owner's acceptance
  changes the card and wakes the waiting mail, which gets its draft from the
  default at once. The removed-model journey of `e2e/inbox-whatsapp.test.ts`
  answers a WhatsApp customer on the default at once.
- `e2e/mailbox-own-key.test.ts` answers mail on the shop's own OpenAI, Anthropic
  and Gemini keys. Each change of the provider asks for its terms, the mail
  waits until the owner accepts, and mail on a ChatGPT sign-in waits.
- `e2e/case-context-discovery-access.test.ts` is the allowed/denied journey of
  the case context policy route: an administrator publishes the policy, and a
  viewer's read, change and relationship review are refused.
- `e2e/sous-chef-language.test.ts` is the journey of Sous Chef's language
  (Plan 101, D8). A person chooses 日本語 with the preference route; their
  next Portal chat turn and their next Slack reply tell the model the
  language, and the answer that they read is Japanese. A second person of the
  shop, and the same person after the way back to English, get a turn with no
  language line. The model of the journey answers Japanese only when the
  turn names Japanese. The artifacts are
  `output/plan-101/sous-chef-language-portal-chat.json` and `-slack.json`.
- `e2e/chat-side-case.test.ts` follows a side Case (Plan 74) from the agent's
  proposal to the person's start, the limit of open proposals, a dismissal
  and the deletion of the source chat. `e2e/chat-side-case-ifc.test.ts` is
  its allowed/denied journey: a side Case closes for a person who loses the
  source chat.
- `e2e/chat-paused-read.test.ts` is the allowed/denied journey of a chat that
  waits for a permission: the chat and its goal open for a person who may read
  the paused turn, and close when that person loses a read that the turn used.
- `e2e/chat-access-change-during-answer.test.ts` changes the settings of a shop while
  its chats answer (FND-06, "An answer in progress"). After an Allow in another chat, an
  admin who keeps each right gets the full answer, which started again one time. An admin
  who loses the role gets no answer and reads why. An admin who loses the page reads gets
  an answer that used no read. Two changes during one answer end it with their cause. Its
  model holds an answer until the journey lets it go (`inProgress`, `letGo`). The artifact
  is `output/access/chat-access-change-during-answer.json`.
- `e2e/chat-queued-steer.test.ts` and `e2e/chat-queued-steer-join.test.ts` follow
  Steer on a queued Portal message: the cancel path with a second queued message
  behind it and a double click, and the join path with no second turn. Each
  needs its own process.
- `e2e/slack-side-case.test.ts` follows a side Case in a Slack channel: the
  proposal with its Start button, a double click that starts one new thread,
  the first turn for the member who clicked, a reply in the new thread and a
  late click. `e2e/slack-side-case-dm.test.ts` does the same in a DM, where a
  click by another member is refused. Each runs in its own process. A second journey in `slack-side-case.test.ts`
  follows a start that stops after its claim: when the start's lease ends,
  another member starts the side Case (Refactor 15).
- `e2e/bakery-surface-quarantine.test.ts` gives a Session 33 damaged Pantry
  Kitchen effects: recovery ends them as `quarantined`, one page for each
  pass, and then reads none of them again (Refactor 15).
- `e2e/cue-claim-sweep.test.ts` follows a Cue claim whose queue message went
  to the dead-letter queue: the Organisation's alarm ends it as a failed
  delivery, the cutover no longer waits for it, and a replay delivers
  nothing twice (Refactor 15).
- `e2e/session-quarantine-end.test.ts` quarantines two Sessions with a Code
  Mode settlement that the Organisation refuses while a call is in flight;
  each turn fails and its Case settles the assignment. A day later, the
  Session whose reservation expired settles it from that record and ends;
  the Session whose reservation moved to another lease stays quarantined.
- `e2e/device-commands.test.ts` follows the pauses that Pantry sends to a shop
  gateway: a refused snapshot of a paused camera leaves the pause unconfirmed
  until the gateway answers the pause, and a pause sent while the gateway is
  offline reaches it at its next hello, one time (Refactor 15).
- `e2e/whatsapp-send-attempt.test.ts` follows an approved WhatsApp reply
  while a fake Meta holds the message: a Connector that stops during the
  call ends the reply as `send_indeterminate` and fences the number, so the
  agent's next draft is not sent; a revoke or the end of the approval time
  during the call stays, and Meta's answer records no reply over it
  (Refactor 15). `e2e/whatsapp-connector-support.ts` installs the WhatsApp
  number, Case and proposal that it shares with `whatsapp-placement.test.ts`
  and `inbox-whatsapp.test.ts` (with `inbox: true`, the number is selected and
  the draft is in the Inbox).
- `e2e/slack-held-output.test.ts` follows an answer that the exit check
  holds (Plan 27C): it waits as `held` until a person decides, and an allowed
  answer that Slack refuses for good ends as `rejected`, so the
  reconciliation does not post it again (Refactor 15).
- `e2e/slack-steering-recovery.test.ts` follows a steering reply through the
  loss of the Session Actor: a turn that resumes places it once, and a turn
  that cannot resume reports it as withdrawn, so the reply returns to the
  Connector queue and does not stay parked (Refactor 15).
- `e2e/slack-steer-failed-reply.test.ts` follows a reply that joins a turn
  while the model writes its answer, when the model then fails on the reply:
  the thread keeps the answer and says that the reply got none, and the next
  message reads the reply. A journey that steers waits with `replyQueued`: the
  Connector's record of the reply comes before the Session has it.
- `e2e/slack-commerce-approval.test.ts` follows the one approval card of a
  commerce change: Approve, Decline, a refused operator, a lost provider answer,
  a decision in the Portal and an approved change that fails, with no second
  message in the thread. Its lost-update journey writes a decline to the
  ledger only: the Case reads the ledger, so the next message gets an answer
  (Refactor 15).
  `e2e/slack-working-notes.test.ts` follows what the thread shows of a turn with
  tools: the agent's short notes before tool calls stay out of the answer.
- `e2e/slack-channel-after-deletion.test.ts` follows a workspace whose
  installing Organisation is archived, cleaned up and deleted: a new
  Organisation connects the workspace in the Portal and adds the channel that
  the deleted one left behind, but not a channel that an Organisation in use
  holds.
- `e2e/schedule-runs.test.ts` follows one hourly schedule from the agent
  operations and the owner's grants to its dispatched Case, whose agent
  lists the integrations under the schedule's grant. It reads the runs of
  the window: a member of the schedule's Project gets the finished run, with
  the first line of its instruction as its title and no record withheld, as
  their Activity timeline shows it. An administrator without a seat in that
  Project gets the same run (Plan 27C). The administrator then asks a Portal
  chat what the schedules did, and the agent reads the run, its steps and one
  step's text. The private chat of the owner answers as an unknown Case.
- `e2e/order-queue.test.ts` follows QR orders through the staff queue and the
  pickup board (Plan 40B phase 3): a made-to-order drink and a cookie from
  stock, a sale in the middle of a staff action, an early hand-over, a second
  tablet and a viewer. It also follows a declined QR payment and its paid
  retry to the failed payments list.
- `e2e/paid-receipt-outbox.test.ts` takes two paid QR orders while the
  café's Slack connection is disabled: the feed reads every event of the
  shop, the receipts wait as `failed` with their reason, and the retry pass
  posts each one once when Slack works again (Refactor 15).
- `e2e/commerce-low-stock-slack.test.ts` counts the café's oat milk below its
  reorder point in Commerce: the feed reader makes the low-stock cue from the
  engine's records, and the Case posts in the café's Slack channel. A second
  count below the point posts nothing (COM-01, Refactor 19 step 4).
- `e2e/description-draft-publish.test.ts` sends a reviewed description for
  approval and runs it: the draft page and the product's history read the new
  revision from Commerce at once, with no feed run, and the history shows the
  proposal and its approval (Refactor 19 step 4).
- `e2e/placement-move.test.ts` follows the operator's placement moves
  through the admin routes (Refactor 15): a restore that stops after the
  freeze is abandoned, a recovery relocation makes the Organisation active
  again, and a second restore and the first relocation's cleanup complete; a
  relocation leaves a quarantined Actor out with a receipt; and the 15-minute
  run reconciles a stale Actor reservation, so the freeze goes on.
- `e2e/product-photos.test.ts` follows an owner who adds, orders and removes
  a product's photos on the product page: a retry and a second click add
  nothing, Undo puts a removed photo back, an older view, an operator, a
  drawing and a file whose bytes are not its named type change nothing, and
  the shop's catalog shows each order.
- `e2e/portal-order-cancel.test.ts` follows a paid order that an owner cancels
  from the Orders page, with the id that the page reads from Commerce: no
  money moves before the approval, and the approval cancels and refunds it.
- `e2e/counter-sale-cancel.test.ts` follows counter sales that an owner cancels
  before pickup (Plan 90 Phase 6): a paid cash sale gets its cash back one time,
  leaves the queue and gives its stock back, only after the approval, and an
  operator changes nothing; a sale that the Register refunded closes with no second
  refund; a handed-over sale is refused in words. The fourth thread of
  `e2e/pi-commerce-actions.test.ts` has Sous Chef propose the same cancellation.
  The artifacts are `output/plan-90/counter-sale-cancel-*.json`.
- `e2e/chat-agent-order-queue.test.ts` follows the Portal chat agent through
  the same queue and "sold out today" (Plan 81): a prompt for each missing read
  and capability, an order from start to hand-over with one card for hand-over
  (FND-12), an early hand-over refused, and a mark that checkout refuses and a
  clear that it accepts. The artifact is `output/operations/chat-order-queue.json`.
  `e2e/operation-decisions.test.ts` proves what the gate
  does when a process is lost or a person loses the role.
- `e2e/commerce-sales-shop-day.test.ts` is the journey of Plan 110 phase 2, slice 1:
  a café whose hours are in `Pacific/Auckland` sells at the Register and through its
  QR page, and a marketplace sends two orders and cancels a third. The sales timeline
  names the shop's zone; the day from midnight in Auckland holds the sale just after
  midnight and not the one just before, the marketplace orders count apart, and
  `sales_read` of the same day gives the same counts. The artifact is
  `output/plan-110/commerce-sales-shop-day.json`.
- `e2e/shop-discounts.test.ts` follows the discounts (Plan 190 phase 3): an owner makes a
  code and a buyer of the café pays 10% less. Staff read the discounts and cannot make
  one, and a viewer is refused. The Portal chat agent makes a code after one prompt, reads
  how many orders used each code and turns one off, and the owner confirms each change. The
  artifact is `output/plan-190/shop-discounts.json`.
- `e2e/operation-callers.test.ts` proves one gate for each caller (FND-12): a page, a
  spoken command, the chat agent, a Code Mode script and a schedule stop a discount with
  the same outcome and one activity line each. A person without the role is refused.
- `e2e/operation-decisions.test.ts` proves when Pantry asks, stops or runs again (FND-12):
  a text of an outside person, a value that changed while the card waited, an approval
  rule, a lost role, a capability that is off now, a lost outcome and a lost receipt.
  Triggers of the test in the regional D1 make the writes fail.
- `e2e/operation-slack-card.test.ts` proves the one card of a Slack thread (FND-12), with
  the text of a person kept out of the thread. `e2e/operation-support.ts` holds the
  helpers that these three journeys share. The artifacts are in `output/operations/`.
- `e2e/delivery-schedule.test.ts` follows the delivery dates (Plan 190 phase 1): a café
  that does not ship has no schedule. When it ships, staff read the schedule and cannot
  change it, and the owner turns it on. A buyer in Tokyo asks for a date, and the Orders
  list says when the parcel ships. The Portal chat agent changes the days to prepare after
  one prompt, with one receipt, and an earlier date is then refused. The artifact is
  `output/plan-190/delivery-schedule.json`.
- `e2e/shop-location.test.ts` follows the location of the shop (Plan 170 phase 4): the
  owner writes the address and the café's page shows it to a buyer. A wrong position and
  five lines are refused at their field, an admin with an old page changes nothing, and
  staff and a viewer only read. The Portal chat agent sets the pin after one prompt and
  keeps the address. The agent of an admin writes the new address of a shop that moved;
  when that admin loses the role during the next turn, the turn ends and nothing changes.
  A removal takes the place off the buyer's page. The artifact is
  `output/plan-170/shop-location.json`.
- `e2e/order-gift.test.ts` follows a gift with a card and a noshi (Plan 190 phase 2): a
  pickup gift, a shipped gift and an order that is no gift. Staff read the gift on the
  Order queue ticket and the order page, with where the noshi goes. The packing slip of
  a gift has no price and no total, the slip of the third order has both, and a viewer
  reads none. The Portal chat agent reads the queue with no text of a buyer and moves
  the third order with no question; after it read the card of the gift, which tells the
  assistant to mark the order ready, its move of that order waits for the person who
  asked. The artifact is `output/plan-190/order-gift.json`.
  `scripts/frontend-foundation/packing-slip-journey.js` prints the slip and the card of
  the demo's gift order to PDF files in the same folder. `e2e/cafe-order-support.ts`
  holds the buyers, `offerGift` and the fixture scenarios (`commerceScenario`) that the
  order journeys share.
- `e2e/order-ahead.test.ts` follows order ahead (Plan 104): an owner turns it
  on from the Menu items sheet, and the buyer API takes two orders for one slot
  of tomorrow and refuses the third. An operator pauses and cannot change a
  setting, and a viewer is refused. The Portal chat agent reads tomorrow's
  product totals, pauses after one prompt and changes one setting, with one
  receipt for each change. The artifact is `output/plan-104/order-ahead.json`.
- `e2e/pi-menu-languages.test.ts` and `e2e/pi-menu-board-languages.test.ts` are the
  journeys of Plan 103 phases 1 and 2. In phase 2, Sous Chef translates a board heading
  in one call after a refused write in the source language, and two paired TVs show the
  board in English and in 日本語 + English, as the TV player localizes the feed. Sous
  Chef then asks for another board on one TV (`menu_screen.assign`): the step waits on
  one card for the owner, a viewer is refused, and the owner puts the first board back
  with the undo of the step. `menu_board.edit_undo` takes the translation back.
- `e2e/menu-board-pages.test.ts` is the journey of the pages of a menu board (Plan 230
  phase 1): three pages and their tap targets through `menu_board.edit`, the check of
  each page before the release, the feed for a player with pages and for one from before
  them, and the Portal's player in a browser. `browser-player-adapter.ts` opens the
  player (`build-tv-page.mjs` builds it as one file) in the local Chrome of
  `browser-run-adapter.ts`, at the path `/player` of the binding `BROWSER_RUN_ADAPTER`.
  The browser reaches no network: the adapter answers the player's feed read with the
  feed that the journey read from the Worker, and keeps the headers of that read. A
  step is a wait, a tap, a key, a read of the page, a picture, or `pass`, which moves
  the clock of the page on. A page with the text `NO_PICTURE_MARK`
  (`e2e/browser-run-network.ts`) gets no picture: Browser Run answers that it is busy,
  so one picture of a check fails. The second journey of the file has two people in
  one board room, for the changes that meet: a new text and a new order of the pages,
  a new text and the removal of its page, and a new page that another person filled.
  The artifacts are in `output/menu-board-pages/`.
- `e2e/menu-board-tablet-designs.test.ts` is the journey of the designs Journal and Slip:
  both starts on a menu with an empty section, a page that `add_part` completes, the
  look of Sous Chef at each page and at one section of the strip, the player in a
  browser (a page, an item and a section by a tap, and the minute with no touch), and
  the feed for a player from before them. Read the place of a strip before the first
  `pass`: the clock of the page then stops, and so does a smooth move. The artifacts are
  in `output/menu-board-tablet-designs/`.
- `e2e/cafe-modifier-languages.test.ts` is the journey of Plan 103 phase 3: a modifier
  group in Japanese with English names, on a menu in Japanese with English. An English
  guest reads "Oat milk" and the source name of an untranslated option, orders oat
  milk, and the kitchen screen shows オーツミルク. Commerce refuses an option with two
  English names.
- `e2e/cafe-modifier-revisions.test.ts` is the journey of Plan 108 phase 1: the shop
  raises oat milk to +¥120 as revision 2 of its group, and a stale second write is
  refused. Until the café menu publication pins revision 2, a guest and the Register
  see +¥100 and the guest pays it; after it, the next order costs ¥20 more before tax,
  and the first order keeps its price.
- `e2e/pi-menu-options.test.ts` is the options journey of Plan 108 phase 2: the owner
  adds ミルクの種類 with オーツミルク +¥100 and 豆乳 +¥80 to a milk tea in a Japanese menu
  with English, through the draft socket. Sous Chef translates the names in one
  `menu_translation_write` call and proposes the publication, whose result names the new
  prices; the owner approves. An English guest reads "Oat milk" and orders it, and the
  kitchen screen shows オーツミルク. The owner raises oat milk to ¥120: the publication
  answer names "¥100 → ¥120", and the next order costs ¥20 more before tax.
- `e2e/cafe-menu-options-import.test.ts` is the import journey of Plan 108 phase 2: a
  draft open of a shop whose live menu has no option writes nothing; after the shop gives
  its milk tea the seeded milk group through the Commerce API, the owner's next open brings
  the group, linked to the milk tea, in one update, a later open writes nothing, and the
  next publication keeps the group at the same revision for a guest.
- `e2e/pi-menu-option-stock.test.ts` is the stock journey of Plan 108 phase 3: a draft of
  phase 2 gets the live adjustments of its milk choice in one update when the owner opens
  it, and a second open writes nothing. Sous Chef reads the stock items, adds ミルクの種類
  with オーツミルク +¥100 that uses 210 ml less whole milk and 210 ml more oat milk, and
  links it to the latte; the owner publishes. A latte with oat milk needs 210 ml more oat
  milk and 210 ml less whole milk than a plain one, and with pack prices for both milks
  the page's calculation gives the option's cost and contribution change. After Sous Chef
  sets grams on the milk, the publication answers `menu_option_stock_invalid` and Commerce
  gets nothing. It writes `output/plan-108/pi-menu-option-stock.json`.
- `e2e/cafe-menu-journey-support.ts` holds the person's menu draft socket, the saved draft
  read, the Portal publication, the owner's approval of an agent's proposal and the
  guest's café menu, which the café menu journeys share.
- `e2e/chat-agent-order-lifecycle.test.ts` follows an owner who asks the
  Portal chat agent if the orders are fulfilled, with one order handed over
  and one in the queue: the agent's order read names no `lifecycle` field and
  still gets each order's state as the Orders page shows it. An administrator
  without the order read gets no order.
- `e2e/counter-register-journey.test.ts` also follows Plan 90 D9 in a chat:
  an operator's private chat message from Café › Register has the agent
  stage two financiers with no grant from the owner, the command reaches the
  operator's Register page and its receipt ends the turn, and the operator
  reads the answer through `GET …/chat`; a viewer's message, an operator's
  message without an allowed page, and the operator's read of the owner's chat,
  of a shared chat and of the chat list are refused.
- `e2e/chat-agent-message-link.test.ts` has the owner paste a link into a
  Portal chat: the agent reads the fake public page through the link read
  under the baseline grant of the owner role, and a link that the owner did
  not write is refused and never fetched. `e2e/link-fetch-support.ts` holds
  the fake page (`PublicPage`) that the link journeys share.
- `e2e/read-gate.test.ts` follows one read operation (FND-12) from a page and
  from an agent: the same answer for both, a refusal for a viewer, a held
  answer in a public Slack channel, and a repeat in a direct message.
- `e2e/needs-me.test.ts` fills a shop with things that wait and asks "what needs
  me today?" as the owner, an administrator, staff and a viewer.
  `e2e/needs-me-slack.test.ts` asks the same in a channel and in a direct
  message. `e2e/read-journey-support.ts` holds the scripted agent that finds a
  read with `tool_search` and calls it (`ReadAgent`), and the shop.
- `e2e/reads-<area>.test.ts` asks for the reads of one area in a chat and on the
  page, and a person who may not read the record gets a missing record.
  `e2e/reads-search.test.ts` asks six plain questions for each read
  (`e2e/read-questions/`) and checks that `tool_search` answers with the read.
- `e2e/catalogue.test.ts` reads the catalogue (FND-12) as an owner, an admin, staff and
  a viewer. The registries give the expected ids, so a new read or operation needs no
  change here. A role opens an operation to a press, and only a grant opens it to the
  agent: staff press a step of the roster, and their turn has no tool for it. The gate
  refuses what the catalogue left out: a read and an operation above the role, and a
  read whose capability the person lacks. Each read with no input answers inside the
  view schema of its entry, each entry is inside the size limit, and an input from the
  schema of `discount.create` makes the discount. The artifact is
  `output/plan-230/catalogue.json`.
- `e2e/release-rights-in-chat.test.ts` changes the rights of a shop with SQL, as a
  release patch does, and asks in a chat after the next scheduled run.
- `e2e/chat-found-tools.test.ts` guards the size of an answer: three searches and three
  found reads in one Portal chat, one tool list, and requests that only add to the end.
  `e2e/any-screen-support.ts` holds its shop, which `e2e/chat-any-screen.test.ts` shares.
- `e2e/model-request-support.ts` reads an OpenRouter request for a scripted model: the
  tools that the model can call and the tools that it called, by their own names. A
  found tool is not in `tools` of the request (FND-09), so do not look for it there. A
  script may call it by its own name: Pantry takes both forms.
- `e2e/page-read.test.ts` asks about each page of the Portal from the place that a
  message names, and staff ask in Slack. The agent reads each page with `page_read`, and
  finds each other tool that the page names, or knows its permission.
- `e2e/outside-apps.test.ts` connects the official MCP client to a shop (MCP-01):
  the sign-in, the reads of an operator and a viewer, the words that no tool gives,
  and each end of a connection. `e2e/outside-app-support.ts` holds the app
  (`OutsideApp`), the browser of its person and the client documents of the makers.
  When a new read may leave Pantry, give it an input in the list of step 5.
- `e2e/chat-agent-recipes-suppliers.test.ts` follows the Portal chat agent through
  recipes and suppliers (Plan 81): a prompt for each missing read and capability,
  the exit check of a private chat, a save that the person's page shows, a stale
  edit and a wrong unit refused, and a supplier added, repeated and refused.
- `e2e/mail-inbox-reconnect.test.ts` follows a Gmail mailbox whose sign-in
  Google refuses: the Inbox asks each reader to reconnect it, asks Google one
  time, refuses a viewer's reconnect, and reads mail after the owner's
  reconnect. `e2e/gmail-mailbox-support.ts`
  holds the connected mailbox, its setup and Google's ID token that the mail
  journeys share.
- `e2e/counter-receipt-printer.test.ts` follows the receipt printer and the
  cash drawer of a café counter (Plan 90 Phase 5): a cash sale opens the
  drawer once and prints one receipt, a socket drop during a print prints
  nothing more, a printer with no paper shows the error while the sale stays
  complete, and a viewer is refused. Its socket only carries messages:
  `shop-gateway-adapters.ts` runs the real `shop-gateway answer`, whose
  simulated printer writes the artifact in `output/e2e/shop-gateway/`. It needs `cargo`.
- `e2e/bake-proposal.test.ts` follows the bake proposals of Plan 24 S1. The
  café sells financiers through its QR order path, from the declared morning
  in `scripts/plan-24/counter-day.json`, and Commerce restocks the counter.
  The first fall below the level opens one proposal on a Case with one Slack
  card whose thread resolves to that Case; the sales after it open none. A
  viewer's Slack Reject is refused, the Portal refuses an approval with no
  oven, and a rejection keeps its reason in the Portal and in Slack. A fall
  while a proposal is open waits until that one ends, and one Slack Approve
  decides; a second click changes nothing. A second journey has the Portal
  chat agent propose a bake and a stock level for a person, with no tool that
  approves, and a viewer stays refused. The artifacts are in
  `output/plan-24/`.
- `e2e/cobot-gateway.test.ts` is the exit journey of Plan 24 S3: the Plan 85
  gateway journey with two simulated FR10 cobots and the oven behind the real
  `cobot` adapter. The three found devices wait for a person, a pause and a
  resume reach the controller before their `ack`, a task goes accepted,
  running and completed, a second delivery is `replayed` with one task on the
  controller, a relay restart during a move asks `status` and never submits
  again, a stop and a silent controller get their own `ack`, a controller
  fault reaches the Devices page, and a revoke closes the socket.
  `shop-gateway-adapters.ts` runs `cobot-controller` and `shop-gateway relay`
  for a home; `e2e/cobot-gateway-support.ts` pumps messages between the socket
  and the relay. The artifact is `output/plan-24/cobot-gateway-journey.json`.
  It needs `cargo` and `PANTRY_COBOT_CONTROLLER_BINARY`
  or `MUJOCO_DIR`.
- `e2e/bake-run.test.ts` is the exit journey of Plan 24 S4: one approved bake
  on the server, through the real gateway relay and the controller simulator
  with two cobots and the oven. An operator's Portal approval starts the run;
  it loads with one cobot, bakes and unloads with the other, and no two moves
  hold the oven door. Each task's observed times are its receipts' device
  clocks, and the Portal read is the Organisation Actor's read. The stock does
  not move during the run; a viewer cannot record the check, and an
  operator's check raises the counter stock through Commerce and ends the
  proposal. A second dispatch with the same identity sends nothing, and a
  second delivery on the wire makes no second move. `e2e/bake-support.ts`
  holds the counter shop and the chat helpers of the Plan 24 journeys, and
  `e2e/bake-slack-support.ts` their Slack cards and signed clicks. `e2e/bake-run-support.ts` holds the cobot kitchen of
  the bake run journeys: the counter, the controller simulator, the real
  gateway relay, the three confirmed devices, the kitchen's authority and the
  level. The artifact is `output/plan-24/bake-run-journey.json`. It needs `cargo` and `MUJOCO_DIR`.
- `e2e/bake-shadow.test.ts` is the exit journey of Plan 24 S5: a kitchen is
  in shadow mode until an admin changes it, and an operator and a viewer
  cannot. An approved proposal starts a shadow run. The controller simulator
  runs the bake from its own script on both cobots and the oven; the run
  matches each move to its planned task with the time difference, and a move
  outside the plan stays unmatched. The Platform sends the gateway no task,
  pause, resume, stop or inquiry, the simulator starts no Platform task, and
  the counter stock does not change: a pause and a check are refused. The
  artifact is `output/plan-24/bake-shadow-journey.json`.
- `e2e/bake-faults.test.ts` holds the fault cases of Plan 24 S6, one `it`
  for each outcome, through the real relay and the controller simulator,
  whose `state` counts every move: a duplicate delivery during a move, a
  dropped gateway socket (the run holds, the next hello asks, a person
  settles), stale data (a frozen cobot holds the run while the gateway still
  sends its last clock), a revoke of a cobot (the run holds at once, the
  cobot gets no task), a local emergency stop (a failed task cannot go on; a
  person records where the mould group is and stops), two mould groups and
  one oven door, and a move outside the plan that meets the run's move in the
  door. Artifacts: `output/plan-24/bake-fault-*.json`.
- `e2e/bake-pause.test.ts` follows a run's pause from the Portal, from the
  Pause button of the run's Slack card (a viewer is refused) and from the
  Portal chat agent, and the late unload: the over-bake risk on the Bakes page
  and one message in the proposal's Slack thread. Only a person resumes.
  Artifacts: `output/plan-24/bake-pause-slack.json`,
  `output/plan-24/bake-pause-agent.json` and
  `output/plan-24/bake-late-unload.json`.
- `e2e/bake-approval-gate.test.ts` is the S6 exit check "no move without an
  approval": an open, a rejected and an ended proposal dispatch nothing, from
  the Portal, a replayed request, a viewer or a forged call to the device
  fleet Actor. Artifact: `output/plan-24/bake-approval-gate.json`.
- `e2e/bake-cafe-day.test.ts` is the exit gate of the Plan 24 simulation
  phase: the declared café day `scripts/plan-24/cafe-day.json` runs two times
  from empty stores, in approval mode, with one approval in the Portal and one
  on a Slack card. The Portal read and the Slack record hold every proposal,
  approval, dispatch, receipt and check, and the two days give the same
  outcomes. Artifact: `output/plan-24/cafe-day.json`. Each S6 journey needs
  `cargo` and `MUJOCO_DIR` (or
  `PANTRY_COBOT_CONTROLLER_BINARY`).
- `e2e/sell-outs.test.ts` is the journey of Plan 106 phase 1, and
  `e2e/bake-plan.test.ts` is the journey of phase 2 and the oven line of
  phase 3. `e2e/sell-out-support.ts` holds the pâtisserie that both open. The
  bake plan journey gives the shop five weeks of tomorrow's weekday through
  the fixture Worker's `past_sales_at`, `past_stock_movements` and
  `past_sell_out_asks` scenarios: copies of real QR orders, bakes and
  discards, and asks at past times, in time order. It proves a raise to the
  20% cap (also for a week with no ask), a lower step, a price step at the
  limit, a product on target, the product's own curve, the paid-off line of a
  stored step, the oven load, one deadline card in Slack, Accept and Keep with
  their refusals, and the agent's level card. The artifact is
  `output/plan-106/bake-plan.json`.
- `e2e/merchant-settings-support.ts` holds the log capture, the record reader and the
  evidence writer that `e2e/komoju-account-setup.test.ts` uses.
- `commerce-fixture-worker.ts` runs Commerce's built fixture Worker in
  Miniflare: the production Worker with a deterministic payment gateway, an
  optional fixed clock and named seed scenarios at `/test-fixture`. The E2E
  config binds `COMMERCE` to the same artifact. Tests never import
  Commerce source; seed state through a scenario in
  `services/commerce/tests/fixture-worker/scenarios.ts` and read it over
  HTTP. `pnpm lint:runtime-boundary` refuses a new import of Commerce
  source.
- `*.type-fixtures.ts` use `@ts-expect-error` for invalid domain states that the
  type system must reject.

## Stale-readiness contract

Keep one representative acceptance test for this boundary in
`onboarding-activation.test.ts`. It should prove only these durable guarantees:

1. A canonical activation-relevant configuration change advances the
   configuration fence and invalidates the current readiness assessment.
2. Activation carrying the prior readiness version and hash returns
   `activation_readiness_stale`.
3. Rejection creates no activation attempt or receipt and cannot make the
   organisation active.
4. The latest server projection exposes the new configuration as requiring a
   fresh readiness assessment.

Do not add a fixture for every field that can invalidate readiness. Do not
freeze digest values, SQL row order, support copy, labels, timestamps, or the
complete projection object in this test. Add another stale-readiness case only
when it represents a distinct security boundary that the existing
configuration-fence test cannot exercise.

## Capability and diagnostics boundaries

Keep the capability safety evidence focused on the product boundary: an
unlinked `read_and_propose` organisation may activate, while generated provider-write
tools cannot be enabled or executed. Support-diagnostics reads must preserve
the lifecycle, readiness, activation, attempt, and receipt state they inspect.
Test the policy and enforcement boundary once; do not create one fixture per
provider action or diagnostic field.

## Refactor workflow

Before changing lifecycle, onboarding, provider, or persistence behavior:

1. Read the current applicable spec and the domain type or boundary parser.
2. Run the narrow tests listed below and identify which guarantee each failure
   represents.
3. Classify failures as current contract, incidental implementation detail, or
   obsolete behavior.
4. Preserve current contracts. Replace brittle assertions about incidental
   details. Delete obsolete tests, fixtures, helpers, and snapshots.
5. Prefer one end-to-end boundary assertion over several near-duplicate unit
   fixtures.
6. Assert outcomes visible at a domain or API boundary. Inspect internal rows
   only for safety properties such as absence of an attempt, receipt, grant, or
   credential generation.
7. Keep fixtures local and minimal. Avoid shared “world” fixtures with hidden
   lifecycle transitions.
8. Use type fixtures for compile-time invalid states and runtime tests for
   untrusted-input parsing or persistence behavior.

After context compaction or when inheriting a partially completed agent task,
re-read this file, the relevant spec, and the implementation before treating a
test expectation as authoritative. A passing historical test is evidence that
an old behavior existed; it does not establish that the behavior is still
intended.

## Commands

For activation or readiness changes:

```bash
pnpm --filter @kiji-kinetics/platform exec vitest run \
  tests/onboarding-activation.test.ts \
  tests/onboarding/safety.test.ts \
  tests/onboarding-projection.test.ts
```

For the onboarding lifecycle closure gate:

```bash
pnpm --filter @kiji-kinetics/platform test:onboarding-closure
pnpm --filter @kiji-kinetics/platform check:test-types
```

Run the full edge suite when changing shared domain types, boundary parsers,
schemas, migrations, control routing, generated artifacts, or configuration:

```bash
pnpm --filter @kiji-kinetics/platform test
pnpm --filter @kiji-kinetics/platform check:types
```
