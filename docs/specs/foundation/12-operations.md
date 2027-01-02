# FND-12 — Operations

An operation is one thing that a person or an agent can see or do in Kiji Pantry, such as
"what needs me" or "create a discount". Its area defines it one time. A Portal page, the
chat agent, a Code Mode script, a schedule and a spoken command are its callers, and each
one passes the same gate. A **read** (level 0) gives an answer and changes nothing. A
**change** (levels 1 to 4) checks the input, the role, the information flow and the
decision of a person. It then runs and records one line of the activity. The route, the
agent tool, the decision card, the activity line and the spoken sentence come from the one
definition. 237 changes are operations. Each other change of Pantry still has its own
route and its own tool.

## What it does

### A read

- `defineRead` (`foundation/operations/read.ts`) takes the id (`order_times.read`), the
  title and the search words in English and Japanese, a description for the model, the
  lowest role, the readers of the content, the input, the subject, the view and `run`.
- **The role** is the role of the page that shows the content. The role of the person
  counts at each call, from the membership in D1.
- **The readers** state who may see the content (FND-07). `page_roles`: each member whose
  role opens the page. `every_member`: the role still decides who may ask, but each member
  may see the answer, so an operator can ask for the sales in an open channel of the shop.
  `asker`: only the person who asked, for a record about a customer or a record of that
  person.
- **The view** is a TypeBox schema: ids, states, numbers, times and marked texts. Each
  text states who wrote it (`writtenText`: `member`, `outside` or `pantry`) and has a
  limit. Each list has a limit and the field `more` (`boundedList`). A text or a list over
  its limit is cut, and `more` is then true. A definition with a bare text or an open list
  throws when its module loads.
- **The input** has no optional field, because a model provider refuses such a tool. A
  field that a caller can leave out is `orNull`.
- **A capability beside the role.** `needs` states the capability that the page of the
  read also needs, with the check that the read makes. The catalogue names it.
- **Outside apps.** `outsideApps: "may_read"` says that an AI app outside Pantry may have the
  answer (MCP-01). Only a record of the shop has it. A definition with the mark throws when
  its readers are `asker` or its view holds a text with the writer `outside`.

### The gate of a read

`runRead` does the same steps for each caller:

1. It checks the input. A wrong input answers `invalid` with the field.
2. It checks the role. A lower role gets `forbidden`.
3. For an agent, it asks if the content may enter the turn (`decideContextAdmission`).
4. It runs the read and cuts the answer to its limits.
5. For an agent, it records the observation before the model gets the answer. If the
   answer holds a text of a person outside the Organisation, the observation has the
   writer `outside`.

For an outside app, step 3 asks only if the read has the mark `outsideApps`. If not, the
answer is `forbidden`. Step 5 does not apply, because the call belongs to no turn.

- A record that does not exist and a record that this person may not see have the same
  answer: `missing`.
- If the page also needs a permission that the person does not hold, the read answers
  `closed` with the name of the permission.
- If a store does not answer, the read answers `unavailable`. It never gives an empty list
  for a store that did not answer.
- A read changes nothing. An agent's read writes only its observation.
- A read never returns a secret. A sign-in code and a sign-in link are secrets.

### The callers of a read

- **A page** calls `POST /v1/control/organisations/{org}/reads/{id}` with the input as the
  JSON body (`foundation/operations/read-page.ts`). An input can name a person, so it is
  not in the address. The answers are 200 with `view`, 422, 403, 404
  and 503. A page read has no flow, because only the person who signed in sees it.
- **An agent** has one tool for each read, with the id in tool form (`order_times_read`).
  `readTool` (`foundation/agent-tools/reads/reads.ts`) makes it from the definition. The
  tool acts for the person of the turn: the Portal person, or the Slack person whose
  account is a member.
- **An outside app** has one tool for each read with the mark `outsideApps`, with the same
  name, input and description (MCP-01). It acts for the member who connected it.
- **The one capability** `portal.pages.read` opens the reads to the agents of an
  Organisation. It is on by default for each role, an administrator can switch it off, and
  an agent can ask for it. It replaces no role: the gate still checks the role of each read.
- A read is never in the first request of a turn. `tool_search` finds it by its name, its
  description and its words in both languages (FND-09).

### A read of several areas

`defineComposedRead` joins the parts of several areas. An area gives a `ReadPart`, and the
Worker lists the parts (`workers/platform/src/reads.ts`).

- The gate checks the role and the readers of each part. Nothing in the answer tells about
  a part that the role closes.
- Parts with the same readers are one source, so the turn records one observation for them.
- In a conversation with other readers, a part whose content they may not see stays out.
  The answer then says that some content is left out, with no count.
- The view can name a part that did not answer, as `notRead` does below.
- Each part has its own mark `outsideApps`. A part with no mark stays out of the answer to
  an outside app, and the answer says that some content is left out.

### A page

`page_read` gives an agent what one page of the Portal shows. The person asks about the
page on the screen, or about another one, and no browser has to be open.

- **The place** is the page, the open record, the tab and the filter. It has ids and names,
  and no content. A chat message states the place of the person as this input (FND-09).
- `PAGE_CONTENTS` (`workers/platform/src/page-contents.ts`) states for each page the reads
  that show it, the tabs of each read, how the place fills their input, and the tools that
  read the rest. A page with no entry does not compile, and a read on a tab that the page
  does not have does not compile.
- With no tab, the place is the tab that opens first. The name of a page that moved, such
  as `tests`, reads its new page and tab. `page_read` refuses a tab that the page does not
  have, and it names the tabs.
- The server runs the reads of the place, each one through the gate, with the role of the
  person. The answer has the view of each read, which is the full answer of that read: the
  agent does not call it again for the same content. `about` is the description of the
  read, so that the agent knows what a number means. An outside app gets no `about`,
  because its tool list has each description. A read that the person may not use
  says so in `notRead` with the reason, and the other reads still answer.
- `tools` lists what the agent calls itself: a read that needs an input that the place does
  not give, or a tool of an area with its permission. If the turn does not hold that
  permission, the agent asks for it (`request_permission`) or names it.
- `page_read` is in the first request of each turn that holds `portal.pages.read`, because a
  person asks about the screen from each page. One tool stands for all the pages.
- The prompt of a chat and the instructions of the agent hold the rule of a true "no": the
  agent reads the page and searches the reads before it says that something is not there.
  Then it says where it looked and which role may see it.

### What needs me

`needs_me.read` lists what waits for the person who reads, across the areas: decisions,
drafts, replies, orders to pack, failed payments, late shipments, bake proposals, low
stock, purchases to order, device faults and failed connections.

- The answer has one entry for each kind that has something: the page where the person
  acts, `youMayAct` for the role of the person, the count and at most 8 records. A record
  has an id, a few words, the time since it waits and the day when it is due. `atLeast`
  says that the store holds more than the read looked at, so the count is a lower bound.
- A held step and a permission request name the Access page, which takes the answer.
- `device_fault` holds each device that the Devices page marks **Needs attention**, of
  each kind (DEV-01): the read and the page use one list (`readDeviceList`), so the two
  counts agree. When a kind of device did not answer, `atLeast` is true; with no device
  to name, the kind is in `notRead`.
- `purchase_to_order` names what a person orders: the item of the stock and the quantity
  of the purchase ("Order 3,000 g of Black sesame from its supplier"). The record of a
  purchase is its order rule, which has an id and no name, so the words do not come from
  that record.
- Today lists seven kinds from this read, one row for each (PRT-01). The list of the
  kinds and the view of a page are in `@kiji-kinetics/control-api/portal/needs-me`.
- The order of the kinds is fixed (`NEEDS_ME_KINDS`): decisions first, then faults, orders,
  replies, stock and books.
- The decisions come from the same stores as `GET …/decisions` (FND-06).
- An area that is not set up has no entry. A kind whose store did not answer is in
  `notRead`, so the agent does not say that nothing waits there.

### The catalogue

Two reads say what Pantry can read and change, what each read and operation takes and
gives, and how the person who asks can use it (`foundation/operations/catalogue.ts`).

- **`definitions.read`** lists short entries: the id, the kind (`read` or `operation`),
  the title in English and Japanese, the level and the two facts below. A read is
  level 0. The entries are in the order of their ids.
- **Two facts for the person who asks.** `byPage`: the person can use the entry on its
  page. Both the role and any required member grant apply. For a read that needs a capability
  beside its role, the check of that read decides too. `byAgent`: an agent can use the
  entry for the person through this caller. For that, `byPage` is true and the caller
  holds the capability that puts the tool into a turn: `portal.pages.read` for a read,
  and the capability of the operation for an operation. An entry is in the list when
  one of the two is true.
- **The capabilities of the caller** are a part of the read context
  (`agentCapabilities`). The route of a page gives what the policy and the grants of
  now give the person (`memberCapabilityIds`). A turn of an agent gives its own
  authority: the capability keys of its assignment, through the function that selects
  the tools of the turn (`harnessCapabilitiesFromCapabilityKeys`). So the answer in a
  shared conversation agrees with the tools of that turn.
- **A read that needs a capability** declares it (`needs` of `defineRead`): the id of
  the capability, and the check that the read makes before it answers. Nine reads have
  one: the payouts to suppliers, and the reads of Memory, of the tests and of the work
  of the agents. The entry names the capability. The list leaves the read out for a
  person whom that check refuses.
- **For the kind, not for the record.** The catalogue says that a person can use a kind
  of read or operation. The gate still decides for each record: the mailbox that a
  reply goes through (`mail_reply.send`), a Case or a record of a customer. The level
  of an entry is the level of the definition, and a rule of the Organisation can raise
  the level of a call. For an operation whose input decides if the step runs at once,
  such as `order_queue.advance`, the entry has the level that the step can ask for, and
  `levelByInput` is true.
- **The filters** are `kind` and `text`. `text` keeps the 20 best matches of words in
  English or Japanese. The search is the function of `tool_search` (FND-09,
  `rankByWords`). It reads the id, the description, the title and the words of the
  definition. `tool_search` reads the name and the description of the tool, which add
  the note of the role and the note for Sous Chef.
- **One answer has at most 60 entries.** `more` says that the list goes on, and `next` is
  the id that the next call gives as `after`. A call with `after` goes on behind that
  id, also when the id is no longer in the list. `total` counts each match.
- **`definition.read`** gives one entry by its id, with the name of its tool, its
  description, its lowest role and the two facts. A read has its words, its readers,
  the capability that it needs or null, and its input and its view as JSON Schema. An
  operation has its words, the role that decides, its level, its capability and its
  input as JSON Schema.
- **The size of one entry** is at most 48 KiB as JSON (`ENTRY_MAX_BYTES`). A larger
  entry answers with the kind `too_large` and its size, and with no schema. No
  description is cut: the size of the entry is its only limit. The largest entry is
  `costs.read` with 26 KiB (31 December 2026).
- **An id that the person may not use** answers `missing`, as an id that does not exist.
  If the capabilities of the caller are not known, the read answers `unavailable`.
- **An operation for people only** has no capability, and it is not in the catalogue.
- **The schemas are data.** A registered read holds the schema of its view and its
  readers (`view` and `readers` of `Read`). A read of several areas has the readers
  `parts`. A caller can check the answer of a read against the view schema of its entry,
  and build an input from the input schema. `x-writer` says who wrote a text. The keys of
  the validator (`~…`) are not in the answer.
- **The readers** are each member. The answer holds words and schemas of Pantry. What it
  says about the person comes from the roles, the policy and the grants of the shop,
  which each member also reads with `access.read`.
- **The callers** are the route of a page and the two tools of an agent,
  `definitions_read` and `definition_read`. Outside apps do not get them.
- **The names.** The ids do not hold the word "catalogue": the search would then give
  these reads for a question about the products of the shop.

### The 237 changes

| Id                                      | Capability                                | Lowest role                |       Level | Undo                                  | Repeat  | The caller before                                  |
| --------------------------------------- | ----------------------------------------- | -------------------------- | ----------: | ------------------------------------- | ------- | -------------------------------------------------- |
| `discount.create`                       | `commerce.discount.manage`                | Admin                      |           2 | `discount.turn_off`                   | `key`   | Products › Discounts (COM-04)                      |
| `discount.turn_off`                     | `commerce.discount.manage`                | Admin                      |           2 | Final                                 | `key`   | Products › Discounts (COM-04)                      |
| `product_price.change`                  | `commerce.product_price.change`           | Admin                      |           3 | Final                                 | `value` | Products › Edit product (COM-05)                   |
| `product.edit`                          | `commerce.product.change`                 | Admin                      |           2 | Final                                 | `value` | Products › Edit product (COM-05)                   |
| `product.status_set`                    | `commerce.product.change`                 | Admin                      |           3 | Itself, with the status before        | `value` | Products › Archive (COM-05)                        |
| `product.delete`                        | `commerce.product.change`                 | Admin                      |           3 | Final                                 | `key`   | Products › Delete (COM-05)                         |
| `delivery_schedule.set`                 | `commerce.delivery_schedule.manage`       | Admin                      |           2 | Itself, with the schedule before      | `value` | Orders › Delivery dates (COM-04)                   |
| `shop_location.set`                     | `commerce.shop_location.manage`           | Admin                      |           2 | Final                                 | `value` | Hours & roster (COM-04)                            |
| `recipe.save`                           | `commerce.recipe.save`                    | Operator                   |           2 | Final                                 | `key`   | Recipes, Costs & margins                           |
| `bake_level.set`                        | `kitchen.bake.propose`                    | Admin                      |           2 | Itself, or `bake_plan_step.withdraw`  | `key`   | Bakes › level drawer (KIT-05)                      |
| `stock.receive`                         | `commerce.stock.change`                   | Operator                   |           2 | `stock.adjust`, in the same lot       | `key`   | Stock: Receive supplies (COM-03)                   |
| `stock.count`                           | `commerce.stock.change`                   | Operator                   |           2 | Final                                 | `key`   | Stock: Count stock (COM-03)                        |
| `stock.adjust`                          | `commerce.stock.change`                   | Operator                   |           2 | Final                                 | `key`   | Stock: Adjust stock (COM-03)                       |
| `production_request.create`             | `commerce.stock_request.change`           | Operator                   |           2 | Final                                 | `key`   | Stock: Request production (COM-03)                 |
| `production_request.advance`            | `commerce.production_request.advance`     | Operator                   | Direct or 2 | Final                                 | `value` | Production requests (COM-03)                       |
| `purchase_request.update`               | `commerce.purchasing.manage`              | Operator                   |           2 | Final                                 | `value` | Purchasing: the order form (COM-05)                |
| `supplier.create`                       | `commerce.supplier.create`                | Operator                   |           2 | Final                                 | `key`   | Suppliers (COM-05)                                 |
| `supplier.invoice_registration_set`     | `commerce.supplier.create`                | Admin                      |           2 | Itself, with the number before        | `value` | Suppliers (COM-05)                                 |
| `supply_cost.save`                      | `commerce.supply_cost.save`               | Operator                   |           2 | Final                                 | `value` | The agent, a script (KIT-04)                       |
| `lot_cost.save`                         | `commerce.supply_cost.save`               | Operator                   |           2 | Final                                 | `value` | The agent, a script (KIT-04)                       |
| `costs_plan.save`                       | `commerce.supply_cost.save`               | Operator                   |           2 | Final                                 | `value` | The agent, a script (KIT-04)                       |
| `roster.shifts_set`                     | `cafe.roster.save`                        | Operator                   |           1 | `roster.shifts_set`, the day before   | `value` | Hours & roster (CAFE-01)                           |
| `shop_hours.change`                     | `organisation.shop_hours.propose`         | Operator                   |           2 | Final                                 | `value` | Hours & roster (CAFE-01)                           |
| `menu_board.publish`                    | `commerce.menu_draft.edit`                | Operator                   |           2 | Final                                 | `value` | The board editor (CAFE-01)                         |
| `order_queue.advance`                   | `commerce.order_queue.advance`            | Operator                   | Direct or 2 | Final                                 | `value` | Order queue (CAFE-01)                              |
| `menu_draft.edit`                       | `commerce.menu_draft.edit`                | Operator                   |           1 | `menu_draft.edit_undo`                | `value` | The agent, a script (CAFE-01)                      |
| `menu_draft.edit_undo`                  | `commerce.menu_draft.edit`                | Operator                   |           1 | Itself: the change again              | `value` | No caller                                          |
| `menu_board.edit`                       | `commerce.menu_draft.edit`                | Operator                   |           1 | `menu_board.edit_undo`                | `value` | The agent, a script (CAFE-01)                      |
| `menu_board.edit_undo`                  | `commerce.menu_draft.edit`                | Operator                   |           1 | Itself: the changes again             | `value` | No caller                                          |
| `production_plan.edit`                  | `commerce.production_plan.edit`           | Operator                   |           1 | `production_plan.edit_undo`           | `value` | The agent (FND-10)                                 |
| `production_plan.edit_undo`             | `commerce.production_plan.edit`           | Operator                   |           1 | Itself: the change again              | `value` | No caller                                          |
| `costs_sheet.edit`                      | `commerce.supply_cost.save`               | Operator                   |           1 | `costs_sheet.edit_undo`               | `value` | The agent (KIT-04)                                 |
| `costs_sheet.edit_undo`                 | `commerce.supply_cost.save`               | Operator                   |           1 | Itself: the change again              | `value` | No caller                                          |
| `production.set_up`                     | `commerce.stock_request.change`           | Admin                      |           2 | Final                                 | `value` | Production requests (COM-03)                       |
| `production_recipe.link`                | `commerce.recipe.save`                    | Operator                   |           2 | Final                                 | `key`   | Stock: Link a recipe (COM-03)                      |
| `production_plan.accept`                | `commerce.production_request.advance`     | Operator                   |           2 | Final                                 | `key`   | Production requests: Accept plan                   |
| `purchasing.activate`                   | `commerce.purchasing.manage`              | Admin                      |           2 | Final                                 | `value` | Suppliers: Activate purchasing                     |
| `purchasing.reconcile`                  | `commerce.purchasing.manage`              | Operator                   |           2 | Final                                 | `value` | Purchasing: Check stock (COM-05)                   |
| `costs_google_sheet.link`               | `commerce.costs.export`                   | Admin                      |           2 | Final                                 | `value` | Costs: Sheets popover (KIT-04)                     |
| `costs_google_sheet.unlink`             | `commerce.costs.export`                   | Admin                      |           2 | Final                                 | `value` | Costs: Sheets popover (KIT-04)                     |
| `costs_google_sheet.auto_push_set`      | `commerce.costs.export`                   | Admin                      |           1 | Itself, with the setting before       | `value` | Costs: Sheets popover (KIT-04)                     |
| `costs_google_sheet.push`               | `commerce.costs.export`                   | Operator                   |           2 | Final                                 | `value` | Costs: Push to Sheet (KIT-04)                      |
| `costs_google_sheet.pull`               | `commerce.supply_cost.save`               | Operator                   |           1 | `costs_sheet.edit_undo`               | `value` | Costs: Pull to draft (KIT-04)                      |
| `market_indicator.link`                 | `commerce.supply_cost.save`               | Operator                   |           1 | Itself, with the link before          | `value` | Costs: the market price (KIT-04)                   |
| `email_draft.edit`                      | `marketing.email_draft.edit`              | Operator                   |           1 | `email_draft.edit_undo`               | `value` | The agent (INB-01)                                 |
| `email_draft.edit_undo`                 | `marketing.email_draft.edit`              | Operator                   |           1 | Itself: the change again              | `value` | No caller                                          |
| `shop_day.close`                        | `cafe.shop_day.close`                     | Operator                   |           2 | Final                                 | `key`   | Bakes: Close the day (KIT-05)                      |
| `counter_leftovers.discard`             | `commerce.stock.change`                   | Operator                   |           2 | Final                                 | `key`   | Bakes: leftovers (KIT-05)                          |
| `bake_plan.accept`                      | `kitchen.bake.propose`                    | Admin                      |           2 | `bake_plan_step.withdraw`             | `key`   | Bakes: the plan (KIT-05)                           |
| `bake_plan_step.withdraw`               | `kitchen.bake.propose`                    | Admin                      |           2 | Final                                 | `key`   | Kitchen mode: Undo (KIT-05)                        |
| `bake_plan.dismiss`                     | `kitchen.bake.propose`                    | Admin                      |           2 | Final                                 | `value` | Bakes: the plan (KIT-05)                           |
| `hand_bake.record`                      | `kitchen.bake.propose`                    | Operator                   |           2 | Final                                 | `key`   | The agent (KIT-05)                                 |
| `bake_run.pause`                        | `kitchen.bake_run.pause`                  | Operator                   |           1 | `bake_run.resume`                     | `value` | Bakes, Slack card (KIT-05)                         |
| `bake_run.resume`                       | `kitchen.bake_run.control`                | Operator                   |           2 | `bake_run.pause`                      | `value` | Bakes (KIT-05)                                     |
| `bake_run.stop`                         | `kitchen.bake_run.control`                | Operator                   |           2 | Final                                 | `value` | Bakes (KIT-05)                                     |
| `bake_authority.give`                   | `kitchen.bake_authority.change`           | Admin                      |           4 | `bake_authority.take_back`            | `value` | Bakes: Authority (KIT-05)                          |
| `bake_authority.take_back`              | `kitchen.bake_authority.change`           | Admin                      |           1 | Its own tap: `bake_authority.give`    | `value` | Bakes: Authority (KIT-05)                          |
| `sold_out.mark`                         | `commerce.sold_out.mark`                  | Operator                   |           1 | Itself, with the other state          | `value` | Order queue (CAFE-01)                              |
| `sell_out_ask.record`                   | `commerce.sold_out.mark`                  | Operator                   |           1 | `sell_out_ask.withdraw`               | `value` | Register: Customer asked (KIT-05)                  |
| `sell_out_ask.withdraw`                 | `commerce.sold_out.mark`                  | Operator                   |           1 | `sell_out_ask.record`                 | `value` | Register: Undo (KIT-05)                            |
| `order_ahead.set`                       | `commerce.order_ahead.manage`             | Admin                      |           2 | Itself, with the settings before      | `value` | Menu items sheet (CAFE-01)                         |
| `order_ahead.pause`                     | `commerce.order_ahead.manage`             | Operator                   |           1 | Itself, with the other state          | `value` | Menu items sheet (CAFE-01)                         |
| `roster.people_set`                     | `cafe.roster.save`                        | Operator                   |           2 | Final                                 | `key`   | Hours & roster (CAFE-01)                           |
| `device.pause`                          | `device.pause`                            | Operator                   |           1 | `device.resume`                       | `value` | Devices (DEV-01)                                   |
| `device.resume`                         | `device.resume`                           | Operator                   |           3 | `device.pause`                        | `value` | Devices (DEV-01)                                   |
| `device.restrict`                       | `device.change`                           | Operator                   |           2 | `device.restriction_lift`             | `key`   | Devices (DEV-01)                                   |
| `device.restriction_lift`               | `device.change`                           | Admin                      |           2 | Final                                 | `key`   | Devices (DEV-01)                                   |
| `device.rename`                         | `device.change`                           | Operator                   |           2 | Final                                 | `key`   | Devices (DEV-01)                                   |
| `device.station_set`                    | `device.change`                           | Admin                      |           2 | Final                                 | `key`   | Devices (DEV-01)                                   |
| `device.confirm`                        | `device.change`                           | Admin                      |           2 | Final                                 | `key`   | Devices (DEV-01)                                   |
| `device.result_check`                   | `device.change`                           | Operator                   |           3 | Final                                 | `key`   | Devices (DEV-01)                                   |
| `device.revoke`                         | `device.change`                           | Admin                      |           3 | Final                                 | `key`   | Devices (DEV-01)                                   |
| `device.limits_set`                     | `device.change`                           | Operator; an admin decides |           3 | Final                                 | `key`   | Devices: Limits (DEV-01)                           |
| `device_alert_settings.set`             | `device.change`                           | Admin                      |           2 | Final                                 | `value` | Devices: Alert times (DEV-01)                      |
| `touchscreen.save`                      | None: `humanOnly`                         | Operator                   |           2 | Final                                 | `value` | Devices › Touchscreens (DEV-01)                    |
| `touchscreen.pair`                      | None: `humanOnly`                         | Admin                      |           2 | Final                                 | `value` | Devices › Touchscreens (DEV-01)                    |
| `touchscreen.publish`                   | None: `humanOnly`                         | Admin                      |           2 | Final                                 | `value` | Devices › Touchscreens (DEV-01)                    |
| `touchscreen.remove`                    | None: `humanOnly`                         | Admin                      |           2 | Final                                 | `value` | Devices › Touchscreens (DEV-01)                    |
| `touchscreen.rename`                    | None: `humanOnly`                         | Admin                      |           2 | Final                                 | `value` | Devices › Touchscreens (DEV-01)                    |
| `touchscreen.identify`                  | None: `humanOnly`                         | Admin                      |           2 | Final                                 | `key`   | Devices › Touchscreens (DEV-01)                    |
| `device_camera_policy.set`              | `device.change`                           | Admin                      |           3 | Final                                 | `value` | Devices: the camera (DEV-01)                       |
| `device_snapshot.take`                  | `device.camera.capture`                   | Operator                   |           2 | Final                                 | `key`   | Devices: the camera (DEV-01)                       |
| `counter_sale.open`                     | `commerce.counter_sale.take`              | Operator                   |           2 | Final                                 | `value` | Register: Charge, Cash (CAFE-01)                   |
| `counter_sale.cash`                     | `commerce.counter_sale.take`              | Operator                   |           2 | Final                                 | `value` | Register: Cash (CAFE-01)                           |
| `counter_sale.cancel`                   | `commerce.counter_sale.take`              | Operator                   |           2 | Final                                 | `key`   | Register: Cancel (CAFE-01)                         |
| `counter_sale.reconcile`                | `commerce.counter_sale.take`              | Operator                   |           2 | Final                                 | `key`   | Register: Check terminal (CAFE-01)                 |
| `counter_sale.manual_cash_refund`       | `commerce.counter_sale.refund`            | Admin                      |           3 | Final                                 | `value` | A request of the control API                       |
| `counter_receipt.print`                 | `commerce.counter_sale.take`              | Operator                   |           2 | Final                                 | `key`   | Register: Print receipt (CAFE-01)                  |
| `counter_terminal.sandbox_set`          | `commerce.counter_terminal.change`        | Admin                      |           2 | Final                                 | `value` | Counters & payments: Add a counter (COM-04)        |
| `counter_terminal.square_app_assign`    | `commerce.counter_terminal.change`        | Admin                      |           2 | Final                                 | `value` | Counters & payments: Add a counter (COM-04)        |
| `counter_terminal.retire`               | `commerce.counter_terminal.change`        | Operator; an admin decides |           3 | Final                                 | `value` | Counters & payments: Stop (COM-04)                 |
| `menu_board.create`                     | `commerce.menu_draft.edit`                | Operator                   |           2 | Final                                 | `key`   | Menu Designer: New menu (CAFE-01)                  |
| `menu_board.archive`                    | `commerce.menu_draft.edit`                | Admin                      |           2 | Itself, with the other state          | `value` | Menu Designer: All menus (CAFE-01)                 |
| `menu_board_comment.add`                | `commerce.menu_draft.edit`                | Operator                   |           1 | `menu_board_comment.delete`           | `value` | The board editor (CAFE-01)                         |
| `menu_board_comment.resolve`            | `commerce.menu_draft.edit`                | Operator                   |           1 | Itself, with the other state          | `value` | The board editor (CAFE-01)                         |
| `menu_board_comment.delete`             | `commerce.menu_draft.edit`                | Operator                   |           2 | Final                                 | `value` | The board editor (CAFE-01)                         |
| `menu_board_version.save`               | `commerce.menu_draft.edit`                | Operator                   |           2 | Final                                 | `key`   | The board history (CAFE-01)                        |
| `menu_board_version.restore`            | `commerce.menu_draft.edit`                | Operator                   |           1 | `menu_board.edit_undo`                | `value` | The board history (CAFE-01)                        |
| `menu_translation.write`                | `commerce.menu_draft.edit`                | Operator                   |           1 | `menu_draft.edit_undo`                | `value` | The agent (CAFE-01)                                |
| `menu_board_translation.write`          | `commerce.menu_draft.edit`                | Operator                   |           1 | `menu_board.edit_undo`                | `value` | The agent (CAFE-01)                                |
| `menu_screen.assign`                    | `commerce.menu_draft.edit`                | Operator                   |           2 | Itself, with the board before         | `value` | Screens (CAFE-01)                                  |
| `menu_screen.languages_set`             | `commerce.menu_draft.edit`                | Operator                   |           2 | Itself, with the languages before     | `value` | Screens (CAFE-01)                                  |
| `menu_screen.remove`                    | `commerce.menu_draft.edit`                | Operator                   |           2 | Final                                 | `value` | Screens (CAFE-01)                                  |
| `menu_screen.pair`                      | None: `humanOnly`                         | Operator                   |           2 | `menu_screen.remove`                  | `key`   | Screens: Add a screen (CAFE-01)                    |
| `counter_terminal.pair`                 | None: `humanOnly`                         | Admin                      |           2 | Final                                 | `value` | Counters & payments: Pair a Terminal (COM-04)      |
| `product_photos.arrange`                | `commerce.product.change`                 | Admin                      |           2 | Itself, with the order before         | `value` | The product page: photos (COM-05)                  |
| `product_description_draft.edit`        | `commerce.product_description_draft.edit` | Operator                   |           1 | `product_description_draft.edit_undo` | `value` | The agent (FND-10)                                 |
| `product_description_draft.edit_undo`   | `commerce.product_description_draft.edit` | Operator                   |           1 | Itself: the change again              | `value` | No caller                                          |
| `checkout_profile.create`               | `commerce.checkout_profile.change`        | Admin                      |           2 | Final                                 | `key`   | Checkout, the checkout builder (COM-04)            |
| `checkout_profile.edit`                 | `commerce.checkout_profile.change`        | Admin                      |           1 | `checkout_profile.edit_undo`          | `value` | Checkout: Save (COM-04)                            |
| `checkout_profile.edit_undo`            | `commerce.checkout_profile.change`        | Admin                      |           1 | Itself: the change again              | `value` | No caller                                          |
| `checkout_profile.publish`              | None: `humanOnly`                         | Admin                      |           3 | Final                                 | `value` | Checkout, the checkout builder (COM-04)            |
| `checkout_profile.activate`             | None: `humanOnly`                         | Admin                      |           3 | Itself, with the profile before       | `value` | Checkout, the checkout builder (COM-04)            |
| `checkout_profile.retire`               | `commerce.checkout_profile.change`        | Admin                      |           3 | Final                                 | `value` | Checkout: Retire (COM-04)                          |
| `builtin_commerce.set_up`               | None: `humanOnly`                         | Admin                      |           2 | Final                                 | `value` | Integrations: Set up Kiji Checkout (COM-01)        |
| `kitchen_floor_layout.save`             | `kitchen.scenario.edit`                   | Operator                   |           2 | Final                                 | `value` | Simulator: floor layouts (KIT-01)                  |
| `kitchen_floor_layout.delete`           | `kitchen.scenario.edit`                   | Operator                   |           2 | Final                                 | `value` | Simulator: floor layouts (KIT-01)                  |
| `kitchen_scenario.save`                 | `kitchen.scenario.edit`                   | Admin                      |           2 | Final                                 | `value` | Simulator: scenario form (KIT-01)                  |
| `kitchen_scenario.delete`               | `kitchen.scenario.edit`                   | Admin                      |           2 | Final                                 | `value` | Simulator: scenarios (KIT-01)                      |
| `kitchen_scenario.restore`              | `kitchen.scenario.edit`                   | Admin                      |           1 | Itself, with the version before       | `value` | Simulator: versions (KIT-01)                       |
| `kitchen_product_workflow.bind`         | `kitchen.product_workflow.edit`           | Admin                      |           2 | Final                                 | `value` | Simulator: product links (KIT-01)                  |
| `kitchen_product_workflow.unbind`       | `kitchen.product_workflow.edit`           | Admin                      |           2 | Final                                 | `value` | Simulator: product links (KIT-01)                  |
| `agent_mailbox.turn_on`                 | `inbox.channel_agent.control`             | Admin                      |           4 | `agent_mailbox.turn_off`              | `value` | Inbox, Integrations: Turn on (INB-01)              |
| `agent_mailbox.turn_off`                | `inbox.channel_agent.control`             | Admin                      |           2 | Final                                 | `value` | Inbox: the agent setting (INB-01)                  |
| `agent_mailbox.limits_set`              | `inbox.channel_agent.control`             | Admin                      |           4 | Itself, with the limits before        | `value` | The agent (INB-01)                                 |
| `agent_mailbox.resume`                  | `inbox.channel_agent.control`             | Admin                      |           2 | Final                                 | `value` | Inbox: Resume (INB-01)                             |
| `agent_mailbox.check`                   | `inbox.channel_agent.control`             | Admin                      |           2 | Final                                 | `key`   | Inbox: Refresh (INB-01)                            |
| `agent_mailbox.reconnect`               | `inbox.channel_agent.control`             | Admin                      |           2 | Final                                 | `value` | Integrations: Reconnect (INB-01)                   |
| `whatsapp_account.turn_on`              | `inbox.channel_agent.control`             | Admin                      |           4 | `whatsapp_account.turn_off`           | `value` | Integrations: WhatsApp (INB-01)                    |
| `whatsapp_account.settings_set`         | `inbox.channel_agent.control`             | Admin                      |           4 | Itself, with the settings before      | `value` | Inbox, Integrations: WhatsApp (INB-01)             |
| `whatsapp_account.resume`               | `inbox.channel_agent.control`             | Admin                      |           2 | Final                                 | `value` | Integrations: WhatsApp (INB-01)                    |
| `whatsapp_account.turn_off`             | `inbox.channel_agent.control`             | Admin                      |           2 | Final                                 | `value` | Integrations: WhatsApp (INB-01)                    |
| `mail_sender_supplier.set`              | `inbox.channel_agent.control`             | Admin                      |           2 | Itself, with the supplier before      | `value` | Inbox: Link sender to a supplier (INB-01)          |
| `ledger_entry.post`                     | `books.entry.post`                        | Admin                      |           2 | Final                                 | `key`   | Books: the journal (BKS-01)                        |
| `ledger_entry.reverse`                  | `books.entry.reverse`                     | Admin                      |           2 | Final                                 | `key`   | Books: Reverse (BKS-01)                            |
| `ledger_entry.correct`                  | `books.entry.reverse`                     | Admin                      |           2 | Final                                 | `key`   | Books: Save changes (BKS-01)                       |
| `no_receipt_expense.post`               | `books.entry.post`                        | Admin                      |           2 | Final                                 | `key`   | Books: No receipt (BKS-01)                         |
| `books_bill.post`                       | `books.entry.post`                        | Admin                      |           2 | Final                                 | `key`   | The agent (BKS-01)                                 |
| `books_bill.pay`                        | `books.bills.pay`                         | Admin                      |           2 | Final                                 | `key`   | Books: Pay (BKS-01)                                |
| `provider_fee.post`                     | `books.entry.post`                        | Admin                      |           2 | Final                                 | `value` | Books: the fee of a payout                         |
| `books_payouts.post`                    | `books.payouts.post`                      | Admin                      |           2 | Final                                 | `value` | Books: Post the payouts                            |
| `month_stock.post`                      | `books.entry.post`                        | Admin                      |           2 | Final                                 | `value` | Books: Post the stock                              |
| `ledger_receipt_limit.set`              | `books.settings.change`                   | Admin                      |           2 | Itself, with the limit before         | `value` | Books: Settings (BKS-01)                           |
| `ledger_office_rule.adopt`              | `books.settings.change`                   | Admin                      |           2 | Final                                 | `value` | Books: Settings (BKS-01)                           |
| `cafe_menu.publish`                     | `commerce.menu_draft.edit`                | Operator; an admin decides |           3 | Final                                 | `key`   | Menu Designer: Publish items (CAFE-01)             |
| `menu_item_price.change`                | `commerce.product_price.change`           | Operator; an admin decides |           3 | Final                                 | `value` | The agent, Bakes: the price step (CAFE-01, KIT-05) |
| `mail_rules.pause`                      | `inbox.conversation.handle`               | Admin                      |           2 | Final                                 | `value` | Inbox: Review Inbox rules (INB-01)                 |
| `mail_rules.resume`                     | `inbox.conversation.handle`               | Admin                      |           2 | Final                                 | `value` | Inbox: Review Inbox rules (INB-01)                 |
| `mail_classification.correct`           | `inbox.conversation.handle`               | Admin                      |           2 | Itself, with the result before        | `value` | Inbox: a rule's result (INB-01)                    |
| `whatsapp_case.take_over`               | `inbox.conversation.handle`               | Admin                      |           2 | Final                                 | `value` | Inbox: Take over (INB-01)                          |
| `whatsapp_case.return_to_agent`         | `inbox.conversation.handle`               | Admin                      |           2 | Final                                 | `value` | Inbox: Return to agent (INB-01)                    |
| `whatsapp_case.close`                   | `inbox.conversation.handle`               | Admin                      |           2 | Final                                 | `value` | Inbox: Close Case (INB-01)                         |
| `books_fixed_entry.add`                 | `books.settings.change`                   | Admin                      |           2 | Final                                 | `key`   | Books: Add a fixed entry, older tool               |
| `books_fixed_entry.end`                 | `books.settings.change`                   | Admin                      |           2 | Final                                 | `value` | Books: End (BKS-01)                                |
| `month_fixed_entries.post`              | `books.entry.post`                        | Admin                      |           2 | Final                                 | `value` | Books: Post the fixed entries                      |
| `books_month.close`                     | `books.month.close`                       | Admin                      |           3 | Final                                 | `value` | Books: Close sheet, older tool                     |
| `books_asset.add`                       | `books.settings.change`                   | Admin                      |           2 | Final                                 | `key`   | Books: Add an asset, older tool                    |
| `books_asset.retire`                    | `books.settings.change`                   | Admin                      |           2 | Final                                 | `value` | Books: Retire (BKS-01)                             |
| `year_write_off.post`                   | `books.entry.post`                        | Admin                      |           2 | Final                                 | `value` | Books: Post the write-off                          |
| `year_tax_entries.post`                 | `books.entry.post`                        | Admin                      |           2 | Final                                 | `value` | Books: Post the tax entries                        |
| `books_year.close`                      | `books.year.close`                        | Admin                      |           3 | Final                                 | `value` | Books: Year sheet, older tool                      |
| `statement_account.add`                 | `books.settings.change`                   | Admin                      |           2 | Final                                 | `value` | Books: Close sheet (BKS-01)                        |
| `card_holder.set`                       | `books.settings.change`                   | Admin                      |           2 | Itself, with the holder before        | `value` | Books: Close sheet (BKS-01)                        |
| `payout_bank.set`                       | `books.settings.change`                   | Admin                      |           2 | Itself, with the bank before          | `value` | Books: Close sheet (BKS-01)                        |
| `agent_test_run.start`                  | `brain.agent_test.run`                    | Admin                      |           2 | Final                                 | `key`   | Tests: Run (BRN-01)                                |
| `agent_test_run.cancel`                 | `brain.agent_test.run`                    | Admin                      |           2 | Final                                 | `value` | Tests: Cancel (BRN-01)                             |
| `related_case.review`                   | `context.related_case.review`             | Admin                      |           2 | Final                                 | `value` | Access and data flow: Related Cases (BRN-01)       |
| `mail_reply.send`                       | `inbox.mail_reply.send`                   | Admin                      |           2 | Final                                 | `key`   | Inbox: Send a reply (INB-01)                       |
| `google_profile.location_set`           | `integration.google_profile.change`       | Admin                      |           2 | Final                                 | `value` | Menu Designer: Google Maps (INT-01)                |
| `google_profile.disconnect`             | `integration.google_profile.change`       | Admin                      |           3 | Final                                 | `value` | Menu Designer: Google Maps (INT-01)                |
| `kitchen_screen.pair`                   | None: `humanOnly`                         | Admin                      |           2 | `kitchen_screen.remove`               | `key`   | Settings › Kitchen screens (PRT-01)                |
| `kitchen_screen.remove`                 | None: `humanOnly`                         | Admin                      |           2 | Final                                 | `value` | Settings › Kitchen screens (PRT-01)                |
| `integration_account.disable`           | `integration.account.change`              | Admin                      |           3 | Final                                 | `value` | Integrations: Disable (INT-01)                     |
| `integration_account.remove`            | `integration.account.change`              | Admin                      |           3 | Final                                 | `value` | Integrations: Remove (INT-01)                      |
| `integration_account.default_set`       | `integration.account.change`              | Admin                      |           2 | Itself, with the account before       | `value` | Integrations: Make default (INT-01)                |
| `integration_account.resources_refresh` | `integration.account.change`              | Admin                      |           2 | Final                                 | `value` | Integrations: Refresh (INT-01)                     |
| `slack_channel.bind`                    | `integration.slack.change`                | Admin                      |           3 | Final                                 | `value` | Integrations: Slack channels (INT-01)              |
| `slack_dm.choose`                       | `integration.slack.change`                | Operator                   |           2 | Final                                 | `value` | Integrations: Slack messages (INT-01)              |
| `slack_effort.set`                      | `integration.slack.change`                | Admin                      |           2 | Itself, with the effort before        | `value` | Integrations: Slack answers (FND-04)               |
| `ai_model.select`                       | `integration.ai_model.select`             | Admin                      |           3 | Itself; after a saved key, final      | `value` | Integrations: AI provider (FND-04)                 |
| `jev_feature.set`                       | `jev.features.manage`                     | Admin                      |           2 | Itself, with the switch before        | `value` | Settings › Jev (ORG-02)                            |
| `jev_paid_use.set`                      | `jev.features.manage`                     | Owner                      |           3 | Itself, with the limit before         | `value` | Settings › Jev: Paid use (ORG-02)                  |
| `member.role_set`                       | `organisation.member.manage`              | Admin                      |           4 | Itself, with the role before          | `value` | Organisations › Members (FND-06)                   |
| `member.remove`                         | `organisation.member.manage`              | Admin                      |           4 | Final                                 | `value` | Organisations › Members (FND-06)                   |
| `organisation.rename`                   | `organisation.settings.manage`            | Owner                      |           3 | Final                                 | `value` | Organisations › Rename (ORG-01)                    |
| `organisation.archive`                  | `organisation.settings.manage`            | Admin                      |           4 | `organisation.restore`, on the page   | `value` | Organisations › Archive (ORG-01)                   |
| `organisation.restore`                  | None: `humanOnly`                         | Admin                      |           4 | `organisation.archive`, on the page   | `value` | Organisations › Restore (ORG-01)                   |
| `organisation.delete`                   | `organisation.settings.manage`            | Owner                      |           4 | Final                                 | `value` | Organisations › Delete (ORG-01)                    |
| `organisation_setup.save`               | None: `humanOnly`                         | Admin                      |           2 | Final                                 | `value` | Integrations: Slack, in the setup (ORG-01)         |
| `organisation.activate`                 | None: `humanOnly`                         | Admin                      |           3 | Final                                 | `value` | Integrations: the end of the setup (ORG-01)        |
| `organisation_logo.remove`              | `organisation.settings.manage`            | Owner                      |           2 | Final                                 | `value` | Organisations › Change logo (ORG-01)               |
| `payment_page.open`                     | None: `humanOnly`                         | Admin                      |           4 | Final                                 | `key`   | Settings › Billing (BIL-01)                        |
| `member.invite`                         | `organisation.member.manage`              | Admin                      |           4 | Final                                 | `value` | Organisations › Members (FND-06)                   |
| `invitation.revoke`                     | `organisation.member.manage`              | Admin                      |           3 | Final                                 | `value` | Organisations › Members (FND-06)                   |
| `access.change`                         | `organisation.access.manage`              | Admin                      |           4 | Itself, when the list ends no grant   | `value` | Access and data flow (FND-06)                      |
| `access_defaults.apply`                 | `organisation.access.manage`              | Admin                      |           4 | Final                                 | `value` | Access and data flow (FND-06)                      |
| `ai_budget.set`                         | `organisation.access.manage`              | Admin                      |           3 | Itself, with the limits before        | `value` | Access and data flow: AI budget (FND-06)           |
| `agent_area.create`                     | `organisation.agent.manage`               | Admin                      |           3 | Final                                 | `key`   | Workspace settings: Operational areas (COM-05)     |
| `agent_area.scope_add`                  | `organisation.agent.manage`               | Admin                      |           3 | Final                                 | `key`   | Workspace settings: Operational areas (COM-05)     |
| `agent_skill.create`                    | `organisation.agent.manage`               | Admin                      |           3 | Final                                 | `key`   | Knowledge › Skills (COM-05)                        |
| `agent_skill.change`                    | `organisation.agent.manage`               | Admin                      |           3 | Final                                 | `value` | Knowledge › Skills (COM-05)                        |
| `agent_skill.attach`                    | `organisation.agent.manage`               | Admin                      |           3 | Final                                 | `value` | Workspace settings: Operational areas (COM-05)     |
| `agent.create`                          | `organisation.agent.manage`               | Admin                      |           3 | Final                                 | `key`   | Agents (COM-05)                                    |
| `agent.change`                          | `organisation.agent.manage`               | Admin                      |           3 | Final                                 | `value` | Agents: Instructions, Skills (COM-05)              |
| `agent.permissions_set`                 | `organisation.agent.manage`               | Admin                      |           4 | Final                                 | `value` | Agents: Tools and access (COM-05)                  |
| `agent.start`                           | `organisation.agent.manage`               | Admin                      |           3 | Final                                 | `key`   | Agents (COM-05)                                    |
| `agent.start_with_permissions`          | `organisation.agent.manage`               | Admin                      |           4 | Final                                 | `key`   | Agents (COM-05)                                    |
| `agent.version_use`                     | `organisation.agent.manage`               | Admin                      |           3 | Itself, with the version before       | `value` | Agents: Versions (COM-05)                          |
| `agent.budget_set`                      | `organisation.agent.manage`               | Admin                      |           3 | Itself, when a limit was set before   | `value` | Agents: Limits (COM-05)                            |
| `agent.run_now`                         | `organisation.agent.manage`               | Admin                      |           2 | Final                                 | `key`   | Agents: Run now (COM-05)                           |
| `export_tools.add`                      | `organisation.agent.manage`               | Admin                      |           4 | Final                                 | `value` | Integrations: Add export tools (COM-01)            |
| `agent_schedule.set`                    | `organisation.agent.manage`               | Admin                      |           2 | Itself, with the state before         | `value` | Agents: Triggers (COM-05)                          |
| `agent_cue.set`                         | `organisation.agent.manage`               | Admin                      |           2 | Itself, with the state before         | `value` | Agents: Triggers (COM-05)                          |
| `agent_proposal.accept`                 | `organisation.agent.manage`               | Admin                      |           3 | Final                                 | `value` | Agents: Suggested changes (COM-05)                 |
| `agent_proposal.dismiss`                | `organisation.agent.manage`               | Admin                      |           2 | Final                                 | `value` | Agents: Suggested changes (COM-05)                 |
| `chat.rename`                           | `chat.manage`                             | Admin                      |           1 | Itself, with the title before         | `value` | Chat: Rename (FND-03)                              |
| `chat.set_archived`                     | `chat.manage`                             | Admin                      |           1 | Itself, with the other state          | `value` | Chat: Archive, Restore (FND-03)                    |
| `chat.set_pinned`                       | `chat.manage`                             | Admin                      |           1 | Itself, with the other state          | `value` | Chat: Pin, Keep (FND-03)                           |
| `chat.move`                             | `chat.manage`                             | Admin                      |           1 | Itself, with the place before         | `value` | Chat: Move to project (FND-03)                     |
| `chat.fork`                             | `chat.manage`                             | Admin                      |           2 | Final                                 | `key`   | Chat: Branch in new chat (FND-03)                  |
| `chat.delete`                           | `chat.manage`                             | Admin                      |           2 | Final                                 | `value` | Chat: Delete (FND-03)                              |
| `chat.share`                            | `chat.share`                              | Admin                      |           2 | Final                                 | `value` | Chat: Share (FND-03)                               |
| `chat_goal.set`                         | `chat.manage`                             | Admin                      |           2 | Final                                 | `value` | Chat: the goal (FND-03)                            |
| `chat_goal.pause`                       | `chat.manage`                             | Admin                      |           1 | `chat_goal.resume`                    | `value` | Chat: the goal (FND-03)                            |
| `chat_goal.resume`                      | `chat.manage`                             | Admin                      |           2 | `chat_goal.pause`                     | `value` | Chat: the goal (FND-03)                            |
| `chat_goal.clear`                       | `chat.manage`                             | Admin                      |           2 | Final                                 | `value` | Chat: the goal (FND-03)                            |
| `chat_goal.complete`                    | `chat.manage`                             | Admin                      |           2 | Final                                 | `value` | Chat: the goal (FND-03)                            |
| `project.create`                        | `project.manage`                          | Admin                      |           2 | `project.delete`                      | `key`   | Chat: New project (FND-03)                         |
| `project.edit`                          | `project.manage`                          | Admin                      |           2 | Final                                 | `value` | Chat: Edit project (FND-03)                        |
| `project.delete`                        | `project.manage`                          | Admin                      |           2 | Final                                 | `value` | Chat: Delete project (FND-03)                      |
| `project.set_default`                   | `project.manage`                          | Admin                      |           2 | Itself, with the project before       | `value` | Chat: Make default (FND-03)                        |
| `project.share`                         | `chat.share`                              | Admin                      |           2 | Final                                 | `value` | Chat: Share project (FND-03)                       |
| `project_member.set`                    | `chat.share`                              | Admin                      |           2 | Itself, with the role before          | `value` | Chat: the members of a project (FND-03)            |
| `case.move`                             | `project.manage`                          | Admin                      |           1 | Itself, with the project before       | `value` | The Cases of a project (FND-03)                    |
| `preferences.set`                       | `member.preferences.set`                  | Operator                   |           1 | Itself, with the values before        | `value` | Account menu (PRT-01, ORG-01)                      |
| `outside_apps.allow`                    | None: `humanOnly`                         | Admin                      |           3 | Final                                 | `value` | Settings › Connected apps (MCP-01)                 |
| `outside_app.disconnect`                | None: `humanOnly`                         | Viewer                     |           2 | Final                                 | `value` | Settings › Connected apps (MCP-01)                 |

`OPERATION_REGISTRY` in `workers/platform/src/operations.ts` is the one list.

A chat, a goal and a project are records of one person, so only the person who asked
decides a step on them (`readRole: "asker"` below). A name, an archive state, a pin and a
place in a list touch nobody else, and the answer has the value of before: level 1. The
answer of `chat.rename` holds no title, so its input names the title that it replaces
(`from`), and the undo gives that one back. The place is the project and the chat below.
Level 2 is a step that no undo takes back in full, or that shows something to other
members: a branch is a new chat, a deletion is final, and a share lets each member of the
project read the whole chat. Pantry has no step that makes a shared chat private again: an
owner of the project takes a person out of it (`project_member.set`). A goal starts turns of a model,
so a set and a resume are level 2, and a pause is level 1. A pause has no **Undo**
button for that reason: its undo is a level 2 step.

`preferences.set` changes the language and the look for the person who asked, and for
nobody else. The input names each value, and null leaves it. The answer has the values of
before, and the same operation with them takes the change back. The account menu keeps its
own route: it saves with no Organisation and before one is open (PRT-01).

The steps that stop or repair the agent of a mailbox or of a WhatsApp number are level 2:
a resume and a check let the agent answer a customer earlier, and one admin can answer
for each. The steps that give an agent more to read or to send are level 4: the turn on
of a mailbox or of a number, the limits of a mailbox and the settings of a number. One
card shows the agent, its rights, the terms of the model and the limits, and the person
answers it with a strong sign-in. The link of a sender to a supplier is level 2, and its
undo gives the supplier of before (INB-01).

The rules of a mailbox and the WhatsApp conversations are level 2 too. A pause loses the
sorting of the mail that comes meanwhile, and a resume lets the classifier read new mail
again. A take over withdraws a reply draft that waits, after a return the agent can
answer a customer, and a close deletes the text of the conversation. A correction of a
result names a person as its source from then on. No operation of them sends a message,
publishes a rule or reads mail for the agent (INB-01).

The end of the shop is level 4 (ORG-01). An archive stops the agents, the connected apps and
the paid plan, and a restore brings back the record and not the connections. A deletion is
final. An archived shop runs no agent, so a restore is for people only (`humanOnly:
approval`), and the chat that asked for an archive hears nothing after it. The save of the
setup and the start of the shop come before the first chat, so they are for people only too
(`humanOnly: before_live`). The removal of a logo is level 2, because Pantry deletes the
image. `payment_page.open` gives the address of a page of Stripe to the browser of the person
who pressed, and never to a chat (`humanOnly: secret`): the person pays on that page (BIL-01).

A run of a test of the agents is level 2 (BRN-01): it uses tokens of the mailbox's
budget, and a cancel gives none back. A decision on a related Case is level 2 too: it
changes what the mail agent reads for a matter, and no step gives a Case the state
"suggested" back. Only the press of a person on the page confirms a related Case,
because a confirm gives the mail agent more to read: the agent asks for a reject or a
detach, and a confirm through the agent is refused before a card. Both read their records for the person who asked, with the labels of
each record, so a record that this person may not read is absent.

**Purchasing** requires an active `commerce.purchasing.manage` grant for the member
or their role, in addition to the minimum role. This applies to setup, manual
reconciliation, purchase requests and supplier changes. The page, voice and chat
check the same grant. The gate checks again on confirmation and recovery. An open
card cannot authorize a purchase after access ends. Supplier tools in chat still
need `commerce.supplier.create`. Production access grants no purchasing rights.

For `production_request.advance`, an operator can accept and schedule individual
requests directly in chat. The operator who reports completion confirms it at level 2.
A press on the page applies the step directly. The chat permission does not grant access
to purchases, request creation, setup or full plan approval. Shop approval rules and
checks for private content still apply.

For `order_queue.advance`, the action determines who decides. Staff with queue access
can report Start and Ready directly in chat. These steps update the pickup board and
have no undo. Hand-over closes the pickup and needs level 2 confirmation. A shop
approval rule, a question about private content or a workflow still requires a card.
A press on the order queue page remains the decision, including a short voice command
on that page (VOX-01).

A step of the day whose other state takes it back is level 1: a sold-out mark, an ask
after a sell-out and the pause of order ahead. The id of an ask comes from the caller,
so a second run with that id adds no ask. The settings of order ahead are level 2,
because buyers choose their times from them. The people of the roster are level 2,
because an archive removes the later shifts of the person. A new person of the agent
has an id that the server makes from the key of the call, so this operation repeats by
its key.

A step of a sale at the counter takes money, opens the cash drawer or prints paper for
the customer, and no step takes it back: each one is level 2, and the cash refund is
level 3. A press on the Register is the decision of the person at the counter. The
agent gets a card for each step, so no sale opens, no drawer opens and no receipt prints
before a person answers. Commerce gets the key of a command from the sale and not from
the caller (`counterRequestKey`): the sale and its total for the cash, the sale for the
open and for the refund. So a second run of one step, from any till or from the agent,
answers with the sale as the first run left it. The outcome holds the sale as the
Register reads it: ids, states, amounts and times, so the page reads nothing after a
step. The card payment on a terminal, the answer of the Square Point of Sale app and the
cancel of a paid sale keep their routes (CAFE-01 says why).

What takes the cards of a counter is level 2 (COM-04). A counter keeps its new terminal,
and the terminal of before does not come back, so no step restores the state of before.
An admin gives a counter a test device of the Square sandbox or the Square app on a
tablet, and staff stop the terminal of a counter, as on Counters & payments: one person
can answer for each. A counter that has the terminal already gets no new revision. A
Square Terminal is paired by a person only (`counter_terminal.pair`, `humanOnly:
secret`): the person types a code on the Terminal, and no chat gets it. The start of a
pairing stays a route, because its answer holds that code and the answer of an operation
goes into a record.

The location of the Google Business Profile is level 2 (INT-01): the choice stays until
a new sign-in. The disconnect is level 3: the access of the shop to Google is gone, and
only a new sign-in of a person at Google gives one again. The sign-in itself is a step
of a person on the page, and no operation starts it.

To stop or to remove a connected account is level 3 (INT-01): a part of the shop stops to
work, and only a new sign-in of a person brings the account back. A channel of Slack and the
AI that answers are level 3 too, because each member feels the change. The main account of a
service, the effort in Slack and a Jev switch are level 2, and the same operation takes each
one back. A refresh of the list of an account is level 2 and final: it only reads the provider
again, so no state of before comes back. The shop that answers a person's direct messages in
Slack is a choice of that person for that person only, so it is level 2 and an operator makes
it. The paid use of Jev spends money, so only the owner asks for it (ORG-02).

A change of a shared draft is level 1 (FND-10). The room keeps a record of each change
that an operation made, and the `edit_undo` operation of the draft takes one change back
from its record: `menu_draft`, `menu_board`, `production_plan`, `costs_sheet`,
`email_draft` and `product_description_draft` have one. The translations of the menu and
of a board, and the restore of a saved version of a board, are such changes too: each has
a record, and the `edit_undo` of its draft takes it back.
One call of the `edit` operation of a draft holds all changes of one request, as a list:
either each change is made, or none, with one card, one record and one undo.
For menu drafts, boards and production plans, the card shows each change in the list, up to all 20.
Each later change of a person stays. The undo of an undo is the change again. People
change a draft through the socket of its room: those changes are not operations. The text
of a change goes into a draft that each member reads, so in a private chat the person who
asked allows one card, and the server then makes the change. An undo holds no text and
asks nobody.

An outcome can have one result for each part of a call. `production_plan.accept` takes
a list of requests, and one of them can fail while the others pass: its outcome has a
line for each request, with `accepted`, `refused` and its reason, or `not_reached`. The
sentence gives the count of each. The call is `unavailable` only when nothing was sent.
The id of each command comes from the key of the call, and a part that is done already
counts as done, so a second run does no part two times.

A step that turns a list of the shop on (`production.set_up`, `purchasing.activate`) has
no step that turns it off, so it is level 2 and an admin asks for it. The steps of the
Google Sheet of Costs & margins use the Google Drive that the shop connected, which the
exit check counts as a tool of the Organisation. A link and a push are level 2: the costs
of the shop go into a document, and a push replaces what its tabs hold. A pull is a
change of the shared draft, so it is level 1 with the undo of that draft. The switch of
the automatic push and the market price of a stock item are level 1: the answer has the
value of before, and the same operation with that value takes the step back.

A new name, a new description and a new address are text of a person. The answer of an
operation holds no such text, so `product.edit` and `shop_location.set` have no undo that
gives the text of before back. They are level 2. An archive, a restore and a delete of a
product are level 3: buyers can no longer buy the product, or can buy it again. A new
order of the photos of a product is level 2: buyers see the first photo at once, and a
photo that comes back shows for each variant, so the order of before is not always
the exact state.

A draft of a checkout profile has no effect on a buyer, so its edit is level 1 (COM-04).
The profile keeps each revision, and the undo gives the draft the revision of before: it
runs only while the draft is at the revision that the edit made, so a later change of a
person stays. The edit is not a room change: the undo names two revision numbers in
place of an edit record. A new draft is level 2, because no step takes a profile away. A
publication, an activation and a retirement are level 3: buyers pay by the live profile,
and a published or a retired profile never is a draft again. A publication and an
activation are for people only (`humanOnly: approval`): a profile decides how the shop
takes money, and the agent's way to the live checkout is a proposal of the action ledger
with a step-up (COM-05). A retirement leaves the live checkout as it is, so an agent may
ask for it. The page sends the whole draft as one change, which only a press on a page
may use; an agent names fields.

A comment beside a board is level 1: the delete of that comment takes it away, and the
other state takes a resolved thread back. The other steps of a board as a record are
level 2, because no step restores the state before: a new board and a named version stay
(an archive keeps a board among the deleted ones), a deleted first comment takes the
replies of its thread with it, and an archive ends the room of the board and makes its
images private. Guests see a screen, so another board on it, other languages and the end
of its pairing are level 2. A screen is paired by a person only (`humanOnly: secret`):
the code is in the room in which the screen stands, and no chat gets it.

A scenario of the kitchen simulator is a trial plan, and each of its versions stays. So
the restore of an older version is level 1: the restore of the version of before takes
it back. A save and a delete of a floor layout, of a scenario and of a product link are
level 2: the answer holds no document and no title of before, so no step gives them
back. A save of the document that the store has writes no revision.

A posting of the books is level 2 (BKS-01). A posted entry never changes: a reversal is a
new entry, and both stay in the journal, so no step gives the state of before back. The
person who asked decides, as on the Books page, where only an admin or the owner posts.
The engine knows the key of each posting, so a second run answers the first entry. The
payouts and the stock of a month post only what the books do not have. The limit of the
receipts has the value of before in its answer, and the same operation with that value
takes the change back; the entries that posted in between stay.

A close of the books is level 3 (BKS-01). A closed month and a closed year never open
again, so a phrase does not decide a close: an admin or the owner answers the card with
a press. A month close reads its checks for the card with the count of the safe, and a
check that fails refuses the step before a card. A year close reads its two figures for
the card, and the close runs only while they stand. A new fixed entry, a new asset, the
end of each, the write-off and the tax entries of a year, and a new bank account or card
are level 2: each stays in the books. The holder of a card and the bank of a provider's
payouts have the value of before in their answer, and the same operation with that value
takes the change back.

The three saves of Costs & margins have no exact undo, because a record with no saved
value cannot get back to none. So they are level 2. The Costs page still saves its whole
sheet through its own route (KIT-04).

### The definition of a change

`defineOperation` (`foundation/operations/operation.ts`) takes these parts:

| Part                   | What it says                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `id`, `title`          | `<record>.<verb>`, and its name in English and Japanese                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `description`, `input` | What the model reads, and the TypeBox schema of the input. `check` states what a schema cannot                                                                                                                                                                                                                                                                                                                                                                                       |
| `outcome`              | The facts after the change: ids, states, numbers and times. A free text in it is a programmer error                                                                                                                                                                                                                                                                                                                                                                                  |
| `refusals`             | Each code with its HTTP status, its words for a person in both languages, and what the agent does next                                                                                                                                                                                                                                                                                                                                                                               |
| `subject`, `readBack`  | The record that changed, by type and id, and the read tool that shows it                                                                                                                                                                                                                                                                                                                                                                                                             |
| `next`                 | For a step that does not finish what a person wants: what still waits after it, and the tool that continues. English, for the agent only. `production_plan.edit` has one: the plan is a draft, and `production_plan_accept` accepts its requests                                                                                                                                                                                                                                     |
| `words`                | The words of a person for the step, in English and Japanese: a request, and a statement of what happened ("the tarts are sold out", "the flour arrived"). `tool_search` finds the step by them and by its title, in each language. They do not take the tool out of the first request of a turn (FND-09). Optional: a step that people ask for with the words of its title needs none                                                                                                |
| `authority`            | The capability, the lowest role that may act, and the lowest role that may read the record and its history. `decideRole` names a higher role that decides ("A decide role" below). `sharedScreen: "may_decide"` lets a shared kitchen screen answer with the role of the member who paired it ("A shared kitchen screen" below). `spokenYes: "on_personal_device"` lets a phrase in a headset decide a level 3 step. The capability is `null` when `humanOnly` is set, and only then |
| `content`              | The information flow: the resource, `reaches` (`organisation` or `outside`) and `readers` (`every_member` or `asker`)                                                                                                                                                                                                                                                                                                                                                                |
| `destination`          | For a step whose content reaches outside: the account of the input that it sends through, and the capability for that one account that a turn must hold ("A step that sends" below)                                                                                                                                                                                                                                                                                                  |
| `level`, `undo`        | Who decides when an agent asks, and the operation that takes the change back                                                                                                                                                                                                                                                                                                                                                                                                         |
| `repeat`               | Why a second run of the same call makes no second change                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `card`                 | The lines of the decision card with the values of today, or the refusal that the step gets today                                                                                                                                                                                                                                                                                                                                                                                     |
| `say`, `spoken`        | The spoken sentence of the outcome, and the forms of the sentences that ask for the operation by voice ("Spoken commands" below)                                                                                                                                                                                                                                                                                                                                                     |
| `humanOnly`            | `approval`, `secret`, `sign_in` or `before_live` (the shop has no agent before it goes live): the only reasons for an operation that no agent may ask for. Only such an operation can have the role viewer                                                                                                                                                                                                                                                                           |
| `run`                  | The change. It returns `done`, `refused` with a code, `OVERTAKEN` (another save came first) or `unavailable` (nothing changed). A thrown error means "not known"                                                                                                                                                                                                                                                                                                                     |

The Worker does not start with a wrong definition. `createOperationRegistry` refuses:

- two operations with one id, or with one spoken sentence
- a capability with `humanOnly`, or no capability without it
- an undo that names no operation, and a level 1 operation with no undo
- an operation that can run immediately with the repeat `key`. Only a decision keeps the first key of an agent.
- a capability for which an Organisation cannot ask for an approval (FND-06)
- a `reaches` that differs from the exit check of the capability (FND-07)

`defineOperation` itself refuses a decide role for an operation that an operator does not
ask for, that is not level 3, or that is for people only. It refuses a content that reaches
outside with no `destination`, and the reverse, and a `destination` on a step that is not
level 2 or that has a decide role.

### The level

The consequence gives the level. The level says who decides when an agent asks.

| Level | Who decides                                                  | When                                                                                                                                                                                                 |
| ----: | ------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
|     1 | Nobody                                                       | An undo restores the exact state, no money moves, nobody outside the shop gets a message, no machine starts, no fact of food safety changes, and the harm until the undo is small. All of these hold |
|     2 | The person who asked, with a press or a phrase               | A step that fails one of the conditions above, and whose harm one person can answer for                                                                                                              |
|     3 | Each person with the role that decides the operation, a card | The Organisation set the capability to `approval_required`, or the operation is level 3 by its consequence                                                                                           |
|     4 | The person who pressed, or the role, with a strong sign-in   | The step gives a person access, takes it away, or changes what an agent may do. A passkey or a new Google sign-in proves the person (FND-06)                                                         |

- The press of a person on a page is the decision for the levels 1 to 3, when the role
  of that person decides the operation.
- **Level 4.** A press never runs the step. It makes a card for the person who pressed
  (status 202, `needsSignIn: true`), the browser asks for the passkey, and the same press
  allows the card: one tap. If the person stops the sign-in, the page refuses the card.
  The allow without a proof answers 401 `approval_step_up_required`. A phrase never
  allows it, and a card in Slack has only Refuse and says where to answer. The decision
  keeps the kind of the proof and its digest (`sign_in_json`). Only an operation that an
  admin or the owner decides can have level 4.
- A run with no person, such as a schedule, runs no step. Each of its steps makes a
  decision for the people with the role.
- The mode `approval_required` of the capability raises a level 1 or 2 operation to
  level 3. The card and the answer to the agent name the raised level.
- A question of the information flow does not raise the level. Only the person who asked
  answers it, because it is about what that person's chat read.

**A decide role.** An operation can name a higher role that decides
(`authority.decideRole`): an operator asks, and each owner and admin gets the card. Three
operations have one: `cafe_menu.publish`, `menu_item_price.change` and
`device.limits_set`. Buyers pay by the first two, and the third says when a fridge is a
fault. Without a decide role, the role that asks decides too.

- **On a page**, the press of an owner or an admin is the decision. The press of an
  operator asks: the answer is the card that waits (status 202), and nothing changed. A
  second press makes no second card. `requestOperationOrAsk` gives the page both ends.
- **Through the agent**, each step waits on the card, also when an owner or an admin
  asked. The tool tells the agent who decides. An operator who asked sees the card and
  has no button on it, and no card on Today.
- **A question of the information flow** is still for the person who asked. The answer
  of an operator allows the content of the chat and runs nothing: the card then waits
  for each owner and admin, for 24 hours, and it keeps that allow.
- **The check after an allow** holds for both people: the person who asked still has the
  role that asks, and the person who answers has the role that decides.

**A step that sends.** One operation sends a message to a person outside the
Organisation: `mail_reply.send`. Such an operation names the account that it sends
through (`destination`: a mailbox or a number that the Organisation connected).

- **The exit check names that account** as its resource (FND-07), with the scope of
  `content`. It is the check that the reply tools of the Inbox have, so content that may
  not leave through that mailbox stops there too.
- **The turn holds the account.** A turn of an agent asks for the step only when its
  authority holds the capability of the destination for that one account, and the grants
  of now still give it. If not, the tool says that the chat has no right for that
  mailbox, and no card is made. No agent asks for that right in a chat: a person gives
  it on the Access page.
- **Only the person who asked decides.** The card shows content of that account. So such
  an operation is level 2 and has no decide role. A run with no person, and a turn under
  a rule that wants the approval of other people (`approval_required`), get no card: the
  step does not run for them. In a shared chat, only the person who asked reads the
  values of the card.
- **The person runs the step.** After the allow, the operation checks the rights of that
  person for the account again, as its page does.

**A private record.** A chat, a project and the preferences of a person belong to people,
not to a role. `authority.readRole: "asker"` says so.

- **Only the person who asked decides.** So such an operation is level 1 or 2. A run with
  no person, and a turn under a rule that wants the approval of other people, get no card:
  the step does not run for them.
- **Only that person reads the values of the card.** Another member who reads the same
  shared chat sees a card with no value, no subject and no button.
- **The activity line** has no role that may read it, so the reader of the turn that wrote
  it and the person who acted see it, and no other member does.
- **The operation checks the record again in each run** with the access of that person, as
  its page does. A chat that this person cannot open answers `chat_not_found`.
- **The readers of a text.** A new title or a new goal reaches the people who can open the
  chat. So `content.readers` reads the access of the chat in the input: a private chat has
  the reader `asker`, and a shared one has `every_member`. The flow check asks with that
  answer, before a card exists.

### The gate of a change

`runOperation` (`foundation/operations/gate.ts`) has one order for each caller:

1. **Human only.** An operation with `humanOnly` runs only from a press on a page.
2. **Input.** The schema, then `check`. A wrong input writes nothing.
3. **Role.** The role of the person who acts, or for whom the agent acts.
4. **Repeated call.** A receipt of the same person, operation and key gives the first
   outcome. The same key with another input is a conflict.
5. **Information flow.** Only a turn of an agent has this check. The input of a page or
   of a voice is the person's own words. The answer is `passes`, `asks` (the person who
   asked may allow it), `approval` (a rule of the Organisation) or `refused`. For a step
   that sends, the answer can also be that the turn holds no right for the account.
6. **A lost outcome.** If the same step of the same chat ended as `unknown`, the gate finds
   its outcome first ("A repeated call" below).
7. **The card.** If the step needs a decision, `card` reads the values of today. A step
   that its store refuses today gets no card. The person gets the reason.
   If the queue, production request, purchase request or production plan already has the
   requested state, the read can return `unchanged`. Pantry records the outcome for the person
   without a new card or a write to the shop. This also applies if another member
   completed the step while the card was open.
8. **The activity line** starts with the status `unknown`.
9. **The run**, or the decision. The outcome goes on the line and in the receipt.

- A step of an agent's turn gets the agent of that turn (`agent`: the session, the Case
  and the assignment). A room shows this agent on the record that it changes (FND-10). A
  page, a voice and a step that the server runs after an allow have none. It grants
  nothing.
- If `run` throws, the answer is `unknown` and the line keeps that status.
- If only the receipt or the line fails, the change happened, and the answer says `done`.
- An outcome outside its schema is an unknown outcome, because the change happened.

### A repeated call

A repeated call makes one change. `repeat` says why a second run is safe: with `key`, the
store that changes knows the key of the call. With `value`, the input names the value after
the change, and the store writes nothing when it has that value.

- **A page** keeps the key of a change until its outcome is certain, so a second press of
  the same change has the first key (`operation-client.ts`).
- **An agent** has a new key in each call. If the same step of the same chat has an unknown
  outcome from the last 24 hours, the gate runs it again with its first key
  (`recoverStep`). The answer is the true outcome, and nobody gets a second question.
- **The earlier allow must still hold:** the person who allowed the step has the role, the
  Organisation did not raise the level, and each value is the one of the card or the one
  after the change. If not, a `key` step stays `unknown`, and the agent tells the person
  what the record shows. A `value` step gets a new card.
- **A run with no person** recovers nothing by itself: a person decides.
- **Two equal calls at the same moment** come from a double press, two tabs, or a person and
  the agent. The store accepts one of them. The other run then reads the record again and
  runs one more time (`defineOperation`). So the second caller gets `changed: false`, or
  the refusal that is true now.
  - `run` answers `OVERTAKEN` when another save came first. Then the operation looks again
    at once, after 0.25 seconds and after one more second. If each look is overtaken, the
    answer is `unavailable`.
  - A refusal with the status 409 gets one more look, because a refusal writes nothing. A
    step that sends gets no second look after a refusal.
  - `publishOrganisationPolicy` tries again in the same way, so the step that saved a
    change also gives its true outcome.
- **A new agent, its skill and its place** are saved only when the Organisation has no
  active one with that name, or that version in that area. So two equal calls make one.
- **Two calls of a step that sends, with one key:** the activity line of the key is the
  claim. Only the run that wrote the line sends. The other run waits for a maximum of 6
  seconds for the receipt and answers with it. If the first run was refused, the other
  run takes the claim. If no outcome comes, the answer is `unknown`, and nothing is sent.
- `project.share` with the members that the project has already is done, not refused.

### The callers of a change

| Caller           | How it reaches the gate                                                                                                                                                     | The key of the call                  |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------ |
| Portal page      | `requestOperation` of `@kiji-kinetics/control/portal/operation-client` sends `POST …/operations/:operation`. `requestOperationOrAsk` is for an operation with a decide role | The `Idempotency-Key` of the request |
| Chat agent       | The tool `<record>_<verb>`. `operationTools` makes it from the list                                                                                                         | The turn and the call                |
| Code Mode script | The same tool, in the script                                                                                                                                                | The turn and the nested call         |
| Schedule, cue    | The same tool, in a turn with no person. The step waits for a person                                                                                                        | The turn and the call                |
| Spoken command   | `POST …/voice/turns` with the sentence (VOX-01). The Platform matches it with no model request                                                                              | The `Idempotency-Key` of the request |

The tool answers the agent with one of three values, or with a refusal in words:

A person who says what happened asks for the step that records it. The Portal chat tells
the agent so, and the search finds `sold_out_mark` for "the tarts are sold out" and for
「売り切れました」 (`reads-search` asks such statements in both languages).

- `operation_done`: the outcome, one sentence, the read tool, and the undo with its input.
- `operation_staged`: the decision, its facts, for whom it waits and until when.
- `operation_unknown`: nobody knows if the change happened. The agent reads the record.

### The decision

A step that must wait becomes one row of `operation_decision`: the operation, the frozen
input, the facts of the card, the level, the reason, who decides, and the authority and
flow label of the turn that asked. It is the kind `operation` of the one read and the one
decide call (FND-06).

- **Each fact** is a value `before` and `after`, or one value. A fact that holds text that
  a person wrote is marked `written`.
- **The subject** goes with the card: the type and the id of the record that the step
  changes, when the input names it. A page reads the photo and the live figures of the
  record with it. A person who may not read the facts gets no subject.
- **The digest** covers the operation, the input and the facts. An answer names the
  digest that the person saw. A figure that moves on its own, such as the pieces on the
  counter, is not a fact of a card: each move would refuse the answer. The page reads it
  beside the card.
- **Life.** 1 hour when the person who asked decides, and 24 hours when each person with
  the role decides. Nobody writes the expiry: the time in the row says it.
- **One card.** The same step from the same chat for the same person gets the card that
  waits already.
- **`undoes`** is the key of the change that the step takes back, for a step that is an
  undo and waits. See "Undo".
- **The server runs the step** after an allow. The agent does not call again.

`allowOperation` checks each condition again before the change, because time passed:

1. The decision still waits, and the digest is the one of the card. If not, nothing runs.
2. The person who asked is still a member with the role that asks (`asker_role_lost`).
3. The information flow, with the kept label and the rules of now (`flow_refused`). A
   capability that is off now stops the step.
4. The values of the card. If one changed, nothing runs. The card gets the new values and
   a new digest, and the person answers again.

| Place        | The card                                                                                                                                                                                                                                                                          |
| ------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Portal chat  | Below the message of the agent, with each value, a button that names the change, and **Don't change it**                                                                                                                                                                          |
| Today        | "Waiting for your answer": each card that waits for the person who reads, from every chat, thread and schedule                                                                                                                                                                    |
| Kitchen mode | One decision on the whole screen of a wall tablet, the one that ends first (PRT-01). It decides level 2 at most, and it shows no text that a person wrote                                                                                                                         |
| Slack thread | One card. The answer needs a Slack account that is linked to a member. If a fact holds text that a person wrote, the card has a link to the Portal in place of **Allow**                                                                                                          |
| Voice        | Pantry says the values and a phrase of that digest, in English or Japanese (VOX-01). On the speaker of a shop, a phrase decides level 2 at most (`HIGHEST_SPOKEN_LEVEL`), and only a card that an operator may read. In a headset it also decides a level 3 step with `spokenYes` |
| Agent        | `needs_me_read` lists what waits for the person who asks                                                                                                                                                                                                                          |

**The signal.** When a decision is staged, and when a person answers one, Pantry tells
the open pages of the Organisation that the decisions changed (`signalDecisions`, after
the write commits). Today and kitchen mode keep one signal socket each
(`GET …/decisions/socket`, `DECISION_SOCKETS`, hibernatable, with the role of the read).
A signal carries no decision and names no person: a page reads `GET …/decisions` through
its checked route, so each person sees only the own cards. A signal writes nothing, and an
Organisation Actor with no open page drops it. A lost signal costs a later read: a page
reads again each minute and when its socket comes back.

After the answer, the agent gets one follow-up turn in the chat that asked, as after a
commerce approval (COM-05). It learns if the change is done, refused, not known, or was
denied by the person. The turn names the read for the state of the step
(`activity_read` with the id of the activity line or of the decision) and the read for
the values of the record. A step of a schedule starts no turn.

- **The next step.** A step that ran gives the agent its `next` words with the result:
  in the answer of the tool, and in the follow-up turn of its card. So the agent does
  not stop at a draft when the person asked for the whole task.
- **What still waits.** The follow-up turn tells the agent to say the result in one or
  two sentences, to do a step of the task that is left, and, when no step is left, to
  tell the person what of the task still waits for them: another card, or an order that
  they must place.
- **The check before the report.** After a change that happened, and when no step is left,
  the agent first reads the result with the `readBack` read of the operation. It compares
  it with what the person asked for.

**Undo.** The person who allowed a step can take it back for 10 minutes
(`POST …/operation-decisions/:decision/undo`, `undoAllowedOperation`). The call names the
decision alone. Pantry takes the outcome from the receipt of the allow, makes the input of
the undo from it, and runs the undo as a press of that person. Each undo of a change, from
a page or by voice, now or after its own card, writes its receipt below one key
(`undoKeyOf`), so a change is taken back one time. If a spoken undo of the change still
waits, a press of **Undo** closes its card and runs the undo. A person can refuse the card
of an undo and ask for the undo again.

- The answer of an allow has `undo`: if this person can undo this step (`findUndo`). It is
  false when the step has no undo, when the undo is the step itself, when the person may
  not decide the undo, when the undo needs a higher level than the step, and when the
  undo is a level 4 step, because that step needs its own sign-in. So the undo
  of `device.pause`, which starts a machine, is not one tap.
- One rule says if a step has an undo, for a page and for an agent (`undoStepOf`). A final
  operation has none. A step that changed nothing (`changed: false`) has none, so nobody
  takes back the change of another person. An operation can also say that one change has
  none: its `undo.input` gives null, as for the first counter level of a product.
- An operation with two kinds of change can name two undo operations (`one_of`). A counter
  level goes back with `bake_level.set`, and a weekday level with
  `bake_plan_step.withdraw`.
- The chat that asked gets one more turn: the change happened, and the same person took it
  back. It waits for a turn that runs. A Slack thread gets no such turn, because it keeps
  one turn for each card.
- The state of the decision stays `done`. The undo is a line of its own in the activity.

**A shared kitchen screen** (FND-06) shows and answers a decision when all of these hold
(`answersOnSharedScreen`, `foundation/operations/shared-screen.ts`):

- Its level is 2 at most, and it sends nothing out of the Organisation.
- It waits for each person with the role, and not for the person who asked. A decision
  that one person asked for stays on the device of that person.
- A role that reads the record is operator at most.
- The role that decides is operator at most, or the operation has
  `sharedScreen: "may_decide"`. Then the role of the member who paired the screen decides.
  The bake levels and the steps of the bake plan have this mark, because they are the
  decisions of the kitchen.

The list of the screen gives the count of the others (`elsewhere`), with no title. The
decision keeps the screen (`decided_screen_id`), and the line of the activity keeps its
name, so the agent reads "Oven wall" and not the name of a person who was not there. A
screen can undo only what it decided, and no person can undo that answer with **Undo**.

### Spoken commands

- The sentences are a part of the operation (`spoken.forms`), in English and Japanese.
  `{code}` stands for the words that a person says there, `(a|b)` for one of the words and
  `[a|b]` for a word that can be absent. A new command needs no code in the browser. Twelve
  operations have forms. Each other operation is asked through the agent.
- A read can have forms and a spoken answer too (`spoken` of `defineRead`). `needs_me.read`
  has them.
- The Platform compares one form of the text: one width, lower case, digits joined and no
  punctuation. In Japanese, spaces do not count.
- `spoken.read` finds the input from the records of today, for example the discount with
  that code. The shared readers of names, amounts, times and dates are in
  `packages/control-api/src/speech/`. If two to five records fit, it gives the choices, and
  Pantry asks for the number.
- A sentence that no operation has gives `heard: false`. The Portal then sends it to the
  agent.
- A microphone is not a press. A level 1 step runs at once. Each other step waits for a
  phrase or a press (`spokenYesOf`, `foundation/operations/shared-screen.ts`).
- **"Undo that".** `undoLastStep` runs the undo of the last change of the person, from a page
  or by voice, for ten minutes. The gate keeps the undo step in the receipt of the change,
  so the undo needs no memory of the browser. An undo above level 1 waits for its phrase as
  a decision with `undoes`.
- **"Read my cards".** `foundation/operations/waiting-cards.ts` is the contract for a card of
  a page that is not an operation: its facts, its level, who may hear it, and the request of
  its two buttons. The areas give their cards, and `workers/platform/src/voice-parts.ts`
  lists them. An answer by voice runs the request of the button, so the activity keeps the
  line of the page.

### The activity

`activity` is the one record of the changes that a person, an agent or a workflow asked
for. An operation writes one line, whoever calls it. An agent tool that is not a read and
not an operation also writes one line (FND-09). A change of a page that is not an operation
yet writes one line too (see "The changes of the pages").

- **A line** holds the caller (`page`, `voice`, `agent` or `workflow`), the person, the
  operation or the tool, the record by type and id, a status, a reference, the turn and
  two times. It holds no text of a person, of a model or of a record (FND-07).
- **Status.** `unknown` (the step started, and no outcome is recorded), `done`, `staged`
  (a person or a time must come first) or `failed` (nothing changed). A line that says
  `done` keeps it.
- **Who reads it.** The reader of the turn that wrote it, and each member whose role may
  read the record of the operation (`readRole`). A line of a private record and a line of a
  tool that is not an operation have no such role.
- **The agent** reads it with `activity_read`, for one chat, for each chat of the person,
  or for the Organisation. Each step of a chat also gets the newest lines of its chat. For
  the Organisation, the answer also has the events of the areas (see "What happened in the
  areas").
- **Retention.** 90 days. The daily pass of the Organisation deletes the older lines, at
  most 1,000 in one pass, and the decisions of that age. The erase of a chat deletes the
  lines and the decisions of its Case. The purge of an Organisation erases both tables.

#### The changes of the pages

The router of the control API writes the line, not the route. So a new route has a line
from its first day.

- **One list** (`workers/platform/src/page-changes.ts`) declares each path below an
  Organisation, with the lowest role that may read the record. A path that is not in the
  list still gets a line, which only an admin reads.
- **`shop`** in the list: the commerce engine signs a receipt that names the person. The
  activity reads it there, and the router writes no second line.
- **`none`** in the list: the request changes no record of the Organisation. It is a
  message, a draft, a question by POST or a private record of one person.
- **When.** The router writes after the answer. A refused request and a read write nothing.
  The status is `staged` after a 202, which is a job that still runs, and `done` after each
  other success.
- **The name** of the change is the operation of the admission, the command that the
  handler names (`noteChange`), or the words of the path. The first id in the path is the
  record.
- **A repeated request** that the admission answers from its receipt writes no second line.
- **A change that becomes an operation** leaves the list, because the gate writes its line.

#### What happened in the areas

A store that already says what happened, when and by whom stays the only record. The
activity reads it when a person asks, and writes no copy (`ActivityEventSource`).

| Source        | Events                                                                       | Who reads them                                                         |
| ------------- | ---------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| The shop      | The changes with a signed receipt of the engine, for example `offer.updated` | An operator. A viewer reads the changes of one record of the catalogue |
| Payments      | `payment.declined`                                                           | An operator                                                            |
| The devices   | `device_alarm.<kind>.opened` and `device_alarm.<kind>.closed`                | An operator                                                            |
| The schedules | `schedule.ran`, with the Case of the run                                     | A person who may read the job. Another run is not in the answer        |

- **`by`** says who acted: `person`, `app`, `provider`, `device` or `schedule`. A change of
  the shop names the person of the signed receipt.
- **The sales** (an order, a payment) are not in the list of the Organisation. The changes
  of one order are in the answer when the question names that order.
- **One change is there one time.** An event that a line already tells is not shown again.
- **The time.** With no `since`, the read looks at 7 days, or at 90 days for one record.
  The answer says the start in `since`. The engine keeps its events for 90 days.
- **A store that does not answer** is in `notRead`, by name. The agent then says that it
  does not know what happened there.
- **The size.** The lines of one answer have at most 20,000 bytes. `more` says that older
  lines exist.

### An event watch

A person says "tell me when the fridge alarm clears". The agent calls `event_watch`, and
Pantry wakes that chat when the event happens: the agent gets one turn, reads the record
and tells the person. No agent and no job asks for the state in between.

| Event                                        | Who tells it                                       | Lowest role | A watch can name       |
| -------------------------------------------- | -------------------------------------------------- | ----------- | ---------------------- |
| `device_alarm.opened`, `device_alarm.closed` | The device alerts, at the moment of the Slack card | Operator    | One device             |
| `payment.declined`                           | The feed of the shop                               | Operator    | Each payment           |
| `physics_job.ended`                          | The robot checks of the server                     | Viewer      | One check              |
| `decision.answered`                          | The answer to an operation that waited             | Viewer      | One decision (`dec_…`) |

- **The place.** A Portal chat that only the person reads, or a Slack direct message. A
  shared chat, a channel and a schedule get no watch.
- **The person** must hold the role of the page that shows the event, when the watch starts
  and at each wake. The answer to a decision also needs the right to know that decision.
  The turn runs with the live authority of the person.
- **The text of a wake** is fixed. It holds the event and the ids, and no text of a record.
  A Portal chat shows a note in its place, and a person cannot send such an input.
- **One event wakes a watch one time.** A watch keeps the ids of its last 20 events. The
  events that one module tells together start one turn.
- **The limits.** A watch runs for 7 days, or for up to 30 days. It has 3 wakes in one day
  (UTC), or up to 10. All watches of an Organisation have 40 wakes in one day. A person has
  at most 10 watches, and an Organisation 100. An event above a limit starts no turn and
  writes no row, and a watch on it does not get that event later in the day.
- **`once`** ends the watch at its first wake. The same event and record in the same chat
  renews the watch that is there. `event_watch_stop` ends it, and `event_watches.read`
  lists the watches of the person.
- **A place that takes no turn** (the sign-in of the person ended, a permission card waits,
  or the chat failed) gets no turn. The watch stays for the next event.
- **The chat that asked for a step** learns the answer from its card (see "The decision"),
  so its own watch does not tell the same answer again.
- **A new event** needs a module that tells it with `wakeWatches`, after the change is
  certain. An event with no such module is not in the list (`WATCH_EVENTS`).

## Contracts

- **Regional D1:** `activity`, `operation_decision` and `event_watch`, which
  `foundation/operations` owns. `voice_confirmation` takes the kind `operation` (VOX-01). The receipt is in
  `control_mutation_receipt`, with the route `operations` (FND-06).
- **Patches.** Apply `operations-regional-d1-patch.sql` of `workers/platform/scripts/`
  before the upload of the Worker. Apply `operations-agent-action-move-regional-d1-patch.sql`
  after it: it moves the lines of the old table `agent_action` and drops that table. The
  Worker of before writes that table until the upload, so the order matters, and no line is
  lost. Each patch is safe to run two times, also on a database without `agent_action`. Between the two, the agent does not see its actions from
  before the release. Apply `event-watch-regional-d1-patch.sql` and
  `plan-200-wave-6-undo-regional-d1-patch.sql` (the column `undoes`) before the upload.
- **Contracts** in `packages/control-api/src/`: `PendingOperation` and
  `OperationDecisionView` (`pending-decisions.ts`), and the cards of a chat
  (`portal/operation-decisions.ts`).

The routes are under `/v1/control/organisations/:id`:

| Route                                        | Role                                   | Purpose                                                                      |
| -------------------------------------------- | -------------------------------------- | ---------------------------------------------------------------------------- |
| `POST /operations/:operation`                | The role of the operation              | `{ input }`: run one operation for the person. A step that waits answers 202 |
| `POST /spoken-operations`                    | Operator, then the role of the step    | `{ text }`: a spoken command of a Portal from before the voice turns         |
| `POST /operation-decisions/:decision/allow`  | Who decides, by the level and the role | `{ digest }`, and `phrase: true` after a spoken phrase. Run the frozen input |
| `POST /operation-decisions/:decision/refuse` | The same                               | End the question. Nothing changes                                            |
| `POST /operation-decisions/:decision/undo`   | Who allowed it and may undo it         | Run the undo of the step, for 10 minutes after the allow. Else 409           |
| `GET /decisions/socket`                      | Viewer, from the Portal origin         | The signal socket of a page that shows what waits. It sends no decision      |

| Status | Error codes                                                                                                                                                                                         |
| -----: | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
|    404 | `operation_not_found`, `operation_decision_not_found`. A role that is too low for a route gets `organisation_role_insufficient` (FND-06)                                                            |
|    403 | `operation_forbidden`                                                                                                                                                                               |
|    409 | `idempotency_key_conflict`, `operation_decision_not_waiting`, `operation_undo_ended`, `operation_values_changed`, `operation_phrase_refused`, `operation_asker_role_lost`, `operation_flow_refused` |
|    422 | `idempotency_key_invalid`, `operation_input_invalid`, `operation_decision_invalid`                                                                                                                  |
|    500 | `operation_outcome_unknown`. It is not 503, because a page reads 503 as "nothing changed"                                                                                                           |
|    503 | `operation_unavailable`: nothing changed                                                                                                                                                            |

A refusal of the area has its own code and its own words in both languages.

The reads:

| Work                  | File                                                                                             |
| --------------------- | ------------------------------------------------------------------------------------------------ |
| The read and its gate | `foundation/operations/read.ts`, `read-registry.ts`, `read-window.ts`                            |
| The route of a page   | `foundation/operations/read-page.ts`                                                             |
| The tool of an agent  | `foundation/agent-tools/reads/reads.ts`, `foundation/tool-handlers/agent-tools/reads.ts`         |
| What a page shows     | `foundation/operations/page-content.ts`, `workers/platform/src/page-contents.ts`                 |
| What needs me         | `foundation/operations/needs-me.ts`, `needs-me-decisions.ts`                                     |
| The catalogue         | `foundation/operations/catalogue.ts`, `tool-form.ts` (the tool name and the search words)        |
| The decision signal   | `foundation/operations/decision-signal.ts`, `foundation/agent/actors/decision-signal-sockets.ts` |
| The event watches     | `foundation/operations/event-watch.ts`, `event-watch-read.ts`                                    |
| The reads of an area  | `areas/<area>/server/reads/`                                                                     |
| Chats and projects    | `surfaces/portal/server/reads/`                                                                  |
| Connected apps        | `surfaces/outside-apps/server/reads/`                                                            |
| The list              | `areas/<area>/server/reads/index.ts`, joined in `workers/platform/src/reads.ts`                  |

The changes:

| Module                     | Files                                                                                                                                                                                                                          |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `foundation/operations`    | `operation.ts`, `registry.ts`, `gate.ts`, `decisions.ts`, `answer.ts`, `undo.ts`, `activity.ts`, `activity-events.ts`, `page-changes.ts`, `page.ts` (the routes), `spoken.ts` (the forms), `spoken-run.ts`, `waiting-cards.ts` |
| `foundation/agent-tools`   | `operations/operations.ts` (the tool of an operation), `activity/activity.ts`, `activity/event-watch.ts`                                                                                                                       |
| `foundation/tool-handlers` | `agent-tools/operations.ts` (the gate for a turn), `operation-flow.ts` (the exit check), `operation-outcome.ts` (the follow-up turn), `event-watches.ts`                                                                       |
| `foundation/control`       | `portal/operation-client.ts` (the page)                                                                                                                                                                                        |
| Areas                      | `areas/<area>/server/operations/`, and `areas/<area>/server/reads/activity-events.ts` (what happened there)                                                                                                                    |
| Surfaces                   | `surfaces/portal/ui/features/operation-decisions/`, `surfaces/slack/server/operation-card.ts` and `operation-decision.ts`, `surfaces/voice/server/turn.ts` and `confirmation.ts`                                               |
| `workers/platform`         | `src/operations.ts` (the list), `src/control/operation-decider.ts` (the wiring), `src/approval-follow-up.ts` (the turn of a wake)                                                                                              |

## Rules and limits

### How to add a read

1. Write the definition in `areas/<area>/server/reads/`. Use the function that the page
   uses. If that function writes, split the write from it first.
2. Add it at the end of the list of its area, `areas/<area>/server/reads/index.ts`.
   `workers/platform/src/reads.ts` joins the lists, and the tool follows from the list.
3. Write three plain questions in English and three in Japanese in
   `workers/platform/tests/e2e/read-questions/`. A read without them does not compile. The
   journey `reads-search` asks them all: the search must give the read in its 8 matches.
4. Ask for it in the journey of its area, in English and in Japanese.
5. Add it to the page that shows it, in `workers/platform/src/page-contents.ts`. The journey
   `page-read` reads each page.
6. If it holds shop records only, give it `outsideApps: "may_read"` (MCP-01). A read of a
   customer, a message, a payroll or one person alone gets no mark.

### How to add a change

1. Write the definition in `areas/<area>/server/operations/`. Give the exact undo, or a
   level above 1.
2. Add one line to `workers/platform/src/operations.ts`. The route, the agent tool, the
   card, the activity line and the spoken command then exist.
3. Call it from the page with `requestOperation`, in the request module of the feature.
4. Write a journey: the page and the agent make the same change, and a person without the
   role is refused.

This is 5 files with a capability that exists: the definition, the list, the request
module, the page and the journey. A new capability adds 3 files: the catalogue, its
Japanese text and the list of the capabilities that an agent may request. The count
leaves out the generated layers map and the spec.

`pnpm lint:operations` counts the changes that are not an operation yet and have a route and
checks of their own: the direct control writes of the Portal and the server routes that
authorize a change. The baseline is 165 in
103 files, and a count may only fall (ENG-02). It does not count a page that sends its
change through a transport prop or through the inventory access helper.

### Limits

- **The cost of an open page.** A signal writes nothing. But while one page with a signal
  socket is open, the Organisation Actor sweeps its sockets every 5 minutes, and a sweep
  writes 5 rows: 60 rows an hour for the whole Organisation, with one page or with many
  (measured in the journey `kitchen-order-signal`). The sweeps end when the last page
  closes. A kitchen mode screen that stays open for 30 days costs about 43,000 rows, which
  is USD 0.04. An Organisation with no open page pays nothing.
- **Time.** The own time of the gate, without the reads and the change of the area, for 40
  calls of each kind with a local D1. The middle value is 2 ms for each kind. The 95th
  percentile is 3 ms for a page (4 database calls), a card (5) and an allow (5), and 7 ms
  for a level 1 step of an agent (5). A repeated call takes 1 ms and 1 call. The limit is 50 ms. It holds in
  production while one database call takes 10 ms or less. Production is not measured.
- **Cost.** No cron trigger, alarm, poll or queue message belongs to the gate. One change
  writes one activity line and one receipt. A step that waits also writes one decision. A
  read, a refused input and a refused role write nothing. A change of a page that is not an
  operation writes one line of one row. An event of an area writes nothing. An Organisation
  where nothing changes writes nothing.
- **The cost of the event watches.** No cron trigger, alarm, poll or queue message belongs
  to them. An event with no watch reads one index and writes nothing. A wake writes one row
  and starts one turn of a model. The daily pass has one more delete, which writes no row
  when no watch ended. So an Organisation where nothing changes writes nothing.
- **The events that no watch gets:** an approval card of the commerce ledger, whose chat
  gets its own follow-up, the end of a schedule run, and a robot check whose Actor gave up
  after 30 faults.
- **A lost wake.** The watch counts the wake before the turn starts. If the process ends
  between the two, the log has the fault and the chat gets no turn for that event.
- **No page lists the watches.** The person asks the agent for them.
- **A provider that a person connects.** The connection finishes at the callback of the
  provider, which is no request of a page. It has no line. `integration_list` gives the
  state.
- **A value of a person's text** (a recipe step, a name) is not on a Slack card. Voice says
  it if it holds plain characters and no word of a voice command (VOX-01). Else the person
  reads it in the Portal.
- **An old page.** A page that was open before the release of an operation sends its
  change to the route that the operation replaced, and gets `method_not_allowed`: the
  Hours & roster page, the order queue page, the Register, the Menu items sheet and
  Menu Designer. A reload corrects it.

### Boundaries

- **FND-06** owns the roles, the capability policy, the action ledger and the one read of
  the decisions. It owns the strong sign-in.
- **COM-04** and **COM-05** own the commerce proposals of an agent, such as a refund, a
  cancel or a tracking number. They do not become operations: each proposal is bound to
  the records that it changes, and the engine keeps its own record. A second path would
  prove less.
- **FND-07** owns the exit check. The gate only asks it.
- **FND-09** owns the tool list, the catalog of a turn and `activity_read`.
- **MCP-01** owns the outside apps: their sign-in, their connections and their server.
- **VOX-01** owns the wake phrase, the phrase of a card and what a speaker may say.

## Open work

- **The other changes.** [Plan 200](../../plan-200-agentic-native.md) lists the changes that
  are not operations yet, and what each one needs first.
- **The reads of the pages.** A page still reads through its own route. A move of a page to
  the route of its read is open.
- **The catalogue.** An entry does not say its area: the areas give their reads as lists
  and their operations one by one, so the list of the operations knows no area. A field
  of a view has no words in English and Japanese yet.
- **Not proven:** the time in production, a real Slack workspace, and a phrase with a real
  voice and a shop speaker.

## Sources

- [Plan 200](../../plan-200-agentic-native.md), waves 1 to 5.
- E2E journeys in `workers/platform/tests/e2e/`: `operation-callers.test.ts` (one
  operation from five callers, with one line each), `operation-decisions.test.ts` (outside
  text, changed values, a lost role, a closed capability, a lost outcome, the retention),
  `operation-slack-card.test.ts` (the Slack card), `shop-discounts.test.ts`,
  `cafe-roster.test.ts`, `cafe-shop-hours.test.ts`, `chat-agent-recipes-suppliers.test.ts`
  (a recipe, a supplier, a T-number, and a pack price after outside text),
  `costs-and-margins.test.ts` (the three saves of Costs & margins), `product-price.test.ts`,
  `product-operations.test.ts`, `product-photos.test.ts`,
  `product-description-draft-operation.test.ts`, `delivery-schedule.test.ts`, `shop-location.test.ts`,
  `bake-level.test.ts`, `stock-operations.test.ts`, `inventory-operations.test.ts` (a second
  run of a call after a lost answer), `menu-board-screen.test.ts` and
  `books-operations.test.ts`, `books-month-agent.test.ts`,
  `agent-action-record.test.ts`. The artifacts are in
  `output/operations/`. `event-watch.test.ts` wakes a Portal chat and a Slack direct
  message for each kind of event (`output/plan-200/event-watch*.json`).
  `catalogue.test.ts` reads the catalogue as an owner, an admin, an operator and a
  viewer, checks the answers of the reads against their view schemas, runs an operation
  with an input from its schema, and compares the answer in a turn of an agent with the
  tools of that turn (`output/plan-230/catalogue.json`).
