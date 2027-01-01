# COM-05 — Merchant operations

Merchant operations are the daily commerce work of a shop in Kiji Pantry. A person or a
Sous Chef agent proposes a commerce change. An owner or an admin approves it, and the
selected commerce system runs it and returns a receipt. The outcome goes back to the
Case that asked. Home shows the approvals and the recent activity. The Agents page
configures the agents of an Organisation: areas, definitions, skills, installations,
triggers and limits. Sous Chef answers merchant questions, and it gives an on-demand
brief of failed payments and delayed orders. Purchasing keeps suppliers and a
replenishment queue for low stock. The export catalog places products, such as four
flavored cookie boxes, on the shipping storefront.

## What it does

### Governed actions

Each change names the exact record and the revision that it expects. A new production
request expects revision 0 (`kitchen/contract/stock-action.ts`). The action ledger of `OrganisationActor` holds
the change (FND-06). The kinds are in `CommerceActionRequest`
(`areas/commerce/server/action-model.ts`):

| Kind                                                       | Who proposes                                                  | Runs at             | Slack approval |
| ---------------------------------------------------------- | ------------------------------------------------------------- | ------------------- | -------------- |
| `publish_catalog_listing`                                  | The control route, `commerce_propose_action`                  | Engine              | Yes            |
| `update_product_description`                               | Portal (FND-10), `commerce_propose_action`                    | Engine              | Yes            |
| `cancel_order`                                             | Portal, `commerce_propose_action`                             | Engine              | No             |
| `attach_tracking`                                          | Portal (a tracking batch), `commerce_propose_action`          | Engine              | Yes            |
| `adjust_offer_price`                                       | The control route, `commerce_propose_action`                  | Engine              | Yes            |
| `publish_cafe_menu`                                        | Nobody since the operation `cafe_menu.publish` (CAFE-01)      | Engine (CAFE-01)    | No             |
| `change_menu_price`                                        | Nobody since the operation `menu_item_price.change` (CAFE-01) | Engine (CAFE-01)    | Yes            |
| `refund_order`                                             | `commerce_propose_refund`                                     | Engine (COM-04)     | No             |
| `change_checkout_payment_routes`                           | `commerce_propose_payment_routes`                             | Engine (COM-04)     | No             |
| `change_checkout_design`                                   | `commerce_propose_checkout_design`                            | Engine (COM-04)     | No             |
| `stock_operation`                                          | Nobody (see the text below)                                   | Engine              | No             |
| `submit_supplier_payout`, `resume_supplier_payout_funding` | The control route                                             | The payout provider | No             |

The first five kinds are the governed actions. They are engine actions, as all the
other kinds except the payout kinds are (`engine-action.ts`): Pantry reads their records
from the engine and never from the read copy (COM-03).

`POST …/commerce/actions` accepts the first five kinds and the two payout kinds. No
Portal page sends `publish_catalog_listing`, `adjust_offer_price` or a payout kind;
the Portal only shows them. The route refuses the other kinds with
`commerce_action_path_invalid`, so only an agent proposes them. No agent tool proposes
a payout. "Engine" is the commerce engine of Kiji Checkout. No tool proposes a
`stock_operation` any more. A new production request, the advance of a production
request and a purchase request update are the operations `production_request.create`,
`production_request.advance` and `purchase_request.update`. A delivery, a count and an
adjustment are the operations `stock.receive`, `stock.count` and `stock.adjust`
(FND-12, COM-03). Nobody proposes one of these six changes to the ledger. The ledger
still shows and runs a `stock_operation` entry from before the operations
(`kitchen/contract/stock-action.ts`, `stock-action-execution.ts`), and a bake run still
counts the counter stock with the same engine command (COM-01).

"Slack approval" is `SLACK_APPROVABLE_ACTION_KINDS`. A Slack Approve makes approval
evidence of kind `slack_verified_link`, and the ledger refuses that evidence for a kind
with "No". For such a kind, the Slack card has only **Review in Portal**, and a Slack
Decline is refused too.

### The price of a product

`product_price.change` is the operation of a product price (FND-12). It is no governed
action: the Products page and the agent tool `product_price_change` pass the same gate.

- An owner or an admin asks for it. The page changes the price at once, because the
  press of that person is the decision.
- For an agent, the change waits on a card with the price of today and the new price. An
  owner or an admin confirms it, and it can be another person than the one who asked. If
  the price changed in between, nothing runs and the card shows the price of now.
- The input names the product, and the variant when the product has more than one on
  sale. The refusal of a product with more variants lists them.
- A product that has the price already gets no write.
- The name and the description have their own operation, `product.edit` (see "The
  products of the Products page").
- An operator's agent still proposes `adjust_offer_price`, inside the allowance that an
  owner or an admin gave.

### The products of the Products page

Three more operations change a product (FND-12). The Products page and the agent pass
the same gate, with the capability `commerce.product.change`. An owner or an admin asks
for each one. The route `POST …/commerce/products/{edit,status,delete}` is gone.

| Operation            | Level | What it does                                                      | Undo                         |
| -------------------- | ----: | ----------------------------------------------------------------- | ---------------------------- |
| `product.edit`       |     2 | Changes the name, the description, or both                        | Final                        |
| `product.status_set` |     3 | Archives a product, or puts an archived product on sale again     | Itself, with the other state |
| `product.delete`     |     3 | Deletes a product and its prices. Commerce keeps a product in use | Final                        |

- The input names the product by its id from `inventory_read`. A page also gives the
  revision that it read: another revision answers 409 `product_changed`.
- A product with one variant shows the name of the variant as its own. So the variant
  that has the name of the product gets the new name too. The variant comes first: a
  second run after a lost answer then still finds it.
- A part that the product has already gets no write.
- For an agent, a new text waits on a card of the person who asked. The name and the
  description are text of a person: the card shows them, and the agent gets the card
  without them. An archive, a restore and a delete wait for an owner or an admin.
- Commerce refuses the delete of a product with order history or on the published menu.
  The answer is 409 `product_refused` with the reason in `detail`, and no card waits
  for it. The page says to archive the product.
- A draft product has no status change here, because the page has no draft.
- **The photos of a product.** `product_photos.arrange` gives the photos a new order,
  with the whole list of the photo ids: buyers see the first photo as the picture of
  the product. A photo that the list leaves out is no longer a photo of the product,
  and it stays in the library. The step is level 2, for an admin or the owner, with
  the capability `commerce.product.change`: a press on the product page is the
  decision, and the agent gets a card that names the product, the number of photos and
  the new order by the places of before. Its undo is the order of before. An order
  from an older view answers 409 `product_photos_changed`, and a photo that the library
  does not hold 422 `product_photo_unknown`. The read `product_photos.read` gives each
  member the photos of one product in their order: the id, the text that describes the
  picture and the variants. A new photo keeps its route
  (`…/commerce/products/photos/add`), because a person chooses a file on a screen.
- The journey `e2e/product-operations.test.ts` makes each of the three changes from the
  page and through the agent (`output/operations/product-operations.json`).
  `e2e/product-photos.test.ts` orders and removes photos from the page, and
  `e2e/product-description-draft-operation.test.ts` orders them through the agent.

One more kind, `patch_commerce_list_entry` (verb `commerce.list_entry.patch`), is not
in `CommerceActionRequest`. `POST …/commerce/list-entries/:id/patch` makes it when the
Organisation policy requires approval for that verb, and answers 202. It goes through
the same approval and `execute` routes.

1. **Propose.** A Portal proposal makes the Case `case_merchant_action_<digest>`. An
   agent proposal goes to the Case of its turn (`actors/harness-commerce-proposal.ts`).
   The Case accepts it, and the ledger stores it as `proposed`. A governed proposal
   reads the engine snapshot through `@kiji-kinetics/commerce-client`
   (`governed-action-targets.ts`). Each record that it names must exist at the
   revision of the request. If not, the route answers 404
   `commerce_action_record_missing` or 409 `commerce_action_revision_stale`. Sous Chef
   can name only the records that it read in its Case.
2. **Wait.** The Case waits on the approval and refuses a new trigger
   (`case_waiting_for_approval`). An agent proposal in a Slack-bound Case posts a card.
   A Portal proposal posts no card, and its Case has no Slack binding, so a shop with
   no Slack can propose too.
3. **Decide.** An owner or an admin approves, and the entry is `signed` (FND-06). A
   rejection (`{ "reason": "merchant_declined" }`) makes it `rejected`. The person who
   proposed a payout destination may not approve a payout to it
   (`supplier_payout_approver_forbidden`). When a new account of a supplier becomes
   active, the old account retires. A payout to the old account that still waits for
   approval becomes `cancelled`, its money goes back to the payable, and the answer
   names it in `cancelledPayoutIds`. If that release fails, the account does not change
   (409 `supplier_destination_payout_not_released`), and a new try continues. A payout
   that was approved while the old account was active still goes to that account. A
   payout to an account that was never active is refused (409
   `supplier_payout_destination_not_active`).
4. **Run.** The Portal calls `POST …/execute`. A Slack Approve signs and runs in one
   click. A changed record gives 409 `commerce_action_revision_stale` or
   `commerce_action_authority_rebase_required`, and the person proposes again. For an
   engine action, the engine checks the signed revisions at commit and refuses a
   changed record with `stale_resource_revision` or `stale_merchant_revision`. A
   cancellation checks only its order, payment and fulfillment, so another change in
   the shop between the proposal and the run does not refuse it. A proposal to cancel
   an order that was handed over, is cancelled, has a refund that is not complete, or
   still holds money and has a made item answers 409
   `commerce_action_order_handed_over`, `commerce_action_order_cancelled`,
   `commerce_action_order_refund_incomplete` or
   `commerce_action_order_has_prepared_lines`, and the agent gets the same reason in
   words. The Register's "Cancel sale" sends the same proposal for a counter sale.
5. **Settle.** A receipt makes the entry `confirmed`, `failed` or `indeterminate`. A
   payout run records only `confirmed` or `failed`. The receipt of an engine action
   comes from the answer of the engine: the command receipt, or at a reconcile the
   receipt under the idempotency key of the action. An `indeterminate` run answers 503,
   and Pantry does not retry it by itself. **Reconcile approved change** calls
   `execute` again.
6. **Report.** The Case gets one outcome: `provider_receipt`, `merchant_rejection` or
   `execution_failure`, as the output `output_commerce_<nonce>`.
   The agent that proposed the change learns the outcome too: see "The follow-up
   turn" below.
   `deliverCommerceCaseOutput` checks the authority and the flow binding again, then
   the Connector posts it to the Case binding. A Portal proposal's outcome is not a
   Case answer: `portal-action-notice.ts` posts it to the operations channel as one
   notice, as the Slack receipt of a paid order goes there. The notice holds only the
   typed facts of the ledger (the change, the refund way and amount, "Approved in the
   Portal" and the time); no model text and no free text of a person. A confirmed or
   failed change gets a notice; a decline gets none. A shop with no operations channel
   gets none. `commerce_action_notice` keeps what the last try came to (`sent`,
   `waiting` or `refused` with Slack's reason). A notice that Slack refused goes out
   under a new delivery id at the next try, because the Connector keeps a refusal for
   good; the channel still gets one message in all.

An entry expires 15 minutes after the proposal if it is still `proposed`,
`approval_requested` or `signed`. So **Apply change** must run within 15 minutes. An
`executing` entry whose 5-minute lease ends becomes `indeterminate` at the alarm.

### The follow-up turn

An agent that proposed a change learns what happened to its approval card. The
chat of the Case gets one agent turn, for the person who asked, with one of four
results: the change is applied (`provider_receipt`), the change failed
(`execution_failure`), a person rejected it (`merchant_rejection`), or the card
expired with no decision. A person's own proposal in the Portal gets no turn.

- **Who starts it.** The Case actor (`startApprovalFollowUp`), when it accepts an
  outcome, and when its read of the ledger finds an expired card or a rejection.
  The read at the alarm and the read after a route's decision start the turn. The
  read at the admission of a person's message starts none: that person's turn runs
  then. The Case calls the part `approvalFollowUp` (`CaseParts`), which the Worker
  gives: a Case with a Slack thread answers there, any other Case in its Portal chat.
- **The input.** Fixed platform text (`approvalFollowUpText`) with the result, the
  kind of the proposed action, the proposal identifier and the action nonce. A turn
  of a Portal chat runs in a new Session and reads no earlier tool call (FND-03), so
  the input names what the agent proposed. It holds no data of the change, which
  keeps the label of the turn that read it: the agent reads the changed record again
  with its tools, and it finds the person's request in the earlier messages of the
  chat. The prompt of a Portal chat also holds the agent's action record (FND-09), whose
  line of the card still says `staged`; the input says that its result is the state
  now. The agent tells the person the result and continues the task if a step is
  left. The person still decides each change: the agent only learns the outcome
  (FND-09).
- **A second card.** A chat holds one approval card at a time. A second proposal
  while a card waits is refused in words that the agent can act on, and the agent
  does not try again.
- **One turn for one card.** The identifier of the turn derives from the action
  nonce (`approvalFollowUpId`). A repeated outcome call, a second ledger read and a
  late click start no second turn.
- **Slack.** The proposing turn keeps its command at the Connector
  (`keepSlackTurnCommand`, the store of a permission request). The outcome queues
  Case work with the event prefix `outcome_`, due now. Its requester's authority is
  read again when it runs, as for each deferred work item, and a requester who left
  gets no turn. It never steers a running turn: it waits and runs after it. The
  agent's answer is one new message in the thread.
- **Portal chat.** The chat of the proposing turn (`session_turn_access`) gets one
  queued input under the sign-in of that turn and runs it at once
  (`startConversationApprovalFollowUp`). Only a chat at rest takes it: a chat that
  works, or that waits for the person after a failed turn or for a permission, gets
  no turn. A sign-in that ended gets none either. A person can retry a follow-up
  turn that failed. The chat shows the input as a note ("The approval card was approved, and
  the change is applied."), not as a message of the person. A person cannot send a
  request with the identifier of a follow-up turn.
- **Limits.** A failure to start the turn is logged
  (`case.approval_follow_up_failed`) and not tried again: the outcome stands, and
  the agent learns it when a person writes. An approved change that nobody runs
  before it expires gets no turn. An entity plane action and a supplier payout
  report no Case outcome, so they get none.
- **Cost.** No timer and no poll. One decided card costs one Connector or D1 write
  and one agent turn. An Organisation with no decided card pays nothing.

The Case wait (`CASE_APPROVAL_WAIT_MACHINE`) does not decide by itself. The Case alarm
reads the ledger each minute for the first 10 minutes of a wait, then each 15
minutes (`actors/case-alarm.ts`). An `expired` entry makes the wait `lapsed`, and the
Case opens again.

### Approvals and activity on Home

The old Operations page is retired: its path opens Home. Home has the section
**Approvals and activity** (`OperationsPage` in `areas/organisation/ui/pages/automation.tsx`):

- **Commerce exceptions** (`CommerceExceptionWorkbench`): a shipment with a label and a
  tracking number, whose fulfillment is still `requested` and has an `expected_by`
  date. Items sort by that date. A person selects 1 to 50 items. Pantry freezes them
  as `tracking_batch_<sha256>` and sends one `attach_tracking` proposal for each.
- **Approvals**: entries in `proposed`, `approval_requested`, `signed`, `failed` and
  `indeterminate`.
- **Recent activity**: at most 8 entries in `executing`, `confirmed` or `rejected`.
- **Expired proposals**: a closed group, with a count.

Home reads the 50 newest ledger entries of all kinds and keeps the commerce ones. So an
older pending approval can drop off Home.

The detail panel (`CommerceActionStatus`) shows **Apply change** for a `signed` entry
and **Reconcile approved change** for an `indeterminate` entry. The read and the run of
an action answer `slack_notice`. When the notice went out, one quiet line says so. When
it did not, the panel says why and what to fix (invite the app to the channel, choose a
channel, connect Slack again, or wait one minute), with **Send the Slack notice
again**. That button runs `execute` again: a decided change is not run twice, and only
the notice is sent.

Decision (2026-12-09, after the first Portal cancellation in production): before this,
a Portal proposal's outcome went to the operations channel through the Case's
conversation exit. The flow check refuses a Portal (`control`) authority for a Slack
conversation (`case_flow_destination_invalid`), so no Portal outcome ever reached
Slack, and the panel showed **Retry Slack notification** after every decided change.
Plan 16 meant the outcome to reach the configured Slack destination once, so the
notice now goes as an operations notice of typed facts. A Slack card links to `…/operations?commerceAction=<nonce>`,
and the Portal opens that action on Home. A Portal chat shows it as a card.

### Agents and their configuration

The Agents page (`/portal/<org>/<workspace>/agents`, `pages/agent-console.tsx`) lists
the agents and their recent work. An agent detail shows the name, the state, the role
and the job at the top, then Suggested changes, Instructions, Skills, Tools and access,
Triggers, **Run now** and Limits as sections of one column. `?view=schedules` shows the
runs of each scheduled agent, one lane for each agent. The key above the lanes names
only what no lane says: a person, a planned run and a side Case. Workspace settings
holds **Operational areas**, and the Skills tab of Knowledge lists the skills.

| Record                        | Meaning                                                                                          |
| ----------------------------- | ------------------------------------------------------------------------------------------------ |
| Operational area              | A responsibility, for example merchant operations. `active` or `archived`                        |
| Responsibility scope          | What an area covers: an entity type, a relationship, a list, a list entry or a saved selector    |
| Agent definition and revision | Role, purpose, instructions, requested capabilities, skill references, a SHA-256 digest          |
| Skill and revision            | A Markdown body, `ordinary` or `sensitive`. A binding attaches a skill revision to an area       |
| Installation                  | One exact definition revision with its granted capabilities. `active`, `suspended` or `archived` |
| Area assignment               | One installation in one area, with a responsibility and scopes                                   |
| Cue binding                   | The installation and instructions for one cue source and event type                              |
| Schedule binding              | An `hourly` window at a minute, or a `daily` or `weekly` window at a time in a time zone         |
| Governance                    | A token cap for each session of the installation                                                 |
| Configuration proposal        | New instructions or skill Markdown from an installation, `open`, `accepted` or `dismissed`       |
| Case assignment pin           | The exact definition revision, policy revision, skills, grants and token cap of one assignment   |

- A revision is never changed. Publish needs the current revision as
  `expectedRevision` and adds the next one. Publish does not change what an
  installation runs. Only `activate_agent_definition_revision` moves it.
- An installation may hold only capabilities that its definition revision requests.
  Publish accepts any requested capabilities. Activation refuses a revision that
  requests a capability that the installation does not hold (`agent_operation_invalid`,
  field `grantedCapabilities`).
- At cue admission, `resolveCueAutomation` (`data/agent-operations/automation.ts`)
  finds the enabled binding and its active installation. A commerce
  `entity_plane_changed` cue matches a binding only when the event matches one of its
  published scopes. Each new assignment gets one pin. A pin takes the skills of the
  definition and the skills bound to its areas. Later turns keep the pinned profile.
  With no matched binding, the cue opens an unpinned Case (FND-03).
- A scheduled run and a manual run also write a pin. A manual run pins only the
  skills of the definition.
- The token cap of an installation can only lower the workspace AI budget (FND-06).
  With no cap, the workspace budget applies.

Each change of an agent, an area, a skill, a trigger or a limit is an operation
(FND-12, `areas/organisation/server/operations/agents.ts`, `agent-areas.ts`,
`agent-skills.ts`, `agent-triggers.ts` and `agent-proposals.ts`). The pages and Sous
Chef are callers of the same 17 operations, with the capability
`organisation.agent.manage` and the role admin. `agentChange` in `agent-change.ts`
gives each one its lookup, its refusals and its run through
`data/agent-operation-runner.ts`.

- **Names.** An input names an agent, an area or a skill by its name or by its id. The
  case of the letters does not matter. An agent at work can be named by its
  installation too. A name that two records share is refused (`name_not_clear`), and a
  new record cannot take a name that is in use (`name_taken`). The same record a second
  time changes nothing.
- **Permissions.** An agent gets a permission only through a level 4 step, which asks a
  person to sign in again. `agent.permissions_set` makes a version that asks for other
  permissions, and `agent.start_with_permissions` puts an agent to work with what its
  version asks for. The card names each new permission in words. `agent.change`,
  `agent.start` and `agent.version_use` refuse a permission that the agent does not have
  (`permission_is_new`).
- **Triggers.** `agent_schedule.set` takes `every` (`hour`, `day` or `week`), the time and
  the time zone. With no time zone it takes the one of the shop hours, and a shop with no
  hours is refused (`time_zone_missing`). A trigger watches the published records of the
  area, and an area with none is refused (`area_has_no_records`).
- **Run now.** `agent.run_now` is level 2, because a run that started has no exact undo.
  The run belongs to the member who asked, in the Portal and in Slack, so it goes on when
  that person signs out.
- **Reads.** `agents.read` gives the agents, the areas with their records, and the skills.
  `agent.read` gives one agent with its whole instructions, its places, its versions and
  its open suggestions. `agent_skill.read` gives one skill with its text, and no text for
  a `sensitive` skill (ORG-01).

The setup of a mailbox (INB-01) still sends three commands to `POST operations`:
`create_area`, `create_agent_definition` with no requested permission, and
`install_agent` with no granted permission. The route refuses each other command
(`agent_operation_invalid`).

Some changes wait as an `operator_configuration_draft`, not as an operation and not as a
configuration proposal record. `configuration_propose` stages a price allowance. Other
tools stage a device command, a workflow change, a Jev switch, a hand bake or a step of
the books. Only the person who asked confirms a draft, in the chat or in Slack. In a
Portal chat, each change needs an admin, except the changes of `isStaffDraft`, which an
operator confirms too. In Slack, each change needs an admin. Each change has its own
applier (`data/operator-configuration-draft.ts`).

A Case holds one draft that waits. A new draft cancels the draft that waited, so that
an earlier reading of a request cannot be confirmed. The result of the tool names the
draft that it replaced (`replaced`: its id, and its summary when the same person asked
for it), so that the agent does not tell the person that two cards wait. The same change
a second time returns the draft that waits, with its own id, and replaces nothing. A
draft that timed out is not one that waits: the same change then gets a new draft.

A confirmed draft settles only when its outcome is known. If the ledger
(`books_unavailable`) or the commerce engine (`commerce_unavailable`) does not answer,
the draft stays `confirmed`, and the next confirmation finishes the same change one time.
A price allowance ends as a refusal when the shop has no connection to Commerce
(`commerce_not_connected`) or when Commerce answers that it does not take the change, for
example for an offer that is gone.

### Sous Chef, the merchant agent

`installMerchantAgent` (`data/merchant-agent-preset.ts`) installs Sous Chef with
ordinary commands: the area "Merchant operations", one definition, one installation
and the skills `performance_insights`, `catalog_listings`, `inventory_operations` and
`pricing_and_promotions`. A second call completes a half-made install. No route calls
it: the journeys install Sous Chef with it, and a person can make the same agent on
the Agent page. The role is `merchant_operator`, and the only grant is
`commerce.entity_plane.context`. The ids keep the old name, for example
`installation_urk_<suffix>`.

**The order attention brief.** A person asks Sous Chef which orders need attention. The
instructions (`data/merchant-agent-skills.ts`) tell Sous Chef to:

- Find candidates with `payment_failures` and `fulfillment_exceptions`. Read
  `lifecycle`, `order_id` and `expected_by`, and join each payment to its order.
- Raise a failed payment only when the order still needs payment, after a check of
  later payments and cancellations. Group repeated failures of one order. List an
  unlinked payment apart. Never call a failure lost revenue.
- Call an order overdue only when `expected_by` has passed in UTC and the work is not
  complete. A delivery exception needs attention with no deadline.
- Put the most urgent item first, with the order reference, the reason, the time, the
  freshness and the next manual step. Give a record link when one is available, else the
  record reference. Never invent a URL.
- Read again at each request, so a resolved problem goes. The brief is advice only.

**Orders that need review (Plan 98).** `orders_review_read` gives the list of Orders ›
Needs review: the captures that placed no order and the open disputes. It records each
capture as observed at its revision. `commerce_propose_capture_resolution` proposes
`refunded` or `placed_by_hand` for a capture that the session read, and
`commerce_propose_provider_refund` proposes the record of a refund that staff made in
KOMOJU's dashboard, for an order that the session read. Each proposal plans the change
as the Orders page does (`actors/harness-order-review.ts`) and waits for an owner or admin
approval with a step-up. The `payment_failures` report still counts `payment` records in
`failed`; a declined Kiji Checkout payment is in `payments_read`.

**Payment routes (Plan 98).** `commerce_payment_routes_read` gives what the Checkout
page shows: each storefront's live profile, the payment account of each method, and the
shop's payment accounts with their methods. A viewer may read it; Slack and the Portal
chat still refuse a viewer's request before a turn. `commerce_propose_payment_routes`
needs an admin or owner at the call and proposes `change_checkout_payment_routes`
(`checkout-routes-action.ts`). The approved action creates a new profile
`checkout_routes_<digest of the nonce>` from the live revision with the new routes,
publishes it and activates it on the storefront, with the payment check of the Checkout
page. A storefront whose live profile changed after the proposal is refused. A second
run finds the profile of the first and goes on; the receipt has the kind
`checkout_profile`.

**Checkout design (Plan 170).** `commerce_payment_routes_read` also gives the design of
each storefront's checkout page. `commerce_propose_checkout_design` proposes
`change_checkout_design` (`checkout-design-action.ts`) with the rules above, and its
profile is `checkout_design_<digest of the nonce>`. Both changes run through
`checkout-profile-change.ts`. The checkout builder of the Portal (COM-04) publishes a
design without an approval, because an owner or an admin does it on the page: it sends
the operations `checkout_profile.create`, `.publish` and `.activate` (FND-12). The last
two are for people only, so these proposals stay the agent's way to the live checkout.

**Pantry's webhook.** The engine posts the shop's events to Pantry through the
subscription `pantry` (`webhooks.ts`, engine spec section 18). Refactor 19 step 8 removed
the Webhooks page, the site lists of the Checkout page and their actions
`change_webhook_subscription` and `change_storefront_site_origins`: they served the
shop's own systems and sites outside Kiji. An old ledger action of these kinds no longer
renders.

`engine-action.ts` lists the engine actions: their authority is the commerce system,
and Pantry reads no commerce projection for them.

**Reports.** `commerce_merchant_report` (COM-03) runs a report that
`commerce/entity-plane/merchant-reports.ts` defines. `merchant-report-runner.ts` runs
the graph reports: `open_orders` selects orders that are not `fulfilled` or
`cancelled`, `payment_failures` selects payments in `failed`, and
`fulfillment_exceptions` shipments in `delivery_exception`. A graph report gives a
count and at most 25 records, in no order. `low_stock_exposure`
(`stock-shortage-report.ts`) reads the commerce stock snapshot and gives the count and
at most 25 items that are `low` or `out`. A report with records says when the list is
cut. `product_sales` (`product-sales-report.ts`) gives a sales report for 7 days, with
no count and no record list. `low_stock_exposure` and `product_sales` are `unavailable`
unless the commerce system is Kiji Checkout (`builtin_commerce`). If the count and the
records come from different merchant revisions, the answer is `unavailable` with
`consistent_merchant_snapshot`. Then Sous Chef reads again within its budget, or says
that no consistent answer is available. A source with no freshness gives the freshness
`unavailable`.

### Purchasing

The Purchasing page (`/portal/<org>/<workspace>/suppliers`, title "Purchasing", Kitchen
group) has three tabs: Supplier orders (the Replenishment Queue list), Suppliers (the
Supplier Directory list) and Supplier payments. The Portal names the tabs itself; the
published list names stay. Add supplier and Recheck stock sit at the end of the tab row.
**Add supplier** opens a drawer. What a person typed stays when the drawer closes, until
the supplier is saved.
The Supplier payments tab shows a count and a mark when a payout or a bank record that
does not match waits on someone. The
queue is a board view shown as one list: lane filters with counts, one row for each
entry (the item, its supplier, the amount, the due day, the owner and the lane), and a
side drawer with the card facts, the lane select and the order fields. The Supplier
Directory is the table of its list (`CrmTable`): the supplier, then a column for each
directory field (contact, email, phone, lead time, minimum order and its unit, notes),
with a sort on each column, the first column pinned, a resize handle and a Calculate
footer on each column, and the count of records. The table spans the page under the
tab row, as on Products and Orders. A view of the directory adds Display options for
an admin. The supplier's name opens its record page. A cell does not change in the
table: only a status column takes a select, and the directory has none. The supplier's
record page shows, in this order: Ordering (lead time, minimum order, notes), its open
queue requests, the items that it supplies (each row opens the item), Company
(contact, email, phone, legal name, country and invoice registration number) and
Activity. Each group of facts is
one framed list of label and value rows, and each list is framed too; an empty fact
shows "—". The Portal reads the directory and the queue for the record page, because
the record read carries no list entry. Back to Purchasing opens the Supplier Directory
tab (`?tab=supplier_directory`). The engine
keeps entity-plane lists in the preset `purchasing`. A supplier is a `trade_partner`
with a `supplier_directory` entry: contacts, lead time, minimum order, notes and the
invoice registration number. `supplier_inventory_item` links it to each item that it
supplies. `supply_cost_terms` holds its pack prices (KIT-04).

The invoice registration number (the "T-number", 適格請求書発行事業者登録番号) is
the optional attribute `invoice_registration_number` of revision 2 of the
`supplier_directory` list (Plan 110 phase 3). It is not a SQL column.

- The form is "T" and 13 digits. `normalizeInvoiceRegistrationNumber`
  (`@kiji-kinetics/control-api`) is the one check. It takes full-width characters,
  a lower-case "t", spaces and hyphens, and it gives the plain form, such as
  `T1234567890123`. An empty text or null clears the number. Any other text is
  refused with `invoice_registration_number_invalid`.
- Pantry checks the form only. It does not ask the National Tax Agency if the
  number exists.
- An admin sets or clears the number in place on the record page (Edit, then Save).
  The **Add supplier** drawer also takes it.
- A shop that published revision 1 of the directory gets revision 2 at the next
  publication of the preset: on **Activate purchasing**, or before the first write
  of a T-number. The entries keep revision 1 until a change moves them to
  revision 2. A read of revision 1 shows no number and writes nothing.
- The Books read the number of a supplier, or of each supplier for a picker,
  through `readSupplierInvoiceIdentity` and `readSupplierInvoiceIdentities` of
  `areas/kitchen/server/purchasing/supplier-invoice-registration.ts`.

**Manage purchasing** (`commerce.purchasing.manage`) is a separate grant.
A role alone does not allow changes. The server checks the grant for the member
before a purchase or supplier change on the page or in chat. This includes a change
of board lane, a list entry update and a change to the purchasing view.
The page uses `canManagePurchasing` from the published resources response to
show the controls. Members without the grant can still read the lists.
The existing role requirements below also apply. Inventory receipts, automatic
stock reconciliation and supplier payments keep their own rules.

1. An admin activates Purchasing: the operation `purchasing.activate` (FND-12), which
   the agent has on a card. An operator adds a supplier, or an agent uses
   `supplier_create`: both are the operation `supplier.create` (see "The two
   operations of the directory" below). A supplier email becomes an operational
   contact, so Sous Chef can draft an email to it that a person approves
   (`email_operational_propose`).
2. A reconcile runs after activation, after a new supplier, on **Recheck stock** and
   after a delivery that changes stock. It opens an entry in `replenishment_queue` when
   an active `threshold` policy is below its reorder point and exactly one active
   supplier supplies the item. One policy has at most one open entry.
3. The entry starts in `needs_review`, with the available, reorder, target and required
   quantities. An operator records the owner, the expected delivery and notes, and the
   Portal makes the request id `pr-<entryId>`. The entry is `requested`, or `expected`
   with a date. An agent makes the same change with the operation
   `purchase_request.update` (FND-12).
4. A stock receipt names the entry and its revision (`commerce.receive-inventory.v3`).
   The next reconcile sums the linked receipts and sets `partial`, `received` or `late`.
   A person's board move can also set one of these states, if the expected delivery
   and the receipts allow it.

`PURCHASE_REQUEST_MACHINE` (`packages/commerce-contracts/src/commerce-machines.ts`):

| Event          | From                                    | To                                            |
| -------------- | --------------------------------------- | --------------------------------------------- |
| `request`      | `needs_review`                          | `requested`                                   |
| `expect`       | `needs_review`, `requested`, `late`     | `expected`, if the date has not passed        |
| `run_late`     | `needs_review`, `requested`, `expected` | `late`, if the date passed with no receipt    |
| `receive_part` | Each state except `received`            | `partial`, if receipts are below the quantity |
| `receive`      | Each state except `received`            | `received`, if receipts cover the quantity    |

`received` is the end. The board hides it. A receipt for an entry that receipts already
cover is refused (`resource_relationship_invalid`).

### The export catalog

`POST /v1/admin/merchants/:merchantId/channel-listings`
(`commerce.place-channel-listing.v1`, scope `catalog:write`) puts a new product, a new
variant or an existing variant on a sales channel, with one new offer. A new variant
needs a direct consumption plan that commits on `fulfillment_completed`. On a shipping
channel, the plan needs a `packaging` item, and the variant needs a `physical` shipping
specification for the active profile. One variant has one offer on each channel, so it
can be on the café and export channels at the same time.

`services/commerce/scripts/configure-plan23-flavored-catalog.ts` places four boxes on
`channel_cookie_store_sg`, beside the assorted box. `seed-local-commerce.ts` runs it:

| Box                                   | Price     | Weight  | Customs description                        |
| ------------------------------------- | --------- | ------- | ------------------------------------------ |
| Black sesame (`variant_sesame_box_6`) | JPY 3,600 | 1,250 g | Six black sesame cookies in one retail box |
| Ginger (`variant_ginger_box_6`)       | JPY 3,600 | 1,220 g | Six ginger cookies in one retail box       |
| Taro (`variant_taro_box_6`)           | JPY 3,800 | 1,240 g | Six taro cookies in one retail box         |
| Matcha (`variant_matcha_box_6`)       | JPY 4,200 | 1,210 g | Six matcha cookies in one retail box       |

Each box is 280 × 220 × 100 mm, origin JP, HS code `190531`, on
`shipping_profile_jp_sg`. Its plan uses one box and one `inventory_shipping_carton` at
`location_tokyo_fulfillment`. Its item is lot-tracked with an expiry, with 10 boxes of
opening stock. The script does nothing when the catalog is complete.

The shipping storefront (`/store/shipping`, `apps/storefront/src/storefront.tsx`) shows
one card for each listing. A sold-out box shows "Sold out", and its quantity cannot go
above 0. Each box also needs one `inventory_shipping_carton` in stock
(`checkout-planning.ts`). So the other boxes stay on sale only while cartons remain.
The checkout takes more than one line (COM-04).

## Contracts

- **OrganisationActor SQLite:** `action_ledger` (`actors/action-ledger.ts`, FND-06).
  **Case SQLite** (`actors/case-schema.ts`): `case_commerce_proposal` and
  `case_commerce_approval`.
- **Regional D1** (`workers/platform/migrations-regional/0001_current_schema.sql`):
  `operational_area`, `agent_responsibility_scope`, `agent_definition`,
  `agent_definition_revision`, `agent_installation`, `agent_area_assignment`, `skill`,
  `skill_revision`, `skill_binding`, `cue_binding`, `schedule_binding`,
  `schedule_dispatch_receipt`, `agent_installation_governance`,
  `agent_configuration_proposal`, `case_assignment_pin` and
  `operator_configuration_draft`.
- **Engine** (`services/commerce/src/plugins/purchasing/`): the preset, the
  reconcile and the receipt check. The routes `…/entity-plane/purchasing-preset` and
  `…/purchasing-reconcile` need `entity_plane:write`. The public ids are in
  `packages/commerce-contracts/src/entity-plane-purchasing.ts`.
- **Main files** in `workers/platform/src/`: `action-model.ts`, `actions.ts`,
  `provider-execution.ts`, `case-*.ts`, `operations-workbench.ts` and `purchasing/`
  in `commerce/`; `data/agent-operations/`; `slack/commerce-approval.ts`. The Portal
  shapes are in `@kiji-kinetics/commerce-control-api` (`portal/commerce-actions.ts`).

The control routes are under `/v1/control/organisations/:id/`. An "admin" route also
admits an owner.

| Route                                                             | Role     | Purpose                                                                     |
| ----------------------------------------------------------------- | -------- | --------------------------------------------------------------------------- |
| `GET commerce/actions/:nonce`                                     | Viewer   | Read one action                                                             |
| `POST commerce/actions`                                           | Admin    | Propose a Portal kind or a payout                                           |
| `POST commerce/actions/:nonce/approval`, `/rejection`, `/execute` | Admin    | Decide and run (FND-06)                                                     |
| `POST commerce/operations/tracking-batches/preview`               | Viewer   | Freeze a tracking batch                                                     |
| `GET operations`                                                  | Viewer   | The configuration, the active Cases, the ledger and the commerce exceptions |
| `POST operations`                                                 | Admin    | One of the three commands of the mailbox setup                              |
| `GET operations/(definitions\|skills)/:id/revisions`              | Viewer   | At most 50 revisions, newest first                                          |
| `POST operations/purchasing.activate`                             | Admin    | Publish the purchasing preset, then make the purchase list (FND-12)         |
| `POST operations/purchasing.reconcile`                            | Operator | Make the purchase list again from the stock (FND-12)                        |
| `POST operations/supplier.create`                                 | Operator | Add a supplier (FND-12)                                                     |
| `POST operations/supplier.invoice_registration_set`               | Admin    | Set or clear the T-number: `{ supplierId, invoiceRegistrationNumber }`      |
| `POST commerce/list-entries/:id/patch`                            | Operator | Change a purchase request (COM-03)                                          |

A mutation route needs an `Idempotency-Key`. A replay gives the stored answer, and the
same key with another body gives 409 `idempotency_key_conflict`. The commands that the
operations of an agent run are in `packages/control-api/src/agent-operation-commands.ts`.

The proposal tools are in `areas/commerce/server/agent-tools/commerce/proposals.ts`.
`commerce_merchant_report` is
in `agent-tools/commerce/reports.ts`. `supplier_read` is in
`agent-tools/kitchen/suppliers.ts`. Each proposal tool needs `commerce.action.propose`
and has the effect `proposal`.

**The two operations of the directory** (FND-12,
`areas/kitchen/server/operations/suppliers.ts`). The Suppliers page and the agent
tools `supplier_create` and `supplier_invoice_registration_set` are callers of the
same two operations, with the capability `commerce.supplier.create`.

- `supplier.create`: the role operator, level 2, no undo. The name gives the supplier
  its id (`supplierIdFromName`): a name in Latin letters is its own words, such as
  `kyoto-mill`, and a name with letters of another script, such as 山田製粉, gets
  eight characters that stand for the whole name. The card shows the name, the legal
  name, the email, the contact, the delivery time and the items, so the agent does
  not ask the person first. The step is refused with no card when Purchasing is off
  (`purchasing_inactive`), when the directory has that supplier (`supplier_exists`)
  or when an item is not a stock item of the shop (`supplier_item_unknown`).
- `supplier.invoice_registration_set`: the role admin, level 2. The same number again
  writes nothing, and the undo is the same operation with the number before. A number
  of another form is refused before a card (`invoice_registration_number_invalid`).
- An answer that the engine did not give leaves the outcome unknown: a repeat of the
  step finishes a supplier with its first key, and writes no second T-number.

## Rules and limits

| Action                                                   | Viewer | Operator | Admin and owner | Agent                                                                                 |
| -------------------------------------------------------- | ------ | -------- | --------------- | ------------------------------------------------------------------------------------- |
| See approvals, activity and the configuration            | Yes    | Yes      | Yes             | No tool                                                                               |
| Propose a commerce change                                | No     | No       | Yes             | Proposal tools                                                                        |
| Approve, reject or run a change                          | No     | No       | Yes             | No                                                                                    |
| Change agents, skills, triggers and limits               | No     | No       | Yes             | The 17 operations, with a card for the admin who asked                                |
| Activate Purchasing                                      | No     | No       | Yes             | No                                                                                    |
| Add a supplier, recheck stock, change a purchase request | No     | Yes      | Yes             | `supplier_create` and `purchase_request_update`, with a card for the person who asked |
| Set or clear a supplier's T-number                       | No     | No       | Yes             | `supplier_invoice_registration_set`, with a card for the admin who asked              |

| Limit                               | Value                                       | Constant                                                                            |
| ----------------------------------- | ------------------------------------------- | ----------------------------------------------------------------------------------- |
| Action expiry                       | 15 minutes                                  | `ACTION_PROPOSAL_EXPIRY_MS`                                                         |
| Step-up sign-in, Slack approval     | 10 minutes, 60 s                            | `APPROVAL_STEP_UP_MAX_AGE_MS`, `SLACK_APPROVAL_WINDOW_MS`                           |
| Execution lease                     | 5 minutes                                   | `ACTION_EXECUTION_LEASE_DURATION_MS`                                                |
| Case wait check                     | 1 minute for 10 minutes, then 15 minutes    | `APPROVAL_READ_FIRST_MS`, `APPROVAL_READ_FIRST_WINDOW_MS`, `APPROVAL_READ_LATER_MS` |
| Ledger entries that Home reads      | 50                                          | A literal in `control/agent-operation-activity.ts`                                  |
| Configuration draft                 | 1 hour                                      | `OPERATOR_DRAFT_TTL_MS`                                                             |
| Report records                      | 25                                          | `POPULATION_LIMIT`                                                                  |
| Revision list                       | 50                                          | `REVISION_HISTORY_LIMIT`                                                            |
| Commerce exceptions                 | 500 records, 100 a page; 1 to 50 in a batch | `INBOX_RESULT_LIMIT`, `INBOX_PAGE_LIMIT`; a literal                                 |
| Recent activity                     | 8                                           | A literal in `automation.tsx`                                                       |
| Mutation receipt of a control route | 24 hours                                    | `MUTATION_RECEIPT_TTL_MS` (FND-06)                                                  |

**Retention.** No timer deletes a record of this spec. An `expired` or `rejected` ledger
entry, an `expired` draft or brief and each revision stay. The Organisation purge
erases the D1 rows (`areas/commerce/server/data/purge-entries.ts`, action `erase`).

- **No authority from an agent.** An agent proposes. It never approves, rejects or
  runs a change. An approval needs the session or the verified Slack link of a person.
  No agent tool in `agent-tools/` reads the action ledger (`getAction`,
  `readActionActivity`) or the agent records of this spec. A turn gets only the
  pinned profile of its Case assignment.
- **One record at a time.** A run starts only if no other entry on the same account
  and record is `signed`, `executing` or `indeterminate`. Otherwise the run gives 409
  `resource_busy` (FND-06), and the entry stays `signed` until it expires. Nothing
  waits in a queue.
- **The run grant.** The run checks the grant of `commerce.action.propose` for the
  account and the record (`commerceActionCapability`), and the capability activation
  of the system (COM-01).
- **Information flow.** The ledger keeps the flow binding of each action. The outcome
  passes the destination check before the Connector posts it (FND-07). A report record
  name passes `normalizeUntrustedText`.
- **Agent setup stays proposal-only.** An agent cannot publish its own instructions,
  grants, budget or approval rules. A configuration proposal may target only the
  instructions of its own definition, or a skill bound to one of its areas
  (`configuration_proposal_target_forbidden`).
- **Purchasing is a record of work.** It changes no stock. Stock changes only through
  the receipt commands of the engine (COM-02).
- **Out of scope:** automatic purchase orders, supplier scoring, invoice matching,
  scheduled briefs, and payment collection or customer messages by an agent.

Neighbours:

- **FND-06** owns the ledger states, the step-up sign-in, the Slack card rules and the
  pending decisions. **FND-03** owns Cases and the dispatch of cues and schedules.
  **FND-09** owns the tool catalog and the chat cards. **FND-10** owns the description
  draft. **FND-02** and **FND-04** own the Actor-owned history and its erasure.
- **COM-01** owns the action kinds and the capability activation. **COM-02** owns the
  engine, its plugins and its state machines. **COM-03** owns the read copy, the report
  and stock tools and the lab. **COM-04** owns payments, refunds and the cancel
  threshold. **CAFE-01** owns menus and the order queue. **KIT-04** owns supply costs.
- **INT-01** owns the integrations page. **BRN-01** owns the Activity view and Knowledge.
  The cobot bake path (formerly Plan 24) stays separate.

## Open work

- Only a test calls `submitAgentConfigurationProposal`: the agent tool makes a draft.
- No command archives an area, a definition or an installation, changes the grants of
  an installation or adds a second area. A skill binds only to an area.
- A passkey and a Google sign-in both make approval evidence (FND-06). The readiness
  report still calls a `webauthn_step_up` policy not ready.
- The commerce query routes `commerce/summary`, `products` and `orders` are not built.
- Only the mock-shop journey `order-attention` covers the brief. No journey runs it on
  a real shop.
- A purchase request never goes from `partial` to `late`.
- No `package.json` script runs the flavored catalog script.

## Sources

- Plan 16,
  Plan 23,
  Plan 31B and
  Plan 39. Where they differ from the
  code, this spec follows the code. Their evidence in the archive:
  - Plan 16:
    [integrations browser](https://github.com/seams-tech/pantry-history/blob/2cf5676a714978ce2887a78523b1b0f6c87a53a8/docs/evidence/plan-16-mc1-integrations-browser-acceptance-2026-08-18.md),
    [read-only browser](https://github.com/seams-tech/pantry-history/blob/2cf5676a714978ce2887a78523b1b0f6c87a53a8/docs/evidence/plan-16-browser-readonly-2026-08-09.md),
    [local loop](https://github.com/seams-tech/pantry-history/blob/2cf5676a714978ce2887a78523b1b0f6c87a53a8/docs/evidence/plan-9-16-local-commerce-loop-2026-08-04.md),
    [fixture manifest](https://github.com/seams-tech/pantry-history/blob/2cf5676a714978ce2887a78523b1b0f6c87a53a8/docs/evidence/plan-9-16-ck0r-fixture-manifest-2026-08-08.json),
    [history and CK4](https://github.com/seams-tech/pantry-history/blob/2cf5676a714978ce2887a78523b1b0f6c87a53a8/docs/evidence/plan-14-nf9-mc0-ck4-local-2026-08-06.md),
    [Shopify production](https://github.com/seams-tech/pantry-history/blob/2cf5676a714978ce2887a78523b1b0f6c87a53a8/docs/evidence/plan-9-ck4-shopify-production-acceptance-2026-08-08.md).
  - Plan 23:
    [lab](https://github.com/seams-tech/pantry-history/blob/2cf5676a714978ce2887a78523b1b0f6c87a53a8/docs/evidence/plan-23-flavored-catalog-acceptance-2026-08-17.md),
    [production](https://github.com/seams-tech/pantry-history/blob/2cf5676a714978ce2887a78523b1b0f6c87a53a8/docs/evidence/plan-23-production-acceptance-2026-08-17.md).
  - Plan 39:
    [selective integration](https://github.com/seams-tech/pantry-history/blob/2cf5676a714978ce2887a78523b1b0f6c87a53a8/docs/evidence/plan-39-selective-integration-2026-09-27.md),
    [baseline](https://github.com/seams-tech/pantry-history/blob/2cf5676a714978ce2887a78523b1b0f6c87a53a8/docs/evidence/plan-39-cafeos-baseline-2026-09-08.md),
    [start](https://github.com/seams-tech/pantry-history/blob/2cf5676a714978ce2887a78523b1b0f6c87a53a8/docs/evidence/plan-39-start-2026-09-30.md),
    [production release](https://github.com/seams-tech/pantry-history/blob/2cf5676a714978ce2887a78523b1b0f6c87a53a8/docs/evidence/plan-39-production-release-2026-09-30.md),
    [runtime follow-up](https://github.com/seams-tech/pantry-history/blob/2cf5676a714978ce2887a78523b1b0f6c87a53a8/docs/evidence/plan-39-runtime-followup-2026-10-01.md),
    [latency](https://github.com/seams-tech/pantry-history/blob/2cf5676a714978ce2887a78523b1b0f6c87a53a8/docs/evidence/plan-39-latency-fixes-2026-10-01.md),
    [follow-up preparation](https://github.com/seams-tech/pantry-history/blob/2cf5676a714978ce2887a78523b1b0f6c87a53a8/docs/evidence/plan-39-followup-preparation-2026-10-01.md),
    [overlapped start](https://github.com/seams-tech/pantry-history/blob/2cf5676a714978ce2887a78523b1b0f6c87a53a8/docs/evidence/plan-39-overlap-initialization-2026-10-01.md),
    [mock shop](https://github.com/seams-tech/pantry-history/blob/2cf5676a714978ce2887a78523b1b0f6c87a53a8/docs/evidence/plan-39-mock-shop-2026-10-01.md).
- E2E journeys in `workers/platform/tests/e2e/` (`.test.ts`):
  - Actions: `slack-commerce-approval`, `pi-commerce-actions`, `portal-order-cancel`,
    `counter-sale-cancel`, `supplier-account-change`,
    `slack-offer-price-change`, `pi-cafe-menu-publication`,
    `pi-commerce-description`, `commerce-propose-permission`,
    `commerce-propose-switch-on`, `commerce-write-permission` and
    `action-mutation-origin`.
  - Agents: `proposal-staging-origin`, `slack-agent-activation-mid-thread` and
    `schedule-runs`.
  - Brief and reports: `order-attention`, `chat-agent-stock-report` and
    `chat-agent-order-read`.
  - Purchasing: `inventory-operations`, `request-operations` and
    `chat-agent-recipes-suppliers`.
- Engine tests in `services/commerce/tests/`: `purchasing-replenishment.test.ts`,
  `commerce-authority.test.ts` (the flavored placement and quotes), and the fixture
  `fixture-worker/journeys/order-attention-fixture.ts`.
- Scripts: `pnpm plan9:16:local` and `pnpm frontend:journeys` (the `/store/shipping`
  journeys).
